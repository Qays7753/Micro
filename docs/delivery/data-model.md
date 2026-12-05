# نموذج البيانات المقترح لمايكرو ديليفري (مسودة المرحلة 1 — بند 1.4 + 1.5)

**التاريخ:** 05/12/2026. **المرجع الحاكم:** `micro-delivery-ux-spec.md` (نسخة التنفيذ). **القاعدة:** كل حقل مربوط بقسم مواصفة؛ **أي حقل بلا مرجع يُحذف.** بيانات الأمثلة غير موجودة أصلاً: قاعدة الإنتاج فارغة تماماً بقرار D-003 — كل الهجرات التالية تنشئ/تعدل جداول فارغة، وقبل أي حذف أو تعديل جدول: `SELECT count(*)` (صفر صف، وإلا توقف فوري) والنسخة الاحتياطية الموثقة.

---

## 1. الحالات الـ12 وانتقالاتها (المواصفة 3.3)

حالة واحدة لحجز واحد في عمود `status` (تحل محل الحالة المركبة: 9 قيم للطلب × محاور التنفيذ الستة).

| # | القيمة (تخزيناً) | الاسم الظاهر (3.3) | من يراها هكذا |
|---|---|---|---|
| 1 | `awaiting_driver` | «بانتظار رد السائق» / «طلب جديد» | المالك / السائق |
| 2 | `awaiting_price_approval` | «بانتظار موافقتك على السعر» / «بانتظار موافقته» | المالك / السائق |
| 3 | `confirmed` | «مؤكد» | كلاهما |
| 4 | `with_driver` | «مع السائق» / «معك» (يوم كامل: «اليوم جارٍ») | المالك / السائق |
| 5 | `delivery_failed` | «تعذّر التسليم» | كلاهما |
| 6 | `delivered` | «وصل، أكّد» / «بانتظار تأكيده» | المالك / السائق |
| 7 | `with_admin` | «لدى الإدارة» | كلاهما |
| 8 | `completed` | «مكتمل» | كلاهما |
| 9 | `not_completed` | «لم يكتمل» | كلاهما |
| 10 | `cancelled` | «ملغى» | كلاهما |
| 11 | `driver_declined` | «اعتذر» / «اعتذرت» | المالك / السائق |
| 12 | `expired` | «انتهى بلا رد» | كلاهما |

**الانتقالات (فعل بشري + تلقائي مجدول بفاعل «النظام» — 3.2، خطة 3.3):**

| من | إلى | الفاعل/الشرط |
|---|---|---|
| — | `awaiting_driver` | صاحب المشروع يرسل الطلب (O-05) |
| `awaiting_driver` | `confirmed` | السائق «وافق» (بسعره إن غيّره → `agreed_fare_minor`) |
| `awaiting_driver` | `awaiting_price_approval` | السائق وافق بسعر مختلف (ص2/ص3) |
| `awaiting_driver` | `driver_declined` | السائق «اعتذر» بسبب إلزامي (س1) |
| `awaiting_driver` | `expired` | **نظام**: عند بداية_الوصول (3.2) |
| `awaiting_driver` | `cancelled` | صاحب المشروع «ألغِ الطلب» قبل الرد (قرار 11: خطوة واحدة) |
| `awaiting_price_approval` | `confirmed` | صاحب المشروع «وافق بـ السعر» |
| `awaiting_price_approval` | `cancelled` | صاحب المشروع «ارفض» (يُلغى الطلب) |
| `awaiting_price_approval` | `expired` | **نظام**: عند بداية_الوصول |
| `confirmed` | `with_driver` | السائق «استلمت الغرض» (وقت الجلب يسجل) |
| `confirmed` | `cancelled` | إلغاء بعد التأكيد بتأكيد خطوتين (قرار 11) — من أحد الطرفين بقواعده |
| `confirmed` | `not_completed` | **نظام**: نهاية_الوصول + 24س بلا حركة (سبب: `no_progress`) |
| `with_driver` | `delivered` | السائق «وصّلت» (مع مبلغ عند التسليم: تصريح استلامه) |
| `with_driver` | `delivery_failed` | السائق «تعذّر التسليم» بسبب |
| `with_driver` | `with_admin` | **نظام**: نهاية_الوصول + 24س (سبب: `no_step`) |
| `delivery_failed` | `with_admin` | **نظام**: الأبعد بين نهاية_الوصول+24س ووقت التعذّر+24س |
| `delivery_failed` | `with_driver` | «وصّلت» بعد التعذّر (تفاهم) |
| `delivery_failed` | `not_completed` | «أرجعت الغرض» (سبب: `returned`) |
| `delivered` | `completed` | صاحب المشروع «كل شيء سليم» أو **نظام**: وصّلت+24س (تذكير قبلها بـ4س) |
| `delivered` | `with_admin` | صاحب المشروع «هناك مشكلة» (بلاغ) |
| `not_completed` (لم يحضر) | `with_driver`/`with_admin` | اعتراض السائق مقبول: «استلمت الغرض» (س9) أو قرار الإدارة |
| `with_admin` | `completed`/`not_completed`/`cancelled` | قرار الإدارة (ر-أ4) بفاعل إداري |

