/**
 * مسارات «اسأل مايكرو» الجديدة (أمر خادم المساعد الذكي 31/12/2026). تسجيلها
 * كله هنا، و`routes.ts` يستدعي دالة واحدة. المسار القديم (`api/ask.ts`:
 * `POST /api/ask` و`GET /api/ask/status`) يبقى كما هو لصفحته القديمة.
 *
 * الحالة `GET /api/ask/assistant` تعيد `AskAssistantStatus` كما هي في
 * الحقيقة: `enabled` و`voiceEnabled` لا تصحّان إلا والمفتاح يعمل وربط
 * `AI` موجود — تشغيل المفتاح بلا ربط لا يقول «يعمل». بلا ترحيل 0060
 * يعمل المسار: مطفأ، والإذن كما في الجدول القديم.
 */
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { jsonResponse } from "../http.ts";
import { nowMs } from "../clock.ts";
import { readAskAssistantStatus } from "../application/ask/assistant/gate.ts";

export function registerAskAssistantRoutes(router: ApiRouter): void {
  router.get(
    "api/ask/assistant",
    authedRoute(async (ctx, auth) =>
      jsonResponse(await readAskAssistantStatus(ctx.env.DB, ctx.env, auth.identityId, nowMs())),
    ),
  );
}
