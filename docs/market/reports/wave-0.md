# تقرير الموجة 0 — أساس البيانات والمراجع

**الفرع:** `market/rebuild` · **PR:** #454 (مسودة) · **الأمر:** [`../orders/wave-0.md`](../orders/wave-0.md) · **التاريخ:** 14/12/2026

## ما أُنشئ

| الخطوة | الالتزام | المحتوى |
|---|---|---|
| 1 — وثائق القرار | `19a2494f` | `docs/market/README.md` و`docs/market/decisions-log.md` بسجل MK-01…MK-05 كما في الأمر |
| 2 — الترحيل | `e3d85bd3` | `apps/prototype-web/worker/db/migrations-pg/0029_market_v2_foundation.sql` — 19 جدول `mk_*` وفهارسها وقيودها |
| 3 — بيانات المراجع | `7143c6bd` | `worker/domain/market-data/locations.json` و`categories.json` (منقولان من `docs/market/data/`)، و`scripts/market-gen-seed.mjs`، والترحيل المولّد `0030_market_v2_seed.sql` |
| 4 — الخادم | `a620fe28` | `worker/domain/marketText.ts` (التطبيع العربي)، و`worker/domain/marketRef.ts` (الوحدات السبع عشرة وطرق الدفع الأربع وأنواع المورد السبعة)، و`worker/api/marketRef.ts` + تسجيل ثلاث نقاط عامة في `worker/routes.market.ts`: `GET /api/market/ref/cities` و`GET /api/market/ref/categories` و`GET /api/market/ref/meta` — بلا دخول، بحد طلبات الضيف نفسه (`enforceGuestReadLimit`)، وبكاش قصير (`Cache-Control: public, max-age=300`) |
| 5 — الاختبارات | `a14e1ef4` | `worker/tests/market.ref.test.ts` — 15 اختباراً |

**القاعدة الحاكمة محفوظة:** كل الالتزامات إضافة فقط — لا جدول حُذف، ولا جدول قائم عُدّل، ولا شاشة أو مسار قائم لُمس. السوق القديم (`supplier_profile` و`supplier_listing` وبقية جداول الموجة القديمة ومساراته) لم يتغير فيه سطر واحد، وكل الاختبارات القائمة خضراء.

## جدول الجداول (الترحيل 0029)

| الجدول | الغرض | أبرز القيود |
|---|---|---|
| `mk_city` | المدن الربع عشرة | `id INTEGER PK` (المصفوفات `INT[]` في الإعلان تفرضه)، `sort` |
| `mk_area` | 708 مناطق | مرجع `mk_city`، فهرس `(city_id, sort)` |
| `mk_category` | شجرة الأقسام بمستويين | `parent_id` مرجع ذاتي، `kind CHECK ('product','service','both')` — «أخرى» وحدها `both`، `is_active` |
| `mk_property` / `mk_property_value` | خصائص الأقسام وقيمها (§6.3) | مرجع القسم/الخاصية |
| `mk_vendor` | المورد (§14) | `identity_id UNIQUE`، `vendor_type CHECK` من 7، `verified_status CHECK ('none','pending','verified','rejected')`، `trust_level CHECK ('new','trusted')`، `verified_media_id` مرجع `media_object` |
| `mk_user_location` | «منطقتي» (§7.3) | `identity_id PK` |
| `mk_listing` | الإعلان (§8) | `listing_no BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE` («الإعلان 20931»)، `price NUMERIC(14,3)` بثلاث منازل (§22.3)، `status CHECK` بالحالات العشر (§17.1)، `revision_status`، `contact_hours JSONB`، `payment_methods TEXT[]`، فهارس: `(status, published_at DESC)` و`(category_id, subcategory_id)` و`(city_id, area_id)` وGIN على `deliver_city_ids` و`payment_methods` وفهرسا `title_norm` و`description_norm` |
| `mk_listing_media` | صور الإعلان (1–6) | `PK (listing_id, media_id)`، `kind CHECK ('cover','gallery')` |
| `mk_listing_option` | خيارات المنتج (حتى 20) | `price NUMERIC(14,3)`, `availability CHECK` |
| `mk_listing_tier` | شرائح «حسب الكمية» (2–6) | `from_qty` و`unit_price NUMERIC(14,3)` |
| `mk_listing_property_value` | قيم خصائص القسم المختارة | `PK (listing_id, property_value_id)` |
| `mk_contact_event` | سجل ضغطات التواصل (§12.6) | `channel CHECK ('call','whatsapp')`، فهرس `(identity_id, created_at)` للحارس الخفي (§12.5) |
| `mk_listing_view` | عدادات المشاهدات اليومية | `PK (listing_id, day DATE)` |
| `mk_saved` | المحفوظة (§13.1) | `PK (identity_id, listing_id)`, `price_at_save NUMERIC(14,3)` |
| `mk_report` | البلاغات (§18.1) | `reason CHECK` من 6، `status CHECK ('open','action_taken','no_violation')`، قيد «سبب آخر يتطلب تفاصيل»، وفهرس فريد (مبلّغ، إعلان) — مرة واحدة لكل إعلان لكل حساب |
| `mk_reachability` | «هل وصلت للمورد؟» (§12.7) | `PK (identity_id, listing_id, day DATE)`، `answer CHECK ('yes','no')`، `reason CHECK` من 4 ويلزم عند «لا» |
| `mk_notification` | تنبيهات السوق (§19) | `params JSONB`, فهرس `(identity_id, created_at)` |
| `mk_settings` | إعدادات جدول 3.2 | `key PK`, `value JSONB` |

