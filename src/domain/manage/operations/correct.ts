/**
 * M2.10 (Manage v2 phase 2, wave H — spec §5 OP-CORRECT, §4 Q20, §9 INV-2,
 * R-11, R-12; tests T5, T29, T35, T52): correction by REVERSAL-AND-REPOST —
 * the generic edit of a past operation.
 *
 * Contract (§5 OP-CORRECT): inputs operation_id + the corrected inputs (the
 * same shape as the original operation's request body). One atomic
 * operation: Q20 for every ACTIVE entry of the original (its own Q20s
 * excluded — a reversal is never reversed: E-REVERSE-REVERSAL), then the
 * corrected operation's entries WITH THE ORIGINAL EFFECTIVE DATE (unless
 * the corrected inputs change the date itself). The original operation row
 * becomes `reversed` with `reversed_by_operation_id` pointing at the
 * correction; the correction row (the operation's CURRENT VERSION, same
 * kind) carries `corrects_operation_id` and can itself be corrected again.
 *
 * The final state must satisfy INV-2 (every balance line and prepayment
 * ≥ 0): T29 — a credit expense a payment already settled against cannot be
 * corrected down (the supplier line would go negative) →
 * E-CORRECTION-BREAKS-BALANCES; T35 — a prepayment of a delivered sale
 * cannot be corrected directly (PRE would go negative; undo delivery
 * first) → E-CORRECTION-BREAKS-BALANCES. The check runs inside the same
 * transaction AFTER every write: a rejection rolls back the reversals too
 * (R-12) — the original stays untouched.
 *
 * Correcting a collection re-applies OP-COLLECT rules to the new inputs
 * (T52: the Q6/Q17 of the old collection reverse first — the line's
 * outstanding is restored — then the new allocation decides). The corrected
 * operation is planned by ITS OWN planner (§5's correctable kinds: EXPENSE,
 * COLLECT, PAY, PREPAYMENT, SALE-DELIVERY-COST, OWNER-DEPOSIT,
 * OWNER-WITHDRAWAL, TRANSFER, WRITE-OFF, ADD-PRIOR-BALANCE — M5.8 joins the
 * two phase-3 sale kinds here, completing the §5 list; RETURN joins with
 * its M5.9 window) — a prepayment of a delivered sale is still rejected
 * here by the §5 rule (T35).
 *
 * PURE PLANNER (M1.6 boundary) with the M2.10 revision phase: the Q20
 * mirrors build in `loadState` (from the DB snapshot, inside the
 * transaction); the corrected operation's planner runs in
 * `revisionEntries` — AFTER the handler has written the reversals, so its
 * state reads see the POST-REVERSAL balances. The handler stays the single
 * ledger writer.
 */
import { localDateInAmman } from "../../shared/index.js";
import { buildLedgerEntry } from "../ledger/index.js";
import { buildReversalEntry } from "../ledger/buildReversalEntry.js";
import type { BuiltLedgerEntry, ReversedLedgerEntry } from "../ledger/index.js";
import { planExpense } from "./expense.js";
import { planCollect } from "./collect.js";
import { planPay } from "./pay.js";
import { planOwnerDeposit, planOwnerWithdrawal } from "./ownerMoney.js";
import { planTransfer } from "./transfer.js";
import { planWriteOff } from "./writeOff.js";
import { planAddPriorBalance } from "./addPriorBalance.js";
import { planPrepayment } from "./prepayment.js";
import { planSaleDeliveryCost } from "./saleDeliveryCost.js";
import { planReturn } from "./saleReturn.js";
import {
  assertNoNamelessDebtIncrease,
  captureRemainderBefore,
  optionalOperationCustomerName,
  saveCustomerNameOnSale,
} from "./debtNameGuard.js";
import {
  reject,
  requireContext,
  type OperationContextInput,
  type OperationPlan,
  type OperationWritePlan,
  type PlanBalanceLine,
  type TxQuery,
} from "./support.js";

