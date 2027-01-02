/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): مسارا بلاغات المستخدمين.
 *
 * POST /api/problem-reports — للمستخدم المسجّل وحده (401 لغيره):
 *  - الهوية من الجلسة، لا من الطلب.
 *  - الحقول الأربعة حصراً: id (معرّف العميل)، text، screen، appVersion.
 *    أي حقل زائد أو قيمة خارج القوائم: 400 bad_request بحقل معلن.
 *  - النص 5–500 حرفاً بعد القص، والشاشة قالب routeTemplateFor بلا معرّفات
 *    ولا استعلام، والنسخة — بنفس فحص clientCrashes.ts.
 *  - حد 5 بلاغات في الساعة لكل حساب (دلو هوية SHA-256 بلا هوية خام).
 *  - إعادة الإرسال بالمعرّف نفسه لا تنشئ بلاغاً ثانياً وترجع الرقم نفسه.
 *  - الرد يحمل reportNo (رقم تلقائي متزايد من ترحيل 0062) أو null قبله.
 *  - الجدول غائب (ترحيل 0058 لم يُطبَّق): 503 واضحاً — لا يقول «وصل».
 *  - النص لا يُسجَّل ولا يظهر في أي خطأ أو تفاصيل.
 *
 * GET /api/admin/problem-reports — الإدارة وحدها (401/403): غير المعالج
 * أولاً ثم الأحدث، 50 في الصفحة، وoffset للصفحة التالية. الجدول الغائب =
 * قائمة فارغة.
 *
 * POST /api/admin/problem-reports/:id/handled — الإدارة وحدها: تعليم
 * «تمت المعالجة» والتراجع عنه (جسم {handled:boolean} حصراً).
 */
import { requireAdmin } from "../auth/admin.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { nowMs } from "../clock.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { enforceRate, identityBucketKey, windowBucket } from "../ratelimit.ts";
import { readBodyTextWithin, type RouteContext } from "../router.ts";
import {
  PROBLEM_REPORT_ID_PATTERN,
  PROBLEM_REPORT_SCREEN_MAX,
  PROBLEM_REPORT_SCREEN_PATTERN,
  PROBLEM_REPORT_TEXT_MAX,
  PROBLEM_REPORT_TEXT_MIN,
  PROBLEM_REPORT_VERSION_MAX,
  PROBLEM_REPORT_VERSION_PATTERN,
  PROBLEM_REPORTS_PER_HOUR,
  ProblemReportsUnavailableError,
  createProblemReport,
  listProblemReports,
  markProblemReportHandled,
  problemReportsTableExists,
} from "../application/problemReports.ts";

const HOUR_MS = 60 * 60 * 1000;

/** حدّ صغير لحجم الطلب: نص البلاغ (500 حرفاً كحد أقصى) مع الحقول الثلاثة
 * القصيرة — 4 كيلوبايت سقف كافٍ بمرحلة، يُرفض بما يتجاوزه قبل أي تحليل. */
const PROBLEM_REPORT_BODY_MAX_BYTES = 4 * 1024;

/** حجم جسم فعل التعليم الإداري — حقل منطقي واحد. */
const HANDLED_BODY_MAX_BYTES = 256;

/** حد ثابت للصفحة (نص الأمر: 50 في الصفحة). */
const ADMIN_PAGE_SIZE = 50;

function rejectField(field: string): never {
  throw new HttpError(400, "bad_request", { field });
}

/** طول النص بعد القص بالحروف (نقاط Unicode) — يطابق char_length في القاعدة. */
function textLength(text: string): number {
  return Array.from(text).length;
}

