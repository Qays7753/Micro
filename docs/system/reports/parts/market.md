# مسودة الوكيل 1 — السوق (Market) — تدقيق تكامل النظام من الألف إلى الياء

**الفرع:** `audit/system-integration` (الشجرة الحية أمام المحلل — ملف المهمة يذكر `5b683e68` أساساً والرأس الحالي `1ab1c845` على الفرع نفسه؛ كود السوق لم يتغير بينهما في مجال هذا التدقيق). **القاعدة:** تحليل قراءة فقط. **التاريخ:** 20/12/2026.

> **تسجيل التبعية المصدرية:** التقرير المصدر «Micro — تقرير التدقيق الأمني 2026-11-19» محفوظ **خارج المستودع** في ملفات المشروع الخاصة (مذكور في `docs/expansion/security-findings-status.md:5`) — سُجل ذلك هنا كما توجب المهمة، والمرجع القابل للفحص في المستودع هو سجل الحالة الحي نفسه.

## مصادر هذا التحليل

- القراءات الأولية بترتيبها: `docs/quality/security-exceptions.md` (ومرآته الآلية `docs/quality/security-exception-register.json`)، و`docs/quality/security-boundaries.md`، و`docs/expansion/security-findings-status.md`، و`docs/operations/current-state.md` (الإنتاج متصل والقاعدة فارغة D-003 — `current-state.md:6`)، و`docs/product-source-of-truth.md`، وبحث مُوجَّه في `docs/00-document-index.md` (بنود 12B/12C-1/12M/12O/20N — عقد السوق 20 وسلسلة E-00).
- عقد السوق الحاكم: `docs/contracts/20-market-need-response-listing-moderation-contract.md` (مصالحة 2026-11-12، نموذج v1 معتمد Listing-first — السطر 7).
- موجات السوق 0–8: أوامر `docs/market/orders/wave-0..8.md` وتقاريرها في `docs/market/reports/` (قرئت للسياق لا للنسخ، وأهمها تقرير الموجة 8 — التبديل: `docs/market/reports/wave-8.md`).

---

## 1. رحلة المورد كاملة بالأدلة (كل خطوة: المسار، الشاشة، الواجهة، الجدول)

### 1.1 البنية القاعدية — الجداول (ترحيلات 0029–0038)

- `0029_market_v2_foundation.sql:81-98` — `mk_vendor` (identity_id فريد، vendor_type من السبعة، verified_status أربع، trust_level جديد/موثوق، المدينة/المنطقة).
- `0029:115-159` — `mk_listing` بعشر حالات CHECK (`draft/pending/needs_edit/rejected/published/needs_confirm/hidden/paused/admin_suspended/deleted`) و`revision_status` محور مستقل (`0029:150`) و`revision_copy JSONB` من ترحيل `0034:31`.
- `0029:183-216` — أبناء الإعلان: `mk_listing_media` (1..6، الغلاف الأول)، `mk_listing_option` (حتى 20 خياراً بسعره وأدناه وتوفره)، `mk_listing_tier` (شرائح الكمية)، `mk_listing_property_value` (خصائص القسم).
- `0029:222-251` — `mk_contact_event` و`mk_listing_view` (عدّادات يومية) و`mk_saved` (مع price_at_save).
- `0029:257-289` — `mk_report` (أسباب مغلقة، مرة واحدة لكل حساب لكل إعلان بفهرس فريد `0029:275-276`) و`mk_reachability` (صف لكل حساب لكل إعلان في اليوم بقيد سبب عند «لا»).
- `0029:293-311` — `mk_notification` (مع `dedupe_key` من `0035:25-28` بفهرس فريد) و`mk_settings` (كل قابل للضبط إعداد — `0029:306-311`).
- `0030` البذرة: 14 مدينة و707 مناطق بالاسمين العربي واللاتيني (`0030:1-14` وعدّاد الموجة 8 في `docs/market/reports/wave-8.md:9`) وشجرة 20 قسماً وخصائصها ومفاتيح mk_settings. `0031:9` ترقيم الإعلانات يبدأ 20000. `0033:21-31` توحيد أحداث التواصل (حذف جدول الموجة 2 الفارغ — قرار MK-15) + `mk_user_market_state` + أربعة مفاتيح إعدادات. `0034:29-33` عمودا content_hash وrevision_copy + حد الإعلانات 50. `0036:25-37` عمودا install_invite_state وverified_doc_type + غرض وسيطة وثيقة المورد في media_object. `0037:27-34` جدول `mk_vendor_phone` (رقم/تحقق). `0038:22-28` إسقاط مخطط السوق القديم كاملاً (الجداول السبعة).

### 1.2 الملف والشروط والدخول إلى مساحة المورد

- الشاشة: مساحة المورد على `/market/vendor` (`client/src/app/MicroRouter.tsx:391` ← `pages/market/MarketMyListings.tsx:1-12` — S-01 بتبويباتها الخمس وأفعالها). الزائر يمر ببوابة دخول صادقة (`MarketMyListings.tsx:43` — `MyListingsGuestGate`).
- الواجهة: `GET/POST /api/market/v2/vendor/profile` (`worker/routes.market.v2.ts:147-157`)؛ القراءة تعيد الملف وحد الإعلانات الفعالة وقالب آخر إعلان منشور (`worker/domain/marketVendorProfile.ts:105-140`).
- القواعد: الاسم 2-60 والنوع من السبعة والموافقة على الشروط بإصدارها (`worker/api/marketVendorV2.ts:134-161` ← `marketVendorProfile.ts` docstring 3-13). لا مسودة بلا ملف مكتمل: `requireVendorRow` يرد 409 `vendor_profile_required` (`marketVendorV2.ts:59-96` — السطر 81).
- الجدول: `mk_vendor`. الحد (50) يُقرأ من `mk_settings` حصراً (`marketVendorProfile.ts:67-80`).

### 1.3 التوثيق (S-04)

- الشاشة: ورقة التوثيق داخل مساحة المورد (`pages/market/marketVerificationSheet.tsx` — 207 سطراً؛ الحالات الأربع والسبب عند الرفض).
- الواجهة: `POST /api/market/v2/vendor/verification` (`routes.market.v2.ts:283-288` ← `worker/api/marketVerificationV2.ts:30-50`).
- المنطق: نوع الوثيقة (سجل تجاري/رخصة مهن) + mediaId بغرض `market_vendor_document` وملكية الحساب نفسه (`worker/domain/marketVerification.ts:52-105` — فحص الملكية والغرض في 87-96). الموثّق أو القيد لا يعيد الإرسال (409 — `marketVerification.ts:76-83`). **لا يُعاد رابط الوثيقة في أي استجابة** (§23.14 — `marketVerificationV2.ts:48-49`).
- الجدول: أعمدة `mk_vendor.verified_*` + `verified_doc_type` (ترحيل `0036:28-29`) والوثيقة في `media_object`.
- القرار للإدارة في تبويب التوثيق (انظر §3).

### 1.4 المحرر بثلاث خطوات + المعاينة (S-05/S-06)

- المسار: `/market/vendor/new` و`/market/vendor/listing/:id/edit` (`MicroRouter.tsx:392-393`).
- الشاشة: `pages/market/MarketEditor.tsx` — ثلاث خطوات محتوى/تسعير/تواصل + خطوة رابعة معاينة (`MarketEditor.tsx:238-241`: عناوين الخطوات و«3» للمعاينة). حارس رجوع بتغييرات غير محفوظة → ورقة S-07 (`MarketEditor.tsx:131-143`). الإرسال يتحقق كاملاً ثم يقفز للخطوة الناقصة (`MarketEditor.tsx:201-210`).
- الواجهات: `POST /vendor/listings` (إنشاء مسودة يقبل النقص — `marketVendorV2.ts:163-191`)، `GET/POST /vendor/listings/:id` (قراءة/حفظ المالك حصراً — `marketVendorV2.ts:193-236`، والملكية عبر `requireOwnListing` بـ404 للمجهول و403 لغيره — `worker/domain/marketEditorDraft.ts:92-105`)، `POST /:id/media` (إلحاق/حذف/ترتيب — `marketVendorV2.ts:238-274`)، `POST /:id/submit`، `POST /:id/withdraw` (`marketVendorV2.ts:276-340`).
- المعاينة: بطاقة معاينة في الخطوة الرابعة (`MarketEditor.tsx:246-257` ← `marketEditorPreview.tsx`) و«اعرض الإعلان كما سيظهر» يفتح `/market/listing/:id?preview=1` (`MarketEditor.tsx:259-267`)؛ وضع المعاينة يُكرَّم للمالك حصراً والشريط معطّل بسطر «للمعاينة فقط» (`pages/market/MarketListing.tsx:68-77, 298-329`).
- المسودة عند الانقطاع: `client/src/application/market/marketEditorDraftLocal.ts:12-48` — sessionStorage بسابقة موثقة، مسجلة كمدخل مسجل في حارس تخزين التشخيص (`scripts/check-diagnostics-storage.mjs:121-130`).
- الجداول: `mk_listing` وأبناؤها؛ تحقق المسودة يهرب القيم الرقمية بصيغة 3 منازل حصراً (`marketEditorDraft.ts:111-125`).

### 1.5 الإرسال ومنع التكرار والحد والثقة (S-06)

`worker/domain/marketEditorSubmit.ts:242-413` بالترتيب الحاكم:

