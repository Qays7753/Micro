# مسودة الوكيل 2 — التوصيل (Delivery) — تدقيق التكامل من الألف إلى الياء

**الفرع:** `audit/system-integration` (رأس التحليل الحي أمامي؛ ملف المهمة يذكر الأساس `5b683e68` — كلاهما على الفرع نفسه والكود لم يتغير بينهما). **الوضع:** قراءة فقط، لا كود، لا git، لا شبكة. **كل دليل أدناه مسار:سطر تم التحقق منه مباشرة بالقراءة.**

القراءات الأولية نُفذت بالترتيب المطلوب: `docs/quality/security-exceptions.md` (سجل استثناءات تبعيات لا يمس التوصيل مباشرة)، `docs/quality/security-boundaries.md`، `docs/expansion/security-findings-status.md`، `docs/operations/current-state.md`، `docs/product-source-of-truth.md`، و`docs/00-document-index.md` بالبحث فيه عمّا يمس التوصيل (بنود 12C-1/12M/12O/12S/12N/24F/43C/21N و§243 و§525 — الكتالوج سلطة الاستشهاد). التقرير الأمني المصدر «Micro — تقرير التدقيق الأمني 2026-11-19» محفوظ خارج المستودع في ملفات المشروع الخاصة، والسجل الحي `docs/expansion/security-findings-status.md:5` هو مرجعي القابل للفحص هنا (حالة النتائج الثلاثين عند الرأس: 28 fixed-verified واثنتان مفتوحتان تقنياً — security-findings-status.md:17).

---

## 1. مفتاح `delivery_v2` — القرار والقيمة والسلوك عند الإغلاق

### 1.1 أين يقرأ في الخادم — نقطة القرار الواحدة

- **المصدر الوحيد لقيمة المفتاح:** `getSetting(db, "delivery_v2", false)` من جدول `network_settings` — `apps/prototype-web/worker/application/delivery/settings.ts:93` و`:137-139`، والافتراضي المغلق `DEFAULTS.enabled = false` عند `settings.ts:57-58` (تعليق الملف `settings.ts:10-13` يوثق «مغلق حتى 4ج»).
- **نقطة القرار الواحدة لكل مسارات v2:** `deliveryV2Access(db, email)` — `settings.ts:156-167`: المفتاح العام **أو** إيميل الحساب في قائمة سماح المختبِرين `delivery_v2_testers` (مقارنة غير حساسة لحالة الأحرف، الزائر بلا إيميل لا يدخل أبداً — `settings.ts:161-164`). لا نقطة قرار ثانية (تعليق `settings.ts:150-155`).
- **تطبيع قائمة المختبِرين:** `readTesterEmails` — `settings.ts:123-134` (نصوص صالحة فقط، صغيرة، بلا تكرار، حد 200).
- **إعدادات [اقتراح] كلها من هذه الوحدة وحدها** (بلا رقم ديليفري مكتوب في أي مكان آخر): `settings.ts:17-55` و`78-120`.
- **بوابات الفشل المغلق في الخادم:** `deliveryV2Gated` → 503 `delivery_v2_disabled` — `worker/api/deliveryV2.ts:39-47`؛ وكذلك `ownerGated` في `deliveryV2Booking.ts:102-109` و`deliveryV2Execution.ts:83-90` و`deliveryV2Rating.ts:41-48` و`deliveryV2Part4a.ts:52-59` و`driverGated` في `deliveryV2Driver.ts:61-68` و`deliveryV2Part4a.ts:62-70`. **وضع الزائر** (الدليل وملف السائق): `guestGated` — الجلسة اختيارية لكن المفتاح إلزامي — `deliveryV2Booking.ts:89-99` (الزائر بلا إيميل لا يدخل قائمة المختبِرين — `:92-95`).
- **مسارات الإدارة:** خلف نقطة فحص المدير الواحدة `requireAdmin` فقط **بلا** مفتاح ميزة المستخدمين (قرار أ.1/أ.9 — `deliveryV2Driver.ts:70-78`، `deliveryV2Booking.ts:111-118`، `deliveryV2Execution.ts:92-99`، `deliveryV2Part4a.ts:72-79`).

### 1.2 قراءة الحالة والتحكم الإداري

- **القراءة الصادقة:** `GET /api/delivery-v2/state` — `deliveryV2.ts:49-67` تُرجع `enabled` (حالة الحساب الفعالة) و`publicEnabled` (مفتاح المالك) و`accessSource` وكل الإعدادات؛ مسجّلة `authedRoute` **بلا بوابة مفتاح** — `deliveryV2.ts:149-155` (تعليق `:6-8` و`:150-151`: العميل يجب أن يرى المفتاح صادقاً والمفتاح مغلق). ملاحظة مهمة: القراءة تتطلب جلسة (انظر DLV-01 أدناه).
- **التحكم من داخل المنتج:** مفتاح `delivery_v2` و11 مفتاح إعدادات ديليفري داخل قائمة سماح الإدارة `ADMIN_SETTINGS_ALLOWLIST` — `worker/api/system.ts:126-153`؛ الكتابة `PUT /api/admin/settings/:key` تُديرها `putAdminSetting` — `system.ts:177-207` (مدير فقط `:182`، تحقق قيمة موحّد من `validateDeliveryV2SettingValue` — `settings.ts:171-208`، سبب إلزامي 3–300 وسجل قبل/بعد — `system.ts:188-205`).
- **شاشة الإدارة لقائمة المختبِرين:** `client/src/pages/admin/AdminSettingsPage.tsx:4-21` (مفتاح `delivery_v2_testers` يُحرَّر هنا فقط؛ `delivery_v2` نفسه يبقى false — هذه قائمة سماح خاصة بالمختبِرين).
- **قيمة المفتاح عند الرأس:** في الكود الافتراضي **مغلق** (`settings.ts:57-58`)، ولا هجرة تزرع قيمة في `network_settings` (تحقق: `migrations-pg/0001_init.sql:96` ينشئ الجدول فقط؛ 0021–0028 كلها بلا كتابة إعدادات). قيمة الإنتاج الفعلية في Neon «تحتاج تحققاً تشغيلياً من المنسق» (سجل العمليات يوثّق مغلق: `docs/delivery/reports/ops-log.md` OP-18 وOP-34 «المفتاح العام مغلق… غير موجود في الإعدادات»).

### 1.3 ماذا يرى المستخدم حين يكون المفتاح مغلقاً

- **العميل:** غلاف واحد أمام أي سطح v2 — `client/src/pages/delivery/DeliveryV2Gate.tsx:21-68`: مهلة 8 ثوانٍ (`:19,28`)؛ **مغلق** → `EmptyState` بعنوان «التوصيل الجديد غير مفعّل بعد» وزر «الرئيسية» يعود إلى `/` (`:53-66` — الجزء 4ب أزال رابط «التوصيل القائم» v1 فلا رابط إلى سطح مزال — تعليق `:59-60`)؛ **خطأ** → حالة خطأ صادقة وزر إعادة تحميل الصفحة (`:45-52`)؛ التحميل → لا شيء (`:44`). الاختبار: `DeliveryV2Gate.dom.test.tsx:38-57` (المغلق يعرض النص الصادق ولا يعرض الأبناء)، `:59-75` (المفتوح يعرض الأبناء)، `:77-89` (الفشل حالة خطأ).
- **كل أسطح v2 مغلّفة بالبوابة في الموجّه:** `client/src/app/MicroRouter.tsx:214-240` (`DeliveryV2GateLazyWrapped`) مطبقة على مسارات السائق والإدارة والحجز والمال — `:440-649`؛ ومسارات الزائر (الدليل/الملف/الرابط المشارك) مغلّفة مباشرة بلا جلسة — `:534-554`.
- **مدخل الشريط السفلي (مقعد دائم):** «التوصيل» يفتح `/v2/bookings` (حجوزاتي v2) — `client/src/app/navigation.ts:28-32`؛ مقعد v1 `/delivery` أُزيل وصار إحالة — `MicroRouter.tsx:420-432` (بيت التوصيل→حجوزاتي، المحرر→نموذج v2، سائقوني→الدليل، طابور المراجعة→وثائق الإدارة) و`/driver`→طلبات السائق — `:433-436`.
- **خدمة العميل:** `client/src/application/delivery/deliveryV2Service.ts:43-46` (قراءة الحالة) و`:98-101` (`isDeliveryV2Closed` يتعرف على `delivery_v2_disabled`) — عقد الباب: كل الكتابات عبر الخادم حصراً بلا تخزين محلي (`:2-10`).
- **الخادم مع المغلق:** كل مسارات الأعمال 503 `delivery_v2_disabled` (الأدلة في 1.1)؛ التوثيق الحي: مسارات v2 = 503 على الإنتاج (ops-log OP-20)، و`/api/delivery-v2/directory` للزائر 503 `feature_flag_closed` (ops-log OP-38).

---

## 2. رحلة التاجر (صاحب المشروع) بالأدلة