/** قراءة الحمولة الأربعة حصراً: أي حقل زائد أو قيمة خارج القوائم: 400. */
async function readProblemReportPayload(request: Request): Promise<{
  id: string;
  text: string;
  screen: string;
  appVersion: string;
}> {
  const raw = await readBodyTextWithin(request, PROBLEM_REPORT_BODY_MAX_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, "bad_request", { reason: "invalid_json" });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) rejectField("body");
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 4 || !["id", "text", "screen", "appVersion"].every(key => key in record)) {
    rejectField("body");
  }
  for (const key of keys) {
    if (typeof record[key] !== "string") rejectField(key);
  }
  const { id, text, screen, appVersion } = record as Record<string, string>;
  if (!PROBLEM_REPORT_ID_PATTERN.test(id)) rejectField("id");
  const trimmed = text.trim();
  const length = textLength(trimmed);
  if (length < PROBLEM_REPORT_TEXT_MIN || length > PROBLEM_REPORT_TEXT_MAX) rejectField("text");
  if (screen.length > PROBLEM_REPORT_SCREEN_MAX || !PROBLEM_REPORT_SCREEN_PATTERN.test(screen)) {
    rejectField("screen");
  }
  if (appVersion.length > PROBLEM_REPORT_VERSION_MAX || !PROBLEM_REPORT_VERSION_PATTERN.test(appVersion)) {
    rejectField("appVersion");
  }
  return { id, text: trimmed, screen, appVersion };
}

/** POST /api/problem-reports — للمستخدم المسجّل وحده؛ الهوية من الجلسة. */
export async function reportProblem(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const db = ctx.env.DB;
  const now = nowMs();
  /* الجدول غائب: خطأ واضح قبل أي عدّ أو كتابة — لا يتحول إلى «وصل» ولا
   * إلى 429 بعد محاولات. */
  if (!(await problemReportsTableExists(db))) throw new HttpError(503, "problem_reports_unavailable");
  const payload = await readProblemReportPayload(ctx.request);
  await enforceRate(
    db,
    windowBucket("problem-report", await identityBucketKey(auth.identityId), now, HOUR_MS),
    PROBLEM_REPORTS_PER_HOUR,
    HOUR_MS,
    now,
  );
  try {
    const created = await createProblemReport(db, auth.identityId, payload, now);
    /* 201 عند الإنشاء، و200 عند تكرار المعرّف نفسه — ولا فرق في أثرهما ولا
     * في الرقم (ترحيل 0062: رقم تلقائي يُقال للمرسل ويظهر للإدارة؛ وقبل
     * الترحيل reportNo null ويُقال «وصل بلاغك» بلا رقم). */
    return jsonResponse({ ok: true, reportNo: created.reportNo }, created.status === "created" ? 201 : 200);
  } catch (error) {
    if (error instanceof ProblemReportsUnavailableError) {
      throw new HttpError(503, "problem_reports_unavailable");
    }
    throw error;
  }
}

/** GET /api/admin/problem-reports — الإدارة وحدها؛ غير المعالج أولاً ثم
 * الأحدث، 50 في الصفحة، وoffset للصفحة التالية. */
export async function adminListProblemReports(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const rawOffset = ctx.url.searchParams.get("offset") ?? "0";
  if (!/^\d{1,6}$/.test(rawOffset)) {
    throw new HttpError(400, "bad_request", { field: "offset" });
  }
  const offset = Number(rawOffset);
  const rows = await listProblemReports(ctx.env.DB, ADMIN_PAGE_SIZE, offset);
  const nextOffset = rows.length === ADMIN_PAGE_SIZE ? offset + ADMIN_PAGE_SIZE : null;
  return jsonResponse({ rows, nextOffset, computedAt: nowMs() });
}

/** POST /api/admin/problem-reports/:id/handled — الإدارة وحدها: تعليم
 * «تمت المعالجة» أو التراجع عنه. */
export async function adminSetProblemReportHandled(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const id = ctx.params.id ?? "";
  if (!PROBLEM_REPORT_ID_PATTERN.test(id)) rejectField("id");
  const raw = await readBodyTextWithin(ctx.request, HANDLED_BODY_MAX_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, "bad_request", { reason: "invalid_json" });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) rejectField("body");
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || !("handled" in record) || typeof record.handled !== "boolean") {
    rejectField("body");
  }
  if (!(await problemReportsTableExists(ctx.env.DB))) {
    throw new HttpError(503, "problem_reports_unavailable");
  }
  try {
    const result = await markProblemReportHandled(ctx.env.DB, id, record.handled, nowMs());
    if (result === null) throw new HttpError(404, "not_found");
    return jsonResponse({ ok: true, handledAt: result.handledAt });
  } catch (error) {
    if (error instanceof ProblemReportsUnavailableError) {
      throw new HttpError(503, "problem_reports_unavailable");
    }
    throw error;
  }
}
