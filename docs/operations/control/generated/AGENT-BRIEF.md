# Agent Brief

> مولّد آليًا. اقرأ `AGENTS.md` و`docs/operations/current-state.md` قبل استخدامه.

## الحالة

هذه اللقطة لا تثبت رأس `main`. ثبّت الرأس الحالي قبل الاعتماد عليها:

```bash
git fetch origin --prune
git rev-parse origin/main
python3 scripts/operations-control/validate.py
```

الحصيلة: BLOCKED: 3 · IN_PROGRESS: 7 · CLAIMED: 1 · IN_REVIEW: 24 · MERGED_UNVERIFIED: 6 · BACKLOG: 2 · REVIEW_REQUIRED: 6 · DEFERRED: 20 · VERIFIED: 88 · SUPERSEDED: 2

السياق الدائم والخطة الكاملة: `docs/operations/control/context.md` و`docs/operations/control/roadmap.md`.

## قبل أي تعديل

1. `git fetch origin && git switch main && git pull --ff-only origin main`.
2. شغّل `python3 scripts/operations-control/validate.py`؛ يفشل إذا تعذر إثبات Git أو كانت Views/Excel قديمة.
3. افحص PRs المفتوحة و`generated/ACTIVE-WORK.md`.
4. ابحث عن ID والسبب الجذري في JSON والكود والاختبارات والـcommits.
5. أنشئ Claim منفصلًا، ولا تتداخل مع `areas` أو `contracts` النشطة، بما في ذلك تداخل الأب/الابن.

## بوابة البرنامج

الـPilot `BLOCKED` حتى تصبح متطلبات `releases/pre-pilot.json` كلها `VERIFIED` ثم يصدر قرار مالك. البنود ذات `DEPENDENCY_GATE_REQUIRED_BEFORE_PILOT` قد تتأجل من ناحية التنفيذ لكنها تحجب البوابة، بينما `PILOT_EVIDENCE_REQUIRED` و`OUT_OF_SCOPE` لا تتحول تلقائيًا إلى Features.

## العمل النشط أو المحتاج مراجعة

> مولّد آليًا من Workstream claims؛ يشمل المراجعة المطلوبة حتى لا يختفي Claim قديم.