export interface CorrectInput extends OperationContextInput {
  /** The operation to correct (its CURRENT version). */
  operationId: unknown;
  /** The corrected inputs — the same shape as the original operation's
   * request body (the kind's fields, optionally effectiveOn to move the
   * date itself). */
  inputs: unknown;
  /** س1 (أمر المالك 29/12/2026 — customer-debt-name): اسم الزبون
   *  الاختياري — يُحفظ على بيع الحركة المصحَّحة في المعاملة نفسها (بلا
   *  استبدال اسم موجود)؛ تصحيح قبض/شطب إلى أقل يعيد ديناً على بيع
   *  مسلَّم بلا اسم فيرفضه الحارس المشترك E-NAME-REQUIRED-FOR-DEBT ما لم
   *  يصل الاسم. */
  customerName?: unknown;
}

/** The original operation row as the correction loads it. */
interface OriginalOperation {
  id: string;
  kind: string;
  effectiveOn: string;
  boxId: string | null;
  saleId: string | null;
  balanceLineId: string | null;
  counterpartyName: string | null;
  category: string | null;
  /** الجزء 3 (PS-7): مرجع الدفعة الذي حملته نية الأصل إن أغلق دفعة —
   * يُحقن في المدخلات المصحَّحة فتتبع الدفعة الإصدار الحالي. */
  paymentOccurrence: { scheduleId: string; dueOn: string } | undefined;
  /** #6 (المرحلة 2-ج): الأصل تحصيل/سداد «مستحق/التزام سابق» — علم
   * المحمولة (payload.priorBalance، وpayload.inputs لأسطر التصحيح
   * القديمة): عكس الأصل يصفّر السطر المنشأ معه فلا يُحقن سطره بل
   * يُعاد إنشاؤه بسطر جديد. */
  priorBalance: boolean;
}

/** #6 (المرحلة 2-ج): شكل المحمولة كما يقرأها loadOriginal — علم المستحق
 * السابق مباشرة أو داخل inputs لأسطر التصحيح القديمة. */
interface PriorPayload {
  paymentOccurrence?: { scheduleId?: unknown; dueOn?: unknown };
  priorBalance?: unknown;
  inputs?: { priorBalance?: unknown } | null;
}

/** §5's correctable kinds whose planners exist — the corrected operation
 * is REBUILT by its own planner. OP-CORRECT itself never appears as a row
 * kind here: the correction row keeps the ORIGINAL's kind (it is the current
 * version of that operation). M5.8 completes the §5 list with the two
 * phase-3 sale kinds (PREPAYMENT/SALE-DELIVERY-COST; RETURN joins with its
 * M5.9 window). */
const CORRECTABLE_PLANNERS: Readonly<Record<string, (input: never) => OperationPlan>> = {
  "OP-EXPENSE": planExpense,
  "OP-COLLECT": planCollect,
  "OP-PAY": planPay,
  "OP-OWNER-DEPOSIT": planOwnerDeposit,
  "OP-OWNER-WITHDRAWAL": planOwnerWithdrawal,
  "OP-TRANSFER": planTransfer,
  "OP-WRITE-OFF": planWriteOff,
  "OP-ADD-PRIOR-BALANCE": planAddPriorBalance,
  "OP-PREPAYMENT": planPrepayment,
  "OP-SALE-DELIVERY-COST": planSaleDeliveryCost,
  "OP-RETURN": planReturn,
};

/** Load the original operation (project-scoped, ACTIVE, not already
 * replaced) — the correction target. */
