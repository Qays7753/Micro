# جرد وثائق Micro لتجهيز التنظيف — 2026-12-28

**الفرع:** `docs/cleanup-inventory` (من `origin/fix/phase4-final` عند `a9470e71`) — جرد بقراءة فقط لا يحذف ولا ينقل ولا يعدّل أي ملف قائم؛ كل التجارب في `git worktree` منفصلة أُزيلت بعد الانتهاء.
**المخرَبان الجديدان الوحيدان:** هذا التقرير و`docs/system/reports/AGENTS-draft.md`.

---

## 0. الملخص التنفيذي

| البند | القيمة |
|---|---|
| مجلدات/ملفات الجرد | 7 مرشحين = **420 ملفاً / ~10.4MB** (du) |
| إزالة آمنة الآن (بلا أي مساس ببند Control أو حارس أو اختبار — مثبتة بتجربة worktree) | **236 ملفاً / 5.0MB** |
| إزالة مشروطة بإغلاق بنود IN_REVIEW/REVIEW_REQUIRED وتحديث مراجعها | ~150 ملفاً / ~4.2MB |
| يبقى (أدلة VERIFIED حية + فهرس التقارير + العمل الجاري DOC-046) | ~34 ملفاً / ~1.2MB |
| حراس يفشلون إن أُزيل المرشحون كاملاً | `validate.py` (310 مرجعاً مفقوداً) و`check-image-policy` (58→44) |
| حراس خضراء بلا أي تغيير عند إزالة مجموعة المرحلة الأولى كاملة | جميع الحراس + typecheck + اختبارات group2–6 (38/38) + operations-control:test (9/9) |

**الخلاصة المبكرة:** المرشحون السبعة ليسوا كتلة واحدة: `planning/` و120 ملفاً من `docs/manage-v2/reports` و54 من `control/evidence` و28 من `archive` و22 من `handoffs` و6 من `micro-product-remediation-20261105` **لا يقرؤها أي حارس أو اختبار أو بند Control** (لم يشر إليها أحد بمسار مهيكل)؛ أما البقية فمربوطة بـ`validate.py` (موجودية مسارات evidence داخل البنود وفهرس التقارير) وبعدد الصور في `check-image-policy`، فإزالتها تتطلب تعديل بيانات Operations Control وقرار مالك موثق لتعديل خط الأساس — وهذا لا يتم في جرد بقراءة فقط.

---

## 1. أولاً: البيئة

**الاستنساخ:** مستودع نظيف حديث من `https://github.com/Qays7753/Micro.git` — العمل تم على نسخة الاستنساخ هذه.

| الفحص | النتيجة |
|---|---|
| `git status` | نظيف تماماً (clean working tree) |
| `git stash list` | فارغ — لا stash |
| commits غير مرفوعة | **لا شيء**: لا فرع محلي غير مرفوع ولا رأس متقدم على وجهه البعيد؛ الاستنساخ نظيف فأي عمل سابق غير مرفوع إلى GitHub غير موجود محلياً |
| `wip/agent-3-leftover` | **لم يُنشأ** لعدم وجود عمل متبقٍّ ليَّ (الوكيل) يُرفع؛ لم يُعاد رفع أي فرع قديم مدموج محذوف من GitHub عمداً (أبواب التعليمات) |
| فروع الوجه البعيد | `main`، `fix/phase4-final`، `docs/delivery-concept-v6.2` (بعد `git fetch --prune` — بلا فروع ميتة جديدة) |
| `git fetch --prune` | نظيف؛ لم يُحذف أي مرجع بعيد |
| إنشاء الفرع | `docs/cleanup-inventory` من `origin/fix/phase4-final` عند `a9470e71`، وفُصل الـupstream عنه فوراً (`git branch --unset-upstream`) حتى لا يمكن لأي push عرضي أن يذهب إلى `fix/phase4-final` |
| دفع إلى `fix/phase4-final` | **لم يحدث ولن يحدث** — وكيل آخر يعمل عليه |
| الملفات الجديدة | `docs/system/reports/docs-cleanup-inventory-2026-12-28.md` (هذا الملف) و`docs/system/reports/AGENTS-draft.md` فقط؛ بلا PR أو دمج أو force-push أو `git add -A` |

