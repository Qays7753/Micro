-- M-06 (أمر phase3-general — 27/12/2026 — DOC-054): المشروع الواحد — ربط
-- تعريفات المشروع الثلاثة (workspace وproject وnetwork_project) بهوية
-- واحدة. القرار 1 معتمد: مشروع واحد لكل حساب الآن؛ دعم أكثر من مشروع
-- مؤجل إلى مق9 ولا يُبنى منه شيء هنا. القرار 14 (استثناء معتمد من منع
-- عمود الربط في الكونسبت 6.2، الهوية والاسم حصراً — لا مبلغ ولا حالة):
--
-- 1) العمود: manage_project_id UUID UNIQUE REFERENCES project(id) ON DELETE
--    SET NULL في network_project. حذف دفتر مانج وحده يُبقي مشروع التوصيل
--    وحجوزاته (manageReady=false — البوابة SET NULL هي نفسها)، وحذف الحساب
--    يبقى كما هو. لا حذف لأي صف أو جدول قائم (قاعدة 11)، ولا مساس
--    manage_v2_project_owner_unique ولا workspace (يبقى لاسأل ميكرو والإدارة
--    والتصدير القديم — إزالته مهمة مستقلة لاحقة).
-- 2) الوصل: أقدم مشروع توصيل نشط لكل مالك له مشروع مانج. حساب
--    له مشروعا توصيل: يُربط الأقدم النشط وحده ويبقى الثاني كما هو — لا
--    دمج ولا حذف (أمر 27/12/2026).
-- 3) الإنشاء: من له مشروع مانج ولا مشروع توصيل نشط — يُنشأ له network_project
--    موصول باسم دفتر مانج نفسه، ordinal=1.
-- 4) توحيد الاسم (مراجعة الكود على PR #479 — 27/12/2026 — الخطأ 4):
--    المصدر network_project.name فproject.name يوحَّد عليه لكل زوج موصول
--    (الاسم فقط، بلا أي مبلغ) — كان الوصل يترك اسمين لحساب واحد (اسم
--    التوصيل في network_project واسم مانج في project) وهذا التعديل مقبول
--    مباشرة لأن الترحيل لم يُطبَّق على الإنتاج بعد.
--
-- قاعدة الإنتاج فارغة تماماً بقرار المالك D-003 (05/12/2026) — كل الوصل
-- والإنشاء لا يمس أي صف هناك؛ وعلى قاعدة فيها بيانات الربط للهوية والاسم
-- حصراً ولا يغيّر أي رقم مالي. الترحيل يعمل على قاعدة فارغة (الخطوات كلها
-- فوق جداول فارغة no-op) وعلى قاعدة ببيانات. لا يُطبَّق على الإنتاج إلا
-- يدوياً من المالك قبل الدمج.

ALTER TABLE network_project ADD COLUMN manage_project_id UUID;

ALTER TABLE network_project ADD CONSTRAINT network_project_manage_project_fkey
  FOREIGN KEY (manage_project_id) REFERENCES project (id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_project_manage_project_id
  ON network_project(manage_project_id);

-- 2) الوصل: أقدم مشروع توصيل نشط لكل مالك له مشروع مانج.
WITH oldest_active AS (
  SELECT DISTINCT ON (owner_identity_id) owner_identity_id, id
  FROM network_project
  WHERE deleted_at IS NULL
  ORDER BY owner_identity_id, created_at ASC, id ASC
)
UPDATE network_project np
SET manage_project_id = p.id
FROM oldest_active oa, project p
WHERE np.id = oa.id
  AND p.owner_account_id = oa.owner_identity_id
  AND np.manage_project_id IS NULL;

-- 3) الإنشاء: مشروع مانج بلا مشروع توصيل نشط — يُنشأ الموصول باسمه.
INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at, manage_project_id)
SELECT 'prj_' || gen_random_uuid()::text,
       p.owner_account_id,
       p.name,
       TRUE,
       1,
       (EXTRACT(EPOCH FROM p.created_at) * 1000)::BIGINT,
       (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT,
       p.id
FROM project p
WHERE NOT EXISTS (
  SELECT 1 FROM network_project np
  WHERE np.owner_identity_id = p.owner_account_id AND np.deleted_at IS NULL
);

-- 4) توحيد الاسم (مراجعة PR #479 — الخطأ 4): المصدر network_project.name
--    فproject.name يوحَّد عليه لكل زوج موصول (الاسم فقط، بلا أي مبلغ).
UPDATE project p
SET name = np.name
FROM network_project np
WHERE np.manage_project_id = p.id
  AND p.name <> np.name;
