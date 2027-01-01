/**
 * HTTP helpers: JSON envelopes, error mapping, and cookie handling.
 * Private/authenticated API responses are never cacheable (no-store).
 */

export const JSON_HEADERS_BASE: Record<string, string> = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  /* WEB-01: legacy-browser frame fallback above frame-ancestors. */
  "x-frame-options": "DENY",
};

export function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS_BASE, ...extraHeaders },
  });
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** Stable machine-readable error codes + honest Arabic messages.
 * M-08 (المرحلة 1 — أمر المالك 25/12/2026): رسالة عربية قصيرة لكل رمز
 * يمكن أن يراه المستخدم (ماذا حدث وماذا يفعل) — 41 رسالة للرموز التي كانت
 * ترد «حدث خطأ غير متوقع»؛ أسماء الرموز لم تتغير (الواجهة تعتمد عليها)
 * وأخطاء 5xx تبقى على «خطأ غير متوقع» كما أمر المالك. */
const ERROR_MESSAGES: Record<string, string> = {
  unauthorized: "يتطلب هذا الإجراء تسجيل الدخول.",
  forbidden: "لا تملك صلاحية تنفيذ هذا الإجراء.",
  not_found: "العنصر غير موجود أو غير متاح لحسابك.",
  bad_request: "الطلب غير مكتمل أو غير صالح.",
  conflict: "تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى.",
  gone: "انتهت مهلة هذا الإجراء.",
  too_many_requests: "تجاوزت الحد المسموح مؤقتًا — أعد المحاولة لاحقًا.",
  network_not_configured: "الخدمة غير متاحة حالياً.",
  internal_error: "حدث خطأ غير متوقع. حاول مرة أخرى.",
  method_not_allowed: "تعذّر تنفيذ الطلب.",
  /* Phase E honesty fix (S12/W6): deliberate product states must never
   * render as "unexpected error" — every code a signed-in person can hit in
   * the UI carries its own honest Arabic message. */
  workspace_capability_disabled: "هذا الإجراء غير متاح لمشروعك حالياً.",
  workspace_missing: "لا يوجد مشروع في حسابك بعد. أنشئ مشروعك أولاً.",
  ask_not_configured:
    "Ask Micro غير مهيأة بعد: لا يوجد مزود ذكاء اصطناعي معتمد مرتبط — الإعداد خطوة مالك/Manus لاحقة.",
  module_globally_disabled: "هذا القسم متوقف مؤقتاً من الإدارة. حاول لاحقاً.",
  /* مركز التحكم (أمر 2/1/2027): الرسالة المخصصة من المالك تصل في details.message. */
  maintenance_mode: "مايكرو في صيانة الآن — لم يُحفظ ما أرسلته.",
  ask_disabled: "«اسأل مايكرو» متوقف مؤقتاً بقرار من الإدارة.",
  self_review_forbidden: "لا يجوز مراجعة سجلك الخاص — القرار يحتاج مراجعًا آخر.",
  invitation_already_used: "استُخدم رابط الدعوة من قبل. تصلح الدعوة لحساب واحد فقط.",
  invitation_expired: "انتهت صلاحية رابط الدعوة. يمكنك التقديم مباشرة دون دعوة.",
  invitation_cancelled: "أُلغيت هذه الدعوة. يمكنك التقديم مباشرة دون دعوة.",
  report_already_resolved: "أُغلق هذا البلاغ، ولا يمكن إعادة فتحه.",
  /* أمر «أبلغ عن مشكلة» (30/12/2026): جدول البلاغات غائب على الإنتاج
   * (ترحيل 0058 لم يُطبَّق بعد) — لا نجاح صامت ولا «وصل». */
  problem_reports_unavailable: "تعذّر إرسال البلاغ حالياً. احتفظ بالنص وحاول لاحقاً.",
  /* أمر ما قبل الإطلاق (1.2/1.4 — SYS-61/68): حالات منتج مقصودة لا «خطأ
   * غير متوقع» — إيقاف الإداري يغلق كتابة المورد، وسباق الحالة يُعاد
   * من الوضع الحالي. */
  listing_admin_suspended: "أوقفت الإدارة هذا الإعلان، ولا يمكن تعديله قبل رفع الإيقاف.",
  listing_state_conflict: "تغيّرت حالة الإعلان. حدّث الصفحة وحاول مرة أخرى.",
  /* Manage Online (EX-D23, M2): deliberate unconfigured/disabled states are
   * honest product states, never "unexpected error" (the ask_not_configured
   * pattern). */
  manage_not_configured: "خدمة المالية غير متاحة حالياً.",
  manage_capability_disabled: "المالية غير مفعّلة لمشروعك بعد.",
  manage_not_linked: "هذا الحساب غير مرتبط بالبيانات المالية لهذا المشروع.",
  manage_owner_exists: "لهذا المشروع مالك بالفعل، ولا يمكن إضافة مالك آخر.",
  manage_link_expired: "انتهت مهلة الربط. ابدأ من جديد.",
  manage_already_linked: "هذا الحساب مرتبط بالبيانات المالية لهذا المشروع بالفعل.",
  /* M-08 (المرحلة 1 — أمر 25/12/2026): الرموز الأحد والأربعون التي كانت
   * تقع في internal_error — كل رمز 4xx يراه المستخدم له رسالته الصادقة
   * (ماذا حدث وماذا يفعل). أخطاء 5xx (internal وask_provider_failed
   * وscheduled_run_not_configured وdb_unavailable) بلا رسائل عمداً:
   * تبقى على «خطأ غير متوقع» بأمر المالك. */
  admin_account_no_business: "لا يمكن تنفيذ هذا الإجراء من حساب الإدارة. استخدم حسابك التجاري.",
  already_answered: "أُجيب على هذا السؤال من قبل — افتح إجابته بدل إرسالها مرة أخرى.",
  already_objected: "سبق أن سجّلت اعتراضك على هذا التقييم.",
  already_rated: "سبق أن قيّمت هذا الحجز.",
  ask_consent_required: "الإجابة تحتاج موافقتك الصريحة على سياسة Ask Micro من إعدادات الحساب أولاً.",
  ask_daily_question_cap: "بلغت سؤال اليوم — عُد غداً.",
  ask_free_quota_ended: "انتهت حصتك المجانية من Ask Micro — التفعيل بيد المشغل.",
  ask_no_active_role: "Ask Micro متاح لحساب له دور عمل نشط — ليس لهذا الحساب.",
  ask_workspace_forbidden: "Ask Micro غير متاح لمساحة عملك الحالية.",
  booking_conflict: "حجز آخر يتعارض مع هذا الطلب — عدّل التوقيت وأعد المحاولة.",
  booking_state_conflict: "تغيّرت حالة الحجز. حدّث الصفحة وحاول مرة أخرى.",
  consent_required: "يتطلب هذا الإجراء موافقة الطرف الآخر أولاً.",
  /* سوق-11 (المرحلة 1-ب — أمر 25/12/2026): قيم المسودة غير الصالحة تعاد
   * 400 باسم حقلها (errors:[{field,code:"invalid"}]) بدل 500 — وهذه
   * رسالتها العامة وفق قاعدة M-08 (كل 4xx له رسالة صادقة). */
  draft_field_invalid: "يوجد حقل غير صحيح في المسودة. صحّحه ثم احفظ من جديد.",
  /* د5 (أمر phase3-general 27/12/2026): إطفاء إشعارات التوصيل لدور السائق
   * رفض مقصود برسالة صادقة (قاعدة M-08: كل 4xx له رسالة). */
  driver_delivery_push_required: "إشعارات التوصيل أساسية لدور السائق — تبقى مفعّلة ولا تُطفأ.",
  driver_not_accepting: "هذا السائق لا يستقبل طلبات جديدة الآن.",
  /* M-14 (أمر حماية البيانات والتوصيل 26/12/2026): رمزا إزالة دور السائق
   * المستقلان برسالة صادقة لكل منهما (قاعدة M-08: كل 4xx له رسالة). */
  driver_has_live_booking: "لا يمكنك إزالة دور السائق الآن: لديك حجز قائم لم يكتمل. أكمله أولاً ثم أزل دورك.",
  driver_has_unsettled_money:
    "لا يمكنك إزالة دور السائق الآن، لأن لديك مبلغاً لم يُسلَّم أو لم يُؤكَّد استلامه. أتمم تسويته مع صاحب المشروع أولاً.",
  install_invite_invalid: "دعوة التثبيت غير صالحة — افتح الرابط من جديد أو تابع بدونها.",
  listing_duplicate: "يوجد إعلان مطابق منشور بالفعل — افتحه بدل إعادة نشره.",
  listing_limit_reached: "بلغت حد الإعلانات المسموح لحسابك حالياً.",
  /* M-15 (أمر market-part1): كتابات مورد مُزال دوره — رسالة عربية. */
  vendor_removed: "دور المورد في السوق مُزال بطلبك. وافق على الشروط للعودة.",
  /* سوق-24 (أمر market-part1): إصدار الشروط تغيّر — رسالة عربية. */
  terms_outdated: "تحدّثت شروط السوق. وافق عليها لتنشر.",
  listing_quick_update_invalid: "التحديث السريع غير صالح لهذا الإعلان في حالته الحالية.",
  listing_state_invalid: "لا تسمح حالة الإعلان بهذا الإجراء حالياً.",
  listing_submission_invalid: "بيانات الإرسال غير مكتملة أو غير صالحة — أكمل الحقول المطلوبة وأعد الإرسال.",
  missing_info: "بيانات ناقصة في الطلب — أكمل الحقول المطلوبة وأعد الإرسال.",
  no_money_recorded: "لم يُسجَّل مبلغ بعد. سجّل المبلغ أولاً.",
  not_modifiable: "هذا العنصر لم يعد قابلاً للتعديل.",
  notifications_read_invalid: "تعذّر تحديد الإشعارات كمقروءة. حاول مرة أخرى.",
  objection_window_closed: "انتهت مهلة الاعتراض على هذا التقييم.",
  one_project_per_account: "لديك مشروع بالفعل. يتيح كل حساب مشروعاً واحداً.",
  project_deleted: "حُذف هذا المشروع، ولا يمكن تعديله.",
  project_delivery_suspended: "التوصيل موقوف لهذا المشروع مؤقتاً.",
  proposal_open: "يوجد اقتراح سابق بانتظار الرد. انتظر الرد عليه أولاً.",
  push_endpoint_not_allowed: "تعذّر تفعيل الإشعارات. أعد تفعيلها من هذا الجهاز.",
  report_window_closed: "انتهت مهلة التقييم.",
  too_early: "لا يمكن تنفيذ هذا الإجراء قبل موعده.",
  two_projects_per_account: "بلغت حد مشروعي التوصيل لحسابك — لا يمكن إنشاء ثالث.",
  /* أمر «اسأل مايكرو: خادم المساعد الذكي» 31/12/2026 (DOC-078، ذ9): صيغة صوت
   * غير مدعومة في مسار التفريغ الصوتي — رسالة صادقة (قاعدة M-08). */
  unsupported_media_type: "صيغة الصوت هذه غير مدعومة. أعد تسجيل الرسالة الصوتية ثم حاول مرة أخرى.",
  vendor_profile_invalid: "بيانات ملف المورد غير مكتملة أو غير صالحة — أكملها وأعد الإرسال.",
  vendor_profile_required: "أكمل ملف المورد أولاً، ثم حاول مرة أخرى.",
  verification_already_submitted: "سبق إرسال وثائق التوثيق، وهي بانتظار المراجعة.",
  verification_invalid: "وثيقة التوثيق غير صالحة — أعد الإرسال بصيغة مقبولة.",
  window_closed: "انتهت مهلة هذا الإجراء.",
  workspace_forbidden: "هذا الإجراء غير متاح لمشروعك حالياً.",
  wrong_kind: "لا ينطبق هذا الإجراء على العنصر المحدد.",
  wrong_state: "لا تسمح حالة العنصر بهذا الإجراء. حدّث الصفحة وحاول مرة أخرى.",
  wrong_status: "لا تسمح حالة الطلب بهذا الإجراء.",
};

