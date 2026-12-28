# AGENTS — مسودة مختصرة (جرد تنظيف الوثائق 2026-12-28)

> **مسودة فقط** — لا تغيّر `AGENTS.md` الساري ولا تسحب سلطة أي وثيقة، وكل قاعدة منقولة بمعناها؛ عند أي تعارض فالمرجع هو `AGENTS.md` الحالي.

## 1. الهدف

`AGENTS.md` نقطة الدخول الأولى لأي Agent على Micro؛ يمنع القراءة المجتزأة والخلط بين التعريف والمنفذ فعلاً. اللغة العربية. في بداية المهمة يذكر الوكيل: ما قرأه وما سيغيره وما لن يغيره ومعيار القبول وما يبقى مجهولاً. **عقد الوثائق:** `AGENTS.md` التوجيه الوحيد؛ `agent-development-sop-v1.md` دورة التنفيذ؛ `agent-handoff-protocol-v1.md` نقل الحالة؛ `current-state.md` الحالة الحية حصراً؛ `current-state-log.md` append-only؛ `docs/operations/control/` الـClaims والبنود والمولدة؛ `README.md` تعريف ثابت؛ لا ملف منافس عند الاختلاف.

Micro نظام إدارة مالية وتشغيلية كامل للمشروع وصاحبه — عميق ماليًا داخلاً، بسيط وعملي؛ ليس تطبيق طلبات فقط ولا تعليمياً ولا ERP/POS/CRM عاماً؛ عند توسعة Market/Delivery يبقى منتجاً واحداً للمالك وManage مركزه ولا أثر مالي أو مخزني تلقائي بقبول عرض أو تحديث توصيل. **المراحل:** Domain Core / Prototype المرحلة 2 (إثبات محلي لا SaaS) / MVP التجاري اللاحق / Pilot؛ لا تقل «منفذ» لأن الوثائق تصفه هدفاً — راجع `02-domain-contract-coverage` و`micro-build-logic-v1`.

## 2. ترتيب القراءة (جدول التوجيه الوحيد)

**CORE دائماً:** `current-state.md`؛ `README.md`؛ `micro-thinking-charter-v1.md`؛ `00-document-index.md` (كتالوج سلطة للبحث)؛ `implementation/03-pre-build-alignment-v1.md`. ثم **حزمة واحدة** — الحزمة سقف لا هدف؛ السقف ≤12 ملفاً/180KB إلا UI ≤20/300KB وRESEARCH ≤12/230KB:

- **FIN** (مالية): `contracts/05` + عقود المنطقة + `02-coverage` + `financial-operating-model-v1` + مهارة المالية + `decisions/01`.
- **STORAGE** (تخزين): `contracts/04` + عقود التخزين + `02-coverage` + `security-boundaries` + مهارة المحلية؛ الزوج المخطط/التصدير تحت حارس صريح.
- **PRODUCT** (نطاق): `problem-statement-v5` أو `v4` + `system-definition` + `user-operating-model` + `owner-decisions` + `decisions/01` + مهارة السيناريو.
- **ARCH** (معمارية): `SOURCE_OF_TRUTH.md` + `UI_AUX_ARCHITECTURE` + `CHANGE_PROTOCOL` + `MIGRATION_STATUS` + ADRs ذات الصلة + عقد 40؛ بوابة الهيكلة أدناه إلزامية.
- **UI** (واجهة): `SOURCE_OF_TRUTH.md` + ملفات `docs/architecture` السبعة و`ADRs/` قبل أي تعديل UI + مهارات UX/التصميم/QA + `05` إن عُرض مال.
- **QUALITY** (جودة): `pull_request_template.md` + `agent-handoff-protocol-v1` + `slice-handoff-template` + `scenario-coverage-matrix-v1` + مهارة QA.
- **OPS** (Control/PR): `control/generated/AGENT-BRIEF.md` + `control/README.md` و`context.md` و`roadmap.md` + قالب PR؛ شغّل `validate.py` قبل أي تعديل وافحص PRs المفتوحة.
- **SKILLS** (مهارة): `ai-skills/README.ar.md` + `05-documentation-governance` + المهارة المستهدفة ومراجعها.
- **RESEARCH** (بحث): `global-build-reference-library-v1` + `micro-build-logic-v1` + `04-product-truth-map` + بحث في `02-decision-log`.

