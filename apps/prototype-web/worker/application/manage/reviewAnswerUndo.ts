/**
 * أمر «راجع فلوسك» 29/12/2026 — ر3 («تراجع» عن جواب): الفعل الواحد في
 * السيرفر الذي يستقبل العمليات التي أنشأها طلب واحد، ويعكسها كلها في
 * معاملة واحدة، بالمخططات القائمة (undoDelivery وcancelOperation).
 *
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت1: لم يعد الفعل لجواب المراجعة
 * وحده؛ رسالة «تم الحفظ» بعد كل نموذج تستعمله للعمليات المفردة، فاتسع
 * UNDOABLE_KINDS إلى العمليات المفردة الأربع (OP-OWNER-DEPOSIT و
 * OP-OWNER-WITHDRAWAL وOP-TRANSFER وOP-PREPAYMENT). كل الشروط القائمة
 * كما هي: طلب واحد، و60 ثانية بساعة السيرفر، ولا حركة أحدث، وحارس الاسم.
 *
 * لماذا: «تراجع» يجب أن يعيد كل شيء كما كان، دفعة واحدة — اليوم
 * undo-delivery يعيد الطلب لكنه يُبقي المقبوض دفعة مقدمة (يحوّلها Q4)،
 * وإلغاء 3 دفعات يحتاج 3 طلبات. هنا الترتيب يعكس المشكلة: التحصيل
 * الفوري الرفيق يُلغى أولاً (cancelOperation — المال يخرج من الصندوق
 * والدين يعود لحظياً) ثم undoDelivery يعكس الإيراد ويعيد الطلب مجدولاً
 * فيصفر الدين؛ والنتيجة النهائية = ما قبل الجواب بالضبط.
 *
 * الشروط (نص الأمر): يعمل خلال 60 ثانية بساعة السيرفر، وعلى عمليات
 * المشروع نفسه التي أنشأها طلب واحد (يتحقق منها من حجز idempotency الذي
 * خزّن جواب الطلب نفسه — لا مصدر آخر للهوية)، وبشرط ألا تكون عملية
 * أخرى لمست البيع أو الدين أو الدفعة بعدها (فحص نقاط التماس: البيع
 * والسطر وترحيلات AR/AP/REV/PRE لأثرها). غير ذلك يُرفض برسالة واضحة
 * ولا يتغير شيء (رفضُه يرجع المعاملة كلها بما فيها الحجز).
 *
 * تحصيل دين قديم بلا اسم: الإعفاء نفسه الموجود في undo: true (أمر
 * customer-debt-name، البند س5) بلا توسيع — cancelOperation بundo: true
 * وnowMs بشروطه الأربعة كما هي؛ وإلغاء الطلب نهائي في مايكرو فلا يُبنى
 * له تراجع (OP-CANCEL-SALE خارج الأنواع المقبولة حصراً).
 *
 * س1 (بعد كل الكتابات لا في وسطها — نص الحارس): إلغاء الرفيق داخل هذا
 * الفعل المركّب يُفحص حارس الاسم المشترك في نهاية المعاملة كلها بلقطة
 * بدايتها (بعد undoDelivery صار الطلب مجدولاً فلا دين على مسلَّم بلا
 * اسم) — نفس دلالة الحارس في المسار المفرد، بلا أي تغيير على س5.
 *
 * ت3 («تراجع» عن بيع أو طلب كامل) في saleSaveUndo.ts — يشاركه الفحص
 * المشترك (undoShared.ts) ولا ينسخه.
 */
import type postgres from "postgres";
import { epochMsOf } from "../../../../../src/domain/shared/index.js";
import { reject, requireContext } from "../../../../../src/domain/manage/operations/support.js";
import { planCancelOperation } from "../../../../../src/domain/manage/operations/cancelOperation.js";
import { planUndoDelivery } from "../../../../../src/domain/manage/operations/undoDelivery.js";
import {
  assertNoNamelessDebtIncrease,
  captureRemainderBefore,
} from "../../../../../src/domain/manage/operations/debtNameGuard.js";
import {
  applyManageOperationInTx,
  claimIdempotencyReservation,
  optionsOfPlan,
  requestHashOfBasis,
  storeReservedResponse,
} from "./operationHandler.ts";

