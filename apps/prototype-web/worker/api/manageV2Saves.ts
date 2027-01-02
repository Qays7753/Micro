/**
 * أمر أساس القالب 2/1/2027 (البند 1): سجلّ الحفظ الواحد — تركيب جسم الطلب
 * مع مخطط المجال والمعالج، مكتوباً مرة واحدة ويستعمله مسار الحفظ الحقيقي
 * ومسار الأثر (manageV2Effect.ts) معاً. لا يُنسخ أي تركيب: كل مسار حفظ في
 * ملفات manageV2*.ts يستدعي مدخله هنا، فالأثر يُحسب من الفعل نفسه الذي
 * ينفّذه الحفظ بجسم الطلب نفسه (لا محرك ثانٍ ولا حساب ثانٍ).
 *
 * كل مدخل يستقبل عميل الشبكة (معاملة مستقلة من المسار، أو معاملة الأثر
 * المرجَعة) وسياق المشروع (R-24: مشروع المتصل وحده) والجسم كما قُرئ.
 */
import { HttpError } from "../http.ts";
import type { ManageSql } from "../application/manage/operationHandler.ts";
import { saveDeliveredSale } from "../application/manage/saveDeliveredSale.ts";
import { saleSaveUndo } from "../application/manage/saleSaveUndo.ts";
import { reviewAnswerUndo } from "../application/manage/reviewAnswerUndo.ts";
import { payScheduleOccurrences } from "../application/manage/payScheduleOccurrences.ts";
import { SaleNotFound, updateSaleFields } from "../application/manage/saleEdits.ts";
import { planAddBox } from "../../../../src/domain/manage/operations/addBox.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import {
  PaymentScheduleNotFound,
  createPaymentSchedule,
  updatePaymentSchedule,
} from "../application/manage/paymentSchedules.ts";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planUndoDelivery } from "../../../../src/domain/manage/operations/undoDelivery.js";
import { planMergeBoxes } from "../../../../src/domain/manage/operations/mergeBoxes.js";
import { planSplitBoxes } from "../../../../src/domain/manage/operations/splitBoxes.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";
import { planOr400, runPlan, toHttpError } from "./manageV2Shared.ts";

/** سياق مشروع المتصل كما يقرأه projectWrite — المشروع لا يُؤخذ من الجسم أبداً. */
export interface SaveContext {
  projectId: string;
  createdByAccountId: string;
  today: string;
  /** الجسم كما قُرئ من الطلب (حفظ حقيقي أو طلب أثر بنفس الجسم). */
  body: Record<string, unknown>;
}

/** تركيب وحيدة لكل حفظ. */
export type SaveRunner = (sql: ManageSql, context: SaveContext) => Promise<unknown>;

type Ctx = SaveContext;

/** كل عمليات §5 المفردة: مخطط المجال ثم المعالج في المعاملة الواحدة. */
function planned(make: (context: Ctx) => OperationPlan): SaveRunner {
  return async (sql, context) =>
    runPlan(
      sql,
      planOr400(() => make(context)),
    );
}

/** الأفعال المركّبة: تفتح معاملتها بنفسها (نقطة حفظ داخل معاملة الأثر). */
function composite(
  run: (
    sql: ManageSql,
    context: Ctx,
  ) => Promise<{ outcome: "applied" | "replay" | "conflict"; reason?: string }>,
  options: { notFoundSurface?: string; conflictAs409?: boolean } = {},
): SaveRunner {
  return async (sql, context) => {
    try {
      const outcome = await run(sql, context);
      if (outcome.outcome === "conflict" && options.conflictAs409 === true) {
        throw new HttpError(409, "conflict", { code: outcome.reason });
      }
      return outcome;
    } catch (error) {
      if (options.notFoundSurface !== undefined && error instanceof SaleNotFound) {
        throw new HttpError(404, "not_found", { surface: options.notFoundSurface });
      }
      toHttpError(error);
    }
  };
}

