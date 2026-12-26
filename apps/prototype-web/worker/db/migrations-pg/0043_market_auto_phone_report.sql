-- 0043_market_auto_phone_report.sql — سوق-20 أمر market-part1
-- (المالك 26/12/2026): «الرقم غير صحيح» من ثلاثة حسابات مختلفة يفتح بلاغاً
-- آلياً واحداً (المواصفة 3.2 والكونسبت §12.7).
--
-- reporter_identity_id يقبل NULL (البلاغ الآلي بلا مبلّغ)، وsource يميز
-- بلاغ المستخدم من الآلي (default 'user')، وفهرس فريد جزئي على الإعلان
-- للبلاغ الآلي المفتوح — فحساب رابع لا يفتح بلاغاً ثانياً ما دام الأول
-- مفتوحاً (ON CONFLICT DO NOTHING)، وبعد إغلاقه تُعاد الدورة من آخر بلاغ
-- آلي مغلق. بلا مساس بيانات D-003.

ALTER TABLE mk_report ALTER COLUMN reporter_identity_id DROP NOT NULL;

ALTER TABLE mk_report
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'user'
  CHECK (source IN ('user', 'auto'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_mk_report_auto_open
  ON mk_report (listing_id) WHERE source = 'auto' AND status = 'open';
