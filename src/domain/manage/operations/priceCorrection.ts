/**
 * M3.8 (Manage v2 phase 3 — spec §5 OP-PRICE-CORRECTION, §4 Q20+Q5, §3.8
 * balance; test T18): correct the FINAL PRICE after delivery — a recording
 * mistake fix. Atomic: Q20 of the active Q5, then a new Q5 at the new
 * price with the SAME effective date as the original delivery; when the
 * sale-remainder line's outstanding would become negative (−x), the new
 * entry adds AR[L_rem] +x and opens a customer_refund line with AP +x
 * (same entry, balanced — the §3.8 equation holds: +x − x = 0).
 *
 * Contract (§5): sale_id, new final price (> 0). Validation: delivered
 * (E-SALE-STATE — cancelled is not deliverable state either, §6); new
 * price ≥ the sale's total ACTIVE returns (E-RETURN-AMOUNT). Discounts
 * after delivery are NOT price corrections (§5's pointer: OP-WRITE-OFF /
 * OP-RETURN) — nothing here implements a discount.
 *
 * Correction semantics (§5 OP-CORRECT's shape, specialized): the operation
 * owning the CURRENT active Q5 (the delivery, or a previous price
 * correction — "the current version can itself be corrected again")
 * becomes `reversed`; this row carries `corrects_operation_id`. The sale's
 * final_price_minor is updated (§3.4: price changes only through this
 * operation).
 *
 * PURE PLANNER: the sale's state, the active Q5 (its operation, effective
 * date, price, consumed prepayment, remainder/refund line), the remainder's
 * outstanding and the total returns live in the database — resolved inside
 * the handler's transaction (`loadState`) with the sale row locked
 * FOR UPDATE.
 */
import { buildLedgerEntry, validateLedgerEntry } from "../ledger/index.js";
import type { BuiltLedgerEntry, LedgerPosting } from "../ledger/index.js";
import { assertCorrectionKeepsBalances, loadActiveReversibleEntries, reversalEntriesOf } from "./correct.js";
import {
  assertNoNamelessDebtIncrease,
  captureRemainderBefore,
  optionalOperationCustomerName,
  saveCustomerNameOnSale,
} from "./debtNameGuard.js";
import {
  reject,
  requireContext,
  requirePositiveFils,
  type OperationContextInput,
  type OperationPlan,
  type OperationWritePlan,
  type PlanBalanceLine,
  type TxQuery,
} from "./support.js";

export interface PriceCorrectionInput extends OperationContextInput {
  saleId: unknown;
  newPriceFils: unknown;
  /** س1 (أمر المالك 29/12/2026 — customer-debt-name): اسم الزبون
   *  الاختياري — يُحفظ على البيع في المعاملة نفسها (بلا استبدال اسم
   *  موجود)؛ غيابه مع زيادة دين على بيع مسلَّم بلا اسم يرفضه الحارس
   *  المشترك E-NAME-REQUIRED-FOR-DEBT. */
  customerName?: unknown;
}

/** The active Q5's facts, read inside the transaction. */
interface ActiveQ5 {
  entryId: string;
  operationId: string;
  effectiveOn: string;
  priceFils: number;
  prepaymentFils: number;
  /** The remainder line the Q5 opened (null when it opened a refund). */
  remainderLineId: string | null;
  /** #40 (المرحلة 2-ب): أثر Q5 الفعلي الفعلي على سطر الباقي — مجموع
   * ترحيلاته AR بما فيه ما أضافه تصحيح سابق (+x الرد)؛ الحساب القديم
   * كان يفترضه (السعر − الدفعة) فينكسر بعد أي تصحيح سابق. */
  arEffectFils: number;
}

/** Plan OP-PRICE-CORRECTION: validate, then reverse the active Q5 and post
 * the new one (same date, extra refund pair when needed) atomically. */
