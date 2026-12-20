-- 0037 — Market vendor phone (سوق Micro — الموجة 7، أمر
-- docs/market/orders/wave-7.md الخطوة 0): الجدول الوحيد الجديد الذي يجيزه
-- أمر الخطوة 0 بحرفيته («جدول mk_vendor_phone (vendor_id مرجع mk_vendor.id،
-- وphone بعد التطبيع (أرقام فقط بلا +962، كما يطبّع الخادم الرقم في
-- الموجة 4 — استعمل الدالة نفسها)، وverified_at BIGINT NULL، وverified_by
-- TEXT NULL، وcreated_at؛ مفتاح فريد (vendor_id, phone)») — تصميم MK-28
-- المعتمد (جدول واحد جديد: mk_vendor_phone).
--
-- Posture: additive only (MK-03/MK-05 — same as every mk_* file before it);
-- repository-only migration (test harness + operator's documented db:migrate),
-- no live execution from this branch, no table dropped or altered, no data
-- backfill (no users, no data).
--
-- 1) mk_vendor_phone — سجل أرقام المورد (§14.3 «التحقق من الرقم»): كل رقم
--    يُرسل في إعلان (contact_phone أو whatsapp_phone — بالصورة المنقّحة
--    نفسها التي تخزّنها أعمدة mk_listing: أرقام فقط بلا +962) يُسجَّل عند
--    الإرسال إن لم يكن مسجلاً (سطر واحد في نقطة الإرسال — ON CONFLICT DO
--    NOTHING بلا تغيير سلوك). verified_at NULL = «رقم جديد لم يُتحقق»
--    الذي تراه شاشة الإدارة وترفض معه القبول (409 phone_unverified) حتى
--    يؤكده المدير بالاتصال (phoneVerified في قرار القبول يضبط verified_at
--    وverified_by)؛ الرقم المحقق لا يعيد التعليق أبداً (§14.3 «حتى
--    للمورد الموثوق» في الإرسال القادم يمر بالمراجعة مع اتصال تحقق).
-- 2) PRIMARY KEY (vendor_id, phone) — المفتاح الفريد الذي نصّ الأمر
--    (idempotent على الإرسال المتكرر والتعديل)، وبادئته (vendor_id) تخدم
--    قراءة أرقام المورد في تفاصيل الإدارة بلا فهرس إضافي جديد.

CREATE TABLE IF NOT EXISTS mk_vendor_phone (
  vendor_id TEXT NOT NULL REFERENCES mk_vendor(id),
  phone TEXT NOT NULL,
  verified_at BIGINT,
  verified_by TEXT,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (vendor_id, phone)
);