| ID | الحالة | الفرع | PR | البنود | الخطوة التالية |
|---|---|---|---|---|---|
| WS-225 | REVIEW_REQUIRED | `components/integration-20261018` | 378 | DOC-009 | إرسال عقد UNIT-002-ZAI-AUTHORIZATION-REVIEW-PROMPT من GitHub؛ إبقاء Workstream REVIEW_REQUIRED؛ لا Claim تنفيذ ولا تعديل تطبيق حتى يقبل المالك decision payloads وعقد التنفيذ. |
| WS-244 | REVIEW_REQUIRED | `uxr/integration-20261105` | 384 | DOC-028 | UXR-00 مقبولة توثيقيًا من المالك بتاريخ 2026-11-05؛ لا عمل إضافيًا. Claim محرر وW01 تملك DOC-029/WS-245؛ PR #384 يبقى Draft. |
| WS-245 | REVIEW_REQUIRED | `uxr/integration-20261105` | 384 | DOC-029 | اكتمل تنفيذ UXR-01 ثم UXR-02 داخل W01 على الفرع وPR #384 Draft فقط؛ التسليم لمراجعة Manus المستقلة وقرار المالك — لا قبول ذاتي ولا دمج. مطالبة W02 (WS-246/DOC-030) مؤذونة برسالة المالك المؤرخة 2026-11-06 على الفرع والـPR نفسهما مع حفظ W01 كاملًا. |
| WS-246 | REVIEW_REQUIRED | `uxr/integration-20261105` | 384 | DOC-030 | W02 (UXR-03) مكتملة التسليم عند رأس التسليم a315db6a مع مراجعتَي القراءة-فوق PASS عليه (وثيقتا التقرير UXR-W02-RESULT-2026-11-06)؛ أمر المالك المتصل المؤرخ 2026-11-06 (UXR-W03-W04-EXECUTION-PROMPT) يفرّغ المطالبة من العمل التنفيذي إلى REVIEW_REQUIRED بانتظار قرار المالك — الفحوص والمراجعات المجمعة تُنفذ بعد اكتمال W05 بأمر المرحلة النهائية. لا يعني النقل أي قبول. مطالبة W03+W04 المتصلة هي WS-247/DOC-031 على الفرع والـPR نفسيهما. |
| WS-247 | REVIEW_REQUIRED | `uxr/integration-20261105` | 384 | DOC-031 | W03 (UXR-04 بتسليماته الثلاثة) وW04 (UXR-05 ثم UXR-06) منفذتان ومسلَّمتان على الفرع وPR #384 Draft فقط برأس كود تسليم W04 193bdf3e وتقريرين UXR-W03-RESULT-2026-11-06 وUXR-W04-RESULT-2026-11-06؛ حرّرت المطالبة من IN_REVIEW إلى REVIEW_REQUIRED قانونيًا بأمر المرحلة النهائية المؤرخ 2026-11-06 — لا يعني النقل أي قبول: تنتظر التحقق المجموع (الفحوص المؤجلة والمراجعة الخماسية المستقلة على المرشح النهائي بعد اكتمال تنفيذ W05) وقرار المالك؛ لا قبول ذاتي ولا دمج. |
| WS-249 | REVIEW_REQUIRED | `zai/micro-market-delivery-handoff-20261111` | — | DOC-033, DOC-034, DOC-035, DOC-036, DOC-037, DOC-038, DOC-039 | بانتظار مراجعة المالك/قرار الدمج للفرع zai/micro-market-delivery-handoff-20261111 عند رأسه النهائي المُتحقق 84f30151 (كل بنوده السبعة IN_REVIEW؛ لا PR ولا دمج ولا main من هذه السلسلة)؛ استكمال السلسلة يجري على الفرع المخصص zai/micro-manage-online-20261114 تحت مطالبة WS-250/DOC-040 المستقلة. |
| WS-250 | REVIEW_REQUIRED | `zai/micro-manage-online-20261114` | — | DOC-040 | تنفيذ M1–M6 مكتمل بدليل الدفع النهائي (التشغيل الختامي 43620704296 أخضر كاملًا على الرأس النهائي bf90754b) والبند DOC-040 في IN_REVIEW؛ بانتظار مراجعة المالك/قرار الدمج — لا PR ولا دمج ولا main من هذه السلسلة أبدًا؛ لا تنظيف (NO_CLEANUP). استكمال السلسلة على الفرع نفسه يجري الآن تحت مطالبة WS-251/DOC-041 المستقلة بأمر المالك المؤرخ 2026-11-21 (bd242b3e) دون مساس بأدلة مراجعة هذا البند. |
| WS-251 | REVIEW_REQUIRED | `zai/micro-manage-online-20261114` | — | DOC-041 | مراجعة المالك لتقرير المرحلة الثانية وdiffs الاستكالة عند بوابة المراجعة؛ القرارات المفتوحة كما هي (MNG-LOCAL-03 المؤجلة، توصيل مزود Ask، الاحتفاظ القانوني، قبول مسح 2026-11-21 لفتح العمل الهيكلي) وخطوات المشغل (G11/G12، MFA، تطبيق الترحيلات حتى 0017) قبل أي بيانات حقيقية. |
| WS-252 | REVIEW_REQUIRED | `zai/micro-manage-online-20261114` | 386 | DOC-042 | يتطلب WS-252 مراجعة الدليل المباشر على main قبل إغلاق DOC-042. يبقى DOC-042 MERGED_UNVERIFIED عند 74d74cbedf63d6f3ae07b8ca26a229b07cdfaec4؛ نجاح checks على رأس PR 74403009795d79e756b92d05ade3319dbacb7993 مع تطابق الشجرة لا يثبت تشغيلًا على merge SHA نفسه. لا تُغلق أي نتيجة أمنية؛ أبقِ PR #386 مرجعًا تاريخيًا. |
| WS-254 | REVIEW_REQUIRED | `manus/zai-prompt-open-findings-20261123` | — | DOC-044 | مراجعة المالك/Manus لتقرير المتابعة العربي FOLLOW-UP-REMEDIATION-REPORT-2026-11-24.md على رأس الفرع النهائي وdiffs الالتزامين (الكود 38bd825c ثم التسليم)؛ القرارات المفتوحة المتبقية تقنيًا: MNG-LOCAL-03 (مؤجلة بقرار المالك المصرح) وMNG-LOCAL-06 (قياس الجهاز الفعلي الأدنى مدعومًا NOT_EXECUTED — البوابة DEVICE خارجية)؛ لا PR ولا دمج ولا نشر يدوي ولا إعدادات ولا بيانات حقيقية من هذه السلسلة. |
| WS-255 | REVIEW_REQUIRED | `fix/phase3-finance` | 481 | DOC-055 | تحقق المالك من عمل المرحلة 3 المالية على main بعد الدمج (PR #481 دُمج 27/12 والترحيل 0050 مطبق) ثم نقل المطالبة إلى VERIFIED بدليلها؛ لا عمل تنفيذي باقٍ عليها. |
| WS-256 | REVIEW_REQUIRED | `fix/live-trial-round1` | 485 | DOC-058 | تحقق المالك من عمل إصلاحات التجربة الحية على main بعد الدمج (PR #485 دُمج 28/12) ثم نقل المطالبة إلى VERIFIED بدليلها؛ لا عمل تنفيذي باقٍ عليها. |
| WS-258 | REVIEW_REQUIRED | `fix/manage-batch-a` | 487 | DOC-060 | تحقق المالك من عمل الدفعة أ على main بعد الدمج (PR #487 دُمج 29/12 عند 9a24d0e9 بعد تطبيق الترحيلات 0055-0057 بيده) ثم نقل المطالبة إلى VERIFIED بدليلها؛ لا عمل تنفيذي باقٍ عليها. |
| WS-261 | MERGED_UNVERIFIED | `feat/money-review` | 492 | DOC-063 | التحقق على main بعد أن يخضرّ فحص checks على SHA الدمج beaeb0b1 — عندها فقط الانتقال إلى VERIFIED. |
| WS-263 | IN_REVIEW | `feat/notifications-center` | — | DOC-065 | اكتملت البنود ش1..ش5 مع بند المتابعة DOC-065 والإغلاق الكامل (التوثيق والتقرير ودمج origin/main 91af3873 وتسوية WS-260 إلى VERIFIED والفحوص وإرساء أسطح الحزمة الثلاثي) — بانتظار مراجعة الـPR ودمجه ثم التحقق على main. |
| WS-266 | IN_REVIEW | `feat/save-undo` | 495 | DOC-068 | مراجعة الـPR #495 ودمجه ثم التحقق على main. |
| WS-269 | CLAIMED | `feat/page-search` | — | DOC-071 | تنفيذ ش1 ← ش2 ← ش3 ← ش4 بالترتيب ثم الإغلاق، ولكل بند اختباره وtypecheck وcommit/push. |