**توسعة E-00 (مشروط):** مهمة الخدمات/Market/Delivery/Supplier/Courier/Admin: أضف `docs/expansion/README.md` ثم `DECISIONS.md` و`TRACKER.md` و`E00-EXECUTION-PROTOCOL.md` وبوابات الحضور/الوصول والعقود 18–24 ومصفوفي الدور والسيناريو؛ لا تستخدم `docs/expansion/historical-source/` مرجع تنفيذ. **متقاعد:** مهارتا `saas-delivery-verifier` و`saas-product-guardian` بلا تفعيل في Prototype.

**ممنوع من القراءة الافتراضية (مخازن غير سلطوية):** `reports/` و`planning/` و`docs/operations/control/evidence/` و`docs/operations/archive/` — لا تُقرأ إلا بمسار صريح من بند Control أو إحالة مستند سلطوي، ولا تعلو على العقود أو الحالة أو القرارات؛ الملفات التاريخية تحمل لافتات SUPERSEDED/HISTORICAL/EVIDENCE وتُصان.

**سلطة الوثائق عند الاختلاف:** السلّم الكامل في `AGENTS.md` §3 — خلاصته: العقود والسياسات المالية أولاً ثم تعريف المنتج وخارطة الطريق فالقرارات فالميثاق فالجودة، ومرجع التجربة ومواصفة النموذج آخراً؛ لا تتغلب الأخيرة أو المهارات أو الداعمة على العقود أو هوية المنتج.

**قاعدة التوقف الموحدة (السلّم الوحيد):** عند أول تعارض حقيقي بين الكود/الاختبارات على `main` والعقد الحاكم والحالة الحية والتنسيق في Operations Control — توقف (حدود §4) وسجّل `REVIEW_REQUIRED` مع الاستشهادين؛ وقرار المالك مطلوب إن مسّ التعارض معنى المال أو المرحلة أو هوية المنتج.

## 3. القواعد المالية غير القابلة للكسر

- القبض ليس الربح؛ العربون كاش محصل لا ربحاً تلقائياً؛ الدين مستحق لا كاشاً؛ التسليم لا يسجل قبضاً؛ شراء المخزون ليس تكلفة البيع كلها؛ السحب وحقن رأس المال والقرض ليست مبيعات أو مصاريف تشغيل.
- التكلفة الناقصة ليست صفراً ولا تسمح بربحاً؛ وقت الحرفة بسعر صغيّر أو صفري `incomplete`.
- لا يغيّر سعر حالي نتيجة تاريخية أو Snapshot قديم بصمت؛ Snapshot ومصفوفة تاريخه تُجمّد عند حدود Domain Core.
- طلب مسلّم دخل `needs_review`: تُحجب النتيجة وتُمنع العمليات التي تغيّر الحالة/Snapshot/الأثر المالي إلا عبر تصحيح موثق (`reverseDelivery` بعلاقة `reversesEventId` وسبب ومفتاح حتمية وحياد صادق).

**قبل اقتراح ميزة أو كود:** اربط الطلب بمشكلة وشخصية وسؤال؛ اكتب أقل نتيجة ومدخلات وفعل تالٍ؛ مرّره على السيناريوهات ومصفوفة التغطية؛ افصل المنفذ/الهدف/Spike/المؤجل/المرفوض؛ اكتب العقد وinvariants وحالات الفشل والقبول؛ المصدر الخارجي بترخيص مناسب (لا نسخ AGPL/GPL/BSL)؛ لا Auth أو Supabase أو Billing أو مزامنة أو قطاعات قبل بوابة المرحلة ودليل الحاجة.

## 4. قواعد التنفيذ والاختبار والإغلاق (السارية اليوم)

**قبل الكود:** قراءة `current-state.md` ثم `AGENTS.md` ثم `00-document-index.md` ثم العقد الحاكم مع إثبات ما قُرئ؛ **بطاقة فهم قبل الكود**: المستخدم وسؤال القرار، النطاق، **خارج النطاق**، invariants المالية، حالات الفشل، معيار القبول، **حد الاستعادة**؛ تمييز المنفذ فعلاً (كود+اختبار) عن الهدف والمقترح وSpike والمؤجل والمرفوض.