**الأسطح (العميل):** الدليل `DeliveryDirectoryPage.tsx`؛ الملف `DriverPublicProfilePage.tsx`؛ المنتقي `DriverPickerPage.tsx`؛ النموذج `BookingFormPage.tsx`؛ حجوزاتي `MyBookingsPage.tsx`؛ التفاصيل `BookingDetailPage.tsx`؛ المال `OwnerMoneyPage.tsx`؛ المشروع السريع `QuickProjectPages.tsx`؛ الإشعارات `DeliveryNotificationsPage.tsx`/`SetupPage`. **(الكل في `client/src/pages/delivery/`، مغلّف بالبوابة+الجلسة كما في §1.3).**

| الخطوة | الواجهة (العميل) | المسار (الخادم) | الجدول/الأعمدة |
|---|---|---|---|
| المشروع الموحد (0–2 هيكلياً) | `QuickProjectPages.tsx` / `DeliveryV2Gate` | `POST /api/delivery-v2/projects` — `deliveryV2.ts:80-111` (حارس الإدارة أ.2.1 `:85-90`؛ 409 للمشروع الثالث) | `network_project` بترتيب 1..2 وقيد فريد `migrations-pg/0021_delivery_v2_foundation.sql:47-59`؛ الحارس البنيوي في `application/delivery/projects.ts:72-109` |
| الدليل والفلترة | `/v2/directory` (زائر ممكن) | `GET api/delivery-v2/directory` — `deliveryV2Booking.ts:140-175` + `:672`؛ الفلاتر محققة `:145-161`؛ حد قراءة الضيف F-09 `:141-144` → `worker/ratelimit.ts:143-147` | الدليل = `driver_profile` approved+accepting فقط — `application/delivery/driverDirectory.ts:72-83` |
| ملف السائق العام | `/v2/directory/driver/:id` وللزائر الرابط الثابت `/d/:driverNo` | `GET .../directory/profile/:id` — `deliveryV2Booking.ts:200-209,674`؛ بالرقم `:177-198,673` | `driver_profile.driver_no` فريد — `0021:67-70`؛ الهاتف للمسجل غير-الذات فقط `driverDirectory.ts:430` (انظر PUBLIC-DRIVER-PROFILE) |
| المفضلون | القلب في الملف | `POST .../directory/favorite` — `deliveryV2Booking.ts:211-223,675` | `delivery_favorite_driver` بفهرس فريد (project,driver) — `0023_delivery_v2_booking.sql:78-89` |
| سياق الحجز (O-06/G-02) | `BookingFormPage.tsx:121-137` | `GET .../booking/context` — `deliveryV2Booking.ts:284-307` (مشروع+ملف+سائق+أول-حجز) | `delivery_project_profile` صف واحد/مشروع — `0023:120-131` |
| الموافقة 13.1 | ورقة G-02 — `BookingFormPage.tsx:570-581` | `POST .../booking/consent` — `deliveryV2Booking.ts:326-332,680` → `bookingDraft.ts:202-223` (النص الحرفي المسجل) | `booking_consent_at/text` — `0023:127-128` |
| المسودة والتحليل (O-05→O-07) | `BookingFormPage.tsx:185-204,586-614` | `POST .../booking/analyze` — `deliveryV2Booking.ts:334-347,681` → `bookingDraft.ts:286-314` (الأجرة المطابقة والناقص والموافقة) | `payload_json` على الحجز — `0021:80` |
| الإرسال idempotent | زر «أرسل الطلب» | `POST .../booking/send` — `deliveryV2Booking.ts:349-386,682` → `bookingDraft.ts:394-534` | `delivery_booking` + `draft_key` فريد جزئي — `0021:72-115` و`0023:115-118`؛ إعادة المحاولة بنفس المفتاح تعيد الحجز نفسه `bookingDraft.ts:405-412,493-502` |
| التعديل قبل الرد (ص1) | وضع تعديل — `BookingFormPage.tsx:44-50,200-203` | `POST .../booking/modify` — `deliveryV2Booking.ts:388-405,683` → `bookingDraft.ts:586` | `modified_at` — `0023:64` |
| حجوزاتي وقراراتها | `/v2/bookings` | `GET .../bookings` — `deliveryV2Booking.ts:409-421,685` → `bookingViews.ts:231-239` (بانتظار قرارك/القادمة/المنتهية) | `idx_delivery_booking_project_status` — `0023:75-76` |
| تفاصيل الحجز | `/v2/bookings/:id` | `GET .../bookings/:id` — `deliveryV2Booking.ts:423-475,686`؛ الناظر: المالك أو سائقه المعيّن فقط، وغيرهما 404 واحدة (R-24) مع تدقيق `delivery_scoped_read` (`:439-454`) و`delivery_booking_read` denied (`:456-470`) | قراءة فقط |
| قرار السعر (ر-ص2) | أوراق O-11.1 | `POST .../price-approve`/`price-reject` — `deliveryV2Booking.ts:477-511,687-688` | `price_decided_at` — `0023:67` |
| الإلغاء | «⋯» | `POST .../bookings/:id/cancel` — `deliveryV2Booking.ts:513-541,689` (قبل الرد أو بعد التأكيد بمفتاح سبب 11.2 `:516-527`) | `status`→cancelled |
| اقتراح التغيير G-08 | ورقة الاقتراح — `BookingDetailPage.tsx:765+` | `POST .../bookings/:id/proposal` و`/proposal-answer` — `deliveryV2Part4a.ts:82-132,306-307` → `proposals.ts:126-162` (الأطراف فقط 403 `not_a_booking_party` عند `:144`) و`:282-296` (`not_the_responder` عند `:296`) | `delivery_proposal` — `0026_delivery_v2_part4a.sql` |
| المال لدى السائقين O-15 | `/v2/money(/:id)` | `GET .../money/balances(/:driverProfileId)` و`POST .../money/received` — `deliveryV2Execution.ts:312-340,542-544`؛ سطر المعاينة `:343-377` (الطرفان فقط، غيرهما 404) | أعمدة cod_* — `0024_delivery_v2_execution.sql:65-70` |
| إيقاف/إعادة حجز المشروع (ر-أ7) | لافتة O-16 في الدليل والحجوزات | `POST api/admin/delivery-v2/projects/:id/suspend` و`/restore` — `deliveryV2Booking.ts:617-668,697-698` | `delivery_suspended_reason/at` — `0023:91-92`؛ الإرسال محجوز أثناء الإيقاف `bookingDraft.ts:427-429` |
| طلب طريق O-03 | زر في الدليل | `POST .../route-request` — `deliveryV2Part4a.ts:178-204,311` → `driverDirectory.ts:486-522` (نافذة 7 أيام + إخطار الإدارة) | `delivery_route_request` — `0023:94-106` |
| منتقي «من يوصّل الطلب؟» O-14 | من متتبع مانج — `manage/TrackerPage.tsx:111-122` | `GET .../driver-picker` — `deliveryV2Part4a.ts:206-216,312` | قراءة المفضلين/الأحدث |

**المال صادق:** كل مبالغ التوصيل نصوص وحدات دنيا (TEXT minor) بثلاث منازل بلا تقريب — `client/src/components/delivery/Money.tsx:2-14,65` («هذا بيت ديليفري وحده: لا علاقة له بمانج»).

---

## 3. رحلة السائق بالأدلة

**الأسطح:** اختيار الدور `DriverChooseRolePage`؛ التقديم `DriverApplyIntroPage`/`DriverApplicationPage`؛ الحالة `DriverStatusPage`؛ الترحيب `DriverWelcomePage`؛ الملف `DriverProfilePage`؛ الأسعار `DriverPricesPage`؛ الخطوط `DriverRoutePage`؛ التعديل `DriverEditInfoPage`؛ الطلبات `DriverRequestsPages` (قائمة+تفاصيل+عملي)؛ السجل `DriverLogPage`. **(الكل خلف الجلسة والمفتاح — `MicroRouter.tsx:445-481,582-598`.)**

