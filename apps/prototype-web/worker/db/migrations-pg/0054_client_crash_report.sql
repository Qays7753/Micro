-- ح3 (أمر المالك pre-trial-hardening — 28/12/2026): جدول أعطال شاشات العميل.
--
-- * سطر واحد لكل عطل مختلف (الرمز والنوع والشاشة والنسخة والموضع) بمفتاح
--   أساسي مركب عليها، وعدد مراته وأول مرة وآخر مرة — بلا هوية ولا عنوان
--   ولا رسالة ولا أثر مكدس (لا أعمدة لها أصلاً).
-- * الزيادة بأمر UPSERT واحد يتحمل التزامن (worker/application/clientCrashes.ts).
-- * سقف 500 سطر مختلف في اليوم داخل الأمر نفسه.
-- * قيدان مغلقان للرمز والنوع كخط دفاع ثانٍ خلف فحص المسار.
-- * فهرس آخر مرة للقراءة أحدث أولاً وللحذف الدوري (30 يوماً) من المهمة
--   المجدولة الموجودة.
-- * إضافة محضة (D-003: القاعدة فارغة بلا مستخدمين بعد)؛ الكود يعمل
--   ولو لم يُطبَّق هذا الترحيل على الإنتاج بعد (كل قراءة وكتابة تتحمل
--   غيابه) — التطبيق بيد المالك وحده قبل الدمج.

CREATE TABLE IF NOT EXISTS client_crash_report (
  code TEXT NOT NULL,
  error_type TEXT NOT NULL,
  screen TEXT NOT NULL,
  app_version TEXT NOT NULL,
  location TEXT NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1,
  first_seen_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  CONSTRAINT client_crash_report_code_check CHECK (code IN ('render_crash', 'uncaught_error', 'unhandled_rejection', 'chunk_load_failed')),
  CONSTRAINT client_crash_report_error_type_check CHECK (error_type IN ('AggregateError', 'EvalError', 'Error', 'InternalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'other')),
  PRIMARY KEY (code, error_type, screen, app_version, location)
);

CREATE INDEX IF NOT EXISTS idx_client_crash_report_last_seen ON client_crash_report (last_seen_at);