ملاحظة سياقية: `origin/fix/phase4-final` متقدم على `origin/main` بـ29 commit (آخرها `a9470e71`) وكلها مرفوعة على الوجه — لا عمل غير مرفوع فيه أيضاً.

---

## 2. ثانياً: الجرد

### 2.1 لمحة عامة على النطاق المفحوص

`docs/` = 37MB/1234 ملفاً؛ `reports/` = 800K/40؛ `planning/` = 56K/6؛ `todo.md` = 18,256 بايت (مثبت في REQUIRED_CANONICAL ويقرؤه اختبار group6 وgroup2Closure — ليس مرشحاً)؛ `ai-skills/` = 200K/9 مهارات (يحرسها `scripts/check-skill-references.mjs` — تسجيل + إحالات؛ لا شيء منها يرجع للمرشحين)؛ `AGENTS.md` = 45,320 بايت (انظر القسم 4).

### 2.2 جدول القرار (الحكم لكل مرشح)

| المرشح | حجم/عدد | الحكم | السبب المكثف |
|---|---|---|---|
| `docs/operations/control/evidence` | 4.0MB / 144 | **يبقى** (كما مجلد) — 54 ملفاً غير مُشار إليها (1.8MB) تُزال في المرحلة 1 | 113 مرجعاً مهيكلاً (evidence/contracts/source.evidence) من 23 بند Control يفحص وجودها `validate.py:336-337` (دالة `check_local_references` السطور 203-205)؛ بنود VERIFIED يوجب عليها `validate.py:199-200` امتلاك evidence قائم — حذفه الكامل يكسر 23 بنداً ويفسد إثباتات VERIFIED |
| `docs/operations/archive` | 624K / 29 | **يُزال بعد نقل محاسبة قرار 18 وإبقاء ملفين** (المرحلة 1 تزيل 28 ملفاً/486K) | 6 مراجع مهيكلة من GOV-001 وSCOPE-002 وUX-002 كلها إلى ملف واحد: `todo-pre-control-v2-2026-09-19.md`؛ و`problem-statement-v3.md` مثبت في REQUIRED_CANONICAL (`check-doc-index-coverage.mjs:73`) — الفهرس يجب أن يذكر مساره؛ و`decision-18-accounting.md` مسجل في سجل القرارات الحي (row 87) بمحتوى فريد (محاسبة F-014/F-015) |
| `docs/expansion/handoffs` | 2.6MB / 52 | **يُزال بعد إغلاق بنود DOC-033..041 وDOC-044 وتحديث 43 مرجعاً في 11 بنداً + تعديل سياسة الصور** (المرحلة 1 تزيل 22 ملفاً غير صور ≈1.4MB) | 43 مرجعاً مهيكلاً في 11 بنداً معظمها IN_REVIEW؛ الـ14 صورة داخل readiness-2026-11-14/evidence مثبتة في BASELINE_RULES (`check-image-policy.mjs:85`) وفي العدد 58 (`:57`) — إزالتها توجب قرار مالك موثقاً يخفض العدد إلى 44؛ ومواصفات market-delivery-2026-11-11 ملغاة بقرار المالك 05/12 (docs/delivery/implementation-plan.md:51) |
| `docs/implementation/micro-product-remediation-20261105` | 568K / 27 | **يُزال بعد إغلاق DOC-028..031 (REVIEW_REQUIRED) وتحديث 61 مرجعاً في 5 بنود** (المرحلة 1 تزيل 6 ملفات/203K) | برنامج UXR ما زال مفتوح البنود؛ قاموس النصوص الحرفية (03-CONTENT-AND-SOP) معيار تنفيذ البرنامج الحي |
| `docs/manage-v2/reports` | 1.3MB / 122 | **يُزال 120 ملفاً الآن؛ يبقى M6.1-evidence.md (12 بنداً) وfinance-logic-comparison.md (DOC-046 IN_PROGRESS — منطق الطلبات/مواعيد الدفع الجاري)** | مرجعان حيان فقط؛ 120 ملفاً بلا أي مرجع مهيكل؛ لكن صف الفهرس 44A يسرد كل الملفات فيجب تحديثه في نفس PR (صدق الفهرس لا حارس) |
| `reports` (الجذر) | 800K / 40 | **يبقى** | 35 مرجعاً مهيكلاً في 25 بنداً + 33 مساراً في `docs/operations/control/reports/index.json` يفحصها `validate.py:400-402`؛ و`02-decision-log.md:82` يشير إلى owner-decisions.md (F01..F14)؛ وفهرس الوثائق row 511 يشير إلى README التغطية 33/33 |
| `planning` (الجذر) | 56K / 6 | **يُزال كاملاً الآن (المرحلة 1)** مع نقل محتوى قواعد الحدود وتحديث إشارتين في docs/architecture وسطر في AGENTS.md | صفر مراجع مهيكلة من البنود؛ صفر صور؛ لا صف فهرس إلزامي؛ لكن `MIGRATION_STATUS.md:18` و`UI_AUX_ARCHITECTURE.md:36` يستشهدان بمصافيه كأدلة حية فتُنقل قاعدته (انظر 2.4) |