export function planPriceCorrection(input: PriceCorrectionInput): OperationPlan {
  const ctx = requireContext(input);
  if (typeof input.saleId !== "string" || input.saleId.length === 0) reject("E-AMOUNT");
  const saleId: string = input.saleId;
  const newPriceFils = requirePositiveFils(input.newPriceFils);
  const customerName = optionalOperationCustomerName(input.customerName);
  const intent = {
    saleId: input.saleId,
    newPriceFils,
    ...(customerName === undefined ? {} : { customerName }),
  };
  const write: OperationWritePlan = {
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    kind: "OP-PRICE-CORRECTION",
    effectiveOn: ctx.today,
    amountFils: newPriceFils,
    saleId: input.saleId,
    payload: intent,
    intent,
    entries: [],
  };
  const resolved: { oldPriceFils: number; correctedOperationId: string } = {
    oldPriceFils: 0,
    correctedOperationId: "",
  };
  /* س1: لقطة الديون قبل أي كتابة — الحارس المشترك يقارنها بعد كل
   * الكتابات: تصحيح إلى أعلى يزيد متبقي بيع مسلَّم بلا اسم → مرفوض ما
   * لم يصل الاسم مع العملية. */
  const debtBefore = new Map<string, number>();
  return {
    write,
    loadState: priceCorrectionLoadState(
      ctx.projectId,
      input.saleId,
      newPriceFils,
      write,
      resolved,
      debtBefore,
    ),
    ...priceCorrectionWritesAndGuardHooks(ctx, saleId, newPriceFils, customerName, resolved, debtBefore),
    resultData: async context => {
      /* #40 (المرحلة 2-ب): فحص التوازن النهائي داخل المعاملة نفسها بعد
       * الكتابة (نمط OP-CORRECT) — رد دُفع للزبون والسعر الجديد يلغيه
       * يجعل AP سالباً فيُرفض بـE-CORRECTION-BREAKS-BALANCES مع
       * العملية المانعة (جواب «وقّف واسأل» في ملاحظة M-27). */
      await assertCorrectionKeepsBalances(context.tx, ctx.projectId, context.operationId);
      return {
        saleId: input.saleId,
        oldPriceFils: resolved.oldPriceFils,
        newPriceFils,
      };
    },
  };
}

/** س1: كتابات الإلغاء والسعر كما كانت، ثم حفظ الاسم الرديف على البيع
 * (بلا استبدال) قبل الحارس المشترك — رفضُه يرجع كل شيء حتى الحجز. */
function priceCorrectionWritesAndGuardHooks(
  ctx: { projectId: string },
  saleId: string,
  newPriceFils: number,
  customerName: string | undefined,
  resolved: { correctedOperationId: string },
  debtBefore: Map<string, number>,
): Pick<OperationPlan, "extraWrites" | "postWriteGuard"> {
  return {
    extraWrites: async context => {
      // §5 OP-CORRECT's shape: the corrected current version becomes
      // reversed, pointed at this correction.
      const corrected = (await context.tx`
        UPDATE operation SET status = ${"reversed"}, reversed_by_operation_id = ${context.operationId}
        WHERE project_id = ${ctx.projectId} AND id = ${resolved.correctedOperationId}
          AND status = ${"active"} AND reversed_by_operation_id IS NULL
        RETURNING id`) as unknown[];
      if (corrected.length === 0) reject("E-AMOUNT");
      // §3.4: the corrected final price lands on the sale row.
      await context.tx`
        UPDATE sale SET final_price_minor = ${newPriceFils}, updated_at = now()
        WHERE id = ${saleId} AND project_id = ${ctx.projectId}`;
      /* س1: الاسم المُرسل مع العملية يُحفظ على البيع (بلا استبدال). */
      if (customerName !== undefined) {
        await saveCustomerNameOnSale(context.tx, ctx.projectId, saleId, customerName);
      }
    },
    postWriteGuard: async ({ tx }) => {
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, debtBefore);
    },
  };
}