async function loadOriginal(tx: TxQuery, projectId: string, operationId: string): Promise<OriginalOperation> {
  const rows = (await tx`
    SELECT id, kind, effective_on::text AS effective_on, box_id, sale_id, balance_line_id,
           counterparty_name, category, status, reversed_by_operation_id, payload
    FROM operation WHERE project_id = ${projectId} AND id = ${operationId}`) as Array<{
    id: string;
    kind: string;
    effective_on: string;
    box_id: string | null;
    sale_id: string | null;
    balance_line_id: string | null;
    counterparty_name: string | null;
    category: string | null;
    status: string;
    reversed_by_operation_id: string | null;
    payload: unknown;
  }>;
  const row = rows[0];
  // An unknown id, an already-reversed version or an already-replaced
  // operation is not a correctable CURRENT version (§5: the log's current
  // version is what gets corrected).
  if (row === undefined || row.status !== "active" || row.reversed_by_operation_id !== null) {
    reject("E-AMOUNT");
  }
  /* العمود json يعود سلسلة من مشغّل postgres — يُحلَّل هنا (فاشلًا مغلقًا
   * إلى undefined: حمولة غريبة لا معنى لها لمرجع الدفعة). */
  const rawPayload: unknown = row!.payload;
  const payload =
    typeof rawPayload === "string"
      ? (() => {
          try {
            const parsed: unknown = JSON.parse(rawPayload);
            return parsed !== null && typeof parsed === "object" ? (parsed as PriorPayload) : undefined;
          } catch {
            return undefined;
          }
        })()
      : rawPayload !== null && typeof rawPayload === "object"
        ? (rawPayload as PriorPayload)
        : undefined;
  const occurrence = payload?.paymentOccurrence;
  /* #6 (المرحلة 2-ج): علم «مستحق/التزام سابق» — من المحمولة مباشرة، ومن
   * payload.inputs لأسطر التصحيح القديمة (شكل { operationId, inputs }). */
  const priorBalance = payload?.priorBalance === true || payload?.inputs?.priorBalance === true;
  return {
    id: String(row!.id),
    kind: String(row!.kind),
    effectiveOn: String(row!.effective_on),
    boxId: row!.box_id,
    saleId: row!.sale_id,
    balanceLineId: row!.balance_line_id,
    counterpartyName: row!.counterparty_name,
    category: row!.category,
    paymentOccurrence:
      occurrence !== undefined &&
      typeof occurrence.scheduleId === "string" &&
      typeof occurrence.dueOn === "string"
        ? { scheduleId: occurrence.scheduleId, dueOn: occurrence.dueOn }
        : undefined,
    priorBalance,
  };
}

/** The original's ACTIVE, REVERSIBLE entries (§5: every active entry — with
 * its own Q20s excluded, a reversal is never reversed). */
export async function loadActiveReversibleEntries(
  tx: TxQuery,
  projectId: string,
  operationId: string,
): Promise<ReversedLedgerEntry[]> {
  const entries = (await tx`
    SELECT e.id, e.entry_type, e.effective_on::text AS effective_on
    FROM ledger_entry e
    WHERE e.project_id = ${projectId} AND e.operation_id = ${operationId}
      AND e.entry_type <> 'Q20'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    ORDER BY e.created_at, e.id`) as Array<{ id: string; entry_type: string; effective_on: string }>;
  if (entries.length === 0) return [];
  /* M-21 (أمر المالك 27/12/2026 — خطوة 3): قيود العملية المطلوبة وحدها
   * بـentry_id = ANY(…) (الفهرس موجود) — كان الاستعلام يجلب قيود المشروع
   * كله ثم يرشّحها في الذاكرة لكل تصحيح. */
  const entryIds = entries.map(entry => entry.id);
  const postings = (await tx`
    SELECT entry_id, account, ref_id, category, rev_kind, delta_minor
    FROM ledger_posting
    WHERE project_id = ${projectId} AND entry_id = ANY(${entryIds})`) as Array<{
    entry_id: string;
    account: string;
    ref_id: string | null;
    category: string | null;
    rev_kind: string | null;
    delta_minor: string | number;
  }>;
  return entries.map(entry => ({
    id: String(entry.id),
    entryType: String(entry.entry_type),
    effectiveOn: String(entry.effective_on),
    postings: postings
      .filter(p => p.entry_id === entry.id)
      .map(p => ({
        account: String(p.account),
        ...(p.ref_id !== null ? { refId: String(p.ref_id) } : {}),
        ...(p.category !== null ? { category: String(p.category) } : {}),
        ...(p.rev_kind !== null ? { revKind: String(p.rev_kind) } : {}),
        deltaFils: Number(p.delta_minor),
      })),
  })) as ReversedLedgerEntry[];
}

