/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): سجل أعطال شاشات العميل
 * في الخادم. وحدة تطبيق مستقلة تملك القوائم المغلقة والزيادة الذرية
 * والاستبقاء — لا تعرف شيئاً عن HTTP (مسار الإرسال في api/clientCrashes.ts).
 *
 * العقد (نص الأمر حرفياً):
 *  - جدول سطر واحد لكل عطل مختلف (الرمز والنوع والشاشة والنسخة والموضع)
 *    وعدد مراته وأول مرة وآخر مرة — بلا هوية ولا عنوان.
 *  - الزيادة بأمر واحد يتحمل التزامن (UPSERT ذرّي واحد).
 *  - سقف 500 سطر مختلف في اليوم.
 *  - الكود يعمل إن لم يكن الجدول موجوداً بعد (ترحيل 0054 لم يُطبَّق على
 *    الإنتاج بعد): كل دالة هنا تتحمل غياب الجدول بلا رفض وبلا أثر.
 *  - ما مرّ على آخر مرة له 30 يوماً يُحذف من مهمة مجدولة موجودة (dispatch
 *    في worker/index.ts scheduled).
 */

import type { Db } from "../db/db.ts";

/** رموز العطل الأربعة — قائمة مغلقة (نص الأمر). */
export const CLIENT_CRASH_CODES: readonly string[] = [
  "render_crash",
  "uncaught_error",
  "unhandled_rejection",
  "chunk_load_failed",
];

/** أسماء أنواع الأخطاء المقبولة — قائمة مغلقة، وما عداها يُرسَل «other». */
export const CLIENT_CRASH_ERROR_TYPES: readonly string[] = [
  "AggregateError",
  "EvalError",
  "Error",
  "InternalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "other",
];

/** سقف الأسطر المختلفة الجديدة في اليوم الواحد (نص الأمر: 500). */
export const CLIENT_CRASH_DAILY_ROW_CAP = 500;

/** الاستبقاء: ما مرّ على آخر مرة له 30 يوماً يُحذف. */
export const CLIENT_CRASH_RETENTION_DAYS = 30;

/** أقصى طول مقبول لموضع الكود «ملف:سطر:عمود» (اسم ملف من التطبيق نفسه). */
export const CLIENT_CRASH_LOCATION_MAX = 128;

const DAY_MS = 24 * 60 * 60 * 1000;

/** بداية يوم UTC الحالي بالمللي (حدّ «اليوم» في سقف الأسطر). */
function dayStart(now: number): number {
  return Math.floor(now / DAY_MS) * DAY_MS;
}

/** هل الخطأ هو «الجدول غير موجود» (42P01)؟ — الكود يعمل بدونه. */
function isMissingTable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "42P01"
  );
}

/** صورة العطل المقبولة — لا شيء غيرها يُخزَّن (لا رسالة ولا أثر ولا هوية). */
export interface ClientCrashInput {
  code: string;
  errorType: string;
  screen: string;
  appVersion: string;
  location: string;
}

/**
 * الزيادة بأمر واحد يتحمل التزامن (نص الأمر): UPSERT ذرّي واحد يعدّ
 * السطر الموجود أو ينشئ سطراً جديداً، وفي الوقت نفسه يطبق سقف 500 سطر
 * مختلف في اليوم — السطر الموجود يُعَدّ دوماً؛ السطر الجديد لا يُنشأ إلا
 * دون السقف.
 */
const UPSERT_CRASH =
  "WITH capped AS (SELECT (SELECT COUNT(*) FROM client_crash_report WHERE first_seen_at >= ?) AS today_rows) " +
  "INSERT INTO client_crash_report (code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at) " +
  "SELECT ?, ?, ?, ?, ?, 1, ?, ? FROM capped " +
  "WHERE today_rows < ? OR EXISTS (" +
  "  SELECT 1 FROM client_crash_report c WHERE c.code = ? AND c.error_type = ? AND c.screen = ? AND c.app_version = ? AND c.location = ?" +
  ") " +
  "ON CONFLICT (code, error_type, screen, app_version, location) DO UPDATE SET " +
  "occurrences = client_crash_report.occurrences + 1, last_seen_at = excluded.last_seen_at";

/** تسجيل/زيادة عطل — بلا هوية ولا عنوان؛ يتحمل غياب الجدول بلا رفض. */
export async function recordClientCrash(db: Db, input: ClientCrashInput, now: number): Promise<void> {
  try {
    await db
      .prepare(UPSERT_CRASH)
      .bind(
        dayStart(now),
        input.code,
        input.errorType,
        input.screen,
        input.appVersion,
        input.location,
        now,
        now,
        CLIENT_CRASH_DAILY_ROW_CAP,
        input.code,
        input.errorType,
        input.screen,
        input.appVersion,
        input.location,
      )
      .run();
  } catch (error) {
    if (isMissingTable(error)) return; /* الترحيل لم يُطبَّق بعد — بلا أثر */
    throw error;
  }
}

/** سطر واحد للعرض في لوحة الإدارة — أحدث أولاً (الترتيب عند الاستعلام). */
export interface ClientCrashRow {
  code: string;
  errorType: string;
  screen: string;
  appVersion: string;
  location: string;
  occurrences: number;
  firstSeenAt: number;
  lastSeenAt: number;
}

/** قراءة الأسطر أحدث أولاً — جدول غائب = قائمة فارغة (بلا رفض). */
export async function listClientCrashes(db: Db, limit = 500): Promise<ClientCrashRow[]> {
  try {
    const rows = await db
      .prepare(
        "SELECT code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at " +
          "FROM client_crash_report ORDER BY last_seen_at DESC, code DESC LIMIT ?",
      )
      .bind(limit)
      .all<Record<string, unknown>>();
    return rows.results.map(row => ({
      code: String(row.code),
      errorType: String(row.error_type),
      screen: String(row.screen),
      appVersion: String(row.app_version),
      location: String(row.location),
      occurrences: Number(row.occurrences),
      firstSeenAt: Number(row.first_seen_at),
      lastSeenAt: Number(row.last_seen_at),
    }));
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

/** الاستبقاء من المهمة المجدولة الموجودة: حذف ما مضى على آخر مرة له
 * 30 يوماً — idempotent ويتحمل غياب الجدول. يعاد عدد المحذوف. */
export async function purgeStaleClientCrashes(db: Db, now: number): Promise<number> {
  try {
    const result = await db
      .prepare("DELETE FROM client_crash_report WHERE last_seen_at < ?")
      .bind(now - CLIENT_CRASH_RETENTION_DAYS * DAY_MS)
      .run();
    return Number(result.meta.changes ?? 0);
  } catch (error) {
    if (isMissingTable(error)) return 0;
    throw error;
  }
}
