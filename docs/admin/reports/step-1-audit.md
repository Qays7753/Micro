# تقرير الخطوة 1 — الفحص قراءة فقط (بنود أ.11 السبعة)

**الخطوة:** 1 من ترتيب البناء (الجزء 18). **المرجع:** `docs/admin/admin-console-spec-v1.1.md` القسمان أ.11 وأ.7، وجزء 18 البند 1.
**التاريخ:** 12/12/2026. **الفرع:** `admin/step-1-audit` من `admin/build` (رأسه `4ec3bbd8` = رأس `main`).
**طبيعة هذه الخطوة:** وصف وقياس فقط. لا كود، ولا ترحيل، ولا اختبارات، ولا إعدادات، ولا اتصال بالإنتاج.

**ملاحظة منهجية:** كل الأدلة أدناه «مسار الملف ورقم السطر» على رأس `4ec3bbd8`. المسارات نسبية إلى جذر المستودع، والمسافة القصيرة `apps/prototype-web` مختصرة أحياناً بلا فقدان للدقة.

---

## بند 1 — جرد كل مسار إداري على الخادم، وهل يكتب في `network_audit_event`

آلية السجل: دالة واحدة `audit()` تكتب في `network_audit_event` بالأعمدة (الفاعل، action، object_type، object_id، result، meta_json، created_at) — `apps/prototype-web/worker/audit.ts:9-29`. **لا عمود «سبب» مستقل**؛ السبب يظهر فقط إن كُتب داخل `meta`.

### 1-أ. جدول المسارات الإدارية كاملة

**بوابات فحص المدير المستعملة اليوم (ثلاث، لا واحدة):**
- `requireAdmin(auth)` — `worker/api/adminPanel.ts:37-39` (يستعمله `/api/admin/panel/*` فقط).
- `auth.isAdmin` مباشرة — في `system.ts` و`marketReview.ts` و`reminders.ts` و`driverInvitations.ts` و`market.ts` و`deliveryV2.ts`.
- `adminDeliveryGated` = `isAdmin` **ثم** مفتاح `delivery_v2`/قائمة التجربة — `worker/api/deliveryV2Driver.ts:69-77` (ونسخه في `deliveryV2Execution.ts:90-98` و`deliveryV2Part4a.ts:70-78` و`deliveryV2Booking.ts` داخل الملف). الدليل أن المدير خارج قائمة التجربة يُحجب: `deliveryV2Access` لا تعرف «مديراً» إطلاقاً — `worker/application/delivery/settings.ts:156-167`. (هذا هو الخلل الموثق أ.9، ليس بند قياس جديد.)