1. التحقق الكامل من الخطوات الثلاث على الخادم بالقواعد نفسها (302-307).
2. منع التكرار: عنوان منقّح + بصمة غلاف (content_hash) ضد إعلانات المورد الفعالة → 409 بمعرّف المكرر (311-341).
3. حد الإعلانات الفعالة (50) للحالات غير الفعالة → 409 (343-358).
4. الحالة بحسب الثقة (360-390): الموثوق يُطبَّق فوراً وينشر (`361-373`، عبر `applyContent` من `marketEditorApply.ts`)؛ المنشور لغير الموثوق يبقى ظاهراً وتذهب نسخته إلى `revision_status=pending` (374-381 — §17.4)؛ غيره يذهب `pending` (383-389).
5. تسجيل أرقام الإعلان في `mk_vendor_phone` عند الإرسال (392-394 ← `worker/domain/marketVendorPhone.ts`).

ملاحظة كودية موثقة (نتيجة MKT-06): السطر `366` شرط ميت (`"published" : "published"` في الفرعين) — بلا أثر وظيفي.

### 1.6 إعلاناتي وأفعال دورة الحياة (S-01/S-02/S-09)

- القائمة: `GET /api/market/v2/vendor/listings?tab=&q=` (`routes.market.v2.ts:202-205` ← `worker/api/marketMyListingsV2.ts:56-72` ← `worker/domain/marketMyListings.ts:63-69` التبويبات الخمس؛ `admin_suspended` يظهر في تبويب الموقوف بسببه الظاهر في الصف — `marketMyListings.ts:68` و`212`).
- الأفعال السبعة، كلها بمالك حصراً وحارس عمل إداري وحد كتابات ثم ترجمة الحالة:
  - «أكّد التوفر»: `POST /:id/confirm` — `marketMyListingsV2.ts:112-118` ← `marketListingLifecycle.ts:30-48` (لا يغيّر الترتيب ولا published_at).
  - «أعد النشر»: `POST /:id/republish` — `marketMyListingsV2.ts:121-129` ← `marketListingLifecycle.ts:50-84` (المخفي يفتح موضعاً في الحد؛ الموثوق ينشر فوراً وغيره يراجَع).
  - «أوقف»: `POST /:id/pause` ← `marketListingLifecycle.ts:112-121`.
  - «أعد الإظهار»: `POST /:id/restore` ← `marketListingLifecycle.ts:87-109` (مع فحص الحد).
  - «احذف»: `POST /:id/delete` — نهائي بلا تراجع وممنوع على الموقوف إدارياً (`marketListingLifecycle.ts:124-133`).
  - «سحب المسودة»: `POST /:id/withdraw` — `marketVendorV2.ts:316-340` ← `marketEditorDraft.ts:325+`.
  - «التحديث السريع» S-02: `POST /:id/quick-update` — `marketMyListingsV2.ts:156-198` ← `worker/domain/marketQuickUpdate.ts:34-206`: يرفض كل مفتاح خارج النطاق (`rejectOutOfScopeKeys` 37-41)، يقفل بنية الشرائح (104-122)، يمرر الإدخال المدمج بقواعد S-05 نفسها (162-170)، يسري فوراً ويُعد تأكيد توفر (172-187).
- الإحصاءات 7/30: `GET /listing/:id/owner` (`routes.market.v2.ts:94-97` ← `worker/domain/marketDetailOwner.ts`).

### 1.7 دعوة الإضافة (S-10) وإذن الإشعارات

- `GET/POST /api/market/v2/vendor/install-invite` (`routes.market.v2.ts:289-299`) ← `worker/domain/marketInstallInvite.ts:25-56`: تُعرض عند أول إعلان منشور و`install_invite_state IS NULL`؛ القيم الثلاث (shown/not_now/added) تسدّ إعادة العرض أبداً؛ الحالة المسجلة تُعاد للعميل ليقرأ إذن الإشعارات في أول فتح standalone (`marketInstallInvite.ts:16-22` — الموجة 8/الخطوة 5a). الشاشة: `pages/market/marketInstallInviteSheet.tsx` مستدعاة من مساحة المورد (`marketMyListingsWave6.tsx:15,81`).

### 1.8 ما ينقص رحلة المورد (بالوقائع لا الانطباعات)

- مسار «بلّغ الإدارة/أعد الدخول» بعد إزالة الدور القديم: قرارات الإدارة على المورد في النموذج الجديد من شاشة السوق وحدها (انحراف MK-33 المسجل — `docs/market/reports/wave-8.md:57`).
- لا حالة «إزالة دور المورد» بيد المورد في النموذج الجديد (`mk_vendor` بلا حالة إزالة — صف القبر MK-32 — `docs/market/reports/wave-8.md:56`؛ الكود يؤكده: `accountDelete.ts:224-239` يمسح إعلاناته ويبقي الصف قبراً).
- الثقة تُقرأ من العمود عند الإرسال ولا تُعاد حسابها هناك (انظر §4.1 ونتيجة MKT-01).

---

## 2. رحلة الباحث/المستخدم كاملة بالأدلة

### 2.1 التصفح والشريط والمداخل

- مقعد «السوق» الخامس في الشريط السفلي: `client/src/app/navigation.ts:32` (`{ href: "/market", label: "السوق", icon: Store }`) و`client/src/components/layout/BottomNav.tsx:2-4` (خمسة مقاعد متساوية بقرار NAV-001).
- البيت M-01: `GET /api/market/v2/home` (`routes.market.v2.ts:70`) ← `worker/api/marketBrowseV2.ts:284-299` ← `worker/domain/marketQuery.ts` (`browseHome`): أول 7 أقسام + أحدث 20 + `emptyHome` عند الصفر («السوق في بدايته») — التمييز الصادق قائم (`pages/market/MarketHome.tsx:305-317`).
- الأقسام M-02: `GET /v2/categories` (`routes.market.v2.ts:69`) وشاشة `/market/categories` و`/market/category/:slug` (`MicroRouter.tsx:387-388`).
- البحث: `/market/search` و`/market/search/panel` (`MicroRouter.tsx:389-390`)؛ سجل آخر 8 عمليات بحث على الجهاز (`client/src/application/market/marketRecentSearches.ts` — مسجل في الحارس `check-diagnostics-storage.mjs:75-85`).

### 2.2 الفلتر والأعداد والمدينة («منطقتي»)

- شبكة النتائج M-03/M-04/M-16: `GET /api/market/v2/listings` (`routes.market.v2.ts:68` ← `marketBrowseV2.ts:234-275`): كل معاملات الفلاتر مُتحققة في طبقة API (معرّفات موجبة وقيم مغلقة وإلا 400 بالحقل — `marketBrowseV2.ts:62-135`)، الحد أقصى 20 لكل صفحة، المؤشر v:2 keyset برتبة التوفر (غير المتوفر/مشغول آخر كل ترتيب — `marketQuery.ts:229-230`) فلا تكرار ولا فقدان (`marketQuery.ts:510-538`).
- الفلاتر ال13 بعد («أو» داخل البعد و«و» بينها): أقسام متعددة، موقع (مدن/مناطق)، يوصّل إلى/يخدم في (`&&` المصفوفات — `marketQuery.ts:398-406`)، طرق دفع، نمط تسعير، حالة، توفر، وقت النشر، الخصائص («و» بين الخصائص — `marketQuery.ts:422-431`)، موثّق فقط (`v.verified_status='verified'` — `marketQuery.ts:432-434`)، صنع في الأردن.
- الترتيبات الثلاثة: الأحدث (افتراضي)، الأقرب (منطقتي ← مدينتها ← من يوصّل/يخدم فيها — `marketQuery.ts:476-489`)، الأكثر تواصلاً (أحداث `mk_contact_event` آخر 30 يوماً — `marketQuery.ts:490-498`).
- الأعداد M-05/M-08: `GET /v2/facets` (`routes.market.v2.ts:75` ← `marketFiltersV2.ts:34-40` ← `worker/domain/marketFacets.ts`) — أعداد كل قيمة بعد بقية الفلاتر باستثناء البعد نفسه (§10.2 — `marketQuery.ts:361-369` تعليد exclude).
- «منطقتي» MK-13: `GET/PUT /v2/my-location` (`routes.market.v2.ts:76-86` ← `marketFiltersV2.ts:42-89`؛ كتابة بتحقق تبعية المنطقة للمدينة) في `mk_user_location` (`0029:100-106`). الزائر موقعه في رابط الصفحة فقط (`marketBrowseV2.ts:214-231` — resolveMyLocation يقرأ myCity/myArea أو موقع المسجل من الخادم).
- البحث النصي: يطبع العربية (خلدا/خلدة تجد) و«khalda» اللاتينية بعد التطبيع (MK-06 منفّذ — `marketQuery.ts:300-334` و`matchedReferenceIds`؛ الدليل القاطع `docs/market/reports/wave-8.md:9`)، مع تهريب محارف LIKE (`marketQuery.ts:294-298`).

### 2.3 التفاصيل والحفظ والمشابهة

- M-09: `GET /v2/listing/:id` (`routes.market.v2.ts:92` ← `marketDetailV2.ts:57-63` ← `worker/domain/marketDetail.ts:64-109`): **لا رقم اتصال في أي حقل عام** (docstring `marketDetail.ts:13-14`؛ علم قدرة واتساب فقط بلا رقم — 93-96). غير المنشور → 410 والمفقود → 404 (`marketDetail.ts:14-16`).
- المشابهة: `GET /:id/similar` (`routes.market.v2.ts:93` ← `marketDetailV2.ts:66-72` ← `marketDetailOwner.ts` حتى `market.similar_limit`).
- المشاهدات: `POST /:id/view` (`routes.market.v2.ts:109` ← `marketDetailV2.ts:130-136` ← `worker/domain/marketViewSaved.ts`) — مرة لكل جلسة عميل (علامة sessionStorage مسجلة في الحارس — `check-diagnostics-storage.mjs:96-105`).
- الحفظ M-11: `GET/POST /:id/saved` + `GET /v2/saved` + `DELETE /:id/saved` (`routes.market.v2.ts:98-108, 256-266` ← `marketSavedV2.ts:30-59` و`marketViewSaved.ts`) — تعيين idempotent بجسم صريح {saved} أو تبديل بجسم فارغ (`marketDetailV2.ts:103-127`) مع price_at_save لتغيّر السعر (`0029:244-251`).

