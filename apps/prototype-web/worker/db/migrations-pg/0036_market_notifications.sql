-- 0036 — Market notifications wave (سوق Micro — الموجة 6، أمر
-- docs/market/orders/wave-6.md الخطوة 0): العلمان اللذان يجيزهما أمر
-- الخطوة 0 بحرفيته («إن لزم عمود فترحيل 0036_market_notifications.sql
-- إضافي مع إعادة توليد الحالة المتوقعة والمراسي — نمط الموجة 5»).
--
-- Posture: additive only (MK-03/MK-05 — same as every mk_* file before it);
-- repository-only migration (test harness + operator's documented db:migrate),
-- no live execution from this branch, no table dropped or altered beyond the
-- two columns below, no data backfill (no users, no data).
--
-- 1) mk_user_market_state.install_invite_state — علم «مرة واحدة» لـ S-10
--    (دعوة الشاشة الرئيسية §19.1): NULL = لم تُعرض قط (المستحق للعرض)،
--    'shown' = عُرضت (لا تعود أبداً)، 'not_now' = رفضها المستخدم
--    («ليس الآن» يمنع التكرار حرفياً)، 'added' = أُضيف التطبيق. القيم
--    الثلاث كلها تسدّ إعادة العرض — GET .../vendor/install-invite يعرض فقط
--    عند NULL مع أول إعلان منشور. هذا هو «العمود الوحيد الناقص» الذي
--    توقّعه أمر الخطوة 0 (العمود الموجود الوحيد في الجدول كان safety_ack_at).
-- 2) mk_vendor.verified_doc_type — نوع وثيقة التوثيق (S-04 / §14.4): قيمة
--    POST .../vendor/verification (السجل التجاري / رخصة المهن) التي يقرؤها
--    مسار الإدارة في الموجة 7 عند مراجعة الوثيقة، وتعيدها قراءة الملف مع
--    الحالة والسبب. الأعمدة القائمة (verified_status/verified_media_id/
--    verified_reason) كفت للباقي كما حكم الأمر؛ هذا العمود وحده هو الذي
--    يجعل «نوع الوثيقة» في POST قابلاً للتخزين بدل إسقاطه.

ALTER TABLE mk_user_market_state ADD COLUMN IF NOT EXISTS install_invite_state TEXT
  CHECK (install_invite_state IN ('shown', 'not_now', 'added'));

ALTER TABLE mk_vendor ADD COLUMN IF NOT EXISTS verified_doc_type TEXT
  CHECK (verified_doc_type IN ('commercial_registry', 'trade_license'));

-- 3) توسيع غرض media_object (نمط 0022 نفسه — اسم القيد كما هو والقيم
--    القائمة كما هي): غرض وثيقة توثيق المورد (S-04 / §14.4) لرفعها بقواعد
--    الرفع نفسها — القراءة للإدارة وحدها ولا يُعاد رابطها بعد الإرسال
--    (§23.14).
ALTER TABLE media_object DROP CONSTRAINT IF EXISTS media_object_purpose_check;
ALTER TABLE media_object ADD CONSTRAINT media_object_purpose_check
  CHECK (purpose IN ('market_listing_media', 'driver_evidence', 'driver_vehicle_proof', 'driver_photo', 'market_vendor_document'));
