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
import { explainAsk } from "../application/ask/assistant/explain.ts";
import {
  ASK_TEXT_MAX_CHARS,
  ASK_TOPICS,
  type AskExplainBody,
} from "../../../../src/domain/ask/conversation.js";
import type { AskPeriod } from "../../../../src/domain/ask/contract.js";
import { parseDateOnly } from "../clock.ts";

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
  // أمر ذ6: الشرح والاستشارة — الجسم AskExplainBody.
  router.post(
    "api/ask/explain",
    authedRoute(async (ctx, auth) => explainRoute(ctx, auth)),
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

const ASK_PERIOD_KINDS = new Set(["day", "week", "month", "year", "range", "last_days", "since_start"]);

function badField(field: string): never {
  throw new HttpError(400, "bad_request", { field });
}

function optionalString(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > max) badField(field);
  return value;
}

function readRecent(value: unknown): string[] {
  const recent = value === undefined ? [] : value;
  if (!Array.isArray(recent) || recent.length > 2) badField("recent");
  for (const item of recent)
    if (typeof item !== "string" || item.length > ASK_TEXT_MAX_CHARS) badField("recent");
  return recent as string[];
}

/** جسم الشرح كما في العقد؛ كل حقل اختياري إلا الوضع والنص والموضوع. */
export function readExplainBody(raw: Record<string, unknown>): AskExplainBody {
  if (raw.mode !== "explain" && raw.mode !== "consult") badField("mode");
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (text.length < 1 || text.length > ASK_TEXT_MAX_CHARS) badField("text");
  if (typeof raw.topic !== "string" || !(ASK_TOPICS as readonly string[]).includes(raw.topic))
    badField("topic");
  let period: AskPeriod | undefined;
  if (raw.period !== undefined && raw.period !== null) {
    const candidate = raw.period as Record<string, unknown>;
    if (typeof candidate !== "object" || candidate === null) badField("period");
    if (typeof candidate.kind !== "string" || !ASK_PERIOD_KINDS.has(candidate.kind)) badField("period");
    if (typeof candidate.to !== "string" || parseDateOnly(candidate.to) === null) badField("period");
    const from = candidate.from === null ? null : candidate.from;
    if (from !== null && (typeof from !== "string" || parseDateOnly(from) === null)) badField("period");
    period = { kind: candidate.kind as AskPeriod["kind"], from: from as string | null, to: candidate.to };
  }
  const filter =
    raw.filter === undefined || raw.filter === null ? undefined : (raw.filter as AskExplainBody["filter"]);
  if (filter !== undefined && (typeof filter !== "object" || filter === null)) badField("filter");
  const params =
    raw.params === undefined || raw.params === null ? undefined : (raw.params as AskExplainBody["params"]);
  if (params !== undefined && (typeof params !== "object" || params === null)) badField("params");
  const requests = raw.requests === undefined ? undefined : (raw.requests as AskExplainBody["requests"]);
  if (
    requests !== undefined &&
    (!Array.isArray(requests) ||
      requests.length > 6 ||
      requests.some(item => typeof item !== "object" || item === null))
  ) {
    badField("requests");
  }
  const previousPackHash = optionalString(raw.previousPackHash, "previousPackHash", 64);
  if (previousPackHash !== undefined && !/^[0-9a-f]{64}$/.test(previousPackHash))
    badField("previousPackHash");
  if (
    raw.asksUsed !== undefined &&
    (typeof raw.asksUsed !== "number" || !Number.isInteger(raw.asksUsed) || raw.asksUsed < 0)
  ) {
    badField("asksUsed");
  }
  return {
    workspaceId: optionalString(raw.workspaceId, "workspaceId", 64),
    mode: raw.mode,
    text,
    recent: readRecent(raw.recent),
    topic: raw.topic as AskExplainBody["topic"],
    ...(period === undefined ? {} : { period }),
    ...(filter === undefined ? {} : { filter }),
    ...(params === undefined ? {} : { params }),
    ...(requests === undefined ? {} : { requests }),
    ...(previousPackHash === undefined ? {} : { previousPackHash }),
    ...(raw.asksUsed === undefined ? {} : { asksUsed: raw.asksUsed }),
  };
}

/** POST /api/ask/explain */
async function explainRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = readExplainBody(requireJsonBody(await readJsonBody(ctx.request)));
  return jsonResponse(await explainAsk(ctx.env.DB, ctx.env, auth.identityId, body, nowMs()));
}
