# أمر الموجة 0 — أساس البيانات والمراجع

**الحالة:** معتمد من المالك، 14/12/2026 · **الفرع:** `market/rebuild` · **PR:** #454 مسودة · **الأساس:** `main@a23c7a02`

> هذا الملف هو الأمر نفسه. نفّذه كاملاً كما هو، ولا تنتظر موافقة على أي خطوة.

## قبل أي سطر كود

1. افحص بيئتك (`git status`، وأي عمل غير مدفوع) وارفعه أولاً.
2. `git checkout market/rebuild && git pull` — لا تنشئ فرعاً جديداً ولا PR آخر.
3. اقرأ **كاملة** قبل الكتابة:
   - `docs/market/spec/README.md` (الأسبقية وطريقة الاستعمال)
   - `docs/market/spec/micro-market-concept-v1.md`
   - `docs/market/spec/micro-market-ux-spec-v1.md`
   - `docs/market/spec/micro-market-current-state.md`
   - `docs/market/data/categories-index.md`
   - `docs/market/data/locations-index-opensooq.md`
   - `apps/prototype-web/worker/db/migrations-pg/0008_market_wave2.sql`
   - `apps/prototype-web/worker/domain/market.ts`
   - `apps/prototype-web/worker/routes.market.ts`
   - `docs/delivery/decisions-log.md`
4. لا تسأل ولا تنتظر. تابع حتى آخر خطوة، وأبلغ في النهاية.

## القاعدة الحاكمة

إضافة فقط في هذه الموجة: لا حذف جدول، ولا تعديل جدول قائم، ولا لمس أي شاشة أو مسار قائم في السوق أو التوصيل أو مانج أو لوحة الإدارة. السوق القديم يبقى يعمل حتى الموجة 8، وهناك يُحذف كاملاً مع جداوله — المالك أكّد أنه لا بيانات ولا مستخدمين إطلاقاً.

## الخطوة 1 — وثائق القرار

أنشئ `docs/market/README.md` و`docs/market/decisions-log.md`، وسجّل:

- **MK-01:** السوق يُعاد بناؤه على «كونسبت السوق v1» و«مواصفة الشاشات v1»، وكل ما في الكود يخالفهما يُستبدل.
- **MK-02:** مكتبة التصميم غير موجودة في المستودع، فتُبنى الحد الأدنى من المكوّنات داخل السوق بأسماء المواصفة (ورقة، بطاقة إعلان، حقل بحث، رافع صور، ورقة تأكيد)، ويُقبل اختلاف التفاصيل الدقيقة.
- **MK-03:** لا بيانات ولا مستخدمين؛ لا ترحيل، ومخطط جديد نظيف، وحذف القديم في الموجة 8.
- **MK-04:** السوق منتج عام من الإطلاق، بلا مفتاح تجريبي وبلا قائمة مختبرين.
- **MK-05:** فرع واحد `market/rebuild`، والدمج مرة واحدة في النهاية.

> ادفع. حدّث `docs/market/TRACKER.md` في الالتزام نفسه مع SHA.

## الخطوة 2 — ترحيل `0029_market_v2_foundation.sql`

جداول ببادئة `mk_`، باصطلاحات المستودع (معرفات `TEXT`، أوقات `BIGINT` بالميلي ثانية):

- `mk_city(id, name_ar, name_latin, sort)`
- `mk_area(id, city_id, name_ar, name_latin, sort)`
- `mk_category(id, parent_id, name_full, name_short, icon, kind CHECK ('product','service','both'), sort, is_active)`
- `mk_property(id, category_id, name, sort)` و`mk_property_value(id, property_id, value, sort)`
- `mk_vendor(id, identity_id UNIQUE, display_name, vendor_type CHECK من 7: manufacturer, importer, distributor, wholesaler, shop, local_maker, service_provider، terms_version, verified_status CHECK ('none','pending','verified','rejected'), verified_media_id, verified_reason, trust_level CHECK ('new','trusted'), city_id, area_id, created_at, updated_at)`
- `mk_user_location(identity_id PRIMARY KEY, city_id, area_id, updated_at)`
- `mk_listing`: `id, listing_no BIGINT GENERATED ALWAYS AS IDENTITY, vendor_id, kind ('product','service'), category_id, subcategory_id, title, title_norm, description, description_norm, price_mode ('fixed','tiered','from','contact'), price NUMERIC(14,3), price_note, unit, unit_other, min_qty NUMERIC(14,3), multiplier NUMERIC(14,3) DEFAULT 1, condition ('new','used'), made_in_jordan BOOLEAN DEFAULT false, availability ('available','on_order','out_of_stock','busy'), delivery_mode ('deliver','pickup'), deliver_city_ids INT[], serves_city_ids INT[], city_id, area_id, contact_phone, whatsapp_mode ('same','other','none'), whatsapp_phone, preferred_channel ('call','whatsapp'), contact_hours JSONB, payment_methods TEXT[], status ('draft','pending','needs_edit','rejected','published','needs_confirm','hidden','paused','admin_suspended','deleted'), revision_status ('none','pending'), published_at, last_confirmed_at, views_count INT DEFAULT 0, admin_reason, rejection_reason, created_at, updated_at, deleted_at`
- `mk_listing_media(listing_id, media_id, sort, kind ('cover','gallery'), PK(listing_id, media_id))`
- `mk_listing_option(id, listing_id, name, price NUMERIC(14,3), min_qty, availability, sort)`
- `mk_listing_tier(id, listing_id, from_qty NUMERIC(14,3), unit_price NUMERIC(14,3), sort)`
- `mk_listing_property_value(listing_id, property_value_id, PK(listing_id, property_value_id))`
- `mk_contact_event(id, identity_id, listing_id, channel ('call','whatsapp'), created_at)` + فهرس `(identity_id, created_at)` للحارس الخفي
- `mk_listing_view(listing_id, day DATE, count INT, PK(listing_id, day))`
- `mk_saved(identity_id, listing_id, created_at, price_at_save NUMERIC(14,3), PK(identity_id, listing_id))`
- `mk_report(id, reporter_identity_id, listing_id, reason ('misleading','out_of_scope','spam','phone_dead','fraud','other'), details, status ('open','action_taken','no_violation'), decision_note, decided_by, decided_at, notified_at, created_at)` + قيد أن «سبب آخر» يتطلب تفاصيل
- `mk_reachability(identity_id, listing_id, day DATE, answer ('yes','no'), reason ('no_answer','wrong_number','unavailable','other'), PK(identity_id, listing_id, day))`
- `mk_notification(id, identity_id, kind, params JSONB, listing_id, read_at, created_at)`
- `mk_settings(key PRIMARY KEY, value JSONB)`