/** The Q20 mirrors of the original's active reversible entries (§4: every
 * posting negated, the original's effective date, reverses_entry_id set). */
export function reversalEntriesOf(originals: ReversedLedgerEntry[]): BuiltLedgerEntry[] {
  return originals.map(reversed => buildReversalEntry({ type: "Q20", reversed }));
}

/** §5's settled-figure validation: the FINAL state (reversals + repost)
 * must satisfy INV-2 — every balance line and every prepayment ≥ 0. Runs
 * inside the transaction after every write; a violation is
 * E-CORRECTION-BREAKS-BALANCES (T29: a payment already settled against the
 * line; T35's PRE) and rolls the whole correction back. */
export async function assertCorrectionKeepsBalances(
  tx: TxQuery,
  projectId: string,
  correctionOperationId?: string,
): Promise<void> {
  const negative = (await tx`
    SELECT p.account, p.ref_id FROM ledger_posting p
    WHERE p.project_id = ${projectId} AND p.account IN ('AR', 'AP', 'PRE') AND p.ref_id IS NOT NULL
    GROUP BY p.account, p.ref_id
    HAVING SUM(p.delta_minor) < 0`) as Array<{ account: string; ref_id: string }>;
  if (negative.length === 0) return;
  /* M5.9 (P-80): the DEPENDENT operations — the active operations whose
   * postings consume the balance that would go negative (the correction's
   * own Q20 mirrors excluded — they roll back with it). Ids only; the
   * screen renders them as C-10 rows from its own read. */
  const refIds = negative.map(row => row.ref_id);
  const blockers = (await tx`
    SELECT DISTINCT o.id, o.kind, o.effective_on FROM operation o
    JOIN ledger_entry e ON e.operation_id = o.id
    JOIN ledger_posting p ON p.entry_id = e.id
    WHERE o.project_id = ${projectId} AND o.id <> ${correctionOperationId ?? ""}
      AND o.status = 'active' AND p.account IN ('AR', 'AP', 'PRE')
      AND p.ref_id = ANY(${refIds}) AND p.delta_minor < 0
    ORDER BY o.effective_on, o.id`) as Array<{ id: string; kind: string; effective_on: string | Date }>;
  reject("E-CORRECTION-BREAKS-BALANCES", {
    operations: blockers.map(row => ({
      operationId: String(row.id),
      kind: String(row.kind),
      /* التاريخ الخام من الدومين: نواة التاريخ المشتركة تحوّله (R5). */
      effectiveOn: localDateInAmman(row.effective_on),
    })),
  });
}

/** T35: a prepayment whose sale is already delivered cannot be corrected
 * directly (PRE would go negative — undo delivery first).
 * #29 (المرحلة 2-ج): الرفض يحمل قائمة الحركات المعتمِدة — عملية
 * التسليم الفعّالة نفسها — بالشكل نفسه الذي تبنيه
 * assertCorrectionKeepsBalances (P-80 كامل). */
async function assertPrepaymentNotDelivered(
  tx: TxQuery,
  projectId: string,
  saleId: string | null,
): Promise<void> {
  if (saleId === null) return;
  const delivered = (await tx`
    SELECT o.id, o.kind, o.effective_on FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id AND o.project_id = e.project_id
    JOIN ledger_posting p ON p.entry_id = e.id AND p.account = 'REV' AND p.ref_id = ${saleId}
    WHERE e.project_id = ${projectId} AND e.entry_type = 'Q5'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    LIMIT 1`) as Array<{ id: string; kind: string; effective_on: string | Date }>;
  if (delivered.length > 0) {
    reject("E-CORRECTION-BREAKS-BALANCES", {
      operations: delivered.map(row => ({
        operationId: String(row.id),
        kind: String(row.kind),
        /* التاريخ الخام من الدومين: نواة التاريخ المشتركة تحوّله (R5). */
        effectiveOn: localDateInAmman(row.effective_on),
      })),
    });
  }
}

/** The sale-bound kinds: the ORIGINAL's sale rides along (the correction
 * never moves the target — M5.8). */
