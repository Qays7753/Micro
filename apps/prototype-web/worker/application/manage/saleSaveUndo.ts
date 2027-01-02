/**
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت3: «تراجع» عن بيع أو طلب كامل.
 * الفعل الواحد في السيرفر الذي يعكس عمليات حفظ البيع كلها في معاملة واحدة
 * بالمخططات القائمة — «لا تنشئ طريقاً ثانياً للعكس»: الأساس هو الفعل
 * reviewAnswerUndo.ts (ر3) وفحصه المشترك في undoShared.ts، وهذا الفعل
 * يوسعه إلى البيع الكامل بمدخل saleId لا قائمة عمليات.
 *
 * لماذا saleId: «حفظ وتم التسليم» طلب واحد، لكن «حفظ فقط» قد يرسل حتى 3
 * طلبات (إنشاء، ودفعة مقدمة، وتكلفة توصيل) — فالمدخل البيع نفسه، ولكي
 * يثبت السيرفر أن العمليات من الحفظ نفسه ترسل الشاشة معرّفات طلباتها
 * ويطابقها مع حجوزات manage_v2_idempotency (جسم الرد المخزون يحمل
 * معرّفات العمليات).
 *
 * الشروط (نص الأمر): كل العمليات الفعّالة على البيع من أنواع الحفظ
 * حصراً (OP-SALE-CREATE وOP-DELIVER وOP-COLLECT وOP-PREPAYMENT و
 * OP-SALE-DELIVERY-COST وOP-WRITE-OFF)، وعمر أول عملية 60 ثانية أو أقل
 * بساعة السيرفر، ولا عملية أحدث لمست البيع أو الدين (فحص التماس
 * المشترك)، ولم يُعدَّل البيع بعد حفظه (updated_at بعد آخر عملية حفظ
 * بهامش ثانية واحدة لفارق ساعة قاعدة البيانات عن ساعة العامل). غير ذلك
 * يُرفض ولا يتغير شيء (رفضُه يرجع المعاملة كلها بما فيها الحجز). رموز الرفض
 * هي رموز «تراجع» جواب المراجعة القائمة نفسها (E-UNDO-ANSWER-EXPIRED /
 * BLOCKED / INVALID) — نصوصها العربية في الكتالوج مناسبة لهذا الفعل، فلا
 * رمز جديد بلا نص.
 *
 * ترتيب العكس (نص الأمر — والترتيب جوهري): التحصيل والشطب وتكلفة التوصيل
 * أولاً (planCancelOperation) حتى لا يجد undoDelivery تحصيلات فعّالة
 * فيترك مالها دفعة مقدمة (Q4)؛ ثم التسليم (planUndoDelivery)؛ ثم الدفعة
 * المقدمة؛ ثم إلغاء الإنشاء (planCancelSale عبر التفويض القائم) والمتبقي
 * من الدفعات المقدمة صفر. حارس الاسم يُفحص مرة واحدة في النهاية بلقطة
 * بداية الفعل كما في reviewAnswerUndo.ts. البيع يبقى في السجل ملغياً
 * ورقمه لا يُعاد استعماله (لا حذف).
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
import { SaleNotFound } from "./saleEdits.js";
import {
  applyManageOperationInTx,
  claimIdempotencyReservation,
  withinTransaction,
  type ManageSql,
  optionsOfPlan,
  requestHashOfBasis,
  storeReservedResponse,
} from "./operationHandler.ts";
import { activeRefsOfOperations, laterToucherExists, operationIdsOfStoredResponse } from "./undoShared.ts";

/** أنواع حفظ البيع المقبولة حصراً (نص الأمر) — أي نوع آخر على البيع ليس
 *  من الحفظ فيُرفض الفعل كله. */
const UNDOABLE_KINDS: readonly string[] = [
  "OP-SALE-CREATE",
  "OP-DELIVER",
  "OP-COLLECT",
  "OP-PREPAYMENT",
  "OP-SALE-DELIVERY-COST",
  "OP-WRITE-OFF",
];

/** أنواع العمليات المفردة التي تنعكس مع البيع (أنواع «تراجع» جواب المراجعة نفسها). */
const STANDALONE_KINDS: readonly string[] = [
  "OP-COLLECT",
  "OP-PAY",
  "OP-EXPENSE",
  "OP-OWNER-DEPOSIT",
  "OP-OWNER-WITHDRAWAL",
  "OP-TRANSFER",
  "OP-PREPAYMENT",
];

