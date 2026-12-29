/**
 * M2.10 (Manage v2 phase 2, wave H — spec §5 OP-CANCEL-OPERATION, §4 Q20,
 * §9 INV-2, R-11, R-12; test T35's cancel-side twin): cancel a past
 * operation — Q20 for every ACTIVE entry, no repost.
 *
 * Contract (§5): same validation as OP-CORRECT (the final state must
 * satisfy INV-2 — a cancellation that would drive a balance line or a
 * prepayment negative is E-CORRECTION-BREAKS-BALANCES, e.g. cancelling a
 * prepayment of a delivered sale: PRE would go negative — undo delivery
 * first). Q20 entries cannot be reversed (E-REVERSE-REVERSAL): a
 * cancellation (or any pure-reversal operation) is final, and its own row
 * — kind OP-CANCEL-OPERATION — stays in the log with the cancelled
 * operation it reversed.
 *
 * Cancellable kinds: §5's correctable list. Cancelling a SALE_CREATE runs
 * OP-CANCEL-SALE (with its prepayment questions) — wired in M3.6 through
 * the delegation below; DELIVER has OP-UNDO-DELIVERY (M3.9) and until then
 * answers the generic input rejection here. The phase-2 cancellable kinds
 * are the planner-backed ones plus PREPAYMENT (cancelling needs NO planner
 * — pure reversal — and the INV-2 check guards the delivered case).
 *
 * PURE PLANNER (M1.6 boundary): the Q20 mirrors build in `loadState` from
 * the DB snapshot inside the transaction; the original's row becomes
 * `reversed` with `reversed_by_operation_id` in `extraWrites`; the INV-2
 * check runs in `resultData` after every write — a rejection rolls
 * everything back (R-12).
 */
import type { BuiltLedgerEntry } from "../ledger/index.js";
import { epochMsOf } from "../../shared/index.js";
import { assertCorrectionKeepsBalances, loadActiveReversibleEntries, reversalEntriesOf } from "./correct.js";
import { planCancelSale, type CancelSaleRefundInput } from "./cancelSale.js";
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
  type PlanExtraWrites,
  type PlanResultData,
  type TxQuery,
} from "./support.js";

export interface CancelOperationInput extends OperationContextInput {
  /** The operation to cancel (its CURRENT version). */
  operationId: unknown;
  /** §5 (M3.6): when the target is a SALE_CREATE, the cancel-sale's
   * prepayment questions ride along — the kept amount (default: the whole
   * prepayment) and the refund choice. */
  saleCancel?: { keptFils?: unknown; refund?: CancelSaleRefundInput };
  /** س1 (أمر المالك 29/12/2026 — customer-debt-name): اسم الزبون
   *  الاختياري — يُحفظ على بيع الحركة في المعاملة نفسها (بلا استبدال
   *  اسم موجود)؛ إلغاء قبض/شطب يعيد ديناً على بيع مسلَّم بلا اسم يرفضه
   *  الحارس المشترك E-NAME-REQUIRED-FOR-DEBT ما لم يصل الاسم. */
  customerName?: unknown;
  /** س5 (الأمر نفسه): «تراجع» سريع — يعفي من الاسم بشروطه الأربعة
   *  (تحصيل، آخر عملية على الدين، ≤60 ثانية بساعة السيرفر، والدين كان
   *  مفتوحاً بلا اسم قبلها)؛ وإلا إلغاء عادي بكل قواعده. */
  undo?: unknown;
  /** ساعة السيرفر (epoch ms) يمررها المسار للحساب — المجال بلا ساعة. */
  nowMs?: unknown;
}

/** §5's cancellable kinds in phase 2: the planner-backed correctable kinds
 * plus PREPAYMENT (a pure reversal needs no planner; the INV-2 check
 * guards the delivered-sale case). SALE_CREATE (OP-CANCEL-SALE) and DELIVER
 * (OP-UNDO-DELIVERY) join in phase 3. */
const CANCELLABLE_KINDS: readonly string[] = [
  "OP-EXPENSE",
  "OP-COLLECT",
  "OP-PAY",
  "OP-OWNER-DEPOSIT",
  "OP-OWNER-WITHDRAWAL",
  "OP-TRANSFER",
  "OP-WRITE-OFF",
  "OP-ADD-PRIOR-BALANCE",
  "OP-PREPAYMENT",
  /* #11 (المرحلة 2-ج): المرتجع وتكلفة التوصيل قابلان للإلغاء (spec
   * سطر 480) — عكسٌ خالص؛ INV-2 يمنع ما يكسر التوازن (ردٌّ اندفع). */
  "OP-RETURN",
  "OP-SALE-DELIVERY-COST",
];