فهارس: `(status, published_at DESC)`، `(category_id, subcategory_id)`، `(city_id, area_id)`، GIN على `deliver_city_ids` و`payment_methods`، وفهرس على `title_norm` و`description_norm`.

> ادفع. التراكر مع SHA.

## الخطوة 3 — بيانات المراجع

- `apps/prototype-web/worker/domain/market-data/locations.json` و`categories.json`، منسوخان من `docs/market/data/`.
- `scripts/market-gen-seed.mjs` يقرأ الـJSON ويولّد `0030_market_v2_seed.sql` (idempotent بـ`ON CONFLICT DO NOTHING`).
- المحتوى: 14 مدينة، ومناطقها 708 + منطقة «أخرى» لكل مدينة، و20 قسماً رئيسياً بفروعها (8 كحد أقصى)، وخصائص الأقسام الأربعة كما في §6.3، وكل مفاتيح `mk_settings` من جدول 3.2 (25/30/55/60، 50 إعلاناً، 50 تواصلاً، 30 ثانية ومرة يومياً، 3 بلاغات آلية، 7 أيام لوسم تغيّر السعر، 8 عمليات بحث، 10 مشاهدات، 10 مشابهة، 20 دفعة، 6 قيم فلتر، إحصاءات 7/30).

> ادفع. التراكر مع SHA.

## الخطوة 4 — الخادم

- `worker/domain/marketText.ts`: تطبيع عربي (أ إ آ ا واحد، ة/ه، ى/ي، حذف التشكيل، أرقام عربية إلى لاتينية، توحيد المسافات).
- `worker/domain/marketRef.ts`: الوحدات السبع عشرة، طرق الدفع الأربع، أنواع المورد السبعة.
- ثلاث نقاط عامة: `GET /api/market/ref/cities`، و`GET /api/market/ref/categories`، و`GET /api/market/ref/meta`. بلا دخول، بحد طلبات كبقية السوق، وبكاش قصير.

> ادفع. التراكر مع SHA.

## الخطوة 5 — الاختبارات

تصلح أي فشل، قديماً كان أو جديداً، وتذكره في التقرير:

- 14 مدينة، ومناطق كل مدينة = الملف + «أخرى».
- 20 قسماً وفروعها ≤ 8، وخصائص الأقسام الأربعة.
- كل مفاتيح الإعدادات موجودة.
- 10 حالات تطبيع عربي على الأقل.
- النقاط الثلاث 200 للزائر و405 لـ`POST`.

> ادفع.

## الخطوة 6 — التقرير

`docs/market/reports/wave-0.md` بالعربية: ما أُنشئ، جدول الجداول، نتيجة dry-run، بوابة الأمن (ما فحصته من «Micro — تقرير التدقيق الأمني 2026-11-19» ولماذا لا ينطبق أي بند)، خطة التراجع (حذف جداول `mk_*` وحدها)، و«نقاط تحتاج حسم المالك». وحدّث التراكر بصف الموجة.

> ادفع.

## الخطوة 7 — البوابات

البوابة الكاملة: الحراس، اختبارات الجذر، اختبارات التطبيق، البناء، knip. إن تغيّرت بصمة الحزمة، طبّق بروتوكول الأسطح الثلاثة قبل الدفع. ثم دفع أخير، وأبلغ: الـSHA، ونتيجة CI على PR #454، وما نجح، وما بقي.
