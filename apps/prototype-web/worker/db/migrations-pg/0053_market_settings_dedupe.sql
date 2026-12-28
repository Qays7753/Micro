-- سوق-73 (أمر phase4-final — قرار المالك 27/12/2026): مفاتيح إعدادات
-- مكررة من بذر 0030 لم يقرأها الكود قط — أربعة أزواج للمعنى نفسه والكود
-- يقرأ واحداً من كل زوج. هذا الترحيل يحذف الأربعة غير المقروءة وحدها
-- (ترحيل بيانات محض: لا جدول ولا عمود ولا فهرس ولا قيد):
--   market.listing.active_limit      → الباقي market.active_listings_limit
--   market.contact.daily_vendor_limit → الباقي market.contact_daily_distinct_vendors
--   market.reachability.min_seconds  → الباقي market.reachability_after_ms
--   market.similar.max               → الباقي market.similar_limit
-- 0030 نفسها لا تُمس (سجل تاريخي)؛ الحذف idempotent بأمان.
DELETE FROM mk_settings WHERE key IN (
  'market.listing.active_limit',
  'market.contact.daily_vendor_limit',
  'market.reachability.min_seconds',
  'market.similar.max'
);
