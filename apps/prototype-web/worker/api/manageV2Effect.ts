/**
 * أمر أساس القالب 2/1/2027 (البند 1): مسار الأثر — قراءة فقط.
 *
 * POST /api/manage-v2/effect/:save بجسم الحفظ نفسه حرفياً (الاسم بعد
 * /effect/ هو اسم مسار الحفظ، مثل expense أو cancel-sale). يجيب بما سيتغير
 * لو حُفظ الجسم الآن: كل صندوق، وصافي الربح، وما لك وما عليك لكل شخص،
 * وباقي الطلب وحالته — وما تغيّر وحده يُرجع.
 *
 * العقد: المحرك واحد — الفعل الحقيقي نفسه (manageV2Saves.ts) يُشغَّل داخل
 * معاملة تُرجَع دائماً (application/manage/effect.ts)، فلا تُكتب عملية ولا
 * حجوزات تكرار ولا أسطر تدقيق، والعملية المرفوضة تعيد الرفض نفسه الذي
 * يعيده الحفظ الحقيقي (نفس رمز §11 ونفس الحالة). الثقة ككل كتابة: مشروع
 * المتصل وحده (R-24 عبر projectWrite)، وحارس حساب الإدارة قبل قراءة الجسم.
 */
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import { HttpError } from "../http.ts";
import { previewEffect } from "../application/manage/effect.ts";
import { jsonResponse, projectWrite, toHttpError } from "./manageV2Shared.ts";
import { isManageSaveKind, MANAGE_SAVES } from "./manageV2Saves.ts";

export function registerManageV2EffectRoute(router: ApiRouter): void {
  router.post(
    "api/manage-v2/effect/:save",
    authedRoute(async (ctx, auth) => {
      const kind = ctx.params.save;
      if (!isManageSaveKind(kind)) {
        throw new HttpError(400, "bad_request", { field: "save" });
      }
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      try {
        return jsonResponse(
          await previewEffect(sql, {
            projectId,
            today,
            run: tx => MANAGE_SAVES[kind](tx, { projectId, createdByAccountId, today, body }),
          }),
        );
      } catch (error) {
        toHttpError(error);
      }
    }),
  );
}