/** مهلة «تراجع» الحفظ — 60 ثانية بساعة السيرفر (نص الأمر). */
const WINDOW_MS = 60_000;

/** هامش «عُدّل البيع بعد حفظه»: ساعة قاعدة البيانات (updated_at) قد تتقدم
 *  على ساعة العامل (created_at) بماللي ثوانٍ داخل الحفظ نفسه. */
const EDIT_TOLERANCE_MS = 1_000;

export interface SaleSaveUndoInput {
  /* سياق العملية بنمط المجال نفسه (unknown حتى يفحصه requireContext —
   * المسار يمرر جسم الطلب الخام كما في كل عملية). */
  projectId?: unknown;
  createdByAccountId?: unknown;
  requestId?: unknown;
  today?: unknown;
  saleId: unknown;
  /** معرّفات طلبات الحفظ نفسها (1 لـ«حفظ وتم التسليم»، وحتى 3 لـ«حفظ فقط»). */
  requestIds: unknown;
  /** عمليات مفردة من الحفظ نفسه خارج هذا البيع (بطاقة «اسأل» ببيع وتحصيل):
   *  تنعكس مع البيع في المعاملة نفسها — الكل أو لا شيء (أمر 1/1/2027، البند 4). */
  operationIds?: unknown;
  /** ساعة السيرفر (epoch ms) يمررها المسار — المجال بلا ساعة (س5 نفسها). */
  nowMs?: unknown;
}

/** نتيجة الفعل المخزونة مع رد التكرار (تعاد حرفياً عند إعادة الإرسال). */
export interface SaleSaveUndoResult {
  saleId: string;
  /** صفوف العكس الجديدة (OP-CANCEL-OPERATION / OP-UNDO-DELIVERY / OP-CANCEL-SALE). */
  operations: Array<{ operationId: string; kind: string }>;
  /** عمليات الحفظ التي انعكست. */
  undone: Array<{ operationId: string; kind: string }>;
}

export type SaleSaveUndoOutcome =
  | { outcome: "applied"; result: SaleSaveUndoResult }
  | { outcome: "replay"; result: SaleSaveUndoResult }
  | { outcome: "conflict"; reason: string };

/** العملية الفعّالة على البيع كما حُمِّلت داخل المعاملة. */
interface LoadedOperation {
  operationId: string;
  kind: string;
  balanceLineId: string | null;
  createdAtMs: number;
}

/** معرّفات العمليات المفردة إن أُرسلت: فريدة غير فارغة، أو لا شيء. */
function validatedOperationIds(input: SaleSaveUndoInput): string[] {
  if (input.operationIds === undefined) return [];
  if (!Array.isArray(input.operationIds) || input.operationIds.length === 0) reject("E-UNDO-ANSWER-INVALID");
  const seen = new Set<string>();
  for (const id of input.operationIds) {
    if (typeof id !== "string" || id.length === 0) reject("E-UNDO-ANSWER-INVALID");
    if (seen.has(id)) reject("E-UNDO-ANSWER-INVALID");
    seen.add(id);
  }
  return [...seen];
}

/** المدخلات المتحققة: معرّفات طلبات حفظ فريدة غير فارغة. */
function validatedRequestIds(input: SaleSaveUndoInput): string[] {
  if (!Array.isArray(input.requestIds) || input.requestIds.length === 0) {
    reject("E-UNDO-ANSWER-INVALID");
  }
  const seen = new Set<string>();
  for (const id of input.requestIds) {
    if (typeof id !== "string" || id.length === 0) reject("E-UNDO-ANSWER-INVALID");
    if (seen.has(id)) reject("E-UNDO-ANSWER-INVALID");
    seen.add(id);
  }
  return [...seen];
}

/** الفعل الواحد: معاملة واحدة (قفل المشروع ← حجز المفتاح ← الفحوص ←
 *  العكس)، وكل رفض يرجعها كلها بما فيها الحجز. */