### 2.4 التواصل (M-12/M-13) والحد الخفي

- `POST /v2/listing/:id/contact` بالجسم {channel, qty?} (`routes.market.v2.ts:110-116` ← `marketContactV2.ts:69-98` ← `worker/domain/marketContact.ts:70-147`):
  - كل ضغطة تسجّل في `mk_contact_event` (122-127)؛ **الرقم يُعاد من هذه النقطة وحدها بعد الضغط** (MK-17 — `marketContact.ts:141-146`) ويحفظ على الجهاز لكل إعلان (`client/src/application/market/marketContactPhone.ts:12-33` — مسجل في الحارس `check-diagnostics-storage.mjs:86-95`).
  - الحد الخفي اليومي بعدد الموردين المختلفين (50 من `mk_settings` — `marketContact.ts:95-121`؛ الضغطة على مورد سبق اليوم لا تحتسب) → 429 برسالة حرفية (`marketContact.ts:34-35`).
  - الرسالة الجاهزة 10.1 مع جملة الكمية بقاعدة الوحدة 3-10 جمع (`marketContact.ts:27-39`).
  - واتساب غير معروض للإعلان → 400 `channel_not_offered` (`marketContact.ts:91-94`).
- نصيحة الأمان M-13: `GET/POST /v2/safety(/ack)` (`routes.market.v2.ts:124-134` ← `marketContactV2.ts:118-137` ← `worker/domain/marketSafetyReach.ts` — الصف في `mk_user_market_state`).
- بوابة الضيف M-12: ورقة دخول بعنوان الفعل والفعل المعلق يُخزن في الجلسة وينفذ بعد العودة (`pages/market/MarketListing.tsx:15-17` — والوحدة `marketPendingAction.ts` مسجلة في الحارس `check-diagnostics-storage.mjs:106-116`).

### 2.5 البلاغ و«هل وصلت للمورد؟» (M-14/M-15)

- البلاغ: `POST /:id/report` (`routes.market.v2.ts:117-123` ← `marketContactV2.ts:100-116` ← `worker/domain/marketReport.ts:48-76`): الأسباب الستة المغلقة، «سبب آخر» يلزم التفاصيل (41-43)، مرة واحدة لكل حساب لكل إعلان (409 بلطف — 63-69)، والبلاغ على غير العام 410 (60-62).
- الوصول M-15: `POST /:id/reachability` (`routes.market.v2.ts:135-141` ← `marketContactV2.ts:139-162` ← `marketSafetyReach.ts`): «لا» تلزم سبباً من أربعة، صف واحد لكل حساب لكل إعلان في اليوم (قيد المخطط `0029:280-289`)؛ مهلة الورقة تعاد من الإعدادات في رد التواصل (`marketContactV2.ts:95-97`).

### 2.6 «إعلاناتي» والتنبيهات (مساحة المورد داخل رحلة المستخدم)

- إعلاناتي: §1.6 أعلاه (شاشة + واجهات + تبويبات).
- مركز تنبيهات السوق: `/market/notifications` (`MicroRouter.tsx:404`) — `GET /v2/notifications` + `POST /v2/notifications/read` (`routes.market.v2.ts:267-277` ← `worker/api/marketNotificationsV2.ts` ← `worker/domain/marketNotifications.ts:66-151`): الأحدث أولاً مع العددين (غير المقروء للجرس و«تحتاج إجراء» لشارة إعلاناتي — 115-126) وتعليم مقروء idempotent (128-151) ووجهات الفتح بحسب النوع (36-63).
- الأنواع المغلقة: `worker/domain/marketNotification.ts:22` من `MARKET_NOTIFICATION_TYPES` في `worker/audit.ts`، والإدراج منعِّد للكرر بمفتاح dedupe_key (ON CONFLICT DO NOTHING — `marketNotification.ts:34-48`).
- دعوة الإضافة: §1.7.

---

## 3. شاشة إدارة السوق `/admin/market` بتبويباتها وكيف تحسم القرارات

- المسار: `/admin/market` (`client/src/app/AdminRouter.tsx:108` ← `client/src/pages/admin/AdminMarketPage.tsx:48-141`) — داخل الإطار الإداري؛ بوابة الجلسة الصادقة (61-97) والمدير وحده (`AdminMarketPage.tsx:90-97`). المسارات القديمة إحالات دائمة إلى تبويب الإعلانات (`AdminRouter.tsx:112-116`).
- التبويبات الأربعة من `?tab=`: listings/reports/verification/categories (`AdminMarketPage.tsx:29-46`) — رابط قابل للمشاركة تفتحه عدّادات «بانتظارك».
- نقاط الإدارة تحت `/api/admin/market-v2/*` بنمط `adminMarketGated` (requireAdmin وحده — الإدارة فاعل لا حارس عمل تجاري ولا بوابة وحدة — `worker/api/marketAdminV2.ts:3-16`) والكتابات command + سطر تدقيق إلا قراءة الوثيقة الموقعة (`marketAdminV2.ts:49-104`).

**كيف تحسم القرارات (كل مسار مُختبر idempotent):**

1. **الإعلانات**: العدّادات الثلاثة (`GET /queue` — `worker/domain/marketAdminQueue.ts:28-46`: pending + نسخ معدلة، بلاغات مفتوحة، توثيق معلق) والقوائم الثلاث (`GET /listings?tab=` — `marketAdminQueue.ts:109-132`: قيد المراجعة الأقدم أولاً). التفاصيل كما يراها المشتري + بطاقة المورد + الرقمان بوسم «رقم جديد لم يُتحقق» (`worker/domain/marketAdminListing.ts:56-146`). القرار `POST /listings/:id/decision` بثلاثته (accept/needs_edit/reject) في `worker/domain/marketAdminDecision.ts:115-244`: القبول يرفض 409 `phone_unverified` ما دام رقم جديد لم يتحقق أو يحققه المدير مع القرار (141-150 — `marketVendorPhone.ts`)؛ قبول نسخة معدلة يطبق المحتوى المدمج ثم يمسح اللقطة (151-174)؛ needs_edit/reject بسبب إلزامي (203-227)؛ تنبيه المورد الحرفي (63-82) ثم **إعادة حساب الثقة بعد القبول** (192-193). الإيقاف `POST /:id/suspend` بسبب إلزامي + تنبيه + إعادة ثقة تخفض (`marketAdminDecision.ts:246-293`) وفكّه `POST /:id/unsuspend` بلا تنبيه (295-310).
2. **البلاغات**: `GET /reports(/:id)` + `POST /reports/:id/decision` ({result: action_taken | no_violation, note?}) — `worker/api/marketAdminReportsV2.ts:21-63` ← `worker/domain/marketAdminReports.ts:103-133`: يكتب mk_report ثم تنبيه المبلّغ بنص 9.2 (`marketReportResult.ts:32-71`).
3. **التوثيق**: القائمة (قيد المراجعة أولاً) والتفاصيل مع رابط وثيقة موقّع قصير 5 دقائق HMAC على r2_key عديم الحالة لا يُخزن ولا يُسجل (`worker/domain/marketAdminVerification.ts:77-83, 129-142`) والقرار verify/reject (سبب إلزامي في الرفض) + تنبيه 9.1 (`marketAdminVerification.ts:145-187` ← `marketReportResult.ts:77-103`). قراءة الوثيقة نفسها للمدير + توقيع صحيح فقط (`worker/api/marketAdminVerificationV2.ts:50-72` — cache-control no-store).
4. **الأقسام**: شجرة الأقسام وإنشاء وتحرير وخصائص (`marketAdminV2.ts:85-103` ← `worker/domain/marketAdminCategories.ts`) — محرر شجرة لا طابور قرار (`AdminMarketPage.tsx:12-14`).

**نقاط حسماً تربطياً:** عدّادات «بانتظارك» العامة تفتح تبويبه (`marketAdminQueue.ts:9-12`)؛ صفحة الشخص تعرض إعلاناته وتفتح تبويب الإعلانات (`client/src/pages/admin/AdminPersonPage.tsx:173, 353-371`)؛ قرار البحث الإداري يقرأ mk_listing (`worker/api/adminSearch.ts:581-598`).

---

## 4. منطق الثقة والكشف اليومي والأسعار والكميات والتنبيهات وحالات الخطأ

### 4.1 منطق الثقة (`worker/domain/trustRules.ts`)

