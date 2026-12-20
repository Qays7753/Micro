-- الموجة 2 (سوق Micro — أمر docs/market/orders/wave-2.md الخطوة 1، قرار MK-14):
-- جدول أحداث التواصل بالإعلان mk_listing_contact_event — أساس ترتيب «الأكثر
-- تواصلاً» (§10.4: عدد ضغطات التواصل في آخر 30 يوماً). ترحيل إضافي صرف:
-- لا عمود جديد على mk_listing ولا تعديل على 0029–0031 (القاعدة الحاكمة).
-- لا كتابة فيه من أي كود بعد — الموجة 3 وحدها تسجّل أحداث التواصل الفعلية
-- (كشف الرقم reveal والاتصال call والواتساب whatsapp — §12.6)؛ والأعداد
-- تبقى صفراً حتى حينه (MK-14)، والترتيب يسقط إلى «الأحدث» عند التعادل.
-- المعرّف BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY بنمط سجلات
-- المستودع نفسه (mk_contact_event)، وفهرس (listing_id, created_at DESC)
-- لعدّ نافذة الثلاثين يوماً بقراءة واحدة لكل إعلان.
CREATE TABLE IF NOT EXISTS mk_listing_contact_event (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  kind TEXT CHECK (kind IN ('call', 'whatsapp', 'reveal')),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mk_listing_contact_event_listing_time
  ON mk_listing_contact_event(listing_id, created_at DESC);
