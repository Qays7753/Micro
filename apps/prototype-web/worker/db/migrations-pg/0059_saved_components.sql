-- أمر «المكونات المحفوظة» (31/12/2026): جدول المكوّنات المحفوظة وربط صفوف
-- المنتج بها.
--
-- * saved_component: سطر واحد لكل مكوّن يحفظه صاحب المشروع — المعرّف يولّده
--   العميل (إعادة الإرسال بالمعرّف نفسه لا تنشئ نسخة ثانية)، والاسم فريد
--   بين الفعّالة وحدها بعد التطبيع العربي (name_norm مع فهرس فريد جزئي
--   على NOT archived — الحماية من طلبين متزامنين على القاعدة نفسها؛
--   المؤرشف لا يحجز الاسم)، والوحدة اختيارية، والتكلفة فلس صحيح ≥ 0،
--   والأرشفة علم، ووقتا الإنشاء والتعديل (التعديل لرسالة «تغيّر من جهاز
--   آخر» عند حفظ المكوّن).
-- * product_component: ثلاثة أعمدة اختيارية — saved_component_id و
--   quantity_milli (> 0) و unit_cost_minor (≥ 0) — إما الثلاثة معاً أو
--   فارغة معاً بقيد واحد في القاعدة. cost_minor يبقى تكلفة الصف كاملة
--   (العدد × تكلفة الواحد) فلا يتغير أي قارئ حالي ولا أي معادلة، والصفوف
--   القديمة تبقى كما هي بلا الأعمدة.
-- * فهارس: قائمة المكوّنات بالمشروع، وعدّ المنتجات المستعملة لكل مكوّن
--   وتحديث صفوفه عند تغيّر سعره (project_id, saved_component_id).
-- * إضافة محضة (D-003: لا بيانات حقيقية بعد)؛ الكود يعمل ولو لم يُطبَّق
--   هذا الترحيل على الإنتاج: القائمة فارغة والحفظ يرجع خطأً واضحاً ولا
--   يقول «تم» — تطبيقه على الإنتاج بيد المالك وحده قبل دمج الـPR.

CREATE TABLE IF NOT EXISTS saved_component (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  unit TEXT,
  cost_minor BIGINT NOT NULL,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT manage_v2_saved_component_project_fkey FOREIGN KEY (project_id) REFERENCES project (id),
  CONSTRAINT manage_v2_saved_component_cost_nonneg CHECK (cost_minor >= 0)
);

CREATE INDEX IF NOT EXISTS idx_manage_v2_saved_component_project
  ON saved_component (project_id);

CREATE UNIQUE INDEX IF NOT EXISTS manage_v2_saved_component_active_name_unique
  ON saved_component (project_id, name_norm) WHERE archived = false;

ALTER TABLE product_component
  ADD COLUMN saved_component_id UUID,
  ADD COLUMN quantity_milli INT,
  ADD COLUMN unit_cost_minor BIGINT;

ALTER TABLE product_component ADD CONSTRAINT manage_v2_product_component_saved_trio_check CHECK (
  (saved_component_id IS NULL AND quantity_milli IS NULL AND unit_cost_minor IS NULL)
  OR (
    saved_component_id IS NOT NULL
    AND quantity_milli IS NOT NULL AND quantity_milli > 0
    AND unit_cost_minor IS NOT NULL AND unit_cost_minor >= 0
  )
);

ALTER TABLE product_component ADD CONSTRAINT manage_v2_product_component_saved_fkey
  FOREIGN KEY (saved_component_id) REFERENCES saved_component (id);

CREATE INDEX IF NOT EXISTS idx_manage_v2_product_component_saved
  ON product_component (project_id, saved_component_id);
