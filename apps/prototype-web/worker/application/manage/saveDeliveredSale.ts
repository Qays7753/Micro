/**
 * س3 (أمر المالك 29/12/2026 — customer-debt-name): الفعل الواحد في
 * السيرفر لـ«حفظ وتم التسليم» — إنشاء البيع، والتسليم، والقبض الفوري،
 * وتكلفة التوصيل إن وُجدت، في معاملة واحدة وبـrequest_id واحد.
 *
 * لماذا: الشاشة كانت تنشئ الطلب بطلب ثم يسلّمه بطلب ثانٍ — إن رُفض الثاني
 * بقي الأول محفوظاً (بيع بلا تسليم، ورقم طلب مستهلك، وحركة ناقصة). هنا
 * كل شيء ينجح أو يُرجَع كله: لا بيع ولا رقم طلب مستهلك ولا حركة عند أي
 * رفض (بضبط الاسم E-NAME-REQUIRED-FOR-DEBT أو غيره)، والإرسال نفسه
 * بالمفتاح نفسه مع الاسم ينجح بعدها، وضغطتان تعطيان بيعاً واحداً
 * (الرد المخزون يعاد حرفياً).
 *
 * لا نسخ لمنطق المخططات: كل خطوة مخططها القائم نفسه (planSaleCreate /
 * planDeliver برفيقه / planSaleDeliveryCost) يُركَّب عبر
 * applyManageOperationInTx — الكاتب الواحد للسجل يبقى، وكل عملية صفّها
 * §3.7 الخاص كما كان المسار القديم يكتبها (السجل يعرضها منفصلة كما
 * اليوم)، والحارس المشترك س1 يعمل بعد رفيق التسليم داخل خطوته. «حفظ
 * فقط» والعربون لا يمران من هنا (يبقيان على مسارهما كما هما).
 */
import type postgres from "postgres";
import { requireContext, type OperationPlan } from "../../../../../src/domain/manage/operations/support.js";
import { planSaleCreate } from "../../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../../src/domain/manage/operations/deliver.js";
import { planSaleDeliveryCost } from "../../../../../src/domain/manage/operations/saleDeliveryCost.js";
import {
  applyManageOperationInTx,
  claimIdempotencyReservation,
  withinTransaction,
  type ManageSql,
  optionsOfPlan,
  requestHashOfBasis,
  storeReservedResponse,
} from "./operationHandler.ts";

/** مدخلات الفعل — حقول الإنشاء كما هي في sale-create، والتسليم
 * (تاريخه الفعلي الاختياري وتحصيله الفوري)، وتكلفة التوصيل إن وُجدت. */
export interface SaveDeliveredSaleInput {
  /* سياق العملية بنمط المجال نفسه (unknown حتى يفحصه requireContext —
   * المسار يمرر جسم الطلب الخام كما في كل عملية). */
  projectId?: unknown;
  createdByAccountId?: unknown;
  requestId?: unknown;
  today?: unknown;
  lines: unknown;
  plannedDeliveryOn: unknown;
  finalPriceFils?: unknown;
  customerName?: unknown;
  title?: unknown;
  tracked?: unknown;
  note?: unknown;
  registeredOn?: unknown;
  deliver: {
    actualDeliveryOn?: unknown;
    collection?: { amountFils: unknown; box: unknown; shortfall?: unknown };
  };
  deliveryCost?: { amountFils: unknown; source: unknown; effectiveOn?: unknown };
}

/** نتيجة الفعل المخزونة مع رد التكرار (تعاد حرفياً عند إعادة الإرسال). */
export interface SaveDeliveredSaleResult {
  saleId: string;
  orderNo: number | null;
  operations: Array<{ operationId: string; kind: string }>;
  deliver: { status: string };
  /** P-72 (S-OVERPAY-KEPT) من رفيق التسليم — مسطّحة كما تقرأها الشاشة. */
  messages?: string[];
  overpayKeptFils?: number;
  overpayKeptText?: string;
}

export type SaveDeliveredSaleOutcome =
  | { outcome: "applied"; result: SaveDeliveredSaleResult }
  | { outcome: "replay"; result: SaveDeliveredSaleResult }
  | { outcome: "conflict"; reason: string };

/** الفعل الواحد: معاملة واحدة (قفل المشروع ← حجز المفتاح ← الخطوات)،
 * وكل رفض يرجعها كلها بما فيها الحجز. */