/** للفحص الجامع في الاختبار (M-08): خريطة الرسائل كما هي. */
export const ERROR_MESSAGES_FOR_TEST: Readonly<Record<string, string>> = ERROR_MESSAGES;

/** M-08: رفض عام صادق للرمز غير المعروف دون 500 — ليس «خطأ غير متوقع»:
 * «خطأ غير متوقع» تبقى حصرية لأخطاء 5xx بأمر المالك. */
export const UNKNOWN_CODE_REJECTION_MESSAGE = "تعذّر تنفيذ الطلب في هذه الحالة.";

export function errorResponse(
  code: keyof typeof ERROR_MESSAGES | string,
  status: number,
  details?: unknown,
): Response {
  /* M-08 (المرحلة 1): الرمز غير المعروف تحت 500 رفض مقصود لا «خطأ غير
   * متوقع» — رسالة رفض عامة؛ و«خطأ غير متوقع» تبقى لأخطاء 5xx حصراً. */
  const known = ERROR_MESSAGES[code];
  const message = known ?? (status >= 500 ? ERROR_MESSAGES.internal_error : UNKNOWN_CODE_REJECTION_MESSAGE);
  const body: ApiErrorBody = { error: { code, message, ...(details === undefined ? {} : { details }) } };
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS_BASE });
}