**غير مرشحين للإزالة (بأمر الجرد):** `docs/contracts` و`docs/system` و`docs/delivery` و`docs/market/spec` و`docs/implementation/micro-component-execution` — لم تُمس إطلاقاً في هذا الجرد ولا في تجربة الإزالة.

### 2.3 من يقرأ المرشحين فعلاً (ملف:سطر)

| القارئ | الموضع | ما يقرأ | الأثر عند الإزالة الكاملة |
|---|---|---|---|
| `scripts/operations-control/validate.py` | السطور 336-337 (عبر `check_local_references` 203-205) | مسارات `evidence`/`contracts`/`source.evidence` في كل بند items/*.json | **310 أخطاء missing local reference** (277 من البنود + 33 من فهرس التقارير بالسطور 400-402) — انكسار كامل |
| `scripts/operations-control/validate.py` | 199-200 | بنود VERIFIED يجب أن تملك evidence غير فارغ | حذف الأدلة يخلف بنوداً VERIFIED بلا evidence = فشل إضافي |
| `scripts/check-doc-index-coverage.mjs` | 40-54 (`FULL_COVERAGE_DIRS` تشمل expansion/implementation/manage-v2) و57-106 (`REQUIRED_CANONICAL`) | يوجب ذكر كل .md تحت المجلدات الثلاثة في الفهرس | إزالة ملفات تقلص التغطية (تمر)، لكن إزالة `archive/problem-statement-v3.md` تستلزم بقاء ذكر مساره نصاً في الفهرس (السطر 73) — لا يفحص الوجود بل الذكر |
| `scripts/check-image-policy.mjs` | 57 (`EXPECTED_IMAGE_COUNT=58`) و82-99 (`BASELINE_RULES` سطر 85 = handoffs evidence) و102 (`SCAN_ROOTS` تشمل docs/reports/planning) | يعدّ صور git في الجذور | انحراف العدد 58→44 = فشل `image-count-drift` (مثبت تجريبياً)؛ العد يشمل فهرس git لا شجرة العمل — الإزالة غير المُثبتة (staged) لا تظهر |
| `scripts/file-size-ratchet-baseline.json` | `measurements` (289 ملفاً) | لا ملف واحد من المرشحين في القياسات | لا أثر (ورود `docs/manage-v2/reports` في `provenance/m2_10...` نص وصفي فقط) |
| `scripts/check-current-state-size.mjs` | 30-31 و71-78 (`LOG_PATH`) | وجود current-state-log.md + لافتة "HISTORICAL LOG / APPEND-ONLY" | السجل ليس مرشحاً للإزالة (انظر 4.3) |
| `scripts/check-skill-references.mjs` | 21-23 (SKILLS_DIR/README/INDEX) | تسجيل مهارات ai-skills وإحالاتها | لا مهارة تشير لأي مرشح — لا أثر |
| اختبارات group2-6 | `group2ClosureDocs.test.ts:10-32` (§31)، `group3Docs:24-107` (§32/§33)، `group4Docs:18-44` (§34)، `group5Docs:18-68` (§35)، `group6Docs:23-127` (§36 + تثبيت AGENTS.md §10/§11) | تقرأ AGENTS.md وcurrent-state-log.md وtodo.md وقالب PR — لا تقرأ أي مرشح | **لا أثر** (38/38 خضراء بعد إزالة كاملة — مثبت) |
| `AGENTS.md` | السطر 45 | قائمة «ممنوع من القراءة الافتراضية»: reports/ planning/ control/evidence operations/archive | تعليق نصي لا يفحصه حارس؛ تحديثه واجب صدق في PR التنظيف |
| `02-decision-log.md` | السطر 82 (F01..F14→owner-decisions.md في reports/) و87 (محاسبة قرار 18→archive/) | صفوف سجل قرارات حية تشير لملفات داخل المرشحين | تبقى المراجع — سبب إضافي لبقاء reports/ ونقل محاسبة قرار 18 |
| `00-document-index.md` | row 511 (reports/agent-report/README) وrow 44A (كل ملفات manage-v2/reports الـ122) وصفوف expansion/implementation | ذكر الفهرس | تحديث الصفوف في PR التنظيف (صدق فهرسي؛ لا حارس يمسكه) |
| `docs/architecture/MIGRATION_STATUS.md` | السطر 18 | MIGRATION_MATRIX.csv وTHEME_PARITY_MATRIX.csv في planning/ كأدلة حية | يجب نقل المصافين أو تحديث الاستشهاد قبل إزالة planning/ |
| `docs/architecture/UI_AUX_ARCHITECTURE.md` | السطر 36 | IMPORT_BOUNDARIES.md قاعدة 2 (نص الحدود المعتمد) | نقل نص القاعدة قبل إزالة planning/ |
| `docs/delivery/implementation-plan.md` | السطر 51 | قرار المالك 05/12: مواصفات delivery القديمة في handoffs «لم تعد مرجعاً» | ملغاة canonical — يكفي تحديث الصف |
| `docs/contracts/18...md` | السطر 93 | مصدر قرار منسوب لcommit `0d4ae258` داخل handoffs | استشهاد تاريخي مثبت بSHA — يبقى صادقاً حتى بعد الإزالة (المسار في git history) |
| CI (`.github/workflows/ci.yml`) | — | لا إشارة لأي مرشح | لا أثر |

### 2.4 القواعد/القرارات الفريدة التي يجب نقلها أولاً (قبل أي إزالة)

1. **`planning/micro-standard-ui-aux-integration-2026-09/IMPORT_BOUNDARIES.md`** — «قاعدة 2» يستشهد بها `UI_AUX_ARCHITECTURE.md:36` كنص حدود الاستيراد المعتمد (طبقة 7 لا تستورد UI؛ `@/presentation/*` مسموحة leaf dependencies بلا JSX). **وجهة النقل:** `docs/architecture/UI_AUX_ARCHITECTURE.md` (فقرة القواعد) مع المصفوفات `MIGRATION_MATRIX.csv` و`THEME_PARITY_MATRIX.csv` و`FINAL_LIMITATIONS.md` (سجل NOT_RUN الصادق) إلى `docs/architecture/` أو إلى الأرشيف المؤرخ حسب قرار المالك.
2. **`docs/operations/archive/decision-18-accounting.md`** — محاسبة حالة القدرات الخمس للقرار 18 (F-054/F-055/F-057 نُقلت فعلاً؛ **F-014/F-015 ما زالت مؤجلة بقرار المالك** مع أدلة مواضع الكود). **وجهة النقل:** صف موجز في `docs/product/owner-decisions-v1.md` (بجانب نص القرار 18 نفسه عند سطره 80) أو تحديث ملاحظة صف 87 في `02-decision-log.md`.
3. **`docs/expansion/handoffs/*/MASTER-PROMPT*` ومواصفات OD01-OD31** — ملغاة canonical بقرار المالك 05/12 الموثق في `docs/delivery/implementation-plan.md:51` وما لا يتعارض يبقى في `docs/expansion/DECISIONS.md` — **لا نقل مطلوب**؛ يكفي تحديث الصفوف.
4. **`reports/agent-report/2026-09-17_wave-4-2.../owner-decisions.md`** — جدول F01..F14 المعتمد (يشير إليه سجل القرارات الحي row 82). **يبقى في مكانه** (سبب بقاء reports/) — أو يُنقل إلى `docs/decisions/` بقرار مالك إذا أريد تقليص reports لاحقاً.
5. **`docs/implementation/micro-product-remediation-20261105/03-CONTENT-AND-SOP-AR.md`** — قاموس النصوص الحرفية COPY-01..N (معيار استبدال النصوص الحرفية في البرنامج). **وجهة النقل عند إغلاق البرنامج:** `docs/product/` أو `docs/quality/` بقرار مالك، أو يبقى ما دامت DOC-028..031 مفتوحة.

---

## 3. ثالثاً: التجربة المحلية (git worktree منفصل — لم يُرفع وحُذف بعد الانتهاء)

**الإعداد:** `git worktree add /home/z/my-project/micro-trial -b trial/cleanup-local` من `a9470e71`؛ ثم `pnpm install --frozen-lockfile` (3.9 ث). بعد التجربة: `git worktree remove --force` + `git branch -D trial/cleanup-local` — المستودع الرئيسي لم يُمس؛ `git status` نظيف بعدها.

### 3.0 خط الأساس (قبل أي إزالة — على فرع fix/phase4-final نفسه)

| الفحص | النتيجة |
|---|---|
| `operations-control:check` (validate.py) | أخضر (تحذيرات فقط: مطالبات >30 يوماً وgh CLI غير متاح) |
| `operations-control:test` | أخضر — 9/9 |
| `typecheck` | أخضر |
| اختبارات group2-6 | أخضر — 38/38 (5 ملفات) |
| `guards` | **يفشل مسبقاً** عند `module-boundaries` (3 خرق: R6 استيراد عميق من CostCalculator.tsx + صفان متقادمان عن useFormDraft.tsx حُذف في 3e3520c4 ولم يُحدَّث `ui-application-import-baseline.json`) — **فشل موجود قبل عملي وبلا علاقة بالوثائق**؛ الحارسان `check-lint-warning-baseline` (9>6) و`check-file-size-ratchet` (تصعيد readModel.ts 842→1294 nbLOC وpolicies.ts 561→720) كذلك يفشلان على الخط الأساس نفسه — كلها مسؤولية فرع phase4-final الجاري، ليست من أثر إزالة الوثائق |

### 3.1 سيناريو أ — إزالة المرشحين السبعة كاملة (420 ملفاً)

| الفحص | النتيجة | التفصيل |
|---|---|---|
| `validate.py` | **فشل** | 310 أخطاء `missing local reference` = 277 من حقول البنود المهيكلة + 33 من فهرس التقارير `reports/index.json`؛ الخروج 1. (المولّد `generate_tracker.py --check` بقي أخضر) |
| `check-image-policy` | **فشل** (بعد staging الإزالات) | `image-count-drift: expected exactly 58, found 44` — لاحظ: العد يقرأ فهرس git (`git ls-files --cached --others`) فالإزالة بـrm وحدها لا تظهر حتى تُثبَّت |
| `check-doc-index-coverage` | أخضر | حذف ملفات يقلص التغطية المطلوبة؛ ذكر problem-statement-v3.md بقي في الفهرس |
| `typecheck` / `operations-control:test` / group2-6 | أخضر / أخضر 9/9 / أخضر 38/38 | الوثائق المحذوفة لا يقرؤها أي كود أو اختبار |
| بقية الحراس | كالخط الأساس | module-boundaries/lint-baseline/file-size-ratchet بفشلها المسبق نفسه (مطابقة حرفية) |

**أصغر إصلاح لكل فشل بلا إضعاف حارس:**
- `validate.py` 310 أخطاء: ليس إصلاحاً سطرياً — يتطلب تحديث بيانات Operations Control (عزل المراجع المهيكلة للملفات المحذوفة في 48 بنداً + فهرس التقارير) بقرار مالك موثق، أو الإبقاء على الملفات المُشار إليها. **الإضعاف المحظور:** تجاهل فحص الوجود أو تحويل الأدلة إلى مسارات ميتة.
- `check-image-policy`: سطر واحد (`EXPECTED_IMAGE_COUNT` من 58 إلى 44) + حذف قاعدة baseline الخاصة بمجلد handoffs-evidence (`:85-88`) — لكن سياسة الحارس نفسها تشترط قرار مالك موثقاً في نفس PR لتعديل خط الأساس (نمط image-policy-2026-12-23.md). الصرامة تبقى كاملة (عدّ حرفي fail-closed).

### 3.2 سيناريو ب — إزالة `planning/` وحده (6 ملفات)

كل الفحوص **خضراء**: validate.py خروج 0؛ check-image-policy **58** صحيح؛ doc-index-coverage، current-state-size، skill-references، agent-document-contract، typecheck — كلها خضراء. الإزالة نظيفة حراسياً بالكامل؛ يتبقى فقط تحديث إشارتي docs/architecture وسطر AGENTS.md:45 (صدق توثيقي).

### 3.3 سيناريو ج — إزالة مجموعة «المرحلة 1» (236 ملفاً / 5.0MB: كل غير المُشار إليه مهيكلاً عبر المرشحين + planning كاملة)

| الفحص | النتيجة |
|---|---|
| `validate.py` | **أخضر — خروج 0** (لا مرجع مهيكل واحد مُسّ) |
| `check-image-policy` | **أخضر — 58 صورة كلها داخل خط الأساس** (لم تُمس أي صورة) |
| `check-doc-index-coverage` / `check-current-state-size` / `check-agent-document-contract` / `check-skill-references` | كلها خضراء |
| `typecheck` / `operations-control:test` / group2-6 | أخضر / 9/9 / 38/38 |
| البقية (type-cycles، registry-coverage، acceptance-anchors، vendored-braces، deleted-imports...) | كلها خضراء كما في الخط الأساس |

**الاستنتاج المثبت تجريبياً:** مجموعة المرحلة 1 (236 ملفاً) قابلة للإزالة **بدون أي تعديل على أي حارس أو اختبار**؛ الفشل الوحيد في السيناريو الكامل سببه المراجع المهيكلة وعدد الصور — وكلاهما يعالج بقرار مالك موثق وتحديث بيانات Control، لا بإضعاف.

### 3.4 أثر مرحلي إضافي

حذف صفوف الفهرس المقابلة للملفات المزالة (خاصة row 44A لـ122 ملف manage-v2/reports وصفوف handoffs/remediation) واجب صدق داخل نفس PR — لا حارس يمسكه لكن AGENTS.md يجعل الفهرس «المرجع الوحيد لتصنيف سلطة الوثائق».

---