| الخطوة | الواجهة | المسار (الخادم) | الجدول/الأعمدة |
|---|---|---|---|
| التقديم بثماني خطوات (D-02، قرار 11: كل خطوة تُحفظ) | `DriverApplicationPage.tsx:1-14` (804 أسطر؛ دينار↔ثوانٍ بلا عائمة `:33-51`؛ خرائط أخطاء الخادم `:60-80`) | `POST .../driver/step` — `deliveryV2Driver.ts:105-128,435` (حارس الإدارة أ.2.1 `:101-111`)؛ `POST .../driver/submit` — `:130-154,436` → `driverApplication.ts` | `driver_profile.v2_draft_json`؛ **رقم السائق عند حفظ الخطوة 1** (`driverValidation.ts:9-12` عبر `identifiers.ts`)؛ تسلسل يبدأ 1000 — `0021:64` |
| التحقق الخادمي من الحقول | — | `application/delivery/driverValidation.ts:173-269` (اسم كلمتان بحروف عربية `:177-184`؛ هاتف 9627XXXXXXXX `:186-192`؛ رقم وطني 10 أرقام `:194-200`؛ لوحة `:202-208`؛ محافظات مغلقة `:210-216`؛ سعر بسقف الإعدادات `:241-251`؛ أيام الخط `:261-269`؛ ملكية الوسائط `:271-288`) | قوائم مغلقة: مركبات/أيام/فئات وثائق/حالات — `:39-69`؛ المحافظات ال12 الوحيدة الحية — `:71-90` |
| كشف التكرار عند التقديم (يُكتشف لا يُرفض تلقائياً) | يظهر للإدارة | `driverValidation.ts:14-15` (القاعدة) | `delivery_driver_event` الدائم — `0021:142-153` |
| قراءة الحالة الواحدة (D-01/D-03/D-13) | الحالة/الملف | `GET .../driver` — `deliveryV2Driver.ts:94-98,434` → `driverStateViews.ts:290-325`؛ **متطلب الملف المقبول**: `requireDriverProfileId` يرفض غير المقبول 403 — `:290-296` | `driver_profile.status` |
| الأسعار/الخطوط/المنطقة/اليوم الكامل/الاستقبال (D-13/D-14/D-15) | صفحات الملف | `deliveryV2Driver.ts:156-205,437-444` → `driverSelfService.ts` (زوج الأسعار اتجاهياً `driverValidation.ts:233-237`) | `driver_route_price`/`driver_route`/`driver_profile_change` — `0022_delivery_v2_driver.sql:75,95,110` |
| تعديل الملف للمراجعة (D-16) | `DriverEditInfoPage` | `POST .../driver/edit` — `deliveryV2Driver.ts:207-223,444` | `driver_profile_change` — `0022` |
| الطلبات وردّها (D-05/D-06/D-08) | `DriverRequestsPages` | `GET .../driver/requests(/:bookingId)` و`approve`/`apologize` — `deliveryV2Booking.ts:545-607,691-694` → `bookingRespond.ts` | `delivery_booking.status` + `driver_responded_at`/`apology_reason` — `0023:62-63` |
| «وافق على الكل» D-07 | ورقة واحدة | `POST .../driver/requests/approve-all` — `deliveryV2Part4a.ts:135-175,309` (وقت جلب واحد وكل طلب بسعره) | تحديث دفعات |
| أوراق التنفيذ الأربع + الاعتراض + تسليم المال + إلغاء السائق (D-10/D-09) | `DriverRequestsPages.tsx:76-92` (أوراق pickup/deliver/fail/return/cancel) | `POST .../driver/bookings/:id/{pickup,deliver,fail,return,object-no-show,hand-over-money,cancel}` — `deliveryV2Execution.ts:130-220,526-532`؛ **وقت الجهاز G-07 يركب الجسم** (`occurredAt` — `:132-138` وغيرها) | `pickup_recorded_at/delivered_at/failed_at/returned_at` — `0024:60-64` |
| طابور انقطاع الشبكة (G-07) | الخدمة | طابور خارجي في العميل يخزن بوقت الضغط ويرسل وحده عند العودة، والرفض 4xx يُصفّي الإدخال — `client/src/application/delivery/deliveryExecutionV2Service.outbox.test.ts:1-6,46-60` | تخزين محلي للطابور فقط |
| «سجلّي» D-11 | `DriverLogPage` | `GET .../driver/log` — `deliveryV2Rating.ts:86-94,118` (ثلاثة تبويبات وفترات الأجور) | `delivery_rating` — `0025_delivery_v2_rating.sql` |
| التقييم (O-12) والاعتراض (D-12) | ورقة التقييم في `BookingDetailPage.tsx:734+` | `POST .../bookings/:id/rating` — `deliveryV2Rating.ts:52-83,117` (نجوم 1-5 + سبب إلزامي للنجتين؛ حارس الإدارة أ.2.1 `:53-62`)؛ الاعتراض بنافذة 7 أيام `:97-114,119` | `rating_window_until` — `0021:110` |
| الإشعارات | صندوق G-03 | إشعارات dv2 من الطرفين/الإدارة — أنواع مغلقة `worker/audit.ts:75-133` (52 نوعاً) عبر `notifyDeliveryV2` — `application/delivery/notifications.ts:99-117` (مفتاح idempotency — ON CONFLICT DO NOTHING) | `network_notification` (صندوق G-03 مشترك بجدول واحد) |

**قواعد التذكير/الانتهاء المجدولة (النبضة):** السجل `scheduledTask.ts:57-106` (11 قاعدة بمصادر مواصفاتها): انتهاء بلا رد عند بداية الوصول (`:123-172`)، تذكير «لم يرد» 24 ساعة قبل الأقرب (`:175-210`)، تثبيت «لم يحضر» بعد 48 ساعة (`:68-70`)، الإغلاق التلقائي بعد «وصل»+24 ساعة (`:72-74`)، «مؤكد بلا حركة» (`:80-82`)، «عالق→لدى الإدارة» (`:84-87`)، تذكيرات السائق الثلاثة (`:88-100`)، تذكير التقييم (`:101-105`) — والتنفيذ في `executionTaskRules.ts` + `rating.ts` + `proposals.ts` (سقوط اقتراحات أجرة الإرجاع — `scheduledTask.ts:223-224`). الحجوزات/أحداث السائق الدائمة **لا تُحذف أبداً** — مشغّلات صف تمنع UPDATE/DELETE — `0021:155-170`.

---

## 4. جهات الإدارة بالأدلة

**الأسطح (الكل تحت `/admin/delivery` داخل `AdminShell` — `client/src/components/layout/AdminShell.tsx:73-78`؛ الإحالات من `v2/admin/*` عبر `adminLegacyRoute` — `MicroRouter.tsx:483-649`):**

| الجهة | الشاشة | المسار | التطبيق |
|---|---|---|---|
| «بانتظارك» الموحّد | `/admin` | `GET api/admin/awaiting` — `worker/routes.ts:379-384` | `adminAwaiting.ts` |
| طابور المهام A-01 | `AdminDeliveryPage` | `GET api/admin/delivery-v2/queue` — `deliveryV2Driver.ts:227-233,447` | `driverAdminReview.readAdminQueue` (بإعدادات تحذير انتهاء الوثائق) |
| الموافقات A-02/A-03/A-04 | `AdminDriverRequestsPage`/`AdminDriverReviewPage` | `GET .../applications(/:id)` و`POST .../accept` و`/reject` — `deliveryV2Driver.ts:235-287,448-451` | `driverAdminReview.ts`؛ **فصل الواجبات AUTHZ-02** `:340-354` (وقبول وثائق بتاريخ انتهاء إلزامي — `security.hardening.test.ts:80-121`) |
| حسم التعديلات A-04 | `AdminProfileChangePage` | `GET/POST .../changes/:id/{accept,reject}` — `deliveryV2Driver.ts:289-331,452-454` | `driverAdminReview.ts` (السبب الإلزامي في السجل الدائم أ.7) |
| السائقون A-05/A-06/A-07/A-16 | `AdminDriversPage`/`AdminDriverLogPage`/`AdminSuspendDriverPage` | `.../drivers(/:id)` و`/suspend(-impact)` و`/reactivate` و`/warn` — `deliveryV2Driver.ts:333-423,455-460` | `driverAdminDrivers.ts` (أثر الإيقاف يعرض قبل التنفيذ) |
| البحث A-14 | شريط اللوحة | `GET .../search` — `deliveryV2Driver.ts:425-430,461` | `driverAdminDrivers.adminSearch` |
| الطابور والقرار A-08/A-09/A-10 | `AdminDeliveryCasesPage`/`AdminCaseDetailPage` | `GET/POST .../cases(/:caseId)(/close)` و`/no-show-decision` — `deliveryV2Execution.ts:381-451,546-549` | `adminCases.ts` (رأى الحالة يكشف أطرافها وهواتفها وحمولة الحجز `:207-289` — موضع MD-02) |
| إغلاق الحجز إدارياً | ورقة A-09 | `POST .../bookings/:bookingId/close` — `deliveryV2Execution.ts:453-478,550` (نتيجة مكتمل/لم يكتمل + «على من يُحتسب» + ملاحظة إلزامية أ.7) | `adminCountedOn` — `0024:77-79` |
| التنبيه A-16 | «نبّه» | `POST .../notify` — `deliveryV2Execution.ts:480-517,551` | `adminNotifyDriver/Project` |
| الإشارات المتكررة A-11 | `AdminFlagsPage` | `GET .../flags` و`POST .../flags/ignore` — `deliveryV2Part4a.ts:250-290,315-316` | `delivery_flag` — `0024:124-143` (عتبة قابلة للضبط — `settings.ts:44-47`) |
| الوثائق A-12 | `AdminDocumentsPage` | `GET .../documents` — `deliveryV2Part4a.ts:292-296,317` | `driver_evidence` |
| طلبات الطرق A-13 | `AdminRouteRequestsPage` | `GET .../route-requests` — `deliveryV2Part4a.ts:298-302,318` | `delivery_route_request` |
| قرار اعتراض التقييم A-10 | داخل الحالة | `POST .../cases/:caseId/rating-decision` — `deliveryV2Part4a.ts:221-248,314` | `delivery_rating.objection_removed` |
| دعوات السائقين (A-17 القائم بلا تغيير) | `AdminRouteRequestsPage` | `api/admin/driver-invitations*` و`api/driver/invitation/:code` — `worker/routes.delivery.ts:29-52` (تمنح السياق فقط، لا تفعيل ولا تجاوز مراجعة — `:13-18`) | `driver_invitation` (أبقته 0027) |
| تشغيل النبضة يدوياً | زر إداري | `POST api/admin/delivery-v2/scheduled/run` — `deliveryV2.ts:140-147,171-177` (ليس خلف المفتاح — أداة عمليات) | نفس `runDeliveryScheduledTick` |
| سجل القرارات | `/admin/audit` | `registerAdminAuditRoutes` — `routes.ts:424` | `network_audit_event` |

