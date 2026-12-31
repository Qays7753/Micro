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
import { readJsonBody, type ApiRouter, type RouteContext } from "../router.ts";
import { authedRoute } from "../routes.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { HttpError, jsonResponse, requireJsonBody } from "../http.ts";
import { nowMs } from "../clock.ts";
import { readAskAssistantStatus } from "../application/ask/assistant/gate.ts";
import { understandAsk } from "../application/ask/assistant/understand.ts";
import { ASK_TEXT_MAX_CHARS } from "../../../../src/domain/ask/conversation.js";

export function registerAskAssistantRoutes(router: ApiRouter): void {
  router.get(
    "api/ask/assistant",
    authedRoute(async (ctx, auth) =>
      jsonResponse(await readAskAssistantStatus(ctx.env.DB, ctx.env, auth.identityId, nowMs())),
    ),
  );
  // أمر ذ5: فهم رسالة المستخدم — الجسم { workspaceId?, text, recent }.
  router.post(
    "api/ask/understand",
    authedRoute(async (ctx, auth) => understandRoute(ctx, auth)),
  );
}

/** جسم الفهم كما في العقد: نص 1–500 حرفاً، وآخر رسالتين كذلك. */
async function understandRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 1 || text.length > ASK_TEXT_MAX_CHARS)
    throw new HttpError(400, "bad_request", { field: "text" });
  const recent = Array.isArray(body.recent) ? body.recent : [];
  if (
    recent.length > 2 ||
    recent.some(item => typeof item !== "string" || item.length > ASK_TEXT_MAX_CHARS)
  ) {
    throw new HttpError(400, "bad_request", { field: "recent" });
  }
  if (body.workspaceId !== undefined && typeof body.workspaceId !== "string") {
    throw new HttpError(400, "bad_request", { field: "workspaceId" });
  }
  return jsonResponse(
    await understandAsk(
      ctx.env.DB,
      ctx.env,
      auth.identityId,
      {
        workspaceId: typeof body.workspaceId === "string" ? body.workspaceId : undefined,
        text,
        recent: recent as string[],
      },
      nowMs(),
    ),
  );
}
