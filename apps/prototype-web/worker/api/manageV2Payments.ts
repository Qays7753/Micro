/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 3
 * (مواصفة المنطق §2، والأمر §4.2/§4.3): سطح HTTP لمواعيد الدفع — عائلة
 * مسارات مستقلة بنمط ملفات مانج-في₂ (ملف لكل عائلة، على manageV2Shared).
 *
 * أمر «راجع فلوسك» 29/12/2026: عائلة المراجعة نفسها هنا — القراءة الواحدة
 * (GET review-money) وكتابتاها المركّبتان (pay-schedule-occurrences
 * وreview-answer-undo، ر2/ر3) فوق عائلة مواعيد الدفع المتصلة بها.
 *
 * الثقة (ملزم لكل مسار هنا): المشروع مشروع المتصل وحده (R-24 عبر
 * projectWrite/projectRead)؛ كتابات الموعد تعديلات بيانات عادية R-17 بلا
 * عملية ولا قيد (PS-2)، وإغلاق الدفعة عند «دفعت» داخل معاملة OP-EXPENSE
 * نفسها (PS-4 — مسار /expense في manageV2.ts يمرر paymentOccurrence)؛
 * القراءات قراءات صرفة فوق موديول القراءة الواحد (D-5).
 */
import { HttpError } from "../http.ts";
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import { ammanDateString } from "../clock.ts";
import {
  createPaymentSchedule,
  PaymentScheduleNotFound,
  setBalanceLineDueOn,
  skipPaymentOccurrence,
  stopPaymentSchedule,
  updatePaymentSchedule,
} from "../application/manage/paymentSchedules.js";
import { readExpenseOccurrenceSuggestion, readPaymentDates } from "../application/manage/paymentDatesRead.js";
import { readReviewMoney } from "../application/manage/reviewMoneyRead.js";
import { payScheduleOccurrences } from "../application/manage/payScheduleOccurrences.js";
import { reviewAnswerUndo } from "../application/manage/reviewAnswerUndo.js";
import { jsonResponse, projectRead, projectWrite, toHttpError } from "./manageV2Shared.ts";

