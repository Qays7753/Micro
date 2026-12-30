-- أمر «أبلغ عن مشكلة» (30/12/2026): جدول بلاغات المستخدمين.
--
-- * سطر واحد لكل بلاغ: معرّف يولّده العميل (يمنع إنشاء بلاغ ثانٍ عند
--   إعادة الإرسال بالمعرّف نفسه)، وهوية صاحب البلاغ، ونص البلاغ (5–500
--   حرفاً بعد القص)، وقالب الشاشة (بلا معرّفات ولا استعلام)، ونسخة
--   التطبيق، ووقت الإرسال، ووقت المعالجة (فارغ حتى يعالجه مدير).
-- * قيود على طول النص وشكل القالب والنسخة كخط دفاع ثانٍ خلف فحص المسار.
-- * فهارس: قائمة الإدارة (غير المعالج أولاً ثم الأحدث)، وحذف الحساب،
--   والاستبقاء (ما عولج ومرّ على معالجته 90 يوماً).
-- * إضافة محضة (D-003: القاعدة فارغة بلا مستخدمين بعد)؛ الكود يعمل ولو
--   لم يُطبَّق هذا الترحيل على الإنتاج بعد: الإرسال يرجع خطأ واضحاً ولا
--   يقول «وصل»، والقائمة فارغة، وحذف الحساب والمهمة المجدولة يعملان —
--   التطبيق بيد المالك وحده قبل الدمج.

CREATE TABLE IF NOT EXISTS user_problem_report (
  id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  report_text TEXT NOT NULL,
  screen TEXT NOT NULL,
  app_version TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  handled_at BIGINT,
  CONSTRAINT user_problem_report_text_length_check CHECK (char_length(report_text) BETWEEN 5 AND 500),
  CONSTRAINT user_problem_report_screen_check CHECK (screen ~ '^/[a-zA-Z0-9/:._-]{0,63}$'),
  CONSTRAINT user_problem_report_app_version_check CHECK (app_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$')
);

CREATE INDEX IF NOT EXISTS idx_user_problem_report_list
  ON user_problem_report (handled_at ASC NULLS FIRST, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_problem_report_identity
  ON user_problem_report (identity_id);
CREATE INDEX IF NOT EXISTS idx_user_problem_report_handled
  ON user_problem_report (handled_at);
