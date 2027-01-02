/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): بلاغات المستخدمين في الخادم. وحدة
 * تطبيق مستقلة تملك القوائم المغلقة والإدراج المُحتمَل والاستبقاء — لا
 * تعرف شيئاً عن HTTP (مسارا الإرسال والقراءة في api/problemReports.ts).
 *
 * العقد (نص الأمر حرفياً):
 *  - جدول سطر واحد لكل بلاغ: المعرّف، وهوية صاحب البلاغ، والنص، وقالب
 *    الشاشة، ونسخة التطبيق، ووقت الإرسال، ووقت المعالجة (فارغ).
 *  - الإدراج مُحتمَل: إعادة الإرسال بالمعرّف نفسه لا تنشئ بلاغاً ثانياً
 *    (ON CONFLICT على المعرّف لا يفعل شيئاً).
 *  - الكود يعمل إن لم يكن الجدول موجوداً بعد (ترحيل 0058 لم يُطبَّق على
 *    الإنتاج بعد): الإرسال يرمي خطأ «غير متاح» واضحاً (لا نجاح صامت —
 *    لا يقول «وصل»)، والقائمة فارغة، والحذف والمهمة المجدولة يعملان.
 *  - ما عولج ومرّ على معالجته 90 يوماً يُحذف من المهمة المجدولة الموجودة
 *    (dispatch في worker/index.ts scheduled).
 */

import type { Db } from "../db/db.ts";

/** أطوال النص بعد القص (نص الأمر: من 5 إلى 500 حرفاً). */
export const PROBLEM_REPORT_TEXT_MIN = 5;
export const PROBLEM_REPORT_TEXT_MAX = 500;

/** حد الإرسال: 5 بلاغات في الساعة لكل حساب (نص الأمر). */
export const PROBLEM_REPORTS_PER_HOUR = 5;

/** الاستبقاء: ما عولج ومرّ على معالجته 90 يوماً يُحذف. */
export const PROBLEM_REPORT_RETENTION_DAYS = 90;

/** أقصى طول لقالب الشاشة ونسخة التطبيق (نفس حدود أعطال الشاشات). */
export const PROBLEM_REPORT_SCREEN_MAX = 64;
export const PROBLEM_REPORT_VERSION_MAX = 64;

/** قالب الشاشة من routeTemplateFor: يبدأ بـ«/» ومقاطعه ASCII بلا استعلام
 * ولا معرّفات خام (المعاملات بقالبها المسجل :seg فقط). */
export const PROBLEM_REPORT_SCREEN_PATTERN = /^\/[a-zA-Z0-9/:._-]{0,63}$/;

/** نسخة التطبيق من appIdentity: سلسلة قصيرة ASCII. */
export const PROBLEM_REPORT_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** معرّف البلاغ من العميل: قصير وآمن للمسار فقط. */
export const PROBLEM_REPORT_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

const DAY_MS = 24 * 60 * 60 * 1000;

/** هل الخطأ هو «الجدول غير موجود» (42P01)؟ */
function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "42P01";
}

/** هل الخطأ هو «العمود غير موجود» (42703)؟ */
function isMissingColumn(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "42703";
}

/** خطأ واضح: الجدول غائب (الترحيل لم يُطبَّق) — لا يُبتلع ولا يتحول إلى
 * «وصل»؛ يمسكه مسار الإرسال ويرجع 503. */
export class ProblemReportsUnavailableError extends Error {
  constructor() {
    super("problem_reports_unavailable");
    this.name = "ProblemReportsUnavailableError";
  }
}

/** صورة البلاغ المقبولة — لا شيء غيرها يُخزَّن. */
export interface ProblemReportInput {
  id: string;
  text: string;
  screen: string;
  appVersion: string;
}

/** سطر واحد للعرض في لوحة الإدارة. */
export interface ProblemReportRow {
  id: string;
  identityId: string;
  text: string;
  screen: string;
  appVersion: string;
  createdAt: number;
  handledAt: number | null;
  reporterName: string;
  /* رقم البلاغ (ترحيل 0062) — null قبل تطبيقه. */
  reportNo: number | null;
}

/** نتيجة الإرسال: أُنشئ أو مكرَّر، ورقم البلاغ — null قبل ترحيل 0062. */
export interface ProblemReportCreated {
  status: "created" | "duplicate";
  reportNo: number | null;
}

/** هل جدول البلاغات موجود؟ — يُستعمل قبل حذف الحساب حتى لا يفشل حذف
 * داخل معاملة Postgres عند غياب الترحيل. idempotent. */
export async function problemReportsTableExists(db: Db): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM information_schema.tables " +
        "WHERE table_schema = current_schema() AND table_name = 'user_problem_report'",
    )
    .first<{ n: number }>();
  return Number(row?.n ?? 0) > 0;
}

/**
 * إنشاء بلاغ — بإدراج واحد مُحتمَل: المعرّف من العميل مفتاح أساسي، فإعادة
 * الإرسال بالمعرّف نفسه لا تنشئ بلاغاً ثانياً. النص والشاشة والنسخة
 * المُخزَّنة هي المُتحقَّق منها في المسار. يعيد "created" أو "duplicate".
 */
