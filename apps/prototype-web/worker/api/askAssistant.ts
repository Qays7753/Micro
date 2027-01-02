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
import {
  readBodyBytesWithin,
  readBodyTextWithin,
  readJsonBody,
  type ApiRouter,
  type RouteContext,
} from "../router.ts";
import { transcribeAsk } from "../application/ask/assistant/voice.ts";
import { authedRoute } from "../routes.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { HttpError, jsonResponse, requireJsonBody } from "../http.ts";
import { nowMs } from "../clock.ts";
import { readAskAssistantStatus } from "../application/ask/assistant/gate.ts";
import { understandAsk } from "../application/ask/assistant/understand.ts";
import { explainAsk } from "../application/ask/assistant/explain.ts";
import { askRequireProject } from "../application/ask/assistant/gate.ts";
import {
  ASK_MEMORY_ID_PATTERN,
  AskMemoryUnavailableError,
  addAskMemoryLine,
  cleanMemoryText,
  deleteAskMemoryLine,
  listAskMemory,
} from "../application/ask/assistant/memory.ts";
import {
  IMPROVE_ID_PATTERN,
  IMPROVE_PER_HOUR,
  AskImproveUnavailableError,
  askImproveTableExists,
  cleanImprovementText,
  createImprovementQuestion,
} from "../application/ask/assistant/improve.ts";
import { enforceRate, identityBucketKey, windowBucket } from "../ratelimit.ts";
import {
  ASK_TEXT_MAX_CHARS,
  ASK_TOPICS,
  ASK_VOICE_MAX_BYTES,
  ASK_VOICE_TYPES,
  type AskAdvisorQuestion,
  type AskExplainBody,
  type AskOperationDraft,
  type AskPreviousQuestion,
  type AskUnderstandBody,
} from "../../../../src/domain/ask/conversation.js";
import type { AskPeriod } from "../../../../src/domain/ask/contract.js";
import { ASK_QUESTIONS } from "../../../../src/domain/ask/questions.js";
import {
  ASK_OPERATION_BOXES,
  ASK_OPERATION_TYPES,
  ASK_TO_BOXES,
} from "../application/ask/assistant/schemas.ts";
import { ASK_MEMORY_MAX_LINES } from "../../../../src/domain/ask/conversation.js";
import { parseDateOnly } from "../clock.ts";

export function registerAskAssistantRoutes(router: ApiRouter): void {
  router.get(
    "api/ask/assistant",
    authedRoute(async (ctx, auth) =>
      jsonResponse(await readAskAssistantStatus(ctx.env.DB, ctx.env, auth.identityId, nowMs())),
    ),
  );
  // أمر ذ5 (والنسخة الثالثة): فهم رسالة المستخدم — الجسم AskUnderstandBody.
  router.post(
    "api/ask/understand",
    authedRoute(async (ctx, auth) => understandRoute(ctx, auth)),
  );
  // أمر ذ6: الشرح والاستشارة — الجسم AskExplainBody.
  router.post(
    "api/ask/explain",
    authedRoute(async (ctx, auth) => explainRoute(ctx, auth)),
  );
  // أمر ذ7: الذاكرة (قراءة وإضافة وحذف) وأسئلة التحسين.
  router.get(
    "api/ask/memory",
    authedRoute(async (ctx, auth) => memoryListRoute(ctx, auth)),
  );
  router.post(
    "api/ask/memory",
    authedRoute(async (ctx, auth) => memoryAddRoute(ctx, auth)),
  );
  router.delete(
    "api/ask/memory",
    authedRoute(async (ctx, auth) => memoryDeleteRoute(ctx, auth)),
  );
  router.post(
    "api/ask/improve",
    authedRoute(async (ctx, auth) => improveRoute(ctx, auth)),
  );
  // أمر ذ9: الصوت — الجسم ملف الصوت نفسه (لا JSON)، ولا يُحفظ.
  router.post(
    "api/ask/transcribe",
    authedRoute(async (ctx, auth) => transcribeRoute(ctx, auth)),
  );
}