| # | المسار | الملف: السطر | فحص المدير | يكتب في السجل؟ | السبب إلزامي؟ | الموضوع المسجّل |
|---|---|---|---|---|---|---|
| 1 | GET `/api/admin/panel/queues` | `routes.ts:336-339` ← `adminPanel.ts:56` | `requireAdmin` (`adminPanel.ts:57`) | **لا** (قراءة؛ لا استدعاء `audit` في الدالة 56-167) | لا يوجد (قراءة) | — (يقرأ 7 طوابير + أرقاماً تشغيلية) |
| 2 | GET `/api/admin/panel/user-search` | `routes.ts:340-343` ← `adminPanel.ts:175` | `requireAdmin` (`176`) | **لا** (قراءة حساسة بلا تسجيل) | لا يوجد (قراءة) | — |
| 3 | GET `/api/admin/panel/decisions` | `routes.ts:344-347` ← `adminPanel.ts:245` | `requireAdmin` (`246`) | **لا** (قراءة السجل نفسه) | لا يوجد (قراءة) | — |
| 4 | POST `/api/admin/panel/identities/:id/suspend` | `routes.ts:348-354` ← `adminPanel.ts:291` | `requireAdmin` (`292`) | **نعم** — `adminPanel.ts:328-339`، `identity_suspended`، `network_identity`، `meta={reason}` | **نعم** ≥4 أحرف (`294-295`) | `network_identity` |
| 5 | POST `/api/admin/panel/identities/:id/lift-suspension` | `routes.ts:358-364` ← `adminPanel.ts:353` | `requireAdmin` (`357`) | **نعم** — `adminPanel.ts:381-398`، `identity_suspension_lifted`، `meta={reason}`، ذرّي مع الإعادة | **نعم** ≥4 أحرف (`358-360`) | `network_identity` |
| 6 | POST `/api/admin/panel/delivery/requests/:id/admin-cancel` | `routes.ts:365-371` ← `adminPanel.ts:453` | `requireAdmin` (`454`) | **نعم** — `adminPanel.ts:486-492`، `admin_booking_cancelled`، `delivery_booking`، `meta={reason, from}`، ذرّي (`472-493`) | **نعم** ≥4 أحرف (`455-457`) | `delivery_booking` |
| 7 | GET `/api/admin/settings/:key` | `routes.ts:228-232` ← `system.ts:158` | `isAdmin` (`163`) | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 8 | PUT `/api/admin/settings/:key` | `routes.ts:233-240` ← `system.ts:173` | `isAdmin` (`178`) | **نعم** — `system.ts:186-197`، `admin_setting_update`، `network_settings`، `meta={key}` فقط | **لا يوجد حقل** (ولا قيمة قبل/بعد؛ `putSetting` يحفظ الجديد والفاعل فقط — `db/db.ts:140-152`) | `network_settings` (المفتاح) |
| 9 | POST `/api/admin/reminders/due` | `routes.market.ts:185-191` ← `reminders.ts:131` | `isAdmin` (`132`) | **لا** (يستدعي `processDueReminders` فقط؛ لا `audit`) | لا يوجد حقل | — (معالج التذكيرات) |
| 10 | POST `/api/admin/driver-invitations` | `routes.delivery.ts:31-37` ← `driverInvitations.ts:36` | `isAdmin` (`40`) | **نعم** — `driverInvitations.ts:55-66`، `driver_invitation_created`، `meta={expiresAt}` | لا يوجد حقل | `driver_invitation` |
| 11 | DELETE `/api/admin/driver-invitations/:code` | `routes.delivery.ts:38-44` ← `driverInvitations.ts:125` | `isAdmin` (`129`) | **نعم** — `driverInvitations.ts:150-160`، `driver_invitation_cancelled`، بلا `meta` | لا يوجد حقل | `driver_invitation` |
| 12 | POST `/api/admin/delivery-v2/scheduled/run` | `deliveryV2.ts:163-170` | `isAdmin` مضمّن (`166`) | **لا** (يشغّل المعالج المجدول فقط؛ أثره في سجلات الحجوزات والإشعارات لا في `network_audit_event`) | لا يوجد حقل | — |
| 13 | GET `/api/market/admin/ops-counts` | `routes.market.ts:64-67` ← `market.ts:675` | `isAdmin` (`676`) | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 14 | GET `/api/market/review/queue` | `routes.market.ts:149-152` ← `marketReview.ts:61` | `isAdmin` (`62`) | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 15 | POST `/api/market/review/profile/:id` | `routes.market.ts:153-159` ← `marketReview.ts:177` | `isAdmin` (`178`) | **نعم** — `marketReview.ts:228-239`، `review_profile_suspend|unsuspend`، `supplier_profile`، `meta={reason}` (مع `market_moderation_event` `216` وإشعار المورد `217-227`) | **مزدوج:** الإيقاف إلزامي (`191-193`)، **الإعادة (unsuspend) ليست إلزامية** (`181-184` يقبل null) | `supplier_profile` |
| 16 | POST `/api/market/review/listing/:id` | `routes.market.ts:160-166` ← `marketReview.ts:244` | `isAdmin` (`245`) | **نعم** — `marketReview.ts:434-445`، `review_listing_*`، `supplier_listing`، `meta={reason}` (مع حدث مراجعة `422` وإشعار `423-433`) | **نعم** لـ`changes_requested`/`reject`/`admin_suspend` (`259-261`)؛ القبول بلا سبب | `supplier_listing` |
| 17 | POST `/api/market/review/media/:mediaId` | `routes.market.ts:167-173` ← `marketReview.ts:450` | `isAdmin` (`451`) | **نعم** — `marketReview.ts:484-494`، `review_media_approve|reject`، `media_object`، **بلا `meta` إطلاقاً (السبب لا يُحفظ في السجل حتى لو أُرسل)** | **لا** (لا تحقق؛ والواجهة بلا حقل سبب للصور — `client/src/pages/MarketReview.tsx:564-582`) | `media_object` |
| 18 | POST `/api/market/review/report/:id` | `routes.market.ts:176-182` ← `marketReview.ts:512` | `isAdmin` (`513`) | **نعم** — `marketReview.ts:565-576`، `review_report_*`، `market_report`، `meta={reason}` | **نعم** (`520-524`) | `market_report` |
| 19 | GET `/api/admin/delivery-v2/queue` | `deliveryV2Driver.ts:412` (`getQueue:210`) | `adminDeliveryGated` (`69-77`) | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 20 | GET `/api/admin/delivery-v2/applications` | `deliveryV2Driver.ts:413` (`218`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 21 | GET `/api/admin/delivery-v2/applications/:id` | `deliveryV2Driver.ts:414` (`226`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 22 | POST `/api/admin/delivery-v2/applications/:id/accept` | `deliveryV2Driver.ts:415` (`232`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:236-246`، `delivery_v2_application_accepted`، `driver_profile`، **بلا `meta`** | **لا** للقبول (بدله قرار لكل وثيقة إلزامي: `driverAdminReview.ts:378-380`) | `driver_profile` |
| 23 | POST `/api/admin/delivery-v2/applications/:id/reject` | `deliveryV2Driver.ts:416` (`251`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:255-265`، `delivery_v2_application_rejected`، **بلا `meta` (السبب لا يصل السجل)** | **نعم** 3-300 حرف — `driverAdminReview.ts:450-452` (يُحفظ في `review_reason` وحدث السائق والإشعار) | `driver_profile` |
| 24 | GET `/api/admin/delivery-v2/changes/:id` | `deliveryV2Driver.ts:417` (`270`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 25 | POST `/api/admin/delivery-v2/changes/:id/accept` | `deliveryV2Driver.ts:418` (`276`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:279-289`، `delivery_v2_profile_edit_accepted`، **بلا `meta`** | **لا** للقبول | `driver_profile_change` |
| 26 | POST `/api/admin/delivery-v2/changes/:id/reject` | `deliveryV2Driver.ts:419` (`294`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:297-307`، `delivery_v2_profile_edit_rejected`، **بلا `meta`** | **نعم** 3-300 — `driverAdminReview.ts:684-686` | `driver_profile_change` |
| 27 | GET `/api/admin/delivery-v2/drivers` | `deliveryV2Driver.ts:420` (`312`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 28 | GET `/api/admin/delivery-v2/drivers/:id` | `deliveryV2Driver.ts:421` (`324`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 29 | GET `/api/admin/delivery-v2/drivers/:id/suspend-impact` | `deliveryV2Driver.ts:422` (`330`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 30 | POST `/api/admin/delivery-v2/drivers/:id/suspend` | `deliveryV2Driver.ts:423` (`336`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:340-350`، `delivery_v2_driver_suspended`، **بلا `meta` (السبب لا يصل السجل)** | **نعم** 3-300 — `driverAdminDrivers.ts:390-392` | `driver_profile` |
| 31 | POST `/api/admin/delivery-v2/drivers/:id/reactivate` | `deliveryV2Driver.ts:424` (`355`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:358-368`، `delivery_v2_driver_reactivated`، **بلا `meta`** | **نعم** 3-300 — `driverAdminDrivers.ts:493-495` | `driver_profile` |
| 32 | POST `/api/admin/delivery-v2/drivers/:id/warn` | `deliveryV2Driver.ts:425` (`373`) | `adminDeliveryGated` | **نعم** — `deliveryV2Driver.ts:376-386`، `delivery_v2_driver_warned`، **بلا `meta` (النص لا يُحفظ في السجل)** | **النص إلزامي** 3-300 — `driverAdminDrivers.ts:531` | `driver_profile` |
| 33 | GET `/api/admin/delivery-v2/search` | `deliveryV2Driver.ts:426` (`391`) | `adminDeliveryGated` | **لا** (قراءة حساسة — بحث بالرقم الوطني واللوحة A-14 — بلا تسجيل) | لا يوجد (قراءة) | — |
| 34 | GET `/api/admin/delivery-v2/cases` | `deliveryV2Execution.ts:527` (`380`) | `adminDeliveryGated` (`90-98`) | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 35 | GET `/api/admin/delivery-v2/cases/:caseId` | `deliveryV2Execution.ts:528` (`396`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 36 | POST `/api/admin/delivery-v2/cases/:caseId/close` | `deliveryV2Execution.ts:529` (`401`) | `adminDeliveryGated` | **نعم** — `deliveryV2Execution.ts:410-420`، `delivery_v2_case_closed`، `delivery_admin_case`، **بلا `meta` (الملاحظة لا تصل السجل)** | **الملاحظة إلزامية** 3-300 — `adminCases.ts:682-684` (إغلاق بلاغ؛ داخلية) | `delivery_admin_case` |
| 37 | POST `/api/admin/delivery-v2/cases/:caseId/no-show-decision` | `deliveryV2Execution.ts:530` (`424`) | `adminDeliveryGated` | **نعم** — `deliveryV2Execution.ts:436-447`، `delivery_v2_no_show_decision`، `meta={decision}` فقط | **الملاحظة إلزامية** — `adminCases.ts:497-499` | `delivery_admin_case` |
| 38 | POST `/api/admin/delivery-v2/bookings/:bookingId/close` | `deliveryV2Execution.ts:531` (`451`) | `adminDeliveryGated` | **نعم** — `deliveryV2Execution.ts:467-471`، `delivery_v2_admin_closed_booking`، `meta={result, countedOn, …impact}` | **الملاحظة إلزامية** 3-300 — `adminCases.ts:384-386` (تصل الطرفين) | `delivery_booking` |
| 39 | POST `/api/admin/delivery-v2/notify` | `deliveryV2Execution.ts:532` (`475`) | `adminDeliveryGated` | **نعم** — `deliveryV2Execution.ts:486-496`، `delivery_v2_admin_alert`، `driver_profile` أو `network_project`، **بلا `meta` (النص لا يُحفظ)** | **النص إلزامي** — `adminCases.ts:718-721` (`adminNotifyDriver`) | `driver_profile` / `network_project` |
| 40 | GET `/api/admin/delivery-v2/projects/:projectId` | `deliveryV2Execution.ts:533` (`500`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 41 | POST `/api/admin/delivery-v2/cases/:caseId/rating-decision` | `deliveryV2Part4a.ts:305` (`218`) | `adminDeliveryGated` (`70-78`) | **نعم** — `deliveryV2Part4a.ts:232-243`، `delivery_v2_admin_rating_decision`، `meta={decision, bookingNo, removed}` | **الملاحظة إلزامية** — `deliveryV2Part4a.ts:222` + `adminCases.ts:590-593` (A-10) | `delivery_admin_case` |
| 42 | GET `/api/admin/delivery-v2/flags` | `deliveryV2Part4a.ts:306` (`248`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 43 | POST `/api/admin/delivery-v2/flags/ignore` | `deliveryV2Part4a.ts:307` (`254`) | `adminDeliveryGated` | **نعم** — `deliveryV2Part4a.ts:268-279`، `delivery_v2_admin_flags_ignored`، `meta={ignored, side}` | **لا يوجد حقل سبب** | `delivery_flag` |
| 44 | GET `/api/admin/delivery-v2/documents` | `deliveryV2Part4a.ts:308` (`284`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 45 | GET `/api/admin/delivery-v2/route-requests` | `deliveryV2Part4a.ts:309` (`290`) | `adminDeliveryGated` | **لا** (قراءة) | لا يوجد (قراءة) | — |
| 46 | POST `/api/admin/delivery-v2/projects/:projectId/suspend` | `deliveryV2Booking.ts:676` (`609`) | `adminDeliveryGated` (داخل الملف) | **نعم** — `deliveryV2Booking.ts:618-629`، `delivery_v2_project_suspended`، `network_project`، `meta=impact` (لا يتضمن السبب) | **نعم** 3-300 — `bookingRespond.ts:448-454` (يُحفظ في `delivery_suspended_reason` ويصل المالك) | `network_project` |
| 47 | POST `/api/admin/delivery-v2/projects/:projectId/restore` | `deliveryV2Booking.ts:677` (`633`) | `adminDeliveryGated` | **نعم** — `deliveryV2Booking.ts:635-645`، `delivery_v2_project_delivery_restored`، **بلا `meta`** | **لا يوجد حقل سبب** (`restoreProjectDelivery` بلا معامل سبب — `bookingRespond.ts:537-543`) | `network_project` |

**ملحوظة نطاق:** هذا الجرد يغطي المسارات التي يفحصها الخادم للمدير فقط. مسارات مثل `POST /api/driver/invitation/:code` (استهلاك الدعوة من السائق) ليست مسارات إدارية وإن كتبت في السجل (`driverInvitations.ts:104-114`).

### 1-ب. ما لا يكتب في السجل، وما ينقصه

**مسارات إدارية لا تكتب في `network_audit_event` أصلاً (كلها فعل إداري حقيقي أو قراءة حساسة):**

| المسار | ما ينقصه |
|---|---|
| POST `/api/admin/reminders/due` | سطر تسجيل يشغّلَ المعالج (من، متى) |
| POST `/api/admin/delivery-v2/scheduled/run` | سطر تسجيل للتشغيل اليدوي (من، متى) — الأثر يقع في سجلات الحجوزات لا في السجل الإداري |

**مسارات تكتب في السجل لكن بلا سبب أو بلا القيم:** (تفصيلها في البند 6)

- كل قرارات التوصيل v2 السبعة بلا `meta.reason` في السجل (رفض التقديم، رفض التعديل، إيقاف السائق، إعادته، تنبيهه، إغلاق البلاغ، قرار «لم يحضر»): السبب/الملاحظة إلزامية في الشاشة لكنها تُحفظ في جداول العمل (`review_reason`، `suspended_reason`، `resolution_note`، `driver_event`) وتصل الأطراف، **ولا تظهر في `network_audit_event`** — أي أن «سجل القرارات» في `/admin` (`adminDecisionsLog` — `adminPanel.ts:245-280`، والعمود `reason` من `meta.reason` فقط `276`) يعرضها بلا سبب.
- رفض صورة السوق: السبب اختياري أصلاً ولا يُكتب في `meta` السجل (`marketReview.ts:484-494`).
- إعادة تفعيل مورد السوق (`unsuspend`): السبب غير إلزامي (`marketReview.ts:181-184`).
- تجاهل الإشارات المتكررة وإعادة حجز مشروع: بلا حقل سبب أصلاً (`deliveryV2Part4a.ts:254-281`، `deliveryV2Booking.ts:633-647`).
- تغيير الإعدادات: بلا سبب وبلا قيمة قبل/بعد في السجل (`system.ts:186-197`) — رغم أن أ.7/أ.8 تجعله من الحساسة.
- **قراءات إدارية حساسة بلا تسجيل:** بحث المستخدمين بالاسم/الهاتف (`adminPanel.ts:175-238`)، وبحث A-14 بالرقم الوطني واللوحة (`deliveryV2Driver.ts:391-395`)، وتفاصيل التقديم بما فيها الوثائق (`deliveryV2Driver.ts:226-229`). (تسجيل القراءة الحساسة «مؤجل — النسخة النهائية» في أ.10/9.7، لكنه يُذكر هنا لأن السؤال «أي إجراء إداري لا يكتب في السجل» يقتضي إثبات وجوده.)

---

## بند 2 — طابور المركبات: هل تُراجع المركبة «بانتظار المراجعة» داخل A-03؟

**الجواب: لا.** والطابور في `/admin` اليوم **طابور بلا قرار أصلاً**:

- مصدر الطابور: `driver_vehicle` بحالة `pending` وملف سائقه في (`submitted`,`approved`,`under_review`) — `adminPanel.ts:86-91`؛ وعرضه في الواجهة بعنوان «مركبات بانتظار المراجعة» — `client/src/pages/admin/AdminPanel.tsx:52`، وعناصره **أعمار فقط بلا روابط ولا شاشة قرار** — `AdminPanel.tsx:214-218`.
- في A-03 تُعرض بيانات المركبة (النوع واللوحة) ضمن معاينة التقديم — `worker/application/delivery/driverAdminReview.ts:234-236`، ووثيقة ملكية المركبة تُراجع ضمن وثائق التقديم (`vehicle_ownership` إحدى الوثائق — `driverApplication.ts:232-237`). **لكن قبول التقديم لا يغيّر حالة سجل المركبة**: `acceptApplication` يحدّث `driver_profile` والوثائق فقط — `driverAdminReview.ts:391-403` — ولا يوجد أي `UPDATE` على حالة `driver_vehicle` فيه.
- الدليل المعاكس: عند إرسال التقديم/إعادة الإرسال تُضبط المركبة على `pending` — `driverApplication.ts:84-86` — وتبقى كذلك بعد القبول؛ وفي قبول **تعديل الملف** (A-04) فقط تُنشأ/تُحدَّث المركبة (`insert` بحالة `approved` — `driverAdminReview.ts:597`؛ أو `update` بلا مساس بالحالة `603`).
- **لا يوجد أي مسار إداري يقرر في مركبة بذاتها** (جرد البند 1 لا يحوي مساراً واحداً للمركبات؛ ومسح `driver_vehicle` في `worker/api` و`worker/application` لا يظهر إلا قوائم وقراءات).

**النتيجة لمقصد أ.11/أ.5:** لا «نعم» ولا «لا» بالمعنى الذي افترضته المواصفة: المركبة لا تُراجع في A-03 قراراً، ولا تملك شاشة قرار في `/admin` — إنما سجل معلق بلا مستهلك. قرار «نوع منفصل كما في أ.4» أو «القرار في A-03» كلاهما يحتاج تصريحاً من المالك (انظر التوصيات والأسئلة).

---

## بند 3 — التكرار بين طوابير `/admin` وشاشات v2 ومراجعة السوق

الطوابير السبعة في `/admin` (`adminPanel.ts:56-167`) **قراءة فقط** (عناوين وأعمار، بلا روابط ولا قرارات — `AdminPanel.tsx:200-222`)، وتتكرر مع مصادر القرار الفعلية:

| الطابور في `/admin` | مصدره (استعلام اللوحة) | أين يظهر أيضاً | أيهما المرجع |
|---|---|---|---|
| طلبات سائقين قيد المراجعة (`driverApplications`) | `driver_profile` بحالة `submitted` فقط — `adminPanel.ts:75-79` | A-02: `GET /api/admin/delivery-v2/applications` بحالة (`submitted` **أو** `under_review`) + التعديلات `driver_profile_change` — `driverAdminReview.ts:130-131` والعدّادات `55-64` | **A-02 (v2) هو المرجع**؛ والعدّان غير متطابقين (استعلام اللوحة أضيق) |
| وثائق سائقين بانتظار المراجعة (`driverEvidence`) | `driver_evidence` بحالة `pending` لملفات في (`submitted`,`approved`,`under_review`) — `adminPanel.ts:80-85` | تُراجع فعلياً داخل A-03 (قرار لكل وثيقة — `driverAdminReview.ts:378-392`) | **A-03 (v2) هو المرجع**؛ ولا طابور وثائق مستقلاً اليوم في v2 |
| مركبات بانتظار المراجعة (`driverVehicles`) | `driver_vehicle` بحالة `pending` — `adminPanel.ts:86-91` | لا مكان آخر (البند 2) | **لا مرجع** — طابور معلّق بلا قرار |
| إعلانات بانتظار المراجعة (`marketListings`) | `supplier_listing` بحالة `submitted` أو `revision_status` في (`submitted`,`renewal_requested`) — `adminPanel.ts:59-64` | مراجعة السوق: `GET /api/market/review/queue` بالاستعلام نفسه تقريباً — `marketReview.ts:68-73` | **MarketReview هو المرجع** (القرار فيه: `reviewListing`) |
| صور إعلانات بانتظار المراجعة (`marketMedia`) | `media_object` بحالة `pending` — `adminPanel.ts:65-69` | مراجعة السوق: `marketReview.ts:74-80` | **MarketReview هو المرجع** (دمج الصور في مراجعة الإعلان معتمد في أ.5) |
| بلاغات مفتوحة (`marketReports`) | `market_report` بحالة `open` — `adminPanel.ts:70-74` | مراجعة السوق: `marketReview.ts:81-85` | **MarketReview هو المرجع** (والقرار موجود على الخادم لكن **بلا واجهة** — البند 6) |
| بلاغات حجز مفتوحة (`openCases`) | `delivery_admin_case` غير المحلولة، **كل الأنواع** — `adminPanel.ts:92-96` | A-08: `GET /api/admin/delivery-v2/cases?kind=` مع فلاتر الأنواع — `deliveryV2Execution.ts:380-394` و`adminCases.ts:113-143` | **A-08 (v2) هو المرجع**؛ وA-01 يجمعها كلها أصلاً (`deliveryV2Driver.ts:210-215` يقرأ `readAdminQueue`) |

**ملاحظة قياس على التكرار:** لا يوجد تجميع واحد اليوم («بانتظارك» غير موجود بعد)، والتكرار الحقيقي في العدّ لا في القرار: العنصر نفسه يُعدّ في لوحة `/admin` وفي شاشة القسم. وعدّادان غير متطابقين فعلياً (طلبات السائقين أعلاه). قاعدة أ.4 «لا يُعدّ العنصر مرتين» ستُبنى على المصادر نفسها، والمرجع دائماً شاشة القسم لا طوابير `/admin`.

---

## بند 4 — هل لتوثيق المورد طابور وشاشة قرار اليوم؟

**الجواب: لا.** ولا مفهوم «توثيق مورد» في البيانات أصلاً:

- مراجعة ملفات الموردين **أُلغيت** (قرار Q4/Q28): `reviewProfile` لا يقبل سوى `suspend`/`unsuspend` والتعليق صريح «لا مراجعة للملفات» — `marketReview.ts:57-60` و`168-193`؛ وطابور المراجعة يعيد الموردين النشطين/الموقوفين «للإيقاف/الرفع الإداري فقط» — `marketReview.ts:63-67`؛ والواجهة تقول: «لا مراجعة للملفات — التفعيل بإكمال الملف والشروط» — `MarketReview.tsx:239-243`.
- لا عمود توثيق/verified على `supplier_profile` ولا أي مفهوم موثّق في كود السوق (مسح `worker/api/market*.ts` و`worker/db` بلا نتيجة). ما يوجد فعلاً هو **اتصال تحقق المورد مسجَّل مع قبول أول إعلان** — `marketReview.ts:282-316` وعمود `verification_call_at` على الإعلان — وهو جزء من مراجعة الإعلان، لا طابور توثيق للمورد.
- المواصفة نفسها تشير في المرجع إلى «السوق S-04» — `admin-console-spec-v1.1.md:860-867` — وملف المواصفة المشار إليه (`micro-market-ux-spec-v1.md`) غير موجود في المستودع (فُحص جذر `docs/` كاملاً؛ الإشارة الوحيدة له في المواصفة الإدارية نفسها).

**النتيجة:** حكم أ.11 البند 4 ينطبق: «إن لا: لا يُبنى في النسخة الأساسية، ويُحذف بنده من الشريط الجانبي ومن أ.4». هذا تعديل على الجزء أ يحتاج قرار المالك قبل الخطوة 4 (انظر الأسئلة).

---

## بند 5 — هل تعرض A-09 حجزاً ليس لدى الإدارة؟

**الجواب: لا.** A-09 شاشة حالة إدارية، لا شاشة حجز:

- الصفحة تُفتح بمعرّف **حالة** (`caseId`) فقط — `client/src/pages/delivery/AdminCaseDetailPage.tsx:29-45` (`fetchAdminCase(caseId)`) — والخادم يقرأها من `delivery_admin_case` ويرفع 404 إن لم توجد — `adminCases.ts:207-217` (`getAdminCase`).
- لا يوجد أي مسار إداري لقراءة حجز برقمه: جرد البند 1 لا يحوي `GET …/bookings/:bookingId` إدارياً؛ المسار الوحيد بالحجز هو `POST /bookings/:bookingId/close` (إجراء لا عرض). المسودة التفصيلية للحجز (`loadExecutionBooking`) تُستعمل داخلياً في القرارات.
- أي حجز «ليس لدى الإدارة» (بلا صف في `delivery_admin_case`) لا يمكن للمدير فتحه اليوم إلا من شاشات الأطراف — وهذا مسموح بالثوابت؟ لا: الأطراف يرون شاشاتهم بجلساتهم. **إذن لا عرض إدارياً لحجز خارج الحالات.**

**النتيجة لمقصد أ.6:** خيار المواصفة «الشاشة نفسها بلا شريط قرار» **غير متاح من دون بناء نقطة عرض إدارية للحجز** (اليوم غير موجودة). يُعرض هذا على المالك مع الخطوة 5.

---

## بند 6 — حقول السبب اليوم في كل شاشة قرار، وأيها بلا سبب

| الشاشة (القرار) | حقل السبب في الواجهة | إلزامية الخادم | السبب في `network_audit_event`؟ |
|---|---|---|---|
| `/admin` إيقاف هوية (`AdminUserSearch.tsx:125`) | نعم «السبب (إلزامي)» | نعم ≥4 — `adminPanel.ts:294-295` | **نعم** في `meta` (`328-339`) |
| `/admin` إعادة هوية | نعم (نفس الحقل) | نعم ≥4 — `358-360` | **نعم** (`381-398`) |
| `/admin` إلغاء حجز إداري (`AdminCancelBooking.tsx:56`) | نعم «السبب (إلزامي)» | نعم ≥4 — `455-457` | **نعم** (`486-492`) |
| `/admin/settings` تغيير إعداد (`AdminSettingsPage.tsx`) | **لا حقل** | لا يوجد | يُكتب الحدث **بلا سبب وبلا قيم** — `system.ts:186-197` |
| MarketReview إعلان: طلب تعديل/رفض (`MarketReview.tsx:389-396`) | نعم «سبب القرار» (حقل واحد للثلاثة) | نعم للسلبية والتعديل والإيقاف الإداري — `marketReview.ts:259-261` | **نعم** (`434-445`) |
| MarketReview إعلان: قبول | الحقل نفسه اختياري | لا (القبول بلا سبب) | يُكتب بلا سبب |
| MarketReview مورد: إيقاف (`MarketReview.tsx:259-275`) | نعم «(إلزامي للإيقاف)» | نعم — `191-193` | **نعم** (`228-239`) |
| MarketReview مورد: رفع الإيقاف (`280-284`) | الحقل نفسه، **غير مفروض** | **لا** (`181-184` يقبل null) | يُكتب والسبب قد يكون null |
| MarketReview صورة: رفض (`576-578`) | **لا حقل** | لا (السبب غير مطلوب) | يُكتب الحدث **بلا meta إطلاقاً** (`484-494`) |
| MarketReview بلاغ: القرار الأربعة (acknowledge/request_information/restrict/close) | **لا واجهة قرار أصلاً** — البلاغات معروضة للقراءة فقط (`584-598`) | نعم، السبب إلزامي — `520-524` | **نعم** (`565-576`) لكن لا طريق من الواجهة |
| A-03 رفض تقديم (`AdminDriverReviewPage.tsx:332-334`) | نعم مع تلميح | نعم 3-300 — `driverAdminReview.ts:450-452` | **لا** — السجل بلا `meta` (`deliveryV2Driver.ts:255-265`) |
| A-03 قبول تقديم | لا حقل (قرار لكل وثيقة إلزامي بدلاً منه) | القرار على الوثائق إلزامي — `378-380` | لا (بلا meta) |
| A-04 رفض تعديل ملف (`AdminProfileChangePage.tsx:133-138`) | نعم | نعم 3-300 — `684-686` | **لا** (`297-307`) |
| A-04 قبول التعديل | لا حقل | لا | لا |
| A-07 إيقاف سائق (`AdminSuspendDriverPage.tsx:95-106`) | نعم، والزر مقفول حتى 3 أحرف | نعم 3-300 — `driverAdminDrivers.ts:390-392` | **لا** (`340-350`) |
| A-06 إعادة تفعيل سائق (`AdminDriverLogPage.tsx:401`) | نعم | نعم 3-300 — `493-495` | **لا** (`358-368`) |
| A-16/A-06 تنبيه سائق | نعم (نص التنبيه) | النص إلزامي — `531` | **لا** (`376-386`) |
| A-09 إغلاق حجز (ملاحظة للطرفين) (`AdminCaseDetailPage.tsx:226-253`) | نعم، مقفول حتى 3 أحرف | نعم 3-300 — `adminCases.ts:384-386` | **لا** — `meta` بلا ملاحظة (`467-471`) |
| A-10 قرار اعتراض تقييم | نعم (ملاحظة إلزامية) | نعم — `deliveryV2Part4a.ts:222` + `adminCases.ts:590-593` | **لا** — `meta={decision, bookingNo, removed}` بلا ملاحظة (`232-243`) |
| A-10 قرار «لم يحضر» (ثبّت/ألغِ) | نعم (ملاحظة) | نعم — `adminCases.ts:497-499` | **لا** — `meta={decision}` فقط (`436-447`) |
| A-08 إغلاق بلاغ (ملاحظة داخلية) | نعم | نعم — `682-684` | **لا** (`410-420`) |
| A-11 تجاهل إشارات متكررة | **لا حقل** | لا يوجد | يُكتب الحدث بلا سبب (`268-279`) |
| A-15 إيقاف حجز توصيل مشروع (`QuickProjectPages.tsx:98-109`) | نعم، مقفول حتى 3 أحرف | نعم — `bookingRespond.ts:448-454` | **لا** — `meta=impact` بلا سبب (`618-629`) |
| A-15 إعادة حجز المشروع | **لا حقل** | لا يوجد | يُكتب بلا سبب (`635-645`) |

**الخلاصة:** السبب موجود وإلزامي في معظم القرارات السلبية والحساسة في **الشاشة والخادم**، لكنه **لا يصل إلى `network_audit_event` إلا في قرارات `/admin/panel` الثلاثة وقرارات السوق الخمسة**. أما ما بلا سبب أصلاً فهي: تغيير الإعدادات، رفض صورة السوق، رفع إيقاف المورد، تجاهل الإشارات، إعادة حجز المشروع، وكل «قبول/إعادة/قرار» لا تحكمه قاعدة سلبية (وهذا متسق مع أ.7 التي توجب السبب على الحساس تحديداً).

---

## بند 7 — مسار إيقاف المورد في السوق وإعادته، ومسار إيقاف الحساب وإعادته، وهل يكتبان في السجل

### 7-أ. إيقاف المورد في السوق وإعادته (منفصل عن إيقاف الحساب — كما قرر المالك في أ.10 س6)

- **الإيقاف:** `POST /api/market/review/profile/:id` بـ`action=suspend` — `marketReview.ts:177-215`. سبب إلزامي (`191-193`)، فحص عدم مراجعة الذات (`202`)، يخزن `supplier_profile.status='suspended'` و`review_reason` (`204-209`)، **يكتب في `market_moderation_event`** (`216`)، يخطر المورد (`217-227`)، **ويكتب في `network_audit_event`** (`228-239`: `review_profile_suspend`، `supplier_profile`، `meta={reason}`). الأثر: اختفاء إعلاناته من التصفح العام فوراً (البوابة تشترط مورداً `active` — `tryPublish` `101-115`، والتصفح كذلك).
- **الإعادة:** المسار نفسه بـ`action=unsuspend` — `marketReview.ts:210-215` — يعيد الحالة إلى `active`. **السبب غير إلزامي** (`181-184`)، يكتب حدث مراجعة وإشعاراً وسجل تدقيق `review_profile_unsuspend` بـ`meta={reason: null?}` (`228-239`).
- الدخول من الواجهة: MarketReview قسم «الموردون» (`MarketReview.tsx:241-289`).

### 7-ب. إيقاف الحساب (الهوية) وإعادته

- **الإيقاف:** `POST /api/admin/panel/identities/:id/suspend` — `adminPanel.ts:291-341`. سبب إلزامي ≥4 (`294-295`)، يرفض إيقاف حساب إدارة (`307-309`)، يمنع التكرار بـ409 (`310-314`)، يسجل في `identity_suspension` (`316-321`)، **يسحب كل الجلسات فوراً** (`324-327`)، **ويكتب في `network_audit_event`** (`328-339` بـ`meta={reason}`). لا يلغي حجوزات جارية (قرار «ج»).
- **الإعادة:** `POST /api/admin/panel/identities/:id/lift-suspension` — `adminPanel.ts:353-436`. سبب إلزامي ≥4 (`358-360`)، الإعادة والسجل **في معاملة واحدة ذرية** (`391-398`)، تقرير صادق بالأدوار التي تعود (`408-435`). **يكتب في السجل** (`identity_suspension_lifted` بـ`meta={reason}`).

**الجواب المختصر:** كلا المسارين موجودان، ومنفصلان (إيقاف المورد لا يوقف الهوية والعكس)، **وكلاهما يكتب في السجل**؛ الفارق الوحيد: سبب الإعادة إلزامي في الحساب وغير إلزامي في المورد.

---

## ما أوصي به

1. **توحيد كتابة السبب في السجل (الخطوة 2 مباشرة):** إضافة `meta.reason` إلى استدعاءات `audit()` في قرارات التوصيل v2 السبعة التي السبب فيها إلزامي (رفض التقديم، رفض التعديل، إيقاف السائق وإعادته، إغلاق الحجز، قرار «لم يحضر»، قرار الاعتراض) — السبب موجود أصلاً في `body` وفي طبقة التطبيق، فالنقل إلى السجل بلا أي تغيير سلوك منتج. هذا أنفذ بند في أ.7 قبل بناء صفحة السجل.
2. **حقل السبب حيث يلزم ولا يوجد (من أ.5 المتبقي):** تغيير الإعدادات (مع القيمة قبل/بعد)، رفض صورة السوق، رفع إيقاف المورد، إعادة حجز المشروع. «تجاهل الإشارة» و«إعادة تفعيل السائق» فيهما سبب اليوم فيكفي نقله إلى السجل.
3. **واجهة قرار بلاغات السوق:** القرار موجود على الخادم (`resolveReport`) والسبب إلزامي، لكن MarketReview تعرض البلاغات للقراءة فقط — تُضاف أزرار القرار الأربعة عند إدخالها في الإطار (خطوة 4).
4. **حسم مصير طابور المركبات قبل الخطوة 4:** الطابور بلا قرار ولا مستهلك، وقبول التقديم لا يغيّر حالة المركبة. الخياران أمام المالك: (أ) يُحذف الطابور من «بانتظارك» وتُعتمد المركبة ضمنياً مع قبول التقديم (سلوك اليوم الفعلي)، أو (ب) يُبنى له قرار ضمن A-03/A-04. لا يُبنى شيء قبل القرار.
5. **حذف بند «التوثيق» من أ.3/أ.4 بموجب أ.11 البند 4:** لا طابور توثيق ولا مفهوم بيانات له اليوم؛ يُحذف من الشريط الجانبي ومن جدول مصادر أ.4، ويبقى «اتصال تحقق أول إعلان» كما هو داخل مراجعة الإعلان (ليس توثيقاً للمورد).
6. **نقطة عرض إدارية للحجز قبل الخطوة 5:** لأن A-09 تفتح الحالات فقط، فتحقيق أ.6 (فتح حجز من البحث ولو لم يكن لدى الإدارة) يحتاج نقطة قراءة إدارية للحجز بمعرّفه — تُبنى ضمن الخطوة 5 بلا تغيير على شاشة A-09 نفسها.
7. **عدّ واحد موحد لطلبات السائقين:** عند بناء «بانتظارك» تُستعمل استعلامات v2 (شاملة `under_review`) لا استعلام لوحة `/admin` الأضيق، كي لا يظهر العدد مرتين مختلفين.

## أسئلة للمالك

1. **المركبات (أ.11 بند 2):** هل تُعتمد المركبة تلقائياً مع قبول التقديم (الخيار أ — أبسط، ومطابق للسلوك الفعلي اليوم)، أم تُعرض المركبة كقرار داخل A-03/A-04 ويُحذف طابور `/admin`؟ (المواصفة تركت الحل معلقاً بنتيجة هذا الفحص.)
2. **«التوثيق» في الشريط الجانبي (أ.11 بند 4):** النتيجة «لا يوجد». هل توافق على حذف بند «التوثيق» من أ.3 ومن جدول أ.4 كما يقضي أ.11، أم تريد بناء توثيق مورد جديد (قرار منتج خارج النسخة الأساسية)؟
3. **رفض صورة السوق ورفع إيقاف المورد وإعادة حجز المشروع:** أ.7 يجعل الرفض والإعادة والإيقاف بكل نطاقاتهما إلزامية السبب. هل يشمل «رفض صورة» و«رفع إيقاف مورد» و«إعادة حجز مشروع» أيضاً؟ (اقتراحي: نعم، اتساقاً مع القاعدة.)

---

## إثبات القراءة فقط

- `git diff --stat 4ec3bbd8..HEAD` يقتصر على هذا الملف و`docs/admin/TRACKER.md` و`docs/admin/reports/README.md` (توثيق فقط). لا ملف كود ولا ترحيل ولا إعداد تغيّر.
- لا اتصال بقاعدة إنتاج ولا Cloudflare ولا أي سر في هذا التقرير.
- CI: يُلحق رقم الـPR وحالته في TRACKER بعد فتحه.