/** سجلّ الحفظ: اسم المسار بعد /api/manage-v2/ ← تركيبه. */
export const MANAGE_SAVES = {
  "add-box": planned(context =>
    planAddBox({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      kind: context.body.kind,
      opening: context.body.opening,
    }),
  ),
  "add-prior-balance": planned(context =>
    planAddPriorBalance({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      direction: context.body.direction,
      counterpartyName: context.body.counterpartyName,
      amountFils: context.body.amountFils,
      originOn: context.body.originOn,
    }),
  ),
  expense: planned(context =>
    planExpense({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
      deliveryCostFils: context.body.deliveryCostFils,
      category: context.body.category,
      payment: context.body.payment,
      source: context.body.source,
      supplierName: context.body.supplierName,
      effectiveOn: context.body.effectiveOn,
      note: context.body.note,
      ...(context.body.paymentOccurrence === undefined
        ? {}
        : { paymentOccurrence: context.body.paymentOccurrence as never }),
    }),
  ),
  "owner-deposit": planned(context =>
    planOwnerDeposit({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
      box: context.body.box,
      source: context.body.source,
      effectiveOn: context.body.effectiveOn,
      ...(context.body.note === undefined ? {} : { note: context.body.note }),
    }),
  ),
  "owner-withdrawal": planned(context =>
    planOwnerWithdrawal({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
      box: context.body.box,
      type: context.body.type,
      effectiveOn: context.body.effectiveOn,
      ...(context.body.note === undefined ? {} : { note: context.body.note }),
    }),
  ),
  transfer: planned(context =>
    planTransfer({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      fromBox: context.body.fromBox,
      toBox: context.body.toBox,
      amountFils: context.body.amountFils,
      effectiveOn: context.body.effectiveOn,
    }),
  ),
  collect: planned(context =>
    planCollect({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
      box: context.body.box,
      ...(context.body.balanceLineId === undefined ? {} : { balanceLineId: context.body.balanceLineId }),
      ...(context.body.counterpartyName === undefined
        ? {}
        : { counterpartyName: context.body.counterpartyName }),
      effectiveOn: context.body.effectiveOn,
      ...(context.body.shortfall === undefined ? {} : { shortfall: context.body.shortfall }),
      ...(context.body.priorBalance === undefined ? {} : { priorBalance: context.body.priorBalance }),
      ...(context.body.note === undefined ? {} : { note: context.body.note }),
    }),
  ),
  pay: planned(context =>
    planPay({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
      box: context.body.box,
      ...(context.body.balanceLineId === undefined ? {} : { balanceLineId: context.body.balanceLineId }),
      ...(context.body.counterpartyName === undefined
        ? {}
        : { counterpartyName: context.body.counterpartyName }),
      effectiveOn: context.body.effectiveOn,
      ...(context.body.priorBalance === undefined ? {} : { priorBalance: context.body.priorBalance }),
      ...(context.body.note === undefined ? {} : { note: context.body.note }),
    }),
  ),
  "write-off": planned(context =>
    planWriteOff({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      balanceLineId: context.body.balanceLineId,
      ...(context.body.amountFils === undefined ? {} : { amountFils: context.body.amountFils }),
      effectiveOn: context.body.effectiveOn,
    }),
  ),
  correct: planned(context =>
    planCorrect({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      operationId: context.body.operationId,
      inputs: context.body.inputs,
      ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
    }),
  ),
  "cancel-operation": planned(context =>
    planCancelOperation({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      operationId: context.body.operationId,
      ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
      ...(context.body.undo === true ? { undo: true as const, nowMs: Date.now() } : {}),
    }),
  ),
  "sale-create": planned(context =>
    planSaleCreate({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      lines: context.body.lines,
      plannedDeliveryOn: context.body.plannedDeliveryOn,
      ...(context.body.finalPriceFils === undefined ? {} : { finalPriceFils: context.body.finalPriceFils }),
      ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
      ...(context.body.title === undefined ? {} : { title: context.body.title }),
      ...(context.body.tracked === undefined ? {} : { tracked: context.body.tracked }),
      ...(context.body.note === undefined ? {} : { note: context.body.note }),
      ...(context.body.registeredOn === undefined ? {} : { registeredOn: context.body.registeredOn }),
      ...(context.body.plannedTimeMinutes === undefined
        ? {}
        : { plannedTimeMinutes: context.body.plannedTimeMinutes }),
      ...(context.body.plannedDurationMinutes === undefined
        ? {}
        : { plannedDurationMinutes: context.body.plannedDurationMinutes }),
    }),
  ),
  prepayment: planned(context =>
    planPrepayment({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      amountFils: context.body.amountFils,
      box: context.body.box,
      ...(context.body.effectiveOn === undefined ? {} : { effectiveOn: context.body.effectiveOn }),
    }),
  ),
  deliver: planned(context =>
    planDeliver({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      ...(context.body.actualDeliveryOn === undefined
        ? {}
        : { actualDeliveryOn: context.body.actualDeliveryOn }),
      ...(context.body.collection === undefined
        ? {}
        : {
            collection: {
              amountFils: (context.body.collection as Record<string, unknown>).amountFils,
              box: (context.body.collection as Record<string, unknown>).box,
              ...((context.body.collection as Record<string, unknown>).shortfall === undefined
                ? {}
                : { shortfall: (context.body.collection as Record<string, unknown>).shortfall }),
            },
          }),
      ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
      ...(context.body.finalPriceFils === undefined ? {} : { finalPriceFils: context.body.finalPriceFils }),
    }),
  ),
  "sale-deliver": composite(
    (sql, context) =>
      saveDeliveredSale(sql, {
        projectId: context.projectId,
        createdByAccountId: context.createdByAccountId,
        requestId: context.body.requestId,
        today: context.today,
        lines: context.body.lines,
        plannedDeliveryOn: context.body.plannedDeliveryOn,
        ...(context.body.finalPriceFils === undefined ? {} : { finalPriceFils: context.body.finalPriceFils }),
        ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
        ...(context.body.title === undefined ? {} : { title: context.body.title }),
        ...(context.body.tracked === undefined ? {} : { tracked: context.body.tracked }),
        ...(context.body.note === undefined ? {} : { note: context.body.note }),
        ...(context.body.registeredOn === undefined ? {} : { registeredOn: context.body.registeredOn }),
        deliver: {
          ...(context.body.actualDeliveryOn === undefined
            ? {}
            : { actualDeliveryOn: context.body.actualDeliveryOn }),
          ...(context.body.collection === undefined ? {} : { collection: context.body.collection as never }),
        },
        ...(context.body.deliveryCost === undefined
          ? {}
          : { deliveryCost: context.body.deliveryCost as never }),
      }),
    { conflictAs409: true },
  ),
  /* أمر أساس القالب (البند 6 — نموذج البيع في وضع التعديل): تعديل حقول
   * الطلب R-17 بالدالة نفسها وبالحقول نفسها التي يمرّرها مسار sale-fields
   * (بلا عملية ولا سجل) — للأثر فقط: لا يُربط بمسار حفظ، فالحفظ الحقيقي
   * يبقى مسار sale-fields وحده. */
  "sale-update": composite(
    async (sql, context) => {
      const b = context.body;
      const sale = await updateSaleFields(sql, {
        projectId: context.projectId,
        saleId: b.saleId,
        ...(b.customerName === undefined ? {} : { customerName: b.customerName }),
        ...(b.title === undefined ? {} : { title: b.title }),
        ...(b.note === undefined ? {} : { note: b.note }),
        ...(b.registeredOn === undefined ? {} : { registeredOn: b.registeredOn }),
        ...(b.tracked === undefined ? {} : { tracked: b.tracked }),
        ...(b.hiddenFromTracker === undefined ? {} : { hiddenFromTracker: b.hiddenFromTracker }),
        ...(b.plannedDeliveryOn === undefined ? {} : { plannedDeliveryOn: b.plannedDeliveryOn }),
        ...(b.finalPriceFils === undefined ? {} : { finalPriceFils: b.finalPriceFils }),
        ...(b.lines === undefined ? {} : { lines: b.lines as never }),
        ...(b.plannedTimeMinutes === undefined ? {} : { plannedTimeMinutes: b.plannedTimeMinutes }),
        ...(b.plannedDurationMinutes === undefined
          ? {}
          : { plannedDurationMinutes: b.plannedDurationMinutes }),
      });
      return { outcome: "applied" as const, sale };
    },
    { notFoundSurface: "manage_v2_sale" },
  ),
  /* أمر أساس القالب (البند 6 — مواعيد الدفع): إنشاء الموعد وتعديله بالدالة
   * نفسها التي يستعملها مساراهما — للأثر فقط: الموعد بلا قيد مالي، فالأثر
   * الصادق «لن يتغير أي رقم» يأتي من الخادم لا من افتراض الشاشة. */
  "payment-schedule-create": composite(async (sql, context) => {
    try {
      return {
        outcome: "applied" as const,
        schedule: await createPaymentSchedule(sql, {
          projectId: context.projectId,
          scheduleId: context.body.scheduleId,
          name: context.body.name,
          amountFils: context.body.amountFils,
          firstDueOn: context.body.firstDueOn,
          ...(context.body.repeat === undefined ? {} : { repeat: context.body.repeat }),
          ...(context.body.category === undefined ? {} : { category: context.body.category }),
        }),
      };
    } catch (error) {
      if (error instanceof PaymentScheduleNotFound) {
        throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
      }
      throw error;
    }
  }),
  "payment-schedule-update": composite(async (sql, context) => {
    try {
      return {
        outcome: "applied" as const,
        schedule: await updatePaymentSchedule(sql, {
          projectId: context.projectId,
          scheduleId: context.body.scheduleId,
          today: context.today,
          ...(context.body.name === undefined ? {} : { name: context.body.name }),
          ...(context.body.amountFils === undefined ? {} : { amountFils: context.body.amountFils }),
          ...(context.body.firstDueOn === undefined ? {} : { firstDueOn: context.body.firstDueOn }),
          ...(context.body.repeat === undefined ? {} : { repeat: context.body.repeat }),
          ...(context.body.category === undefined ? {} : { category: context.body.category }),
        }),
      };
    } catch (error) {
      if (error instanceof PaymentScheduleNotFound) {
        throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
      }
      throw error;
    }
  }),
  "sale-delivery-cost": planned(context =>
    planSaleDeliveryCost({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      amountFils: context.body.amountFils,
      source: context.body.source,
      ...(context.body.effectiveOn === undefined ? {} : { effectiveOn: context.body.effectiveOn }),
    }),
  ),
  "cancel-sale": planned(context =>
    planCancelSale({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      ...(context.body.keptFils === undefined ? {} : { keptFils: context.body.keptFils }),
      ...(context.body.refund === undefined ? {} : { refund: context.body.refund as never }),
      ...(context.body.effectiveOn === undefined ? {} : { effectiveOn: context.body.effectiveOn }),
    }),
  ),
  return: planned(context =>
    planReturn({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      amountFils: context.body.amountFils,
      refund: context.body.refund as never,
      ...(context.body.effectiveOn === undefined ? {} : { effectiveOn: context.body.effectiveOn }),
    }),
  ),
  "price-correction": planned(context =>
    planPriceCorrection({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
      newPriceFils: context.body.newPriceFils,
      ...(context.body.customerName === undefined ? {} : { customerName: context.body.customerName }),
    }),
  ),
  "undo-delivery": planned(context =>
    planUndoDelivery({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      saleId: context.body.saleId,
    }),
  ),
  "merge-boxes": planned(context =>
    planMergeBoxes({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
    }),
  ),
  "split-boxes": planned(context =>
    planSplitBoxes({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      amountFils: context.body.amountFils,
    }),
  ),
  reconcile: planned(context =>
    planReconcile({
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      context: context.body.context,
      boxes: Array.isArray(context.body.boxes) ? context.body.boxes : [],
    }),
  ),
  "pay-schedule-occurrences": composite((sql, context) =>
    payScheduleOccurrences(sql, {
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      scheduleId: context.body.scheduleId,
      dueOns: context.body.dueOns,
      box: context.body.box,
    }),
  ),
  "review-answer-undo": composite((sql, context) =>
    reviewAnswerUndo(sql, {
      projectId: context.projectId,
      createdByAccountId: context.createdByAccountId,
      requestId: context.body.requestId,
      today: context.today,
      operationIds: context.body.operationIds,
      nowMs: Date.now(),
    }),
  ),
  "sale-save-undo": composite(
    (sql, context) =>
      saleSaveUndo(sql, {
        projectId: context.projectId,
        createdByAccountId: context.createdByAccountId,
        requestId: context.body.requestId,
        today: context.today,
        saleId: context.body.saleId,
        requestIds: context.body.requestIds,
        ...(context.body.operationIds === undefined ? {} : { operationIds: context.body.operationIds }),
        nowMs: Date.now(),
      }),
    { notFoundSurface: "manage_v2_sale", conflictAs409: true },
  ),
} as const satisfies Record<string, SaveRunner>;

export type ManageSaveKind = keyof typeof MANAGE_SAVES;

export function isManageSaveKind(value: unknown): value is ManageSaveKind {
  return typeof value === "string" && Object.hasOwn(MANAGE_SAVES, value);
}