/** POST /api/ask/transcribe — جسم خام بنوع من ASK_VOICE_TYPES وحتى ASK_VOICE_MAX_BYTES. */
async function transcribeRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const type = (ctx.request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!(ASK_VOICE_TYPES as readonly string[]).includes(type)) {
    throw new HttpError(415, "unsupported_media_type", { supported: ASK_VOICE_TYPES });
  }
  const audio = await readBodyBytesWithin(ctx.request, ASK_VOICE_MAX_BYTES);
  if (audio.byteLength === 0) throw new HttpError(400, "bad_request", { field: "body" });
  return jsonResponse(await transcribeAsk(ctx.env.DB, ctx.env, auth.identityId, audio, nowMs()));
}

/** أقصى عدد مسودات مفتوحة تُرسل في طلب الفهم. */
export const ASK_DRAFTS_MAX = 5;
/** أقصى طول لسؤال المساعد. */
export const ASK_ADVISOR_QUESTION_MAX_CHARS = 200;

const PERIOD_KINDS = new Set(["day", "week", "month", "year", "range", "last_days", "since_start"]);

/** فترة كما في العقد: `to` تاريخ صحيح، و`from` تاريخ صحيح أو null. */
function readOptionalPeriod(value: unknown, field: string): AskPeriod | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) badField(field);
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.kind !== "string" || !PERIOD_KINDS.has(candidate.kind)) badField(field);
  if (typeof candidate.to !== "string" || parseDateOnly(candidate.to) === null) badField(field);
  const from = candidate.from === null ? null : candidate.from;
  if (from !== null && (typeof from !== "string" || parseDateOnly(from) === null)) badField(field);
  return { kind: candidate.kind as AskPeriod["kind"], from: from as string | null, to: candidate.to };
}

function readDraft(value: unknown): AskOperationDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) badField("drafts");
  const draft = value as Record<string, unknown>;
  if (typeof draft.type !== "string" || !(ASK_OPERATION_TYPES as readonly string[]).includes(draft.type))
    badField("drafts");
  const number = (field: string): number | null => {
    const raw = draft[field];
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) badField("drafts");
    return raw;
  };
  const text = (field: string): string | null => {
    const raw = draft[field];
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "string" || raw.length > ASK_TEXT_MAX_CHARS) badField("drafts");
    return raw;
  };
  const box = text("box");
  const toBox = text("toBox");
  if (box !== null && !(ASK_OPERATION_BOXES as readonly string[]).includes(box)) badField("drafts");
  if (toBox !== null && !(ASK_TO_BOXES as readonly string[]).includes(toBox)) badField("drafts");
  return {
    type: draft.type as AskOperationDraft["type"],
    amountFils: number("amountFils"),
    unitPriceFils: number("unitPriceFils"),
    quantityMilli: number("quantityMilli"),
    paidFils: number("paidFils"),
    category: text("category"),
    personName: text("personName"),
    itemName: text("itemName"),
    box: box as AskOperationDraft["box"],
    toBox: toBox as AskOperationDraft["toBox"],
    effectiveOn: text("effectiveOn"),
    timeMinutes: number("timeMinutes"),
    missing: [],
    guessed: [],
  };
}

/** جسم الفهم كما في العقد: نص 1–500 حرفاً، وآخر رسالتين كذلك، والمسودات المفتوحة
 * وسؤال المساعد والسؤال السابق اختيارية (النسخة الثالثة 2/1/2027). */
