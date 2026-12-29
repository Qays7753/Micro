/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): مسارا أعطال الشاشات.
 *
 * POST /api/client/crash-report — يقبل الزائر والمسجل معاً (بلا بوابة جلسة):
 *  - فحص الأصل المستعمل في باقي مسارات الكتابة: assertSameOrigin في مدخل
 *    العامل (Origin + رأس x-micro-api) — نفس الباب الذي يمر به كل مسار
 *    كتابة، وبلا استثناء هنا.
 *  - حدّ معدل لكل عنوان من دوال ratelimit.ts (دلو SHA-256 للعنوان، لا
 *    عنوان خام ولا هوية تخزَّن).
 *  - حدّ صغير لحجم الطلب (2 KB) عبر الباب التدفقي المحدود الوحيد.
 *  - أي حقل زائد أو قيمة خارج القوائم: 400 bad_request.
 *  - نجاح صامت للعميل: 200 {ok:true} حتى لو غاب الجدول بعد (الترحيل لم
 *    يُطبَّق على الإنتاج) — لا يؤثر ذلك في أي شاشة أخرى.
 *
 * GET /api/admin/errors — الإدارة وحدها (403 لغيرها): الأسطر أحدث أولاً
 * للصفحة /admin/errors.
 */
import { requireAdmin } from "../auth/admin.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { enforceRate, ipBucketKey, minuteBucket } from "../ratelimit.ts";
import { readBodyTextWithin, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import {
  CLIENT_CRASH_CODES,
  CLIENT_CRASH_ERROR_TYPES,
  CLIENT_CRASH_LOCATION_MAX,
  listClientCrashes,
  recordClientCrash,
} from "../application/clientCrashes.ts";
import { nowMs } from "../clock.ts";

/** حدّ معدل العنوان: 30 تقريراً في الدقيقة لكل دلو عنوان (SRV-06: تجزئة
 * SHA-256 بلا عنوان خام). العميل نفسه يرسل 10 كحد أقصى في الفتحة، فهذا
 * سقف إغراق لا سقف استخدام. */
const CRASH_REPORTS_PER_MINUTE = 30;
const MINUTE_MS = 60 * 1000;

/** الحد الصغير لحجم الطلب: التقرير أجزاؤه الخمسة القصيرة فقط — 2 KB
 * سقف كافٍ بمرحلة، يُرفض بما يتجاوزه قبل أي تحليل. */
const CRASH_BODY_MAX_BYTES = 2 * 1024;

/** أطوال الحقول القصيرة — أطول من أي قيمة صادقة بمراحل. */
const SCREEN_MAX = 64;
const VERSION_MAX = 64;

/** قالب الشاشة من routeTemplateFor: يبدأ بـ«/» ومقاطعه ASCII بلا استعلام
 * ولا معرفات خام (المعاملات بقالبها المسجل :seg فقط). */
const SCREEN_PATTERN = /^\/[a-zA-Z0-9/:._-]{0,63}$/;

/** نسخة التطبيق من appIdentity: سلسلة قصيرة ASCII. */
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** موضع الكود: «ملف:سطر:عمود» من ملفات التطبيق، أو فارغ. */
const LOCATION_PATTERN = /^[A-Za-z0-9_@./-]+:\d+:\d+$/;

function rejectField(field: string): never {
  throw new HttpError(400, "bad_request", { field });
}

/** قراءة الحمولة الخمسة حصراً: أي حقل زائد أو قيمة خارج القوائم: 400. */
async function readCrashPayload(request: Request): Promise<{
  code: string;
  errorType: string;
  screen: string;
  appVersion: string;
  location: string;
}> {
  const text = await readBodyTextWithin(request, CRASH_BODY_MAX_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "bad_request", { reason: "invalid_json" });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    rejectField("body");
  }
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 5 ||
    !["code", "errorType", "screen", "appVersion", "location"].every(k => k in record)
  ) {
    rejectField("body");
  }
  for (const key of keys) {
    if (typeof record[key] !== "string") rejectField(key);
  }
  const { code, errorType, screen, appVersion, location } = record as Record<string, string>;
  if (!CLIENT_CRASH_CODES.includes(code)) rejectField("code");
  if (!CLIENT_CRASH_ERROR_TYPES.includes(errorType)) rejectField("errorType");
  if (!SCREEN_PATTERN.test(screen) || screen.length > SCREEN_MAX) rejectField("screen");
  if (!VERSION_PATTERN.test(appVersion) || appVersion.length > VERSION_MAX) rejectField("appVersion");
  if (location !== "" && (location.length > CLIENT_CRASH_LOCATION_MAX || !LOCATION_PATTERN.test(location))) {
    rejectField("location");
  }
  return { code, errorType, screen, appVersion, location };
}

/** POST /api/client/crash-report — الزائر والمسجل معاً؛ بلا هوية ولا عنوان. */
export async function reportClientCrash(ctx: RouteContext): Promise<Response> {
  const db = ctx.env.DB;
  const now = nowMs();
  await enforceRate(
    db,
    minuteBucket("client-crash", await ipBucketKey(ctx.request), now),
    CRASH_REPORTS_PER_MINUTE,
    MINUTE_MS,
    now,
  );
  const payload = await readCrashPayload(ctx.request);
  await recordClientCrash(db, payload, now);
  return jsonResponse({ ok: true });
}

/** GET /api/admin/errors — الإدارة وحدها؛ أحدث أولاً. */
export async function adminListClientCrashReports(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const rows = await listClientCrashes(ctx.env.DB);
  return jsonResponse({ rows, computedAt: nowMs() });
}