/** الأنواع المقبولة حصراً للعكس (نص الأمرين): عمليات جواب المراجعة
 *  الأربع (تسليم وتحصيل وسداد ومصروف) + العمليات المفردة الأربع من ت1
 *  (إيداع المالك وسحبه والتحويل والدفعة المقدمة). إلغاء الطلب نهائي
 *  (OP-CANCEL-SALE) لا «تراجع» عنه، وأي نوع آخر ليس من عمليات الحفظ. */
const UNDOABLE_KINDS: readonly string[] = [
  "OP-DELIVER",
  "OP-COLLECT",
  "OP-PAY",
  "OP-EXPENSE",
  "OP-OWNER-DEPOSIT",
  "OP-OWNER-WITHDRAWAL",
  "OP-TRANSFER",
  "OP-PREPAYMENT",
];

/** مدى البحث عن حجز جواب الطلب (المفتاح) — أوسع قليلاً من مهلة الستين
 *  ثانية ليلتقط الأجوبة عند حدودها قبل رفض المهلة نفسها. */
const ANSWER_SCAN_MS = 90_000;

/** مدخلات الفعل — العمليات التي أنشأها جواب واحد. */
export interface ReviewAnswerUndoInput {
  /* سياق العملية بنمط المجال نفسه (unknown حتى يفحصه requireContext —
   * المسار يمرر جسم الطلب الخام كما في كل عملية). */
  projectId?: unknown;
  createdByAccountId?: unknown;
  requestId?: unknown;
  today?: unknown;
  operationIds: unknown;
  /** ساعة السيرفر (epoch ms) يمررها المسار — المجال بلا ساعة (س5 نفسها). */
  nowMs?: unknown;
}

/** نتيجة الفعل المخزونة مع رد التكرار (تعاد حرفياً عند إعادة الإرسال). */
export interface ReviewAnswerUndoResult {
  /** صفوف العكس الجديدة (OP-CANCEL-OPERATION / OP-UNDO-DELIVERY). */
  operations: Array<{ operationId: string; kind: string }>;
  /** العمليات التي انعكست (جواب المراجعة كله). */
  undone: Array<{ operationId: string; kind: string }>;
}

export type ReviewAnswerUndoOutcome =
  | { outcome: "applied"; result: ReviewAnswerUndoResult }
  | { outcome: "replay"; result: ReviewAnswerUndoResult }
  | { outcome: "conflict"; reason: string };

/** العملية المستهدفة كما حُمِّلت داخل المعاملة. */
interface LoadedOperation {
  operationId: string;
  kind: string;
  saleId: string | null;
  balanceLineId: string | null;
  /** ساعة السيرفر (epoch ms) — مقارنات المهلة واللمس بها. */
  createdAtMs: number;
}

/** المدخلات المتحققة: قائمة معرّفات عمليات فريدة غير فارغة. */
function validatedOperationIds(input: ReviewAnswerUndoInput): string[] {
  if (!Array.isArray(input.operationIds) || input.operationIds.length === 0) {
    reject("E-UNDO-ANSWER-INVALID");
  }
  const seen = new Set<string>();
  for (const id of input.operationIds) {
    if (typeof id !== "string" || id.length === 0) reject("E-UNDO-ANSWER-INVALID");
    if (seen.has(id)) reject("E-UNDO-ANSWER-INVALID");
    seen.add(id);
  }
  return [...seen];
}

/** معرّفات العمليات التي خزّنها جواب طلب واحد — من جسم الرد المخزون في
 *  حجز idempotency نفسه (عملية مفردة، أو رفيق تسليم، أو فعل مركّب). */
