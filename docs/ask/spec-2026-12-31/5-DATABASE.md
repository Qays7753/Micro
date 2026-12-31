# «اسأل مايكرو»: قاعدة البيانات

31/12/2026. ترحيل واحد: `0060_ask_assistant.sql`، إضافة محضة. يكتبه الوكيل الثالث، ويطبّقه Manus على الإنتاج قبل دمج الـPR.

## 1. ما يُحفظ وأين

| الشيء | المكان | السبب |
|---|---|---|
| المحادثات والأجوبة | هاتف المستخدم فقط | لا نحتاج نصوصه على الخادم |
| الجمل التي فهمها المساعد | الهاتف، بلا أسماء ولا مبالغ | تعمل المرة التالية بلا ذكاء |
| العمليات المسجّلة من المحادثة | الجداول الحالية نفسها | الحفظ يمر بدوال مايكرو الموجودة |
| الإذن ونسخته | `ask_consent` (موجود، يُضاف عمود) | طلب الموافقة من جديد عند تغيّر النص |
| الذاكرة | `ask_memory` (جديد) | تبقى عند تغيير الهاتف |
| أسئلة التحسين | `ask_improvement_question` (جديد) | يرسلها المستخدم بنفسه بعد رؤية النص |
| عدّاد المستخدم اليومي | `ask_daily_usage` (موجود، يُضاف عمودان) | حد 20 شرحاً في اليوم |
| عدّاد الحساب كله | `ask_usage_total` (جديد) | الحصة المجانية واحدة للجميع |
| سجل الطلبات | `ask_call_log` (جديد) | معرفة النجاح والتكلفة، بلا نصوص وبلا هوية |
| الإعدادات | `ask_settings` (جديد) | التشغيل والإيقاف والنموذج والحدود من لوحة الإدارة |

## 2. الترحيل

```sql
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
```

## 3. القواعد

- **الموافقات القديمة** تأخذ النسخة 0، وهي أقل من الحالية (1)، فتُطلب الموافقة من جديد مرة واحدة. منح الموافقة يحدّث `consent_version` و`granted_at` معاً حين تكون النسخة أقدم أو الموافقة ملغاة.
- **اليوم** في العدّادين يبدأ منتصف الليل بتوقيت عمّان. حصة Cloudflare تعود 00:00 UTC، أي 3:00 صباحاً في عمّان. لذلك السقف 9,000 لا 10,000، وإن رفض المزوّد الطلب يُعامل كنفاد الحصة.
- **الحجز قبل الطلب:** زيادة `neurons_reserved` بشرط ألا يتجاوز المجموع السقف، في جملة SQL واحدة. وبعد الطلب يُنقص الحجز ويُضاف الاستهلاك الفعلي إلى `neurons_used`، حتى عند الفشل.
- **النقل والمسح:** `ask_memory` تدخل في تصدير بيانات المشروع واستيرادها ومسحها. نسخة الملف تصير 5، والنسختان 3 و4 تبقيان مقبولتين.
- **حذف الحساب** يحذف الذاكرة وأسئلة التحسين والعدّاد والإذن.
- **الاحتفاظ:** `ask_call_log` لمدة 90 يوماً، وأسئلة التحسين 90 يوماً بعد معالجتها، والعدّادان 90 يوماً. التنظيف في المهمة المجدولة الموجودة.
- **الكود يعمل قبل تطبيق الترحيل:** بلا `ask_settings` المساعد مطفأ، والذاكرة فارغة، والحفظ يعيد خطأ واضحاً ولا يقول «تم».

## 4. ما لا يحتاج جدولاً

الأرقام والحسابات الجديدة كلها قراءة من الجداول الحالية. `sale.cancelled_on` ووقت إنشاء المنتج موجودان في القاعدة ويُضافان إلى القراءة فقط.
