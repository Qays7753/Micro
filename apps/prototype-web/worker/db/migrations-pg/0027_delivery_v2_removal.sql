-- ديليفري v2 — الجزء 4ب من خطة التسليم (إزالة القديم — خطة §الجزء 4ب
-- وملحق التنفيذ م.2 في المواصفة): إسقاط مخطط ديليفري v1 الذي حلّته v2.
-- Repository migration ONLY — never applied to the shared Neon project by Z AI.
--
-- الأساس القانوني للإسقاط (D-003): قاعدة الإنتاج فارغة تمامًا بقرار المالك
-- (تصريح D-003 نفسه) والتحقق الحي بالقراءة فقط أُعيد 08/12/2026 قبل كتابة
-- هذه الهجرة: GET /api/delivery/drivers = {"drivers":[]} فوق قاعدة الجاهزية
-- الخضراء — والجداول الـ12 المسقطة كلها صفر الصفوف بالقرار والدليل. أي صف
-- ظاهر يوقف العمل فورًا (قاعدة البناء §2) — وهذه الهجرة أمام جداول صفرية
-- فلا حذف بيانات بل إزالة هياكل ميتة.
--
-- ما يُسقط (كلها v1 خالصة، بلا أي قارئ/كاتب v2 — مسح كامل للمستودع):
--   * delivery_request + delivery_quote: «صاحب المشروع يحدد الأجرة» و«طلب
--     تسعير بعرض نهائي» و«مهلة الرد 30 دقيقة وصلاحية العرض 30 دقيقة» —
--     كلها «تُزال» في م.2؛ البديل الحي: مسار الحجز v2 (0021/0023، جدول 4.5).
--   * delivery_execution + delivery_event: «مراحل التنفيذ الست» ومحاورها
--     السبعة — «تصبح أربعاً» (D-10 في v2: 0024)؛
--   * delivery_change_proposal: «اقتراحات التعديل الرسمية بنسخ مرقّمة» —
--     «تُبسَّط»: البديل G-08 في v2 (0026 اقتراح واحد مفتوح).
--   * delivery_consent_proposal: «اقتراحات بعد التعذّر (محاولة جديدة،
--     احتفاظ، إرجاع)» — «تُزال» في م.2 (التفاهم بالهاتف).
--   * daily_statement: «الكشف اليومي وتسجيل الفرق» — «يُزال»؛ البديل O-15
--     (المبلغ المقبوض لكل حجز ورصيد كل سائق) في v2 (0024).
--   * recipient_data_consent: «موافقة إظهار بيانات المستلم وسحبها» —
--     «تُزال»: البيانات تصل مع الطلب.
--   * task_rating: تقييم v1 — البديل O-12/2.2.9 في v2 (0025) باسبابه
--     واعتراضه وقراره.
--   * no_show_report: «لم يحضر» v1 بثلاثة بلاغات — البديل 3.2/قرار 18 في
--     v2 (0024: no_show_* على delivery_booking نفسها).
--   * saved_driver: «سائقوني» v1 — «يبقى كالمفضلين»: البديل v2 هو
--     delivery_favorite_driver (0021).
--   * delivery_case: طابور الإدارة v1 (0009) — البديل delivery_admin_case
--     (0024)؛ قراءة لوحة المشرف الوحيدة عليه (الحالات المفتوحة) أُعيد
--     توجيهها إلى الجدول v2 في نفس الجزء.
--
-- ما لا يُمس عمدًا (يبقى):
--   * driver_profile + driver_vehicle + driver_evidence + driver_invitation:
--     قلب v2 نفسه (0022) والدعوات «تبقى» (م.2/A-17 القائم بلا تغيير).
--   * workspace + workspace_member: بيانات مانج القديمة الحية (تُسقط مع
--     توحيد المشروع في مرحلة مستقلة بقرار — data-model خيار ج)؛ ليست
--     مخطط ديليفري v1 الخالص فلا تسقط هنا.
--   * network_notification + web_push_subscription: صندوق G-03 واشتراكاته
--     (v2 يستعملهما حرفيًا).
--
-- Forward-only (§14.4): ملفات الإنشاء التاريخية (0001/0009/0010…) تبقى كما
-- هي في السجل؛ هذه الهجرة تغلق الدورة التي بدأتها. الإعداد الطازج يطبق
-- الإنشاء ثم الإسقاط؛ والقائمة القائمة تُرقّى بتطبيق هذه الهجرة بعد 0026.
-- DROP TABLE يسقط الجدول بفهارسه وقيوده؛ لا مراجع مفتاحية أجنبية نحوهذه
-- الجداول من خارج مجموعة الإسقاط (مسح ما قبل الحذف) ولا ترحيل بيانات
-- (جداول صفرية — D-003). CASCADE عمداً: يقيداتها البينية داخل المجموعة
-- تُزال معها — ولا كائن محتفظ به يتأثر (التحقق أعلاه).
--
-- العمود الميت الوحيد على جدول v2 محفوظ: delivery_booking.admin_case_id
-- (مفتاح أجنبي إلى delivery_case v1؛ مسح كامل: صفر قراءات/كتابات في
-- الكود كله) يُزال أولاً فتنحل آخر وصلة بين v2 ومخطط v1، ثم تسقط
-- المجموعة نظيفة. offered_fare_minor على delivery_booking ليس أجرة
-- صاحب المشروع v1 بل «السعر يُثبّت لحظة الإرسال» (قرار 5) — يبقى.
ALTER TABLE delivery_booking DROP COLUMN admin_case_id;
DROP TABLE delivery_request CASCADE;
DROP TABLE delivery_quote CASCADE;
DROP TABLE delivery_execution CASCADE;
DROP TABLE delivery_event CASCADE;
DROP TABLE delivery_change_proposal CASCADE;
DROP TABLE delivery_consent_proposal CASCADE;
DROP TABLE daily_statement CASCADE;
DROP TABLE recipient_data_consent CASCADE;
DROP TABLE task_rating CASCADE;
DROP TABLE no_show_report CASCADE;
DROP TABLE saved_driver CASCADE;
DROP TABLE delivery_case CASCADE;