export function readUnderstandBody(raw: Record<string, unknown>): AskUnderstandBody {
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (text.length < 1 || text.length > ASK_TEXT_MAX_CHARS) badField("text");
  let drafts: AskOperationDraft[] | undefined;
  if (raw.drafts !== undefined && raw.drafts !== null) {
    if (!Array.isArray(raw.drafts) || raw.drafts.length > ASK_DRAFTS_MAX) badField("drafts");
    drafts = raw.drafts.map(readDraft);
  }
  let advisor: AskAdvisorQuestion | undefined;
  if (raw.advisor !== undefined && raw.advisor !== null) {
    if (typeof raw.advisor !== "object" || Array.isArray(raw.advisor)) badField("advisor");
    const value = raw.advisor as Record<string, unknown>;
    if (typeof value.topic !== "string" || !(ASK_TOPICS as readonly string[]).includes(value.topic))
      badField("advisor");
    if (
      typeof value.question !== "string" ||
      value.question.trim().length < 1 ||
      value.question.length > ASK_ADVISOR_QUESTION_MAX_CHARS
    )
      badField("advisor");
    advisor = { topic: value.topic as AskAdvisorQuestion["topic"], question: value.question.trim() };
  }
  let previousQuestion: AskPreviousQuestion | undefined;
  if (raw.previousQuestion !== undefined && raw.previousQuestion !== null) {
    if (typeof raw.previousQuestion !== "object" || Array.isArray(raw.previousQuestion))
      badField("previousQuestion");
    const value = raw.previousQuestion as Record<string, unknown>;
    if (
      typeof value.id !== "number" ||
      !Number.isInteger(value.id) ||
      value.id < 1 ||
      value.id > ASK_QUESTIONS.length
    )
      badField("previousQuestion");
    previousQuestion = { id: value.id, period: readOptionalPeriod(value.period, "previousQuestion") };
  }
  return {
    workspaceId: optionalString(raw.workspaceId, "workspaceId", 64),
    text,
    recent: readRecent(raw.recent),
    ...(drafts === undefined ? {} : { drafts }),
    ...(advisor === undefined ? {} : { advisor }),
    ...(previousQuestion === undefined ? {} : { previousQuestion }),
  };
}

/** POST /api/ask/understand */
async function understandRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = readUnderstandBody(requireJsonBody(await readJsonBody(ctx.request)));
  return jsonResponse(await understandAsk(ctx.env.DB, ctx.env, auth.identityId, body, nowMs()));
}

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
    if (typeof candidate.kind !== "string" || !PERIOD_KINDS.has(candidate.kind)) badField("period");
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
  /* قيم البارامترات كما في عقد الأرقام (`AskReportParams`): الأسماء نصوص،
   * والأعداد (مبالغ بالقرش وأعداد وحدات ونسب) أعداد صحيحة غير سالبة، ولا
   * مفتاح خارج العقد — فلا يصل إلى دالة المال ما يكسرها (مراجعة الإغلاق
   * 01/01/2027). */
  const PARAM_STRING_KEYS: ReadonlySet<string> = new Set(["personName", "productId", "componentName"]);
  const PARAM_NUMBER_KEYS: ReadonlySet<string> = new Set([
    "orderNumber",
    "newPriceFils",
    "amountFils",
    "quantityMilli",
    "markupCenti",
  ]);
  if (params !== undefined) {
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (value === undefined || value === null) {
        if (!PARAM_STRING_KEYS.has(key) && !PARAM_NUMBER_KEYS.has(key)) badField("params");
        continue;
      }
      const valid = PARAM_STRING_KEYS.has(key)
        ? typeof value === "string"
        : PARAM_NUMBER_KEYS.has(key) &&
          typeof value === "number" &&
          Number.isSafeInteger(value) &&
          value >= 0;
      if (!valid) badField("params");
    }
  }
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
  const advisorQuestion = optionalString(
    raw.advisorQuestion,
    "advisorQuestion",
    ASK_ADVISOR_QUESTION_MAX_CHARS,
  );
  return {
    workspaceId: optionalString(raw.workspaceId, "workspaceId", 64),
    mode: raw.mode,
    text,
    recent: readRecent(raw.recent),
    topic: raw.topic as AskExplainBody["topic"],
    ...(advisorQuestion === undefined ? {} : { advisorQuestion }),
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

/** مشروع الطالب من `workspaceId` (يكرر مشروعه وحده) أو 404. */
async function askProjectOf(
  ctx: RouteContext,
  auth: AuthenticatedContext,
  claimed: unknown,
): Promise<string> {
  return askRequireProject(ctx.env.DB, auth.identityId, claimed);
}

/** GET /api/ask/memory?workspaceId= — سطور الذاكرة لمشروع الطالب؛ الجدول الغائب = فارغ. */
async function memoryListRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = await askProjectOf(ctx, auth, ctx.url.searchParams.get("workspaceId") ?? undefined);
  return jsonResponse({ lines: await listAskMemory(ctx.env.DB, projectId) });
}