- القاعدة النقية: 3 إعلانات مقبولة ولا بلاغ مُثبت في آخر 90 يوماً → trusted؛ `TRUST_REQUIRED_ACCEPTED=3` (`trustRules.ts:24`) و`TRUST_REPORT_WINDOW_MS` 90 يوماً (`trustRules.ts:27`) و`isTrustedVendor` (`trustRules.ts:30-32`).
- الإيقاف الإداري يُسقط الإعلان من عدّ المقبول (`trustRules.ts:44-49` — status NOT IN deleted/admin_suspended).
- الترقية تُبلغ `attention_promotion` بمفتاح تكرار بعدد المقبولات المحفّز (`trustRules.ts:73-90`؛ الرجوع يخفض بلا تنبيه — docstring 12-16).
- **مواضع الاستدعاء الحصرية**: `recomputeTrust` يُستدعى من قرار القبول (`marketAdminDecision.ts:193`) ومن الإيقاف الإداري (`marketAdminDecision.ts:291`) فقط — بفحص شامل (`grep recomputeTrust` في العامل: هذان الموضعان والاختبارات). **لا يُستدعى عند قرار البلاغ `action_taken`** (`marketAdminReports.ts:103-133`) ولا عند الإرسال (`marketEditorSubmit.ts:361` يقرأ `vendor.trustLevel` المخزن). ⟵ نتيجة **MKT-01**.

### 4.2 الكشف اليومي (حداثة الإعلانات)

- المعالج: `worker/application/market/freshness.ts:72-130` — اليوم 25 تنبيه (95-104)، اليوم 30 `published→needs_confirm` يبقى ظاهراً (106-117)، اليوم 55 التنبيه الأخير (119-127)، اليوم 60 `needs_confirm→hidden` مع تنبيه (81-93). idempotent بمفتاح dedupe_key حتمي يحمل مرساة التأكيد (`freshness.ts:51-69`؛ فهرس `0035:27-28`). لا يعيد إظهاراً تلقائياً أبداً (docstring 10-11).
- العتبات من `worker/env.ts:148-154` (25/30/55/60 يوماً).
- الاستدعاء موصول في **بابين**: باب الوكيل المجدول الداخلي `POST /api/internal/delivery-v2/scheduled/run` (`worker/api/scheduledRun.ts:87-91` — بعد نبضة التوصيل، محمي بتوكن SCHEDULED_RUN_TOKEN بمقارنة زمن-ثابت 503/401/403 فاشلة-مغلقة — `scheduledRun.ts:59-79`) ومعالج `scheduled()` للعامل نفسه (`worker/index.ts:101-113`).
- **غير موصول** في المسار الإداري اليدوي `POST /api/admin/delivery-v2/scheduled/run` (`worker/api/deliveryV2.ts:140-147` — يستدعي نبضة التوصيل وحدها) ⟵ نتيجة **MKT-03**. ولا Cron Trigger مهيأ في الإنتاج بعد (`docs/operations/current-state.md:22`) ⟵ بند تحقق تشغيلي.
- الكشف الموازي في التصفح: `stale` وسم «قد لا يكون محدّثاً» على البطاقة (`marketQuery.ts:58-59, 287`) وتنبيه الحداثة الوحيد في التفاصيل (`marketDetail.ts:75`).

### 4.3 الأسعار والكميات

- التمثيل NUMERIC(14,3) نصاً بثلاث منازل دائماً (`priceText` — `marketQuery.ts:243-248`) والكمية صحيحة بلا منازل وإلا حتى ثلاث (`quantityText` — `marketQuery.ts:232-240`).
- أنماط التسعير الأربعة (fixed/tiered/from/contact — `0029:126`)؛ بطاقة الشبكة تحسم السعر: حسب الكمية بسعر أكبر شريحة، والخيارات تسقط لأقل سعر بوسم «من» (`marketQuery.ts:261-271`).
- قواعد المحرر الكاملة (شرائح 2..6 حدود متزايدة وسعر لا يرتفع؛ خيارات حتى 20؛ المضاعف والأدنى) مفروضة في `worker/domain/marketEditorRules.ts` (431 سطراً) وتُعاد على الخادم عند الإرسال (`marketEditorSubmit.ts:302-307`) وفي التحديث السريع (`marketQuickUpdate.ts:162-170`) والتحقق المطابَق في العميل موجود (`client/src/application/market/marketValidation.ts` + اختبار التكافؤ `marketValidation.parity.test.ts`).
- طرق الدفع الأربع والوحدات السبع عشرة وأنواع الموردين السبعة مرجعها الموحد `worker/domain/marketRef.ts:28-75`.
- الكمية في التواصل تتحقق ثلاث منازل كحد أقصى وإلا 400 (`marketContactV2.ts:54-63`).

### 4.4 التنبيهات وحالات الخطأ

- أنواع mk_notification الستة وإدراجها المنعِّد — §2.6. وجهات الفتح — `marketNotifications.ts:36-63`.
- حالات الخطأ الملزمة في الكود: 400 بحقل للمعاملات الرديئة (كل طبقة API أعلاه)؛ 404 للمفقود؛ 403 لغير المالك؛ 409 الحالات (duplicate/limit/already_reported/verification_already_submitted/listing_state_*)؛ 410 غير المتاح؛ 429 الحدود (كتابات السوق 60/دقيقة — `worker/ratelimit.ts:156-161`؛ الضيف 120/دقيقة — `ratelimit.ts:143-147`)؛ 503 مفتاح الإيقاف العام للوحدة (`worker/routes.ts:109-122` + `worker/db/db.ts:186-190` — `market.enabled` الافتراضي مفعّل).
- الواجهة تفصل loading/ready/error وno_results عن emptyHome (`MarketHome.tsx:65-66,293-317`؛ `MarketSearchResults.tsx:55-56,266-282`) وشريط انقطاع المحرر مع مسودة الجهاز (`MarketEditor.tsx:287-291`).

---

## 5. تكامل السوق مع كل مكون (قائم بدليل / ناقص / غير مطلوب)

| الزوج | الحالة | الدليل والفجوة |
|---|---|---|
| السوق ↔ التوصيل | **عزل مقصود قائم** | لا جدول مشترك بين mk_* وجداول التوصيل (ترحيلات 21–28 مقابل 29–38)؛ عقد السوق §7 يمنع Driver/Delivery Task من مسار السوق (`20-...contract.md:145`). مخرج الإعلان (delivery_mode/deliver_city_ids/serves_city_ids) حقل عرضي لا ينشئ نية توصيل (`0029:136-139`) — لا أثر مالي/مخزني في Manage (`current-state.md:79`). التواصل خارجي بلا Chat (`marketContact.ts` أعلاه). |
| السوق ↔ الإدارة | **قائم** | شاشة /admin/market بأبوابها (§3)؛ عدّادات «بانتظارك» تقرأ mk_* (`marketAdminQueue.ts:28-46`)؛ صفحة الشخص تعرض إعلانات المورد (`AdminPersonPage.tsx:173,353-371`)؛ البحث الإداري يقرأ mk_listing (`adminSearch.ts:581`)؛ سجل التدقيق على قرارات السوق (`marketAdminReportsV2.ts:50-61`). **نقص واحد:** قرار البلاغ لا يعيد حساب الثقة (MKT-01). |
| السوق ↔ التنبيهات (المنصة) | **ناقص عمداً لكن بفجوة** | للسوق مركزه الخاص mk_notification كامل (§2.6)؛ لكن **لا جسر إلى صندوق network_notification ولا إلى Web Push** — الاشتراك وإرسال Push مسار التوصيل وحده (`worker/api/deliveryV2.ts:27`؛ `webPush.ts` لا مستهلك سوقياً)؛ VAPID غير مهيأ أساساً (`current-state.md:22` — G09) ⟵ MKT-02. |
| السوق ↔ صفحة الشخص | **قائم بحدود النموذج** | بطاقة أدوار الشخص تعرض مورد النموذج الجديد (إعلاناته وحالتها المشتقة — `docs/market/reports/wave-8.md:11`) وقرارات المورد الإدارية من /admin/market (انحراف MK-33 — `wave-8.md:57`)؛ لا صفحة مورد عامة للباحث — بيانات المورد داخل M-09 فقط (`marketDetail.ts:97-104`) — **غير مطلوب في v1** (العقد §4: «التواصل الخارجي ليس Chat»؛ لا صفحات موردين عامة في المواصفة). |
| السوق ↔ اسأل Micro | **قائم كتكامل عدّ** | حدود استخدام «اسأل» تعدّ إعلانات المورد من mk_listing (`worker/api/ask.ts:442-445, 531-536, 565-567`) — لا تشارك منطقي آخر. |
| السوق ↔ الهوية/الأدوار | **قائم** | mk_vendor مرتبط بnetwork_identity بفردية (`0029:82-83`)؛ حساب الإدارة ممنوع من الأعمال التجارية في الاتجاهين (`worker/auth/session.ts:197-203` + `refuseAdminBusinessAction` على كل كتابات السوق — §6)؛ حذف الحساب يقنّع الإعلاناتdeleted ويبقي صف المورد قبراً (`accountDelete.ts:224-239` — قرار MK-32 الموثق)؛ الشارات والأدوار المشتقة (`wave-8.md:11`). **نقص صغير:** mk_notification وmk_user_location لا تُمسح عند حذف الحساب (MKT-04/MKT-05). |
| السوق ↔ Manage (المالية) | **عزل قائم غير مطلوب كسلسلة** | لا علاقة جداول ولا أثر مالي (`20-contract.md:17` — قرار حاكم: قرارات السوق لا تنشئ Purchase أو كاشاً أو COGS). الفلاتر والأسعار عرض صرف. |
| السوق ↔ المنصة (القشرة) | **قائم** | مقعد الشريط (`navigation.ts:32`)؛ مسارات الشاشات (`MicroRouter.tsx:386-411`)؛ بوابة الاستقلال تمررها بلا تأسيس قسري (`client/src/app/StartupGate.tsx:23`)؛ عناوين الشاشات الأحد عشر من الكتالوج (الموجة 8/5b — `wave-8.md:15`). |
| السوق ↔ الوسائط | **قائم** | الصور عبر /api/media بغرض market_listing_media والوثيقة market_vendor_document (`0036:31-37`)؛ content_hash لمنع تكرار الغلاف (`0034:29` + `marketEditorSubmit.ts:312-341`)؛ الوسائط العامة = المرتبطة بإعلان منشور (`wave-8.md:58` — MK-34). |
| السوق ↔ حذف الحساب | **قائم بثغرة نظافة** | `accountDelete.ts:231-250, 271-275` (انظر MKT-04/MKT-05). |