/** Uniform handler result so the router never leaks stack traces. */
export type ApiResult = Response;

export function requireJsonBody(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "bad_request");
  }
  return value as Record<string, unknown>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, details?: unknown) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function asString(value: unknown, field: string, opts: { max?: number; min?: number } = {}): string {
  if (typeof value !== "string" || (value.trim().length === (opts.min ?? 0) - 1 && value.trim() === "")) {
    throw new HttpError(400, "bad_request", { field });
  }
  if (typeof value !== "string" || value.length < (opts.min ?? 1)) {
    throw new HttpError(400, "bad_request", { field });
  }
  if (opts.max !== undefined && value.length > opts.max) {
    throw new HttpError(400, "bad_request", { field, reason: "too_long" });
  }
  return value;
}

export function asOptionalString(
  value: unknown,
  field: string,
  opts: { max?: number } = {},
): string | undefined {
  if (value === undefined || value === null) return undefined;
  return asString(value, field, opts);
}

/** Non-negative decimal integer string (network money is carried as strings). */
export function asDecimalString(value: unknown, field: string, maxDigits = 18): string {
  if (typeof value !== "string" || !/^\d{1,18}$/.test(value) || value.length > maxDigits) {
    throw new HttpError(400, "bad_request", { field });
  }
  return value;
}

export function asOptionalDecimalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return asDecimalString(value, field);
}

/** ---- Cookies (minimal parsing/serialization for the session cookie) ---- */

export function parseCookies(header: string | null): Map<string, string> {
  const jar = new Map<string, string>();
  if (!header) return jar;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name) continue;
    try {
      jar.set(name, decodeURIComponent(value));
    } catch {
      /* malformed pair — skipped, never a 500 */
    }
  }
  return jar;
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `micro_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax;${secure ? " Secure;" : ""} Max-Age=${maxAgeSeconds}`;
}

export function clearedSessionCookie(): string {
  return "micro_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}