**كل قرار إداري يكتب سجلاً دائماً ويخطر الطرف** (عقد «كل قرار يصل إلى طرف آخر فيه نص إلزامي ولا يُحذف» — `driverValidation.ts:16-18` و`driverEvent` `:355-372`؛ إخطار كل مدراء نشطين `:374-399`).

---

## 5. نتائج الأمن المرتبطة بالتوصيل — التحقق الفعلي عند الرأس

المرجع الحي: `docs/expansion/security-findings-status.md` (28 fixed-verified و2 مفتوحتين تقنياً — `:17`؛ والقاعدة: لا انتقال لـfixed-verified إلا بدليل مربوط — `:56-58`). تحققت من الكود مباشرة (لا ادعاء):

| النتيجة | الحالة المسجلة | التحقق الفعلي من الكود عند الرأس |
|---|---|---|
| **AUTHZ-01** (قرار تغيير الاتفاق للأطراف فقط) | fixed-verified — security-findings-status.md:22 | **مثبت على v2:** `proposals.ts:144` (403 `not_a_booking_party` على إنشاء الاقتراح لغير طرف) و`:296` (403 `not_the_responder` على الرد لغير الطرف المقابل)؛ اختبار مباشر: `worker/tests/security.hardening.test.ts:123-172` (الإدارة غير-الطرف تُرفض 403، والسائق الطرف يجيب 200). مسار v1 القديم حُذف في 4ب |
| **AUTHZ-02** (الأدمن لا يراجع سجله) | fixed-verified — :23 | **مثبت داخل قرار v2 نفسه:** `driverAdminReview.ts:348-354` (403 `self_review_forbidden` في القبول) و`:450` (في الرفض)؛ اختبار: `security.hardening.test.ts:80-121` (403 والحالة تبقى submitted) |
| **AUTHZ-04** (إنشاء طلب التوصيل يتطلب المالك الفعال) | fixed-verified — :41 | **v2 يقيّد بالمالك نفسه هيكلياً:** `projects.ts:117-131` (`findOwnProject`: مشروع غير مالكك = 404 واحدة، نمط R-24) وكل المسارات تمر بها؛ اختبار v2: `worker/tests/openFindings.security.test.ts:122-144` (عضو فعال غير مالك → 404 وعدم إنشاء أي صف؛ `:146-186` المالك يمر 201) — التعليق `:124-127` يوثق الانتقال من 403 workspace_role_forbidden (v1 المحذوف) إلى قيد المالك البنيوي |
| **AUTHZ-05** (بُعد الدور مفروض خادمياً في سياق صريح) | fixed-verified — :40 | **في التوصيل تحقق بهدف v2:** غير المالك لا يصل لأي مسار أصلاً (`findOwnProject` 404) — نفس الاختبار أعلاه؛ إضافة حارس الإدارة الموحد `refuseAdminBusinessAction` — `worker/auth/admin.ts:52-72` (403 `admin_account_no_business` موثّق بـaudit denied) مطبق على إنشاء مشروع `deliveryV2.ts:85-90` وإرسال الحجز `deliveryV2Booking.ts:351-356` وخطوات/تقديم السائق `deliveryV2Driver.ts:105-111,132-138` والتقييم `deliveryV2Rating.ts:53-62`. جانب السوق انتقل مع الموجة 8 (`openFindings.security.test.ts:189-193`) |
| **MD-01** (موافقة بيانات المستلم بتحكم ونطاق) | fixed-verified — :24 | آلية v1 (`recipient_data_consent`) أُسقطت عمداً في 4ب — `0027:26` («البيانات تصل مع الطلب» بموجب م.2). **بديل v2:** بيانات صاحب المشروع والمستلم تركب حمولة الحجز (`bookingDraft.ts:451-456`)، وقراءة السائق المعيّن تُدقّق بوسم نطاق بلا نسخة محتوى (`deliveryV2Booking.ts:439-454` — عقد 22 §4)، وغير الأطراف 404 مع تدقيق denied (`:456-470`). **لكن:** إعداد `disclosure.recipient` (بوابة EX-O14) بقي قابلاً للضبط إدارياً **بلا أي مستهلك** — انظر DLV-04 |
| **MD-02** (الإدارة تقرأ بيانات المستلم عبر حالة مفتوحة فقط) | fixed-verified — :25 | البديل v2: طابور `delivery_admin_case` (`0024:98-115`) يفتح فقط عبر بلاغ/مشكلة/تعذر/عالق/اعتراض من طرف (`deliveryV2Execution.ts:283-308` — `fileReport`)، وقراءة الإدارة للحالة تكشف البيانات (`adminCases.ts:207-289`)؛ لا مسار آخر لغير الأطراف (404 أعلاه) |
| **MD-03** | fixed-verified — :28 | مسار v1 لم يُمس ثم حُذف مع 4ب؛ نظيره الحي في v2 هو تسوية المبلغ O-15 (`executionMoney.ts`) وقرار «لم يحضر» (`deliveryV2Execution.ts:426-451`) |
| **MD-04/MD-05** | fixed-verified — :31-32 | نظائرها الحية: بلاغ «لم يحضر» على الحجز نفسه (`0024:108-111` + قاعدة التثبيت `scheduledTask.ts:68-70`)، وقيد «بيان واحد معلق/زوج/يوم» سقط مع جدول v1 (`0027:65`) واستُبدل بتسوية O-15 |
| **PUBLIC-DRIVER-PROFILE** (صفحة السائق قائمة سماح بلا هاتف للضيف) | fixed-verified — :39 | **مثبت خادمياً في v2:** `driverDirectory.ts:430` — الهاتف يُرجع فقط للمسجل غير السائق نفسه، الضيف/null دائماً؛ وقائمة الدليل بلا حقول اتصال أصلاً؛ اختبار: `security.hardening.test.ts:270-302` (الضيف عبر `/d/{driverNo}`: `profile.phone` null، وبطاقات الدليل بلا phone/terms) |

**نتائج جديدة من هذا التدقيق** مصنّفة كاملة في جدول §7 (DLV-01..DLV-10) — لا شيء منها اكتشاف استغلال مغلق بادعاء؛ كلها فجوات تكامل/تكامل تشغيلي موثقة بالدليل.

---

## 6. تكامل التوصيل مع كل مكون

| المكون | القائم بدليل | الناقص بماذا / غير مطلوب |
|---|---|---|
| **مانج (السوق المحلي/المالي)** | جولة O-14 من متتبع مانج: زر «احجز توصيلاً» على كل طلب متتبع — `TrackerPage.tsx:111-122` + `:264,297,330`؛ يعبر الاسم والعنوان فقط **بلا أي مبلغ** (0.6/O-14 — `DriverPickerPage.tsx:5-7`)؛ تعبئة O-05 بالمستلم والعنوان — `BookingFormPage.tsx:52-54,128-134` وشعار «من طلب مانج» `:282-286`؛ عزل مالي كامل: مال التوصيل نصوص وحدات دنيا في جداوله بلا أي حدث مانج (`Money.tsx:13-14`)؛ «ابدأ من جديد» الخادمي مانجي محض لا يمس التوصيل (part-4c §3 — `docs/delivery/reports/part-4c.md:28`) | **ناقص:** وصلة O-14 تُسقط `project` → النموذج يفشل (DLV-02)؛ توحيد المشروع مع مانج-في₂ (خيار ج) قرار مؤجل بتصميم — `projects.ts:5-11` |
| **الإدارة (اللوحة)** | كل أسطح §4 داخل `/admin/delivery` + «بانتظارك» + البحث + سجل القرارات؛ الإدارة تمر بلا مفتاح ميزة المستخدمين (أ.9) لكن كل فعل تجاري محجوز عنها (أ.2.1) | **ناقص:** لا مدخل ظاهر للوحة من قشرة المستخدم (DLV-06)؛ مفتاح إيقاف `delivery.enabled` بلا مستهلك (DLV-03) |
| **اسأل Micro** | الجلسة الواحدة تحمل حالة السائق (`driverOpenTasks` — `worker/api/auth.ts:68-79`) تستهلكها ملخصات الصلاحيات في اسأل (`client/src/AskMicro.noFinancialDraft.dom.test.tsx:68`)؛ مدخل بوابة السائق من قائمة «مايكرو» في الترويسة — `AppHeader.tsx:120-127` | تكامل غير مباشر فقط — **غير مطلوب** أكثر من ذلك (اسأل بلا مزود عامل: `ASK_PROVIDER_CONFIGURED=false` — current-state.md:22) |
| **المنصة (الجلسة/الوسائط/النبضة/النشر)** | جلسة قشرية واحدة تُظهر مدخل بوابة السائق لحامل الدور — `MicroAppShell.tsx:73` + `useNetworkSession`؛ الوسائط (R2) بأغراض `driver_photo`/`driver_evidence` بملكية محققة — `driverValidation.ts:271-288`؛ النبضة المجدولة: معالج `scheduled` بالعامل — `worker/index.ts:101-113`، وعامل مستقل كل 10 دقائق يدق الباب الداخلي بمِسرّ بزمن ثابت — `scheduled-worker/src/index.ts:35-58` + `scheduled-worker/wrangler.toml:8-9` + `worker/api/scheduledRun.ts:46-92`؛ الإشعارات best-effort مع VAPID (`attemptWebPush` — `deliveryV2.ts:113-138`) | النشر/الأسرار/الـCron خطوات منسق — انظر §10 |
| **الهوية (Google/الأدوار/الحساب)** | التقديم خلف جلسة Google؛ دورة الدور: إلغاء مسودة فوري، إزالة الدور المفعّل، «السائق لا يُزال دوره وعنده حجز جارٍ» — `worker/api/accountRoles.ts:197-245` (409 `ongoing_booking_present`) و`:118-150` (مسودة السائق تُمسح وحدها)؛ حذف الحساب 4ج: حجز جارٍ (بأي وجه) يمنع الحذف — `accountDelete.ts:110-126`، مشاريع مقبورة وملف السائق removed — `:187-232`، الخاص يُحذف — `:282-298`؛ القناع «مستخدم سابق» للطرف المقابل — `bookingViews.ts:125-128` (وجه المالك) و`:537-568` (وجه السائق بقراءة قبري workspace+network_project معاً)؛ هجرة القبر 0028 — `0028:23-33` | **قائم كامل** |
| **السوق (الشبكة)** | هوية وجلسة مشتركتان؛ قائمة المحافظات ال12 صارت ملك التوصيل (المستهلك الحي الوحيد بعد حذف السوق القديم) — `driverValidation.ts:71-90`؛ صندوقا إشعارات منفصلان (`network_notification` للتوصيل مقابل `mk_notification` للسوق — `domain/marketNotification.ts:35-48`) فلا اختلاط | **غير مطلوب:** لا روابط بين إعلانات السوق والتوصيل (قرار نطاق)؛ ملاحظة تعادل مفاتيح الإيقاف (DLV-03) |

