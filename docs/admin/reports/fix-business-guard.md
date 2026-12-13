# تقرير تصليح حارس العمل التجاري (أ.2.1) — fix-business-guard

**التاريخ:** 14/12/2026. **الفرع:** `admin/fix-business-guard` من رأس `main` (`ea4ea525`). **الدمج:** PR #451 إلى `main` بـ`--no-ff` (commit الدمج `7c355591`، رأس الفرع `ac527aad`) وCI أخضر من أول محاولة على رأس الفرع (تشغيل 49147384708).
**السياق:** مراجعة Claude المستقلة للوحة (حزمة `claude-review-package.md` — السؤال 2: «هل نقاط الدخول الثماني المحروسة تغطي كل كتابة تجارية يصلها حساب إدارة؟ ابحث عن كتابة تجارية بلا `refuseAdminBusinessAction`») وجدت ثلاث نقاط دخول بلا حارس، والمهمة أضافت مسحاً كاملاً لكل مسارات الكتابة غير الإدارية في `worker/`.
**طبيعة التغيير:** حراس ومسح وتعليقات واختبارات وتوثيق — بلا ترحيل، وبلا أي تغيير على سلوك المستخدم العادي أو قواعد v3 أو السوق أو الإنتاج.

---

## 1) الخلاصة

- **10 مسارات كتابة جديدة دخلت الحارس الموحد** `refuseAdminBusinessAction` (نفس الرد 403 `admin_account_no_business` ونفس سطر السجل `admin_business_action_denied`): ثلاث وجدتها المراجعة، وسبعة كشفها المسح الكامل في مسارات كتابة إعلانات المورد — كانت كلها متاحة لحساب الإدارة عبر **تجاوز الملكية القديم للمدير** في `requireOwnListing` (`marketListings.ts:47`: `if (String(row.identity_id) !== auth.identityId && !auth.isAdmin)`)، وهو باب فتحته واجهة الإدارة القديمة المحذوفة وبقي مفتوحاً على كل مسارات كتابة المورد بعد حذفها في الخطوة 4.
- **المسح الكامل** (البند 2 من المهمة): كل مسار كتابة غير إداري في `worker/` مُصنَّف أدناه في جدول واحد: محروس بالحارس، أو مغلق بنيوياً (ولماذا)، أو غير تجاري (ولماذا). لا حالة رابعة.
- **تصحيح تعليقات الرأس القديمة** في الملفات الأربعة التي كانت تقول إن مسارات الإدارة تتطلب مفتاح `delivery_v2`: بعد أ.9 تتطلب `requireAdmin` وحده.
- **الاختبارات:** `worker/tests/adminConsole.fixGuard.test.ts` — ستة فحوص: لكل نقطة جديدة حساب إدارة → 403 `admin_account_no_business` وسطر سجل `admin_business_action_denied` بـmeta صحيح ولا ينشأ أي صف (لا `driver_profile` ولا حفظ ولا كشف يُحتسب)، والمستخدم العادي كما كان تماماً، وسطح إشراف الإدارة (`/api/market/review/*`) يعمل للمدير كما هو.

## 2) النقاط الثلاث التي وجدتها المراجعة

| # | المسار | الخطر قبل التصليح | الحارس (action / objectType / route) |
| --- | --- | --- | --- |
| 1 | `POST /api/delivery-v2/driver/step` (`postDriverStep`) | الخطوة 1 تنشئ صف `driver_profile` وتخصص رقم سائق (`allocateDriverNo`) — فيكتسب حساب الإدارة ملف سائق «draft» رغم أن `submit` محروس، ويظهر الملف في قراءة `GET /api/delivery-v2/driver` للحساب، ويستهلك رقم سائق من المتسلسلة | `driver_application` / `driver_profile` / `/api/delivery-v2/driver/step` |
| 2 | `POST /api/market/saved/:listingId` (`toggleSavedListing`) | «حفظ» إعلان عمل تجاري في أ.2.1 — يحرر صف `market_saved_item` باسم حساب الإدارة فيتراكم له سلوك مشارك في السوق | `market_save` / `supplier_listing` / `/api/market/saved/:listingId` |
| 3 | `POST /api/market/listings/:id/reveal-phone` (`revealSupplierPhone`) | «تواصل في السوق»: كل كشف يكتب صف `market_phone_reveal` (دفتر يُحتسب في إحصاءات تواصل المورد)، ويستهلك واحداً من 10 مكاشف يومية للحساب، ويعيد رقم المورد — بلا حارس يظهر حساب الإدارة في دفتر المورد | `market_phone_reveal` / `supplier_profile` / `/api/market/listings/:id/reveal-phone` |