**ملاحظة تقييم-عند-القراءة (خطة 3.3 قاعدة 2):** أي عرض يُحسب لحظياً من الأوقات المسجلة حتى لو لم تعمل المهمة المجدولة بعد — عمود الحالة المرئي مشتق من (status + الأوقات + clock) في طبقة الخدمات، والتخزين يحمل الحالة الأساسية.

## 2. جدول الحجز `delivery_booking` (جديد — يحل `delivery_request` القديم)

كل عمود بمرجعه:

| العمود | النوع/القيد | المرجع |
|---|---|---|
| id | TEXT PK (معرّف داخلي) | — |
| booking_no | INTEGER UNIQUE (رقم قصير للدعم) | م.2 «رقم حجز قصير» |
| project_id | → project(id) | 0.6/3.5 |
| driver_profile_id | → driver_profile(id) NOT NULL | O-05 |
| requester_identity_id | → network_identity(id) | — |
| need_type | `deliver_to_customer` / `fetch_ready_goods` | O-05 |
| payload_json | JSONB: المرسل والمستلم (الاسم، الهاتف، العنوان، المحافظة، المنطقة) + ملاحظات | O-05/2.2 |
| pickup | {governorate, area, address, contact} (داخل payload) | O-05 |
| load_class | `small..extra_large` CHECK | O-05 (Q75) |
| weight_band | 3 قيم CHECK | O-05 |
| piece_count | INTEGER ≥1 | O-05 |
| vehicle_type_required | من قائمة م.1 السبعة NULL | O-02 فلتر النوع (لا يمنع الحجز — OD27 القديم سقط) |
| full_day | BOOLEAN + price | D-02.7/O-05 «يوم كامل» |
| ready_from | BIGINT (جاهز_من) | 3.1 |
| arrival_start | BIGINT (بداية_الوصول) | 3.1 |
| arrival_end | BIGINT (نهاية_الوصول) | 3.1 |
| pickup_at | BIGINT NULL (الجلب — يحدده السائق عند الموافقة، ويصير ثابتاً في اليوم الكامل من وقت البداية) | 3.1 |
| status | الحالات الـ12 (§1 أعلاه) | 3.3 |
| offered_fare_minor | TEXT NULL (إن حدد صاحب المشروع سعراً **مقترحاً فقط**) | O-05 — انتبه: م.2 ألغى «صاحب المشروع يحدد الأجرة»؛ السعر الملزم من السائق. يبقى كاقتراح اختياري إن أراد (O-05 يسمح) |
| agreed_fare_minor | TEXT NULL (سعر الاتفاق — من السائق) | 3.3/ص2 |
| cod_amount_minor | TEXT NULL (مبلغ عند التسليم) | O-11.6/ر-ص9 |
| cod_status | `none`/`declared_by_driver`/`confirmed_by_owner` | O-15/ر-س7 |
| status_reason | TEXT NULL (سبب الاعتذار/التعذّر/الإلغاء/اللم-يكتمل) | 3.4/ر-س6 |
| not_completed_reason | `owner_no_show`/`returned`/`no_progress`/`admin_decision` | ص15 |
| no_show_reported_at / no_show_objected_at | BIGINT NULL | 3.2/قرار 18 (نافذة 48س) |
| rating_window_until | BIGINT NULL (48س من فتح التقييم) | 3.2 |
| admin_case_id | → delivery_case(id) NULL | ر-أ4 |
| agreement_copy_json | JSONB (نسخة الاتفاق عند التأكيد: السعر والموعد والسائق والمركبة) | OD11/G-08 |
| created_at / updated_at | BIGINT | — |