/** س1/س5: هوية التكرار — الهدف (+ الاسم الرديف مع الإلغاء، س1 —
 * إعادة الإرسال تحمله ثانية؛ وعلم «التراجع»، س5 — إعادة إرسال التراجع
 * تعاد كما هي). */
function cancelIntentOf(operationId: string, customerName: string | undefined, undo: boolean) {
  return {
    operationId,
    ...(customerName === undefined ? {} : { customerName }),
    ...(undo ? { undo: true } : {}),
  };
}

/**
 * س5 (أمر المالك 29/12/2026 — customer-debt-name): «تراجع» السريع —
 * `undo: true` يعفي من الاسم فقط إن كانت العملية تحصيلاً، وهي آخر عملية
 * على الدين، وعمرها 60 ثانية أو أقل بساعة السيرفر، والدين كان مفتوحاً
 * بلا اسم قبلها (فكرة: رجوع فوري عما حصل للتو على دين قديم بلا اسم).
 * إن لم يتحقق شرط، يُعامل كإلغاء عادي بكل قواعده (ومنها حارس الاسم س1).
 * الزر يأتي مع نقل الشاشات — الحل خادمي فقط.
 */
/** Plan OP-CANCEL-OPERATION: reversal-only, atomic, final. */
export function planCancelOperation(input: CancelOperationInput): OperationPlan {
  const ctx = requireContext(input);
  if (typeof input.operationId !== "string" || input.operationId.length === 0) reject("E-AMOUNT");
  const operationId = input.operationId;
  const customerName = optionalOperationCustomerName(input.customerName);
  const intent = cancelIntentOf(operationId, customerName, input.undo === true);
  const write = {
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    kind: "OP-CANCEL-OPERATION" as const,
    effectiveOn: ctx.today,
    amountFils: 0,
    entries: [] as BuiltLedgerEntry[],
    payload: intent,
    intent,
  };

  // The M3.6 delegation slot: when the target is a SALE_CREATE, loadState
  // swaps the whole plan shape for the cancel-sale's (hooks included).
  const delegated: {
    extraWrites: PlanExtraWrites | undefined;
    resultData: PlanResultData | undefined;
  } = { extraWrites: undefined, resultData: undefined };
  /* س1: لقطة الديون قبل أي كتابة وبيع الحركة الملغاة — الاسم يُحفظ
   * عليه والحارس المشترك يقارن اللقطة بعد كل الكتابات: إلغاء قبض أو
   * شطب يعيد ديناً على بيع مسلَّم بلا اسم → مرفوض ما لم يصل الاسم.
   * س5: إن تحققت شروط «التراجع» السريع، يُعفى الإلغاء من حارس الاسم
   * (الدين القديم بلا اسم يعود كما كان — رجوع فوري لا دين جديد). */
  const stashed: { saleId: string | null; debtBefore: Map<string, number>; undoExempt: boolean } = {
    saleId: null,
    debtBefore: new Map(),
    undoExempt: false,
  };

  return {
    write,
    loadState: cancelOperationLoadState(ctx, input, operationId, write, delegated, stashed),
    extraWrites: async (context): Promise<void> => {
      // The delegated cancel-sale path: the inner hooks own the writes.
      if (delegated.extraWrites !== undefined) {
        await delegated.extraWrites(context);
        return;
      }
      // §5: the cancelled operation becomes reversed, pointed at the
      // cancellation. The WHERE clause arbitrates a concurrent double-hit.
      const updated = (await context.tx`
        UPDATE operation SET status = ${"reversed"}, reversed_by_operation_id = ${context.operationId}
        WHERE project_id = ${ctx.projectId} AND id = ${operationId}
          AND status = ${"active"} AND reversed_by_operation_id IS NULL
        RETURNING id`) as unknown[];
      if (updated.length === 0) reject("E-AMOUNT");
      /* أمر مواعيد الدفع (الجزء 3 — PS-7): عكس العملية أو حذفها يعيد
       * الدفعة التي أغلقتها إلى open — إلغاء مصروف أغلق دفعة يجعلها
       * مستحقة من جديد (لا يُمس المدفوع المرتبط بعمليات قائمة). */
      await context.tx`
        UPDATE payment_occurrence SET status = 'open', operation_id = NULL
        WHERE project_id = ${ctx.projectId} AND operation_id = ${operationId} AND status = 'paid'`;
      /* س1: الاسم المُرسل مع الإلغاء يُحفظ على بيع الحركة (بلا استبدال
       * اسم موجود) — قبل الحارس الذي يقرأه. */
      if (customerName !== undefined && stashed.saleId !== null) {
        await saveCustomerNameOnSale(context.tx, ctx.projectId, stashed.saleId, customerName);
      }
    },
    postWriteGuard: async ({ tx }) => {
      if (stashed.undoExempt) return;
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, stashed.debtBefore);
    },
    // The settled-figure validation on the FINAL state (INV-2) — a
    // cancellation that would break a settled figure rolls back entirely.
    resultData: async (context: { tx: TxQuery; operationId: string; entryIds: string[] }) => {
      if (delegated.resultData !== undefined) {
        return delegated.resultData(context);
      }
      await assertCorrectionKeepsBalances(context.tx, ctx.projectId, context.operationId);
      return undefined;
    },
  };
}