---

## 6. نتائج الأمن المرتبطة بالسوق من السجل — وحالتها الفعلية بالتحقق من الكود

من `docs/expansion/security-findings-status.md` (المرجع الحي القابل للفحص — التقرير المصدر خارج المستودع):

1. **AUTHZ-05** (سجل:40 `fixed-verified`): «بُعد الدور مفروض خادمياً في بوابة السياق الصريح في إنشاء طلب التوصيل وربط ملف المورد». **تحققي من الشجرة الحية:** مسارات السوق v2 كلها بلا اعتماد على سياق مساحة عمل (`routes.market.v2.ts:57-307`: authedRoute + moduleGated("market") + requireVendorRow بالملكية فقط، لا requireWorkspaceContext — والحارس الأخير حُذف مع السوق القديم: `docs/market/reports/wave-8.md:12,35`)؛ عضوية supplier فعالة تُرفض في مسار التوصيل — الاختبار قائم في `worker/tests/openFindings.security.test.ts:122-144` (404/403 الصادقة). **الحالة مستقرة في مجال السوق.**
2. **AUTHZ-04** (سجل:41 `fixed-verified`): إنشاء طلب التوصيل بمالك المساحة حصراً — عزل جانبي يمس نقطة التقاطع سوق/توصيل فقط نظرياً (لا ينشأ نية توصيل من السوق). مستقرة.
3. **SRV-02** (سجل:26 `fixed-verified`): القارئ التدفيقي بسقف بايتي. **تحققي:** كل أجسام السوق عبر `readJsonBody` (`marketVendorV2.ts:149,180,227`؛ `marketContactV2.ts:78,112`؛ `marketMyListingsV2.ts:161`) والرفع الخام /api/media عبر readBodyBytesWithin (دليل الموجة 8 الخطوة 6 — `wave-8.md:32`). مستقرة في مجال السوق.
4. **SRV-06** (سجل:30 `fixed-verified`): مفاتيح المعدل بلا IP خام. **تحققي:** كتابات السوق تُقيد بمفتاح مجزأ SHA-256 للهوية (`ratelimit.ts:127-161` — MK-36) وقراءات الضيف بمفتاح IP مجزأ (`ratelimit.ts:107-110`) — والاختبارات `worker/tests/market.securityfix.test.ts:325-363` تثبت الحد والمفتاح المجزأ. **ملاحظة السجل القديمة «كتابات السوق بلا enforceRate» (wave-8.md:33) صُححت لاحقاً بأمر security-fix** — الكود الحي يحمل الحد (60/دقيقة) في كل كتابة سوق رأيتها (كل نقاط marketVendorV2/marketMyListingsV2/marketContactV2/marketDetailV2/marketSavedV2/marketVerificationV2/marketInstallInviteV2 تستدعي enforceMarketWriteLimit).
5. **أ.2.1 (حارس العمل التجاري)**: كانت ست نقاط بلا حارس في الموجة 8 (`wave-8.md:36`) — **تحققي من الكود الحي:** الحارس الآن على كل النقاط الست: saved toggle (`marketDetailV2.ts:103-110`)، my-location (`marketFiltersV2.ts:55-61`)، contact/report/safety-ack/reachability (`marketContactV2.ts:69-76,103-110,127-134,142-156`) — والاختبارات `market.securityfix.test.ts:178-320` تثبت الستة. **الإصلاح (MK-36) قائم فعلاً.**
6. **API-01**: مسار فحص الكمية العام حُذف مع السوق القديم — `wave-8.md:31` و`worker/ratelimit.ts:24-26` (تعليق تقاعد المؤرخ). مغلقة بالدليل.
7. **MNG-LOCAL-02/03/06** و**SRV-03/05/07** و**MD-***: ليست في نطاق السوق (المخزن المحلي للمانج والعامل العام) — لا تتأثر بمجالي إلا بوصفها حدود النظام.

**نتائج أمنية جديدة من هذا التدقيق** (مصنفة كاملة في الجدول §7): MKT-01 (ثقة)، MKT-04 (تنبيهات لا تُمسح بعد حذف الحساب + عودة الظهور بحساب جوجل نفسه)، MKT-08 (رابط الوثيقة الموقّع مشتق التوقيع من r2_key الثابت — يُقيّم أدناه).

**تقييم أمني موجز لرابط الوثيقة (MKT-08):** التوقيع `SHA-256(r2_key|mediaId|exp)` (`marketAdminVerification.ts:81,140`) — r2_key ثابت مدة حياة الوسيط ولا يظهر في استجابات (docstring 10-14)؛ الباب يتطلب المدير + توقيعاً غير منتهٍ خلال 5 دقائق (`marketAdminVerificationV2.ts:50-59`) بلا تخزين ولا تدقيق. خطر عملي منخفض (الرابط يصل من التفاصيل للمدير فقط، والكشف يتطلب تسرب r2_key من R2/DB — لا يعاد في أي DTO رأيته)، لكن نمط «سر تخزين كسر توقيع» أضعف من مفتاح HMAC مخصص؛ يسجل منخفضاً بتوصية مفتاح مستقل قابل للتدوير، **بلا إغلاق بادعاء** — قرار مالك.

---

## 7. جدول نتائج التدقيق المحلية — MKT-01…MKT-08 (بلا حذف)