/** Read the sale's ACTIVE Q5 with all its facts. */
async function activeQ5Of(tx: TxQuery, projectId: string, saleId: string): Promise<ActiveQ5 | null> {
  const rows = (await tx`
    SELECT e.id AS entry_id, e.operation_id, e.effective_on::text AS effective_on,
           COALESCE(SUM(CASE WHEN p.account = 'PRE' THEN -p.delta_minor ELSE 0 END), 0)::bigint AS prepayment,
           MAX(CASE WHEN p.account = 'REV' THEN p.delta_minor END) AS price,
           MAX(CASE WHEN p.account = 'AR' THEN p.ref_id::text END) AS remainder_line_id,
           COALESCE(SUM(CASE WHEN p.account = 'AR' THEN p.delta_minor ELSE 0 END), 0)::bigint AS ar_effect
    FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    JOIN ledger_posting p ON p.entry_id = e.id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q5'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    GROUP BY e.id, e.operation_id, e.effective_on`) as Array<{
    entry_id: string;
    operation_id: string;
    effective_on: string;
    prepayment: string | number;
    price: string | number | null;
    remainder_line_id: string | null;
    ar_effect: string | number;
  }>;
  const row = rows[0];
  if (row === undefined || row.price === null) return null;
  return {
    entryId: String(row.entry_id),
    operationId: String(row.operation_id),
    effectiveOn: row.effective_on,
    priceFils: Number(row.price),
    prepaymentFils: Number(row.prepayment),
    remainderLineId: row.remainder_line_id === null ? null : String(row.remainder_line_id),
    arEffectFils: Number(row.ar_effect),
  };
}