**أحداث الحجز `delivery_event` (يبقى كما هو بتعديل axis):** axis: `status`,`money`,`no_show`,`rating`,`admin`,`change` — كل انتقال تلقائي يسجل بفاعل «النظام» (خطة 3.3)، وكل فعل بشري بفاعله (خطة §1 قاعدة التسجيل).

**إزالات مرتبطة (4ب بعد البديل):** `delivery_quote`، `delivery_consent_proposal`، `recipient_data_consent` (م.2: البيانات تصل مع الطلب)، أعمدة التواصل من `delivery_execution` (م.2: يُزال التسجيل) — كلها بعد العدّ والنسخة.

## 3. ملف السائق (تعديل `driver_profile` وجدوله الجانبي)

| الجدول/العمود | المرجع |
|---|---|
| `driver_profile.national_id_no` (10 خانات، للإدارة فقط) | D-02.1 |
| `driver_profile.driver_no` (INTEGER UNIQUE — يُعطى عند حفظ الخطوة 1) | D-02/م.2 |
| `driver_profile.home_governorate` + `home_area` (منطقته) | D-02.4 |
| `driver_profile.photo_media_id` → media_object (عامة بعد الاعتماد) | D-02.1 |
| `driver_profile.full_day_enabled` + `full_day_price_minor` | D-02.7 |
| `driver_profile.consent_micro` + `consent_personal_vehicle` (موافقتا D-02.8 بطابع زمني ونسخة نص) | G-02/D-02.8 |
| `driver_vehicle.vehicle_type` من قائمة م.1 السبعة CHECK (بدل النص الحر) | D-02.2/م.1 |
| `driver_vehicle.plate_no` (صيغة أردنية CHECK) | D-02.2 |
| `driver_route_price` (جديد): driver_profile_id + from_governorate + to_governorate + price_minor (UNIQUE بالثلاثية؛ «داخل المحافظة» = from=to=محافظته إلزامياً) | D-02.5 |
| `driver_route` (جديد: الخطوط الثابتة): driver_profile_id + from_gov + to_gov + days (مجموعة أيام) | D-02.6/D-15/D-06 |
| `driver_evidence` | يبقى (identity/license/vehicle_ownership + expires_at + مراجعة) | D-02.3/م.2 |
| `driver_profile.accepting_new` | يبقى | D-10 |

`work_copy/public_copy` (JSON) يبقى نمط العمل: النسخة العامة تضم بعد الاعتماد: الاسم والصورة والتقييم والمحافظات والمنطقة(؟ — D-13) والأسعار؟ لا: **الأسعار للدليل فقط حسب الطريق** (D-02.1 «{السعر} لهذا الطريق» في O-14) — تُخزن في `driver_route_price` وتُقرأ بالطلب.

## 4. الإشعارات والمهل والميزة والإعدادات

- `web_push_subscription` و`network_notification`: يبقيان كما هما (G-03/G-09)؛ الإرسال يفعّل عند إعداد VAPID (خطوة مالك).
- **المهمة المجدولة (2أ):** مسار `scheduled` جديد خاص بالتوصيل ينفذ الانتقالات التلقائية (§1) idempotent (خطة 3.3: تكرار التشغيل لا يكرر إشعاراً ولا انتقالاً — علامة `processed_at`/معرف حدث مفتاح).
- `network_settings` (مفتاح ميزة + إعدادات [اقتراح]):