const SALE_BOUND_KINDS: ReadonlySet<string> = new Set([
  "OP-PREPAYMENT",
  "OP-SALE-DELIVERY-COST",
  "OP-RETURN",
]);

/** The line-bound kinds: the ORIGINAL's balance line rides along (M5.9 —
 * WRITE-OFF explicitly, and COLLECT/PAY when the original was locked on a
 * line, §5/T52). */
const LINE_BOUND_KINDS: ReadonlySet<string> = new Set(["OP-WRITE-OFF", "OP-COLLECT", "OP-PAY"]);

/** M5.8: the corrected operation's planner inputs — the corrected inputs
 * over the shared context, the ORIGINAL effective date (§5: unless the
 * corrected inputs move the date itself), and the ORIGINAL's target ids
 * (sale / line / counterparty) when the corrected inputs omit them: the
 * correction never moves the target, only the amounts. */
function subInputsOf(
  ctx: { projectId: string; createdByAccountId: string; requestId: string; today: string },
  original: OriginalOperation,
  inputs: Record<string, unknown>,
): Record<string, unknown> {
  const subInputs: Record<string, unknown> = {
    ...inputs,
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    today: ctx.today,
    effectiveOn: inputs.effectiveOn ?? original.effectiveOn,
  };
  if (SALE_BOUND_KINDS.has(original.kind) && original.saleId !== null && inputs.saleId === undefined) {
    subInputs.saleId = original.saleId;
  }
  if (
    LINE_BOUND_KINDS.has(original.kind) &&
    !original.priorBalance &&
    original.balanceLineId !== null &&
    inputs.balanceLineId === undefined
  ) {
    subInputs.balanceLineId = original.balanceLineId;
  }
  /* #6 (المرحلة 2-ج): تصحيح تحصيل/سداد «مستحق/التزام سابق» — لا يُحقن
   * سطر الأصل (عكسه يصفّره معه فلا تحصيل عليه)، والعلم يُثبَّت فوق أي
   * قيمة مرسلة فيمرّ الاسم (injectOriginalCounterparty تحت) وينشأ سطر
   * جديد؛ وإن كانت على السطر القديم حركات ثانية رفض INV-2 بقائمتها
   * (assertCorrectionKeepsBalances) كما هو. */
  if ((original.kind === "OP-COLLECT" || original.kind === "OP-PAY") && original.priorBalance) {
    delete subInputs.balanceLineId;
    subInputs.priorBalance = true;
  }
  injectOriginalCounterparty(original, inputs, subInputs);
  /* الجزء 3 (PS-7): مرجع الدفعة الذي أغلقه الأصل يرافق المدخلات المصحَّحة
   * إن لم ترسلها — فتتبع الدفعة الإصدار الحالي بعد إعادة الفتح أعلاه. */
  if (original.kind === "OP-EXPENSE" && original.paymentOccurrence !== undefined) {
    subInputs.paymentOccurrence = original.paymentOccurrence;
  }
  /* #29 (المرحلة 2-ج): تصحيح الشطب على sale_remainder — تاريخ الأصل
   * يُمرَّر في حقل داخلي يُكتب هنا بعد نسخ جسم الطلب، فلا يُقرأ من
   * الجسم أبداً (قيمته من الحركة الأصلية حصراً)؛ الشطب الجديد يبقى
   * على تاريخ اليوم (spec §4) والتصحيح يبقي تاريخه الأصلي (سطر 475). */
  if (original.kind === "OP-WRITE-OFF") {
    subInputs.originalEffectiveOn = original.effectiveOn;
  }
  /* #5 (المرحلة 2-ج): تصحيح «مستحق/التزام سابق» — تاريخ النشوء يبقى
   * الأصلي ما لم يغيّره المستخدم (originOn الأصل = effectiveOn الحركة
   * نفسها في هذا النوع، فلا سطر مفتوح ثانٍ ولا تاريخ يعود لليوم). */
  if (original.kind === "OP-ADD-PRIOR-BALANCE") {
    subInputs.originOn = inputs.originOn ?? original.effectiveOn;
  }
  return subInputs;
}