---

## 7. جدول النتائج المحلية `DLV-01…DLV-10` (بلا حذف)

| المعرف | العنوان | الخطورة | الموضع (ملف:سطر) | الدليل | الأثر على المستخدم | التوصية | التصنيف |
|---|---|---|---|---|---|---|---|
| **DLV-01** | بوابة العميل تقرأ حالة المفتاح بمسار يتطلب جلسة: أسطح الزائر (V-01/V-02/ر-ز1) تسقط في حالة خطأ | **عالية** | `worker/api/deliveryV2.ts:152-155` (المسار خلف `authedRoute`) + `client/src/pages/delivery/DeliveryV2Gate.tsx:29-35` (كل خطأ→error) + `MicroRouter.tsx:534-554` (مسارات الزائر بلا جلسة) + `worker/routes.ts:81-90` (الضيف=401) + `apiClient.ts:78-80` | الضيف على `/v2/directory` أو `/d/{driverNo}` (الرابط المشارك «عام للزائر مباشرة» — MicroRouter.tsx:549): جلب الحالة يرجع 401 → البوابة تعرض حالة «تعذر…» بدل الحالة الصادقة المغلقة (واليوم) أو الدليل/الملف العام (بعد فتح المفتاح). الخادم نفسه يدعم الزائر (`guestGated` — deliveryV2Booking.ts:89-99؛ والعمليات وثّقت الزائر يصل 503 feature_flag_closed على API الدليل — ops-log OP-38) لكن العميل لا يبلغه أبداً | الزائر (غير المسجل) يرى صفحة خطأ بدل الدليل العام/ملف السائق المشارك عند فتح المفتاح — كسر صريح لمتطلب المواصفة ر-ز1/V-01/V-02 | اجعل قراءة الحالة session-optional (نمط guestGated نفسه) أو خصّص 401 في البوابة ليُعرض «مغلق/دليل الزائر» | **قبل الإطلاق** (قبل فتح المفتاح للجميع) |
| **DLV-02** | وصلة O-14 من طلبات مانج تُسقط `project` → نموذج الحجز (O-05) يفشل في سياقه ويقفز لشاشة مراجعة فارغة | **عالية** | `client/src/pages/delivery/DriverPickerPage.tsx:64-68` (التنقل بلا `&project=`) + `BookingFormPage.tsx:43,121,136` (projectId فارغ→فشل السياق→phase error) + `deliveryV2Booking.ts:287-288` (projectId فارغ=400) + `BookingFormPage.tsx:277,586-614` (phase error يرسم شاشة O-07 فارغة) | الاختبار نفسه يثبت العنوان بلا مشروع: `DriverPickerPage.dom.test.tsx:65`؛ كل المداخل الأخرى تمرر المشروع (`DriverPublicProfilePage.tsx:121`, `QuickProjectPages.tsx:32`, `BookingDetailPage.tsx:294,787`) | المستخدم من متتبع مانج يختار سائقاً فَيرى فوراً شاشة «راجع الطلب» ببيانات فارغة وإرسال يرفض (400 projectId) — جولة مانج→التوصيل الوحيدة مكسورة | مرّر `projects[0].id` (الصفحة أصلاً تحمّله — DriverPickerPage.tsx:31-38) في رابط التنقل | **قبل الإطلاق** |
| **DLV-03** | مفتاح الإيقاف العام `delivery.enabled` (F-25) قابل للضبط إدارياً ولا يستهلكه أي مسار توصيل | **متوسطة** | `worker/api/system.ts:107-112` (ضمن قائمة السماح) + `worker/db/db.ts:186-189` (`isGlobalModuleEnabled`) + صفر استدعاء `moduleGated("delivery")` في worker/ (تحقق grep: كل استعمالات moduleGated على "market" — routes.market.v2.ts:149..275) | `moduleGated` معرف لـ"market"/"delivery" — `routes.ts:109-121` — لكن السوق وحده ملفوف به؛ لو ضبط مدير `delivery.enabled=disabled` لن يتوقف أي مسار توصيل (بينما فحص DLV-01 الحالي 503 delivery_v2_disabled مستقل عنه) | أداة استرداد حادث موثقة (F-25/EX-D19) لا تعمل للتوصيل: الإدارة تظن أنها أوقفت الوحدة والكتابات تستمر | لفّ كتابات أعمال التوصيل بـ`moduleGated("delivery", …)` كنظيرتها السوقية، أو أزل المفتاح من قائمة السماح حتى يُلف | **قبل الإطلاق** (أو إزالة المفتاح الميت) |
| **DLV-04** | إعداد `disclosure.recipient` (بوابة EX-O14) ميت: بلا أي مستهلك بعد 4ب | **متوسطة** | `worker/db/db.ts:156-170` (`getDisclosureSettings` — صفر مستهلكين بgrep) + `worker/api/system.ts:59-64` (قابل للضبط إدارياً) | v1 الذي كان يستهلكه حُذف في 4ب؛ v2 يسلّم بيانات المستلم مع الحجز بلا شرط (م.2) — قرار منتج مقصود — لكن الإدارة تستطيع ضبط القيمة (blocked/allowed_after_acceptation) بلا أي أثر، وسجل القرار يقول «blocked افتراضياً حتى قرار قانوني» (system.ts:54-56) | وهم تحكم إداري في الخصوصية؛ إدارة قانونية قد تضنّ أن الإفصاح محجوب | إما حذف المفتاح من قائمة السماح (توثيق أن v2 أسقط البوابة بم.2) أو فرضها فعلياً في وجه السائق | **بعد الإطلاق الأول** |
| **DLV-05** | لا حدود معدل (rate limits) على كتابات التوصيل للمستخدم الموثق | **متوسطة** | كل كتابات v2 (`booking/send`, `driver/step`, `driver/submit`, `proposals`, `ratings`, `favorite`, `route-request`) بلا أي `enforceRate` — تحقق grep: حد وحيد في التوصيل هو قراءة الضيف (`deliveryV2Booking.ts:141-144` → `ratelimit.ts:143-147`)؛ السوق لديه `enforceMarketWriteLimit` — `ratelimit.ts:156-161` | مستخدم موثق واحد يستطيع سبام إرسال الحجوزات/الخطوات/الاقتراحات/التقييمات بلا كبح (القيد البنيوي الوحيد: مشروعان، سقف أجرة، مشروعات مرة) | إجهاد قاعدة وضجيج إشعارات للطرف الآخر والإدارة (كل إرسال يخطر) | أضف حد كتابات لكل هوية (نمط marketWritesPerMinute) على المسارات المُنشئة | **قبل الإطلاق** |
| **DLV-06** | لا مدخل ظاهر للوحة الإدارة من قشرة التطبيق (فجوة اكتشاف موثقة) | **متوسطة** | قائمة «مايكرو» تحمل الحساب/الإعدادات/اسأل/بوابة السائق فقط — `AppHeader.tsx:102-130`؛ لا رابط `/admin` في أي سطح غير إداري (تحقق grep)؛ الفجوة موثقة بنص: «لا يوجد زر ظاهر لها في الموقع الآن — هذه فجوة اكتشاف مسجلة» — `docs/delivery/reports/trial-guide.md:50` + جرد كامل `docs/delivery/reports/admin-console-gap.md` | الإدارة تعمل بالرابط المباشر فقط (OP-38 نشر `/admin` 200) | المدير الجديد لا يجد اللوحة بلا معرفة الرابط | مدخل مشروط بصفة admin في قائمة «مايكرو» (يظهر للمدير فقط) | **بعد الإطلاق الأول** (مستقر مع الجرد القائم) |
| **DLV-07** | صندوق إشعارات التوصيل يعرض النوع الخام لنوع غير معروف بدل نص عربي | **منخفضة** | `client/src/pages/delivery/DeliveryNotificationsPage.tsx:41-44` (`rowTitle = rendered?.title ?? notification.type`) + `notificationTexts.ts:243-258` (النوع بلا قاعدة/حمولة ناقصة → null) | الصندوق يقرأ `/api/notifications` لكل أنواع الجدول المشترك (deliveryV2Service.ts:67-72)؛ أنواع v1 القديمة باقية في المجموعة المغلقة (audit.ts:32-53) وأي نوع غير dv2 يُعرض نصاً تقنياً | صف إشعار بنص إنجليزي غير مفهوم لو تلوّث الجدول (اليوم مستحيل عملياً: كتابة network_notification الوحيدة هي dv2 — تحقق grep — والقاعدة فارغة D-003) | فلترة client-side للأنواع dv2 + سطر «إشعار غير مدعوم» الصادق | **لاحقاً** |
| **DLV-08** | النبضة المجدولة تمسح صندوق network_notification كله عند قطع 30 يوماً (بلا تمييز وحدة) | **منخفضة** | `worker/application/delivery/scheduledTask.ts:225-232` (DELETE بلا شرط نوع) | التعليق نفسه يوثق النطاق «صندوق G-03 فقط… السجلين الدائمين خارج النطاق» — لكن الحذف يطال أي صف في الجدول المشترك مهما كان مصدره (اليوم: ديليفري فقط يكتب فيه فعلياً) | لو كتبت وحدة أخرى مستقبلاً في الصندوق ستُمسح إشعاراتها بنبضة التوصيل | قصر الشرط على أنواع dv2_ أو جعل الاحتفاظ سياسة مشتركة موثقة | **لاحقاً** |
| **DLV-09** | منتقي O-14 يستخدم المشروع الأول فقط (بلا مبدل مشروع) | **منخفضة** | `DriverPickerPage.tsx:30-38` (`projects[0]!.id`) | صاحب مشروعين يرى مفضلة/أحدث مشروعه الأول وحدها في منتقي O-14 (باقي الأسطح تدير المشروع عبر `projectId` صريحاً) | اختيارات أضيق لحساب المشروع الثاني | مرّر المشروع النشط (من السياق) للمنتقي والنموذج — يُنفّذ مع إصلاح DLV-02 | **بعد الإطلاق الأول** |
| **DLV-10** | مجموعة أنواع إشعارات v1 القديمة (عقد 19) باقية ميتة في المجموعة المغلقة | **منخفضة** | `worker/audit.ts:32-53` (booking_request_received…manual_review_required) بلا أي كاتب حي بعد إسقاط جداول v1 (`0027:59-70`) | كتابتها الوحيدة كانت مسارات v1 المحذوفة؛ بقاءها يوسّع `isNotificationType` بلا مستهلك | لا أثر مستخدم (نظافة توثيقية) | حذف الأنواع الميتة بتعديل مؤرخ (نمط موجات التنظيف القائمة) | **لاحقاً** |