## 3) المسح الكامل: مسارات كتابة إعلانات المورد السبعة (كشفها المسح لا المراجعة)

كلها في `marketListings.ts`، وكلها كانت **متاحة لحساب الإدارة عبر تجاوز الملكية القديم للمدير** في `requireOwnListing` — أي أن المدير يستطيع أن يكتب في إعلان **مورد آخر** (بيانات تجارية تُحتسب لطرف آخر). الحارس الموحد أُضيف إلى رأس كل معالج، وإشراف الإدارة على الإعلان يبقى في مساراته المقصودة `/api/market/review/*` (المسح تحقق أن لا شاشة إدارية تستعمل مسارات المورد: الواجهة تستدعيها من `marketService.ts` وحده لفضاء المورد).

| المسار | المعالج |
| --- | --- |
| `POST /api/market/vendor/listings/:id` | `updateListingDraft` — تعديل نسخة عمل الإعلان |
| `POST /api/market/vendor/listings/:id/confirm-availability` | `confirmAvailability` — تأكيد التوفر وإرساء النضارة |
| `POST /api/market/vendor/listings/:id/direct-update` | `directUpdateListing` — التعديل المباشر للسعر/الكمية/التوفر (OD-09) |
| `POST /api/market/vendor/listings/:id/pause` | `vendorListingLifecycle("pause")` |
| `POST /api/market/vendor/listings/:id/resume` | `vendorListingLifecycle("resume")` |
| `POST /api/market/vendor/listings/:id/archive` | `vendorListingLifecycle("archive")` |
| `POST /api/market/vendor/listings/:id/media` | `attachListingMedia` — ربط صورة بإعلان |

كلها بالفعل `listing` / `supplier_listing` وبالمسار الحرفي نفسه في `meta.route` (بما يطابق مفردات `submitListing` المحروس من الخطوة 2 وخرائط أقسام السجل: `supplier_listing` في قسم السوق).

**قراءة `getVendorListingDraft` (القراءة الوحيدة الباقية على تجاوز المدير) تُركت كما هي:** القراءة لا تكتب شيئاً، والتصنيف القديم «المدير فيها دور مسموح لا شرط دخول» (تقرير الخطوة 2 §1-ج) صحيح للقراءات؛ الحارس عمل الكتابة وحدها.

## 4) الجدول الشامل لكل مسارات الكتابة غير الإدارية في `worker/`

التصنيف: **محروس** بالحارس الموحد (403 `admin_account_no_business` + سجل `admin_business_action_denied`)، أو **مغلق بنيوياً** (الحساب الإداري النقي — بلا عضوية مشروع ولا ملف مورد ولا ملف سائق — لا يصل إلى الكتابة أصلاً، والدليل)، أو **غير تجاري** (يكتب بيانات الحساب نفسه الشخصية فقط ولا ينشئ دوراً تجارياً ولا يُحتسب على طرف آخر). مسارات الإدارة نفسها (`/api/admin/*` و`/api/market/review/*` و`PUT /api/admin/settings/:key`) خلف نقطة فحص المدير الواحدة `requireAdmin` — خارج نطاق هذا المسح بنيته، وتعمل للمدير كما هي (مثبتة في الاختبارات).

### 4أ. المحروس بالحارس الموحد (18 نقطة: 8 من الخطوة 2 + 10 من هذا التصليح)