/** اسم الطرف الأصلي حين تطلبه مخطط المصحَّح ولم يُرسل: EXPENSE بمورده
 * (آجل) وCOLLECT/PAY باسمه حين لم تُقفل على خط — صف الحركة يحمل الأصل
 * على أي حال (§3.7). */
function injectOriginalCounterparty(
  original: OriginalOperation,
  inputs: Record<string, unknown>,
  subInputs: Record<string, unknown>,
): void {
  if (original.counterpartyName === null) return;
  if (original.kind === "OP-EXPENSE" && inputs.supplierName === undefined) {
    subInputs.supplierName = original.counterpartyName;
    return;
  }
  const lineLocked = subInputs.balanceLineId !== undefined;
  if (
    (original.kind === "OP-COLLECT" || original.kind === "OP-PAY") &&
    !lineLocked &&
    inputs.counterpartyName === undefined
  ) {
    subInputs.counterpartyName = original.counterpartyName;
  }
}

/** The correction's FIRST phase, inside the transaction: the kind gate
 * (with T35's prepayment rule), the Q20 mirrors of the original's active
 * reversible entries, and the corrected operation's plan (its own loadState
 * is deferred to the revision phase — the post-reversal state). Fills the
 * correction's write and returns the sub-plan. */
async function buildCorrection(
  tx: TxQuery,
  ctx: { projectId: string; createdByAccountId: string; requestId: string; today: string },
  operationId: string,
  inputs: Record<string, unknown>,
  write: OperationWritePlan,
  stash: { saleId: string | null; debtBefore: Map<string, number> },
): Promise<OperationPlan> {
  /* س1: لقطة الديون قبل أي كتابة (الحارس يقارن بعد كل الكتابات) وبيع
   * الحركة المصحَّحة — الاسم المُرسل يُحفظ عليه. */
  for (const [saleId_, before] of await captureRemainderBefore(tx, ctx.projectId)) {
    stash.debtBefore.set(saleId_, before);
  }
  const original = await loadOriginal(tx, ctx.projectId, operationId);
  stash.saleId = original.saleId;
  // Kind routing + the T35 prepayment rule: a prepayment of a DELIVERED
  // sale is rejected up front; undelivered it corrects through its own
  // planner (M5.8) — which re-validates the sale state against the
  // post-reversal snapshot in the revision phase.
  if (original.kind === "OP-PREPAYMENT") {
    await assertPrepaymentNotDelivered(tx, ctx.projectId, original.saleId);
  }
  if (original.kind === "OP-CANCEL-OPERATION") reject("E-REVERSE-REVERSAL");
  const planner = CORRECTABLE_PLANNERS[original.kind];
  if (planner === undefined) reject("E-AMOUNT");

  // The Q20 mirrors of the original's active reversible entries.
  write.entries = reversalEntriesOf(await loadActiveReversibleEntries(tx, ctx.projectId, operationId));

  // The corrected operation: its OWN planner, the ORIGINAL effective date
  // unless the corrected inputs move the date itself (§5). A corrected
  // WRITE-OFF states its amount explicitly (its default resolves only
  // against the post-reversal outstanding, which the operation row —
  // written before the revision phase — could not carry).
  if (original.kind === "OP-WRITE-OFF" && inputs.amountFils === undefined) reject("E-AMOUNT");
  const subPlan = planner(subInputsOf(ctx, original, inputs) as never);

  // The correction row: the operation's CURRENT VERSION — same kind, the
  // corrected amount and date. #4 (المرحلة 2-أ): لا نسخ لقيم الأصل
  // (الصندوق والسطر والاسم والتصنيف) — تُحدَّث من subPlan.write داخل
  // المعاملة نفسها بعد اشتغال revisionEntries (أنظر planCorrect) حين
  // يكون قد حسم كل حقوله على حالة ما بعد العكس.
  write.kind = subPlan.write.kind;
  write.effectiveOn = subPlan.write.effectiveOn;
  write.amountFils = subPlan.write.amountFils;
  return subPlan;
}

/** Validate the correction request's own shape: a target operation id and
 * a corrected-inputs object. */
