-- 0044_market_vendor_removed_at.sql — M-15 أمر market-part1
-- (المالك 26/12/2026): شاهد إزالة دور المورد في mk_vendor.
--
-- removed_at يُضبط مع إزالة الدور (حالة «مُزال» في الجلسة والبحث الإداري،
-- وكل كتابات المورد ممنوعة) ويُمسح بموافقة جديدة على الشروط (العودة).
-- الإعلانات القديمة لا تعود. إضافة محضة بلا مساس بيانات D-003.

ALTER TABLE mk_vendor ADD COLUMN IF NOT EXISTS removed_at BIGINT NULL;