/** «Load state in the transaction» (§14.1): read the original operation,
 * route the SALE_CREATE kind to the cancel-sale delegation, and build the
 * generic Q20 mirrors for every other cancellable kind. */
function cancelOperationLoadState(
  ctx: { projectId: string; createdByAccountId: string; requestId: string; today: string },
  input: CancelOperationInput,
  operationId: string,
  write: {
    entries: BuiltLedgerEntry[];
    effectiveOn: string;
    [key: string]: unknown;
  },
  delegated: { extraWrites: PlanExtraWrites | undefined; resultData: PlanResultData | undefined },
  stashed: { saleId: string | null; debtBefore: Map<string, number>; undoExempt: boolean },
): (tx: TxQuery) => Promise<void> {
  return async (tx: TxQuery) => {
    /* س1: لقطة الديون قبل أي كتابة (الحارس يقارن بعد كل الكتابات). */
    for (const [saleId_, before] of await captureRemainderBefore(tx, ctx.projectId)) {
      stashed.debtBefore.set(saleId_, before);
    }
    const rows = (await tx`
      SELECT kind, status, reversed_by_operation_id, effective_on::text AS effective_on,
             sale_id, balance_line_id, created_at
      FROM operation WHERE project_id = ${ctx.projectId} AND id = ${operationId}`) as Array<{
      kind: string;
      status: string;
      reversed_by_operation_id: string | null;
      effective_on: string;
      sale_id: string | null;
      balance_line_id: string | null;
      created_at: string | number | Date;
    }>;
    const original = rows[0];
    stashed.saleId = original === undefined ? null : original.sale_id;
    /* س5: شروط «التراجع» السريع — تُقيَّم هنا (قبل أي كتابة) على الحالة
     * الحية؛ إن لم تتحقق يبقى الإلغاء عادياً بكل قواعده. */
    if (original !== undefined && input.undo === true) {
      stashed.undoExempt = await undoEligible(tx, ctx.projectId, operationId, original, input.nowMs);
    }
    // An unknown id or an already-reversed version is not cancellable
    // (the log's current version is what gets cancelled).
    requireActiveOriginal(original);
    const kind = String(original!.kind);
    // A pure-reversal operation (OP-CANCEL-OPERATION) cannot be cancelled:
    // its entries are Q20s (E-REVERSE-REVERSAL, §5).
    if (kind === "OP-CANCEL-OPERATION") reject("E-REVERSE-REVERSAL");
    // §5 (M3.6): cancelling a SALE_CREATE runs OP-CANCEL-SALE (the helper).
    if (kind === "OP-SALE-CREATE") {
      const saleId = String(original!.sale_id ?? "");
      if (input.saleCancel === undefined) {
        await rejectUnquestionedPrepayments(tx, ctx.projectId, saleId);
      }
      await delegateToCancelSale(tx, ctx, input, saleId, write, delegated);
      return;
    }
    if (!CANCELLABLE_KINDS.includes(kind)) reject("E-AMOUNT");
    await buildQ20Mirrors(tx, ctx.projectId, operationId, String(original!.effective_on), write);
  };
}

/** An unknown id or an already-reversed version is not cancellable (the
 * log's current version is what gets cancelled). */
function requireActiveOriginal(
  original: { status: string; reversed_by_operation_id: string | null } | undefined,
): void {
  if (original === undefined || original.status !== "active" || original.reversed_by_operation_id !== null) {
    reject("E-AMOUNT");
  }
}