**بذرة 0030** (مولّدة، متكررة الآمنة بـ`ON CONFLICT DO NOTHING`): 14 مدينة و708 مناطق (شاملة «أخرى» لكل مدينة بأعداد الملف حرفياً)، 20 قسماً رئيسياً بـ96 فرعاً (كل قسم ≤ 8 فروع) مع الاسم المختصر والأيقونة (مواصفة 3.7)، خصائص الأقسام الأربعة بقيمها (§6.3: المادة 6 قيم، نوع القماش 6، التخزين 3، الضمان 2)، و20 مفتاح إعدادات بقيم جدول 3.2 كلها (25/30/55/60، 50 إعلاناً، 50 تواصلاً، 30 ثانية ومرة يومياً، 3 بلاغات آلية، 7 أيام لوسم تغيّر السعر، 8 عمليات بحث، 10 مشاهدات، 10 مشابهة، 20 دفعة، 6 قيم فلتر و300ms، 8 مناطق أكثر إعلانات، إحصاءات 7/30، ثقة 3 مقبولة و90 يوماً بلا بلاغ مُثبت).

## نتيجة dry-run

فوق PostgreSQL مضمّن محلي (18.7، نسخة إنتاج Neon نفسها) حُوكيت حالة الإنتاج: الترحيلات 0001–0028 مطبقة ومسجلة في `schema_migrations` (28 ملفاً بالبصمات)، ثم شُغّلت أداة المالك `db:migrate --dry-run` (قراءة فقط بالكامل):

```text
الاتصال: ناجح (PostgreSQL 18.7).
سجل التحديثات (schema_migrations): 28 ملفًا مسجلًا.
ستُطبَّق 2 ملفًا ناقصًا بهذا الترتيب (في التشغيل الحقيقي فقط):
  - 0029_market_v2_foundation.sql (سيُطبَّق)
  - 0030_market_v2_seed.sql (سيُطبَّق)
النتيجة: تجربة ناححة — 2 ملفًا سيُطبَّق، ولم يتغير شيء ✅
```

كما تطبّق harness اختبارات العامل الترحيلَين فعلياً على PostgreSQL حقيقي في كل تشغيل (والبذرة تُطبَّق مرتين متتاليتين في اختبار القبول لإثبات التكرار الآمن)، والبوابة الكاملة في «نتائج البوابة» أدناه.

## بوابة الأمن

تقرير المصدر «Micro — تقرير التدقيق الأمني 2026-11-19» محفوظ في ملفات المشروع الخاصة (لا في هذا المستودع)، والإحالة الآمنة داخل المستودع هي `docs/expansion/security-findings-status.md`. فحص الموجة 0:

- **لا بند ينطبق على هذه الموجة**، لأن نطاقها إضافة فقط: 19 جدولاً جديداً فارغاً (لا مستخدمين ولا بيانات — MK-03/D-003)، ونقاط قراءة عامة لمراجع جامدة (مدن وأقسام وثوابت) — لا تحوي أي معلومة شخصية ولا قيمة تواصل ولا أي مدخل من المستخدم: النقاط الثلاث لا تقبل أي معامل استعلام، وكل استعلاماتها SQL ثابتة بلا أي وصل نصي، و`POST` مرفوض بـ405 من الموجّه قبل أي معالجة.
- **النتائج المفتوحة الثماني في السجل** (MNG-LOCAL-03 وMNG-LOCAL-06 وما معهما) كلها في مسارات مانج المحلية وأجهزة القياس — لا كود منها لمسته الموجة 0، ولم يعدَّل أي جدول أو مسار قائم قد تمسّه نتيجة.
- **حد الطلبات:** النقاط العامة تحميها `enforceGuestReadLimit` نفسها التي تحمي تصفح السوق القائم (النمط SRV/API-01 نفسه)، مع كاش قصير يقلل الضغط أصلاً.
- **الأسرار:** لا سر ولا بيانات حساسة في أي ملف أُنشئ (فحص CI للأسرار على المدى الجديد SEC-GIT-001 يطابق ذلك).
- **المال:** الأرقام في `mk_*` قيم عرض للأسعار (NUMERIC(14,3)) لا نوع المال المالي لمانج — لا ينتقل رقم بين السوق وأي جزء مالي (القاعدة 0.6 في المواصفة).

## خطة التراجع

حذف جداول `mk_*` وحدها، لا شيء غيرها:

```sql
DROP TABLE IF EXISTS mk_notification, mk_reachability, mk_report, mk_saved, mk_listing_view,
  mk_contact_event, mk_listing_property_value, mk_listing_tier, mk_listing_option,
  mk_listing_media, mk_listing, mk_user_location, mk_vendor, mk_property_value, mk_property,
  mk_category, mk_area, mk_city, mk_settings CASCADE;
```