| المعرّف | العنوان | الخطورة | الموضع (ملف:سطر) | الدليل | الأثر على المستخدم | التوصية | التصنيف |
|---|---|---|---|---|---|---|---|
| MKT-01 | الثقة لا تُعاد حسابها عند قرار البلاغ `action_taken` — مورد trusted ببلاغ مُثبت يبقى موثوقاً (نشر فوري بلا مراجعة) حتى حدث قبول/إيقاف لاحق | **عالية** | `worker/domain/marketAdminReports.ts:103-133` (لا استدعاء) مقابل `worker/domain/trustRules.ts:41-98` (البلاغ المُثبت داخل القاعدة) و`marketAdminDecision.ts:193,291` (الاستدعاءان الوحيدان) | القاعدة تنص «الرجوع إلى new عند بلاغ مُثبت» (`trustRules.ts:5-7`) والقرار الذي يثبت البلاغ لا يحسم التراجع | إعلانات مورد عليه بلاغ مُثبت تُنشر فوراً بلا مراجعة إدارية (مسار trusted — `marketEditorSubmit.ts:361-373`) حتى حدث لاحق | استدعاء `recomputeTrust(vendor_id)` بعد `decideReport` بنتيجة `action_taken` (وأيضاً عند `no_violation` لإعادة الرفع الصادق إن أُريد) | قبل الإطلاق |
| MKT-02 | تنبيهات السوق معزولة عن صندوق التنبيهات الموحد وWeb Push — لا جسر من mk_notification إلى network_notification/إرسال Push | **متوسطة** | `routes.market.v2.ts:267-277` (مركز خاص) مقابل `routes.ts:149` و`worker/api/deliveryV2.ts:27` (Push للتوصيل فقط)؛ كتابة التنبيهات السوقية كلها في mk_notification (`freshness.ts:52-69`؛ `marketAdminDecision.ts:63-82`) | المورد بلا فتح التطبيق لا يرى تنبيه 25/30 يوماً ولا قرار مراجعته (الإشعار داخل التطبيق وحده)؛ في نظام مبوّب ناضج يصل push | تنبيهات الحداثة وقرارات الإدارة تصل متأخرة أو لا تصل — يفاقم الإخفاء بعد يوم 60 (المورد الذي لا يفتح التطبيق) | قرار مالك: جسر مختار (أصناف محددة كقرار المراجعة والحداثة) إلى صندوق/إرسال Push بعد تهيئة VAPID — بلا إعادة تصميم | بعد الإطلاق الأول |
| MKT-03 | المسار الإداري اليدوي `POST /api/admin/delivery-v2/scheduled/run` يشغّل نبضة التوصيل فقط دون نبضة حداثة السوق — انحراف عن «نفس النبضة» المعلن | **متوسطة** | `worker/api/deliveryV2.ts:140-147` مقابل `worker/api/scheduledRun.ts:87-91` و`worker/index.ts:101-113` | التعليق نفسه يعلن «The SAME tick the admin manual fallback … run — no second implementation, no drift» (`scheduledRun.ts:81-82`) بينما المسار اليدوي يفتقد نبضة السوق | الإدارة تظن أن التشغيل اليدوي «يسري على كل شيء» فتترك حداثة السوق بلا نبضة إن غاب Cron | استدعاء `processMarketFreshness` في `runDeliveryScheduledNow` (أو مسار إداري مستقل للسوق) وتحديث التعليق | قبل الإطلاق (سطر واحد) |
| MKT-04 | حذف الحساب لا يمسح `mk_notification` (تنبيهات السوق) — والعودة بحساب Google نفسه تعيد استخدام صف الهوية فتظهر التنبيهات القديمة | **متوسطة** | `worker/api/accountDelete.ts:256-258` (network_notification وحده) + بفحص `DELETE FROM mk_notification` = صفر نتائج في العامل؛ و`worker/auth/session.ts:146-157` (upsertIdentity يعيد استخدام الصف بgoogle_sub) | وعد الحذف «إشعاراته» (`accountDelete.ts:20`) ينفذ على network_notification دون mk_notification؛ والمستخدم العائد بجوجل نفسها يجد تنبيهات حساب «محوّ» (بعناوين إعلانات حُذفت) | خصوصية/نظافة بيانات: بيانات خاصة بالمحسوب تبقى بعد الحذف وتعود للظهور — يناقض «قوقعة فارغة» المعلنة (`accountDelete.ts:31-32`) | إضافة `DELETE FROM mk_notification WHERE identity_id = ?` في حذف الحساب (وتقرير أثر مماثل على mk_user_location وmk_reachability إن رأى المالك أنها خاصة لا مشتركة) | قبل الإطلاق |
| MKT-05 | حذف الحساب لا يمسح `mk_user_location` (مدينة/منطقة المستخدم) ولا `mk_reachability` — بينما يمسح mk_saved وmk_user_market_state وmk_vendor_phone | **منخفضة** | `accountDelete.ts:248-250,273-275` (ما يُمسح) مقابل غياب أي مسح للموقع (`0029:101-106`) والوصول (`0029:280-289`)؛ mk_contact_event باقٍ بعلة السجل المشترك (`accountDelete.ts:28-29`) | الموقع تفضيل شخصي لا سجل مشترك؛ إبقاؤه بعد الحذف اتساق أدنى من المسار المعلن | أثر محدود (مدينة/منطقة هوية محذوفة تبقى في القاعدة) | ضمّها (على الأقل mk_user_location) لمسح الحساب بقرار المالك | بعد الإطلاق الأول |
| MKT-06 | شرط ميت في مسار الإرسال للمورد الموثوق: `row.status === "published" || row.status === "needs_confirm" ? "published" : "published"` — الفرعان متطابقان | **منخفضة** | `worker/domain/marketEditorSubmit.ts:366` | التعبير ينتج "published" في كل الحالات؛ السلوك صحيح (الموثوق ينشر دائماً) لكن النص يوهم تفرعاً لا وجود له | لا أثر وظيفياً؛ خطر صيانة/قراءة مضللة (قد «يُصلح» مستقبلاً فيغير سلوكاً مقصوداً) | تبسيط السطر إلى ثابت مع تعليق يفسر القصد | لاحقاً |
| MKT-07 | «الأكثر تواصلاً» يعدّ كل أحداث التواصل بما فيها ضغطات نفس المورد المتكررة اليومية (لا وزن للمورد الجديد) — والنافذة 30 يوماً من مصدر عد واحد | **منخفضة** | `worker/domain/marketQuery.ts:490-498` (COUNT على mk_contact_event) مقابل حدّ الموردين المختلفين في `marketContact.ts:95-121` | الترتيب قد ينفخ إعلاناً بضغطات قليلة كثيرة التكرار من حساب واحد (ضغطات نفس المورد لا تحتسب الحد لكنها تعدّ للترتيب) | تحيز طفيف في الترتيب الثالث (اختياري للمستخدم) | قرار مالك عند القياس: عدّ DISTINCT vendors أو إبقاء (سلوك «نشاط» لا «سمعة») | لاحقاً |
| MKT-08 | رابط وثيقة التوثيق الموقّع مشتق التوقيع من `r2_key` (سر تخزين ثابت) لا مفتاح توقيع مخصص قابل للتدوير | **منخفضة** | `worker/domain/marketAdminVerification.ts:77-83,129-142` | الباب محروس بالمدير + exp 5 دقائق + لا تخزين ولا تدقيق (`marketAdminVerificationV2.ts:45-72`)، وr2_key لا يعاد في استجابة — الاستغلال يتطلب تسرب r2_key من R2/DB | تسرّب محتمل محدود لنفس وسائط التوثيق إن تسرب المفتاح — لا يعني صلاحية كتابة | مفتاح توقيع مستقل (متغير بيئة) عند لمس المنطقة مستقبلاً؛ توثيق الافتراض الحالي | لاحقاً |

**عدّ النتائج:** عالية 1 (MKT-01) · متوسطة 3 (MKT-02/03/04) · منخفضة 4 (MKT-05/06/07/08) · مانعة للإطلاق 0.

---

## 8. نقاط التقاطع التي تمس مكونين فأكثر

1. **تنبيه من السوق يظل داخل التطبيق فقط** (سوق ↔ منصة التنبيهات): السلوك الحالي — mk_notification ومركز /market/notifications بلا push وبلا صندوق موحد (§5/MKT-02). المتوقع في نظام حقيقي: قناة إشعار خارجية مختارة للمستخدم مع تفادي الدفع التلقائي للدقة التشغيلية. الفجوة: غياب الجسر (وVAPID غير مهياء — `current-state.md:22`).
2. **حساب محذوف له إعلانات وتنبيهات** (سوق ↔ هوية ↔ إدارة): الحالي — الإعلانات deleted محفوظة، وmk_vendor قبر مفاتيح (قرار MK-32)، وmk_notification تبقى وتعود للظهور بالعودة بجوجل نفسها (MKT-04). المتوقع: نهاية صادقة — كل ما هو خاص بالمحسوب يمسح، وما هو مشترك يُقنّع («مستخدم سابق»). الفجوة: تنبيهات السوق خارج خريطة الحذف.
3. **مورد صار سائقاً (أو العكس)** (سوق ↔ توصيل ↔ أدوار): الحالي — الأدوار قابلة للتجميع نظرياً لكن بوابة الإدارة ترفض من بيده دور تجاري (`session.ts:197-203`)؛ سائق يرفع إعلاناً يمر بكل مسار المورد كأي حساب (`routes.market.v2.ts` بلا فحص أدوار أخرى) — والاقتصاص «الإدارة لا تعمل تجارياً» يمنع الإدارة من النشر (MK-36). الفجوة: لا توجد قاعدة تمنع السائق النشط من أن يكون مورد ناشر (كلاهما أدوار «شبكية» مستقلة) — أراه متسقاً مع العزلة المعمارية، ويُترك بقرار المالك عند التشغيل (لم أجد وثيقة تحسم التجميح/المنع صراحة في مجال السوق).
4. **وسائط البلاغ/الوثيقة** (سوق ↔ وسائط ↔ إدارة): الحالي — الوثيقة غرض خاص market_vendor_document وقراءتها للمدير برابط موقّع 5 دقائق بلا تخزين (§3)؛ وسائط الإعلان العامة = المرتبطة بمنشور (`wave-8.md:58` — MK-34). المتوقع في نظام ناضج: فحص بصري للوسائط قبل العلن — قائم فعلاً عبر مراجعة القبول (كل إعلان غير trusted يراجَع بصوره عبر التفاصيل الإدارية). الفجوة: لا توجد آلة حالات وسيطة مستقلة للصورة الواحدة (`market_media` القديمة حُذفت؛ القبول يفوّض الإعلان بصوره كتلة واحدة — متسق مع العقد المُصالَح §3.3 «النشر يشترط قبول … كل الصور»).
5. **عدّادات «بانتظارك» وصفحة الشخص والبحث** (سوق ↔ إدارة): كلها تفتح الشاشة الجديدة بأبوابها — قائم (`wave-8.md:10-11`؛ `AdminPersonPage.tsx:363`).
6. **حداثة السوق والنبضة المجدولة** (سوق ↔ توصيل تشغيلياً): النبضتان تشاركان الباب والحارس نفسه بترتيب مقصود (`scheduledRun.ts:83-91`) — عزل بترتيب لا اعتماد؛ لكن المسار الإداري اليدوي نصفه فقط (MKT-03) وCron غير مهيأ (`current-state.md:22`).

---

## 9. جاهزية مجال السوق للإطلاق (بما يمس السوق حصراً)

**الحكم: جاهز بشرط** — الكود مكتمل الوظائف على مستوى المسارات الموصوفة (رحلتا المورد والباحث والشاشة الإدارية كلها حية بالأدلة أعلاه)، والبوابات الأمنية التي مست السوق كلها مثبتة (MK-36 بست نقاطه، SRV-02/SRV-06، حذف السوق القديم بلا بقايا — `wave-8.md:19-25`). الشروط قبل الإطلاق:

1. **إصلاح MKT-01** (سطر استدعاء recomputeTrust بعد قرار البلاغ) — إغلاق قاعدة الثقة كما صُممت.
2. **إصلاح MKT-04** (مسح mk_notification مع الحساب) — نهاية صادقة للحذف.
3. **MKT-03** (نبضة السوق في المسار اليدوي) — سطر واحد يمنع انحراف التشغيل.
4. تهيئة النبضة المجدولة تشغيلياً (Cron Trigger أو الوكيل المجدول بSCHEDULED_RUN_TOKEN) — وإلا فالكشف اليومي كله نظري (§10).

ما لا يمنع الإطلاق الأول: MKT-02 (جسر التنبيهات — قرار مالك لاحق)، MKT-05/06/07/08.

---

## 10. ما يحتاج تحققاً تشغيلياً من المنسق (في مجال السوق)