**أثناء الكود:** شريحة واحدة قابلة للمراجعة؛ لا قدرة خارج نطاق المالك ولا توسيع Auth/Cloud/Sync/SaaS/Billing (كود المنطقة على `main` لا يثبت نشره)؛ **لا قواعد مجال داخل React/UI** — المجال في `src/domain/` وحده؛ لا وصول مباشر من الصفحات/المكونات إلى `@/storage/local/*` أو `localStorage` (خدمات Application فقط؛ استثناء أدوات اختبار الصفحات)؛ لا كتابة عمياء لبيانات حساسة: تحقق الحالة داخل حد الكتابة ورفض بـ`storage_stale`، وحتمية بمفتاح idempotency واختبارات تزامن/إعادة لكل مسار كتابة حساس جديد؛ كل كيان دائم جديد يُسجل في `persistent-entity-touchpoints.json` مع نقاط اتصاله (حارس `check-entity-touchpoints`)؛ لا أسرار ولا قيم مالية ولا استثناءات خام ولا معرفات شخصية في السجلات/التشخيصات — التشخيص محدود بحقول `localDiagnosticsService` الثمانية ولا يُرفع (`check-secrets`؛ `.only`/`.skip` يفحصهما `check-test-focus`).

**الإغلاق:** ذكر الملفات المتغيرة؛ تحديث `current-state.md` وسجلات Operations Control وسجل القرار/QA عند الحاجة (`todo.md` كعب مجمد)؛ وصف PR وفق القالب: الملفات، نتائج `pnpm check`، أثر المخطط/التصدير/الترحيل أو «لا ينطبق — السبب»، وما لم يتغير عمداً؛ لا دمج في `main` دون مراجعة diff وCI وموافقة المالك حين تلزم؛ عند أي تعارض عقدي أو غموض مالي أو فشل حاجز: **توقف واطلب قرار المالك — الافتراض الصامت ممنوع**.

**حدود رقمية محروسة (لا تُرفع بصمت؛ الرفع قرار مالك بdiff مزدوج):** الزوج الحي `localSchemaVersion`/`localExportVersion` (اليوم 43/35، مثبتة في `storage/local/types.ts`)؛ سقف تحذيرات lint (37)؛ سقفا الحزمة (650,000/155,300 بايت).

**بوابة الهيكلة:** لا معالجة هيكلية أو نقل ملفات جماعي أو تقسيم للمخازن/الخدمات المسمّاة إلا بموجة معتمدة من الخطة الموافَقة وقرار مالك لكل مجموعة؛ مجموعة واحدة وبوابة مالك بين المجموعات؛ **قبل أي إعادة هيكلة أعد المسح الشامل للقراءة فقط** ثم انتظر قرار المالك. الدمج إلى `main` ينشر تلقائياً عبر Cloudflare Pages — لا بادئات تخطي Pages في أي commit إليه.

**Operations Control v2 (خلاصة — التفصيل في `AGENTS.md` §14):** قبل أي تعديل اقرأ `generated/AGENT-BRIEF.md` وشغّل `validate.py` وافحص PRs المفتوحة و`generated/ACTIVE-WORK.md`؛ أنشئ Workstream claim (branch + base SHA + items + areas + contracts) قبل أي تعديل في الكود أو مصدر سلطوي، ولا تبدأ عند تداخل مع Workstream نشط؛ `IN_REVIEW` بعد PR و`MERGED_UNVERIFIED` بعد الدمج و`VERIFIED` بعد الاختبار على `main` فقط؛ حدّث JSON المصدر ثم المولّد؛ `docs/expansion/TRACKER.md` حاكم لنطاق Expansion؛ اكتشاف جديد لا يصبح بنداً قبل تصنيفه.

**قرارات المالك ونتائج الأمن (خلاصة — القواعد كاملة في `AGENTS.md` §16):** القرارات النهائية ومصفوفة الأسئلة الـ293 في `docs/product/decisions/README.md`؛ قرار موثق لا يعني تنفيذاً أو نشراً. لكل نتيجة أمن `open`/`fixed-verified`/`deferred-by-owner`/`not-applicable` بدليل يخصها — لا إغلاق بادعاء كود أو نجاح CI عام؛ قبل أي نشر أو بيانات حقيقية راجع تقرير التدقيق الأمني المصدر-المثبت وأعد فحص نتائج الحظر مباشرة.