معها يُحذف من الكود (الملفات كلها مضافة في هذه الموجة فلا أثر على أي قائم): الترحيلان 0029 و0030 وسجلاهما من `schema_migrations` عند المالك، و`market-data/` و`marketText.ts` و`marketRef.ts` و`api/marketRef.ts` وتسجيلات النقاط الثلاث في `routes.market.ts` واختبار `market.ref.test.ts` وسكربت التوليد. لا جدول قائم ولا شاشة ولا مسار يتأثر — السوق القديم يبقى كما هو.

## الاختبارات

15 اختباراً في `worker/tests/market.ref.test.ts` كلها خضراء: 12 حالة تطبيع عربي على الأقل مع الخمول وتكافؤ الهمزات والتاء المربوطة والألف المقصورة، وأعداد المدن والمناطق لكل مدينة كما في الملف مع «أخرى» آخر كل مدينة، و20 قسماً بـ96 فرعاً لا يتجاوز أي قسم 8 فروع، وخصائص الأقسام الأربعة بقيمها، والمفاتيح العشرون كلها بقيمها، والنقاط الثلاث 200 للزائر مع كاش و405 لـPOST. أُصلح أثناء التطوير فشلان في الاختبارات الجديدة نفسها: توقع خاطئ لحالة «كرتونة» (التطبيع الصحيح يوحّد ة→ه فصارت «كرتونه»)، وقراءة قيمة JSONB من السائق مباشرة بلا `JSON.parse`.

## نتائج البوابة الكاملة

شُغّلت البوابة كاملة قبل الدفع الأخير (التزام الإصلاحات `97daf0ef`):

| البوابة | النتيجة |
|---|---|
| الحراس (`pnpm guards` — 23+ فاحصاً) | ✅ PASS — بما فيها راتشة الحجم (كل ملفات الموجة الجديدة NORMAL) وفحص الأسرار |
| اختبارات الجذر (`pnpm test`) | ✅ 56 ملفاً / 751 اختباراً كلها خضراء |
| اختبارات التطبيق (`pnpm prototype:test`) | ✅ 264 ملفاً / 1981 اختباراً كلها خضراء |
| البناء (`pnpm build`) | ✅ bundle-budget PASS وcheck-bundle-surfaces PASS وbuild-worker OK |
| knip (`pnpm knip`) | ✅ صفر مكتشفات |

ومعها كل ما يديره CI في `pnpm check`: typecheck وprototype:check وlint وformat:check وtext-density وdesign-guards وoperations-control — كلها خضراء. **بصمة الحزمة (pnpm-lock.yaml) لم تتغير** — تثبيت frozen ولا بروتوكول الأسطح الثلاثة مطلوب.

**فشل قديم أُصلح خلال البوابة:** إضافة ترحيلا 0029/0030 كسرت ثلاث مجموعات اختبار قديمة تحمل توقعات مخطط مضمّنة: اختبار أداة db-migrate (الحالة المتوقعة B كان يجب أن تشمل جداول mk_* — أُعيد توليدها من الهجرات الحية: 77 جدولاً و173 فهرساً و297 قيداً، وحدّثت أرقام الملفات 28→30 والعداد الوهمي إلى 0031)، واختبارا `migration.0028.part4c.schema.test.ts` و`manage.dropRecord.test.ts` (كانا يتحققان أن آخر ترحيل هو 0028 — صار 0030). كل هذه الإصلاحات في الالتزام نفسه `97daf0ef` ولا تغيير سلوكياً في أي مسار إنتاج.

## نقاط تحتاج حسم المالك

1. **الأسماء اللاتينية للمناطق الـ708:** ملف المصدر `locations-index-opensooq.md` يحمل الأسماء العربية وحدها، فزرعت المدن بأسمائها اللاتينية القياسية (Amman وIrbid…) وتركت `name_latin` للمناطق فارغاً. البحث بـ«khalda» لن يجد «خلدا» حتى تُراجع الأسماء (§7.2 يقبل الاثنين). الخيارات: (أ) يملي المالك/الإدارة قائمة التحويل، (ب) تُؤجل وتُراجع مع المراجعة الإملائية المقررة أصلاً (ملاحظة 3.8). **الأقرب للكونسبت: (ب)** — نفّذتُ البذرة بلا أسماء لاتينية للمناطق والقرار للمالك.
2. **المراجعة الإملائية للأسماء:** الأسماء منقولة حرفياً كما في المصدر، وفيها التكرارات المعروفة (مثل «الدمينا» و«الدمينه» في عمان). التوحيد مراجعة إدارية واحدة قبل الاعتماد (3.8) — تحدث بالتعديل على `locations.json` ثم `node scripts/market-gen-seed.mjs`.
3. **بداية ترقيم الإعلانات:** `listing_no` يبدأ من 1 (IDENTITY الافتراضي). التوصيل اختار START WITH 20000 لرقم الحجز؛ إن أراد المالك رقماً أولياً مماثلاً للإعلانات (مثل خمسة أرقام) فهو سطر واحد في الترحيل قبل أول نشر فعلي.