/** The sale's total ACTIVE returns (§5's validation term). */
async function totalActiveReturnsFils(tx: TxQuery, projectId: string, saleId: string): Promise<number> {
  // #3 (المرحلة 2-ب): القيد الفعّال = غير معكوس وليس هو نفسه قيد عكس —
  // بلا e.entry_type <> 'Q20' يُحسب المرتجع المعكوس مرتين بالسالب (يُستبعد
  // أصله ويُجمع عكسُه) فتنهار حسبة «السعر الجديد ≥ مجموع المرتجعات»
  // بعد تصحيح مرتجع.
  const rows = (await tx`
    SELECT COALESCE(SUM(-p.delta_minor), 0)::bigint AS total
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    JOIN operation o ON o.id = e.operation_id
    WHERE p.project_id = ${projectId} AND p.account = 'REV' AND p.ref_id = ${saleId}
      AND p.rev_kind = 'return'
      AND e.entry_type <> 'Q20'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
    total: string | number;
  }>;
  return Number(rows[0]!.total);
}

/** The remainder line's CURRENT outstanding (0 when the sale has none). */
async function remainderOutstandingFils(
  tx: TxQuery,
  projectId: string,
  remainderLineId: string | null,
): Promise<number> {
  if (remainderLineId === null) return 0;
  const rows = (await tx`
    SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS outstanding
    FROM ledger_posting p
    WHERE p.project_id = ${projectId} AND p.account = 'AR' AND p.ref_id = ${remainderLineId}`) as Array<{
    outstanding: string | number;
  }>;
  return Number(rows[0]!.outstanding);
}

/** Build the NEW Q5 at the corrected price — same effective date, same
 * prepayment consumed — per the spec §5 + M-27's approved note (#40
 * المرحلة 2-ب):
 *   - The old Q5's ACTUAL effect on the remainder line (Σ AR in it,
 *     including a previous correction's extra) is what the Q20 removes —
 *     never the assumed (price − prepayment).
 *   - newPrice > prepayment with NO remainder line (the prepayment covered
 *     the old price): open a FRESH sale_remainder line dated the delivery.
 *   - The remainder after the swap = current − oldArEffect +
 *     max(newPrice − prepayment, 0); a negative dip (−x) adds the §5
 *     balanced pair AR[L] +x + a customer_refund AP +x (same entry).
 *   - prepayment > newPrice: the Q5's own refund posting (fresh line) —
 *     never stacked on top of the dip pair (the old double refund). */
function buildCorrectedQ5(
  saleId: string,
  active: ActiveQ5,
  newPriceFils: number,
  remainderOutstanding: number,
): { entry: BuiltLedgerEntry; balanceLines: PlanBalanceLine[]; remainderLineId: string | null } {
  const balanceLines: PlanBalanceLine[] = [];
  const extraPostings: LedgerPosting[] = [];
  /* #40: لا سطر باقٍ والسعر الجديد يتجاوز الدفعة — سطر جديد بتاريخ
   * التسليم (باني Q5 يطلبه وإلا انهار بخطأ 500). */
  let remainderLineId = active.remainderLineId;
  if (remainderLineId === null && newPriceFils > active.prepaymentFils) {
    remainderLineId = crypto.randomUUID();
    balanceLines.push({
      id: remainderLineId,
      direction: "to_me",
      kind: "sale_remainder",
      originOn: active.effectiveOn,
      saleId,
    });
  }
  /* A FRESH refund line when the prepayment exceeds the new price (the
   * old one's posting is reversed by the Q20). */
  let refundLineId: string | null = null;
  if (active.prepaymentFils > newPriceFils) {
    refundLineId = crypto.randomUUID();
    balanceLines.push({
      id: refundLineId,
      direction: "by_me",
      kind: "customer_refund",
      originOn: active.effectiveOn,
      saleId,
    });
  }
  const newQ5 = buildLedgerEntry({
    type: "Q5",
    effectiveOn: active.effectiveOn,
    saleId,
    priceFils: newPriceFils,
    prepaymentFils: active.prepaymentFils,
    ...(remainderLineId !== null ? { remainderLineId } : {}),
    ...(refundLineId !== null ? { refundLineId } : {}),
  });
  /* #40: الناتج = المتبقي الحالي − أثر Q5 القديم + max(السعر الجديد −
   * الدفعة، 0) — إن سال بمقدار x: زوج §5 المتوازن AR +x ورد AP +x
   * (المواصفة). */
  if (remainderLineId !== null) {
    const newRemainder =
      remainderOutstanding - active.arEffectFils + Math.max(newPriceFils - active.prepaymentFils, 0);
    if (newRemainder < 0) {
      const shortfall = -newRemainder;
      const extraRefundLineId = crypto.randomUUID();
      balanceLines.push({
        id: extraRefundLineId,
        direction: "by_me",
        kind: "customer_refund",
        originOn: active.effectiveOn,
        saleId,
      });
      extraPostings.push(
        { account: "AR", refId: remainderLineId, deltaFils: shortfall },
        { account: "AP", refId: extraRefundLineId, deltaFils: shortfall },
      );
    }
  }
  const entry: BuiltLedgerEntry = { ...newQ5, postings: [...newQ5.postings, ...extraPostings] };
  validateLedgerEntry(entry);
  return { entry, balanceLines, remainderLineId };
}

/** «Load state in the transaction» (§14.1): lock the sale, read the active
 * Q5 and the totals, validate, and build the atomic Q20 + new Q5. */
function priceCorrectionLoadState(
  projectId: string,
  saleId: string,
  newPriceFils: number,
  write: OperationWritePlan,
  resolved: { oldPriceFils: number; correctedOperationId: string },
  debtBefore: Map<string, number>,
): (tx: TxQuery) => Promise<void> {
  return async (tx: TxQuery) => {
    /* س1: لقطة الديون قبل أي كتابة (الحارس يقارن بعد كل الكتابات). */
    for (const [saleId_, before] of await captureRemainderBefore(tx, projectId)) {
      debtBefore.set(saleId_, before);
    }
    const sales = (await tx`
      SELECT cancelled_on::text AS cancelled_on FROM sale
      WHERE id = ${saleId} AND project_id = ${projectId}
      FOR UPDATE`) as Array<{ cancelled_on: string | null }>;
    const sale = sales[0];
    if (sale === undefined || sale.cancelled_on !== null) reject("E-SALE-STATE");
    const active = await activeQ5Of(tx, projectId, saleId);
    if (active === null) reject("E-SALE-STATE");
    // §5: the new price must cover the sale's total ACTIVE returns.
    if (newPriceFils < (await totalActiveReturnsFils(tx, projectId, saleId))) reject("E-RETURN-AMOUNT");
    const remainderOutstanding = await remainderOutstandingFils(tx, projectId, active.remainderLineId);
    const corrected = buildCorrectedQ5(saleId, active, newPriceFils, remainderOutstanding);
    // The Q20 of the active Q5 (M2.10's mirror builder, original date).
    const mirrors = reversalEntriesOf(await loadActiveReversibleEntries(tx, projectId, active.operationId));
    const q20 = mirrors.find(m => m.entryType === "Q20" && m.reversesEntryId === active.entryId);
    if (q20 === undefined) reject("E-SALE-STATE");
    write.effectiveOn = active.effectiveOn;
    write.balanceLines = corrected.balanceLines;
    if (corrected.remainderLineId !== null) write.balanceLineId = corrected.remainderLineId;
    write.correctsOperationId = active.operationId;
    write.entries = [q20, corrected.entry];
    resolved.oldPriceFils = active.priceFils;
    resolved.correctedOperationId = active.operationId;
  };
}