| البند | ما يجب فحصه بالضبط | لماذا |
|---|---|---|
| ترحيلات Neon المطبقة فعلاً | `SELECT max` من جدول الترحيلات: هل وصلت حتى `0038` على قاعدة الإنتاج (تقرير الموجة 8 يقول إن 0021+ لم تُطبق قط وقت المسودة — `wave-8.md:51` و`0038:12-13` — والإسقاط 0038 لا يُطبق إلا بموافقة مكتوبة — `0038:12-14`) | السوق الجديد كله يعتمد جداول mk_* — لا ترحيلات = لا سوق على الإنتاج رغم اتصال health |
| Cron/الوكيل المجدول | هل وُجد Cron Trigger على مشروع Pages أو worker مجدول منفصل، وقيمة `SCHEDULED_RUN_TOKEN` مضبوطة للطرفين (`scheduledRun.ts:21-23`) | بدونه لا تتحول حداثة (needs_confirm/hidden) ولا تنبيهات 25/55 يوماً (`current-state.md:22`: «لا Cron Trigger مهيأ بعد») |
| بذرة 0030 | تنفيذ `db:migrate` الموثق للمالك أدى البذرة (14 مدينة/707 منطقة/20 قسماً/مفاتيح mk_settings) — القاعدة الفارغة `{count:0}` (`current-state.md:6`) لا يثبت بذرة المرجع | الفلاتر والأقسام والمدن كلها من البذرة |
| VAPID/Push (إن أقر المالك جسر MKT-02) | متغيرات VAPID في أسرار Cloudflare | إرسال push أصلاً معطل (G09) |
| مفتاح إيقاف الوحدة | قيمة `market.enabled` في network_settings إن أريد التفعيل/الإيقاف العمدي أثناء حادثة | القفل فاشل-مغلق موجود (`routes.ts:109-122`) لكن أثره تشغيلي |
| عتبات الإعدادات | قيم mk_settings الفعلية في الإنتاج (الحد 50، التواصل اليومي 50، المهلة 30 ثانية، نافذة المشاهدات 30، المشابهة 10) | كل المنطق يقرأها من القاعدة — قيم البذر 0033/0034 |

---

## 11. مقارنة بنظام حقيقي ناضج (سوق إعلانات مبوبة/موردين — Opensooq نموذج المجال الأقرب)

**ما يملكه Micro بمستوى إنتاجي فعلي:**
- آلة نشر بمراجعة إدارية وثقة متدرجة وتوثيق مستندات ورقم موثق بقرار المدير (أنضج من كثير من الأسواق الناشئة التي تنشر بلا مراجعة).
- منع التكرار ببصمة صورة + عنوان منقّح، وحدود (50 إعلاناً، 60 كتابة/دقيقة، 50 مورداً/يوم)، ومؤشر keyset بلا تكرار/فقدان، وفلاتر مركبة بأعداد أبعاد صادقة (أعداد تستثني البعد نفسه — قلة من الأسواق تفعلها).
- عزل مالي صارم (لا دفع ولا سلة داخل النظام) بعقد صريح.

**ما لا تملكه Micro (فجوات نضج بلا إعادة تصميم):**
1. إشعارات خارج التطبيق (push/بريد) لقرارات المراجعة والحداثة (MKT-02).
2. أي قناة اتصال داخلية أو وسيط (Chat) — قرارات المالك تؤجلها صراحة (العقد §4).
3. تقييم/سمعة عامة — مؤجلة صراحة (العقد §5: «لا تقييمات نجوم… في Beta الأولى») — بديلها: توثيق + حداثة + سبب قرار.
4. لوحات أداء المورد (مقاييس المودeration SLA — §3.4 من العقد «هدف 48 ساعة» غير مقيس: لا طابع قياس عمر الطابور في الكود؛ `marketAdminQueue.ts` يعرض القائمة بلا عدّاد عمر أو تصعيد — **ملاحظة**: سياسة العقد قائمة كسياسة لكن قياسها غير مبني).
5. بحث متقدم (صرفي/مرادفات/تدقيق إملائي) — البحث LIKE مطبّع فقط (مقيد بوعي — `marketQuery.ts:68`).
6. أدوات مكافحة الاحتيال المتقدمة (كشف الأنماط، حدود IP للكتابة العامة) — يوجد الحد الأدنى المحروس فقط.

---

## 12. مقتطف Mermaid — المسارات والواجهات والجداول المبنية فعلاً للسوق

```mermaid
subgraph Market [السوق — المبني فعلاً]
  UI_Browse [M-01..M-09: /market + saved + notifications]
  UI_Vendor [S-01..S-10: /market/vendor + editor 3 خطوات + معاينة]
  UI_Admin [/admin/market: listings|reports|verification|categories]
  API_Public [/api/market/v2: ref, listings, categories, home, facets, my-location, listing/:id(+similar,saved,view,contact,report,reachability), safety]
  API_Vendor [/api/market/v2/vendor: profile, verification, install-invite, listings(+draft, media, submit, withdraw, confirm, republish, pause, restore, delete, quick-update)]
  API_Admin [/api/admin/market-v2: queue, listings(+decision, suspend, unsuspend), reports(+decision), verification(+document, decision), categories(+properties)]
  DB [(mk_vendor · mk_listing (+options/tiers/media/property_values) · mk_vendor_phone · mk_saved · mk_contact_event · mk_reachability · mk_report · mk_notification · mk_settings · mk_user_location · mk_user_market_state)]
  Cron [scheduledRun/scheduled handler → processMarketFreshness 25/30/55/60]
  UI_Browse --> API_Public --> DB
  UI_Vendor --> API_Vendor --> DB
  UI_Admin --> API_Admin --> DB
  Cron --> DB
  API_Vendor --> TrustRules [trustRules: recomputeTrust عند قبول/إيقاف فقط]
  TrustRules --> DB
end
```

**خلاصة الحكم الميداني للقسم:** السوق جزء حي مكتمل الوظائف الموصوفة ومقصود العزلة عن المال، ومساراته الثلاثة (باحث/مورد/إدارة) موصولة طرفاً بطرف بالأدلة أعلاه؛ تبقى فيه فجوة قاعدة واحدة جوهرية (MKT-01) وفجوتان تشغيليتان (النبضة غير المهياة والمسار اليدوي الناقص MKT-03) وفجوة نظافة بيانات في حذف الحساب (MKT-04)، وفجوة جسر تنبيهات مؤجلة بحكم قرار (MKT-02).

---

## إضافات الجولة الموازية — دمج تدقيقين مستقلين للأمر نفسه على الرأس نفسه

> بعد اكتمال هذه المسودة نُفِّذت جولة تدقيق موازية ثانية للأمر نفسه (`orders/integration-audit.md`) على الرأس نفسه (`5b683e683b80d09b23c665ee58fc580379e5dae6`) بخمسة وكلاء مستقلين وبالمنهجية نفسها (قراءة فقط، وأدلة مسار:سطر). يضيف هذا القسم نتائج الجولة الثانية **غير المغطاة أعلاه** بمعرفات تواصل تسلسل هذه المسودة، ويرافق كل نتيجةَ معرّفها الأصلي في جولتها «(ج2: …)». أُبقيت النتائج حرفياً كما وردت في مسودة جولتها بأدلتها. التاريخ: 21/12/2026.

**توفيق الجولتين (نتائج وُجدت في الجولتين معاً فلم تُكرر):** ج2 MKT-03 = MKT-01 (الثقة لا تُعاد عند قرار البلاغ) · ج2 MKT-05 = MKT-04 وMKT-05 (مسح بيانات السوق عند حذف الحساب) · ج2 MKT-07 = MKT-02 (عزل تنبيهات السوق عن الدفع والصندوق الموحد) · ج2 MKT-12 = MKT-06 (الشرط الميت في مسار الإرسال).

**ملاحظة علاقة:** MKT-12 أدناه (ج2) يكمّل MKT-03 أعلاه ولا يكرره: MKT-03 يوثق أن المسار اليدوي الإداري يُسقط نبضة السوق، وMKT-12 (ج2) يضيف أن الحداثة كلها معلقة على عامل خارج المستودع (cron + سر `SCHEDULED_RUN_TOKEN`) مع تناقض توثيقي حول تهيئته — البندان معاً يرسمان فجوة التشغيل الكاملة لنبضة السوق.

### النتائج الإضافية من الجولة الثانية