export function registerManageV2PaymentRoutes(router: ApiRouter): void {
  // §2.3: «أضف موعداً» — R-17 تعديل بيانات عادية (PS-2: لا قيد مالي).
  router.post(
    "api/manage-v2/payment-schedule-create",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const schedule = await createPaymentSchedule(sql, {
          projectId,
          scheduleId: body.scheduleId,
          name: body.name,
          amountFils: body.amountFils,
          firstDueOn: body.firstDueOn,
          ...(body.repeat === undefined ? {} : { repeat: body.repeat }),
          ...(body.category === undefined ? {} : { category: body.category }),
        });
        return jsonResponse({ schedule });
      } catch (error) {
        if (error instanceof PaymentScheduleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
        }
        toHttpError(error);
      }
    }),
  );

  // PS-9: تعديل الموعد — يسري على الدفعات المفتوحة القادمة وحدها.
  router.post(
    "api/manage-v2/payment-schedule-update",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, today } = await projectWrite(ctx, auth);
      try {
        const schedule = await updatePaymentSchedule(sql, {
          projectId,
          scheduleId: body.scheduleId,
          today,
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.amountFils === undefined ? {} : { amountFils: body.amountFils }),
          ...(body.firstDueOn === undefined ? {} : { firstDueOn: body.firstDueOn }),
          ...(body.repeat === undefined ? {} : { repeat: body.repeat }),
          ...(body.category === undefined ? {} : { category: body.category }),
        });
        return jsonResponse({ schedule });
      } catch (error) {
        if (error instanceof PaymentScheduleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
        }
        toHttpError(error);
      }
    }),
  );

  // PS-10: «أوقف الموعد» — stopped_on فقط؛ لا يحذف ما دُفع.
  router.post(
    "api/manage-v2/payment-schedule-stop",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, today } = await projectWrite(ctx, auth);
      try {
        const schedule = await stopPaymentSchedule(sql, {
          projectId,
          scheduleId: body.scheduleId,
          stoppedOn: body.stoppedOn === undefined ? today : String(body.stoppedOn),
        });
        return jsonResponse({ schedule });
      } catch (error) {
        if (error instanceof PaymentScheduleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
        }
        toHttpError(error);
      }
    }),
  );

  // PS-8: «لن أدفعه هذه المرة» — skipped بلا أثر مالي؛ الشهر التالي يبقى.
  router.post(
    "api/manage-v2/payment-occurrence-skip",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const occurrence = await skipPaymentOccurrence(sql, {
          projectId,
          scheduleId: body.scheduleId,
          dueOn: body.dueOn,
        });
        return jsonResponse({ occurrence });
      } catch (error) {
        if (error instanceof PaymentScheduleNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_payment_schedule" });
        }
        toHttpError(error);
      }
    }),
  );

  // §2.2: تاريخ استحقاق خط «عليك» — تعديل مباشر ليس عملية مالية (R-17).
  router.post(
    "api/manage-v2/balance-line-due",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const line = await setBalanceLineDueOn(sql, {
          projectId,
          lineId: body.lineId,
          dueOn: body.dueOn === undefined ? null : body.dueOn,
        });
        return jsonResponse({ line });
      } catch (error) {
        /* خط غريب أو ليس «عليك»: رفض §11 (E-AMOUNT) لا 500. */
        toHttpError(error);
      }
    }),
  );

  // §2.2/§2.4/§2.5: قائمة «مواعيد الدفع» برأسها — قراءة صرفة.
  router.get(
    "api/manage-v2/payment-dates",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      return jsonResponse(await readPaymentDates(sql, projectId, ammanDateString(Date.now())));
    }),
  );

  // أمر «راجع فلوسك» — ر2 («دفعتها كلها»، §2.6): مسار واحد يستقبل الموعد
  // وقائمة تواريخ دفعاته والصندوق — معاملة واحدة وrequest_id واحد وعملية
  // مصروف لكل دفعة (مخطط expense.ts نفسه مع paymentOccurrence)؛ الدفعة
  // المغلقة من جهاز آخر ترفض المجموعة كلها (E-OCCURRENCE-STATE) ولا
  // يُحفظ أي شيء، وضغطتان لا تدفعان مرتين.
  router.post(
    "api/manage-v2/pay-schedule-occurrences",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      return jsonResponse(
        await payScheduleOccurrences(sql, {
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          scheduleId: body.scheduleId,
          dueOns: body.dueOns,
          box: body.box,
        }),
      );
    }),
  );

  // أمر «راجع فلوسك» — ر3 («تراجع» عن جواب): مسار واحد يستقبل العمليات
  // التي أنشأها جواب واحد ويعكسها كلها في معاملة واحدة بالمخططات القائمة
  // (undoDelivery وcancelOperation) — خلال 60 ثانية بساعة السيرفر وعلى
  // عمليات المشروع نفسه التي أنشأها طلب واحد وبشرط ألا تكون عملية أخرى
  // لمست البيع أو الدين أو الدفعة بعدها؛ وإلغاء الطلب نهائي فلا تراجع عنه.
  router.post(
    "api/manage-v2/review-answer-undo",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      return jsonResponse(
        await reviewAnswerUndo(sql, {
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          operationIds: body.operationIds,
          /* ساعة السيرفر يمررها المسار — المجال بلا ساعة (س5 نفسها). */
          nowMs: Date.now(),
        }),
      );
    }),
  );

  // أمر «راجع فلوسك» — ر1 (القراءة الواحدة): كل ما هو مفتوح بعدده
  // وبطاقاته للشاشة /manage/review — قراءة صرفة لا تكتب شيئاً؛ المداخل
  // الثلاثة (بطاقة العودة وتذكير R-8 — وزرّا البطاقة عند نقلهما) تفتح
  // هذه القراءة نفسها؛ لا محرك جديد ولا نوع قيد جديد.
  router.get(
    "api/manage-v2/review-money",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      return jsonResponse(await readReviewMoney(sql, projectId, ammanDateString(Date.now())));
    }),
  );

  // PS-11: «موعداً مفتوحاً مقترحاً» لنموذج المصروف من الأزرار السريعة —
  // قراءة بجسم (نمط product-draft): دفعة مفتوحة بالتصنيف نفسه خلال 10 أيام.
  router.post(
    "api/manage-v2/expense-occurrence-suggestion",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, today } = await projectWrite(ctx, auth);
      if (typeof body.category !== "string" || body.category.length === 0) {
        throw new HttpError(400, "bad_request", { field: "category" });
      }
      return jsonResponse(await readExpenseOccurrenceSuggestion(sql, projectId, today, body.category));
    }),
  );
}
