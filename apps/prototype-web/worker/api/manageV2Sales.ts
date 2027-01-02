/**
 * M3.2 (Manage v2 phase 3 — spec §5 OP-SALE-CREATE, §3.4, §6, R-17/D-14,
 * R-24; tests S1 create slice, T20, T21, T44, T48): the sale surfaces' HTTP
 * routes — phase 3's own route file (the M3.1 precedent for the ratchet:
 * one file per surface family, sharing manageV2Shared.ts).
 *
 * Two DIFFERENT kinds of surface live here, deliberately:
 *  - OP-SALE-CREATE (`/sale-create`): a §5 operation through the M2.4
 *    handler — the ONE transaction with the atomic idempotency reservation
 *    (R-25), entries none, the sale + lines written by the plan's
 *    extraWrites.
 *  - The non-financial field edits (`/sale-fields`): R-17/D-14 direct row
 *    updates — NO operation, NO ledger row; idempotent by construction (the
 *    same provided values rewrite), the M3.1 products posture.
 */
import { HttpError } from "../http.ts";
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type postgres from "postgres";
import { ammanDateString } from "../clock.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planUndoDelivery } from "../../../../src/domain/manage/operations/undoDelivery.js";
import {
  SaleNotFound,
  addSaleToTracker,
  hideSaleFromTracker,
  updateSaleFields,
} from "../application/manage/saleEdits.js";
import { saveDeliveredSale } from "../application/manage/saveDeliveredSale.js";
import { saleSaveUndo } from "../application/manage/saleSaveUndo.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";
import { isValidLocalDate, localDateDayNumber } from "../../../../src/domain/shared/numeric.js";
import {
  jsonResponse,
  planOr400,
  projectRead,
  projectWrite,
  runPlan,
  toHttpError,
} from "./manageV2Shared.ts";

