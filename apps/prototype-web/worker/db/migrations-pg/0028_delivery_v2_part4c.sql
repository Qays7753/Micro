-- ديليفري v2 — الجزء 4ج من خطة التسليم (الإطلاق — خطة §الجزء 4ج): شاهد قبر
-- المشروع الموحد (network_project) — الطبقة الأولى من «حذف الحساب».
-- Repository migration ONLY — never applied to the shared Neon project by Z AI.
--
-- لماذا هذا العمود (مواصفة «مستخدم سابق» — قرار 2026-11-21 دورة الدور:
-- «السجلات المنتهية التي تخص الطرف الآخر تبقى باسم مستخدم سابق»): مالك
-- المشروع في v2 قد لا يملك مساحة عمل v1 أصلاً (مشروعه الموحد
-- network_project وحده — POST /api/delivery-v2/projects لا ينشئ workspace)،
-- والقناع على وجه السائق كان يقوده شاهد قبر المساحة وحده
-- (bookingViews: FROM workspace WHERE created_by_identity_id) — فمالك v2
-- المحذوف حسابه كان يبقى باسمه وهاتفه في سجلات السائق المشتركة. هذا
-- العمود يهب المشروع الموحد شاهد قبر مثله مثل المساحة، وحذف الحساب
-- (4ج) يكتب عليه القبر، والقناع يقرأ المساحات والمشاريع معاً (لا مساحة
-- نشطة ولا مشروع نشط + قبر واحد على الأقل = «مستخدم سابق»).
--
-- عمودان إضافيان فقط (ADD COLUMN — إضافة محضة لا تحذف ولا تغير عموداً
-- قائماً ولا قيداً، فلا بند D-003 لمس بيانات: الجدول كما هو بأصفاره
-- وبقيوده، والعمود الجديد NULL لكل صف موجود، وقاعدة الإنتاج فارغة أصلاً
-- بقرار المالك): deleted_at BIGINT (لحظة قبر المشروع — خروج مالك الحساب
-- كله) وdeleted_by TEXT (هوية الفاعل — نمط workspace.deleted_by نفسه
-- للسجل الجنائي). النمط نفسه الذي سبق في 0023 حين أضاف عمودي إيقاف
-- التوصيل إلى الجدول ذاته.
ALTER TABLE network_project ADD COLUMN deleted_at BIGINT;
ALTER TABLE network_project ADD COLUMN deleted_by TEXT;

-- مع القبر صار سقف المشروعين يخص النشطة وحدها: فهرس التفرد (المالك،
-- الترتيب) يُعاد جزئياً على النشطة (deleted_at IS NULL) — وإلا تعارض مشروع
-- العائد الجديد مع ترتيب المشروع المدفون (409 كاذبة على حساب عاد).
-- الإعادة قانونية هنا: DROP INDEX ثم CREATE UNIQUE INDEX — على جدول
-- إنتاج فارغ بقرار D-003 (لا مس بيانات؛ الفهارس هياكل لا صفوف).
DROP INDEX IF EXISTS uq_network_project_owner_ordinal;
CREATE UNIQUE INDEX uq_network_project_owner_ordinal
  ON network_project(owner_identity_id, ordinal) WHERE deleted_at IS NULL;