/** #23 (المرحلة 2-ج): طلب عليه دفعة مقدمة فعّالة وإلغاء OP-SALE-CREATE
 * بلا أسئلة saleCancel ← رفض E-AMOUNT (الرمز نفسه الذي يستعمله
 * cancelSale لاختيار الرد الناقص) — لا يُعتبر الدفعة كلها إيراداً بلا
 * سؤال. طلب بلا دفعات يُلغى كما هو. */
async function rejectUnquestionedPrepayments(tx: TxQuery, projectId: string, saleId: string): Promise<void> {
  const prepayments = (await tx`
    SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS pre
    FROM ledger_entry e
    JOIN ledger_posting p ON p.entry_id = e.id AND p.account = 'PRE' AND p.ref_id = ${saleId}
    WHERE e.project_id = ${projectId} AND e.entry_type <> 'Q20'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
    pre: string | number;
  }>;
  if (Number(prepayments[0]?.pre ?? 0) > 0) reject("E-AMOUNT");
}

/** §5 (M3.6): cancelling a SALE_CREATE runs OP-CANCEL-SALE — the plan
 * takes over the cancel-sale's whole shape (its prepayment questions are
 * input.saleCancel). The create row has NO entries to reverse and stays as
 * it is: the sale's cancelled_on is the truth (§3.4/§6). */
async function delegateToCancelSale(
  tx: TxQuery,
  ctx: { projectId: string; createdByAccountId: string; requestId: string; today: string },
  input: CancelOperationInput,
  saleId: string,
  write: Record<string, unknown>,
  delegated: { extraWrites: PlanExtraWrites | undefined; resultData: PlanResultData | undefined },
): Promise<void> {
  if (saleId.length === 0) reject("E-AMOUNT");
  const inner = planCancelSale({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    today: ctx.today,
    saleId,
    ...(input.saleCancel?.keptFils === undefined ? {} : { keptFils: input.saleCancel.keptFils }),
    ...(input.saleCancel?.refund === undefined ? {} : { refund: input.saleCancel.refund }),
  });
  if (inner.loadState !== undefined) await inner.loadState(tx);
  Object.assign(write, inner.write);
  delegated.extraWrites = inner.extraWrites;
  delegated.resultData = inner.resultData;
}

/** The generic path's Q20 mirrors: every active reversible entry of the
 * original, with the ORIGINAL effective dates (§4) — the cancellation is
 * dated by its entries' own dates, so no period moves (R-26). */
async function buildQ20Mirrors(
  tx: TxQuery,
  projectId: string,
  operationId: string,
  effectiveOn: string,
  write: { entries: BuiltLedgerEntry[]; effectiveOn: string },
): Promise<void> {
  const mirrors = reversalEntriesOf(await loadActiveReversibleEntries(tx, projectId, operationId));
  if (mirrors.length === 0) {
    // Nothing reversible: the operation is already a pure reversal or has
    // no active entries — E-REVERSE-REVERSAL for the reversal case.
    reject("E-REVERSE-REVERSAL");
  }
  write.entries = mirrors;
  write.effectiveOn = effectiveOn;
}

/** س5 (أمر المالك 29/12/2026): شروط «التراجع» السريع الأربعة حرفياً —
 * العملية تحصيل (OP-COLLECT)، وهي آخر عملية فعّالة على الدين (أحدث
 * عملية ترحّل AR على السطر)، وعمرها 60 ثانية أو أقل بساعة السيرفر،
 * والدين كان مفتوحاً بلا اسم قبلها (البيع مسلَّم وبلا اسم ومتبقي السطر
 * قبل التحصيل > 0 = المتبقي الآن + ما حصّلته هذه العملية عليه). لا
 * تحصيلاً (أو سداداً أو أي نوع آخر)، أو خط متعدد بلا قفل، أو تجاوزت
 * المهلة، أو الدين لم يكن مفتوحاً بلا اسم قبلها → إلغاء عادي بكل
 * قواعده (ومنها حارس الاسم س1). */
async function undoEligible(
  tx: TxQuery,
  projectId: string,
  operationId: string,
  original: {
    kind: string;
    balance_line_id: string | null;
    created_at: string | number | Date;
  },
  nowMs: unknown,
): Promise<boolean> {
  const gate = undoFormalGate(original, nowMs);
  if (gate === null) return false;
  if (!(await collectIsLatestOnLine(tx, projectId, operationId, gate.lineId))) return false;
  return debtWasOpenNamelessBefore(tx, projectId, operationId, gate);
}

/** الشروط الشكلية: تحصيل على سطر مقفول، عمره 60 ثانية أو أقل بساعة
 * السيرفر (يمررها المسار — رقم صحيح فقط)؛ والميلي ثانية عبر نواة وقت
 * الأعمال وحدها (R2 — لا Date في المجال خارجها). تعيد هوية الفحص (السطر
 * وعمر العملية) عند تحققها. */
function undoFormalGate(
  original: { kind: string; balance_line_id: string | null; created_at: string | number | Date },
  nowMs: unknown,
): { lineId: string; createdAtMs: number } | null {
  if (original.kind !== "OP-COLLECT") return null;
  if (original.balance_line_id === null) return null;
  if (typeof nowMs !== "number" || !Number.isSafeInteger(nowMs)) return null;
  const createdAtMs = epochMsOf(original.created_at);
  if (nowMs - createdAtMs > 60_000) return null;
  return { lineId: original.balance_line_id, createdAtMs };
}

/** «آخر عملية على الدين»: أحدث عملية فعّالة ترحّل AR على السطر هي هذه
 * العملية نفسها — وإلا فقد لمس الدينَ شيءٌ بعدها فلا رجوع سريع. */
async function collectIsLatestOnLine(
  tx: TxQuery,
  projectId: string,
  operationId: string,
  lineId: string,
): Promise<boolean> {
  const latest = (await tx`
    SELECT o.id FROM operation o
    JOIN ledger_entry e ON e.operation_id = o.id
    JOIN ledger_posting p ON p.entry_id = e.id AND p.account = 'AR' AND p.ref_id = ${lineId}
    WHERE o.project_id = ${projectId} AND o.status = 'active'
    ORDER BY o.created_at DESC, o.id DESC LIMIT 1`) as Array<{ id: string }>;
  return latest.length > 0 && String(latest[0]!.id) === operationId;
}

/** «الدين كان مفتوحاً بلا اسم قبلها»: البيع مسلَّم وبلا اسم، ومتبقي
 * السطر قبل التحصيل موجب (المتبقي الآن + ما حصّلته هذه العملية عليه) —
 * وسطر البقية فتحه تسليم أسبق من التحصيل نفسه: التحصيل الفوري الرفيق
 * للتسليم (بيع مدفوع كاملاً لحظة تسليمه) فتح السطر وأغلقه في المعاملة
 * نفسها، فالدين لم يكن «مفتوحاً» قبل التحصيل قط — يُطلب الاسم له. */
async function debtWasOpenNamelessBefore(
  tx: TxQuery,
  projectId: string,
  operationId: string,
  gate: { lineId: string; createdAtMs: number },
): Promise<boolean> {
  const state = (await tx`
    SELECT s.customer_name,
      EXISTS (
        SELECT 1 FROM ledger_entry e
        JOIN operation o ON o.id = e.operation_id
        WHERE o.project_id = ${projectId} AND o.sale_id = s.id AND e.entry_type = 'Q5'
          AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
      ) AS delivered,
      (SELECT origin.created_at FROM operation origin
        WHERE origin.id = l.origin_operation_id) AS origin_created_at,
      COALESCE((
        SELECT SUM(p.delta_minor) FROM ledger_posting p
        WHERE p.project_id = ${projectId} AND p.account = 'AR' AND p.ref_id = ${gate.lineId}
      ), 0)::bigint AS outstanding,
      COALESCE((
        SELECT -SUM(p.delta_minor) FROM ledger_posting p
        JOIN ledger_entry e ON e.id = p.entry_id
        WHERE p.project_id = ${projectId} AND p.account = 'AR' AND p.ref_id = ${gate.lineId}
          AND e.operation_id = ${operationId}
      ), 0)::bigint AS collected
    FROM balance_line l
    JOIN sale s ON s.id = l.sale_id AND s.project_id = l.project_id
    WHERE l.project_id = ${projectId} AND l.id = ${gate.lineId}`) as Array<{
    customer_name: string | null;
    delivered: boolean;
    origin_created_at: string | number | Date | null;
    outstanding: string | number;
    collected: string | number;
  }>;
  const line = state[0];
  if (line === undefined || line.customer_name !== null || !line.delivered) return false;
  if (line.origin_created_at === null) return false;
  const originMs = epochMsOf(line.origin_created_at);
  if (originMs >= gate.createdAtMs) return false;
  return Number(line.outstanding) + Number(line.collected) > 0;
}