export async function createProblemReport(
  db: Db,
  identityId: string,
  input: ProblemReportInput,
  now: number,
): Promise<ProblemReportCreated> {
  try {
    /* رقم البلاغ من ترحيل 0062 (identity): عمود يملؤه السجل وحده فيدرجه
     * الدور المحدود بلا إذن إضافي. قبل الترحيل يُدرج السطر بلا رقم. */
    const numbered = await problemReportNumberColumnExists(db);
    const insert =
      "INSERT INTO user_problem_report (id, identity_id, report_text, screen, app_version, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING";
    const bound = [input.id, identityId, input.text, input.screen, input.appVersion, now] as const;
    if (!numbered) {
      const result = await db
        .prepare(insert)
        .bind(...bound)
        .run();
      return { status: Number(result.meta.changes ?? 0) === 1 ? "created" : "duplicate", reportNo: null };
    }
    const result = await db
      .prepare(insert + " RETURNING report_no")
      .bind(...bound)
      .all<{ report_no: number | string }>();
    if (result.results.length === 1) {
      return { status: "created", reportNo: Number(result.results[0]!.report_no) };
    }
    /* المعرّف نفسه أُرسل من قبل: البلاغ القائم ورقمه نفسه — لا بلاغ ثانٍ. */
    const existing = await db
      .prepare("SELECT report_no FROM user_problem_report WHERE id = ?")
      .bind(input.id)
      .first<{ report_no: number | string | null }>();
    return {
      status: "duplicate",
      reportNo: existing?.report_no === null || existing?.report_no === undefined ? null : Number(existing.report_no),
    };
  } catch (error) {
    if (isMissingTable(error) || isMissingColumn(error)) throw new ProblemReportsUnavailableError();
    throw error;
  }
}

/** هل عمود الرقم (ترحيل 0062) موجود؟ — قبل الترحيل يعمل الإرسال بلا رقم. */
export async function problemReportNumberColumnExists(db: Db): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM information_schema.columns " +
          "WHERE table_schema = current_schema() AND table_name = 'user_problem_report' AND column_name = 'report_no'",
      )
      .first<{ n: number }>();
    return Number(row?.n ?? 0) > 0;
  } catch (error) {
    if (isMissingTable(error)) return false;
    throw error;
  }
}

/** قائمة الإدارة: غير المعالج أولاً ثم الأحدث، 50 في الصفحة. الجدول
 * الغائب = قائمة فارغة (بلا رفض). */
export async function listProblemReports(db: Db, limit = 50, offset = 0): Promise<ProblemReportRow[]> {
  try {
    /* رقم البلاغ إن كان عموده موجوداً (ترحيل 0062) — وإلا null لكل صف. */
    const numbered = await problemReportNumberColumnExists(db);
    const rows = await db
      .prepare(
        "SELECT r.id, r.identity_id, r.report_text, r.screen, r.app_version, r.created_at, r.handled_at, " +
          (numbered ? "r.report_no, " : "") +
          "COALESCE(i.display_name, '') AS display_name " +
          "FROM user_problem_report r " +
          "LEFT JOIN network_identity i ON i.id = r.identity_id " +
          "ORDER BY (r.handled_at IS NULL) DESC, r.created_at DESC, r.id DESC " +
          "LIMIT ? OFFSET ?",
      )
      .bind(limit, offset)
      .all<Record<string, unknown>>();
    return rows.results.map(row => ({
      id: String(row.id),
      identityId: String(row.identity_id),
      text: String(row.report_text),
      screen: String(row.screen),
      appVersion: String(row.app_version),
      createdAt: Number(row.created_at),
      handledAt: row.handled_at === null ? null : Number(row.handled_at),
      reporterName: String(row.display_name ?? ""),
      reportNo: row.report_no === undefined || row.report_no === null ? null : Number(row.report_no),
    }));
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

/** تعليم بلاغ «تمت المعالجة» أو التراجع عنه. يعيد وقت المعالجة الجديد
 * (أو null عند التراجع)، أو null إن لم يوجد البلاغ. الجدول الغائب =
 * ProblemReportsUnavailableError (لا نجاح صامت). */
export async function markProblemReportHandled(
  db: Db,
  id: string,
  handled: boolean,
  now: number,
): Promise<{ handledAt: number | null } | null> {
  try {
    const result = await db
      .prepare("UPDATE user_problem_report SET handled_at = ? WHERE id = ?")
      .bind(handled ? now : null, id)
      .run();
    if (Number(result.meta.changes ?? 0) === 0) return null;
    return { handledAt: handled ? now : null };
  } catch (error) {
    if (isMissingTable(error)) throw new ProblemReportsUnavailableError();
    throw error;
  }
}

/** الاستبقاء من المهمة المجدولة الموجودة: حذف ما عولج ومرّ على معالجته
 * 90 يوماً — idempotent ويتحمل غياب الجدول. يعاد عدد المحذوف. */
export async function purgeStaleProblemReports(db: Db, now: number): Promise<number> {
  try {
    const result = await db
      .prepare("DELETE FROM user_problem_report WHERE handled_at IS NOT NULL AND handled_at < ?")
      .bind(now - PROBLEM_REPORT_RETENTION_DAYS * DAY_MS)
      .run();
    return Number(result.meta.changes ?? 0);
  } catch (error) {
    if (isMissingTable(error)) return 0;
    throw error;
  }
}