function operationIdsOfStoredResponse(body: unknown): string[] {
  if (typeof body !== "string" || body.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  if (parsed === null || typeof parsed !== "object") return [];
  const record = parsed as {
    operationId?: unknown;
    operations?: unknown;
    data?: { companion?: { operationId?: unknown } };
  };
  const ids: string[] = [];
  if (typeof record.operationId === "string") ids.push(record.operationId);
  const companion = record.data?.companion?.operationId;
  if (typeof companion === "string") ids.push(companion);
  if (Array.isArray(record.operations)) {
    for (const op of record.operations) {
      const id = (op as { operationId?: unknown }).operationId;
      if (typeof id === "string") ids.push(id);
    }
  }
  return ids;
}

/** فحص التماس (شرط الأمر الرابع): لا عملية فعّالة أخرى أحدث من الجواب
 *  لمست بيعه أو دينه أو دفعته — البيع والسطر وترحيلات AR/AP/REV/PRE. */
async function laterToucherExists(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  input: {
    projectId: string;
    operationIds: string[];
    maxCreatedAtMs: number;
    saleIds: string[];
    lineIds: string[];
    refs: string[];
  },
): Promise<boolean> {
  const { projectId, operationIds, maxCreatedAtMs, saleIds, lineIds, refs } = input;
  const after = new Date(maxCreatedAtMs);
  if (saleIds.length > 0) {
    const bySale = await tx`
      SELECT o.id FROM operation o
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND o.sale_id IN ${tx(saleIds)}
      LIMIT 1`;
    if (bySale.length > 0) return true;
  }
  if (lineIds.length > 0) {
    const byLine = await tx`
      SELECT o.id FROM operation o
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND o.balance_line_id IN ${tx(lineIds)}
      LIMIT 1`;
    if (byLine.length > 0) return true;
  }
  if (refs.length > 0) {
    const byRef = await tx`
      SELECT o.id FROM operation o
      JOIN ledger_entry e ON e.operation_id = o.id
      JOIN ledger_posting p ON p.entry_id = e.id
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND p.ref_id IN ${tx(refs)}
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
      LIMIT 1`;
    if (byRef.length > 0) return true;
  }
  return false;
}

/** الفعل الواحد: معاملة واحدة (قفل المشروع ← حجز المفتاح ← الفحوص ←
 *  العكس)، وكل رفض يرجعها كلها بما فيها الحجز. */
export async function reviewAnswerUndo(
  sql: postgres.Sql,
  input: ReviewAnswerUndoInput,
): Promise<ReviewAnswerUndoOutcome> {
  /* التحقق الأولي (المدخلات) قبل أي معاملة — رفضه 400 بلا أي صف. */
  const ctx = requireContext(input);
  const operationIds = validatedOperationIds(input);
  const nowMs = typeof input.nowMs === "number" && Number.isSafeInteger(input.nowMs) ? input.nowMs : 0;

  /* بصمة التكرار: نية الفعل — العمليات المستهدفة نفسها. */
  const requestHash = await requestHashOfBasis({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    kind: "OP-REVIEW-ANSWER-UNDO",
    today: ctx.today,
    intent: { operationIds },
  });

  return sql.begin(async tx => {
    /* M-28: قفل المشروع أولاً — نفس ترتيب كل كتابة في المشروع. */
    await tx`SELECT 1 FROM project WHERE id = ${ctx.projectId} FOR NO KEY UPDATE`;
    const claim = await claimIdempotencyReservation(
      tx,
      ctx.projectId,
      ctx.requestId,
      requestHash,
      Date.now(),
    );
    if (claim.outcome === "replay") {
      return { outcome: "replay", result: claim.result as ReviewAnswerUndoResult };
    }
    if (claim.outcome === "conflict") {
      return { outcome: "conflict", reason: claim.reason };
    }

    /* ١. العمليات المستهدفة: كلها موجودة فعّالة غير معكوسة، وأنواعها من
     * جواب مراجعة حصراً — غير ذلك رفض بنيوي واضح ولا يتغير شيء. */
    const loaded = (await tx`
      SELECT id, kind, status, reversed_by_operation_id, sale_id, balance_line_id, created_at
      FROM operation
      WHERE project_id = ${ctx.projectId} AND id IN ${tx(operationIds)}`) as Array<{
      id: string;
      kind: string;
      status: string;
      reversed_by_operation_id: string | null;
      sale_id: string | null;
      balance_line_id: string | null;
      created_at: string | number | Date;
    }>;
    if (loaded.length !== operationIds.length) reject("E-UNDO-ANSWER-INVALID");
    for (const op of loaded) {
      if (op.status !== "active" || op.reversed_by_operation_id !== null) {
        reject("E-UNDO-ANSWER-INVALID");
      }
      if (!UNDOABLE_KINDS.includes(String(op.kind))) reject("E-UNDO-ANSWER-INVALID");
    }
    const byId = new Map<string, LoadedOperation>(
      loaded.map(op => [
        String(op.id),
        {
          operationId: String(op.id),
          kind: String(op.kind),
          saleId: op.sale_id === null ? null : String(op.sale_id),
          balanceLineId: op.balance_line_id === null ? null : String(op.balance_line_id),
          createdAtMs: epochMsOf(op.created_at),
        },
      ]),
    );
    const setOperations = [...byId.values()];

    /* ٢. المهلة: كل عملية عمرها 60 ثانية أو أقل بساعة السيرفر. */
    const minCreatedAtMs = setOperations.reduce(
      (min, op) => Math.min(min, op.createdAtMs),
      Number.POSITIVE_INFINITY,
    );
    const maxCreatedAtMs = setOperations.reduce((max, op) => Math.max(max, op.createdAtMs), 0);
    if (nowMs - minCreatedAtMs > 60_000) reject("E-UNDO-ANSWER-EXPIRED");

    /* ٣. طلب واحد: كل العمليات من حجز جواب واحد — أحدث حجوزات المشروع
     * (بمدى المهلة) وتُطابق مجموعتها المجموعة المستهدفة كلها. */
    const reservations = (await tx`
      SELECT response_body
      FROM manage_v2_idempotency
      WHERE project_id = ${ctx.projectId} AND response_status = 200
        AND created_at >= ${nowMs - ANSWER_SCAN_MS}`) as Array<{ response_body: string }>;
    const fromOneRequest = reservations.some(stored => {
      const ids = new Set(operationIdsOfStoredResponse(stored.response_body));
      return operationIds.every(id => ids.has(id));
    });
    if (!fromOneRequest) reject("E-UNDO-ANSWER-INVALID");

    /* ٤. لا حركة أحدث لمست البيع أو الدين أو الدفعة بعدها. */
    const saleIds = [...new Set(setOperations.map(op => op.saleId).filter(id => id !== null))] as string[];
    const lineIds = [
      ...new Set(setOperations.map(op => op.balanceLineId).filter(id => id !== null)),
    ] as string[];
    const refsRows = (await tx`
      SELECT DISTINCT p.ref_id AS ref
      FROM ledger_posting p
      JOIN ledger_entry e ON e.id = p.entry_id
      WHERE e.project_id = ${ctx.projectId} AND e.operation_id IN ${tx(operationIds)}
        AND p.account IN ('AR', 'AP', 'REV', 'PRE') AND p.ref_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
      ref: string;
    }>;
    const touched = await laterToucherExists(tx, {
      projectId: ctx.projectId,
      operationIds,
      maxCreatedAtMs,
      saleIds,
      lineIds,
      refs: [...new Set(refsRows.map(row => String(row.ref)))],
    });
    if (touched) reject("E-UNDO-ANSWER-BLOCKED");

    /* ٥. العكس بالمخططات القائمة — التسليم أولاً يُكمل رفيقه: إلغاء
     * القبض الفوري (المال يخرج والدين يعود) ثم undoDelivery (الإيراد
     * يعكس والطلب يعود مجدولاً فيصفر الدين). الحارس المشترك س1 يُفحص
     * بعد كل كتابات الفعل بلقطة بدايته — لا في وسطها (نص الحارس). */
    const delivers = setOperations.filter(op => op.kind === "OP-DELIVER");
    const deliverSaleIds = new Set(delivers.map(op => op.saleId).filter(id => id !== null));
    const knownIds = new Set(operationIds);

    /* الرفيق: تحصيل فعّال على بيع التسليم نفسه داخل نافذة الجواب — يُضم
     * للعكس حتى لو لم ترسله الشاشة (التراجع يعيد كل شيء دفعة واحدة). */
    for (const deliver of delivers) {
      if (deliver.saleId === null) continue;
      const companions = (await tx`
        SELECT id, sale_id, balance_line_id
        FROM operation
        WHERE project_id = ${ctx.projectId} AND kind = 'OP-COLLECT' AND status = 'active'
          AND sale_id = ${deliver.saleId} AND created_at >= ${new Date(minCreatedAtMs)}`) as Array<{
        id: string;
        sale_id: string | null;
        balance_line_id: string | null;
      }>;
      for (const companion of companions) {
        const companionId = String(companion.id);
        if (knownIds.has(companionId)) continue;
        knownIds.add(companionId);
        byId.set(companionId, {
          operationId: companionId,
          kind: "OP-COLLECT",
          saleId: companion.sale_id === null ? null : String(companion.sale_id),
          balanceLineId: companion.balance_line_id === null ? null : String(companion.balance_line_id),
          createdAtMs: 0,
        });
      }
    }

    /* الإلغاءات: تحصيل رفيق تسليم (الحارس مؤجل إلى نهاية الفعل)، ثم
     * بقية العمليات كلٌّ بحارسه كاملاً (إعفاء س5 للتحصيل كما هو). ت1:
     * كل نوع غير التسليم يُلغى بالمخطط القائم نفسه (planCancelOperation —
     * الأنواع الأربعة الجديدة كلها من CANCELLABLE_KINDS هناك). */
    const earlyCancels: LoadedOperation[] = [];
    const lateCancels: LoadedOperation[] = [];
    for (const op of byId.values()) {
      if (op.kind === "OP-DELIVER") continue;
      if (op.kind === "OP-COLLECT" && op.saleId !== null && deliverSaleIds.has(op.saleId)) {
        earlyCancels.push(op);
      } else {
        lateCancels.push(op);
      }
    }
    const debtBefore = earlyCancels.length > 0 ? await captureRemainderBefore(tx, ctx.projectId) : null;
    const operations: Array<{ operationId: string; kind: string }> = [];
    const undone: Array<{ operationId: string; kind: string }> = [];
    for (const op of earlyCancels) {
      const plan = planCancelOperation({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        operationId: op.operationId,
        undo: true,
        nowMs,
      });
      /* س1 بعد كل الكتابات لا في وسطها: خطاف الحارس ينفَّذ آخر الفعل. */
      const options = optionsOfPlan(plan);
      delete options.postWriteGuard;
      const result = await applyManageOperationInTx(tx, plan.write, options);
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: op.operationId, kind: op.kind });
    }
    for (const deliver of delivers) {
      if (deliver.saleId === null) reject("E-UNDO-ANSWER-INVALID");
      const plan = planUndoDelivery({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        saleId: deliver.saleId!,
      });
      const result = await applyManageOperationInTx(tx, plan.write, optionsOfPlan(plan));
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: deliver.operationId, kind: deliver.kind });
    }
    for (const op of lateCancels) {
      const plan = planCancelOperation({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        operationId: op.operationId,
        /* التحصيل (دين قديم بلا اسم): إعفاء س5 نفسه بلا توسيع. */
        ...(op.kind === "OP-COLLECT" ? { undo: true as const, nowMs } : {}),
      });
      const result = await applyManageOperationInTx(tx, plan.write, optionsOfPlan(plan));
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: op.operationId, kind: op.kind });
    }
    /* س1 المؤجل: الفحص الواحد بعد كل كتابات الفعل بلقطة بدايته. */
    if (debtBefore !== null) {
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, debtBefore);
    }

    const result: ReviewAnswerUndoResult = { operations, undone };
    await storeReservedResponse(tx, ctx.projectId, ctx.requestId, result);
    return { outcome: "applied", result };
  });
}
