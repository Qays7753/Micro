/**
 * أ4 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): مسارات الأرقام الثلاثة — قراءة
 * فقط، لصاحب المشروع وحده كما في قراءات مانج (R-24: المشروع هو مشروع
 * النداء، لا مشروع من الطلب؛ مشروع آخر أو مجهول = 404 نفسه)، بلا موافقة
 * المساعد الذكي (لا ذكاء ولا مزود هنا)، وبحد في الدقيقة بالطريقة الموجودة.
 *  - POST /api/ask/figures — من طلب إلى 6 طلبات، والأجوبة بالترتيب نفسه.
 *  - GET  /api/ask/names   — الأسماء التي يحتاجها فهم الكلام.
 *  - POST /api/ask/draft-check — فحوص المسودات قبل «تأكيد» (قراءة فقط).
 */
import type postgres from "postgres";
import type { Db } from "../db/db.ts";
import { rawSqlOf } from "../db/db.ts";
import { ammanDateString, nowMs } from "../clock.ts";
import { HttpError, jsonResponse, requireJsonBody } from "../http.ts";
import type { ApiRouter, RouteContext } from "../router.ts";
import { readJsonBody } from "../router.ts";
import { enforceRate, minuteBucket } from "../ratelimit.ts";
import { authedRoute } from "../routes.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { listWorkspaceMemberships } from "../authorization.ts";
import { requireProject } from "./manageV2Shared.ts";
import type { AskFigureRequest, AskOperationDraft } from "../../../../src/domain/ask/index.js";
import { answerAskRequests } from "../application/ask/figures/askFigures.js";
import { newAskCall } from "../application/ask/figures/askCall.js";
import { loadAskData } from "../application/ask/figures/askData.js";
import { askNamesOf } from "../application/ask/figures/askNames.js";
import { askDraftChecksOf } from "../application/ask/figures/askDraftCheck.js";

const MAX_REQUESTS = 6;
/** حد الدقيقة للمسارات الثلاثة معاً (كل نداء يصل إلى 6 طلبات). */
const RATE_PER_MINUTE = 30;

/** فتح كل مسار: الحد في الدقيقة، ثم مشروع النداء نفسه (R-24)، والسياق
 * المعلن (`workspaceId`) إن وُجد لا يكون إلا للنداء — سواه 404 مثل «لا
 * مشروع». */
async function ownerProject(
  ctx: RouteContext,
  auth: AuthenticatedContext,
  workspaceId: unknown,
): Promise<{ sql: postgres.Sql; projectId: string }> {
  const now = nowMs();
  await enforceRate(
    ctx.env.DB,
    minuteBucket("ask-figures", auth.identityId, now),
    RATE_PER_MINUTE,
    60_000,
    now,
  );
  const sql = rawSqlOf(ctx.env);
  const projectId = await requireProject(sql, auth, undefined);
  if (typeof workspaceId === "string" && workspaceId.length > 0) {
    const memberships = await listWorkspaceMemberships(ctx.env.DB as Db, auth.identityId);
    if (!memberships.some(m => m.workspaceId === workspaceId)) {
      throw new HttpError(404, "not_found", { surface: "ask_project" });
    }
  }
  return { sql, projectId };
}

/** POST /api/ask/figures — الأجوبة بترتيب الطلبات؛ الطلب بلا معنى 400 واضح. */
export async function askFiguresRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const { sql, projectId } = await ownerProject(ctx, auth, body.workspaceId);
  const requests = body.requests;
  if (!Array.isArray(requests) || requests.length < 1 || requests.length > MAX_REQUESTS) {
    throw new HttpError(400, "bad_request", { field: "requests", reason: "one_to_six_requests" });
  }
  const today = ammanDateString(Date.now());
  const answers = await answerAskRequests(sql, projectId, today, requests as AskFigureRequest[]);
  return jsonResponse({ today, answers });
}

/** GET /api/ask/names — الأسماء من بيانات مشروع النداء وحده. */
export async function askNamesRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const { sql, projectId } = await ownerProject(
    ctx,
    auth,
    new URL(ctx.request.url).searchParams.get("workspaceId") ?? undefined,
  );
  const today = ammanDateString(Date.now());
  const call = newAskCall(await loadAskData(sql, projectId, today));
  return jsonResponse(askNamesOf(call));
}

/** POST /api/ask/draft-check — فحوص المسودات بالترتيب؛ قراءة فقط. */
export async function askDraftCheckRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const { sql, projectId } = await ownerProject(ctx, auth, body.workspaceId);
  const operations = body.operations;
  if (!Array.isArray(operations)) {
    throw new HttpError(400, "bad_request", { field: "operations" });
  }
  const today = ammanDateString(Date.now());
  const call = newAskCall(await loadAskData(sql, projectId, today));
  return jsonResponse(askDraftChecksOf(call, today, operations as AskOperationDraft[], Date.now()));
}

/** تسجيل المسارات الثلاثة (من routes.manage.ts). */
export function registerAskFiguresRoutes(router: ApiRouter): void {
  router.post("api/ask/figures", authedRoute(askFiguresRoute));
  router.get("api/ask/names", authedRoute(askNamesRoute));
  router.post("api/ask/draft-check", authedRoute(askDraftCheckRoute));
}