function requireCorrectionTarget(input: CorrectInput): {
  operationId: string;
  inputs: Record<string, unknown>;
} {
  if (typeof input.operationId !== "string" || input.operationId.length === 0) reject("E-AMOUNT");
  if (input.inputs === null || typeof input.inputs !== "object" || Array.isArray(input.inputs))
    reject("E-AMOUNT");
  return { operationId: input.operationId, inputs: input.inputs as Record<string, unknown> };
}

/** أمر مواعيد الدفع (الجزء 3 — PS-7 مع التصحيح): عكس الأصل يعيد الدفعة
 * التي أغلقها إلى open، ثم يعيد مصحَّح العمليات إغلاقها (إن كان لا يزال
 * يدفع) بمعرّف التصحيح — الإصدار الحالي — فتتبع الدفعة آخر نسخة، والمبلغ
 * يُحدَّث بالمبلغ المصحَّح. تصحيح إلى آجل لا يعيد الإغلاق فتبقى الدفعة
 * مفتوحة (لم يُدفع شيء). */
function reopenThenFollowOccurrences(
  tx: TxQuery,
  ctx: { projectId: string },
  originalOperationId: string,
  correctionId: string,
  subPlan: OperationPlan | undefined,
): Promise<void> {
  return (async () => {
    await tx`
      UPDATE payment_occurrence SET status = 'open', operation_id = NULL
      WHERE project_id = ${ctx.projectId} AND operation_id = ${originalOperationId} AND status = 'paid'`;
    if (subPlan?.extraWrites !== undefined) {
      await subPlan.extraWrites({ tx, operationId: correctionId, entryIds: [] });
    }
  })();
}

/** Plan OP-CORRECT (the generic edit): reversal-and-repost in ONE atomic
 * operation over the M2.4 handler. */