| المفتاح | القيمة [اقتراح] | المرجع |
|---|---|---|
| `delivery.enabled` | موجود القالب (module flag) | F-25 |
| `delivery_v2` | مغلق حتى 4ج | خطة 3.2 |
| `delivery.reminder_minutes` | تذكير قبل نافذة التقييم 4س، تذكير المساء 9:00م، جلب 8:00م، يوم التوصيل 7:30ص — ثوابت المواصفة لا إعدادات | 3.2 (الكل من 3.2 حرفياً — لا يقترح) |
| `delivery.evidence_expiry_warn_days` | 7 | A-12 [اقتراح] |
| `delivery.max_fare_minor` | 10,000,000 (حد قائم) | 0.5 |
| `delivery.notify_no_reply_hours` | 24 قبل الأقرب(جاهز_من، بداية_الوصول) | 3.2 [اقتراح] |

## 5. خطة توحيد المشروع (بند 1.5 — المواصفة 0.6 والخطة 3.5)

**المطلوب:** مفهوم واحد: صاحب المشروع في التوصيل = مشروعه في مانج؛ يدعم **مشروعين للحساب** و**«إدارة المالية: لا»**؛ لا يُبنى شيء على `workspace` بعدها.

**الخيارات:**

- **(أ) تعميم workspace لكل الوحدات:** جعل `workspace` هو «المشروع» مع إسقاط قيد الواحد. *مخاطره:* الأعمدة الخمسة القديمة (market/delivery/manage flags) تراكم تاريخي، و`project` مانج v2 (UUID/owner_account_id) يظل موازياً فيلزم ربط ثانٍ — لا يحسم «مفهوماً واحداً».
- **(ب) توسيع project مانج:** جعل `project` (UUID، UNIQUE owner) النطاق الوحيد وإسقاط workspace. *مخاطره:* كسر قيد «مشروع واحد لكل حساب» يتطلب تغيير قيد مانج v2 القائم وتحديث استعلاماته — لمس مانج المشترك.
- **(ج) — المختار اقتراحاً — جدول `project` جديد موحد:** `project(id, owner_identity_id, name, manage_enabled BOOLEAN, ordinal 1..2, created_at…)`: مشروعان لكل حساب (CHECK بعدد ≤2)، كل وحدة (مانج/سوق/توصيل) تنظر إليه، وعلم `manage_enabled=false` هو «إدارة المالية: لا» (0.6: الغرض حجب مالية مانج فقط لا حجب التوصيل). `workspace` القديم يُسقط في 4ب (فارغ بالقرار) مع نقل أعلامه إلى المفهوم الجديد. *لماذا:* لا يُمس قيد مانج v2 القائم ولا استعلاماته (يُربط لاحقاً في مرحلة مستقلة بقرار)، ويتحمل مشروعين من اليوم، وD-003 يجعل الكلفة هجرة على جداول فارغة.

**أثر مانج (يُقيَّم في 2أ):** ربط `manage_owner_link`/manj بـ`project` الجديد بجدول ربط خفيف مع الحفاظ على منطق التوقيع المزدوج القائم، **بلا أي تغيير سلوكي مالي** (قاعدة البناء: تغيير مانج مشترك يوقف ويوثَّق). التفصيل التنفيذي في PR 2أ مع المسح البنيوي M4 قبلها.

**الترحيل:** لا بيانات (D-003): عدّ صفوف workspace/project = 0 → إنشاء `project` الجديد وهجرات الربط، وإسقاط القديم في 4ب. أي صف > 0 يوقف فوراً.

## 6. حدود المعرفة

- الأسماء والأنواع أعلاه **مسودة للاعتماد** (بوابة M2: مراجعة Claude ثم قرار قيس) — لا كود قبل الاعتماد.
- كل قيمة [اقتراح] قابلة للضبط بالإعدادات حصراً (خطة §1 قاعدة 10) — لا رقم ثابت في الكود.
- المهل كتبت من جدول 3.2 حرفياً؛ أي تعارض مستقبلي: المواصفة تغلب (خطة 0.2).