| المسار | الملف | من |
| --- | --- | --- |
| `POST /api/workspaces` | `workspace.ts` | الخطوة 2 |
| `POST /api/delivery-v2/projects` | `deliveryV2.ts` | الخطوة 2 |
| `POST /api/delivery-v2/booking/send` | `deliveryV2Booking.ts` | الخطوة 2 |
| `POST /api/delivery-v2/driver/submit` | `deliveryV2Driver.ts` | الخطوة 2 |
| `POST /api/market/vendor/profile` | `market.ts` | الخطوة 2 |
| `POST /api/market/vendor/listings/:id/submit` | `marketListings.ts` | الخطوة 2 |
| `POST /api/market/report` | `marketListings.ts` | الخطوة 2 |
| `POST /api/delivery-v2/bookings/:id/rating` | `deliveryV2Rating.ts` | الخطوة 2 |
| `POST /api/delivery-v2/driver/step` | `deliveryV2Driver.ts` | **هذا التصليح** (مراجعة) |
| `POST /api/market/saved/:listingId` | `marketListings.ts` | **هذا التصليح** (مراجعة) |
| `POST /api/market/listings/:id/reveal-phone` | `market.ts` | **هذا التصليح** (مراجعة) |
| `POST /api/market/vendor/listings/:id` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/confirm-availability` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/direct-update` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/pause` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/resume` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/archive` | `marketListings.ts` | **هذا التصليح** (مسح) |
| `POST /api/market/vendor/listings/:id/media` | `marketListings.ts` | **هذا التصليح** (مسح) |

### 4ب. مغلق بنيوياً — الحساب الإداري النقي لا يصل إلى الكتابة أصلاً

| المسارات | الدليل البنيوي |
| --- | --- |
| `POST /api/delivery-v2/driver/accepting` + `/prices` + `/routes` + `/routes/delete` + `/routes/week` + `/area` + `/full-day` + `/edit` (8) | كلها تبدأ بـ`requireDriverProfileId` (أو فحص صف معتمد في `edit`) → 403 `driver_not_approved`: لا ملف سائق للحساب الإداري — أ.2.2 تمنح الإدارة فقط لحساب بلا دور تجاري، والحارس الجديد يمنع إنشاء الملف من الخطوة 1 |
| `POST /api/delivery-v2/booking/profile` + `/consent` + `/analyze` + `/modify` + `POST /api/delivery-v2/bookings/:id/price-approve` + `/price-reject` + `/cancel` + `POST /api/delivery-v2/money/received` (8) | كلها `resolveProject` → `findOwnProject` (مشروع يملكه الحساب) → 404: لا مشروع للحساب الإداري (`POST /api/workspaces` محروس) |
| `POST /api/delivery-v2/directory/favorite` | `findOwnProject` → 400 بلا مشروع مملوك |
| `POST /api/delivery-v2/driver/requests/:bookingId/approve` + `/apologize` (2) | `requireDriverProfileId` → 403 `driver_not_approved` |
| `POST /api/delivery-v2/driver/bookings/:id/pickup` + `/deliver` + `/fail` + `/return` + `/object-no-show` + `/hand-over-money` + `/cancel` (7) | `requireDriverProfileId` → 403 `driver_not_approved` |
| `POST /api/delivery-v2/bookings/:id/no-show` + `/arrived` + `/not-arrived` + `/problem` + `/confirm` (5) | `resolveProject` → 404 لا مشروع مملوك |
| `POST /api/delivery-v2/bookings/:id/report` | طرف الحجز فقط: `findOwnProject` أو `requireDriverProfileId` → 404/403 |
| `POST /api/delivery-v2/bookings/:id/proposal` + `/proposal-answer` (2) | الملكية داخل الخدمة: غير الطرفين → 403 `not_a_booking_party` — والحساب الإداري لا يكون طرف حجز أبداً (لا يملك مشروعاً ولا ملف سائق) |
| `POST /api/delivery-v2/driver/requests/approve-all` | `driverGated` → `requireDriverProfileId` → 403 |
| `POST /api/delivery-v2/route-request` | `findOwnProject` → 404 |
| `POST /api/delivery-v2/driver/bookings/:id/object-rating` | `requireDriverProfileId` → 403 |
| `POST /api/market/vendor/listings` (إنشاء مسودة إعلان) | 409 `vendor_profile_required`: لا ملف مورد للحساب الإداري (`vendor/profile` محروس) |
| `POST /api/manage/link/start` + `/confirm` + `DELETE /api/manage/link` (3) | 403 `workspace_missing`: لا عضوية مالك نشطة |
| كل مسارات `/api/manage-v2/*` (35 مسار كتابة فريداً: `setup` و`add-box` و`add-prior-balance` و`expense` و`owner-deposit` و`owner-withdrawal` و`transfer` و`collect` و`pay` و`write-off` و`correct` و`cancel-operation` و`absence-detect` و`merge-boxes` و`reconcile` و`reconcile-diff` و`split-boxes` و`collect-context` و`deliver-context` و`sale-draft` و`product-draft` و`products` و`products/archive` و`project-name` و`cancel-sale` و`deliver` و`prepayment` و`price-correction` و`return` و`sale-create` و`sale-delivery-cost` و`sale-fields` و`tracker-add` و`tracker-hide` و`undo-delivery`) | `requireProject` (`manageV2Shared.ts`): المشروع الهدف هو مشروع الحساب الموقر نفسه حصراً (`owner_account_id = identityId`) → 404 — والحد الموثق في ملفاتها: «المشروع الهدف لا يُؤخذ من الطلب أبداً» |
| `POST /api/account/projects/:id/delete` | يبدأ بحل مشروع الحساب نفسه → لا مشروع → الرفض الصادق؛ لا يصل إلى أي كتابة |
| `POST /api/account/mange/reset` | `ownManageProjectId` بلا مشروع → جواب صادق بلا كتابة (`alreadyClean`) |
| `POST /api/account/roles/supplier/cancel-draft` + `/driver/cancel-draft` + `/supplier/remove` + `/driver/remove` (4) | صفوف الحساب نفسه فقط: بلا صف → 404 `no_supplier_profile`/مثلها؛ وحتى لو وُجدت فهي إزالة (دورة الدور) لا إنشاء — والحارس الجديد يمنع أن يكون للحساب الإداري صف أصلاً |
| `POST /api/ask` | 403 `ask_no_active_role`: الأوضاع الثلاثة فقط (صاحب مشروع/مورد/سائق) — والحساب الإداري النقي بلا دور منها |

### 4ج. غير تجاري — كتابات شخصية للحساب نفسه، لا دوراً تجارياً تكتسبه ولا بيانات تُحتسب لطرف آخر

| المسارات | لماذا غير تجاري |
| --- | --- |
| `POST /api/auth/signout` + `/signout-all` | دورة الجلسة الشخصية |
| `POST` + `DELETE /api/auth/push-subscriptions` | اشتراك جهاز المستخدم نفسه (Web Push — جهد أفضل) |
| `POST /api/media` | تخزين شخصي (`media_object` بمالك الحساب)؛ الوسيط الوحيد لا يصل إلى أي صف تجاري بعد حراسة مداخل الربط (الإعلان والتقديم) — الصورة تظل يتيمة |
| `DELETE /api/media/:id` | تنظيف المالك لمسوداته، أو — للمدير — قرار إشرافي مقصود ومُدقَّق (`media_admin_delete`) بسطح إشراف لا عمل تجاري؛ والصور المرتبطة محمية 409 |
| `POST /api/notifications/read` | إشعارات الحساب نفسه |
| `POST /api/ask/consent` + `/consent/revoke` | إذن شخصي قابل للإلغاء (§10.2-7-1) — لا يكتب إلا صف إذن الحساب |
| `POST /api/account/delete` | حذف الحساب نفسه: إزالة لا إنشاء، بكلمة تأكيد حرفية، وتمنعه الحجوزات الجارية؛ بيانات الطرف الآخر تبقى بقناع «مستخدم سابق» |
| `POST /api/delivery-v2/notifications/test` | إشعار تجريبي **إلى الحساب نفسه** (G-05) |
| `POST /api/market/quantity-check` | تحقق امتثال الكمية حساب خالص — لا يكتب إلا دلو حد المعدل (تحكم إساءة) |
| `POST /api/driver/invitation/:code` | حجز استخدام دعوة «سياق فقط» (OD22): يكتب `used_at` على كود أصدرته الإدارة نفسها، ولا ينشئ أي صف تجاري ولا يُحتسب على طرف؛ ومدخل التقديم الحقيقي بعده محروس (`step` و`submit`) |

### 4د. خارج نطاق المسح بنيوته (مذكرة للاكتمال)

- **مسارات الإدارة** (`/api/admin/panel/*` و`/api/admin/delivery-v2/*` و`/api/admin/settings/:key` (PUT) و`/api/admin/reminders/due` و`/api/admin/driver-invitations*` و`/api/market/review/*` و`/api/admin/audit` و`/api/market/admin/ops-counts`): خلف نقطة فحص المدير الواحدة `requireAdmin` — عمل الإدارة المشروع، لا يفرض عليه الحارس شيئاً.
- `POST /api/internal/delivery-v2/scheduled/run`: بلا جلسة إطلاقاً — رأس `X-Scheduled-Token` السري وحده (بنية تحتية، لا يصل إليه أي حساب بلا الرمز).

## 5) تصحيح تعليقات الرأس القديمة (أ.9)

التعليقات كانت تقول إن مسارات الإدارة «تتطلب `isAdmin` + المفتاح» — كذِبَت بعد أ.9 (التي حذفت فحص المفتاح من `adminDeliveryGated`) وصُححت في الملفات الأربعة: `deliveryV2Driver.ts` و`deliveryV2Execution.ts` و`deliveryV2Part4a.ts` و`deliveryV2Booking.ts` — الصياغة الموحدة الجديدة: «مسارات الإدارة خلف نقطة فحص المدير الواحدة `requireAdmin` وحدها (أ.1/أ.9): حساب الإدارة لا يمر على مفاتيح ميزات المستخدمين». `deliveryV2Rating.ts` لم يكن في قائمته لأن تعليقه لم يذكر المفتاح للمسارات الإدارية أصلاً.

## 6) الاختبارات

`worker/tests/adminConsole.fixGuard.test.ts` (6 فحوص) — لكل نقطة من نقاط المراجعة الثلاث: حساب إدارة → 403 `admin_account_no_business` + سطر `admin_business_action_denied` بـ`meta.action` و`meta.route` الصحيحين + **لا صف ينشأ** (`driver_profile` صفر، `market_saved_item` صفر، `market_phone_reveal` صفر)؛ والمستخدم العادي كما كان تماماً (201 للخطوة 1 وإنشاء الصف، حفظ ثم إلغاء، كشف 200 بحصته ودفتره). وللمسح: المدير مرفوض على المسارات السبعة كلها بلا أي كتابة (مقارنة صف الإعلان قبل/بعد حرفياً) **وسطح مراجعة الإدارة يعمل للمدير في الوقت نفسه** (`admin_suspend` ثم `unsuspend` عبر `/api/market/review/listing/:id`)، والمورد نفسه يكمل المسارات السبعة كما كانت (ربط صورة، تأكيد توفر، تعديل مباشر، تعديل نسخة، إيقاف/عودة/أرشفة). الاختبارات القائمة ذات الصلة كلها خضراء: `adminConsole.step2` (22) و`market.wave2` و`phaseE.guards` و`auth.workspace` و`market.lifecycle` و`market.directupdates` و`market.pagination` و`account.roles` و`delivery.v2.driver` و`delivery.v2.rating` (109 فحصاً).

## 7) ما لم يتغير (القيود)

- **لا تغيير على سلوك المستخدم العادي:** الحارس يرجع فوراً لغير المدير (`if (!auth.isAdmin) return;`) — كل مسارات المستخدمين كما كانت، مثبتة بالاختبارات أعلاه.
- **لا تغيير على قواعد v3 أو السوق:** لا منطق عمل تغيّر — الحارس رأس المعالج فقط؛ دورة الإعلان ومراجعته ونضارته وقرارات الإدارة في `/api/market/review/*` كلها كما هي.
- **لا ترحيل، ولا اتصال بالإنتاج.**
- **قراءة المورد على تجاوز المدير** (`getVendorListingDraft`) تُركت كما هي — قراءة بلا كتابة، والتصنيف القديم «دور مسموح» صحيح للقراءات.
- راتشة الأحجام: خمسة مداخل إرساء موثقة في `scripts/file-size-ratchet-reanchors.json` (مرجع `ADMIN-001`) لنمو الملفات الخمسة المحروسة/المصححة — قياسات 659 و427 و517 و741 و735 nbLOC.
