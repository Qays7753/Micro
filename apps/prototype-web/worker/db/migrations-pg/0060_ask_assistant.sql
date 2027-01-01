-- أمر «اسأل مايكرو» — خادم المساعد الذكي وقاعدة بياناته (31/12/2026):
-- الترحيل 0060 كما في docs/ask/spec-2026-12-31/5-DATABASE.md حرفياً، إضافة
-- محضة لا تحذف شيئاً ولا تغيّر معنى أي رقم.
--
-- * ask_consent: عمود consent_version (نسخة نص الإذن الذي وافق عليه
--   المستخدم) — الموافقات القديمة تأخذ 0، وهي أقل من النسخة الحالية (1)،
--   فتُطلب الموافقة من جديد مرة واحدة عند أول استخدام للمساعد.
-- * ask_daily_usage: عمودان للعدّاد اليومي للمستخدم (understand_count
--   للفهم وvoice_count للصوت) — شرح اليوم يبقى في question_count كما هو.
-- * ask_memory: سطور الذاكرة التي يقرّها صاحب المشروع بنفسه (معرّف من
--   العميل فإعادة الإرسال لا تكرر؛ نص 3–200 حرفاً) — تدخل في تصدير
--   المشروع واستيراده ومسحه.
-- * ask_improvement_question: أسئلة التحسين التي يرسلها المستخدم بنفسه
--   بعد رؤية نص الجواب (معرّف نصي، والهوية، والنص 3–500 حرفاً، ووقت
--   المعالجة فارغاً حتى يعالجها المدير).
-- * ask_usage_total: عدّاد استهلاك الحساب كله (بوحدة Neurons) — الحجز
--   قبل الطلب والتصحيح بعده في جملة واحدة حتى لا تتجاوز طلبات متزامنة
--   السقف.
-- * ask_call_log: سجل الطلبات بلا نصوص ولا هوية: نوع المهمة والنموذج
--   ونسخة التعليمات والنتيجة والزمن والاستهلاك.
-- * ask_settings: سطر واحد (id = 1) — مفتاحا المساعد والصوت (مطفأان
--   افتراضياً)، والنموذج لكل مهمة، والسقوف — يغيّرها المدير من لوحة
--   الإدارة.
--
-- الكود يعمل ولو لم يُطبَّق هذا الترحيل: المساعد والصوت مطفأان، والذاكرة
-- فارغة، والحفظ يعيد خطأً واضحاً ولا يقول «تم». تطبيقه على الإنتاج بيد
-- المالك وحده قبل دمج الـPR.

ALTER TABLE ask_consent
  ADD COLUMN IF NOT EXISTS consent_version INTEGER NOT NULL DEFAULT 0;

ALTER TABLE ask_daily_usage
  ADD COLUMN IF NOT EXISTS understand_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voice_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ask_memory (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  line_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT ask_memory_project_fkey FOREIGN KEY (project_id) REFERENCES project (id),
  CONSTRAINT ask_memory_text_length_check CHECK (char_length(line_text) BETWEEN 3 AND 200)
);
CREATE INDEX IF NOT EXISTS idx_ask_memory_project ON ask_memory (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ask_improvement_question (
  id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  question_text TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  handled_at BIGINT,
  CONSTRAINT ask_improvement_question_length_check CHECK (char_length(question_text) BETWEEN 3 AND 500)
);
CREATE INDEX IF NOT EXISTS idx_ask_improvement_question_list
  ON ask_improvement_question (handled_at ASC NULLS FIRST, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ask_improvement_question_identity
  ON ask_improvement_question (identity_id);

CREATE TABLE IF NOT EXISTS ask_usage_total (
  window_start BIGINT PRIMARY KEY,
  neurons_reserved BIGINT NOT NULL DEFAULT 0,
  neurons_used BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT ask_usage_total_nonneg_check CHECK (neurons_reserved >= 0 AND neurons_used >= 0)
);

CREATE TABLE IF NOT EXISTS ask_call_log (
  id UUID PRIMARY KEY,
  called_at BIGINT NOT NULL,
  task TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  outcome TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  tokens_in INTEGER,
  tokens_out INTEGER,
  neurons INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT ask_call_log_task_check CHECK (task IN ('understand', 'explain', 'consult', 'voice'))
);
CREATE INDEX IF NOT EXISTS idx_ask_call_log_called_at ON ask_call_log (called_at DESC);

CREATE TABLE IF NOT EXISTS ask_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  assistant_enabled BOOLEAN NOT NULL DEFAULT false,
  voice_enabled BOOLEAN NOT NULL DEFAULT false,
  model_understand TEXT NOT NULL DEFAULT '@cf/ibm-granite/granite-4.0-h-micro',
  model_explain TEXT NOT NULL DEFAULT '@cf/ibm-granite/granite-4.0-h-micro',
  model_fallback TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  model_voice TEXT NOT NULL DEFAULT '@cf/openai/whisper-large-v3-turbo',
  daily_neurons_cap INTEGER NOT NULL DEFAULT 9000,
  user_daily_advice INTEGER NOT NULL DEFAULT 20,
  user_daily_understand INTEGER NOT NULL DEFAULT 200,
  user_daily_voice INTEGER NOT NULL DEFAULT 60,
  updated_at BIGINT NOT NULL DEFAULT 0,
  updated_by TEXT,
  CONSTRAINT ask_settings_single_row_check CHECK (id = 1),
  CONSTRAINT ask_settings_caps_check CHECK (
    daily_neurons_cap BETWEEN 0 AND 10000000
    AND user_daily_advice BETWEEN 0 AND 1000
    AND user_daily_understand BETWEEN 0 AND 10000
    AND user_daily_voice BETWEEN 0 AND 1000
  )
);
INSERT INTO ask_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
