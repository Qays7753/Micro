-- 0033 — Market v2 detail wave (سوق Micro — الموجة 3، أمر
-- docs/market/orders/wave-3.md الخطوة 0؛ القرارات MK-15 وMK-16 وMK-17).
--
-- توحيد أحداث التواصل (MK-15): الموجة 0 أنشأت mk_contact_event لأحداث
-- التواصل، والموجة 2 أنشأت mk_listing_contact_event لنفس الغرض — مصدر
-- حقيقة مزدوج لا يُقبل. يُوحَّد الجميع على mk_contact_event (مع
-- identity_id): يُحذف الجدول الثاني هنا وهو فارغ تماماً (لا كود كتب فيه
-- قط — التزام MK-14 «لا كتابة فيه من أي كود بعد»)، ويقرأ «الأكثر
-- تواصلاً» من الجدول الأول بنافذة الثلاثين يوماً (قاعدة MK-14 نفسها).
--
-- mk_user_market_state: نصيحة الأمان (M-13) تُحفظ للحساب في الخادم لا على
-- الجهاز — صف واحد لكل هوية وعلامة قراءة النصيحة.
--
-- مفاتيح mk_settings القابلة للضبط (MK-16 — كل قيمة من المواصفة الجزء
-- 3.2 تُقرأ من الإعدادات لا من ثابت في الكود): حد التواصل اليومي بعدد
-- الموردين المختلفين (§12.5)، ومهلة «هل وصلت للمورد؟» (§12.7)، ونافذة
-- عدّ المشاهدات، وحد الإعلانات المشابهة. ترحيل إضافي على البيانات: لا
-- جدول سوق قائم آخر يُمس، ولا عمود يُعدَّل — الجدول الوحيد المحذوف هو
-- جدول 0032 الفارغ بأمر القرار MK-15 نفسه.

DROP TABLE IF EXISTS mk_listing_contact_event;

CREATE TABLE IF NOT EXISTS mk_user_market_state (
  identity_id TEXT PRIMARY KEY REFERENCES network_identity(id),
  safety_ack_at BIGINT
);

INSERT INTO mk_settings (key, value) VALUES ('market.contact_daily_distinct_vendors', '50') ON CONFLICT DO NOTHING;
INSERT INTO mk_settings (key, value) VALUES ('market.reachability_after_ms', '30000') ON CONFLICT DO NOTHING;
INSERT INTO mk_settings (key, value) VALUES ('market.view_count_window_days', '30') ON CONFLICT DO NOTHING;
INSERT INTO mk_settings (key, value) VALUES ('market.similar_limit', '10') ON CONFLICT DO NOTHING;
