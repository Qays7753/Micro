-- 0038_market_legacy_drop.sql — الموجة 8 (سوق Micro — أمر
-- docs/market/orders/wave-8.md الخطوة 4): إسقاط مخطط السوق القديم كاملاً
-- بعد التبديل (الخطوات 1–3 حذفت مساراته ومستهلكيه).
--
-- الترتيب صريح بترتيب المفاتيح الأجنبية ولا CASCADE صامتاً: الأبناء أولاً —
-- وسائط الإعلان القديمة (listing_media)، والمحفوظات (market_saved_item)،
-- والبلاغات (market_report)، وأحداث الاعتدال (market_moderation_event)،
-- ودفتر كشف الرقم (market_phone_reveal) — ثم الإعلانات القديمة
-- (supplier_listing) ثم ملف المورد القديم (supplier_profile). أي ترتيب
-- خاطئ يفشل الإسقاط بصوت عالٍ (لا RESTRICT صامت).
--
-- القاعدة فارغة (MK-03: PR مسودة — ترحيلات 0021 فما فوق لم تُطبق على
-- الإنتاج قط) والحذف معتمد بأمر المالك؛ هذا الترحيل «حذف لا رجعة له بلا
-- نسخة» فلا يُطبق على الإنتاج إلا بموافقة مكتوبة (أمر الخطوة 7).
--
-- المسارات المسقطة مسجلة كلها في جرد الحذف M1.9/D-10
-- (docs/manage-v2/DELETION-MANIFEST.md — دفعة الموجة 8 الخطوة 3).
-- الإثبات: الجداول السبعة تغادر pg_class، وصفر قيد مرجعي متبقٍ يشير إلى
-- أي اسم منها (استعلام الاختبار في scripts/db-migrate.test.mjs — القيد
-- الذي كان سيبقى لكان منع الإسقاط نفسه).

DROP TABLE listing_media;
DROP TABLE market_saved_item;
DROP TABLE market_report;
DROP TABLE market_moderation_event;
DROP TABLE market_phone_reveal;
DROP TABLE supplier_listing;
DROP TABLE supplier_profile;