**عدّ النتائج:** عالية 2 (DLV-01, DLV-02) · متوسطة 4 (DLV-03..DLV-06) · منخفضة 4 (DLV-07..DLV-10) · مانعة للإطلاق: 0 (المفتاح مغلق ولا شيء منها يسري على مستخدم اليوم؛ DLV-01/02 شرطان قبل فتح المفتاح العام).

---

## 8. نقاط التقاطع التي تمس مكونين فأكثر

| نقطة التقاطع | السلوك الحالي بالدليل | السلوك المتوقع في نظام حقيقي | الفجوة |
|---|---|---|---|
| **مورد صار سائقاً** | هوية واحدة قد تحمل ملف مورد سوق (mk_vendor) وملف سائق معاً؛ الدوران مستقلان: إزالة دور المورد تخفي إعلاناته وتمسح خاصه — `accountRoles.ts:162-195`؛ إزالة دور السائق تُمنع بحجز جارٍ (awaiting_driver/awaiting_price_approval/confirmed) — `:197-245`؛ حذف الحساب يعالجهما معاً (إعلانات deleted + سائق removed) — `accountDelete.ts:219-232,234` | الأدوار مستقلة الإزالة مع حماية سجلات الطرف الآخر — **قائم موافقاً للقرار النهائي 2026-11-21** (نص القرار مقتبس في `accountRoles.ts:5-10`) | لا فجوة سلوكية؛ فقط انظر DLV-03/04 لأدوات التحكم المتصلة |
| **حساب محذوف له طلبات توصيل** | أي حالة غير نهائية (7 حالات جارية) تمنع حذف الحساب نهائياً — `accountDelete.ts:57-58,110-126` (لا إلغاء تلقائي أبداً)؛ بعد انتهائها: المشروع الموحد يُقبَّر (`0028:23-33`؛ `accountDelete.ts:187-199`) وملف السائق removed (`:219`)، والحجوزات/الأحداث/القرارات/التقييمات **تبقى** (`:26-32`)؛ الطرف المقابل يرى قناع «مستخدم سابق» بلا اسم ولا هاتف — وجه المالك: `bookingViews.ts:125-128`، وجه السائق بقراءة قبري workspace+network_project معاً — `:537-568`؛ العائد بجوجل نفسها يجد قوقعة فارغة (`accountDelete.ts:29-32`) | السجلات المشتركة تبقى بذكر مجهول والحذف لا يمس الطرف الآخر — **قائم** | لا فجوة |
| **تنبيه من التوصيل (صندوق مشترك)** | كل إشعارات dv2 (52 نوعاً مغلقاً — `audit.ts:75-133`) تكتب جدول network_notification بidempotency مفتاحي — `notifications.ts:99-117`؛ الصندوق G-03 `/v2/notifications` خلف المفتاح والجلسة (`MicroRouter.tsx:440-444`)؛ الإدارة تُخطر بكل قرار/بلاغ/طلب (`driverValidation.ts:374-399`)؛ الاحتفاظ 30 يوماً بالنبضة (`scheduledTask.ts:225-232`)؛ السوق منفصل بجدوله (`marketNotification.ts:35-48`) فلا تختلط | صندوق واحد للهوية بفصل أنواع وحدود احتفاظ معلنة — **قائم مع ملاحظتي DLV-07/08** | عرض النوع الخام للأنواع غير المدعومة ومسح الجدول المشترك كله (الاثنتان منخفضتان أعلاه) |
| **مالك يحجز مع سائق نفسه** | ممنوع خادمياً عند الإرسال نفسه (كل طرق الحجز) — `bookingDraft.ts:441-449` (403 `self_booking_forbidden`)؛ وقوائم العرض تستثني سائق المستخدم بشارة «أنت» (`driverDirectory.ts:22-23`) | **قائم** (4ج، 6/6 اختبارات) | لا فجوة |
| **سائق موقوف وله حجوزات** | إيقاف الإدارة: طلباته غير المستلمة تُلغى والحجوزات المؤكدة تكمل (موثق بالمواصفة والاختبار A-07)؛ ملفه يغادر الدليل (`driverDirectory.ts:19-21` — approved+accepting فقط) ويظهر «غير متاح» من رابطه الثابت (`driverDirectory.ts:376-397`) | **قائم** | لا فجوة |
| **النبضة عبر عاملين** | عامل التطبيق يحمل المعالج `scheduled` — `index.ts:101-113`؛ وعامل مستقل كل 10 دقائق يدق `POST /api/internal/delivery-v2/scheduled/run` بمِسرّ `SCHEDULED_RUN_TOKEN` مقارنة زمن-ثابت — `scheduledRun.ts:46-92` + `scheduled-worker/src/index.ts:35-58` + `wrangler.toml:8-9` | نبضة موثوقة بلا نشر سر في المستودع — **قائم كودياً**؛ التهيئة الفعلية ops (OP-15/19) | يحتاج تحققاً تشغيلياً (§10) |

---

## 9. هل يصلح التوصيل للإطلاق؟ — الحكم

**الحكم: جاهز بشرط.** التوصيل **مكتمل وظيفياً كوحدة داخل نظام واحد على الطبقة الخادمية**: دورة حجز 12-حالة مكتملة (`0021:95-98`) مع مساراتها ال19 لجدول 4.5 مبنية (خطة §4.5)، دفتر أحداث دائم محروس من التعديل (`0021:155-170`)، نقطة قرار مفتاح واحدة، فصل واجبات صريح، إشعارات idempotent، مال بلا تقريب، وحذف حساب بأقنعة صادقة — وكل نتائج الأمن الثماني المرتبطة به مثبتة بالكود والاختبار عند الرأس (§5). **لكن قبل فتح المفتاح للجموع يلزم:**

