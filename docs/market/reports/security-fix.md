# تقرير الإصلاح الأمني قبل الدمج (MK-36) — حارس أ.2.1 على النقاط الست وحد كتابات المستخدم المسجل في سوق v2

**الفرع:** `market/rebuild` (PR #454، مسودة — لا دمج) · **الأمر:** [`orders/security-fix.md`](../orders/security-fix.md) · **القرار:** MK-36 معتمد 20/12/2026 (التراكر الصف 8.1) · **رأس الكود الختامي:** `60729cd6` · **التقرير:** 21/12/2026

## 1. ما أُصلح

- **الخطوة 1 — الحارس أ.2.1 (`refuseAdminBusinessAction`) على النقاط الست** التي رصدها فحص الموجة 8 الخطوة 6 (تقرير `reports/wave-8.md`، ملاحظة «قائمة جزئياً»): `POST /api/market/v2/listing/:id/saved` (بتعيينه الصريح وتبديله الفارغ معاً — في `marketDetailV2.ts`، بينما توأمها DELETE كان محروساً من الموجة 6)، و`PUT /api/market/v2/my-location` (`marketFiltersV2.ts`)، و`POST .../contact` و`POST .../report` و`POST /safety/ack` و`POST .../reachability` (`marketContactV2.ts`). الحارس نفسه لا نسخة جديدة: الرد `403 admin_account_no_business` وسطر التدقيق `admin_business_action_denied` بالفعل ونمط المسار، بنفس صياغة الموجات 6 و7؛ الاستدعاء **قبل أي قراءة للجسم أو كتابة** — فحساب الإدارة لا يُنشئ له صف: لا حفظ، ولا موقع، ولا حدث تواصل، ولا بلاغ، ولا تأكيد، ولا طلب وصول (مثبت عدّ الصفوف صفر في كل جدول هدف).
- **الخطوة 2 — الحد المعدل لكتابات المستخدم المسجل في سوق v2** (ملاحظة SRV-06 من الفحص ذاته): حقل `marketWritesPerMinute` في `RateLimits` (`worker/ratelimit.ts`) بالافتراضي **60** بنمط `guestReadsPerMinute` نفسه، ودالة `identityBucketKey(identityId)` بجوار `ipBucketKey` بنمطها حرفياً — SHA-256 مقطوعاً 24 محرفاً فلا معرف خام في مفتاح `rate_counter` — ثم `minuteBucket("market-write", key, now)`؛ طُبّق `enforceRate` على **كل** كتابة سوق v2 لحساب مسجل (القائمة الكاملة في §3)، والرد عند التجاوز كما في القائم: `429 too_many_requests` مع `retryAfterMs`. الحارس **قبل** الحد بأمر الخطوة 2 (ومثبت أن رفض الإدارة لا ينشئ مفتاحاً أصلاً). المفتاح انضم لقائمة الإعداد الإداري `rate.limits` (بنمط ضيبه)، وسلوك `?? الافتراضي` في المُطبِّق يحصّن صف الإعدادات المخزن الأقدم من الحقل من تعليق السوق في 429.
- **لا ترحيل جديد ولا تغيير مالي ولا واجهات جديدة** — والقاعدة الحاكمة محفوظة: لا إعادة تسمية ولا نقل ملفات ولا تنظيف عام «أثناء العمل»؛ وكل ملف لمس بقي تحت سقف الراتشة (أكبرها `marketVendorV2.ts` ≈ 345 سطراً — شريط NORMAL).

## 2. جدول مسح كل مسارات الكتابة غير الإدارية في `worker/` (غير `/api/admin/*`)

المسح الكامل لكل POST/PUT/PATCH/DELETE المسجلة في العامل ما عدا نقاط `/api/admin/*` (المستثناة بأمر الخطوة 1 نفسه — وكلها خلف `requireAdmin`). **النتيجة: لا مسار تجاري بلا ملكية ولا حارس — لم يُضف حارس جديد بعد النقاط الست.**

| المسار | الحالة | لماذا |
| --- | --- | --- |
| POST `/api/market/v2/listing/:id/saved` | محروس بالحارس | **هذا الأمر** (saved_listing/mk_saved) — التوءم DELETE محروس من الموجة 6 |
| PUT `/api/market/v2/my-location` | محروس بالحارس | **هذا الأمر** (my_location/mk_user_location) |
| POST `/api/market/v2/listing/:id/contact` | محروس بالحارس | **هذا الأمر** (contact_vendor/mk_contact_event) |
| POST `/api/market/v2/listing/:id/report` | محروس بالحارس | **هذا الأمر** (listing_report/mk_report) |
| POST `/api/market/v2/safety/ack` | محروس بالحارس | **هذا الأمر** (safety_ack/mk_user_market_state) |
| POST `/api/market/v2/listing/:id/reachability` | محروس بالحارس | **هذا الأمر** (reachability/mk_reachability) |
| POST `/api/market/v2/listing/:id/view` | غير تجاري | نقطة عامة بلا جلسة خلف **حد الضيف القائم** (enforceGuestReadLimit بمفتاح IP مجزأ) — ليست كتابة لحساب مسجل فلا حد الكتابات (أمر الخطوة 2 نفسه) |
| DELETE `/api/market/v2/listing/:id/saved` | محروس بالحارس | الموجة 6 (saved_listing/mk_saved) |
| POST `/api/market/v2/vendor/profile` و`/vendor/listings` و`/vendor/listings/:id` و`.../media` و`.../submit` و`.../withdraw` (ست) | محروس بالحارس | الموجة 4 (vendor_profile/mk_vendor وlisting/mk_listing) |
| POST `.../confirm` و`.../republish` و`.../pause` و`.../restore` و`.../delete` و`.../quick-update` (ست) | محروس بالحارس | الموجة 5 (ownListingOrFail — listing/mk_listing) |
| POST `/api/market/v2/notifications/read` | محروس بالحارس | الموجة 6 (MK-27 — notifications_read/mk_notification) |
| POST `/api/market/v2/vendor/verification` | محروس بالحارس | الموجة 6 (vendor_verification/mk_vendor) |
| POST `/api/market/v2/vendor/install-invite` | محروس بالحارس | الموجة 6 (vendor_install_invite/mk_user_market_state) |
| POST `/api/workspaces` | محروس بالحارس | create_project (workspace.ts — أ.2.1 من الإدارة القديمة) |
| POST `/api/delivery-v2/projects` | محروس بالحارس | create_project (deliveryV2.ts) |
| POST `/api/delivery-v2/driver/step` و`/driver/submit` | محروس بالحارس | driver_application (deliveryV2Driver.ts) |
| POST `/api/delivery-v2/booking/send` | محروس بالحارس | delivery_booking (deliveryV2Booking.ts) |
| POST `/api/delivery-v2/bookings/:id/rating` | محروس بالحارس | delivery_rating (deliveryV2Rating.ts) |
| POST `/api/delivery-v2/driver/*` الباقية (accepting/prices/routes/routes/delete/routes/week/area/full-day/edit) و`driver/bookings/:id/*` التنفيذية و`object-rating` | مغلق بنيوياً | ملكية: كل صفوف السائق تُنشأ عبر step/submit المحروسين (requireDriverProfileId) — حساب الإدارة بلا ملف سائق أصلاً |
| POST `/api/delivery-v2/booking/profile|consent|analyze|modify` و`bookings/:id/price-approve|price-reject|cancel` و`directory/favorite` | مغلق بنيوياً | ملكية: resolveProject/activeProjectId — الإدارة بلا مشروع ونقطة الإنشاء الوحيدة محروسة بالحارس |
| POST `/api/delivery-v2/bookings/:id/` (no-show/arrived/not-arrived/problem/confirm/report) و`money/received` | مغلق بنيوياً | ملكية: طرف الحجز — الإدارة ليست طرفاً في أي حجز |
| POST `/api/delivery-v2/notifications/test` | غير تجاري | G-05: إشعار تجريبي ذاتي إلى صندوق المستدعي نفسه — لا جداول أعمال |
| POST `/api/driver/invitation/:code` | مغلق بنيوياً | OD22: الاستهلاك يمنح «السياق فقط» — لا تنشيط ولا عضوية ولا تخطي مراجعة؛ ومسار العمل الفعلي (تقديم السائق) محروس بنفسه |
| POST `/api/manage/link/start` و`/confirm` وDELETE `/api/manage/link` | مغلق بنيوياً | ملكية: سياق مساحة العمل المملوكة — الإدارة بلا مساحة ونقطة الإنشاء محروسة |
| POST `/api/manage-v2/*` كلها (setup/add-box/prior-balance/expense/owner-deposit/owner-withdrawal/transfer/collect/pay/write-off/correct/cancel-operation/products/archive/product-draft/sale-create/prepayment/deliver/sale-delivery-cost/cancel-sale/return/price-correction/undo-delivery/tracker-hide/tracker-add/sale-fields/merge-boxes/split-boxes/reconcile/absence-detect/reconcile-diff/project-name/sale-draft/deliver-context/collect-context) | مغلق بنيوياً | ملكية: requireProject — `project WHERE owner_account_id` للمستدعي وحده؛ الإدارة بلا مشروع (404) ونقطة الإنشاء محروسة |
| POST `/api/account/projects/:id/delete` و`/api/account/mange/reset` | مغلق بنيوياً | ملكية: مشروع الحساب وبياناته المالية — لا مشروع للإدارة |
| POST `/api/account/delete` | غير تجاري | دورة حياة الحساب الذاتية — لا صف أعمال يُنشأ |
| POST `/api/account/roles/supplier|driver/cancel-draft` و`/remove` (أربعة) | مغلق بنيوياً | نوع الحساب: أ.2.2 تمنع منح الإدارة دوراً تجارياً؛ لا مسودة مورد/سائق للحساب الإداري أصلاً (نقاط الإنشاء محروسة) |
| POST `/api/auth/signout` و`signout-all` وPOST/DELETE `/api/auth/push-subscriptions` | غير تجاري | إدارة جلسات وجهاز الحساب نفسه |
| POST `/api/notifications/read` | غير تجاري | تنبيهات الحساب نفسه |
| POST `/api/ask` | غير تجاري | سؤال نقي بلا تغيير حالة |
| POST `/api/ask/consent` و`/revoke` | غير تجاري | علم إذن ذاتي لحساب المستدعي |
| POST `/api/media` وDELETE `/api/media/:id` | غير تجاري | منشأة تخزين مملوكة (owner_identity_id للمستدعي) — لا صفوف أعمال؛ مستهلكو الأغراض كلٌّ يحرس تدفقه عنده |
| POST `/api/internal/delivery-v2/scheduled/run` | مغلق بنيوياً | بلا جلسة: حماية X-Scheduled-Token بمقارنة زمنية ثابتة — ليست كتابة لحساب مستخدم أصلاً |

## 3. جدول الحد المعدل المطبق (الخطوة 2)

| الكتابة | الحد المطبق |
| --- | --- |
| POST وDELETE `/api/market/v2/listing/:id/saved` | 60/دقيقة (مفتاح مجزأ `market-write:<sha-24>:<minute>`) |
| PUT `/api/market/v2/my-location` | 60/دقيقة |
| POST `/api/market/v2/listing/:id/contact` و`/report` و`/reachability` و`/safety/ack` | 60/دقيقة |
| POST `/api/market/v2/vendor/profile` و`/vendor/listings` و`/vendor/listings/:id` و`.../media` و`.../submit` و`.../withdraw` (نشر وتعديل المسودة وصورها) | 60/دقيقة |
| POST `.../confirm` و`.../republish` و`.../pause` و`.../restore` و`.../delete` و`.../quick-update` (إيقاف وحذف وتعديل إعلاناتي) | 60/دقيقة |
| POST `/api/market/v2/notifications/read` (إشعارات مقروءة) و`/vendor/verification` (توثيق) و`/vendor/install-invite` (دعوة الإضافة) | 60/دقيقة |
| POST `/api/market/v2/listing/:id/view` | **لا يطبق**: نقطة ضيف بلا جلسة خلف حد الضيف القائم — ليست كتابة لحساب مسجل (بأمر الخطوة 2 نفسه) |
| كل `/api/admin/market-v2/*` | **لا يطبق**: نقاط الإدارة — استثناء صريح في أمر الخطوة 2 |
| كل الكتابات خارج السوق (delivery-v2 وmanage-v2 والحساب والمصادقة والوسائط) | **لا يطبق**: نطاق الأمر «سوق v2» حصراً — ديليفري v2 تبقى بحدودها القائمة إن وجدت |

الحد قابل للضبط الإداري عبر `PUT /api/admin/settings/rate.limits` بالمفتاح `marketWritesPerMinute` (عدد صحيح 1–1,000,000 كضيبه `guestReadsPerMinute`).

## 4. الاختبارات

ملف جديد واحد: `worker/tests/market.securityfix.test.ts` (ثمانية فحوص على العامل الحقيقي):

- **الخطوة 1** — لكل نقطة من الست: حساب الإدارة ← `403 admin_account_no_business` + سطر تدقيق `admin_business_action_denied` بالفعل ونمط المسار، **وصفر صفوف جديدة** للإدارة في الجدول الهدف (mk_saved وmk_user_location وmk_contact_event وmk_report وmk_user_market_state وmk_reachability)؛ والمستخدم العادي كما كان تماماً: الحفظ idempotent وتعيينه وتبديله (صف واحد ثم يغادر)، والموقع وزوج المدينة/المنطقة و400 بحقلها، والتواصل بالرقم والقناة و400 للقناة الرديئة، والبلاغ 201/409/400، والنصيحة أول قراءة تبقى، والوصولية صف واحد في اليوم و400 بلا سبب.
- **الخطوة 2** — الطلب رقم 60 مسموح ورقم 61 في الدقيقة نفسها ← `429 too_many_requests` مع `retryAfterMs`؛ والدقيقة التالية تعود مسموحة (تدوير النافذة الحائطية على المفتاح المجزأ نفسه)؛ والمفتاح المخزن في `rate_counter` يطابق `market-write:<24-hex>:<minute>` **بلا أي معرف خام** لأي هوية (مطابقة بادئة SHA-256 المتوقعة حرفياً)، ورفض الإدارة لم ينشئ مفتاحاً (الحارس قبل الحد). والفحص يثبت معها أن `marketWritesPerMinute` صار مقبولاً في PUT الإعدادات الإداري.
- **تحديث موثق واحد لاختبار قائم**: حالة «البلاغ بلا حارس» في `adminConsole.step2.test.ts` كانت قد ثبّتت ملاحظة فحص الموجة 8 («فعل طرفي بلا حارس — الإدارة ترى 404 مثل المستخدم») — انقلبت فرضيتها بهذا الأمر: الإدارة ترى `403 admin_account_no_business` قبل البحث عن الإعلان المجهول، والمستخدم كما كان (404/400). التعليق في الاختبار يوثق النقل.

القيم المحلية الكاملة: جذر 751 واختبارات التطبيق 2287 بـ284 ملفاً كلها خضراء، والحراس 29/29، وtypecheck والتنسيق واللينت (صفر تحذيرات) وبناء الميزانية والأسطح (أسطح الحزمة كما في أساس الموجة 8 حرفياً — العامل لا يمس حزمة العميل) وknip صفر.

## 5. سجل CI

| الرأس | التشغيل | النتيجة |
| --- | --- | --- |
| `4386b24e`…`8cf6fbb9` (سبعة رؤوس دفعات الخطوتين 1–2) | 50660564440…50660858330 | ملغاة عند وصول الدفعة التالية — سلوك مجموعة التزامن في `ci.yml` الموثق (cancel-in-progress) |
| `3711db5c` | **50660904328** | **فشل** في خطوة «Verify domain and prototype» عند `format:check`: سطر حارس reachability الطويل في `marketContactV2.ts` |
| `ca7fe44d` | **50662526370** | **فشل** في الخطوة نفسها عند `format:check`: الملف السابق + `market.securityfix.test.ts` (أسطر طويلة) |
| `60729cd6` (إصلاح التنسيق — رأس الكود الختامي) | **50662713001** | **أخضر** — البوابة الكاملة (الحراس وtypecheck والتنسيق واللينت و751 جذرية و2287 تطبيقية والبناء والميزانية والأسطح وknip وoperations-control) |
| رأس الإغلاق (هذا التقرير + الصف 8.1) | يُسجل بعد الدفع | مستهدف: أخضر |

قيمة الفشل (بأمر الخطوة 4): الفشلان فشل تنسيق حرفي فقط — لا علاقة لهما بالسلوك؛ أُصلحا على نفس الـPR في `60729cd6` الذي أخضر كاملاً. سبب الجذر: بوابة الدفع (typecheck ← بناء العامل ← دمج ← دفع) لا تمرّر `format:check` (البناء والاختبارات الكاملة في المحطات) — سطران فقط عبرا؛ أُدرج التنسيق في بوابة الدفع لبقية الدفعات.

## 6. الترجع

- `git revert` للالتزامات الثمانية للإصلاح (من `4386b24e` إلى رأس الإغلاق) يعيد الشجرة كاملة — **لا ترحيل جديداً** ولا تغيير مخطط أصلاً (كل التغييرات كود حارس وحد معدل واختبارات ووثائق).
- صفوف `rate_counter` بمفاتيح `market-write` تنقضي ذاتياً بحد الاحتفاظ القائم (24 ساعة — SRV-06) فلا ينظف شيء يدوياً بعد الترجع.
- `marketWritesPerMinute` غائب من الإعدادات المخزنة يعيد الافتراضي 60 بنفسه؛ وحذف المفتاح من القائمة الإدارية يعود مع الترجع.