export async function saveDeliveredSale(
  sql: ManageSql,
  input: SaveDeliveredSaleInput,
): Promise<SaveDeliveredSaleOutcome> {
  /* التحقق الأولي (المدخلات) قبل أي معاملة — رفضه 400 بلا أي صف.
   * المخططات نفسها تعيد التحقق داخل المعاملة (loadState). */
  const ctx = requireContext(input);
  const createPlan = planSaleCreate({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    today: ctx.today,
    lines: input.lines,
    plannedDeliveryOn: input.plannedDeliveryOn,
    ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
    ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.registeredOn === undefined ? {} : { registeredOn: input.registeredOn }),
  });
  /* بصمة التكرار: نية الفعل كاملة بلا أي معرّف مولَّد في الخادم (البيع
   * والمفتاح) — المدخلات الخام نفسها تعطي البصمة نفسها، وtoday داخلها
   * (registeredOn الافتراضي وتاريخ التسليم الفعلي يتبعانه كما في نوايا
   * العمليات المفردة). */
  const requestHash = await requestHashOfBasis({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    kind: "OP-SAVE-DELIVERED-SALE",
    today: ctx.today,
    intent: {
      lines: input.lines,
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.registeredOn === undefined ? {} : { registeredOn: input.registeredOn }),
      actualDeliveryOn: input.deliver.actualDeliveryOn ?? null,
      collection: input.deliver.collection ?? null,
      deliveryCost: input.deliveryCost ?? null,
    },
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
      return { outcome: "replay", result: claim.result as SaveDeliveredSaleResult };
    }
    if (claim.outcome === "conflict") {
      return { outcome: "conflict", reason: claim.reason };
    }

    /* 1. إنشاء البيع — مخططه القائم نفسه، وكاتب السجل الواحد. */
    const createResult = await applyManageOperationInTx(tx, createPlan.write, optionsOfPlan(createPlan));
    const saleId = String((createResult.data as { saleId?: unknown } | undefined)?.saleId ?? "");
    const orderNo = (createResult.data as { orderNo?: unknown } | undefined)?.orderNo ?? null;
    const operations: Array<{ operationId: string; kind: string }> = [
      { operationId: createResult.operationId, kind: createResult.kind },
    ];

    /* 2. التسليم بتحصيله الفوري (رفيق داخل خطوته) — مخطط التسليم القائم
     * نفسه يبني على الطلب الجديد في المعاملة نفسها، وحارس س1 يعمل بعد
     * رفيقه: بقي مبلغ بلا اسم → رفض كامل (لا بيع ولا رقم مستهلك). */
    const deliverPlan: OperationPlan = planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.createdByAccountId,
      requestId: ctx.requestId,
      today: ctx.today,
      saleId,
      ...(input.deliver.actualDeliveryOn === undefined
        ? {}
        : { actualDeliveryOn: input.deliver.actualDeliveryOn }),
      ...(input.deliver.collection === undefined ? {} : { collection: input.deliver.collection }),
    });
    const deliverResult = await applyManageOperationInTx(tx, deliverPlan.write, optionsOfPlan(deliverPlan));
    operations.push({ operationId: deliverResult.operationId, kind: deliverResult.kind });
    /* أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت3): رفيق القبض الفوري عملية
     * أنشأها هذا الحفظ في المعاملة نفسها، فيُسجَّل معرّفها في الرد ليصف
     * أثر الطلب كله — بدليله يستطيع «تراجع» البيع (saleSaveUndo) إثبات
     * أن كل عملية فعّالة على البيع من الحفظ نفسه بمطابقة حجز التكرار. */
    const companionId = (deliverResult.data as { companion?: { operationId?: unknown } } | undefined)
      ?.companion?.operationId;
    if (typeof companionId === "string") {
      operations.push({ operationId: companionId, kind: "OP-COLLECT" });
    }
    const deliverData = deliverResult.data as
      | {
          status?: unknown;
          companion?: { messages?: string[]; overpayKeptFils?: number; overpayKeptText?: string };
        }
      | undefined;

    /* 3. تكلفة التوصيل إن وُجدت — مخططها القائم؛ فشلها يرجع البيع كله. */
    if (input.deliveryCost !== undefined) {
      const costPlan = planSaleDeliveryCost({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        saleId,
        amountFils: input.deliveryCost.amountFils,
        source: input.deliveryCost.source,
        ...(input.deliveryCost.effectiveOn === undefined
          ? {}
          : { effectiveOn: input.deliveryCost.effectiveOn }),
      });
      const costResult = await applyManageOperationInTx(tx, costPlan.write, optionsOfPlan(costPlan));
      operations.push({ operationId: costResult.operationId, kind: costResult.kind });
    }

    const result: SaveDeliveredSaleResult = {
      saleId,
      orderNo: orderNo === null ? null : Number(orderNo),
      operations,
      deliver: { status: String(deliverData?.status ?? "") },
      ...(deliverData?.companion?.messages === undefined ? {} : { messages: deliverData.companion.messages }),
      ...(deliverData?.companion?.overpayKeptFils === undefined
        ? {}
        : { overpayKeptFils: deliverData.companion.overpayKeptFils }),
      ...(deliverData?.companion?.overpayKeptText === undefined
        ? {}
        : { overpayKeptText: deliverData.companion.overpayKeptText }),
    };
    await storeReservedResponse(tx, ctx.projectId, ctx.requestId, result);
    return { outcome: "applied", result };
  });
}