export async function saleSaveUndo(sql: ManageSql, input: SaleSaveUndoInput): Promise<SaleSaveUndoOutcome> {
  /* التحقق الأولي (المدخلات) قبل أي معاملة — رفضه 400 بلا أي صف. */
  const ctx = requireContext(input);
  if (typeof input.saleId !== "string" || input.saleId.length === 0) reject("E-UNDO-ANSWER-INVALID");
  const saleId = input.saleId;
  const requestIds = validatedRequestIds(input);
  const requestedOperationIds = validatedOperationIds(input);
  const nowMs = typeof input.nowMs === "number" && Number.isSafeInteger(input.nowMs) ? input.nowMs : 0;

  /* بصمة التكرار: نية الفعل — البيع ومعرّفات طلبات حفظه. */
  const requestHash = await requestHashOfBasis({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    kind: "OP-SALE-SAVE-UNDO",
    today: ctx.today,
    intent: { saleId, requestIds, operationIds: requestedOperationIds },
  });

  return withinTransaction(sql, async tx => {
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
      return { outcome: "replay", result: claim.result as SaleSaveUndoResult };
    }
    if (claim.outcome === "conflict") {
      return { outcome: "conflict", reason: claim.reason };
    }

    /* ٠. البيع مشروع المتصل وحده — بيع حساب آخر هو 404 (SaleNotFound
     * يحوّله المسار إلى not_found كما في مسارات البيع الأخرى). */
    const saleRows = (await tx`
      SELECT cancelled_on::text AS cancelled_on, updated_at
      FROM sale WHERE id = ${saleId} AND project_id = ${ctx.projectId}`) as Array<{
      cancelled_on: string | null;
      updated_at: string | number | Date;
    }>;
    const sale = saleRows[0];
    if (sale === undefined) throw new SaleNotFound();
    /* بيع ملغٍ لا يُتراجع عنه مرتين (الإلغاء من السجل قائم وخارج الأمر). */
    if (sale.cancelled_on !== null) reject("E-UNDO-ANSWER-INVALID");

    /* ١. كل العمليات الفعّالة على البيع — أنواعها من أنواع الحفظ حصراً. */
    const loaded = (await tx`
      SELECT id, kind, status, balance_line_id, created_at
      FROM operation
      WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId} AND status = 'active'`) as Array<{
      id: string;
      kind: string;
      status: string;
      balance_line_id: string | null;
      created_at: string | number | Date;
    }>;
    if (loaded.length === 0) reject("E-UNDO-ANSWER-INVALID");
    for (const op of loaded) {
      if (!UNDOABLE_KINDS.includes(String(op.kind))) reject("E-UNDO-ANSWER-INVALID");
    }
    const saleOperations: LoadedOperation[] = loaded.map(op => ({
      operationId: String(op.id),
      kind: String(op.kind),
      balanceLineId: op.balance_line_id === null ? null : String(op.balance_line_id),
      createdAtMs: epochMsOf(op.created_at),
    }));
    /* ١ب. العمليات المفردة من الحفظ نفسها خارج البيع: كلها فعّالة غير معكوسة،
     * من الأنواع المفردة، وليست على بيع آخر — وإلا رفض كله ولا يتغير شيء. */
    const standalone =
      requestedOperationIds.length === 0
        ? []
        : ((await tx`
      SELECT id, kind, status, reversed_by_operation_id, sale_id, balance_line_id, created_at
      FROM operation
      WHERE project_id = ${ctx.projectId} AND id IN ${tx(requestedOperationIds)}`) as Array<{
            id: string;
            kind: string;
            status: string;
            reversed_by_operation_id: string | null;
            sale_id: string | null;
            balance_line_id: string | null;
            created_at: string | number | Date;
          }>);
    if (
      standalone.length !==
      requestedOperationIds.filter(id => !saleOperations.some(op => op.operationId === id)).length
    )
      reject("E-UNDO-ANSWER-INVALID");
    for (const op of standalone) {
      if (op.status !== "active" || op.reversed_by_operation_id !== null) reject("E-UNDO-ANSWER-INVALID");
      if (!STANDALONE_KINDS.includes(String(op.kind))) reject("E-UNDO-ANSWER-INVALID");
      if (op.sale_id !== null && op.sale_id !== saleId) reject("E-UNDO-ANSWER-INVALID");
    }
    const standaloneOperations: LoadedOperation[] = standalone
      .filter(op => !saleOperations.some(sale => sale.operationId === String(op.id)))
      .map(op => ({
        operationId: String(op.id),
        kind: String(op.kind),
        balanceLineId: op.balance_line_id === null ? null : String(op.balance_line_id),
        createdAtMs: epochMsOf(op.created_at),
      }));
    const setOperations: LoadedOperation[] = [...standaloneOperations, ...saleOperations];
    const operationIds = setOperations.map(op => op.operationId);

    /* ٢. المهلة: عمر أول عملية 60 ثانية أو أقل بساعة السيرفر. */
    const minCreatedAtMs = setOperations.reduce(
      (min, op) => Math.min(min, op.createdAtMs),
      Number.POSITIVE_INFINITY,
    );
    const maxCreatedAtMs = setOperations.reduce((max, op) => Math.max(max, op.createdAtMs), 0);
    if (nowMs !== 0 && nowMs - minCreatedAtMs > WINDOW_MS) reject("E-UNDO-ANSWER-EXPIRED");

    /* ٣. من الحفظ نفسه: كل عملية من حجوزات معرّفات الطلبات التي أرسلتها
     * الشاشة (جسم الرد المخزون يحمل معرّفات العمليات). */
    const reservations = (await tx`
      SELECT response_body
      FROM manage_v2_idempotency
      WHERE project_id = ${ctx.projectId} AND request_id IN ${tx(requestIds)}`) as Array<{
      response_body: string;
    }>;
    const fromSave = new Set<string>();
    for (const stored of reservations) {
      for (const id of operationIdsOfStoredResponse(stored.response_body)) fromSave.add(id);
    }
    if (!operationIds.every(id => fromSave.has(id))) reject("E-UNDO-ANSWER-INVALID");

    /* ٤. لم يُعدَّل البيع بعد حفظه (تعديل الحقول بلا عملية — R-17). */
    if (epochMsOf(sale.updated_at) > maxCreatedAtMs + EDIT_TOLERANCE_MS) {
      reject("E-UNDO-ANSWER-INVALID");
    }

    /* ٥. لا حركة أحدث لمست البيع أو الدين أو الدفعة بعده (الفحص المشترك). */
    const lineIds = [
      ...new Set(setOperations.map(op => op.balanceLineId).filter(id => id !== null)),
    ] as string[];
    const touched = await laterToucherExists(tx, {
      projectId: ctx.projectId,
      operationIds,
      maxCreatedAtMs,
      saleIds: [saleId],
      lineIds,
      refs: await activeRefsOfOperations(tx, ctx.projectId, operationIds),
    });
    if (touched) reject("E-UNDO-ANSWER-BLOCKED");

    /* ٦. العكس بالترتيب الجوهري: التحصيل والشطب وتكلفة التوصيل أولاً
     * (فلا يبقى تحصيل فعّال فيترك undoDelivery ماله دفعة مقدمة)، ثم
     * التسليم، ثم الدفعة المقدمة، ثم إلغاء الإنشاء والمتبقي صفر. */
    const earlyCancels = setOperations.filter(
      op =>
        standaloneOperations.some(single => single.operationId === op.operationId) ||
        op.kind === "OP-COLLECT" ||
        op.kind === "OP-WRITE-OFF" ||
        op.kind === "OP-SALE-DELIVERY-COST",
    );
    const delivers = setOperations.filter(op => op.kind === "OP-DELIVER");
    const prepayments = setOperations.filter(op => op.kind === "OP-PREPAYMENT");
    const creates = setOperations.filter(op => op.kind === "OP-SALE-CREATE");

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
      /* س1 بعد كل الكتابات لا في وسطها: الحارس المؤجل ينفَّذ آخر الفعل. */
      const options = optionsOfPlan(plan);
      delete options.postWriteGuard;
      const result = await applyManageOperationInTx(tx, plan.write, options);
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: op.operationId, kind: op.kind });
    }
    for (const deliver of delivers) {
      const plan = planUndoDelivery({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        saleId,
      });
      const result = await applyManageOperationInTx(tx, plan.write, optionsOfPlan(plan));
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: deliver.operationId, kind: deliver.kind });
    }
    for (const op of [...prepayments, ...creates]) {
      const plan = planCancelOperation({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        operationId: op.operationId,
        /* الدفعة المقدمة والإنشاء: إلغاء عادي بكل قواعده (INV-2 وسؤال
         * الدفعات — والمتبقي صفر هنا لأن الدفعات عُكست قبلها). */
      });
      const result = await applyManageOperationInTx(tx, plan.write, optionsOfPlan(plan));
      operations.push({ operationId: result.operationId, kind: result.kind });
      undone.push({ operationId: op.operationId, kind: op.kind });
    }
    /* س1 المؤجل: الفحص الواحد بعد كل كتابات الفعل بلقطة بدايته. */
    if (debtBefore !== null) {
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, debtBefore);
    }

    const result: SaleSaveUndoResult = { saleId, operations, undone };
    await storeReservedResponse(tx, ctx.projectId, ctx.requestId, result);
    return { outcome: "applied", result };
  });
}
