-- 0045_market_listing_view_identity.sql — سوق-32 أمر market-part1
-- (المالك 26/12/2026): مشاهدة المسجل مرة واحدة لكل إعلان في اليوم.
--
-- كان عدّاد المشاهدات يزيد لكل طلب — ستة طلبات من الحساب نفسه زادت العدد
-- ستاً. الإدراج ON CONFLICT DO NOTHING لا يزيد العدّاد إلا إن أُدرج صف،
-- وصاحب الإعلان لا يُحتسب أصلاً. للزائر لا يتغير شيء. ويُمسح مع حذف
-- الحساب. إضافة محضة بلا مساس بيانات D-003.

CREATE TABLE IF NOT EXISTS mk_listing_view_identity (
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  day DATE NOT NULL,
  PRIMARY KEY (identity_id, listing_id, day)
);