export function planCorrect(input: CorrectInput): OperationPlan {
  const ctx = requireContext(input);
  const { operationId, inputs } = requireCorrectionTarget(input);
  const customerName = optionalOperationCustomerName(input.customerName);

  // Idempotency identity (R-25): the target + the corrected inputs (+ the
  // optional debt name riding the request, س1 — a retry carries it again).
  const intent = {
    operationId,
    inputs,
    ...(customerName === undefined ? {} : { customerName }),
  };
  // Filled by loadState — the handler reads them after the hook.
  const write: OperationWritePlan = {
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    kind: "OP-EXPENSE",
    effectiveOn: ctx.today,
    amountFils: 0,
    correctsOperationId: operationId,
    entries: [] as BuiltLedgerEntry[],
    payload: intent,
    intent,
  };

  // The corrected operation's plan — built in loadState (kind known there),
  // its loadState deferred to revisionEntries (post-reversal state).
  let subPlan: OperationPlan | undefined;
  /* س1: بيع الحركة المصحَّحة ولقطة الديون قبل أي كتابة — الحارس المشترك
   * يقارنها بعد كل الكتابات (تصحيح إلى أقل يعيد ديناً). */
  const stash: { saleId: string | null; debtBefore: Map<string, number> } = {
    saleId: null,
    debtBefore: new Map(),
  };

  return {
    write,
    loadState: async (tx: TxQuery): Promise<void> => {
      subPlan = await buildCorrection(tx, ctx, operationId, inputs, write, stash);
    },
    extraWrites: async ({ tx, operationId: correctionId }): Promise<void> => {
      // §5: the original becomes reversed, pointed at its replacement. The
      // WHERE clause arbitrates a concurrent double-correction.
      const updated = (await tx`
        UPDATE operation SET status = ${"reversed"}, reversed_by_operation_id = ${correctionId}
        WHERE project_id = ${ctx.projectId} AND id = ${operationId}
          AND status = ${"active"} AND reversed_by_operation_id IS NULL
        RETURNING id`) as unknown[];
      if (updated.length === 0) reject("E-AMOUNT");
      /* س1: الاسم المُرسل مع التصحيح يُحفظ على بيع الحركة (بلا استبدال
       * اسم موجود) — قبل الحارس الذي يقرأه. */
      if (customerName !== undefined && stash.saleId !== null) {
        await saveCustomerNameOnSale(tx, ctx.projectId, stash.saleId, customerName);
      }
      /* PS-7 (أعلاه): الدفعة تُفتح ثم تتبع الإصدار الحالي إن كان لا يزال يدفع. */
      await reopenThenFollowOccurrences(tx, ctx, operationId, correctionId, subPlan);
    },
    postWriteGuard: async ({ tx }) => {
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, stash.debtBefore);
    },
    // The correction's SECOND phase: the corrected operation's planner sees
    // the POST-REVERSAL state (T52); the handler writes what it returns.
    revisionEntries: async ({
      tx,
      operationId: correctionId,
    }: {
      tx: TxQuery;
      operationId: string;
      entryIds: string[];
    }) => {
      if (subPlan?.loadState !== undefined) {
        await subPlan.loadState(tx);
      }
      /* #4 (المرحلة 2-أ): بعد اشتغال revisionEntries — داخل المعاملة
       * نفسها — يُحدَّث سطر التصحيح من subPlan.write: الصندوق والطلب
       * والخط والطرف والتصنيف والملاحظة والمبلغ وتكلفة التوصيل والتاريخ
       * والحمولة (= مدخلات العملية الفرعية؛ والربط بالأصل محفوظ بعمود
       * corrects_operation_id). بصمة منع التكرار (intent) لا تتغير —
       * الحجز قد تم بها. لا منع في القاعدة لتحديث هذا السطر: هو داخل
       * معاملة الإدراج نفسها قبل الالتزام. */
      if (subPlan !== undefined) {
        const sub = subPlan.write;
        /* التحصيل/السداد/الإعدام المقفولة على خط: مخططها يضبط
         * balance_line_id ولا يضبط اسم الطرف (هدفها بالمعرّف) — يُقرأ من
         * الخط الهدف نفسه (الحقيقة الحية، لا نسخ قيم الأصل) فيبقى السجل
         * والتفاصيل معروضَي الاسم بعد التصحيح. */
        let counterpartyName = sub.counterpartyName ?? null;
        if (counterpartyName === null && sub.balanceLineId !== undefined) {
          const lineNames = (await tx`
            SELECT counterparty_name FROM balance_line
            WHERE project_id = ${ctx.projectId} AND id = ${sub.balanceLineId}`) as Array<{
            counterparty_name: string | null;
          }>;
          const lineName = lineNames[0]?.counterparty_name ?? null;
          if (lineName !== null && lineName.length > 0) counterpartyName = lineName;
        }
        await tx`
          UPDATE operation SET
            box_id = ${sub.boxId ?? null},
            sale_id = ${sub.saleId ?? null},
            balance_line_id = ${sub.balanceLineId ?? null},
            counterparty_name = ${counterpartyName},
            category = ${sub.category ?? null},
            note = ${sub.note ?? null},
            amount_minor = ${sub.amountFils},
            delivery_cost_minor = ${sub.deliveryCostFils ?? null},
            effective_on = ${sub.effectiveOn},
            payload = ${sub.payload === undefined ? null : JSON.stringify(sub.payload)}
          WHERE project_id = ${ctx.projectId} AND id = ${correctionId}`;
      }
      return {
        entries: subPlan?.write.entries ?? [],
        ...(subPlan?.write.balanceLines === undefined
          ? {}
          : { balanceLines: subPlan.write.balanceLines as PlanBalanceLine[] }),
      };
    },
    // The settled-figure validation (INV-2 on the final state), then the
    // corrected operation's own result data (warnings / messages) — both
    // inside the same transaction.
    resultData: async ({
      tx,
      operationId: correctionId,
      entryIds,
    }: {
      tx: TxQuery;
      operationId: string;
      entryIds: string[];
    }): Promise<Record<string, unknown> | undefined> => {
      await assertCorrectionKeepsBalances(tx, ctx.projectId, correctionId);
      return subPlan?.resultData === undefined
        ? undefined
        : subPlan.resultData({ tx, operationId: correctionId, entryIds });
    },
  };
}