export function registerManageV2SaleRoutes(router: ApiRouter): void {
  // M3.2 — OP-SALE-CREATE (§5): create a sale/order; no money moves. The
  // product lines' snapshots resolve inside the transaction; §11 rejections
  // (E-NO-LINES, E-QTY, E-NAME-REQUIRED for future sales) are plain 400s.
  router.post(
    "api/manage-v2/sale-create",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planSaleCreate({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          lines: body.lines,
          plannedDeliveryOn: body.plannedDeliveryOn,
          ...(body.finalPriceFils === undefined ? {} : { finalPriceFils: body.finalPriceFils }),
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
          /* ق2 (27/12/2026): العنوان الحر الاختياري. */
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.tracked === undefined ? {} : { tracked: body.tracked }),
          ...(body.note === undefined ? {} : { note: body.note }),
          ...(body.registeredOn === undefined ? {} : { registeredOn: body.registeredOn }),
          /* نق1: الوقت والمدة بالدقائق — null بلا قيمة. */
          ...(body.plannedTimeMinutes === undefined ? {} : { plannedTimeMinutes: body.plannedTimeMinutes }),
          ...(body.plannedDurationMinutes === undefined
            ? {}
            : { plannedDurationMinutes: body.plannedDurationMinutes }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.3 — OP-PREPAYMENT (§5): money received on an undelivered sale —
  // Q4 on the resolved active box; the sale must be neither delivered nor
  // cancelled (E-SALE-STATE inside the transaction).
  router.post(
    "api/manage-v2/prepayment",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planPrepayment({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          amountFils: body.amountFils,
          box: body.box,
          ...(body.effectiveOn === undefined ? {} : { effectiveOn: body.effectiveOn }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.4 — OP-DELIVER (§5): Q5 at the actual delivery date (the §5
  // default rules), the remainder/refund line, and the optional immediate
  // collection as a SEPARATE OP-COLLECT in the same transaction.
  router.post(
    "api/manage-v2/deliver",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planDeliver({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          ...(body.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: body.actualDeliveryOn }),
          ...(body.collection === undefined
            ? {}
            : {
                collection: {
                  amountFils: (body.collection as Record<string, unknown>).amountFils,
                  box: (body.collection as Record<string, unknown>).box,
                  /* M5.9 (P-71): جواب «لن يُحصَّل» للتحصيل الفوري الجزئي. */
                  ...((body.collection as Record<string, unknown>).shortfall === undefined
                    ? {}
                    : { shortfall: (body.collection as Record<string, unknown>).shortfall }),
                },
              }),
          /* س1 (أمر المالك 29/12/2026): الاسم الاختياري مع التسليم — يُحفظ
           * على البيع في المعاملة نفسها. */
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
          /* س3: السعر لبيع بلا سعر فقط (بقاعدة اليوم) — فترسله الشاشة في
           * طلب واحد. */
          ...(body.finalPriceFils === undefined ? {} : { finalPriceFils: body.finalPriceFils }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // س3 (أمر المالك 29/12/2026 — customer-debt-name): الفعل الواحد
  // «حفظ وتم التسليم» — إنشاء البيع والتسليم والقبض الفوري وتكلفة
  // التوصيل في معاملة واحدة بمفتاح تكرار واحد: لا حفظ جزئي عند أي رفض
  // (لا بيع ولا رقم طلب مستهلك ولا حركة)، والسجل يعرض العمليات منفصلة
  // كما اليوم. «حفظ فقط» والعربون يبقيان على مساريهما.
  router.post(
    "api/manage-v2/sale-deliver",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      try {
        const outcome = await saveDeliveredSale(sql, {
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          lines: body.lines,
          plannedDeliveryOn: body.plannedDeliveryOn,
          ...(body.finalPriceFils === undefined ? {} : { finalPriceFils: body.finalPriceFils }),
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.tracked === undefined ? {} : { tracked: body.tracked }),
          ...(body.note === undefined ? {} : { note: body.note }),
          ...(body.registeredOn === undefined ? {} : { registeredOn: body.registeredOn }),
          deliver: {
            ...(body.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: body.actualDeliveryOn }),
            ...(body.collection === undefined ? {} : { collection: body.collection as never }),
          },
          ...(body.deliveryCost === undefined ? {} : { deliveryCost: body.deliveryCost as never }),
        });
        if (outcome.outcome === "conflict") {
          throw new HttpError(409, "conflict", { code: outcome.reason });
        }
        return jsonResponse(outcome);
      } catch (error) {
        toHttpError(error);
      }
    }),
  );

  // ت3 (أمر «تم الحفظ» 30/12/2026): «تراجع» عن بيع كامل بمعرّفات طلبات
  // حفظه في معاملة واحدة خلال 60 ثانية؛ وبيع حساب آخر 404 (R-24).
  router.post(
    "api/manage-v2/sale-save-undo",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      try {
        const outcome = await saleSaveUndo(sql, {
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          requestIds: body.requestIds,
          /* بطاقة «اسأل» ببيع وتحصيل: العمليات المفردة من الحفظ نفسه تنعكس معه (البند 4). */
          ...(body.operationIds === undefined ? {} : { operationIds: body.operationIds }),
          nowMs: Date.now() /* ساعة السيرفر — المجال بلا ساعة (س5). */,
        });
        if (outcome.outcome === "conflict") throw new HttpError(409, "conflict", { code: outcome.reason });
        return jsonResponse(outcome);
      } catch (error) {
        if (error instanceof SaleNotFound)
          throw new HttpError(404, "not_found", { surface: "manage_v2_sale" });
        toHttpError(error);
      }
    }),
  );

  // M3.5 — OP-SALE-DELIVERY-COST (§5): the sale's delivery cost — Q8 of
  // the internal-only category sale_delivery (from a box, or personal
  // money through cash, R-18); any sale state except cancelled.
  router.post(
    "api/manage-v2/sale-delivery-cost",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planSaleDeliveryCost({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          amountFils: body.amountFils,
          source: body.source,
          ...(body.effectiveOn === undefined ? {} : { effectiveOn: body.effectiveOn }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.6 — OP-CANCEL-SALE (§5): final cancellation — Q15 with the kept
  // amount and the refund choice; cancelled_on set; today's date (R-26).
  router.post(
    "api/manage-v2/cancel-sale",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planCancelSale({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          ...(body.keptFils === undefined ? {} : { keptFils: body.keptFils }),
          ...(body.refund === undefined ? {} : { refund: body.refund as never }),
          /* P-73 «C-04 تاريخ الإلغاء» (تدقيق M4) — الافتراضي اليوم. */
          ...(body.effectiveOn === undefined ? {} : { effectiveOn: body.effectiveOn }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.7 — OP-RETURN (§5): Q16 on a delivered sale — REV −r dated the
  // return date, x off the remainder, y refunded now or later.
  router.post(
    "api/manage-v2/return",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planReturn({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          amountFils: body.amountFils,
          refund: body.refund as never,
          ...(body.effectiveOn === undefined ? {} : { effectiveOn: body.effectiveOn }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.8 — OP-PRICE-CORRECTION (§5): the after-delivery price fix — Q20 of
  // the active Q5 + a new Q5 at the new price on the delivery date.
  router.post(
    "api/manage-v2/price-correction",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planPriceCorrection({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
          newPriceFils: body.newPriceFils,
          /* س1 (أمر المالك 29/12/2026): الاسم الاختياري مع تصحيح السعر. */
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.9 — OP-UNDO-DELIVERY (§5): reverse the delivery and its tied
  // collections/write-offs/overpayments; the collected money becomes a
  // prepayment (Q4s at the same box, amount and date).
  router.post(
    "api/manage-v2/undo-delivery",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planUndoDelivery({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          saleId: body.saleId,
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M3.11 — the tracker actions (§5 OP-TRACKER-HIDE / OP-TRACKER-ADD, UX
  // P-78): the FIXED §5 semantics as direct field updates (R-17/D-14 — no
  // operation row, no ledger row; T31: «ما بيغير ولا رقم»). Hide sets
  // hidden_from_tracker only; add sets tracked = true AND
  // hidden_from_tracker = false.
  const trackerAction =
    (action: (sql: postgres.Sql, input: { projectId: string; saleId: unknown }) => Promise<unknown>) =>
    async (ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const sale = await action(sql, { projectId, saleId: body.saleId });
        return jsonResponse({ sale });
      } catch (error) {
        if (error instanceof SaleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_sale" });
        }
        toHttpError(error);
      }
    };
  router.post("api/manage-v2/tracker-hide", authedRoute(trackerAction(hideSaleFromTracker)));
  router.post("api/manage-v2/tracker-add", authedRoute(trackerAction(addSaleToTracker)));

  // أمر منطق الطلبات 22/12/2026 — الجزء 2 (تقويم «الطلبات» الجزء ج2):
  // GET /api/manage-v2/orders-calendar?from=YYYY-MM-DD&to=YYYY-MM-DD — مدى
  // شامل الطرفين حتى 42 يومًا. قراءة فقط بنمط مسارات القراءة (لا جسم ولا
  // حجز إدروة): المشروع مشروع المتصل وحده (R-24 عبر projectRead) والحالات
  // واليوم الفعلي من موديول القراءة الواحد نفسه عبر readOrdersCalendar.
  router.get(
    "api/manage-v2/orders-calendar",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      const params = new URL(ctx.request.url).searchParams;
      const from = params.get("from");
      const to = params.get("to");
      if (from === null || to === null || !isValidLocalDate(from) || !isValidLocalDate(to)) {
        throw new HttpError(400, "bad_request", { field: from === null ? "from" : "to" });
      }
      const fromDay = localDateDayNumber(from);
      const toDay = localDateDayNumber(to);
      if (fromDay === null || toDay === null || fromDay > toDay) {
        throw new HttpError(400, "bad_request", { field: "from" });
      }
      if (toDay - fromDay + 1 > 42) {
        throw new HttpError(400, "bad_request", { field: "to" });
      }
      const calendar = await readOrdersCalendar(sql, projectId, ammanDateString(Date.now()), from, to);
      return jsonResponse(calendar);
    }),
  );

  // M3.2 — the non-financial field edits (R-17/D-14, T44): customer name,
  // note, registered date, tracker flags — a direct update with no
  // operation and no ledger row; the sale's remainder/refund lines follow a
  // rename through the sale (§3.6).
  router.post(
    "api/manage-v2/sale-fields",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const sale = await updateSaleFields(sql, {
          projectId,
          saleId: body.saleId,
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
          /* ق2 (27/12/2026): العنوان الحر — تحديث مباشر (R-17) بلا أثر مالي. */
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.note === undefined ? {} : { note: body.note }),
          ...(body.registeredOn === undefined ? {} : { registeredOn: body.registeredOn }),
          ...(body.tracked === undefined ? {} : { tracked: body.tracked }),
          ...(body.hiddenFromTracker === undefined ? {} : { hiddenFromTracker: body.hiddenFromTracker }),
          /* M5.8 (P-60 edit): حقول المسودة — قبل التسليم فقط (E-LINES-LOCKED). */
          ...(body.plannedDeliveryOn === undefined ? {} : { plannedDeliveryOn: body.plannedDeliveryOn }),
          ...(body.finalPriceFils === undefined ? {} : { finalPriceFils: body.finalPriceFils }),
          ...(body.lines === undefined ? {} : { lines: body.lines }),
          /* نق1 (أمر المالك 28/12/2026 — manage-batch-a): الوقت والمدة —
           *  null يمسح، وغياب الحقل لا يغيّر شيئاً (كالعنوان). */
          ...(body.plannedTimeMinutes === undefined ? {} : { plannedTimeMinutes: body.plannedTimeMinutes }),
          ...(body.plannedDurationMinutes === undefined
            ? {}
            : { plannedDurationMinutes: body.plannedDurationMinutes }),
        });
        return jsonResponse({ sale });
      } catch (error) {
        if (error instanceof SaleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_sale" });
        }
        toHttpError(error);
      }
    }),
  );
}