1. **إصلاح DLV-01** (أسطح الزائر: الدليل والرابط المشارك `/d/{رقم}` تسقط في حالة خطأ لضيف) — متطلب مواصفة صريح (ر-ز1/V-01/V-02).
2. **إصلاح DLV-02** (وصلة O-14 من طلبات مانج بلا مشروع → النموذج مكسور) — الجسر الوحيد مانج→التوصيل.
3. **حسم DLV-03/DLV-05** (مفتاح إيقاف ميت وحدود كتابات غائبة) — أولهما إما لفّ أو إزالة، وثانيهما حد كتابات لكل هوية.
4. **بنود المالك §5 في part-4c** (كلمة سر Neon مؤجلة D-007، نسخ بفاصل<6 ساعات وتحقق استرجاع، توحيد PG 17/18، إشعارات على أجهزة حقيقية، مسارات جدول 4.5 على الإنتاج بعد الدمج والتفعيل، فحص Pages من لوحة المالك) — كلها خارج المستودع وموثقة بخطواتها الدقيقة (`docs/delivery/reports/part-4c.md:47-69`).

**ما ينقصه ليصير جزءاً مكتملاً من النظام فوق ذلك (لاحقاً):** مدخل ظاهر للإدارة (DLV-06)، فرض/إزالة إعداد الإفصاح الميت (DLV-04)، فلترة الصندوق المشترك واحتفاظ معلن (DLV-07/08)، ثم خطوات ما بعد الإطلاق المخططة نفسها: تفعيل الجميع ← مراقبة أسبوع ← إزالة المفتاح والكود المتبقي (`docs/delivery/implementation-plan.md:536-539`).

---

## 10. ما يحتاج تحققاً تشغيلياً من المنسق (خارج قدرة المستودع)

| البند | ما يجب فحصه بالضبط | الوثيق القائم | الحالة الظاهرة |
|---|---|---|---|
| ترحيلات Neon 0021–0028 | `SELECT * FROM schema_migrations` على فرع الإنتاج — 28 مدخلاً وآخرها 0028؛ و`/api/delivery-v2/state` (بحساب مختبِر) = 200 بلا 503 بنية | ops-log OP-04 (قبل: 0001–0020)، OP-09–OP-14 (التطبيق 10/12/2026) | مطبقة بحسب السجل — تحقق حي |
| قيمة `delivery_v2` في الإنتاج | قراءة `network_settings` للمفتاح (غيابه = مغلق)؛ وزيارة `/v2/directory` لمختبِر | OP-18/OP-20/OP-34 («غير موجود… مغلق»، مسارات v2 = 503) | مغلق بحسب السجل — تحقق حي |
| قائمة `delivery_v2_testers` | ثلاثة بريد التجربة (المالك/السائق/الإدارة) بصيغة JSON في network_settings | OP-18/OP-29 | مثبتة بحسب السجل |
| `SCHEDULED_RUN_TOKEN` | القيمة في Pages وفي العامل المجدول معاً؛ `/api/internal/delivery-v2/scheduled/run` بلا رأس = 401 وبخطأ = 403 | OP-15/OP-16 (النشر والفحص 401/403) | مثبت بحسب السجل |
| Cron Trigger للنبضة | آخر invocations للعامل المجدول (كل 10 دقائق) بلا أخطاء | OP-19 (ثلاث تشغيلات سليمة) | يعمل بحسب السجل |
| مفاتيح VAPID | `GET /api/auth/push-config` = `configured:true`؛ ثم إشعار تجربة على iPhone/أندرويد حقيقيين (بند §5.د المفتوح) | OP-17 (configured:true) | مهيأة بحسب السجل؛ اختبار الأجهزة NOT_EXECUTED |
| المجال والنسخ | `https://micro-prototype.pages.dev` حي و`/api/health` جاهز؛ سياسة نسخ بفاصل <6 ساعات + تحقق استرجاع (بند §5.ب المفتوح) | OP-07 (لقطة اسمية فقط — ليست جدولة) | الجدولة غير منفذة |
| `BOOTSTRAP_OWNER_EMAIL` | غيابه من متغيرات Pages (الباب مغلق بعد منح الإدارة) | OP-26/OP-33/OP-34 | أزيل بحسب السجل |
| كلمة سر Neon | مؤجلة بقرار المالك (D-007) — لا تحجب شيئاً | ops-log §البنود المؤجلة + `neon-password-rotation.md` | مؤجلة بقرار |

---

## 11. مقارنة بنظام حقيقي ناضج (توصيل/خدمات ميدانية)

**ما يملكه Micro بالفعل (بنظيره في الأنظمة الناضجة):** مفتاح ميزة فاشل-مغلق مع قائمة مختبِرين؛ دفتر أحداث append-only بقيد قاعدة بيانات؛ أرقام عامة متسلسلة لا تُعاد (سائق/حجز)؛ تعجيل/انتهاء/تذكيرات idempotent عبر نبضة؛ صندوق إشعارات مركزي بحدود احتفاظ؛ أوراق تنفيذ بوقت الجهاز وطابور انقطاع (outbox) — وهو ما تفتقده حتى أنظمة ناضجة؛ حدود قراءة للضيف؛ فصل واجبات المدير؛ قناع «مستخدم سابق»؛ حذف حساب بحماية السجلات المشتركة؛ منع الحجز مع النفس؛ تجميع «وافق على الكل»؛ اقتراحات تغيير بديل واحد مفتوح؛ اعتراض تقييم بقرار إدارة.

**ما لا يملكه (فجوات نضج، بلا إعادة تصميم):** (1) **لا تتبع GPS/خريطة/ETA** — التقدم بطابع زمني يدوي فقط (متعمّد للمرحلة: لا نص يشير لتتبع موقع)؛ (2) **لا حدود كتابات لكل هوية** (DLV-05 — الأنظمة الناضجة تكبح السبام قبل القاعدة)؛ (3) **لا مسار دعم/محادثة داخل التطبيق** — «التفاهم بالهاتف» (ContactBar اتصال/واتساب فقط — `components/delivery/ContactBar.tsx`) والقرار الحي «بلّغ الإدارة» (G-06) بلا محادثة؛ (4) **لا لوحة عمليات حية للإدارة** (مؤشرات/حوارات) — طوابير يدوية؛ (5) **لا SMS** (قرار المالك أ-5 — Web Push فقط best-effort)؛ (6) **لا تحقق هوية آلي للوثائق** — قبول بشري بتواريخ انتهاء؛ (7) **لا حدود سقف توازي/تقاطع للسائق** في v2 (كان max_concurrent في v1 — أسقط معه) — التقاطع اليوم «تنبيه فقط لا منع» (قرار 7 — `bookingViews.ts:17-19`)؛ (8) **المراقبة/السجل التشغيلي** عبر audit وسجلات داخلية بلا لوح مقاييس.

---

## 12. Mermaid — ما بُني فعلاً (المسارات والواجهات والجداول الحية)

```mermaid
subgraph DeliveryV2["التوصيل v2 — المبني عند الرأس (المفتاح delivery_v2 مغلق افتراضياً)"]
  direction TB
  Gate["DeliveryV2Gate<br/>(عميل: صادق مغلق/خطأ/مفتوح)"]
  FlagS["settings.ts — deliveryV2Access<br/>(مفتاح OR قائمة مختبِرين)"]

  subgraph UI["أسطح"]
    Dir["الدليل V-01/V-02<br/>/v2/directory · /d/:driverNo"]
    BookF["نموذج الحجز O-05→O-07<br/>/v2/booking/new"]
    Bookings["حجوزاتي O-09/O-10<br/>/v2/bookings(/:id)"]
    Money["المال O-15<br/>/v2/money(/:id)"]
    DriverApply["تقديم السائق D-01..D-16<br/>/v2/driver/apply(/:step)"]
    DriverWork["طلبات/عمل السائق D-05..D-10<br/>/v2/driver/requests|work"]
    DriverLog["سجلّي D-11/D-12<br/>/v2/driver/log"]
    AdminC["لوحة الإدارة A-01..A-16<br/>/admin/delivery/*"]
    Notif["صندوق G-03/G-05<br/>/v2/notifications(/setup)"]
  end

  subgraph API["مسارات الخادم (worker)"]
    V2["api/deliveryV2*.ts<br/>6 وحدات: deliveryV2/Driver/Booking/Execution/Rating/Part4a"]
    Inv["دعوات السائقين<br/>routes.delivery.ts"]
    SchTick["النبضة scheduledTask<br/>11 قاعدة idempotent"]
  end

  subgraph DB["جداول PostgreSQL (0021–0028)"]
    NP["network_project"]
    DP["driver_profile (+driver_no)"]
    DBk["delivery_booking (12 حالة)"]
    Ev["delivery_booking_event / delivery_driver_event<br/>(دائمان: UPDATE/DELETE ممنوعان)"]
    Fav["delivery_favorite_driver · delivery_project_profile"]
    AC["delivery_admin_case · delivery_flag"]
    Rt["delivery_route_request · delivery_proposal · delivery_rating"]
    NN["network_notification (صندوق G-03)"]
  end

  Gate --> FlagS
  UI --> V2
  AdminC --> V2
  Inv --> DP
  SchTick --> DBk
  SchTick --> NN
  V2 --> NP & DP & DBk & Fav & AC & Rt
  V2 --> NN
  DBk --> Ev
end
```

---

### خلاصة لتنسيق التقرير الموحد

