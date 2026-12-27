-- M-12 + د3 + «الإعداد مرة واحدة» (أمر phase3-general — 27/12/2026 — DOC-054):
-- جدول إعدادات واحد للحساب يحفظ بيانات الأدوار والأساسية — تُسأل مرة عند
-- أول استعمال، ومن خرج قبل الإكمال يعود إلى الخطوة نفسها وبياناته محفوظة.
--
-- * الأدوار (د3): اختيار متعدد — يدير مشروعاً، يبيع للمشاريع، يوصّل،
--   يتصفّح. الاختيار المحفوظ تفضيل فقط: لا يمنح صلاحية ولا ينشئ دوراً —
--   الدور ينشأ عند إكمال خطوته كما اليوم.
-- * البيانات الأساسية (متطلب المالك 26/12/2026): اسم المشروع، واسم صاحبه،
--   ورقمه، ومدينته ومنطقته — نصوص حرة بلا مفاتيح أجنبية لمدن السوق
--   (لكل قسم عرضها جاهزة قابلة للتعديل بلا فرض قاموس).
-- * الخطوة (setup_step): 'roles' ثم 'basics' ثم 'done' — الرجوع يوصل إلى
--   الخطوة نفسها.
-- * الخصوصية: الرقم المعبأ بلا توثيق (لا يعتبر موثقاً)، والحذف مع الحساب
--   داخل معاملة الحذف الواحدة (آخر المصفوفة)، والبيانات تظهر في تصدير
--   نسخة الحساب. لا حذف لأي صف أو جدول قائم — إضافة محضة (D-003).

CREATE TABLE IF NOT EXISTS account_setup (
  identity_id TEXT PRIMARY KEY REFERENCES network_identity(id),
  role_manage_project BOOLEAN NOT NULL DEFAULT FALSE,
  role_vendor BOOLEAN NOT NULL DEFAULT FALSE,
  role_driver BOOLEAN NOT NULL DEFAULT FALSE,
  role_browser BOOLEAN NOT NULL DEFAULT FALSE,
  project_name TEXT,
  owner_name TEXT,
  owner_phone TEXT,
  city_name TEXT,
  area_name TEXT,
  setup_step TEXT NOT NULL DEFAULT 'roles'
    CHECK (setup_step IN ('roles', 'basics', 'done')),
  updated_at BIGINT NOT NULL,
  CONSTRAINT account_setup_project_name_nonempty CHECK (project_name IS NULL OR length(btrim(project_name)) > 0),
  CONSTRAINT account_setup_owner_name_nonempty CHECK (owner_name IS NULL OR length(btrim(owner_name)) > 0),
  CONSTRAINT account_setup_phone_shape CHECK (owner_phone IS NULL OR owner_phone = '' OR btrim(owner_phone) ~ '^[0-9+ ]{7,20}$'),
  CONSTRAINT account_setup_city_nonempty CHECK (city_name IS NULL OR length(btrim(city_name)) > 0),
  CONSTRAINT account_setup_area_nonempty CHECK (area_name IS NULL OR length(btrim(area_name)) > 0)
);
