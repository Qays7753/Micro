-- 0042_market_admin_suspension_restore.sql — سوق-17 أمر market-part1
-- (المالك 26/12/2026): حالة الإعلان قبل الإيقاف الإداري — لرفع الإيقاف
-- إعادتها لا «منشور» دائماً.
--
-- العمود يُكتب مع الإيقاف (الحالة السابقة: published أو needs_confirm أو
-- paused أو hidden — سوق-17 وسّع الإيقاف ليقبلها كلها) ويُمسح مع رفعه؛
-- القيمة الفارغة تعني published (إعلانات الإيقاف القديمة قبل هذا الترحيل).
-- إضافة محضة بلا مساس بيانات D-003: لا NOT NULL ولا فهرس ولا قيد.

ALTER TABLE mk_listing ADD COLUMN IF NOT EXISTS status_before_suspension TEXT NULL;