/** POST /api/ask/memory — الجسم { workspaceId?, id, text }: إضافة سطر بمعرّف من العميل. */
async function memoryAddRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = requireJsonBody(await readJsonBody(ctx.request));
  const projectId = await askProjectOf(ctx, auth, body.workspaceId);
  if (typeof body.id !== "string" || !ASK_MEMORY_ID_PATTERN.test(body.id)) badField("id");
  if (typeof body.text !== "string") badField("text");
  const text = cleanMemoryText(body.text);
  if (text === null) badField("text");
  try {
    const outcome = await addAskMemoryLine(
      ctx.env.DB,
      projectId,
      { id: body.id.toLowerCase(), text },
      nowMs(),
    );
    if (outcome === "full")
      throw new HttpError(409, "conflict", { reason: "memory_full", maxLines: ASK_MEMORY_MAX_LINES });
    return jsonResponse({ ok: true, duplicate: outcome === "duplicate" }, outcome === "added" ? 201 : 200);
  } catch (error) {
    if (error instanceof AskMemoryUnavailableError) throw new HttpError(503, "ask_memory_unavailable");
    throw error;
  }
}

/** DELETE /api/ask/memory?workspaceId=&id= — حذف سطر لمشروع الطالب وحده. */
async function memoryDeleteRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = await askProjectOf(ctx, auth, ctx.url.searchParams.get("workspaceId") ?? undefined);
  const id = ctx.url.searchParams.get("id") ?? "";
  if (!ASK_MEMORY_ID_PATTERN.test(id)) badField("id");
  let deleted: boolean;
  try {
    deleted = await deleteAskMemoryLine(ctx.env.DB, projectId, id.toLowerCase());
  } catch (error) {
    if (error instanceof AskMemoryUnavailableError) throw new HttpError(503, "ask_memory_unavailable");
    throw error;
  }
  if (!deleted) throw new HttpError(404, "not_found", { surface: "ask_manage_project" });
  return jsonResponse({ ok: true });
}

const IMPROVE_BODY_MAX_BYTES = 4 * 1024;
const HOUR_MS = 60 * 60 * 1000;

/** POST /api/ask/improve — الجسم { id, text } حصراً؛ الهوية من الجلسة. */
async function improveRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const db = ctx.env.DB;
  const now = nowMs();
  if (!(await askImproveTableExists(db))) throw new HttpError(503, "ask_improve_unavailable");
  const raw = await readBodyTextWithin(ctx.request, IMPROVE_BODY_MAX_BYTES);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, "bad_request", { reason: "invalid_json" });
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) badField("body");
  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 2 || !["id", "text"].every(key => key in record)) badField("body");
  if (typeof record.id !== "string" || !IMPROVE_ID_PATTERN.test(record.id)) badField("id");
  if (typeof record.text !== "string") badField("text");
  const text = cleanImprovementText(record.text);
  if (text === null) badField("text");
  await enforceRate(
    db,
    windowBucket("ask-improve", await identityBucketKey(auth.identityId), now, HOUR_MS),
    IMPROVE_PER_HOUR,
    HOUR_MS,
    now,
  );
  try {
    const created = await createImprovementQuestion(db, auth.identityId, { id: record.id, text }, now);
    return jsonResponse({ ok: true }, created === "created" ? 201 : 200);
  } catch (error) {
    if (error instanceof AskImproveUnavailableError) throw new HttpError(503, "ask_improve_unavailable");
    throw error;
  }
}
