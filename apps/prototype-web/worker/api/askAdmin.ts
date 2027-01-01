/**
 * مسارات إدارة «المساعد الذكي» (أمر خادم المساعد الذكي 31/12/2026 — ذ8):
 * القراءة الواحدة لصفحة الإدارة، وتحديث الإعدادات، وتعليم أسئلة التحسين.
 * الإدارة وحدها في كل مسار بنقطة الفحص الواحدة `requireAdmin`، فيأخذ غير
 * المدير الرفض نفسه (403 admin_only) كأي مسار إداري آخر، والزائر 401.
 *
 * لا نص سؤال ولا جواب يخرج من هذه المسارات: الاستهلاك أعداد، والنص الوحيد
 * نص أسئلة التحسين التي كتبها المستخدم بنفسه.
 */
import { requireAdmin } from "../auth/admin.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { nowMs } from "../clock.ts";
import { ADMIN_REASON_MIN } from "../auth/admin.ts";
import { HttpError, jsonResponse, requireJsonBody } from "../http.ts";
import { authedRoute } from "../routes.ts";
import { command } from "../commands.ts";
import { readJsonBody, type ApiRouter, type RouteContext } from "../router.ts";
import { IMPROVE_ID_PATTERN } from "../application/ask/assistant/improve.ts";
import {
  AskAdminUnavailableError,
  parseAskSettingsPatch,
  readAskAdminOverview,
  setAskImprovementHandled,
  updateAskSettings,
} from "../application/ask/assistant/admin.ts";

const REASON_MAX = 500;

export function registerAskAdminRoutes(router: ApiRouter): void {
  router.get("api/admin/ask", authedRoute(askAdminOverviewRoute));
  router.put("api/admin/ask", command("admin-ask-settings-update", authedRoute(askAdminUpdateRoute)));
  router.post(
    "api/admin/ask/improvements/:id/handled",
    command("admin-ask-improvement-handled", authedRoute(askAdminHandledRoute)),
  );
}

/** GET /api/admin/ask — الإعدادات والحالة والاستهلاك وأسئلة التحسين. */
async function askAdminOverviewRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse(await readAskAdminOverview(ctx.env.DB, ctx.env, nowMs()));
}

/** PUT /api/admin/ask — الجسم { settings: {…}, reason }: الفروق الفعلية فقط، وكل تغيير في السجل قبل وبعد. */
async function askAdminUpdateRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const db = ctx.env.DB;
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const keys = Object.keys(body);
  if (keys.length !== 2 || !("settings" in body) || !("reason" in body)) badField("body");
  const parsed = parseAskSettingsPatch(body.settings);
  if (!parsed.ok) badField(parsed.field);
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < ADMIN_REASON_MIN) badField("reason");
  const now = nowMs();
  let result;
  try {
    result = await updateAskSettings(db, auth.identityId, parsed.patch, reason.slice(0, REASON_MAX), now);
  } catch (error) {
    if (error instanceof AskAdminUnavailableError) throw new HttpError(503, "ask_settings_unavailable");
    throw error;
  }
  const overview = await readAskAdminOverview(db, ctx.env, now);
  return jsonResponse({
    ok: true,
    settings: overview.settings,
    state: overview.state,
    changes: result.changes,
  });
}

/** POST /api/admin/ask/improvements/:id/handled — الجسم { handled } حصراً. */
async function askAdminHandledRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const id = ctx.params.id ?? "";
  if (!IMPROVE_ID_PATTERN.test(id)) badField("id");
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const keys = Object.keys(body);
  if (keys.length !== 1 || !("handled" in body) || typeof body.handled !== "boolean") badField("body");
  const now = nowMs();
  try {
    const result = await setAskImprovementHandled(ctx.env.DB, auth.identityId, id, body.handled, now);
    if (result === null) throw new HttpError(404, "not_found");
    return jsonResponse({ ok: true, handledAt: result.handledAt });
  } catch (error) {
    if (error instanceof AskAdminUnavailableError) throw new HttpError(503, "ask_improve_unavailable");
    throw error;
  }
}

function badField(field: string): never {
  throw new HttpError(400, "bad_request", { field });
}