| **MKT-09** ‏(ج2: MKT-01) | تجاوز مراجعة الإدارة عبر «أوقف → عدّل → أعد الإظهار»: المحرر يكتب الأعمدة الحية للإعلان غير العام، و«أعد الإظهار» يعيد النشر مباشرة بلا مراجعة ولا فحص لتغيّر المحتوى | **مانعة للإطلاق** | `worker/domain/marketEditorDraft.ts:227` و`:233-245`؛ `worker/domain/marketListingLifecycle.ts:87-109`؛ `client/src/application/market/marketMyListingsView.ts:96` | `PUBLIC_LISTING_STATUSES = [published, needs_confirm]` وحدها (`marketEditorDraft.ts:31`) — فحفظ المسودة على إعلان `paused` (زر «تعديل» معروض له في الواجهة — `marketMyListingsView.ts:96`) يكتب العنوان/الوصف/الصور/القسم/الرقم مباشرة في أعمدة `mk_listing` الحية، ثم `restoreListing` يحوّل `paused → published` بفحص الحد وحده بلا أي مراجعة أو مقارنة محتوى — بينما العقد يوجب الاستئناف المباشر «فقط إذا لم يتغير المحتوى منذ الاعتماد وإلا فإلى المراجعة» (`docs/contracts/20-market-need-response-listing-moderation-contract.md:92`) | مورد «جديد» ينشر أي محتوى معدّل (حتى رقم هاتف جديد) بلا مراجعة إطلاقاً بعد أول إعلان مقبول — يفرّغ ضمان §17.3 («كل إعلان يُراجع قبل النشر») ويعرّض الباحثين لمحتوى مخالف | اجعل «أعد الإظهار» يقارن المحتوى بآخر اعتماد (بصمة أعمدة) ويرسل للمراجعة عند التغيير لغير الموثوق، أو اجعل الحفظ على `paused` يكتب في `revision_copy` كما يفعل مع `published` | قبل الإطلاق |
| **MKT-10** ‏(ج2: MKT-02) | تحرير الإعلان الموقوف إدارياً (`admin_suspended`) متاح خادمياً: الكتابة الحية مسموحة لهذه الحالة وفك الإيقاف ينشر مباشرة بلا معاينة المحتوى المعدل | **عالية** | `worker/domain/marketEditorDraft.ts:233-245`؛ `worker/domain/marketEditorRead.ts:26`؛ `worker/domain/marketAdminDecision.ts:296-310` | `readListingDraft` لا يمنع إلا `deleted` (`marketEditorRead.ts:26`)، و`updateListingDraft` يكتب الأعمدة الحية لأي حالة غير عامة ومنها `admin_suspended` (`marketEditorDraft.ts:227` و`:233`)، و`unsuspendListing` يعيد `published` بلا أي فحص محتوى (`marketAdminDecision.ts:305-308`)؛ الواجهة تخفي زر التعديل للموقوف إدارياً (`marketMyListingsView.ts:97`) لكن المسار مفتوح بنداء API مباشر على `/api/market/v2/vendor/listings/:id` | مورد عدّل محتوى إعلان أُوقف لمخالفة، ثم فك المدير الإيقاف فينشر المحتوى المعدل بلا مراجعة — يُبطل أثر قرار الإيقاف نفسه | امنع الكتابة الحية على `admin_suspended` خادمياً (409 `listing_state_admin_suspended`)، واجعل فك الإيقاف يعيد للمراجعة إذا تغيّر المحتوى منذ الإيقاف | قبل الإطلاق |
| **MKT-11** ‏(ج2: MKT-04) | «رفض في المراجعة اللاحقة» غائب كلياً من قاعدة الثقة: `isTrustedVendor` تحسب المقبولة والبلاغات المُثبتة فقط | **متوسطة** | `worker/domain/trustRules.ts:30-32`؛ أمر الموجة 5 نصّ عليه صراحة في القاعدة (`docs/market/orders/wave-5.md:23`) والكونسبت §17.3 (`micro-market-concept-v1.md:840`) | مورد موثوق تُرفض نسخه المعدلة مراراً يبقى موثوقاً إلى الأبد — مخالفة للمواصفة المعتمدة تضعف معنى الرجوع | أضف شرط الرجوع عند رفض مراجعة لاحقة (مثلاً: رفض قرار على `revision` يخفض إلى `new` عند إعادة الحساب) بقرار مالك لأنه تغيير قاعدة | قبل الإطلاق (قرار قاعدة) |
| **MKT-12** ‏(ج2: MKT-06) | الكشف اليومي (الحداثة 25/30/55/60) معلق على تشغيل خارج المستودع: عامل cron منفصل + سر `SCHEDULED_RUN_TOKEN`، **بلا بديل إداري لنبضة السوق**، مع تناقض توثيقي حول تهيئته | **متوسطة** | الباب الداخلي يرفض 503 إن غاب السر (`worker/api/scheduledRun.ts:71-74`) ويشغّل النبضتين معاً (`:86-91`)؛ العامل المنفصل بـcron `*/10` (`apps/prototype-web/scheduled-worker/src/index.ts:29` وwrangler.toml)؛ البديل الإداري يدير التوصيل وحده (`worker/api/deliveryV2.ts:140-147`)؛ `docs/operations/current-state.md:22` يقول «لا Cron Trigger مهيأ بعد» (تحديث 05/12) بينما `docs/delivery/reports/ops-log.md:22` (OP-15، 10/12) يوثق نشر `micro-scheduled-worker` بسرّه في الطرفين | إن لم يكن العامل المجدول حياً: لا تنبيهات حداثة ولا إخفاء 60 يوماً أبداً ولا يعلم أحد — إعلانات متقادمة تظهر إلى الأبد والمورد لا يُذكَّر؛ والقاعدة الفارغة (D-003) تجعل الانكشاف مؤجلاً حتى أول بيانات | (١) تحقق تشغيلي من المنسق (القسم 10)؛ (٢) أضف نبضة السوق إلى البديل الإداري اليدوي (`runDeliveryScheduledNow`) ليتساوى البابان | قبل الإطلاق (تشغيلي + سطر كود) |
| **MKT-13** ‏(ج2: MKT-08) | عدّاد المشاهدات قابل للتضخيم: نقطة عامة بلا جلسة و«مرة لكل جلسة عميل» سلوك واجهة فقط | **منخفضة** | `POST /v2/listing/:id/view` عام خلف حد الضيف فقط (`worker/api/marketDetailV2.ts:129-136` — التعليق نفسه يصرح بأن التفرد سلوك واجهة)؛ حد الضيف 120/دقيقة/IP (`worker/ratelimit.ts:33`)؛ موثقة «غير تجاري» بأمر MK-36 (`docs/market/reports/security-fix.md:23` و`:62`) | «شوهد N مرة» قابل للنفخ بطلبات متكررة (لا يمس الترتيب — المشاهدات خارج مفاتيح الترتيب الثلاثة `marketQuery.ts:134-135`)؛ أثره ثقة العرض لا الكسر | اربط العد بجلسة/معرّف زائر مؤقت (IP+UA مقطعين) أو اجعل النقطة idempotent لكل جلسة بتوقيع خفيف؛ أولوية منخفضة | بعد الإطلاق الأول |
| **MKT-14** ‏(ج2: MKT-09) | لا احتفاظ/تنظيف زمني لجداول سجل السوق: `mk_notification` و`mk_contact_event` و`mk_listing_view` تنمو بلا حدود، عكس صندوق التوصيل الذي ينظّف `network_notification` بأيام احتفاظ | **منخفضة** | التنظيف الزمني الوحيد في النبضة لـ`network_notification` حصراً (`worker/application/delivery/scheduledTask.ts:225-231`)؛ عمليات `DELETE FROM mk_*` في الإنتاج كلها مرتبطة بأفعال مستخدم لحظية (مسودات/محفوظة/دور الحساب — مثلاً `worker/domain/marketEditorDraft.ts:286-310` و`worker/api/accountRoles.ts:76-103`) ولا يوجد أي حذف زمني للجداول الثلاثة (تحقق بمسح `DELETE FROM mk_` في `worker/`) | نمو صامت للقاعدة مع الاستخدام (حدث تواصل لكل ضغطة، وصف مشاهدة لكل إعلان/يوم، وتنبيه لكل حدث) يرفع كلفة التشغيل على Neon بلا ضابط | أضف نبضة تنظيف بسياسة احتفاظ من `mk_settings` (نمط G-03 نفسه) لجداول السجل الثلاثة | لاحقاً |
| **MKT-15** ‏(ج2: MKT-10) | وسائط الإعلانات المحذوفة لا تُنظف: الحذف ناعم ولا يمس `media_object`/R2 | **منخفضة** | `deleteListing` يحدّث الحالة وحدها (`marketListingLifecycle.ts:128-131`)؛ لا مسار ينظف وسائط الإعلانات المحذوفة (إلغاء مسودة المورد يمسح وسائط المسودات فقط — `worker/api/accountRoles.ts:76-96`) | تخزين R2 يتراكم لصور إعلانات لن تُعرض أبداً (الحذف نهائي بلا تراجع S-09) | مهمة تنظيف مؤجلة للوسائط اليتيمة للإعلانات المحذوفة بعد مهلة أمان (مثلاً 30 يوماً) | لاحقاً |
| **MKT-16** ‏(ج2: MKT-11) | عدّاد «الإعلانات المقبولة» في بطاقة الإدارة يخالف قاعدة الثقة: يحتسب الموقوف إدارياً ذا تاريخ نشر، والقاعدة تستثنيه | **منخفضة** | `worker/domain/marketAdminListing.ts:74-75` (`status <> 'deleted' AND published_at IS NOT NULL`) مقابل `trustRules.ts:47` (`status NOT IN ('deleted','admin_suspended')`) | المدير يرى عدد مقبولات يخالف الرقم الذي تحسب به الترقية فعلاً — قرار تشغيلي مبني على رقم غير مطابق | وحّد الاستعلامين (استعمل شرط trustRules في بطاقة الإدارة) | بعد الإطلاق الأول |
| **MKT-17** ‏(ج2: MKT-13) | تباين مخارج الحالة للموقوف إدارياً: الحذف ممنوع عليه بينما السحب إلى المسودات متاح له (يفتح باب تحريره ثم إعادة الإرسال عبر المراجعة) | **منخفضة** | `deleteListing` يمنع `admin_suspended` (`marketListingLifecycle.ts:125-127`) بينما `withdrawListing` يحوّل أي حالة غير عامة — ومنها `admin_suspended` — إلى `draft` (`marketEditorDraft.ts:330-345`) | مورد يستطيع «إنقاذ» إعلان موقوف إدارياً بسحبه مسودة ثم إعادة إرساله (يعود للمراجعة فلا تجاوز)، لكن السلوك غير موثق وغير متناسق مع منع الحذف | وثّق القصد (مخرج E-17 «لا حالة بلا مخرج») أو وحّد: امنع السحب أيضاً على `admin_suspended` واجعل مخرجه فك الإيقاف الإداري وحده | بعد الإطلاق الأول |