- **النتائج المحلية:** 10 — عالية 2 (DLV-01 أسطح الزائر تسقط في حالة خطأ؛ DLV-02 وصلة O-14 من مانج مكسورة) · متوسطة 4 (مفتاح إيقاف ميت DLV-03؛ إعداد إفصاح ميت DLV-04؛ لا حدود كتابات DLV-05؛ لا مدخل ظاهر للإدارة DLV-06) · منخفضة 4 (DLV-07..10) · مانعة للإطلاق 0.
- **نتائج الأمن الثماني المرتبطة بالتوصيل (AUTHZ-01/02/04/05، MD-01..05، PUBLIC-DRIVER-PROFILE):** كلها fixed-verified **مثبتة بالتحقق المباشر من كود الرأس** (§5) — لا نتيجة مغلقة بادعاء.
- **الحكم:** جاهز بشرط — مكتمل خادمياً كجزء من نظام واحد؛ يلزم قبل فتح المفتاح إصلاح DLV-01/DLV-02 وحسم DLV-03/05، وبنود المالك §5 التشغيلية الموثقة؛ وبعدها خطوات ما بعد الإطلاق المخططة (تفعيل الجميع ← مراقبة أسبوع ← إزالة المفتاح).

---

## إضافات الجولة الموازية — دمج تدقيقين مستقلين للأمر نفسه على الرأس نفسه

> بعد اكتمال هذه المسودة نُفِّذت جولة تدقيق موازية ثانية للأمر نفسه (`orders/integration-audit.md`) على الرأس نفسه (`5b683e683b80d09b23c665ee58fc580379e5dae6`) بخمسة وكلاء مستقلين وبالمنهجية نفسها (قراءة فقط، وأدلة مسار:سطر). يضيف هذا القسم نتائج الجولة الثانية **غير المغطاة أعلاه** بمعرفات تواصل تسلسل هذه المسودة، ويرافق كل نتيجةَ معرّفها الأصلي في جولتها «(ج2: …)». أُبقيت النتائج حرفياً كما وردت في مسودة جولتها بأدلتها. التاريخ: 21/12/2026.

**توفيق الجولتين (نتائج وُجدت في الجولتين معاً فلم تُكرر):** ج2 DLV-01 = DLV-01 (بوابة العميل تكسر أسطح الزائر) · ج2 DLV-03 = DLV-03 (مفتاح الإيقاف العام `delivery.enabled` ميت) · ج2 DLV-04 = DLV-04 (إعداد `disclosure.recipient` يتيم).

**ملاحظة علاقة:** ج2 DLV-11 (إعادة إرساء سجل نتائج الأمن بعد الجزء 4ب) ترتبط أيضاً بـPLT-19 (ج2) في مسودة المنصة — الفجوة نفسها من زاويتي التوصيل والمنصة.

### النتائج الإضافية من الجولة الثانية

| **DLV-11** ‏(ج2: DLV-02) | سجل نتائج الأمن الحي غير معاد الإرساء بعد الجزء 4ب: خمس نتائج توثق «المسار المعني لم يُمس» بينما حمّالوها v1 حُذفوا فعلاً | **متوسطة** | `docs/expansion/security-findings-status.md:22-32` مقابل `worker/routes.delivery.ts:4-11` و`worker/db/migrations-pg/0027_delivery_v2_removal.sql:59-70` | السجل (آخر مراجعة 05/12/2026) يبني حالات AUTHZ-01/02 وMD-01…05 على «قاعدة الحمل بإثبات عدم التغير» بينما إزالة 4ب (08/12) حذفت الملفات والجداول نفسها؛ تحققي المباشر (§5) وجد الحماية قائمة في v2 لـAUTHZ-01/02 وMD-04 ومستبدلة بقرار منتج لـMD-01/05 ومتراجعة لـMD-02 | مرجع الأمن الموحد يوحي بحماية قائمة على مسارات غير موجودة؛ أي قرار جاهزية أو تدقيق لاحق قد يبني على مرساة ميتة | أعِد إرساء السجل عند الرأس: لكل نتيجة حاملها v2 الحي (كما في §5) أو وسم «أُزيل حملها بقرار 4ب» مع ربط إزالة MD-01 بقرار المواصفة م.2:3505 | **قبل الإطلاق** |
| **DLV-12** ‏(ج2: DLV-05) | قراءة إدارية كاملة للحجز بلا اشتراط قضية مفتوحة وبلا تدقيق: `adminBookingView` يعرض `payload_json` (اسم المستلم وهاتفه) وهاتفي الطرفين لأي مدير في أي وقت | **متوسطة** | `worker/api/adminSearch.ts:461-554` (خاصة `:533` payloadJson و`:539-550` هاتفا الطرفين) — بلا `audit` في الدالة كلها، وبخلاف قراءة السائق المعيَّن التي تدقق `delivery_scoped_read` (`worker/api/deliveryV2Booking.ts:439-454`) | ضابط MD-02 القديم قصر القراءة الكاملة على قضية مفتوحة (توثيق الإزالة في `0027:32-34`)؛ الشاشة الجديدة قرار إداري متعمد (أ.11 البند 5 — تعليق `adminSearch.ts:456-460`) لكنه لم يمر على سجل الأمن | اتساع افصاح بيانات مستلم/أطراف بلا أثر تدقيبي — اليوم بلا مستخدمين (D-003) لكنه يسبق أي بيانات حقيقية | أحد ثلاثة بقرار مالك موثق: (أ) تقييد القراءة الكاملة بوجود قضية مفتوحة، أو (ب) إبقاؤها مع تدقيق `delivery_admin_booking_read` بلا نسخ محتوى، أو (ج) توثيق القرار صراحة في سجل الأمن | **قبل الإطلاق** (قرار موثق على الأقل) |
| **DLV-13** ‏(ج2: DLV-06) | TOCTOU في انتقالات الحجز غير المحروسة بشرط الحالة داخل WHERE (بخلاف أوراق التنفيذ) | **منخفضة** | `worker/application/delivery/bookingRespond.ts:134-140` (driverApprove)، `:293-298` (ownerApprovePrice)، `:364-370` و`:409-414` (الإلغاءان) — `requireStatus` ثم UPDATE بلا `AND status = ?` | أوراق التنفيذ تفعلها صحيحة (`executionSheets.ts:209-215` وأخواتها بشرط العلامة وفحص changes) | سباق نظري بين طلبين متزامنين على الحجز نفسه قد يمرّان معاً (حجز فردي بين طرفين؛ الإشعارات idempotent بمفاتيحها فلا ازدواج إشعار) | أضف شرط الحالة إلى WHERE وتحقق `changes` كما في أوراق التنفيذ | **لاحقاً** |
| **DLV-14** ‏(ج2: DLV-07) | `answerProposal` لا يتحقق من `changes` بعد UPDATE بشرط `status='open'` — ردّان متزامنان قد يطبّقان الاقتراح مرتين | **منخفضة** | `worker/application/delivery/proposals.ts:303-306` | من عائلة DLV-06؛ النافذة ضيقة والأثر تكرار تطبيق القيم نفسها | نظري | تحقق `changes` وأرجع 409 `already_answered` عند 0 | **لاحقاً** |
| **DLV-15** ‏(ج2: DLV-08) | قراءة الدليل N+1: لكل بطاقة سائق استعلام ملف + مركبة + خطوط | **منخفضة** | `worker/application/delivery/driverDirectory.ts:222-242` (حلقة `loadProfileRow` لكل سائق + استعلام مركبة داخلها) | الحد الوحيد الموجود هو حد قراءة الضيف بالدقيقة (`worker/ratelimit.ts:143-147`)؛ لا حد لعدد السائقين في الاستجابة | مع نمو عدد السائقين تتباطأ القراءة العامة (سطح زائر غير مصادق) | جمّع القراءات (كما فعلت `driverStats` للأسعار/التقييمات `:100-135`) أو أضف ترقيماً | **بعد الإطلاق الأول** |
| **DLV-16** ‏(ج2: DLV-09) | قيمة مفتاح `delivery_v2` الحية وقائمة المختبِرين تقرآن من قاعدة البيانات لا من الكود — إثباتهما يحتاج فحصاً حياً | **منخفضة** (تشغيلية) | الافتراضي الكودي مغلق — `worker/application/delivery/settings.ts:57-58`؛ وثيقة ديليفري تسجل فحص 12/12/2026 «مغلق (لا صف في network_settings)» وثلاثة مختبِرين (`docs/delivery/TRACKER.md` حالة الإغلاق) | لا يمكن من الملفات وحدها إثبات أن الصف لم يُضبط لاحقاً | قرار الإطلاق يبنى على قيمة حية | للمنسق: `GET /api/delivery-v2/state` بحساب خارج قائمة المختبِرين (متوقع `enabled:false, publicEnabled:false`) و`GET /api/admin/settings/delivery_v2` و`delivery_v2_testers` بحساب المدير | **قبل الإطلاق** (تحقق تشغيلي) |
| **DLV-17** ‏(ج2: DLV-10) | تجميع إشعارات الطلبات الجديدة (§12.1) يحدّث صف الإشعار القائم ويرفع `created_at` فيفقد الإشعار الأول موضعه الزمني في الصندوق | **منخفضة** | `worker/application/delivery/bookingDraft.ts:563-568` (UPDATE بنوع batch و`created_at = now`) | السلوك يحقق «صف واحد ينمو عدده» لكنه يعيد تاريخ الصف | ترتيب صندوق الإشعارات يخلط طلباً جديداً بإشعار أقدم | اجعل الترتيب بعمود تحديث منفصل أو اقبل السلوك موثقاً | **لاحقاً** |
