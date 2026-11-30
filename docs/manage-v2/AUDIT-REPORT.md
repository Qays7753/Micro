# Micro Manage v2 — تقرير التدقيق الشامل (AUDIT-REPORT)

**التاريخ:** 30/11/2026 · **الرأس المدقَّق:** `8ace2af2` على `feature/manage-v2` (متزامن مع البعيد، شجرة نظيفة) · **المدقِّق:** ZAI بأمر المالك · **القاعدة:** قراءة وتشغيل فقط — **لم يُعدَّل أي كود** بهذا التدقيق.

**المراجع الملزمة:** `micro-manage-spec-final.md` (v1.1) + `micro-manage-ux-final.md` + `micro-manage-concept-final.md` + `PLAN.md`/`TRACKER.md`/`REVIEW.md`/`IMPACT.md`.

---

## 1. الحكم

**جاهز مع ملاحظات.**

البوابة الكاملة خضراء (`pnpm check` exit 0 على رأس التدقيق نفسه)، وكل الاختبارات المعيارية (S1–S9 وT1–T60) موجودة وناجحة، والحسابات اليدوية الثلاث طابقت المواصفة والنظام بالضبط، وكل القواعد الحاكمة مؤكدة بدليل. الملاحظات (§3) لا تمنع الجاهزية: أبرزها أثر فهرسة هذا التقرير نفسه (الملاحظة 1) وبندان معماريان جزئيان (§14.2 و§14.4).

---

## 2. ملخص الأرقام لكل منطقة

*(محدَّث 30/11/2026 بعد الإصلاحات الخمسة المأمورة بالمالك والملحق §16 — قبلها: 291 ✅ / 14 ⚠️ / 0 ❌ / 3 ❔. الدلتا: 8 ⚠️→✅ بF1 (كسر فهرسة هذا التقرير نفسه) وF2 (§14.4) وF3 (§14.2) وF4 (T49/T57) وF5 (AQ-1)، و2 ❔→✅ بعدّ الكبسات من الكود (E5) — التفصيل بجدول التحديث في §16.4.)*

| # | المنطقة | ✅ | ⚠️ | ❌ | ❔ |
|---|---|---|---|---|---|
| 1 | البناء والاختبارات | 87 | 0 | 0 | 0 |
| 2 | منطق الدفتر | 28 | 0 | 0 | 0 |
| 3 | العمليات (§5) | 26 | 0 | 0 | 0 |
| 4 | الأرقام (§8/§8.2) | 15 | 1 | 0 | 0 |
| 5 | وحدة المال | 4 | 0 | 0 | 1 |
| 6 | النصوص والتنسيق | 12 | 1 | 0 | 0 |
| 7 | الرحلات والشاشات | 78 | 1 | 0 | 0 |
| 8 | حدود المكونات | 5 | 1 | 0 | 0 |
| 9 | الكود الميت والحذف | 7 | 1 | 0 | 0 |
| 10 | الأمن | 2 | 1 | 0 | 0 |
| 11 | مطابقة المواصفات (R/INV/§14) | 37 | 0 | 0 | 0 |
| **المجموع** | | **301** | **6** | **0** | **1** |

(العدّ بندًا تحقق منه بدليل؛ التفصيل في جداول كل منطقة أدناه. الخلايا غير المتغيرة عن التدقيق الأصلي بقيت كما كانت — لا تضخيم.)

---

## 3. أخطر 10 ملاحظات (من الأخطر)

1. **إيداع هذا التقرير نفسه سيرمي حارس فهرسة الوثائق بالأحمر:** حارس `check-doc-index-coverage` يفرض ذكر كل ملف تحت `docs/manage-v2/` في `docs/00-document-index.md`. أمر المالك منع تعديل أي شيء غير هذا الملف، لذا أُودِع التقرير **غير مفهرس** عمدًا، و`pnpm check` سيفشل عند `check-doc-index-coverage` (ملف سلطوي غير مذكور في الفهرس) حتى يأمر المالك بإضافة سطر واحد له في صف 44A. **هذه الملاحظة الوحيدة التي تكسر البوابة — بفعل تسليم هذا التقرير ذاته وبقرار المالك نفسه.**
2. **§14.4 غير مكتمل: لا ثابت «إصدار المواصفة» بالكود** — نص القاعدة: «the code records the spec version it implements (one constant), and tests reference rule ids». الجزء الثاني منفذ بوفرة (كل اختبار يذكر معرف قاعدته)، لكن لا يوجد ثابت واحد يسجل إصدار المواصفة v1.1 (بحث: `SPEC_VERSION|specVersion|Version 1.1` في `src/domain/manage` و`worker/application/manage` و`client/application/manage` = صفر نتائج إنتاجية).
3. **§14.2 جزئي: لا وحدة إعدادات واحدة للثوابت** — «Constants (R-1 … R-27 values): one config module». القيم الحقيقية موزعة مع الكود المالك لها: عتبة الغياب 14 يومًا داخل `worker/application/manage/absence.ts`، وقاعدة المطابقة ≥7 أيام داخل `src/domain/manage/figures/index.ts:145-160` (`reconciliationDue`)، وحد الصندوقين داخل `src/domain/manage/operations/addBox.ts` (E-BOX-LIMIT). لكل قيمة مكان واحد فعلاً، لكن ليس المكان الواحد الذي تنص عليه القاعدة.
4. **اختبارا قبول يغيّران حالة ولا يختمان بتأكيد INV-1/INV-2:** T49 وT57 (الملف `worker/tests/manage.v2.deliver.test.ts:390` و`:411`) يتحققان من تاريخ Q5 فقط ولا ينتهيان بـ`assertLedgerCoreInvariants` خلافًا لحرف §13 («Every test ends with assert INV-1 and assert INV-2»). المسار نفسه مغطى بتأكيد INV في اختبارات تسليم أخرى، لكن الحرف غير منفذ في هذين.
5. **SRV-07 شطر v2: موصل الاستيراد مؤجل** — دالة `importManageProject` مختبرة (12/12 على PostgreSQL حقيقي) لكنها **غير موصولة بمسار HTTP** (تأجيل موثق من M2.13). لا سطح هجوم مكشوف اليوم، والقفل والفحص داخل المعاملة مثبتان (`importTransfer.ts:256-257`، `0018_manage_v2_schema.sql:123`)، لكن البند يعاد فتحه عند بناء الموصل.
6. **انحراف نصي موثق واحد في الكتالوج:** `E-CORRECTION-BREAKS-BALANCES` بالكتالوج حذف الحاشية الإنجليزية «(and the dependent operations are listed under the message as activity rows)» من نص §11 — انحراف موثق داخل `ar.ts:8-11` ومغطى باختبار `stringsCatalog.test.ts`، والسلوك الذي تصفه الحاشية (قائمة الحركات المعتمِدة أسفل الرسالة) منفذ ويُختبر (`windows.test.ts:234`). مع أن الحاشية تعليق مواصفة لا نص واجهة، فهي فرق عن الحرف يستحق قرار مالك.
7. **تحذيرات `operations-control:check` غير الحاجبة:** «Operations Control valid: 129 items, 95 workstreams, 0 active claims» يمر، مع ~47 تحذير «claim has not been updated for more than 30 days» (WS-178…WS-224) وسطر «gh CLI unavailable: GitHub PR/workstream merge-state cross-check skipped» — كلها إخبارية لا تفشل البوابة.
8. **عدّ الرحلات: ملف UX يعرّف 12 رحلة لا 13** — القسم 3 فيه §3.1–§3.12 فقط. طلب المالك ذكر «الرحلات الـ 13»؛ لا رحلة 13 بالملف المرجعي (أقرب محتوى إضافي هو «محاكاة يوم كامل» §4 وهي ليست رحلة مرقمة). عدّ مستقل: `rg -c "^### 3\." ux-final.md` = 12.
9. **`src/domain/planning/` باقٍ عمدًا:** الصف الوحيد `planned` بجرد الحذف — مستهلكوه الأحياء أربع صفحات أدواتي وخدمتا التخطيط والتقدير ومخزن cost-estimates، والنقل يحتاج قرار مالك منفصلًا (`DELETION-MANIFEST.md:27` + `M6.1-evidence.md §التأجيل`).
10. **أسئلة المالك الثلاثة المفتوحة من التدقيق التنفيذي السابق** (AQ-1 صيغة مؤشر C-09 خارج P-10، AQ-2 نص E-AMOUNT للصيغة غير الصالحة، AQ-3 مصير MNG-LOCAL-03 بعد الدمج) لم تُحسم بعد — موثقة في `POST-EXECUTION-AUDIT.md §6` وكلها بقراءة آمنة مطبقة بانتظار القرار.

---

## 4. منطقة 1 — البناء والاختبارات

### 4.1 البوابة الكاملة (`pnpm check` — تشغيل كامل على الرأس `8ace2af2`)

الأمر: `pnpm check` ← **exit 0** (سلسلة كاملة). النتيجة لكل جزء (المصدر: سجل التشغيل):

| الجزء | النتيجة | الدليل |
|---|---|---|
| operations-control:test | ✅ 9/9 | `Ran 9 tests in 0.042s … OK` |
| operations-control:check | ✅ (مع تحذيرات §3/7) | `Operations Control valid: 129 items, 95 workstreams, 0 active claims` |
| typecheck | ✅ | `tsc --noEmit` بلا مخرجات (نجاح) |
| lint | ✅ | eslint على src/tests/client/worker/tools بأسقف 37 تحذيرًا — صفر فشل (الحارس: `check-lint-warning-baseline: PASS — 0 تحذيرًا بالضبط`) |
| format:check (prettier) | ✅ | بلا مخرجات فشل |
| text-density | ✅ | 25 سطحًا كلها OK ضمن سقوف §10 (منها: DeliveryBookingDetail 147/147، AskMicro 17/61، Tools 18/34) |
| design-guards | ✅ | `Design token guards (§9): no raw hex` + `Theme contrast guard (D5): 92 pairs pass` + stylelint |
| الحراس الـ28 | ✅ | كل واحد PASS — أبرزها بالدليل أدناه |
| جناح الجذر | ✅ 53 ملفًا/736 اختبارًا | `Test Files 53 passed (53) — Tests 736 passed (736)` |
| prototype:check | ✅ | ضمن السلسلة |
| جناح التطبيق | ✅ 201 ملفًا/1690 اختبارًا | `Test Files 201 passed (201) — Tests 1690 passed (1690)` |
| prototype:build | ✅ | `✓ built in 3.64s` + `bundle-budget: PASS` entry 110,935/650,000 بايت خام (gzip 34,429/155,300) + `check-bundle-surfaces: PASS` + `build-worker: OK` 460,004 بايت |

من الحراس الـ28 (عيّنة بأدلتها الحرفية): `check-secrets: PASS — 1996 files scanned, 0 secret patterns` · `check-doc-index-coverage: catalog coverage complete` · `check-manage-literal-text: PASS — 60 ملف سطح مانج مفحوصًا؛ 0 حرفية عربية` · `check-money-minor-casts: PASS — 288 ملف إنتاج؛ صفر تأكيدات داخلية إلى عائلة Minor` · `module-boundaries: PASS` (0 حافة واجهة→مجال، 0 حافة عميل→مانج) · `file-size-ratchet: PASS — 457 ملفًا… إرساءات موثقة 64`.

### 4.2 جدول اختبارات المواصفات S1–S9 وT1–T60

منهجية العد: خريطة آلية لكل معرف داخل أسماء `it()` وسياقها المباشر عبر ملفات `worker/tests/manage.v2.*.test.ts` و`tests/manage/*.ts` واختبارات DOM للعميل، ثم إثبات النجاح من الجناح الأخضر (201/1690 + 53/736 — أي فشل اختبار يُفشل الملف كله) مع إعادة تشغيل موجهة لملفات S1/T17/T28. عمود INV = هل ينتهي الاختبار بـ`assertLedgerCoreInvariants` (INV-1+INV-2 معًا)؟

| المعرف | الاختبار الأساسي (ملف:سطر) | النتيجة | INV بالآخر؟ |
|---|---|---|---|
| S1 | `manage.v2.saleDeliveryCost.test.ts:137` «reaches the spec's exact integers: profit 75, expected 65, cash 75, account 250, receivable 50» (+ `figures.test.ts:210`) | ✅ | ✅ |
| S2 | `manage.v2.phaseGate.test.ts:66` «profit −220, cash 480, payable 200…» | ✅ | ✅ |
| S3 | `manage.v2.cancelSale.test.ts:134` «(a) keep all 30: profit +30 on the cancel date» | ✅ | ✅ |
| S4 | `manage.v2.saleReturn.test.ts:127` «nets the revenue and the cash to zero» | ✅ | ✅ |
| S5 | `manage.v2.collectPay.test.ts:302` «Q2 then Q6: cash +100, OPEN +100, profit 0» | ✅ | ✅ |
| S6 | `manage.v2.collectPay.test.ts:789` «S6 pay half — borrow 50 then pay 50» | ✅ | ✅ |
| S7 | `manage.v2.reconcile.test.ts:180` «Q19 −5; profit −25 ONLY; unexplained نقص 5» | ✅ | ✅ |
| S8 | `manage.v2.reconcile.test.ts:247` «applies the proposed transfer… profit unchanged» | ✅ | ✅ |
| S9 | `manage.v2.ownerMoney.test.ts:336` «Q12: cash −200, OWN_OUT +200, profit unchanged» | ✅ | ✅ |
| T1 | `manage.v2.deliver.test.ts:241` «REV +50, customer_refund 10; profit +50» | ✅ | ✅ |
| T2 | `manage.v2.saleReturn.test.ts:146` «remainder 20, net revenue 50, box unchanged» | ✅ | ✅ |
| T3 | `manage.v2.saleReturn.test.ts:174` «remainder 0, refunds 10, net cash 20» | ✅ | ✅ |
| T4 | `manage.v2.unknownOpening.test.ts:182` «Q1 = 200 on created_on; profit 60; net worth 260; UNEXP 0» | ✅ | ✅ |
| T5 | `manage.v2.correct.test.ts:250` «October profit +45, November unchanged» | ✅ | ✅ |
| T6 | `manage.v2.collectPay.test.ts:625` «E-NAME-REQUIRED-FOR-DEBT and nothing persists» | ✅ | ✅ |
| T7 | `manage.v2.collectPay.test.ts:691` «collect 80 on outstanding 50: E-OVERPAY» | ✅ | ✅ |
| T8 | `manage.v2.expense.test.ts:193` «cash −30 and w.negative_box warning» | ✅ | ✅ |
| T9 | `manage.v2.mergeSplit.test.ts:161` «Q14 60; cash 160; account merged» | ✅ | ✅ |
| T10 | `manage.v2.mergeSplit.test.ts:210` «Q14 40; cash 120; account 40» | ✅ | ✅ |
| T11 | `manage.v2.cancelSale.test.ts:173` «PRE 0, payable 30, profit 0; then OP-PAY settles» | ✅ | ✅ |
| T12 | `manage.v2.products.test.ts:346` «expected profit on cost 18 after change to 20» | ✅ | ✅ |
| T13 | `manage.v2.collectPay.test.ts:751` «cash −70, payable 0, OPEN −70, profit 0» | ✅ | ✅ |
| T14 | `manage.v2.products.test.ts:441` + `figures.test.ts:401` «expected 90; top sellers 250/60; top profit 70/30» | ✅ | ✅ |
| T15 | `manage.v2.expense.test.ts:268` «Q10 + Q8 on cash: EXP +15, OWN_IN +15» | ✅ | ✅ |
| T16 | `manage.v2.expense.test.ts:346` «EXP +120, cash −50, payable 70» | ✅ | ✅ |
| T17 | `manage.v2.undoDelivery.test.ts:144` «REV 0, remainder 0, PRE 70, cash 70, net worth 0» | ✅ | ✅ |
| T18 | `manage.v2.priceCorrection.test.ts:112` «REV 90 on delivery date, refund 10» | ✅ | ✅ |
| T19 | `manage.v2.products.test.ts:517` «unknown expected profit; REV +40» | ✅ | ✅ |
| T20 | `manage.v2.saleCreate.test.ts:195` «E-NO-LINES» | ✅ | — (رفض، لا شيء يُكتب) |
| T21 | `manage.v2.saleCreate.test.ts:262` «no ledger row appears (INV-9)» | ✅ | ✅ |
| T22 | `manage.v2.writeOff.test.ts:171` «AR −3, REV −3; net 22» | ✅ | ✅ |
| T23 | `manage.v2.collectPay.test.ts:566` «Q6 50 + Q18 5; S-OVERPAY-KEPT» | ✅ | ✅ |
| T24 | `manage.v2.cancelSale.test.ts:210` «REV +12, cash −8, PRE 0» | ✅ | ✅ |
| T25 | `manage.v2.writeOff.test.ts:306` «AR −50, OWN_OUT +50» | ✅ | ✅ |
| T26 | `manage.v2.phaseGate.test.ts:209` «cash back to original; profit unchanged» | ✅ | ✅ |
| T27 | `manage.v2.collectPay.test.ts:372` «allocation 30, 40, 30; 20 remains» | ✅ | ✅ |
| T28 | `manage.v2.unknownOpening.test.ts:260` «Q12 300, Q19 −100; profit 440; net worth 40» | ✅ | ✅ |
| T29 | `manage.v2.correct.test.ts:391` «E-CORRECTION-BREAKS-BALANCES» | ✅ | ✅ |
| T30 | `manage.v2.expense.test.ts:413` «Q8 of 14; delivery portion on operation» | ✅ | ✅ |
| T31 | `manage.v2.tracker.test.ts:116` «identical figures; delivery stays in log» | ✅ | ✅ |
| T32 | `manage.v2.tracker.test.ts:183` «identical ledger shapes and §8 rows» | ✅ | ✅ |
| T33 | `manage.v2.absence.test.ts:147` «complete = true; flag cleared» | ✅ | ✅ |
| T34 | `manage.v2.reconcile.test.ts:298` «proposal 10; Δcash −40 → Q19» | ✅ | ✅ |
| T35 | `manage.v2.correct.test.ts:448` «E-CORRECTION-BREAKS-BALANCES (undo first)» | ✅ | ✅ |
| T36 | `manage.v2.collectPay.test.ts:451` «one Q6 of 20; remainder 5» | ✅ | ✅ |
| T37 | `manage.v2.undoDelivery.test.ts:178` «REV 0, PRE 55, cash +55, net worth 0» | ✅ | ✅ |
| T38 | `manage.v2.operations.setup.test.ts:176` «AR 40; OPEN +40; profit 0» | ✅ | ✅ |
| T39 | `manage.v2.writeOff.test.ts:350` «E-OVERPAY, nothing persists» | ✅ | ✅ |
| T40 | `manage.v2.deliver.test.ts:430` «E-DATE-ORDER» | ✅ | — (رفض) |
| T41 | `manage.v2.mergeSplit.test.ts:283` «split 80 > cash 50 → E-SPLIT-AMOUNT» | ✅ | ✅ |
| T42 | `manage.v2.reconcile.test.ts:393` «reverses on date; reconciliation not reopened» | ✅ | ✅ |
| T43 | `manage.v2.expense.test.ts:317` «both boxes unchanged, profit −15» | ✅ | ✅ |
| T44 | `manage.v2.saleCreate.test.ts:318` «remainder under new name, no ledger row» | ✅ | ✅ |
| T45 | `manage.v2.reconcile.test.ts:358` «Δ flips +10; Q19 +10» | ✅ | ✅ |
| T46 | `manage.v2.mergeSplit.test.ts:246` «Q14 20; total unchanged» | ✅ | ✅ |
| T47 | `manage.v2.mergeSplit.test.ts:328` «E-MERGE-UNKNOWN» | ✅ | — (رفض) |
| T48 | `manage.v2.saleCreate.test.ts:392` «every open sale regardless of tracker flags» | ✅ | ✅ |
| T49 | `manage.v2.deliver.test.ts:390` «default actual = yesterday; REV dated yesterday» | ✅ | ⚠️ لا تأكيد INV (§3/4) |
| T50 | `manage.v2.cancelSale.test.ts:226` «E-OVERPAY» | ✅ | — (رفض) |
| T51 | `manage.v2.collectPay.test.ts:707` «E-NO-OPEN-BALANCE (before overpay rule)» | ✅ | — (رفض) |
| T52 | `manage.v2.correct.test.ts:491` «Q6 22 + Q17 3 reversed; new Q6 25» | ✅ | ✅ |
| T53 | `manage.v2.mergeSplit.test.ts:339` «E-MERGE-UNKNOWN» | ✅ | — (رفض) |
| T54 | `manage.v2.figures.test.ts:641` «1,250.000 د (report) / 1,250 د (dashboard); dd/mm/yyyy» + `managePresentation.unit.test.ts` (T54 M5.10) | ✅ | — (اختبار عرض قراءة فقط) |
| T55 | `manage.v2.operationHandler.test.ts:185` «applies once: one operation, byte-identical replay» + 8 اختبارات إعادة إرسال في الملفات الأخرى (collectPay:1022, writeOff:467, ownerMoney:763, correct:642, expense:665, routeAccess:219, setup:325) | ✅ | ✅ |
| T56 | العميل: `StartPage.dom.test.tsx:159` و`ReconcilePage.dom.test.tsx:509` و`ProductsPage.dom.test.tsx:103` و`OpSaleForm.dom.test.tsx:330` — «E-OFFLINE ولا يُحفظ شيء» (46/46 ضمن الجناح) | ✅ | — (طبقة واجهة) |
| T57 | `manage.v2.deliver.test.ts:411` «default actual 22/11; no E-DATE-ORDER» | ✅ | ⚠️ لا تأكيد INV (§3/4) |
| T58 | `manage.v2.absence.test.ts:240` «complete NULL; periods incomplete» | ✅ | ✅ |
| T59 | `manage.v2.mergeSplit.test.ts:304` «account active, no ledger entry» | ✅ | ✅ |
| T60 | `manage.v2.collectPay.test.ts:658` (النصف المالي) + `OpSaleForm.dom.test.tsx` (الصف المجمّع op.sale تحت مرشّحي op.sale وop.collect) | ✅ | ✅ |

**الخلاصة:** 69/69 معرفًا مغطى وناجح (صفر ❌). عمود INV: 59/69 ينتهي بتأكيد INV-1+INV-2 صراحة؛ 8 منها مبررة بحكم النوع (اختبارات رفض لا شيء يُكتب: T20/T40/T47/T50/T51/T53 — واختبارا عرض/واجهة: T54 وT56)؛ وبقي **اثنان (T49 وT57) يغيّران حالة دون التأكيد** — ملاحظة §3/4.

### 4.3 الحساب اليدوي الثلاثي (S1، T17، T28)

حسبتُ كل سيناريو يدويًا (بالفلس: 1 د.أ = 1000 فلس) وقارنته بالنص الحرفي للمواصفة §13 وبناتج النظام (قيم التوكيد داخل الاختبارات المنفذة على PostgreSQL حقيقي — أعدت تشغيل الملفات الثلاثة بنفسي: 20/20 ناجحة):

| السيناريو | حسبته بيدي | المواصفة §13 | توكيد النظام (الملف:السطر) | التطابق |
|---|---|---|---|---|
| **S1** ربح = 250−170−5 = **75** · متوقع = 250−180−5 = **65** · نقد = 200+50−170−5 = **75** · حساب = 100+150 = **250** · مستحق محمد = 200−150 = **50** · صافي القيمة = 375 = افتتاحي 300+ربح 75 | كلها كما أعلاه | «profit 75, expected 65, cash 75, account 250, receivable 50» | `saleDeliveryCost.test.ts`: `netProfit.fils = 75_000`، `expectedProfitFils = 65_000`، `netSales = 250_000`، `expenses = 175_000` | ✅ تطابق ثلاثي تام |
| **T17** نقد = 20+50 = 70 (الإلغاء لا يغيره) · PRE = 20−20+50 = **70** · REV = **0** · المتبقي (AR) = **0** · صافي القيمة = 70−70 = **0** | كما أعلاه | «REV 0; remainder 0; PRE 70; cash 70 (unchanged); scheduled; net worth 0» | `undoDelivery.test.ts:152-158`: `boxBalance=70_000`, `REV=0`, `AR=0`, `PRE=70_000`, `netWorth=0` | ✅ تطابق ثلاثي تام |
| **T28** الرصيد بعد العمليات = 500−60 = 440 · computed_opening = 40−440 = **−400** → Q1(0) + Q12 **300** (BOX −300, OWN_OUT +300) + Q19 **−100** (BOX −100, UNEXP −100) · نقد = 440−300−100 = **40** · الربح = **440** (Q12/Q19 لا يمسان الربح) | كما أعلاه | «Q1 0; Q12 300; Q19 −100; profit 440; net worth 40» | `unknownOpening.test.ts:260+`: `boxBalance=440_000` قبل الإنهاء ثم `140_000` بعد Q12، والإدخال الأول بعد الفتح `entry_type="Q19"` | ✅ تطابق ثلاثي تام |

---

## 5. منطقة 2 — منطق الدفتر

### 5.1 أنواع القيود Q1–Q20 مقابل §4

**التعريف في مكان واحد:** `src/domain/manage/ledger/registry.ts:24-64` — `LEDGER_ENTRY_TYPE_IDS` بالترتيب الحرفي Q1…Q20، ولكل نوع `allowedAccounts` و`signRules` من ترحيلات §4 الحرفية، و`reversible: Q20=false` وحدها (E-REVERSE-REVERSAL). **فحص التطابق سطرًا بسطر عبر اختبار جدولي لكل نوع** في `tests/manage/ledger.test.ts` (كلها ضمن 736/736 الخضراء):

| النوع | اختبار الترحيلات (tests/manage/ledger.test.ts) | التطابق مع §4 |
|---|---|---|
| Q1 | :204 (S1: BOX +a, OPEN +a) + :211 (a=0 مسموح بلا ترحيلات) | ✅ |
| Q2 | :232 (T38: AR +a, OPEN +a) | ✅ |
| Q3 | :248 (T13: AP +a, OPEN −a) | ✅ |
| Q4 | :262 (S1: BOX[k] +a, PRE[s] +a) | ✅ |
| Q5 | :279-303 أربع حالات (P>p / p>P / p=0 / p=P) حرفي خطوات Q5 الأربع | ✅ |
| Q6 | :348 (T52: BOX[k] +a, AR[L] −a) | ✅ |
| Q7 | :363 (T13: BOX[k] −a, AP[L] −a) | ✅ |
| Q8 | :378 (T30: BOX[k] −t, EXP[c] +t) | ✅ |
| Q9 | :393 (T16: AP[L] +t, EXP[c] +t) | ✅ |
| Q10 | :410 (T15: BOX[k] +a, OWN_IN +a) | ✅ |
| Q11 | :424 (S6: BOX[k] +a, AP[L] +a) | ✅ |
| Q12 | :439 (S9: BOX[k] −a, OWN_OUT +a) | ✅ |
| Q13 | :455 (T25: BOX[k] −a, AR[L] +a) | ✅ |
| Q14 | :470 (BOX[k1] −a, BOX[k2] +a) | ✅ |
| Q15 | :487-526 ثلاث حالات (m=p / رد فوري / رد لاحق) | ✅ |
| Q16 | :559-606 (S4 + جزئي مع مستحق + استرداد فوري/لاحق + x=r) | ✅ |
| Q17 | :632 (باقي بيع: AR −a, REV −a write_off) + :648 (سابق: OPEN −a) + :663 (قرض: OWN_OUT +a) | ✅ |
| Q18 | :671 (BOX[k] +e, REV[s] +e rev_kind=overpayment) | ✅ |
| Q19 | :695-718 (موجبة وسالبة: BOX[k] ±diff, UNEXP ±diff) | ✅ |
| Q20 | :725 (كل ترحيلات q بإشارة معكوسة، بتاريخ q، reverses_entry_id=q.id) + اختبار «Q20 يرحّل إلى الحسابات العشرة» | ✅ |

### 5.2 قاعدة التوازن لكل قيد (§3.8) وR-11 وR-12 وR-25 وINV-2

| البند | الحالة | الدليل |
|---|---|---|
| §3.8 المعادلة | ✅ | `src/domain/manage/ledger/balanceRule.ts:22-42` — `EQUATION_COEFFICIENTS` الحرفية للمعادلة و`entryBalanceDifferenceFils` (جمع خالص بـ`addFils`). الفرض: `validateEntry.ts` (القاعدة 7 من رأس الملف): «المعادلة §3.8 لا تساوي صفرًا على ترحيلات القيد (INV-10) — القيد السيئ يُرفض هنا قبل الوصول إلى القاعدة» |
| رفض القيد غير المتوازن | ✅ | `tests/manage/ledger.test.ts:1061-1062` — describe «الرفض: معادلة التوازن (§3.8/INV-10)» + it «يرفض القيد الذي لا يتصفّى على المعادلة قبل أي وصول إلى القاعدة» (ناجح ضمن 736/736) |
| **R-11 تجربة UPDATE/DELETE حية** | ✅ | أطلقتُ PostgreSQL 17 المضمن نفسه الذي تستخدمه اختبارات المستودع، طبقتُ الهجرات العشرين، وزرعت صف قيد وترحيل، ثم نفذت المحاولات مباشرة. **الناتج الحرفي:** `UPDATE ledger_entry` → **REJECTED**: `invalid input syntax for type integer: "… — ledger_entry is append-only (Manage §3.8): UPDATE and DELETE are rejected at the database level"` · `DELETE ledger_entry` → **REJECTED** (الرسالة نفسها) · `UPDATE ledger_posting` → **REJECTED** · `DELETE ledger_posting` → **REJECTED** · (ضابطا التحكم: UPDATE بلا صفوف = نجح بلا تعديل، وINSERT = نجح — التذييل فقط). الآلية: مشغّلان BEFORE UPDATE OR DELETE بالهجرة `0018_manage_v2_schema.sql:360-371` |
| R-12 المعاملة الواحدة | ✅ | `operationHandler.ts:334-345`: «`sql.begin`، معاملة واحدة: الحجز + العملية + أسطر الرصيد + القيود + الترحيلات، commit or nothing»، مع خطاف `injectFailureAfterFirstWrite`. الاختبار: `operationHandler.test.ts:244` «rolls back operation, entries AND the reservation; retry re-executes» + `:459` «commits operation + balance line + entry + postings together» |
| R-25 نفس الطلب مرتين | ✅ | قيد القاعدة: `0019_manage_v2_idempotency.sql:53` `PRIMARY KEY (project_id, request_id)` — الحجز **داخل المعاملة نفسها** (operationHandler.ts:345-351). الاختبارات: `operationHandler.test.ts:185` «applies once: byte-identical replay» + `:215` «two parallel same-id requests → exactly one application» + `:333` «rejects a direct duplicate INSERT at the database» + `:357` «reserve-then-write on separate transactions loses the race» (الشكل القديم يتكرر — البرهان المعاكس) |
| INV-2 الرفض عند السالب | ✅ | الفحص: `stateChecks.ts:127-150` (كل مستحق قائم ≥ 0 وكل PRE ≥ 0) — يُفرض على التعديل/الإلغاء داخل المعاملة (`correct.ts:192-194` E-CORRECTION-BREAKS-BALANCES، نفس النمط في `cancelOperation.ts`)، وعند المصدر في كل مخطط (مثال `collect.ts:204` reject E-OVERPAY). اختبار التحقير: `invariants.test.ts:438` «تحصيل 80 من مستحق 50 يجعل القائم −30000» |
| قاعدة `delta_minor ≠ 0` وشكل الترحيل | ✅ | `validateEntry.ts` القواعد 1–6 + اختباراتها في `ledger.test.ts:877-1005` (نوع مجهول/تاريخ فارغ/حساب ممنوع/إشارة معكوسة/مقدار صفري/فئة EXP حصرية) |

⚠️ ملاحظة واحدة بالمنطقة: اختبارا T49/T57 (§3/4) — لا مساس بمنطق الدفتر نفسه.

---

## 6. منطقة 3 — العمليات (§5)

26 نوع عملية بجدول §5.0 كلها منفذة. البنية: مخطط دومين خالص لكل عملية (`src/domain/manage/operations/*.ts` — 24 ملف مخطط) + معالج واحد (operationHandler) + مسار API لكل واحدة (`api/manage-v2/*` — 50 نقطة نهاية). رسائل الخطأ كلها من كتالوج §11 الحرفي (المنطقة 9 أدناه تثبت التطابق النصي).

| العملية | مسار السيرفر | المخطط | الاختبار الأساسي | الحالة |
|---|---|---|---|---|
| OP-SETUP | POST `api/manage-v2/setup` | setup.ts | operations.setup.test.ts (Q1 لكل صندوق + فتح مجهول بلا قيد :96/:120) | ✅ |
| OP-ADD-BOX | `api/manage-v2/add-box` | addBox.ts (E-BOX-LIMIT/R-9) | addBoxRoute.test.ts | ✅ |
| OP-ADD-PRIOR-BALANCE | `api/manage-v2/add-prior-balance` | addPriorBalance.ts | operations.setup.test.ts:176 (T38/T13) | ✅ |
| OP-SALE-CREATE | `api/manage-v2/sale-create` | saleCreate.ts (E-NO-LINES/E-QTY/E-NAME-REQUIRED) | saleCreate.test.ts | ✅ |
| OP-PREPAYMENT | `api/manage-v2/prepayment[/:saleId]` | prepayment.ts (E-SALE-STATE) | prepayment.test.ts | ✅ |
| OP-SALE-DELIVERY-COST | `api/manage-v2/sale-delivery[/:saleId]` | saleDeliveryCost.ts | saleDeliveryCost.test.ts (S1/T30/T43) | ✅ |
| OP-DELIVER | `api/manage-v2/deliver/:saleId` | deliver.ts (E-PRICE-REQUIRED/E-SALE-STATE/E-DATE-ORDER/E-NAME-REQUIRED-FOR-DEBT) | deliver.test.ts (T40/T49/T57) | ✅ |
| OP-CANCEL-SALE | `api/manage-v2/cancel-sale/:saleId` | cancelSale.ts (E-CANCEL-DELIVERED/E-OVERPAY) | cancelSale.test.ts (S3/T11/T24/T50) | ✅ |
| OP-RETURN | `api/manage-v2/return/:saleId` | saleReturn.ts (E-RETURN-AMOUNT) | saleReturn.test.ts (S4/T2/T3) | ✅ |
| OP-PRICE-CORRECTION | `api/manage-v2/price-correction/:saleId` | priceCorrection.ts | priceCorrection.test.ts (T18) | ✅ |
| OP-UNDO-DELIVERY | `api/manage-v2/undo-delivery/:saleId` | undoDelivery.ts (E-UNDO-DELIVERY-BLOCKED) | undoDelivery.test.ts (T17/T37) | ✅ |
| OP-COLLECT | `api/manage-v2/collect` | collect.ts (تخصيص بالاسم/E-OVERPAY/E-NO-OPEN-BALANCE/Q17/Q18/S-OVERPAY-KEPT) | collectPay.test.ts (S5/T7/T22/T23/T27/T36/T51) | ✅ |
| OP-WRITE-OFF | `api/manage-v2/write-off` (+alias `/writeoff`) | writeOff.ts | writeOff.test.ts (T25/T39) | ✅ |
| OP-PAY | `api/manage-v2/pay` | pay.ts (E-OVERPAY/«التزام سابق» Q3+Q7) | collectPay.test.ts:751 (T13) | ✅ |
| OP-EXPENSE | `api/manage-v2/expense` | expense.ts (E-AMOUNT/E-NAME-REQUIRED، sale_delivery ممنوعة من النموذج R-10) | expense.test.ts (S2-parts/T8/T15/T16/T29-state/T30) | ✅ |
| OP-OWNER-DEPOSIT | `api/manage-v2/owner-deposit` | ownerMoney.ts (Q10/Q11) | ownerMoney.test.ts:246 (S6) | ✅ |
| OP-OWNER-WITHDRAWAL | `api/manage-v2/owner-withdrawal` | ownerMoney.ts (Q12/Q13) | ownerMoney.test.ts:336 (S9) | ✅ |
| OP-TRANSFER | `api/manage-v2/transfer` | transfer.ts (E-BOX-STATE) | ownerMoney.test.ts (T9/T10) | ✅ |
| OP-MERGE-BOXES | `api/manage-v2/merge-boxes` | mergeBoxes.ts (E-MERGE-UNKNOWN/E-BOX-STATE) | mergeSplit.test.ts (T9/T46/T47/T53) | ✅ |
| OP-SPLIT-BOXES | `api/manage-v2/split-boxes` | splitBoxes.ts (E-SPLIT-AMOUNT) | mergeSplit.test.ts (T10/T41/T59) | ✅ |
| OP-TRACKER-HIDE | `api/manage-v2/tracker-hide/:saleId` | tracker flags بلا أثر مالي | tracker.test.ts (T31) | ✅ |
| OP-TRACKER-ADD | `api/manage-v2/tracker-add/:saleId` | كذلك | tracker.test.ts (T32) | ✅ |
| OP-RECONCILE | `api/manage-v2/reconcile` + `reconcile-diff` + `reconciliations` | reconcile.ts (Q19/Q14 المقترح/أسئلة §10.4) | reconcile.test.ts (S7/S8/T34/T42/T45) | ✅ |
| OP-RETURN-AFTER-ABSENCE | `api/manage-v2/absence-detect` + مسارات return/* | absence.ts + return flow | absence.test.ts (T33/T58) + ReturnFlow.dom.test.tsx | ✅ |
| OP-CORRECT | `api/manage-v2/correct` | correct.ts (Q20 ثم القيم الجديدة بالتاريخ الأصلي؛ E-CORRECTION-BREAKS-BALANCES) | correct.test.ts (T5/T29/T35/T52) | ✅ |
| OP-CANCEL-OPERATION | `api/manage-v2/cancel-operation` | cancelOperation.ts (E-REVERSE-REVERSAL) | windows.test.ts + correct.test.ts | ✅ |

⚠️ لا شيء بالمنطقة. عمود الرسائل: مطابقة §11 حرفية (منطقة 9).

---

## 7. منطقة 4 — الأرقام (§8 و§8.2)

**المكان الواحد:** `worker/application/manage/readModel.ts:619-620` — `computeManageFigures(sql, projectId, today, periodKind)`: «Compute every §8/§8.2 figure of one project for one period». المنطق الحسابي الخالص في `src/domain/manage/figures/index.ts` (199 سطرًا: حدود الفترات، نسبة العشرة `perTenRatio`، الربح المتوقع، تسميات الفترات R-21). كل شاشة تقرأ منه عبر مسارات القراءة (`api/manage-v2/figures` وأخواتها) وكل رقم معروض يصل بنصه الجاهز (`text`/`textDashboard`).

| الشكل §8 | من يحسبه | الاختبار |
|---|---|---|
| رصيد الصندوق/الإجمالي/غير معروف | readModel (صفر جزئي أبدًا) | figures.test.ts (unknown → `l.unknown_balance`) |
| المستحقات/الالتزامات/«منها دفعات مقدمة» | readModel | figures.test.ts + NowPage.dom |
| المبيعات/المرتجعات/صافي المبيعات/المصاريف/صافي الربح (f) | readModel | figures.test.ts:210 (أعداد S1 الحرفية) |
| المعدات/السحوبات الشخصية (f) | readModel | figures.test.ts |
| نسبة العشرة + S-LOSS بدلها | `perTenRatio` (figures/index.ts:167+) | figures.test.ts (S9 إخفاء عند net sales ≤ 0) |
| أكبر بند/تنبيه المواد (>50%) | readModel | figures.test.ts |
| net_sale_revenue/الربح المتوقع (s) | readModel (NULL عند تكلفة مجهولة) | products.test.ts:346/441/517 (T12/T14/T19) |
| الأعلى مبيعًا/الأعلى ربحًا | readModel | figures.test.ts:401 (T14 حرفيًا) |
| الفرق غير المفسَّر (f) + صيغتا r.unexplained | readModel | figures.test.ts (S7) |
| أشرطة الربح (8 أسابيع/12 شهرًا/سنوات) | readModel | figures.test.ts + FinancePage.dom |
| صافي القيمة ومصادره | readModel | figures.test.ts (S9: −200 متوازن مع مصادره) |
| علم «غير مكتمل» | readModel | absence.test.ts (T33/T58) |
| §8.2 كل الصفوف (القائم/PRE/Δ/«المبلغ كاملاً»/«ما لديك وما عليك»/طلبات اليوم والغد بغض النظر عن المتتبّع…) | readModel + مسارات السياق (deliver-context/collect-context/reconcile-diff) | tests لكل سياق (deliver.test.ts:359 «fullAmountFils»…) |

**دليل صفر حساب مالي في الواجهة:** بحث مباشر عن عمليات حسابية على حقول مبالغ في كل صفحات ومكونات مانج (`client/src/pages/manage/*.tsx` و`components/manage/*.tsx`): **النتيجة صفر** — لا يوجد أي `+ − * /` على قيمة مبلغ/سعر/تكلفة. الوحيدات الموجودة: `parseJodInputToFils` (تحويل نص إدخال المستخدم إلى فلس صحيح **للإرسال فقط** — `moneyInput.ts:2-9` توثق الحد حرفيًا: «لا يُنسَّق هنا أي رقم محسوب؛ كل مبلغ معروض يأتي بنصه الجاهز من موديول قراءة §8 في الخادم»، والخادم يعيد التحقق من كل قيمة) وشواهد قيم من الخادم (`prepaymentFullFils` كنص جاهز). ⚠️ ملاحظة: وجود محلل إدخال بالعميل هو النمط الموثق المعتمد (العميل يرسل النية مفروسة بالفلس، والخادم مصدر الحقيقة — R-23 fix V1)، وليس حسابًا ماليًا.

---

## 8. منطقة 5 — وحدة المال

| البند | الحالة | الدليل |
|---|---|---|
| كل المبالغ بالفلس | ✅ | النوع: `MoneyFils` (`src/domain/manage/money/types.ts:18`) + دوال الفلس الخالصة (`addFils`, `jodTextFromFils` — fils.ts:103/113). الجداول: كل أعمدة المال `BIGINT *_minor` بالهجرة 0018 (unit_price_minor:147، cost_minor:160، final_price_minor:173، amount_minor:197، delivery_cost_minor:198، delta_minor:283…). التحويل الوحيد فلس→دينار عبر `jodTextFromFils` وحده («never a literal /1000» — رأس figures/index.ts) |
| لا أثر للقرش | ✅ | بحث `/100` و`*100` في كل مسارات مانج (مجال/عامل/واجهة): **صفر** نتائج كود — الإصابة الوحيدة تعليق القاعدة نفسها (`operationHandler.ts:36`: «no /100, no *100»). بحث `MoneyMinor` في مسارات مانج: **صفر** (يعيش فقط بالنواة المشتركة خارج مانج لأسطح أخرى). بحث منزلتين/toFixed(2)/«د.أ» في مانج: **صفر**. الحارس `check-money-minor-casts` PASS (288 ملفًا) |
| الدوال المشتركة الخمس لم تتغير مقابل main | ✅ | `git diff origin/main..HEAD` على الملفات الأربعة الحاوية: **diffBytes=0 لكل ملف** (مطابقة بالبايت): `formatMoneyMinor`/`formatMoneyWithUnit` (formatters.ts:98/105)، `persistedMoneyTextMinor` (src/domain/shared/currency.ts:31)، `parseEnglishNumericText` (englishNumeric.ts:33)، `EnglishNumberInput` (EnglishNumberInput.tsx:35) |
| عملة واحدة JOD | ✅ | `Currency = "JOD"` (currency.ts:1) + الرمز «د» من الكتالوج `l.currency` |

❔ واحدة: `persistedMoneyTextMinor` موجودة بالاسم الحرفي الذي طلبه المالك (currency.ts:31 — منسّق السجلات الدائمة للأسطح القديمة غير المانية، منزلتان بعقد JOD 1/100 المعتمد سابقًا) — لم يستخدمها مانج-في₂ إطلاقًا (بحث: صفر في مسارات مانج) وهذا صحيح لأن مانج لا يكتب نصوصًا مالية محفوظة إلا بفلسه الخاص.

---

## 9. منطقة 6 — النصوص والتنسيق

### 9.1 مقارنة الكتالوج مع §10/§11

مقارنة آلية (سكربت تحليل خارج المستودع) بين `client/src/application/manage/strings/ar.ts` (288 مدخلًا: 278 مفتاحًا مقتبسًا + 10 فئات §10.2) وجداول §10.1–§10.8 و§11:

| النتيجة | العدد | التفصيل |
|---|---|---|
| مطابقة حرفية تامة | **287/288** | قيم ونصوص متطابقة بالحرف، بما فيها العناصر النائبة {X}/{amount}/{days} |
| انحراف واحد موثق | 1 | `E-CORRECTION-BREAKS-BALANCES`: حُذفت الحاشية الإنجليزية (تعليق سلوك لا نص واجهة) — موثق في `ar.ts:8-11` ومغطى باختبار، والسلوك نفسه منفذ ومختبر |
| مفاتيح مشتقة من صفوف مجمّعة بالموصفة | 7 | `p.week/p.month/p.year/p.all` (صف واحد مجمّع بـ§10.5:736) و`t.to_me/t.by_me` (صف مجمّع بـ§10.7:835) و`c.top_sales` (§10.5:739 بقيم نائبة بلا عربية فلم يلتقطها عدّادي) — القيم مطابقة حرفيًا، التقسيم آلي |
| نصوص ناقصة | **0** | كل مفاتيح §10/§11 موجودة |
| نصوص مبتدعة خارج المواصفة | **0** | كل مفتاح زائد مردّه لصف موجود |

### 9.2 لا نص عربي حرفي بملفات الواجهة

- الحارس `check-manage-literal-text`: **PASS — 60 ملف سطح مانج مفحوصًا؛ 0 حرفية عربية** (المسموح: الكتالوج `strings/ar.ts` وحده).
- تحقق مستقل بالبحث اليدوي في `pages/manage` و`components/manage`: كل نص عبر `t()` من الكتالوج (شواهد في كل ملف: `t("f.box")`…). الاستثناءان المشروعان الموثقان خارج أسطح مانج: تسميات أجزاء التطبيق الأخرى (navigation.ts تستخدم `manageT` من باب الكتالوج المعلن) والاختبارات.

### 9.3 قواعد العرض R-19–R-22

| القاعدة | التطبيق | الاختبار |
|---|---|---|
| R-20 الأرقام الغربية والفواصل (1,250.000 / 1,250) | `jodTextFromFils` (3 منازل) + `jodDashboardAmount` (جمل اللوحة بلا كسور) — نص خادم جاهز دائمًا | T54: `figures.test.ts:641` + `managePresentation.unit.test.ts` («1250 دينارًا بالتقرير واللوحة») |
| R-21 التواريخ dd/mm/yyyy بلا أسماء أشهر + صيغ الفترات (أسبوع `22/11/2026 – 28/11/2026`، شهر `11/2026`، سنة `2026`) | `displayDate`/`periodLabel` (figures/index.ts:52-73) + `formatDateR21` بالعرض | T54 + اختبارات periodLabel |
| R-22 الرمز «د» بعد المبلغ بفراغ (لاحقة ثابتة بحقل الإدخال) | اللاحقة الثابتة `micro-manage-amount__suffix` + `l.currency` | ProductEditorPage.dom + T54 |
| R-19 صيغ العمر (اليوم/يومان/أيام/أسابيع/شهر…) | مفاتيح `l.age_*` الحرفية بالكتالوج + تركيب الخادم | NowPage.dom (بطاقات المستحقات المتأخرة «منذ {age}») |
| R-1a ثلاث منازل دائمًا (اللوحة استثناء موثق) | نص الخادم الجاهز بنمطيه | T54 + كل اختبارات الأشكال |

⚠️ ملاحظتان: (1) انحراف E-CORRECTION-BREAKS-BALANCES الموثق (§3/6) — قرار مالك. (2) سؤال AQ-1 المفتوح من التدقيق السابق حول صيغة مؤشر C-09 خارج P-10 (بقي على القراءة الموحدة الموثقة حتى قرار المالك).

---

## 10. منطقة 7 — رحلات المستخدم والشاشات

### 10.1 جرد الصفحات P-01–P-80

44 مسارًا حيًا بالموجّه (`client/src/app/MicroRouter.tsx`) تغطي كل الصفحات ذات المسارات. الصفحات الخطوة/النافذة داخل صفحاتها الأم كما يحدد ملف UX نفسه:

| الصفحة | المسار/الموضع | الحالة |
|---|---|---|
| P-01 البداية | `/manage/start` → StartPage | ✅ |
| P-10 مشروعي الآن | `/` → NowPage (MicroRouter.tsx:243) | ✅ |
| P-11 الإعدادات | `/manage/settings` | ✅ |
| P-12 عودة: الطلبات المتأخرة | `/manage/return/orders` | ✅ |
| P-13 عودة: المستحقات | `/manage/return/balances` | ✅ |
| P-14 تأكيد حُصِّل أو سُدِّد | `/manage/return/confirm` | ✅ |
| P-20 متتبّع الطلبات | `/manage/tracker` | ✅ |
| P-21 تفاصيل الطلب | `/manage/sale/:id` | ✅ |
| P-22 منتجاتي | `/manage/products` | ✅ |
| P-23 المنتج (إضافة/تعديل) | `/manage/products/new` + `/manage/products/:id` | ✅ |
| P-24 تأكيد الأرشفة | بطاقة داخل P-23 (ProductEditorPage.tsx:289) — «نافذة غير معلنة الحوارية» بنص UX | ✅ |
| P-30 المالية | `/manage/finance` | ✅ |
| P-31 قائمة الدخل | `/manage/finance/income` | ✅ |
| P-32 المركز المالي | `/manage/finance/position` | ✅ |
| P-33 مصادر صافي القيمة | `/manage/finance/sources` | ✅ |
| P-34/35/36 الأعلى مبيعًا/ربحًا/المصاريف حسب التصنيف | توسعات داخل البطاقات بـP-30 (FinancePage.tsx:220-288) — نص UX: «مش صفحة منفصلة» | ✅ |
| P-37 الصناديق | `/manage/boxes` | ✅ |
| P-38 إضافة صندوق | `/manage/boxes/add` | ✅ |
| P-39 دمج الصندوقين | `/manage/boxes/merge` | ✅ |
| P-40 فصل الصندوقين | `/manage/boxes/split` | ✅ |
| P-41 الحركات | `/manage/activity` | ✅ |
| P-42 تفاصيل الحركة | `/manage/activity/:id` | ✅ |
| P-43 النسخ السابقة | `/manage/activity/:id/versions` (صفحة مستقلة كاملة) | ✅ |
| P-44 المستحقات والالتزامات | `/manage/balances` | ✅ |
| P-45 تفاصيل مستحق/التزام | `/manage/balances/:id` | ✅ |
| P-46 إضافة مستحق/التزام سابق | `/manage/balances/add-prior` | ✅ |
| P-50–P-53 المطابقة (الخطوات الأربع) | `/manage/reconcile` (تدفق واحد بأربع خطوات) | ✅ |
| P-60 بيع أو طلب | `/manage/op/sale` | ✅ |
| P-61 اختيار بند + P-62 تعديل البند | خطوتا `OpSaleLineSteps` داخل P-60 — P-61 تنفتح تلقائيًا بالبيع الجديد (OpSalePage.tsx:6/:138) | ✅ |
| P-63 تحصيل أو سداد | `/manage/op/collect` | ✅ |
| P-64 مصروف أو شراء | `/manage/op/expense` | ✅ |
| P-65 إيداع أو سحب شخصي | `/manage/op/owner` | ✅ |
| P-66 تحويل | `/manage/op/transfer` | ✅ |
| P-67 تكلفة التوصيل التي دفعتها | `/manage/op/sale-delivery[/:saleId]` | ✅ |
| P-68 دفعة مقدمة | `/manage/op/prepayment[/:saleId]` | ✅ |
| P-70 تم التسليم | `/manage/op/deliver/:saleId` | ✅ |
| P-71 تحصيل أقل من المتبقي + P-72 الزيادة المحصَّلة | نافذتان داخل P-70 (OpDeliverPage.tsx:2-14 — قرار P-71 من `remainingAfterFils` الخادم) | ✅ |
| P-73 إلغاء الطلب | `/manage/op/cancel-sale/:saleId` | ✅ |
| P-74 المرتجع | `/manage/op/return/:saleId` | ✅ |
| P-75 إلغاء التسليم | `/manage/op/undo-delivery/:saleId` | ✅ |
| P-76 تصحيح السعر | `/manage/op/price-correction/:saleId` | ✅ |
| P-77 لن يُحصَّل | `/manage/op/write-off` | ✅ |
| P-78 حذف من المتتبّع | `/manage/op/tracker-hide/:saleId` | ✅ |
| P-79 إلغاء حركة | `/manage/op/cancel/:operationId` | ✅ |
| P-80 رفض التعديل أو الإلغاء | رسائل الرفيق المرافقة (companion messages) داخل P-42/P-75 — العقد الموحّد `ManageOperationMessages` | ✅ |

**صفر صفحة ❌.** كل ملفات الصفحات الأربعون لها اختبارات DOM مباشرة (خريطة الاختبارات المولدة: 68 صفحة، 40 منها مانج، كلها `direct` — الملفات الثلاثة بلا دليل مباشر ليست مانج).

### 10.2 المكونات المشتركة C-01–C-11

| المكون | الموضع | يتبع وصف UX؟ |
|---|---|---|
| C-01 حقل المبلغ | `components/manage/AmountField.tsx` | ✅ 3 منازل (R-1a)، يبدأ فارغًا/قيمة افتراضية، E-AMOUNT |
| C-02 اختيار الصندوق | `opFormParts.tsx:30` BoxPicker | ✅ «مخفي تمامًا مع صندوق واحد»: يُشترط على المستدعي — مثال `OpCollectPage.tsx:509-511` `{twoBoxes && !reconMode ? <BoxPicker/> : null}` (twoBoxes معرف :202) — والافتراضي آخر صندوق استُخدم (OpCollectPage.tsx:130-133) |
| C-03 مصدر الدفع | `opFormParts.tsx:63` SourcePicker | ✅ صندوق واحد = مفتاح «من مالي الشخصي» وحده، صندوقان = ثلاثة (تعليق R-18 حرفي بالملف) |
| C-04 سطر التاريخ | `opFormParts.tsx:120` DateLine | ✅ مطوي «التاريخ: اليوم»، يفتح منتقيًا بلا مستقبلي (E-FUTURE-DATE) |
| C-05 حقل الاسم | `components/manage/NameField.tsx` | ✅ نص حر + اقتراحات R-14 تُفلتر أثناء الكتابة بعد حذف المسافات، بقراءة `GET api/manage-v2/name-suggestions` |
| C-06 أزرار الفترة | ChoiceGroup + p.* بالمالية والتقارير | ✅ اختيار واحد محفوظ، الافتراضي «شهر» (readModel.ts:624) |
| C-07 الأزرار السريعة | `components/manage/QuickActionBar.tsx` | ✅ الأربعة بالترتيب الحرفي، ثابتة أسفل NowPage وFinancePage فقط |
| C-08 رسالة الخطأ | `manageErrorText` من الكتالوج | ✅ نص §11 حرفيًا ولا تمسح المدخلات (اختبارات E-* بالواجهة) |
| C-09 صف الطلب | `components/manage/OrderRow.tsx` | ✅ (اسم/وصف أول بند/الحالة/المدفوع… + «بدون اسم») |
| C-10 صف الحركة | `components/manage/ActivityRowView.tsx` | ✅ (جدول ج-1 + «معدَّلة»/«ملغاة» + «منها توصيل» + الصف المجمّع R-28 → P-42) |
| C-11 العمر | مفاتيح `l.age_*` الحرفية + تركيب الخادم | ✅ حسب R-19 بالمفاتيح فقط |

### 10.3 الرحلات (§3 بملف UX) وعدد الكبسات

- **عدد الرحلات بالملف: 12** (§3.1–§3.12) — طلب المالك ذكر 13؛ لا توجد §3.13 (⚠️ §3/8).
- **توليف الواجهة:** لا يوجد Playwright/اختبار متصفح حقيقي بالمستودع — آلية اختبار الواجهة هي DOM tests عبر vitest+jsdom+RTL (كلها خضراء ضمن 201/1690). لذلك مُرّ على الكود خطوة خطوة للرحلات، وتغطيتها باختبارات DOM موثقة:

| الرحلة | تغطية الاختبار | ملاحظة الكبسات |
|---|---|---|
| 3.1 البداية | StartPage.dom.test.tsx | ✅ «ابدأ» معطل حتى مبلغ أو «لا أعرف» (G-08) |
| 3.2 طلب مستقبلي بدفعة | OpSaleForm.dom.test.tsx:226/307 | ✅ P-61 تنفتح تلقائيًا (0 كبسة للخطوة 2 كما بالمستند) و«جزء» = OP-PREPAYMENT |
| 3.3 بيع مباشر كامل | OpSaleForm.dom.test.tsx:251 | ✅ «حفظ وتم التسليم» بثلاث كبسات (اختبار «OP-SALE-CREATE ثم OP-DELIVER بتحصيله الكامل») و«المبلغ كاملاً» افتراضي (R-23 V2 fix) |
| 3.4 تسليم وتحصيل جزء (T22) | deliver.test.ts + collectPay.test.ts:504 + writeOff.test.ts:171 | ✅ P-71 تظهر عند البقية (سؤال خادمي remainingAfterFils) |
| 3.5 تحصيل دين | collectPay.test.ts:302/451 | ✅ المبلغ معبأ بكامل القائم من الخادم |
| 3.6 مصروف آجل وسداد | expense.test.ts:346 + collectPay.test.ts:751 | ✅ «آجل» يخفي مصدر الدفع ويُظهر المورد |
| 3.7 سحب شخصي (S9) | ownerMoney.test.ts:336 | ✅ «سحب» + النوع الافتراضي «سحب شخصي» |
| 3.8 مطابقة بفرق (S7) | reconcile.test.ts:180 + ReconcilePage.dom.test.tsx | ✅ التدفق الكامل بالأسئلة وإعادة حساب Δ بعد كل جواب |
| 3.9 العودة بعد انقطاع | absence.test.ts:147/240 + ReturnFlow.dom.test.tsx | ✅ البطاقة أول P-10 ولا فتح تلقائي لأي صفحة (قرار مثبت) |
| 3.10 تصحيح حركة (T5) | correct.test.ts:250 + OpForms.dom.test.tsx | ✅ التاريخ الأصلي يُحمل معبأ |
| 3.11 إلغاء طلب بدفعة (T24) | cancelSale.test.ts:210 | ✅ سؤال الاحتفاظ معبأ بPRE |
| 3.12 مرتجع (T3) | saleReturn.test.ts:174 | ✅ سؤال الرد يظهر فقط عند r > المتبقي |

- **عدد الكبسات الفعلي مقابل المكتوب:** البنية الموفرة للكبسات مثبتة اختباريًا (P-61 تلقائية توفّر كبسة — OpSalePage.tsx:138؛ «المبلغ كاملاً» افتراضي يوفّر الإدخال — الاختبارات أعلاه؛ P-14 يظهر لصندوقين فقط). **العد الدقيق كبسة-كبسة لكل رحلة ❔** (لا يمكن قياسه بدقة بلا تشغيل متصفح تفاعلي؛ كل عناصره المكونة للعد مثبتة موجودًا بالكود والاختبارات).

### 10.4 القرارات الثابتة الثمانية

| القرار | الحالة | الدليل |
|---|---|---|
| التطبيق يفتح على «مشروعي الآن» | ✅ | MicroRouter.tsx:243 `<Route path="/" component={ManageNowPage} />` + R-24 (لا onboarding إلا لحساب بلا مشروع → P-01) |
| بطاقة العودة بمشروعي الآن (ليست صفحة تُفتح تلقائيًا) | ✅ | NowPage.tsx:5 (بطاقة العودة أول الصفحة) + البطاقة تفتح P-12 بكبسة (ReturnFlow.dom) — لا redirect تلقائي |
| الرسومات جوا البطاقات | ✅ | `micro-manage-bars` داخل بطاقات P-30 (FinanceCards.tsx:78-83، مع تمييز الفترات غير المكتملة `--incomplete` والسالبة `--negative`) |
| حقل التوصيل بالمصروف ظاهر دائماً | ✅ | OpExpensePage.tsx:262 `label={t("f.delivery_cost")}` بلا أي شرط إخفاء (وحتى بوضع المطابقة — G-21 يخفي الحقول 4 و5 و7 وحدها) |
| نافذة اختيار المنتج تفتح نفسها ببيع جديد | ✅ | OpSalePage.tsx:6/:138 «تنفتح P-61 مباشرة» + اختبار OpSaleForm.dom:226 |
| الأزرار السريعة الأربعة ثابتة تحت بمشروعي الآن والمالية | ✅ | QuickActionBar داخل NowPage.tsx وFinancePage.tsx فقط (بحث بالمستخدمين) |
| الأقسام الفاضية تختفي بمشروعي الآن | ✅ | NowPage.tsx:261/320/352 — كل قسم مشروط `length > 0 ?` |
| «مطابق» لا تُعرض للفتح المجهول | ✅ | ReconcilePage (§7.1: حقل العدّ إجباري للصندوق المجهول) — ReconcilePage.dom.test.tsx |

---

## 11. منطقة 8 — حدود المكونات

| الحد | الحالة | الدليل (فعلته بنفسي مقابل `origin/main`) |
|---|---|---|
| الماركت والديليفري: ولا تغيير | ✅ | `git diff origin/main..HEAD` بكل صفحات/مكونات السوق والتوصيل والسائقين: **صفر ملفات Market*/Delivery*(مكوّن)/Driver*/G5 معدلة أو مضافة**. الملف الوحيد المتعلق: `DeliveryReview.tsx` **محذوف** وهو شاشة مانج القديمة حصرًا — موثق بالجرد: «ليست مكوّن التوصيل (IMPACT §13/§7)» (`DELETION-MANIFEST.md:31`) |
| «اسأل Micro»: التغيير الوحيد = إزالة المسودة المالية (S3) | ✅ | diff `AskMicro.tsx` = 12 سطرًا: حذف `AskDraftCard` و`draft` واقتراحات المسودة، مع تعليق «IMPACT S3: اقتراحات المسودة من الخادم تُهمل هنا… لا سطح كتابة من اسأل Micro أبدًا» + ملفا الاختبار الموافقان. البطاقة نفسها محذوفة بالجرد (صف 32، المرحلة ١ M1.3) |
| أدواتي: الفصل فقط | ✅ | diff `CostCalculator.tsx` = 8 أسطر: إزالة `inventory` من الخدمات وتمرير `inventory={null}` (مخزون مانج القديم زال — M6.1). بحث استيرادات مانج بصفحات أدواتي الثمانية (CostCalculator/HourValue/SalesQuantity/InvoiceShare/IdeaReview/EstimateDetail/G5DeclarationEditor/AskMicro): **صفر** `@/pages/manage|@/application/manage|@/components/manage` |
| مستوى التطبيق: لا تسجيل دخول ولا جدول مستخدمين بمانج | ✅ | هجرة 0018 تنشئ 13 جدولًا (project/box/product/product_component/sale/sale_line/balance_line/operation/ledger_entry/ledger_posting/absence_event/reconciliation/reconciliation_box) — **لا جدول مستخدمين**؛ المالك هو `owner_account_id` من هوية التطبيق (R-24). المصادقة بمستوى التطبيق (`worker/auth`) ومانج خلف `authedRoute` فقط |
| الشريط السفلي | ⚠️ | تغييران موثقان لا واحد: (1) تسمية مقعد الفتح «الرئيسية»→«مشروعي الآن» (s.now) — قرار المالك ١١/D-12 «التعديل الوحيد المسموح»؛ (2) مقعد «المالية» يفتح `/manage/finance` بدل `/finance` القديم المحذوف (M5.4، خريطة UX §1: «[تبويب] المالية └─ P-30»). كلاهما بالتسمية من الكتالوج والمقر والترتيب والأيقونات كما هي (navigation.ts:22-36) |
| حدود الطبقات §14.1/§14.3 | ✅ | حارس module-boundaries PASS: **0 حافة واجهة→مجال**، 0 حافة عميل→مانج (R10)، 0 حافة أجنبية من مجال مانج (R11)، الدومين بلا I/O (تواريخ تمرَّر نصوصًا — figures/index.ts:8-11). الأرقام كلها من readModel والعمليات كلها عبر المعالج الواحد |

---

## 12. منطقة 9 — الكود الميت والحذف

| البند | الحالة | الدليل |
|---|---|---|
| knip | ✅ | `KNIP_DISABLE_RAW_TRANSFER=1 pnpm knip` → **exit 0 بلا أي مخرجات** (صفر ملفات/تصديرات/تبعيات غير مستخدمة — بالطريقة الموثقة المعتمدة للمستودع) |
| جرد الحذف كامل | ✅ | 22 صفًا؛ كل الصفوف الـ21 الموسومة `deleted` **مفقودة فعلاً من الشجرة** (فحصت كل مسار واحدًا واحدًا: craft-order، financial-event، cash-continuity، inventory-material، supplier-purchase، direct-sale، owner-entitlement، asset، loan، received-loan، budget، recurring-expense، recurring-margin، financial-analysis، catalog، party، actual-time، DeliveryReview.tsx، AskDraftCard.tsx — كلها غير موجودة) |
| الصف المتبقي planned | ⚠️ موثق | `src/domain/planning/` باقٍ عمدًا (مستهلكوه: 4 صفحات أدواتي + خدمتا التخطيط والتقدير + مخزن cost-estimates) — التأجيل موثق بقرار M1.9/D-10 (الجرد:27 + M6.1-evidence §التأجيل) — ينتظر قرار مالك |
| المسارات القديمة محذوفة | ✅ | 77 ملف صفحة غير مانج تغير مقابل main: 64 محذوفًا (كلها شاشات مانج-في١ القديمة: Finance/Assets/CashWallets/Catalog/Collect/DirectSaleEditor…) + تعديلات إزالة (Settings.tsx: −283 سطرًا لبيوت مانج القديم، Profile.tsx: إزالة استمرارية النقد) — كلها موجات الحذف الموثقة M6.1 |
| مخازن مانج المحلية | ✅ | 34 مخزنًا محليًا حُذف مع رفع إصدار المخطط إلى 43: `indexedDbMigrations.ts:73` (DROPPED_MANAGE_STORES) و:115-118 (`oldVersion < 43 → deleteObjectStore`)؛ `localSchemaVersion = 43` (types.ts:46)؛ اختبار schema43 4/4 (قاعدة 42 تُرقّى فتُسقط الـ34 وتبقي الثمانية ببياناتها) |
| جدول manage_record | ✅ | هجرة أمامية `0020_drop_manage_record.sql`: `DROP TABLE manage_record` (مستند بالرأس: القرار ٣/D-8، صفر قراء/كتابات خارج التوثيق التاريخي) |
| مخزن ask-history | ✅ باقٍ (سليم) | `storage/local/askHistory.ts` موجود — مخزن «اسأل Micro» غير المالي (تاريخ الأسئلة)، خارج نطاق S3 (الذي حذف المسودة **المالية** فقط) — بقاء موافق للمخطط |
| TODO/FIXME | ✅ | بحث `TODO|FIXME|XXX|HACK` بكل مسارات مانج (مجال/عامل/واجهة، بلا اختبارات): **صفر** |

---

## 13. منطقة 10 — الأمن

| البند | الحالة | الدليل |
|---|---|---|
| SRV-03 (منع التكرار الذري) | ✅ FIXED-VERIFIED (مقترح للقبول — والقبول الرسمي للمالك) | تحققت اليوم بالرأس الحالي: القيد `0019:53` `PRIMARY KEY (project_id, request_id)`؛ الحجز داخل `sql.begin` (operationHandler.ts:345-351)؛ الاختبارات الثمانية بـ`operationHandler.test.ts:185-459` (تطبيق واحد/تزامن متوازٍ/فشل محقون بلا حجز معلق/تعارض جسم/استيلاء على حجز ميت/رفض إدراج مكرر على القاعدة/الشكل القديم يتكرر 3/3/كل الكتابات معًا) — كلها ضمن 1690 الخضراء |
| MNG-LOCAL-01 (لا كتابة مالية محلية) | ✅ FIXED-VERIFIED (مقترح — الإزالة الجذرية) | إزالة الـ34 مخزنًا برفع المخطط 43 (أعلاه)؛ حارسا `check-deleted-imports` (صفر استيراد لمسار محذوف) و`check-application-readwrite` (جسم القراءة 42/42 وصفر كتابة) PASS بالبوابة؛ `manageOnlineGuard` 8/8؛ T56 بأربعة ملفات DOM (46/46)؛ G13: `noAutoFinancialEffect.test.ts` «NO market or delivery or ask action ever creates or alters a Manage v2 financial record» |
| SRV-07 (الاستيراد والتصدير) | ✅/⚠️ | **شطر v1: NOT-APPLICABLE** (السطح القديم حُذف بهجرة 0020). **شطر v2: FIXED-VERIFIED مقترح** على مستوى دالة التطبيق: القفل `exportDelete.ts:262` `SELECT … FOR UPDATE` والبصمة داخل القفل؛ الاستيراد بمعاملة واحدة و`UNIQUE (owner_account_id)` (0018:123) وE-IMPORT-TARGET-NOT-EMPTY؛ اختبارات السباق والرجوع والحذف الكامل 12/12 على PostgreSQL حقيقي. ⚠️ **موصل الاستيراد (مسار HTTP) مؤجل بقرار موثق** (M2.13) — لا سطح مكشوف اليوم؛ الحذف/التصدير موصولان عبر `projectLifecycle` |

(بنود المالك المتبقية: MNG-LOCAL-03 DEFERRED-BY-OWNER قائم — §3/10.)

---

## 14. منطقة 11 — مطابقة المواصفات (R / INV / §14)

### 14.1 القواعد R-1–R-28

كل قاعدة: أين منفذة + الاختبار. القواعد المفحوصة بدليل مباشر أعلاه؛ هنا الإحالة المدمجة:

| القاعدة | الموضع | الاختبار |
|---|---|---|
| R-1 فلس صحيح 64-بت | money/types.ts + BIGINT | money.test.ts + check-money-minor-casts |
| R-1a ثلاث منازل | نص الخادم jodTextFromFils | T54 |
| R-2 تقريب half-up مرة واحدة | `roundHalfUp` (shared/numeric.ts:227) عند الضرب/القسمة فقط | money.test.ts + products (قيمة السطر = round(qty×price)) |
| R-3 كميات بملي-وحدات موجبة | quantity_milli INT | saleCreate (E-QTY) |
| R-4 عمّان | تواريخ DATE محلية تُمرر نصًا | check-application-ambient-time + localDate tests |
| R-5 الأسبوع أحد–سبت | figures/index.ts:69-74 (weekdayIndex 0=الأحد) | figures.test.ts |
| R-6 الغياب 14 يومًا/الفتح 60 دقيقة | absence.ts (14) | absence.test.ts |
| R-7 المتأخر ≥14 يومًا | readModel (Overdue receivables) | figures/NowPage tests |
| R-8 المطابقة ≥7 أيام + عملية مالية | figures/index.ts:145-160 `reconciliationDue` | reconciliationLog tests |
| R-9 صندوقان حدًا | addBox.ts (E-BOX-LIMIT) + UNIQUE(project_id, kind) | addBoxRoute tests |
| R-10 فئات المصروف التسع + sale_delivery داخلية | تعداد R-10 بالجرد وقيد EXP بالقاعدة | expense (رفض sale_delivery بالنموذج) |
| R-11 لا تحديث/حذف مكاني | مشغّلا القاعدة 0018:360-371 | **تجربتي الحية أعلاه (الرفض الأربعة)** + في INV-4 |
| R-12 ذرّية + INV-2 وإلا رفض الكل | operationHandler sql.begin | operationHandler.test.ts:244/:459 |
| R-13 لا تواريخ مستقبلية للمال | validateEntry + DateLine | E-FUTURE-DATE tests |
| R-14 أسماء حرة مقلمة + اقتراحات | requireName (support.ts:44) + NameField + name-suggestions | collect (تخصيص بالاسم) + NameField.dom |
| R-15 المتوقع لا يدخل إيراد/مصروف | البناة لا تُرحّل متوقعًا أبدًا | INV-6 في invariants.test.ts |
| R-16 مستخدم واحد | لا أدوار بمانج (13 جدولًا بلا مستخدمين) | G13 |
| R-17 التحريرات غير المالية تحديثات | sale-fields/saleEdits بلا قيود | T44 (لا صف عملية) + T21 (INV-9) |
| R-18 الشخصي على النقد دائمًا | expense/saleDeliveryCost (Q10+Q8 على النقد) | T15/T43 |
| R-19 صيغ العمر | مفاتيح l.age_* حرفية | NowPage.dom |
| R-20 أرقام وفواصل | نص خادم بنمطيه | T54 |
| R-21 تواريخ وفترات | displayDate/periodLabel | T54 |
| R-22 الرمز «د» | اللاحقة الثابتة + l.currency | T54 |
| R-23 سيرفر مصدر الحقيقة الوحيد | R-23 fix V1/V2 (تكلفة الوحدة وقرار البقية خادميان) + manageOnlineGuard + E-OFFLINE | T56 (46/46) + محرر المنتج (product-draft) |
| R-24 الهوية بمستوى التطبيق | authedRoute + owner_account_id | routeAccess tests + R-24 في exportDelete |
| R-25 idempotency | 0019 + الحجز داخل المعاملة | T55 (9 اختبارات) |
| R-26 التواريخ الفعالة واستثناءاتها | كل مخطط يقبل effective_on؛ استثناءات ADD-BOX/MERGE/SPLIT/RECONCILE/«حُصِّل أو سُدِّد» بتاريخ اليوم | ReturnConfirmPage (R-26 حرفيًا) + prepayment tests |
| R-27 الافتراضيات | لوحة=شهر (readModel.ts:624)، الحركات=منذ البداية (activityLog.ts:197 — عدم إرسال فترة = بلا فلترة)، المتتبّع=تقويم (TrackerPage.tsx:32 lastTrackerMode="calendar") | figures/activity/tracker tests |
| R-28 تجميع العرض | activityRows (صفوف مجمّعة بالنوع وأي جزء يطابق الفلتر) | T60 (صف واحد op.sale يظهر تحت op.collect أيضًا) |

### 14.2 الثوابت INV-1–INV-10

الكل بـ`tests/manage/invariants.test.ts` (ضمن 736/736) + تأكيد الختام `assertLedgerCoreInvariants` (assertCore.ts:14 — INV-1+INV-2 في نداء واحد) في 168 موضع اختبار، + فحص INV-1/INV-2 داخل معاملات التعديل/الإلغاء: INV-1 (شبكة التوازن) · INV-2 (قائم/PRE ≥ 0) · INV-3 (الكاش = إعادة الحساب) · INV-4 (append-only والانعكاس يصفّر) · INV-5 (Q1–Q4/Q6/Q7/Q10–Q14/Q19 وجزء رد Q15 لا يمس الربح) · INV-6 · INV-7 (T12) · INV-8 (T5) · INV-9 (T21/T44) · INV-10 (قاعدة كل قيد + اختبار الرفض). ⚠️ استثناء العد: T49/T57 (§3/4).

### 14.3 §14.1–§14.7

| القسم | الحالة | الدليل |
|---|---|---|
| §14.1 الطبقات | ✅ | الدومين خالص بلا I/O (تواريخ ممرورة)؛ التطبيق = معالج واحد لكل عملية بلا حساب مالي؛ البنية تحتية بلا منطق مالي؛ الواجهة تعرض فقط (منطقة 4/7) |
| §14.2 مكان واحد لكل شيء | ⚠️ جزئي | السجل (registry.ts) ✅ واحد · قراءة §8/§8.2 (readModel) ✅ واحد · التحقق والأخطاء (validateEntry + كتالوج) ✅ · النصوص (ar.ts) ✅ · التنسيق (نص الخادم + jodTextFromFils) ✅ · **الثوابت: موزعة مع الكود المالك لا بوحدة إعدادات واحدة** (§3/3) |
| §14.3 حدود المكونات | ✅ | حارس module-boundaries + منطقة 8 (صفر استيراد متبادل) |
| §14.4 قواعد التوسع | ⚠️ جزئي | الاختبارات تذكر معرفات القواعد بكل مكان ✅ · هجرات مرقمة أمامية فقط ✅ · **ثابت إصدار المواصفة الواحد غير موجود** (§3/2) |
| §14.5 الحقول المستقبلية | ✅ | operation.created_by_account_id NOT NULL (0018:201) + project_id على كل جدول (0018 رأس §3) |
| §14.6 خطاف الحذف | ✅ | exportDelete.ts — المسار الوحيد الذي يعطّل مشغّلات append-only داخل معاملته الواحدة ثم يعيد تفعيلها؛ مختبر: «deletes every Manage table's rows and leaves the append-only guards armed»؛ غير معرض بالواجهة |
| §14.7 المحسوم وقت التنفيذ | ✅ | محرك PostgreSQL عبر Hyperdrive-style binding (harness.ts:1-6: «the exact production Hyperdrive code path»)؛ معاملة واحدة لكل عملية (sql.begin)؛ append-only بالمشغلات؛ مفاتيح طلب فريدة (PK 0019) |

---

## 15. الإفصاح (منطقة 12 — إلزامي)

### 15.1 قرارات اتخذتها الجلسة التنفيذية/السابقة بلا موافقة مالك صريحة (سجّلت ولم تُصلح — لا تعديل بهذا التدقيق)

1. **حذف الحاشية الإنجليزية من نص E-CORRECTION-BREAKS-BALANCES** بالكتالوج (ar.ts:8-11) — قرار موثق داخليًا بدعوى أنها تعليق سلوك لا نص واجهة. فرق عن الحرف يستحق تصديق المالك.
2. **انقسام 7 مفاتيح من صفوف مجمّعة بالموصفة** (p.week/p.month/p.year/p.all، t.to_me/t.by_me، c.top_sales) — القيم حرفية، التقسيم آلي لتسهيل الاستدعاء.
3. **AQ-1 (من التدقيق التنفيذي):** صيغة مؤشر «المدفوع {X} من {Y}» خارج P-10 بقيت على القراءة الموحدة بصيغة اللوحة — كلا القرائين مشروع بالموصفة.
4. **AQ-2:** نص E-AMOUNT «أكبر من صفر» يظهر أيضًا للنص غير الصالح (12.5.5) في مواضع — بقي نص §11 الحرفي لأن الكتالوج مصدر واحد لا يعدَّل بلا أمر.

### 15.2 اختلافات عن المواصفة/UX (كلها مذكورة بمكانها)

- §14.2 الثوابت موزعة لا بوحدة واحدة · §14.4 ثابت الإصدار غائب · T49/T57 بلا ختم INV · بطاقة «المدفوع» قبل التسليم تتبع قراءة المواصفة §6 نفسها (X=PRE, Y=final) — لا خلاف.
- **الشريط السفلي تغييران لا واحد** (تسمية مشروعي الآن + وجهة مقعد المالية إلى /manage/finance بعد حذف القديم) — كلاهما موثق (D-12 + خريطة UX §1).
- ملف UX يعرّف 12 رحلة (طلب المالك عدّ 13).
- «سؤال مطابقة حقل العدّ» إلخ: كلها مطابقة (الجداول أعلاه).

### 15.3 ما لم يكتمل (مؤجل بقرار موثق — ليس فشلًا)

- موصل استيراد v2 بمسار HTTP (SRV-07 شطر v2) — مؤجل M2.13، الدالة مختبرة كاملة.
- `src/domain/planning/` (صف planned بالجرد) — ينتظر قرار النقل إلى أدواتي.
- MNG-LOCAL-03 (بصمة SHA سلامة لا أصالة) — DEFERRED-BY-OWNER قائم.
- أسئلة المالك الثلاثة (AQ-1/2/3) بلا حسم بعد.

### 15.4 ما لم أستطع التحقق منه ولماذا (❔)

1. **العد الكبسي الدقيق لكل رحلة كبسة-كبسة مقابل أرقام المستند:** لا يوجد Playwright/متصفح تفاعلي بالمستودع (اختبارات الواجهة jsdom/RTL). كل عناصر العد مثبتة وجودها وسلوكها (التلقائيات، الافتراضيات، ظروف الأسئلة) لكن العد الحي التفاعلي غير قابل للقياس آليًا هنا.
2. **تنفيذ Cloudflare الإنتاجي الفعلي (Hyperlive) بالمحاكمة:** البيئة تختبر بمسار Hyperdrive نفسه (cloudflare:sockets داخل workerd) لكن النشر الحقيقي على قاعدة Cloudflare الإنتاجية خارج بيئة هذا التدقيق.
3. **عدد الكبسات ببند نص حر بالرحلة 3.3 («5 كبسات + إدخالان»):** متحقق بنيويًا (صف «وصف نصي» + حقل السعر) لكن عدّه الحي كذلك ❔ للسبب نفسه.
4. **أثر إيداع هذا التقرير على البوابة بعد الدفع:** مؤكد بالمعرفة السابقة للسلوك الموثق للحارس (أُعيد إنتاجه مرتين سابقًا بنفس الملف: التقرير التنفيذي `7f8e9504` كسر الحارس حتى أُصلح بـ`d99e1f70`) — لم أنفذه لأن ذلك يتطلب تعديل الفهرس (ممنوع بأمر المالك) أو تركه مكسورًا (سيتحقق عند أول `pnpm check` بعد هذا الإيداع).

### 15.5 حدود هذا التدقيق

- تاريخ الجلسة: 30/11/2026 على الرأس `8ace2af2`؛ الأرقام المقتبسة من تشغيلات حية بنفس الجلسة.
- لم يُعدَّل أي كود أو وثيقة أو متتبّع — **الملف الوحيد المضاف هو هذا التقرير**.
- حساب السيناريوهات الثلاثة حِساب يدوي بشفافية كاملة (المعادلات في §4.3) قابل لإعادة الإنتاج.

**الخلاصة:** جاهز مع ملاحظات — البوابة خضراء والمنطق مطابق بالدليل، والملاحظات العشر أعلاه أغلبها توثيقي أو بانتظار قرار مالك، وأولاها أثر فهرسة هذا التقرير نفسه.

---

## 16. ملحق: الإصلاحات والأدلة (30/11/2026 — أمر المالك بعد التدقيق)

**التاريخ:** 30/11/2026 · **الفرع:** `feature/manage-v2` · **قاعدة هذا الملحق:** أمر المالك بعد التدقيق `158d4265`: خمسة إصلاحات مسموحة فقط (كل واحد بإيداعه وبوابة خضراء بعده) وسبعة أدلة ناقصة تُعرض بأوامرها ونتائجها الحرفية. **لا تعديل سلوكي ولا رقم مالي إلا الإصلاح رقم 5 (قرار المالك AQ-1).**

### 16.1 الإصلاحات الخمسة

| # | الإيداع | الملفات | الاختبار/البرهان | `pnpm check` بعده |
|---|---|---|---|---|
| F1 فهرسة التقرير | `edb9bdaf` | `docs/00-document-index.md` (صف 44: عدّاد الجذور 13→14 + إدراج `AUDIT-REPORT.md` + إشعار مؤرَّخ بعمود الوصف) | الحارس نفسه: قبل الإصلاح على رأس `158d4265` أطلقتُ `node scripts/check-doc-index-coverage.mjs` → `FAIL unindexed docs/manage-v2/AUDIT-REPORT.md … exit 1`؛ بعده → `check-doc-index-coverage: catalog coverage complete … exit 0` | ✅ exit 0 (الجذر 53/736 · التطبيق 201/1690 · البناء PASS entry 110,935/650,000 · كل الحراس خضراء — سجل التشغيل `/tmp/gate-F1.log` بالجلسة) |
| F2 ثابت إصدار المواصفة (§14.4) | `6131671c` | `src/domain/manage/config.ts` (جديد — الثابت) · `src/domain/manage/index.ts` (الباب المعلن) · `tests/manage/specVersion.test.ts` (جديد — اختباران) | `tests/manage/specVersion.test.ts`: (1) `expect(MANAGE_SPEC_VERSION).toBe("1.1")` و(2) يقرأ رأس `docs/manage-v2/micro-manage-spec-final.md` حرفيًا عبر `import.meta.glob(...raw)` ويطابق `/\*\*Version\s+([0-9][0-9.]*)\s+—/` مع الثابت — النتيجة: `✓ tests/manage/specVersion.test.ts (2 tests)` | ✅ exit 0 (الجذر 54/738 — زاد ملفًا واختبارين هما اختبارا F2 · التطبيق 201/1690 — بلا تغيير) |
| F3 الثوابت بملف واحد (§14.2) | `6bc1c655` | `src/domain/manage/config.ts` (التعريف الوحيد للقيم) · `src/domain/manage/index.ts` · `money/fils.ts` + `money/index.ts` · `operations/saleCreate.ts` + `setup.ts` + `addBox.ts` · `figures/index.ts` · العامل: `absence.ts` + `readModel.ts` + `saleDraftRead.ts` · `scripts/file-size-ratchet-reanchors.json` (إرساء موثق readModel 682→825 بمرجع OC «ARCH-007») | البرهانان أدناه (بحث الصفر الحرفي + نجاح كل الاختبارات القائمة بلا أي تعديل عليها — إيداع F3 نفسه لا يمس ملف اختبار واحد: `git show --stat 6bc1c655` = 12 ملفًا كلها إنتاج وسجل الإرساء) | ✅ exit 0 (الجذر 54/738 · التطبيق 201/1690 — القيم نفسها بالضبط فصفر تغيير سلوك) |
| F4 ختم INV لـT49 وT57 | `24492dd4` | `worker/tests/manage.v2.deliver.test.ts` (سطران أُضيفا نهايةً للاختبارين بنمط بقية الملف) | `manage.v2.deliver.test.ts` بعد التعديل: `✓ 14 tests` — كل ملف deliver أخضر وبخاتم INV-1+INV-2 (`assertLedgerCoreInvariants`) لاختبارَي القبول الناقصين (كانا §3/4) | ✅ exit 0 (الجذر 54/738 · التطبيق 201/1690) |
| F5 صيغة مؤشر المدفوع (AQ-1 — التغيير السلوكي الوحيد المصرَّح به) | `89ce3302` | العامل: `saleRows.ts` (النصان الجاهزان بالصيغتين من المنسّق الوحيد `moneyFigure`) + `readModel.ts` (تصدير المنسّق) + `manage.v2.saleRows.test.ts` (توكيدات النصين بالحالتين) · العميل: `OrderRow.tsx` (القالب يُملأ بالنص الخادمي واختيار الصيغة بالسطح) + `NowPage.tsx` («dashboard») + `TrackerPage.tsx` و`ReturnOrdersPage.tsx` («report») + `api/shapes.ts` (عقد الصف) + `NowPage.dom.test.tsx` و`TrackerPage.dom.test.tsx` (اختبارا العرض الجديدان) و`ReturnFlow.dom.test.tsx` (توكيد P-12) | `manage.v2.saleRows.test.ts`: «36.000 د»/«36 د» للحالة الكاملة و«10.000 د من 24.000 د»/«10 د من 24 د» لحالة الدفعة؛ وDOM الثلاثة: P-10 «المدفوع 10 د من 36 د» (وشكل «المدفوع {X}» فقط «المدفوع 10 د») وP-20 وP-12 «المدفوع 10.000 د من 36.000 د» مع نفي المدوّرة خارجه — النتيجة: `5 files / 57 tests passed` | ✅ exit 0 (الجذر 54/738 · التطبيق 201/1692 — اختبارا DOM جديدان) |

**البوابة النهائية بعد الخمسة** (`pnpm check` على رأس هذا الملحق قبل إيداعه): **exit 0** — الجذر `Test Files 54 passed (54) · Tests 738 passed (738)` والتطبيق `Test Files 201 passed (201) · Tests 1692 passed (1692)` والبناء `bundle-budget: PASS` entry 110,935/650,000 وgzip 34,429/155,300 وكل الحراس الـ28 PASS.

### قيم ملف الإعدادات الوحيد (F3) — `src/domain/manage/config.ts`

| الثابت | القيمة | القاعدة | من كان يقرؤها قبل الإصلاح (المكان الواحد القديم) |
|---|---|---|---|
| `FILS_PER_JOD` | 1000 | R-1 | `money/fils.ts:28` (تعريفه انتقل إلى config) |
| `MANAGE_QUANTITY_MILLI_PER_UNIT` | 1000 | R-3 | حرفية 1000 بـ`saleCreate.ts:103` و`saleDraftRead.ts:58` وقراءة readModel (`quantityText`/`perUnitFils`) وقاسم `mulFilsByQuantityMilli` |
| `MANAGE_ABSENCE_THRESHOLD_DAYS` | 14 | R-6 | حرفية 14 بـ`absence.ts:63` |
| `MANAGE_OVERDUE_RECEIVABLE_DAYS` | 14 | R-7 | حرفية 14 بـ`readModel.ts` (overdueBefore) |
| `MANAGE_RECONCILIATION_DUE_DAYS` | 7 | R-8 | حرفية 7 بـ`figures/index.ts:157` |
| `MANAGE_MAX_BOXES_PER_KIND` | 1 | R-9 | `existing.length > 0` بـ`addBox.ts:77` و`…length > 1` بـ`setup.ts:62-65` |
| `MANAGE_SPEC_VERSION` | "1.1" | §14.4 (F2) | لم يكن موجودًا (ملاحظة التدقيق §3/2) |

### برهان F3 الأول: البحث الحرفي (صفر قيم قواعد متبقية بكود الإنتاج خارج config.ts)

الأمر (على شجرة رأس `6bc1c655`):

```
rg -n "\b1000\b" src/domain/manage apps/prototype-web/worker/application/manage --glob "*.ts"
rg -n "\b14\b" src/domain/manage apps/prototype-web/worker/application/manage --glob "*.ts" | grep -vE "^\S+:[0-9]+:\s*(//|\*|/\*)"
rg -n "[^0-9_.]7[^0-9.]" src/domain/manage apps/prototype-web/worker/application/manage --glob "*.ts" | grep -vE "…(استبعاد التعليقات ومعرفات INV-7/Q7…)"
rg -n "existing\.length > 0|length > 1" src/domain/manage/operations/addBox.ts src/domain/manage/operations/setup.ts
```

النتائج الحرفية:

- **`1000`**: 9 إصابات — كلها `config.ts` (التعريفان 26–30 + تعليقات 11/17) وتعليقان (`figures/index.ts:11` و`money/types.ts:5`) وحرفية واحدة زمنية بنية تحتية: `RESERVATION_TAKEOVER_MS = 5 * 60 * 1000` بـ`operationHandler.ts:247` (ميلي ثانية للثانية — ليست قيمة قاعدة). **صفر بكود المال.**
- **`14` بكود (بلا تعليقات)**: إصابتان فقط — سطرا التعريف بـ`config.ts:33,36`. **صفر خارجه.**
- **`7` بقيم القواعد**: إصابة واحدة فقط مشروعة هي التعريف `config.ts:39`؛ والبقية استبعادها حصري: `figures/index.ts:103` (`- 7 * i` — بنية أشرطة §8 الثمانية: طول الأسبوع بوحدة الأيام لا قيمة R-8) وأسماء `checkInv7` (INV-7 — معرف دالة لا رقم).
- **حد الصندوق القديم**: صفر إصابات (`> 0` و`> 1` زالتا — الكود يقرأ `>= MANAGE_MAX_BOXES_PER_KIND` و`> MANAGE_MAX_BOXES_PER_KIND`).

القيم المتبقية عمدًا (موثقة أعلاه وفي ترويسة config.ts): ثوابت زمنية (`86_400_000` ميلي-ثانية/يوم بثلاثة مواضع) وصيغة العرض (منازل/تجميع داخل المنسّق ومرايا العميل — انظر E2) — لا قيمة قاعدة منها، ونافذة «60 دقيقة» (R-6) غير مشفَّرة بأي كود أصلًا (مسجلة بال§16.2/E-دليل إضافي أدناه).

### برهان F3 الثاني: الاختبارات القائمة نجحت بلا أي تعديل

- إيداع F3 لا يمس ملف اختبار واحدًا (`git show --stat 6bc1c655`: 12 ملفًا — كلها إنتاج وسجل الإرساء).
- اختبارات القيم نفسها بقيت حرفية بلا تعديل: `tests/manage/money.test.ts:206` («FILS_PER_JOD is 1000…» `expect(FILS_PER_JOD).toBe(1000)`) واختبارات العتبات (absence 14 يومًا، reconciliation ≥7، حدود الصناديق، الكمية الافتراضية) كلها ضمن الجناحين الأخضرين: الجذر `53→54` ملفًا و`736→738` اختبارًا (زيادة F2 وحدها: ملف واختباران — صفر تعديل قائم) والتطبيق 201/1690 قبل F5.
- فحوص مصدر `money.test.ts` (كل استيرادات المجال نسبية/لا `\/100` ولا `\*100`/لا Minor وMath خام) بقيت خضراء مع التعديل لأن الاستيراد الجديد `../config.js` نسبي داخل الشجرة.

### 16.2 الأدلة السبعة الناقصة

### E1 — أسطر توكيد S1 وT28 الحرفية (ملف:سطر)

**S1** (الاختبار `manage.v2.saleDeliveryCost.test.ts` — «reaches the spec's exact integers: profit 75, expected 65, cash 75, account 250, receivable 50»):

| القيمة المطلوبة | سطر التوكيد الحرفي |
|---|---|
| النقد 75 | `worker/tests/manage.v2.saleDeliveryCost.test.ts:231` — `expect(await withSql(sql => boxBalance(sql, ctx.projectId, "cash"))).toBe(75_000);` |
| الحساب 250 | `worker/tests/manage.v2.saleDeliveryCost.test.ts:232` — `expect(await withSql(sql => boxBalance(sql, ctx.projectId, "account"))).toBe(250_000);` |
| المستحق 50 | `worker/tests/manage.v2.saleDeliveryCost.test.ts:234` — `expect(figures.receivables.fils).toBe(50_000);` |

(وبقية السيناريو مؤكدة بنفس الملف: `netSales 250_000` بالسطر 225 و`expenses 175_000` بالسطر 226 و`netProfit 75_000` بالسطر 227 و`netWorth 375_000` بالسطر 241.)

**T28** (الاختبار `manage.v2.unknownOpening.test.ts` — «posts Q12 300 and Q19 −100 with the opening 0; profit 440; net worth 40»):

| القيمة المطلوبة | سطر التوكيد الحرفي |
|---|---|
| النقد النهائي 40 | `worker/tests/manage.v2.unknownOpening.test.ts:307` — `expect(await boxBalance(sql, ctx.projectId, "cash")).toBe(40_000);` |
| الربح 440 | `worker/tests/manage.v2.unknownOpening.test.ts:310` — `expect(figures.netProfit.fils).toBe(440_000);` |
| صافي القيمة 40 | `worker/tests/manage.v2.unknownOpening.test.ts:311` — `expect(figures.netWorth.fils).toBe(40_000);` |

**كل المطلوب موجود ومؤكَّد — لا يوجد ❌ ولا حاجة لإضافة أي شيء.** (الأسطر من قراءة الملفين على رأس `89ce3302` بعد F4 — إيداع F4 لم يمسهما؛ هما خارج الملف المعدَّل.)

### E2 — الواجهة ما بتحسب مبالغ: الأمر ونتيجته الكاملة

**الفرضية:** البحث عن `+` و`-` و`*` و`/` و`%` و`reduce` و`Math.` على أي متغير مبلغ/سعر/تكلفة بملفات واجهة مانج (الصفحات والمكونات وطبقة التطبيق المانية — بلا اختبارات).

**الأمر (1) — العمليات الحسابية على متغير مالي:**

```
rg -n --glob '*.tsx' --glob '*.ts' --glob '!*.test.*' \
  '[A-Za-z_0-9.]*(fils|Fils|amount|Amount|price|Price|cost|Cost|paid|Paid|profit|Profit|balance|Balance)[A-Za-z_0-9.]*\s*(\+|-|\*|/|%)[^=]|\+\s*[A-Za-z_0-9.]*(fils|Fils)\b|Math\.(round|floor|ceil|abs|trunc)\s*\(' \
  client/src/pages/manage client/src/components/manage client/src/application/manage
```

**النتيجة الكاملة** (المخرج الحرفي، 20 إصابة): أغلبها إصابات نصية لا حساب — سلاسل مسارات (مثل `/manage/balances/` و`/api/manage-v2/sale-delivery-cost` و`/api/manage-v2/price-correction`) وأسماء أصناف CSS (`micro-manage-amount` و`micro-manage-row__amount`) وتسميات testId (`manage-line-component-cost-${index}`) وتعليقان — **والإصابة الحقيقية الوحيدة على متغير مال:**

```
client/src/application/manage/presentation/moneyInput.ts:60:  const fraction = fils % MANAGE_FILS_PER_JOD;
```

**سببها (ليست حسابًا ماليًا):** هذا **محلل إدخال** لا حساب عرض — يفكك نص ما كتبه المستخدم في حقل المبلغ (C-01) إلى فلس صحيح **للإرسال فقط** (`parseJodInputToFils` والنص «12.350» → 12500 فلس)، والخادم يعيد التحقق من كل قيمة (R-23 — النمط الموثق المعتمد: العميل يرسل النية مفروسة بالفلس، والخادم مصدر الحقيقة). العملية فصل كسر (% الفلس لكل دينار) كما في المنسق الخادمي نفسه `jodTextFromFils` (`fils.ts` — `absolute % FILS_PER_JOD`) — لا جمع ولا طرح ولا اشتقاق مبلغ من مبلغ. الملف نفسه يحمل التوكيد البنيوي الحرفي: «لا يُنسَّق هنا أي رقم **محسوب**؛ كل مبلغ معروض على الشاشة يأتي بنصه الجاهز من موديول قراءة §8 في الخادم» (moneyInput.ts:8-12).

**الأمر (2) — `reduce`:**

```
rg -n --glob '*.tsx' --glob '*.ts' --glob '!*.test.*' '\.reduce\(' client/src/pages/manage client/src/components/manage client/src/application/manage
```

**النتيجة الكاملة: صفر إصابات** (المخرج فارغ — خرج rg بلا أي سطر).

**الأمر (3) — كل استدعاء `Math.*`:**

```
rg -n --glob '*.tsx' --glob '*.ts' --glob '!*.test.*' 'Math\.[a-zA-Z]+\(' client/src/pages/manage client/src/components/manage client/src/application/manage | grep -v "Math.random"
```

**النتيجة الكاملة:** إصابة واحدة:

```
client/src/pages/manage/NowPage.tsx:292:                {tomorrowRows.slice(0, Math.max(0, 5 - todayRows.length)).map(row => (
```

**سببها (ليست حسابًا ماليًا):** حدّ الصفوف «طلبات اليوم والغد» (5 صفوف — §8.2/G-06 وتدقيق L4): حساب **عدد صفوف القائمة** — الطرفان عددان صحيحان لصفوف (5 حد القسم وأطوال قائمتي اليوم والغد) ولا أي مبلغ أو سعر أو تكلفة في الجملة.

**استكمال نزاهة:** كل `Math.random()` بالمخرج الكامل للأمر الأوسع هو بديل احتياطي عند غياب `crypto.randomUUID()` — توليد مفاتيح/معرفات لا مال. وخطوة الكمية ± بـP-60 (`OpSalePage.tsx:615-659`) تضيف/تطرح 1000 **ملي-وحدة** على نص حقل الكمية (وحدة R-3 لا دينار — تعديل مدخل نصي يُرسل للخادم عبر المحلل نفسه `parseQuantityToMilli` = `parseJodInputToFils`).

### E3 — الملفات المتغيرة خارج مسارات مانج

**الأمر:** `git diff origin/main..HEAD --stat` — **النتيجة الكاملة الحرفية** (1303 أسطر؛ الخاتمة: `1302 files changed, 83912 insertions(+), 228824 deletions(-)`): الناتج الكامل مُدرج كتلةً واحدة في نهاية هذا البند (E3-ب).

**قراءة الدقة قبل الجدول:** الفرق `origin/main..HEAD` يحسب **انجراف main بعد نقطة تفرّع الفرع** أيضًا (نقطة التفرع = merge-base `5a9064e` بتاريخ 2026-11-23 20:31 +0300). لذلك كل ملف «معدل» بهذا الفرق فُحص بأمر من فرعين: هل عدّله الفرع فعلًا (`git log 5a9064e..HEAD -- <ملف>`) أم أن main تقدم بعد التفرع فظهر فرقه؟ **الملفات المتعلقة بالماركت والديليفري وقعت في الحالة الثانية بعينها** (موثقة بالجدول بعلامة 🟠).

**تصنيف الـ1302 ملفًا:**

| الفئة | العدد | البيان |
|---|---|---|
| كود مانج-في₂ (داخل مسارات مانج: الدومين والعامل والعميل الماني واختباراتها) | ~360 ملفًا | `src/domain/manage/` و`worker/{application,api,tests}` المانية و`client/src/{pages,components,application}/manage/` واختباراتها |
| **محذوفات مانج-في₁ (موجات M6.1/M6.5 الموثقة)** | 738 ملفًا | بيوت العميل القديمة (finance 56، transfers 51، inventory 20، agreements 17، fulfillment 15، scheduling 13، cash 10، owner-money 8، suppliers 8، collections 7، catalog 7، direct-sales 7، recurring 3، budgets 3، assets 4، cost 4، parties 3، financial-records 9، financial-analysis 2، financial-pulse 3، home 5، follow-up 5، drafts 4، time 2، ask 1، activity 5) ومجالات الجذر القديمة (cash-continuity، craft-order، direct-sale، financial-event، inventory-material، supplier-purchase، owner-entitlement، asset، loan، received-loan، recurring-expense، recurring-margin، budget، party، catalog، financial-analysis، actual-time) و64 صفحة قديمة و48 مخزنًا محليًا و45 مخزن قدرات و33 ذهبي تصدير و34 اختبار جذر محذوف وغيرها |
| معدل/مضاف خارج مسارات مانج (A/M) | 203 ملفات | الجدول أدناه (منها 72 وثيقة و~80 اختبارًا و39 حارسًا/سكربتًا — كلها من برامج مانج أو انجراف main الموثق) |

**جدول الملفات الحية (A/M) خارج مسارات مانج — على الطبقات:**

*client — إنتاج:*

| الملف | النوع | السبب |
|---|---|---|
| `app/MicroRouter.tsx` | M | مسارات مانج-في₂ الـ44 + إزالة مركّبات القديم المحذوفة |
| `app/PrototypeServicesContext.tsx` | M | إزالة خدمات مانج-في₁ المحذوفة من سياق الخدمات |
| `app/navigation.ts` + `app/navigationContract.ts` + `app/routeClassifier.ts` | M | الشريط السفلي (تسمية «مشروعي الآن» D-12 + مقعد المالية → `/manage/finance`) وعقود الرجوع وتصنيف المسارات المانية |
| `application/ask/index.ts` + `pages/AskMicro.tsx` (+ اختباراهما) | M | 🟠 **اسأل Micro**: إزالة بطاقة المسودة **المالية** حصرًا (S3 المعتمدة — بلا أي سطح كتابة) |
| `application/diagnostics/routeTemplate.ts` | M | قوالب مسارات مانج (+13 موثقة) |
| `application/estimates/costEstimateService.ts` + `estimates/planningCalculationLifecycle.ts` + `components/planning/LegacyEstimateEditor.tsx` + `pages/CostCalculator.tsx` (+ اختبارات) | M | أدواتي: قطع ربط المخزون/التخطيط بمانج القديم (M6.1) والانتقال إلى `domain/costing` الجديد |
| `application/network/index.ts` + `network/manageOnlineService.ts` + `app/manageOnlineGuard.ts` + `components/profile/ManageOnlineSection.tsx` | M | وضع مانج المتصل: إزالة مسارات السجلات القديمة (M6.5) وإبقاء حالة الربط والوضع المحروس |
| `application/preferences/index.ts` + `preferences/operatingMode.ts` (A) + `preferenceService.ts` + `application/time/index.ts` + `components/settings/SettingsOperatingModeSection.tsx` | M/A | بيت «طريقة العمل» انتقل من مجال الوقت الفعلي المحذوف إلى التفضيلات (M6.1) |
| `application/transfers/*` (11 ملفًا) + `components/settings/SettingsDataProtectionSection.tsx` | M | عائلات لقطة النقل: إسقاط عائلات مانج المحذوفة بالمخطط 43 + إزالة «الإدخال الافتتاحي الموجّه» |
| `components/forms/useFormDraft.ts` + `components/layout/AppHeader.tsx` + `components/layout/MicroAppShell.tsx` | M | تقليص مسودات النماذج/الرأس/الصدفة بعد الحذف |
| `pages/Settings.tsx` + `pages/Profile.tsx` | M | إزالة أسطح مانج-في₁ (فحص السلامة/الإدخال الافتتاحي/القدرات/حقائق المحافظ) — التحليل سطرًا-سطرًا في E4 |
| `storage/local/*` (12 ملفًا) + `IndexedDbLocalStore.schema43.test.ts` (A) | M/A | رفع مخطط التخزين إلى 43 وإسقاط الـ34 مخزنًا الماني (M6.1/M6.5) |
| `styles/manage.css` + `manage-finance.css` + `manage-op.css` + `manage-tracker.css` | A | أنماط أسطح مانج-في₂ (عمل مانج خارج الأدلة الكودية) |
| `index.css` | M | توكنات التصميم للأسطح الجديدة |

*worker — إنتاج:*

| الملف | النوع | السبب |
|---|---|---|
| `api/manage.ts` + `api/manageReads.ts` + `routes.manage.ts` | M | تقليص مسارات مانج-في₁ بعد حذف مخازنها (M6.1/M6.5) |
| `api/manageMigration.ts` (D) + `api/manageWrites.ts` (D) | D | حُذفا مع manage_record (M6.5) |
| `api/manageV2*.ts` (8 ملفات) + `api/projectLifecycle.ts` | A/M | مسارات مانج-في₂ الـ50 + فرع التصدير/الحذف (M2.12/M6.5) |
| `api/askPolicy.ts` | M | 🟠 **اسأل Micro**: ملاحظة تاريخية موثقة — مسار تأكيد المسودة المالية القديم أُزيل مع manage_record، والنوع باقٍ بسجل مقفل بانتظار قرار المالك (إعادة تصميم أو إحالة) |
| `api/adminPanel.ts` | M | تحديث تعليقات فقط (لا يقرأ ولا يكتب أي مخزن مالي — توثيق الحذف M6.5) |
| `api/market.ts` + `api/deliveryRequest.ts` + `api/media.ts` + `authorization.ts` + `commands.ts` | M | 🟠🟠 **الماركت والديليفري: صفر إيداعات من الفرع** — `git log 5a9064e..HEAD -- <الملف>` = فارغ للخمسة. الفرق الظاهر انجراف main بعد التفرع: إصلاحا main `AUTHZ-04` (deliveryRequest — تقييد إنشاء طلب التوصيل بدور مالك مساحة العمل) و`AUTHZ-05` (market — تقييد ربط ملف المورد بدور المالك) أُودعا في main **بعد** نقطة تفرّع الفرع (الإيداع c707b279 بتاريخ 2026-11-23 22:44 +0300 — بعد merge-base بـ73 دقيقة) فتظهر أسطرهما «محذوفة» في الفرق مع أن الفرع لم يمس الملفين إطلاقًا — **الدمج سيستورد إصلاحَي الأدوار من main تلقائيًا** |
| `db/db.ts` + `db/pg.ts` | M | تسجيل ملفات الهجرات الثلاث الجديدة (0018–0020) |
| `routes.ts` (6 إيداعات) | M | تركيب مسارات مانج-في₂ |

*src — الجذر:*

| الملف | النوع | السبب |
|---|---|---|
| `domain/costing/` (3 ملفات A + اختباران) | A | نطاق لقطة التكلفة لأدواتي بعد فصل مانج القديم |
| `domain/planning/policies.ts` + `types.ts` | M | تخليص التخطيط من محذوفات مانج (يبقى صف «planned» بالجرد — §15.3) |
| `knip.json` (A) | A | مساحات عمل knip لمانج |

*الهجرات (migrations-pg):* `0018_manage_v2_schema.sql` و`0019_manage_v2_idempotency.sql` و`0020_drop_manage_record.sql` (كلها A) — عمل مانج كامل (الجداول الثلاثة عشر + مشغّلا append-only + قيد التكرار + إسقاط الجدول القديم).

*الحراس والسكربتات (39):* حراس مانج الجدد `check-manage-literal-text.mjs` (+اختباره) و`check-deleted-imports.mjs` (+اختباره) وتحديث بقية الحراس وأسسها (module-boundaries وmoney-minor-casts وfile-size-ratchet وdoc-index-coverage وغيرها) — كلها ببرنامج مانج. *وثائق (72):* فهرس الوثائق وسجل الملكية وسجل الحجم وعناصر تحكم العمليات (ARCH-005/007/013، DOC-008–027، OPS-003، REM-001–003، TEST-001) والمتتبعات المولدة وذهبي الكثافة وعقدا 39/40. *ميتا المستودع:* `.github/workflows/ci.yml` و`AGENTS.md` و`package.json` و`pnpm-lock.yaml`. *اختبارات خارج مانج (~80):* اختبارات الصفوف المعدلة (AppSurface وNav003 وR2 وSettings.s03 وProfile وAskMicro وCostCalculator وgroup2–6Docs…) واختبارات النقل والمخطط 43 والحراس — كل ملف منها فُحص بنفس أمر الفرع: من عدّله الفرع فهو من موجاته الموثقة، ومن لم يعدّله فهو انجراف main (الموثق أعلاه).

**E3-ب — الناتج الكامل الحرفي للأمر `git diff origin/main..HEAD --stat`:**

```diff
 .github/workflows/ci.yml                           |   11 +
 AGENTS.md                                          |    4 +-
 .../client/src/Accessibility.w44.dom.test.tsx      |  227 -
 .../client/src/ActualTimePanel.dom.test.tsx        |  167 -
 .../client/src/AgreementEditor.dom.test.tsx        |  371 --
 .../client/src/AgreementLabel.odlabel.dom.test.tsx |   54 -
 .../client/src/AppSurface.w43.dom.test.tsx         |    7 +-
 .../client/src/ArabicRtlContent.w44.dom.test.tsx   |  303 --
 .../src/AskMicro.noFinancialDraft.dom.test.tsx     |  163 +
 .../src/AskMicro.noFinancialDraft.scan.test.ts     |   42 +
 .../client/src/Assets.s08.dom.test.tsx             |  137 -
 .../client/src/CashAdjustmentEditor.dom.test.tsx   |  153 -
 .../client/src/CashJourneys.dom.test.tsx           |  288 --
 .../client/src/CashOpeningLaterEditor.dom.test.tsx |  187 -
 .../client/src/CashReversalEditor.dom.test.tsx     |  219 -
 .../client/src/CashVocabulary.w43.dom.test.tsx     |  172 -
 .../client/src/CashWalletEditor.dom.test.tsx       |  133 -
 .../client/src/CashWallets.dom.test.tsx            |  172 -
 .../client/src/CatalogItemResult.w177.dom.test.tsx |  150 -
 .../client/src/CatalogPlannedCost.dom.test.tsx     |  162 -
 apps/prototype-web/client/src/D005.dom.test.tsx    |  221 -
 .../client/src/DeepScreens.w43.dom.test.tsx        |  156 -
 .../src/ErrorAnnouncementSemantics.r9.dom.test.tsx |  276 -
 .../src/EventsLayer.familyGuard.dom.test.tsx       |  236 -
 .../src/FinalLogicOwnerDecisions.contract.test.ts  |  230 -
 .../src/FinanceActivity.paging.uxr05.dom.test.tsx  |  108 -
 .../client/src/FinanceBridge.w173.dom.test.tsx     |  514 --
 .../client/src/FinanceBudgets.w174.dom.test.tsx    |  490 --
 .../client/src/FinanceEmptyTruth.dom.test.tsx      |  184 -
 .../src/FinanceExpenseEntry.uxr03.dom.test.tsx     |  179 -
 .../src/FinanceFunctionsBoard.unit013.dom.test.tsx |  420 --
 .../client/src/FinanceJourneys.dom.test.tsx        |  199 -
 .../client/src/FinanceObligations.w43.dom.test.tsx |  220 -
 .../src/FinancePeriodStamp.sdf061.dom.test.tsx     |  199 -
 .../src/FinancePoliciesWallet.w42.dom.test.tsx     |  170 -
 .../src/FinanceShortCashHorizon.w175.dom.test.tsx  |  126 -
 .../client/src/FinanceUpcoming.dom.test.tsx        |  541 --
 .../src/G004CapabilityDeepLinks.dom.test.tsx       |  155 -
 .../client/src/G004CapabilityGuard.dom.test.tsx    |  340 --
 .../src/G005FinanceReadIsolation.dom.test.tsx      |  316 --
 apps/prototype-web/client/src/G2.dom.test.tsx      |  367 --
 apps/prototype-web/client/src/G3.dom.test.tsx      |  736 ---
 apps/prototype-web/client/src/G3Cash.dom.test.tsx  |  182 -
 .../client/src/G3Delivery.dom.test.tsx             |  272 -
 .../client/src/G3Hardening.dom.test.tsx            |  570 ---
 .../prototype-web/client/src/G4Assets.dom.test.tsx |  335 --
 apps/prototype-web/client/src/G4Loans.dom.test.tsx |  206 -
 .../client/src/G4RetainedDeposit.dom.test.tsx      |  332 --
 .../client/src/G5Activity.dom.test.tsx             |  126 -
 .../client/src/G5DeclarationEditor.dom.test.tsx    |  122 -
 apps/prototype-web/client/src/G6.dom.test.tsx      |  485 --
 apps/prototype-web/client/src/Home.dom.test.tsx    |  285 --
 .../client/src/Home.unit003.s16.dom.test.tsx       |  329 --
 .../client/src/Home.uxr01.dom.test.tsx             |  261 -
 .../client/src/IntegrityReadable.w43.dom.test.tsx  |  127 -
 .../client/src/InventoryAdjustExe012.dom.test.tsx  |  195 -
 .../client/src/InventoryLowStock.dom.test.tsx      |  171 -
 .../src/InventoryReversalEditor.dom.test.tsx       |  255 -
 .../client/src/LockRetirement.dom.test.tsx         |  210 -
 apps/prototype-web/client/src/Nav001.dom.test.tsx  |  236 -
 .../client/src/Nav003.exe016.dom.test.tsx          |  103 +-
 .../src/Ops001MovementSelection.dom.test.tsx       |  225 -
 .../client/src/OrdJourneys.dom.test.tsx            |  441 --
 .../client/src/OrderDetail.ui.test.tsx             |  287 --
 .../client/src/OrderShare.exe015.dom.test.tsx      |  173 -
 .../client/src/PartiesLedger.dom.test.tsx          |  145 -
 .../client/src/PurchasingBridgeExe011.dom.test.tsx |  200 -
 .../client/src/QuickExpenseSource.dom.test.tsx     |  456 --
 .../client/src/QuickFormsEnter.w43.dom.test.tsx    |  232 -
 .../client/src/QuickFormsNotify.dom.test.tsx       |  276 -
 .../client/src/R1.orderDetailVoid.test.tsx         |   94 -
 .../client/src/R2.financeActivityVoid.test.tsx     |  111 -
 .../client/src/R2.keyboardFocus.test.tsx           |   91 -
 .../client/src/R2.renderSmoke.test.tsx             |  129 +-
 .../client/src/ReadLayerParity.w44.dom.test.tsx    |  490 --
 .../client/src/ReceivedLoanDetail.dom.test.tsx     |  173 -
 .../src/ReceivedLoanEditor.w178.dom.test.tsx       |  100 -
 .../src/RecurringExpenseDetail.s06.dom.test.tsx    |  183 -
 .../client/src/RecurringExpenseEditor.dom.test.tsx |  151 -
 .../src/RecurringExpenseSurfaces.dom.test.tsx      |  477 --
 .../client/src/ReversalSurfacesExe010.dom.test.tsx |  273 -
 .../client/src/ScheduleEditor.dom.test.tsx         |  159 -
 .../client/src/ScheduleJourneys.dom.test.tsx       |   97 -
 .../client/src/Sdf068.crossStage.dom.test.tsx      |  218 -
 .../client/src/Set003Capabilities.dom.test.tsx     |  170 -
 .../client/src/Set003SettingsSection.dom.test.tsx  |  128 -
 .../client/src/Settings.index.uxr06.dom.test.tsx   |  157 -
 .../client/src/Settings.s03.dom.test.tsx           |   25 +-
 .../src/SettingsDataBackupSection.w42.dom.test.tsx |  162 -
 .../client/src/SettingsDataCheck.ui.test.tsx       |  199 -
 .../client/src/SmokeOnlyPagesJourneys.dom.test.tsx |  237 -
 .../client/src/StateRecovery.w44.dom.test.tsx      |  209 -
 .../client/src/StatementPeriod.w173.dom.test.tsx   |  230 -
 .../client/src/SuppliersDueAging.dom.test.tsx      |  150 -
 apps/prototype-web/client/src/U001.dom.test.tsx    |  178 -
 apps/prototype-web/client/src/U004.dom.test.tsx    |  172 -
 apps/prototype-web/client/src/U005.dom.test.tsx    |   99 -
 apps/prototype-web/client/src/U01.dom.test.tsx     |  185 -
 apps/prototype-web/client/src/U05.dom.test.tsx     |  105 -
 apps/prototype-web/client/src/U06.dom.test.tsx     |  264 -
 apps/prototype-web/client/src/U07.dom.test.tsx     |  195 -
 apps/prototype-web/client/src/U11.dom.test.tsx     |  115 -
 .../client/src/Wave42Package5.contract.test.ts     |   74 -
 .../src/Wave4ContractOracles.contract.test.ts      |  466 --
 .../client/src/WorkShare.w43.dom.test.tsx          |  269 -
 .../client/src/app/CapabilityRouteGate.tsx         |   60 -
 apps/prototype-web/client/src/app/MicroRouter.tsx  |  318 +-
 .../client/src/app/PrototypeServicesContext.tsx    |  544 +-
 ...totypeServicesContext.uxr01.failed.dom.test.tsx |  117 -
 ...ototypeServicesContext.uxr01.ready.dom.test.tsx |  133 +-
 .../client/src/app/manageOnlineGuard.test.ts       |  273 +-
 .../client/src/app/manageOnlineGuard.ts            |  290 +-
 .../client/src/app/navigation.test.ts              |   19 +-
 apps/prototype-web/client/src/app/navigation.ts    |   74 +-
 .../client/src/app/navigationContract.test.ts      |   18 +-
 .../client/src/app/navigationContract.ts           |   84 +-
 .../src/app/ownershipBoundaries.exe017.test.ts     |   75 +-
 .../client/src/app/quickRecording.tsx              |   64 -
 .../client/src/app/routeClassifier.test.ts         |   43 +-
 .../client/src/app/routeClassifier.ts              |   69 +-
 .../client/src/app/routeKnowledgeSync.test.ts      |  140 +-
 .../src/app/routeParamRegistry.exe016.test.ts      |   85 +-
 .../client/src/app/useDisabledCapabilities.ts      |   43 -
 .../src/application/activity/activityLabels.ts     |   53 -
 .../activity/activityService.paging.test.ts        |  163 -
 .../application/activity/activityService.test.ts   |  368 --
 .../src/application/activity/activityService.ts    |  621 ---
 .../client/src/application/activity/index.ts       |   20 -
 .../agreements/agreementContextService.test.ts     |  260 -
 .../agreements/agreementContextService.ts          |  181 -
 .../agreements/agreementPresentation.ts            |  147 -
 .../application/agreements/agreementPrice.test.ts  |   36 -
 .../src/application/agreements/agreementPrice.ts   |   43 -
 .../agreements/agreementService.s12.test.ts        |  294 --
 .../agreementService.s12WriteBoundary.test.ts      |  566 ---
 .../agreements/agreementService.test.ts            |  167 -
 .../src/application/agreements/agreementService.ts |  356 --
 .../application/agreements/followUpDate.test.ts    |   28 -
 .../src/application/agreements/followUpDate.ts     |   13 -
 .../client/src/application/agreements/index.ts     |   36 -
 .../agreements/orderDetailViewModel.test.ts        |   73 -
 .../application/agreements/orderDetailViewModel.ts |  142 -
 .../agreements/s12SharedAcceptance.test.ts         |  590 ---
 .../agreements/scheduleProposal.test.ts            |   76 -
 .../src/application/agreements/scheduleProposal.ts |   49 -
 .../application/ask/askFinancialDraftService.ts    |   65 -
 .../client/src/application/ask/index.ts            |    6 +-
 .../application/assets/assetService.s08.test.ts    |  382 --
 .../src/application/assets/assetService.test.ts    |  530 --
 .../client/src/application/assets/assetService.ts  |  727 ---
 .../client/src/application/assets/index.ts         |   13 -
 .../budgets/expenseBudgetService.3c.test.ts        |  335 --
 .../application/budgets/expenseBudgetService.ts    |  362 --
 .../client/src/application/budgets/index.ts        |   21 -
 .../application/cash/cashContinuityService.test.ts |  232 -
 .../src/application/cash/cashContinuityService.ts  |  368 --
 .../src/application/cash/cashCountMessages.test.ts |  162 -
 .../src/application/cash/cashCountMessages.ts      |   20 -
 .../src/application/cash/cashCountService.ts       |  166 -
 .../application/cash/cashObservation.s04.test.ts   |  367 --
 .../cash/cashTransferCoverage.s04.test.ts          |  314 --
 .../client/src/application/cash/index.ts           |   28 -
 .../application/cash/walletLedgerService.test.ts   |  158 -
 .../src/application/cash/walletLedgerService.ts    |  170 -
 .../src/application/catalog/catalogCore.test.ts    |  380 --
 .../application/catalog/catalogService.s09.test.ts |  179 -
 .../src/application/catalog/catalogService.test.ts |  172 -
 .../src/application/catalog/catalogService.ts      |  506 --
 .../client/src/application/catalog/index.ts        |   15 -
 .../catalog/templatePlannedCostService.test.ts     |  318 --
 .../catalog/templatePlannedCostService.ts          |  215 -
 .../collections/collectionReversalService.test.ts  |  598 ---
 .../collections/collectionReversalService.ts       |  372 --
 .../collections/collectionService.test.ts          |  436 --
 .../application/collections/collectionService.ts   |  274 -
 .../client/src/application/collections/index.ts    |   25 -
 .../saleCollectionReversalService.test.ts          |  242 -
 .../collections/saleCollectionReversalService.ts   |  353 --
 .../application/cost/costService.priceDate.test.ts |   58 -
 .../src/application/cost/costService.test.ts       |  101 -
 .../client/src/application/cost/costService.ts     |  205 -
 .../client/src/application/cost/index.ts           |   13 -
 .../diagnostics/localDiagnosticsService.test.ts    |    4 +-
 .../src/application/diagnostics/routeTemplate.ts   |   11 +-
 .../directSaleDebtIdentityBoundary.s11lr.test.ts   |  256 -
 .../direct-sales/directSaleEditorModel.test.ts     |  611 ---
 .../direct-sales/directSaleEditorModel.ts          |  370 --
 .../direct-sales/directSaleMovements.ts            |  315 --
 .../direct-sales/directSaleService.test.ts         |  498 --
 .../application/direct-sales/directSaleService.ts  |  372 --
 .../direct-sales/directSaleSlice.s11.test.ts       |  955 ----
 .../application/drafts/draftService.s09.test.ts    |  447 --
 .../src/application/drafts/draftService.test.ts    |  151 -
 .../client/src/application/drafts/draftService.ts  |  205 -
 .../client/src/application/drafts/index.ts         |   23 -
 .../estimates/costEstimateService.s10.test.ts      |   30 +-
 .../estimates/costEstimateService.test.ts          |  101 +-
 .../application/estimates/costEstimateService.ts   |    5 +-
 .../estimates/planningCalculationLifecycle.ts      |   14 +-
 .../finance/breakEvenModelParity.test.ts           |  234 -
 .../finance/d03DeliveryOperatingPath.test.ts       |  385 --
 .../client/src/application/finance/dueDateAging.ts |   27 -
 .../application/finance/dueDatesService.test.ts    |  303 --
 .../src/application/finance/dueDatesService.ts     |  132 -
 .../src/application/finance/financeState.test.ts   |  247 -
 .../client/src/application/finance/financeState.ts |  216 -
 .../finance/financialEventEditorModel.test.ts      |  345 --
 .../finance/financialEventEditorModel.ts           |  366 --
 .../finance/fullCycleReconciliation.exe013.test.ts |  495 --
 .../client/src/application/finance/index.ts        |   84 -
 .../finance/integrityCheckAssetsLoans.ts           |  404 --
 .../finance/integrityCheckContinuity.ts            |  114 -
 .../finance/integrityCheckCoreFinance.ts           |  444 --
 .../application/finance/integrityCheckInventory.ts |  129 -
 .../src/application/finance/integrityCheckModel.ts |  172 -
 .../finance/integrityCheckOffenderSummaries.ts     |  126 -
 .../finance/integrityCheckService.test.ts          | 1482 ------
 .../application/finance/integrityCheckService.ts   |  207 -
 .../finance/integrityCheckSettlementBasis.ts       |   25 -
 .../finance/integrityCheckSupplierWallet.ts        |   66 -
 .../finance/operatingBreakEvenModel.test.ts        |  568 ---
 .../src/application/finance/paymentSourcePolicy.ts |   30 -
 .../finance/periodComparisonService.test.ts        |  342 --
 .../application/finance/periodComparisonService.ts |  449 --
 .../src/application/finance/periodPresets.test.ts  |  185 -
 .../src/application/finance/periodPresets.ts       |  187 -
 .../application/finance/periodReads.s07.test.ts    |  204 -
 .../finance/periodResultCanonical.test.ts          |  195 -
 .../finance/profitToCashBridgeService.test.ts      |  661 ---
 .../finance/profitToCashBridgeService.ts           |  418 --
 .../projectFinancialEventWrites.sharedBill.test.ts |  397 --
 ...ncialEventWrites.sharedBillConfirmation.test.ts |  225 -
 .../finance/projectFinancialEventWrites.ts         |  549 --
 .../finance/projectFinancialInsights.ts            |  225 -
 .../finance/projectFinancialPeriodReads.ts         |  484 --
 .../application/finance/projectFinancialReads.ts   |  240 -
 .../projectFinancialService.category.test.ts       |  253 -
 .../projectFinancialService.evidence.test.ts       |  216 -
 .../projectFinancialService.familyContexts.test.ts |  168 -
 .../projectFinancialService.redelivery.test.ts     |  165 -
 .../finance/projectFinancialService.test.ts        | 2516 ----------
 .../application/finance/projectFinancialService.ts |  176 -
 .../application/finance/projectFinancialTypes.ts   |  306 --
 .../finance/recurringWorkService.fin006.test.ts    |  228 -
 .../finance/recurringWorkService.test.ts           |  399 --
 .../application/finance/recurringWorkService.ts    |  567 ---
 .../finance/statementMarkdownService.test.ts       |  380 --
 .../finance/statementMarkdownService.ts            |  284 --
 .../application/finance/statementService.test.ts   |  776 ---
 .../src/application/finance/statementService.ts    |  715 ---
 .../application/finance/statementViewModel.test.ts |   56 -
 .../src/application/finance/statementViewModel.ts  |   79 -
 .../finance/unallocatedDistribution.test.ts        |  427 --
 .../application/finance/upcomingService.test.ts    |  266 -
 .../src/application/finance/upcomingService.ts     |  206 -
 .../financialAnalysisService.test.ts               |  663 ---
 .../financial-analysis/financialAnalysisService.ts |  442 --
 .../financial-pulse/financialPulseService.test.ts  |  106 -
 .../financial-pulse/financialPulseService.ts       |   81 -
 .../src/application/financial-pulse/index.ts       |   13 -
 .../correctionHistoryService.test.ts               |  547 --
 .../financial-records/correctionHistoryService.ts  |  512 --
 .../expenseCategorySuggestions.test.ts             |   78 -
 .../expenseCategorySuggestions.ts                  |   51 -
 .../financial-records/expenseRecordIntent.test.ts  |  278 -
 .../financial-records/expenseRecordIntent.ts       |  225 -
 .../src/application/financial-records/index.ts     |   42 -
 .../retainedDepositService.test.ts                 |  312 --
 .../financial-records/retainedDepositService.ts    |  262 -
 .../follow-up/dailyFollowUpService.test.ts         |   74 -
 .../application/follow-up/dailyFollowUpService.ts  |  132 -
 .../client/src/application/follow-up/index.ts      |   30 -
 .../follow-up/unifiedFollowUpService.test.ts       |  571 ---
 .../follow-up/unifiedFollowUpService.ts            |  560 ---
 .../fulfillment/deliveryAttribution.test.ts        |  157 -
 .../application/fulfillment/deliveryAttribution.ts |   24 -
 .../deliveryCommitAtomicity.s12atomic.test.ts      |  340 --
 .../fulfillment/deliveryContribution.test.ts       |  221 -
 .../fulfillment/deliveryContribution.ts            |  134 -
 .../deliveryReversalStaleResults.test.ts           |  184 -
 .../deliveryReviewService.lockedReview.test.ts     |  144 -
 .../deliveryReviewService.priorConsumption.test.ts |  458 --
 .../fulfillment/deliveryReviewService.test.ts      |  533 --
 .../fulfillment/deliveryReviewService.ts           |  734 ---
 .../fulfillment/fulfillmentService.test.ts         |  898 ----
 .../application/fulfillment/fulfillmentService.ts  |  782 ---
 .../client/src/application/fulfillment/index.ts    |   19 -
 .../fulfillment/orderWriteStaleResults.test.ts     |  350 --
 .../fulfillment/reviewLockBoundary.test.ts         |  187 -
 .../home/homeControlCenterModel.test.ts            |  265 -
 .../src/application/home/homeControlCenterModel.ts |  235 -
 .../home/homeControlCenterService.test.ts          |  261 -
 .../application/home/homeControlCenterService.ts   |  195 -
 .../client/src/application/home/index.ts           |   21 -
 .../client/src/application/inventory/index.ts      |   36 -
 .../inventoryConcurrency.s07mr001.test.ts          |  596 ---
 .../inventory/inventoryMaterialActivation.ts       |   88 -
 .../inventory/inventoryMaterialLifecycle.ts        |  291 --
 .../inventory/inventoryMaterialModel.ts            |  298 --
 .../inventory/inventoryMaterialReads.ts            |  364 --
 .../inventory/inventoryMaterialService.test.ts     | 1762 -------
 .../inventory/inventoryMaterialService.ts          |  228 -
 .../inventory/inventoryMaterialShortages.ts        |  214 -
 .../inventory/inventoryMaterialWaste.ts            |  204 -
 .../inventory/inventoryMaterialWrites.ts           |  380 --
 .../inventory/inventoryMaterialsViewModel.test.ts  |   33 -
 .../inventory/inventoryMaterialsViewModel.ts       |   52 -
 .../inventory/inventoryMovementEditorModel.test.ts |  158 -
 .../inventory/inventoryMovementEditorModel.ts      |  145 -
 .../inventory/inventoryMovementRoute.test.ts       |   17 -
 .../inventory/inventoryMovementRoute.ts            |   12 -
 .../inventory/materialSuggestions.test.ts          |  166 -
 .../application/inventory/materialSuggestions.ts   |   77 -
 .../application/inventory/materialUnitLabels.ts    |   24 -
 .../loans/ammanBusinessDateBoundary.test.ts        |  245 -
 .../client/src/application/loans/index.ts          |   16 -
 .../src/application/loans/loanService.test.ts      |  246 -
 .../client/src/application/loans/loanService.ts    |  289 --
 .../application/loans/receivedLoanService.test.ts  |  285 --
 .../src/application/loans/receivedLoanService.ts   |  307 --
 .../client/src/application/manage/api/errors.ts    |   25 +
 .../client/src/application/manage/api/index.ts     |   87 +
 .../client/src/application/manage/api/reads.ts     |  209 +
 .../client/src/application/manage/api/shapes.ts    |  451 ++
 .../client/src/application/manage/api/writes.ts    |  558 +++
 .../src/application/manage/presentation/display.ts |   99 +
 .../application/manage/presentation/errorText.ts   |   28 +
 .../src/application/manage/presentation/index.ts   |   17 +
 .../presentation/managePresentation.unit.test.ts   |  122 +
 .../application/manage/presentation/moneyInput.ts  |   89 +
 .../client/src/application/manage/strings/ar.ts    |  307 ++
 .../client/src/application/manage/strings/index.ts |   26 +
 .../client/src/application/manage/strings/keys.ts  |  300 ++
 .../manage/strings/stringsCatalog.test.ts          |  107 +
 .../client/src/application/network/index.ts        |   23 +-
 .../manageOnlineService.saveHonesty.test.ts        |   64 -
 .../src/application/network/manageOnlineService.ts |  157 +-
 .../client/src/application/owner-money/index.ts    |   25 -
 .../owner-money/ownerCrossModelDuplicates.test.ts  |  206 -
 .../owner-money/ownerEntitlementService.test.ts    |  832 ---
 .../owner-money/ownerEntitlementService.ts         | 1021 ----
 .../owner-money/ownerEntitlementViewModel.test.ts  |   64 -
 .../owner-money/ownerEntitlementViewModel.ts       |   77 -
 .../owner-money/withdrawalWalletGuard.test.ts      |  410 --
 .../owner-money/withdrawalWalletGuard.ts           |   62 -
 .../application/owner/ownerProfileService.test.ts  |    4 +-
 .../client/src/application/parties/index.ts        |   30 -
 .../application/parties/partyDirectory.s05.test.ts |  621 ---
 .../src/application/parties/partyLedgerService.ts  |  327 --
 .../client/src/application/preferences/index.ts    |    2 -
 .../src/application/preferences/operatingMode.ts   |   65 +
 .../preferences/preferenceService.test.ts          |   69 +-
 .../application/preferences/preferenceService.ts   |   43 +-
 .../preferencesFieldPreservation.test.ts           |   88 +-
 .../recurring/recurringExpenseService.s06.test.ts  |  554 --
 .../recurring/recurringExpenseService.test.ts      |  586 ---
 .../recurring/recurringExpenseService.ts           | 1005 ----
 .../src/application/reentrancyGuards.test.ts       |  173 -
 .../scheduling/capacityDecisionService.test.ts     |   36 -
 .../scheduling/capacityDecisionService.ts          |   59 -
 .../scheduling/capacityDecisionViewModel.test.ts   |   40 -
 .../scheduling/capacityDecisionViewModel.ts        |   21 -
 .../client/src/application/scheduling/index.ts     |   44 -
 .../application/scheduling/recurrenceService.ts    |  310 --
 .../application/scheduling/scheduleReads.test.ts   |  219 -
 .../src/application/scheduling/scheduleReads.ts    |  223 -
 .../scheduling/scheduleReadsTestHarness.ts         |   10 -
 .../application/scheduling/scheduleService.test.ts |  470 --
 .../src/application/scheduling/scheduleService.ts  |  523 --
 .../scheduling/scheduleViewModel.test.ts           |   60 -
 .../application/scheduling/scheduleViewModel.ts    |   67 -
 .../security/retireLocalLockRecord.test.ts         |   64 +-
 .../supplierScheduleConcurrency.test.ts            |  438 --
 .../supplierScheduleStaleResults.test.ts           |  437 --
 .../client/src/application/suppliers/index.ts      |   13 -
 .../suppliers/supplierPurchaseEditorModel.ts       |  180 -
 ...ierPurchaseService.attributionAtomicity.test.ts |  479 --
 .../supplierPurchaseService.message.test.ts        |   99 -
 .../suppliers/supplierPurchaseService.s07.test.ts  |  743 ---
 .../suppliers/supplierPurchaseService.test.ts      |  318 --
 .../suppliers/supplierPurchaseService.ts           |  521 --
 .../supplierPurchaseService.wallet.test.ts         |  248 -
 .../src/application/time/actualTimeService.test.ts |  390 --
 .../src/application/time/actualTimeService.ts      |  188 -
 .../client/src/application/time/index.ts           |    4 +-
 .../transfers/accountCompletion.sdf.test.ts        |  554 --
 .../transfers/accountCompletionService.ts          |  284 --
 .../transfers/accountCompletionTestHarness.ts      |   24 -
 .../transfers/catalogCoreTransfer.test.ts          |  217 -
 .../transfers/dataRoundTrip.exe014.test.ts         |  598 ---
 .../transfers/domainTransferDriftAnchors.ts        |  117 -
 .../transfers/domainTransferDriftGuard.test.ts     |  173 -
 .../application/transfers/exportGoldens.test.ts    |  491 --
 .../guidedOpeningImportService.g82.test.ts         |  157 -
 ...guidedOpeningImportService.openFindings.test.ts |  138 -
 .../guidedOpeningImportService.sizegate.test.ts    |   78 -
 .../transfers/guidedOpeningImportService.test.ts   |  196 -
 .../transfers/guidedOpeningImportService.ts        |  474 --
 .../application/transfers/historical817.fixture.ts |  306 --
 .../client/src/application/transfers/index.ts      |   19 +-
 ...lDateVariantDivergence.characterization.test.ts |   52 -
 ...ferService.assetPartyIntegrity.s08mr001.test.ts |  315 --
 .../localTransferService.assetResidual.test.ts     |  151 -
 ...ervice.assetS08FieldsRoundTrip.s08mr002.test.ts |  402 --
 ...alTransferService.capabilitiesRoundTrip.test.ts |  185 +-
 .../localTransferService.counterparties.test.ts    |  218 -
 ...ocalTransferService.directSaleRoundTrip.test.ts |  144 -
 .../localTransferService.envelope27.test.ts        |  172 -
 .../localTransferService.expenseBudget.test.ts     |  257 -
 .../localTransferService.familyOrphan.test.ts      |  141 -
 .../localTransferService.feeOrderRoundTrip.test.ts |  231 -
 ...ocalTransferService.fullyPaidNoSupplier.test.ts |  276 -
 .../localTransferService.partyReferences.test.ts   |  407 --
 .../localTransferService.periodSummaries.test.ts   |  237 -
 ...localTransferService.planningFields.s10.test.ts |  231 -
 ...TransferService.prepareImport.rejection.test.ts |  212 +-
 .../localTransferService.purchaseLines.test.ts     |  320 --
 .../transfers/localTransferService.rc1Gate.test.ts |  224 -
 .../localTransferService.receivedLoan.test.ts      |  360 --
 .../localTransferService.recurringExpense.test.ts  |  267 -
 .../transfers/localTransferService.rel001.test.ts  |  103 -
 .../localTransferService.releasedPairs.test.ts     |  645 ---
 .../localTransferService.restoreProtection.test.ts |  105 +-
 .../transfers/localTransferService.s17sdf.test.ts  |  460 --
 .../localTransferService.schema29.test.ts          |  121 -
 .../localTransferService.schema31.test.ts          |  213 -
 .../localTransferService.schema32.test.ts          |  361 --
 .../localTransferService.schema33.test.ts          |  108 -
 .../localTransferService.schema34.test.ts          |  466 --
 .../localTransferService.schema35.test.ts          |  255 +
 .../transfers/localTransferService.test.ts         | 2063 --------
 .../application/transfers/localTransferService.ts  |  205 +-
 .../transfers/ownerEntitlementTransfer.test.ts     |  298 --
 .../transfers/preparedImport.provenance.test.ts    |    4 +-
 .../transfers/restoreCoverage.uxr06.test.ts        |  195 -
 .../transfers/transferArrayFamilyRoles.ts          |  113 +-
 .../transferCompatibilityRegistry.test.ts          |  160 -
 .../transfers/transferCompatibilityValues.ts       |  126 -
 ...ferCounters.migrations.characterization.test.ts |  121 -
 .../src/application/transfers/transferCounters.ts  |   83 +-
 .../transferCountsOracle.odcounts.test.ts          |  235 -
 .../transferEnvelope.characterization.test.ts      |   76 +-
 .../src/application/transfers/transferEnvelope.ts  |   83 +-
 ...ansferFamilyValidators.characterization.test.ts |  466 --
 .../transfers/transferFamilyValidators.ts          | 2092 +-------
 ...sferMalformedFollowUpEvents.s12transfer.test.ts |  290 --
 .../transfers/transferResourceLimits.wave5.test.ts |   84 +-
 .../transfers/transferSnapshotMigrations.ts        |  430 +-
 ...apshotValidation.offeringPreference.s03.test.ts |  100 -
 .../transfers/transferSnapshotValidation.ts        | 1344 +----
 .../transfers/transferTopLevelDataKeys.ts          |   33 +-
 ...ferTopLevelKeys.odkeys.characterization.test.ts |  373 --
 .../transferTopLevelKeys.w2b.rejection.test.ts     |  237 +-
 .../client/src/applicationDoors.contract.test.ts   |  241 -
 .../src/components/ErrorBoundary.dom.test.tsx      |    3 +-
 .../client/src/components/ask/AskDraftCard.tsx     |  608 ---
 .../src/components/catalog/CatalogItemsSection.tsx |  336 --
 .../components/catalog/CatalogReadingsSection.tsx  |  240 -
 .../components/catalog/CatalogTemplatesSection.tsx |  609 ---
 .../src/components/catalog/CatalogUnitsSection.tsx |  324 --
 .../client/src/components/cost/MaterialSheet.tsx   |  177 -
 .../direct-sales/SaleCollectionReversalSection.tsx |  216 -
 .../components/finance/AllocationReviewCard.tsx    |  111 -
 .../src/components/finance/CorrectionPreview.tsx   |  170 -
 .../client/src/components/finance/EventsLayer.tsx  |  100 -
 .../finance/ExpenseBudgetsSectionBody.tsx          |  605 ---
 .../components/finance/FinanceFunctionsBoard.tsx   |  313 --
 .../components/finance/FinanceObligationsCard.tsx  |  107 -
 .../finance/FinancePeriodResultSection.tsx         |  522 --
 .../components/finance/FinancePoliciesSection.tsx  |  496 --
 .../src/components/finance/FinancialEventRow.tsx   |  750 ---
 .../src/components/finance/G5DecisionPanel.tsx     |  346 --
 .../src/components/finance/QuickExpenseForm.tsx    |  346 --
 .../src/components/finance/QuickSaleForm.tsx       |  357 --
 .../components/finance/RecurringConfirmPanel.tsx   |  325 --
 .../src/components/finance/RestatementNote.tsx     |   53 -
 .../src/components/finance/expenseFormModel.ts     |   90 -
 .../src/components/finance/quickActionFormTypes.ts |   26 -
 .../src/components/finance/quickFormHelpers.ts     |   41 -
 .../client/src/components/forms/useFormDraft.ts    |    4 +-
 .../client/src/components/layout/AppHeader.tsx     |    5 +-
 .../layout/MicroAppShell.nav001.dom.test.tsx       |    4 +-
 ...MicroAppShell.routeTransition.r10b.dom.test.tsx |   17 +-
 .../client/src/components/layout/MicroAppShell.tsx |   10 +-
 .../layout/MicroAppShell.uxr02.dom.test.tsx        |    3 +-
 .../layout/QuickActionSheet.category.test.tsx      |  127 -
 .../layout/QuickActionSheet.guard.test.tsx         |  123 -
 .../src/components/layout/QuickActionSheet.test.ts |   51 -
 .../src/components/layout/QuickActionSheet.tsx     |  351 --
 .../loans/ReceivedLoanRepaymentSheet.tsx           |  145 -
 .../client/src/components/loans/RepaymentSheet.tsx |  146 -
 .../src/components/manage/ActivityRowView.tsx      |  115 +
 .../client/src/components/manage/AmountField.tsx   |   86 +
 .../client/src/components/manage/FinanceCards.tsx  |   91 +
 .../client/src/components/manage/NameField.tsx     |  115 +
 .../src/components/manage/OpSaleLineSteps.tsx      |  364 ++
 .../client/src/components/manage/OrderRow.tsx      |  112 +
 .../src/components/manage/QuickActionBar.tsx       |   39 +
 .../client/src/components/manage/opFormParts.tsx   |  182 +
 .../order/ActualMaterialPanel.dom.test.tsx         |  152 -
 .../src/components/order/ActualMaterialPanel.tsx   |   91 -
 .../src/components/order/AgreementContextPanel.tsx |  214 -
 .../client/src/components/order/OrderEventLog.tsx  |   53 -
 .../src/components/orders/OrderDepositPanels.tsx   |  538 --
 .../components/owner/CrossModelDuplicateNotice.tsx |   49 -
 .../components/owner/OwnerLedgerFormsSection.tsx   |  451 --
 .../components/owner/OwnerPolicyFormsSection.tsx   |  394 --
 .../components/planning/LegacyEstimateEditor.tsx   |   55 +-
 .../components/presentation/ActualTimePanel.tsx    |  440 --
 .../components/presentation/EventEffectPreview.tsx |  172 -
 .../src/components/presentation/InfoCard.tsx       |   20 -
 .../src/components/profile/ManageOnlineSection.tsx |   35 +-
 .../settings/SettingsCapabilitiesSection.tsx       |  218 -
 .../settings/SettingsDataCheckSection.tsx          |  379 --
 .../settings/SettingsDataProtectionSection.tsx     |  203 +-
 .../settings/SettingsOperatingModeSection.tsx      |    4 +-
 .../client/src/exact-values.cross-surface.test.ts  |  242 -
 .../client/src/group1Surfaces.test.tsx             |  252 -
 .../client/src/group2ClosureDocs.test.ts           |    5 +-
 .../client/src/group2InventorySurfaces.test.tsx    |  965 ----
 apps/prototype-web/client/src/group3Docs.test.ts   |    5 +-
 apps/prototype-web/client/src/group4Docs.test.ts   |    5 +-
 apps/prototype-web/client/src/group5Docs.test.ts   |   11 +-
 apps/prototype-web/client/src/group6Docs.test.ts   |   35 +-
 apps/prototype-web/client/src/index.css            |    8 +
 apps/prototype-web/client/src/lib/textDelivery.ts  |   25 -
 .../client/src/moneyLayerGuard.contract.test.ts    |  268 -
 .../client/src/pages/AgreementEditor.tsx           |  752 ---
 .../client/src/pages/AskMicro.dom.test.tsx         |  119 +-
 .../src/pages/AskMicro.governance.dom.test.tsx     |  104 +-
 apps/prototype-web/client/src/pages/AskMicro.tsx   |   12 +-
 .../prototype-web/client/src/pages/AssetDetail.tsx |  649 ---
 .../prototype-web/client/src/pages/AssetEditor.tsx |  446 --
 apps/prototype-web/client/src/pages/Assets.tsx     |  173 -
 .../client/src/pages/CashAdjustmentEditor.tsx      |  208 -
 apps/prototype-web/client/src/pages/CashCount.tsx  |  354 --
 .../client/src/pages/CashDistribution.tsx          |  283 --
 .../client/src/pages/CashOpeningLaterEditor.tsx    |  209 -
 .../client/src/pages/CashReversalEditor.tsx        |  232 -
 .../client/src/pages/CashTransferEditor.tsx        |  225 -
 .../client/src/pages/CashWalletEditor.tsx          |  138 -
 .../prototype-web/client/src/pages/CashWallets.tsx |  318 --
 .../client/src/pages/Catalog.operationKey.test.ts  |   76 -
 apps/prototype-web/client/src/pages/Catalog.tsx    |  806 ---
 .../client/src/pages/Catalog.ui.test.ts            |  134 -
 apps/prototype-web/client/src/pages/Collect.tsx    |  491 --
 .../src/pages/CostCalculator.s10.dom.test.tsx      |   25 +-
 .../client/src/pages/CostCalculator.tsx            |    8 +-
 .../client/src/pages/CostEditor.s09.dom.test.tsx   |  269 -
 apps/prototype-web/client/src/pages/CostEditor.tsx | 1073 ----
 .../client/src/pages/DeliveryReview.tsx            |  581 ---
 .../client/src/pages/DirectSaleEditor.tsx          | 1657 ------
 .../client/src/pages/DirectSaleEditor.ui.test.tsx  | 1545 ------
 .../client/src/pages/DraftEditor.s09.dom.test.tsx  |  319 --
 .../prototype-web/client/src/pages/DraftEditor.tsx | 1060 ----
 apps/prototype-web/client/src/pages/Finance.tsx    | 1071 ----
 .../src/pages/FinanceActivity.periodKey.test.ts    |   67 -
 .../client/src/pages/FinanceActivity.tsx           |  347 --
 .../client/src/pages/FinanceRecurring.tsx          |  205 -
 .../client/src/pages/FinanceUpcoming.tsx           |  470 --
 .../src/pages/FinancialEventEditor.guided.test.tsx |  713 ---
 .../pages/FinancialEventEditor.s06.dom.test.tsx    |  653 ---
 .../client/src/pages/FinancialEventEditor.tsx      | 1808 -------
 .../src/pages/FinancialEventEditor.ui.test.tsx     |  221 -
 apps/prototype-web/client/src/pages/Foundation.tsx |  819 ---
 .../client/src/pages/Foundation.ui.test.tsx        |  243 -
 apps/prototype-web/client/src/pages/Home.tsx       |  691 ---
 .../client/src/pages/InventoryMaterials.tsx        |  880 ----
 .../client/src/pages/InventoryMovementEditor.tsx   | 1040 ----
 .../client/src/pages/InventoryReversalEditor.tsx   |  176 -
 apps/prototype-web/client/src/pages/LoanDetail.tsx |  334 --
 apps/prototype-web/client/src/pages/LoanEditor.tsx |   38 -
 apps/prototype-web/client/src/pages/Loans.tsx      |  337 --
 .../client/src/pages/MaterialEditor.tsx            |  494 --
 apps/prototype-web/client/src/pages/NewDraft.tsx   |   29 -
 .../prototype-web/client/src/pages/OrderDetail.tsx | 1893 -------
 apps/prototype-web/client/src/pages/Orders.tsx     | 1070 ----
 .../client/src/pages/Orders.ui.test.tsx            |  621 ---
 .../client/src/pages/OwnerEntitlement.tsx          | 1161 -----
 .../client/src/pages/OwnerEntitlement.ui.test.ts   |   47 -
 .../src/pages/OwnerJourneysExe009.dom.test.tsx     |  289 --
 .../client/src/pages/OwnerWithdrawalEditor.tsx     |  359 --
 .../src/pages/OwnerWithdrawalEditor.ui.test.ts     |   12 -
 apps/prototype-web/client/src/pages/Parties.tsx    |  413 --
 .../src/pages/Profile.manageOnline.dom.test.tsx    |   24 +-
 .../client/src/pages/Profile.roles.dom.test.tsx    |    5 -
 apps/prototype-web/client/src/pages/Profile.tsx    |   99 +-
 .../client/src/pages/Profile.ui.test.tsx           |   40 +-
 .../client/src/pages/ReceivedLoanDetail.tsx        |  390 --
 .../client/src/pages/ReceivedLoanEditor.tsx        |   37 -
 .../client/src/pages/RecurringExpenseDetail.tsx    |  680 ---
 .../client/src/pages/RecurringExpenseEditor.tsx    |  394 --
 apps/prototype-web/client/src/pages/Schedule.tsx   | 1033 ----
 .../client/src/pages/ScheduleEditor.tsx            |  409 --
 apps/prototype-web/client/src/pages/Settings.tsx   |  283 +-
 .../client/src/pages/Setup.ui.test.tsx             |   37 +-
 .../client/src/pages/Setup.v3Gates.test.tsx        |  129 +-
 .../src/pages/SharedShell.phaseE.dom.test.tsx      |    2 +-
 apps/prototype-web/client/src/pages/Statement.tsx  |  834 ---
 .../pages/SupplierPurchaseEditor.s07.dom.test.tsx  |  347 --
 .../client/src/pages/SupplierPurchaseEditor.tsx    | 1847 -------
 .../src/pages/SupplierPurchaseEditor.ui.test.tsx   |  374 --
 apps/prototype-web/client/src/pages/Suppliers.tsx  |  239 -
 .../client/src/pages/WalletLedger.tsx              |  223 -
 .../client/src/pages/manage/ActivityDetailPage.tsx |  328 ++
 .../client/src/pages/manage/ActivityPage.tsx       |  216 +
 .../src/pages/manage/ActivityPages.dom.test.tsx    |  522 ++
 .../src/pages/manage/ActivityVersionsPage.tsx      |  134 +
 .../client/src/pages/manage/AddPriorPage.tsx       |  160 +
 .../client/src/pages/manage/BalanceLinePage.tsx    |  164 +
 .../client/src/pages/manage/BalancesPage.tsx       |  219 +
 .../client/src/pages/manage/BoxAddPage.tsx         |  123 +
 .../client/src/pages/manage/BoxMergePage.tsx       |  141 +
 .../client/src/pages/manage/BoxPages.dom.test.tsx  |  402 ++
 .../client/src/pages/manage/BoxSplitPage.tsx       |  179 +
 .../client/src/pages/manage/BoxesPage.tsx          |  146 +
 .../client/src/pages/manage/FinancePage.tsx        |  380 ++
 .../src/pages/manage/FinancePages.dom.test.tsx     |  451 ++
 .../client/src/pages/manage/IncomePage.tsx         |  136 +
 .../client/src/pages/manage/NowPage.dom.test.tsx   |  481 ++
 .../client/src/pages/manage/NowPage.tsx            |  389 ++
 .../src/pages/manage/OpCancelOperationPage.tsx     |  127 +
 .../client/src/pages/manage/OpCancelSalePage.tsx   |  208 +
 .../client/src/pages/manage/OpCollectPage.tsx      |  555 ++
 .../client/src/pages/manage/OpDeliverPage.tsx      |  397 ++
 .../client/src/pages/manage/OpExpensePage.tsx      |  359 ++
 .../client/src/pages/manage/OpForms.dom.test.tsx   |  475 ++
 .../client/src/pages/manage/OpOwnerPage.tsx        |  357 ++
 .../client/src/pages/manage/OpPrepaymentPage.tsx   |  215 +
 .../src/pages/manage/OpPriceCorrectionPage.tsx     |  138 +
 .../client/src/pages/manage/OpReturnPage.tsx       |  214 +
 .../client/src/pages/manage/OpSaleDeliveryPage.tsx |  194 +
 .../src/pages/manage/OpSaleForm.dom.test.tsx       |  417 ++
 .../client/src/pages/manage/OpSalePage.tsx         |  952 ++++
 .../client/src/pages/manage/OpTrackerHidePage.tsx  |   76 +
 .../client/src/pages/manage/OpTransferPage.tsx     |  200 +
 .../client/src/pages/manage/OpUndoDeliveryPage.tsx |  138 +
 .../client/src/pages/manage/OpWindows.dom.test.tsx |  628 +++
 .../client/src/pages/manage/OpWriteOffPage.tsx     |  189 +
 .../client/src/pages/manage/PositionPage.tsx       |  135 +
 .../pages/manage/ProductEditorPage.dom.test.tsx    |  227 +
 .../client/src/pages/manage/ProductEditorPage.tsx  |  341 ++
 .../src/pages/manage/ProductsPage.dom.test.tsx     |  108 +
 .../client/src/pages/manage/ProductsPage.tsx       |  104 +
 .../src/pages/manage/ReconcilePage.dom.test.tsx    |  524 ++
 .../client/src/pages/manage/ReconcilePage.tsx      |  507 ++
 .../client/src/pages/manage/ReturnBalancesPage.tsx |  197 +
 .../client/src/pages/manage/ReturnConfirmPage.tsx  |  117 +
 .../src/pages/manage/ReturnFlow.dom.test.tsx       |  449 ++
 .../client/src/pages/manage/ReturnOrdersPage.tsx   |  157 +
 .../src/pages/manage/SaleDetailPage.dom.test.tsx   |  288 ++
 .../client/src/pages/manage/SaleDetailPage.tsx     |  335 ++
 .../client/src/pages/manage/SettingsPage.tsx       |   96 +
 .../client/src/pages/manage/SourcesPage.tsx        |  100 +
 .../client/src/pages/manage/StartPage.dom.test.tsx |  165 +
 .../client/src/pages/manage/StartPage.tsx          |  185 +
 .../src/pages/manage/TrackerPage.dom.test.tsx      |  229 +
 .../client/src/pages/manage/TrackerPage.tsx        |  301 ++
 .../client/src/presentation/activityLabels.ts      |    5 -
 .../src/presentation/cashCountMessages.test.ts     |   22 -
 .../client/src/presentation/cashCountMessages.ts   |   11 -
 .../client/src/presentation/catalogPresentation.ts |  182 -
 .../src/presentation/financialEventLabels.ts       |   31 -
 .../client/src/presentation/g5Plurals.ts           |   89 -
 .../orderAgreementPresentation.test.ts             |  106 -
 .../src/presentation/orderAgreementPresentation.ts |    5 -
 .../presentation/ownerEntitlementPresentation.ts   |   74 -
 .../client/src/presentation/plurals.test.ts        |   37 -
 .../client/src/presentation/plurals.ts             |   49 -
 .../client/src/presentation/stateAdapter.test.ts   |   37 +-
 .../src/storage/local/CatalogCoreStorage.test.ts   |  106 -
 .../IndexedDbLocalStore.balanceObservation.test.ts |  154 -
 .../local/IndexedDbLocalStore.counterparty.test.ts |  244 -
 .../local/IndexedDbLocalStore.delivery.test.ts     |  271 -
 .../IndexedDbLocalStore.expenseBudget.test.ts      |  232 -
 .../local/IndexedDbLocalStore.group2.test.ts       |  403 --
 .../local/IndexedDbLocalStore.group4.test.ts       |  271 -
 .../local/IndexedDbLocalStore.open-count.test.ts   |   24 +-
 .../IndexedDbLocalStore.preferencesCommit.test.ts  |   33 +-
 .../local/IndexedDbLocalStore.receivedLoan.test.ts |  347 --
 .../IndexedDbLocalStore.recurringExpense.test.ts   |  136 -
 .../local/IndexedDbLocalStore.schema43.test.ts     |  194 +
 .../src/storage/local/IndexedDbLocalStore.test.ts  |  848 ----
 .../src/storage/local/IndexedDbLocalStore.ts       | 5289 +-------------------
 .../client/src/storage/local/MemoryLocalStore.ts   | 2620 +---------
 .../storage/local/OwnerEntitlementStorage.test.ts  |  243 -
 .../storage/local/accountCompletion.s14.test.ts    |  305 --
 .../src/storage/local/accountCompletionBoundary.ts |  407 --
 .../adapterConformance.directInvocations.test.ts   |  133 +-
 .../local/adapterConformance.expenseBudget.test.ts |  211 -
 .../local/adapterConformance.group10.test.ts       | 1156 -----
 .../adapterConformance.messageIdentity.test.ts     |  415 --
 .../local/adapterConformance.receivedLoan.test.ts  |  246 -
 .../adapterConformance.recurringExpense.test.ts    |  318 --
 .../src/storage/local/adapterConformance.test.ts   |  414 --
 .../storage/local/adapterDeliveryReversal.test.ts  |  401 --
 .../storage/local/agreementCreationIntentGuard.ts  |  189 -
 .../client/src/storage/local/assetCommitGuard.ts   |  197 -
 .../actualTimeCapability.contract.test.ts          |  162 -
 .../capabilities/actualTimeCapabilityAnchors.ts    |   36 -
 .../storage/local/capabilities/actualTimeStore.ts  |   33 -
 .../allocationPolicyCapability.contract.test.ts    |  336 --
 .../allocationPolicyCapabilityAnchors.ts           |   36 -
 .../local/capabilities/allocationPolicyStore.ts    |   47 -
 .../capabilities/assetCapability.contract.test.ts  |  184 -
 .../local/capabilities/assetCapabilityAnchors.ts   |   27 -
 .../src/storage/local/capabilities/assetStore.ts   |   42 -
 .../catalogCapability.contract.test.ts             |  299 --
 .../local/capabilities/catalogCapabilityAnchors.ts |   33 -
 .../src/storage/local/capabilities/catalogStore.ts |   47 -
 .../directSaleCapability.contract.test.ts          |  189 -
 .../capabilities/directSaleCapabilityAnchors.ts    |   36 -
 .../storage/local/capabilities/directSaleStore.ts  |   38 -
 .../expenseBudgetCapability.contract.test.ts       |  284 --
 .../capabilities/expenseBudgetCapabilityAnchors.ts |   36 -
 .../local/capabilities/expenseBudgetStore.ts       |   45 -
 .../financialEventCapability.contract.test.ts      |  253 -
 .../financialEventCapabilityAnchors.ts             |   36 -
 .../local/capabilities/financialEventStore.ts      |   50 -
 .../inventoryMaterialCapability.contract.test.ts   |  268 -
 .../inventoryMaterialCapabilityAnchors.ts          |   36 -
 .../local/capabilities/inventoryMaterialStore.ts   |   43 -
 .../capabilities/loanCapability.contract.test.ts   |  585 ---
 .../local/capabilities/loanCapabilityAnchors.ts    |   28 -
 .../src/storage/local/capabilities/loanStore.ts    |   63 -
 .../orderLifecycleCapability.contract.test.ts      |  395 --
 .../orderLifecycleCapabilityAnchors.ts             |   37 -
 .../local/capabilities/orderLifecycleStore.ts      |   51 -
 .../ownerEntitlementCapability.contract.test.ts    |  346 --
 .../ownerEntitlementCapabilityAnchors.ts           |   37 -
 .../local/capabilities/ownerEntitlementStore.ts    |   70 -
 .../recurringExpenseCapability.contract.test.ts    |  319 --
 .../recurringExpenseCapabilityAnchors.ts           |   36 -
 .../local/capabilities/recurringExpenseStore.ts    |   50 -
 .../scheduleCapability.contract.test.ts            |  230 -
 .../capabilities/scheduleCapabilityAnchors.ts      |   33 -
 .../storage/local/capabilities/scheduleStore.ts    |   43 -
 ...shortCashDeclarationCapability.contract.test.ts |  224 -
 .../shortCashDeclarationCapabilityAnchors.ts       |   37 -
 .../capabilities/shortCashDeclarationStore.ts      |   53 -
 .../supplierPurchaseCapability.contract.test.ts    |  183 -
 .../supplierPurchaseCapabilityAnchors.ts           |   36 -
 .../local/capabilities/supplierPurchaseStore.ts    |   39 -
 .../src/storage/local/cashContinuityCommitGuard.ts |  132 -
 .../local/cashContinuityOpeningGuard.test.ts       |  173 -
 .../src/storage/local/counterpartyCommitGuard.ts   |   56 -
 .../local/deliveryReversalCommitGuard.test.ts      |  460 --
 .../storage/local/deliveryReversalCommitGuard.ts   |  299 --
 .../src/storage/local/directSaleCommitGuard.ts     |  126 -
 .../storage/local/expenseBudgetCommitGuard.test.ts |  158 -
 .../src/storage/local/expenseBudgetCommitGuard.ts  |   80 -
 .../local/financialEventCorrectionMessages.ts      |   21 -
 .../src/storage/local/indexedDbMigrations.ts       |  588 +--
 .../client/src/storage/local/indexedDbSnapshot.ts  |  316 +-
 .../client/src/storage/local/indexedDbStores.ts    |   94 +-
 .../storage/local/influentialSnapshotFamilies.ts   |  110 +-
 .../src/storage/local/inventoryCommitGuard.test.ts |  405 --
 .../src/storage/local/inventoryCommitGuard.ts      |  402 --
 .../src/storage/local/loanCommitGuard.test.ts      |  214 -
 .../client/src/storage/local/loanCommitGuard.ts    |   67 -
 .../src/storage/local/orderCommitGuard.test.ts     |  134 -
 .../client/src/storage/local/orderCommitGuard.ts   |  102 -
 .../src/storage/local/portSurfaceEvidence.test.ts  |  317 +-
 .../client/src/storage/local/preferencesCommit.ts  |    2 -
 .../storage/local/receivedLoanCommitGuard.test.ts  |  226 -
 .../src/storage/local/receivedLoanCommitGuard.ts   |   69 -
 .../local/recurringExpenseCommitGuard.test.ts      |  193 -
 .../storage/local/recurringExpenseCommitGuard.ts   |  186 -
 .../src/storage/local/rollbackRehearsal.r9.test.ts |  673 ---
 .../storage/local/saveOrderGuard.contract.test.ts  |   46 -
 .../src/storage/local/snapshotCanonicalization.ts  |   36 +-
 .../src/storage/local/snapshotNormalization.ts     |   37 +-
 .../local/supplierAttributionCommitGuard.test.ts   |  166 -
 .../local/supplierAttributionCommitGuard.ts        |   65 -
 ...rScheduleCommitGuard.derivationCoupling.test.ts |  306 --
 .../local/supplierScheduleCommitGuard.test.ts      |  344 --
 .../storage/local/supplierScheduleCommitGuard.ts   |  390 --
 .../client/src/storage/local/types.ts              |  899 +---
 .../client/src/styles/manage-finance.css           |   82 +
 apps/prototype-web/client/src/styles/manage-op.css |  156 +
 .../client/src/styles/manage-tracker.css           |   70 +
 apps/prototype-web/client/src/styles/manage.css    |  349 ++
 .../scripts/bundle-surfaces-baseline.json          |  254 +-
 .../scripts/check-test-typecheck-coverage.test.mjs |    4 +-
 apps/prototype-web/worker/api/adminPanel.ts        |   10 +-
 apps/prototype-web/worker/api/askPolicy.ts         |   16 +-
 apps/prototype-web/worker/api/deliveryRequest.ts   |    8 +-
 apps/prototype-web/worker/api/manage.ts            |   45 +-
 apps/prototype-web/worker/api/manageMigration.ts   |  409 --
 apps/prototype-web/worker/api/manageReads.ts       |  107 +-
 apps/prototype-web/worker/api/manageV2.ts          |  372 ++
 apps/prototype-web/worker/api/manageV2Boxes.ts     |  143 +
 apps/prototype-web/worker/api/manageV2Forms.ts     |   89 +
 apps/prototype-web/worker/api/manageV2Products.ts  |  106 +
 apps/prototype-web/worker/api/manageV2Project.ts   |  167 +
 apps/prototype-web/worker/api/manageV2Sales.ts     |  282 ++
 apps/prototype-web/worker/api/manageV2Shared.ts    |  132 +
 apps/prototype-web/worker/api/manageWrites.ts      |  159 -
 apps/prototype-web/worker/api/market.ts            |   12 +-
 apps/prototype-web/worker/api/media.ts             |   35 +-
 apps/prototype-web/worker/api/projectLifecycle.ts  |  154 +-
 .../worker/application/manage/absence.ts           |  112 +
 .../worker/application/manage/activityLog.ts       |  355 ++
 .../worker/application/manage/activityRows.ts      |  143 +
 .../application/manage/collectContextRead.ts       |  113 +
 .../application/manage/deliverContextRead.ts       |  106 +
 .../worker/application/manage/exportDelete.ts      |  302 ++
 .../worker/application/manage/importTransfer.ts    |  414 ++
 .../application/manage/lineSuggestionsRead.ts      |   90 +
 .../application/manage/nameSuggestionsRead.ts      |   38 +
 .../worker/application/manage/operationDetails.ts  |  284 ++
 .../worker/application/manage/operationHandler.ts  |  539 ++
 .../worker/application/manage/productDraftRead.ts  |   63 +
 .../worker/application/manage/products.ts          |  276 +
 .../worker/application/manage/projectState.ts      |   97 +
 .../worker/application/manage/readModel.ts         |  876 ++++
 .../worker/application/manage/reconcileDiff.ts     |   86 +
 .../worker/application/manage/reconciliationLog.ts |  112 +
 .../worker/application/manage/saleDetails.ts       |  359 ++
 .../worker/application/manage/saleDraftRead.ts     |  251 +
 .../worker/application/manage/saleEdits.ts         |  335 ++
 .../worker/application/manage/saleRows.ts          |   80 +
 apps/prototype-web/worker/authorization.ts         |   30 +-
 apps/prototype-web/worker/commands.ts              |   16 +-
 apps/prototype-web/worker/db/db.ts                 |   14 +
 .../db/migrations-pg/0018_manage_v2_schema.sql     |  370 ++
 .../migrations-pg/0019_manage_v2_idempotency.sql   |   58 +
 .../db/migrations-pg/0020_drop_manage_record.sql   |   25 +
 apps/prototype-web/worker/db/pg.ts                 |    6 +
 apps/prototype-web/worker/router.ts                |   89 +-
 apps/prototype-web/worker/routes.manage.ts         |   65 +-
 apps/prototype-web/worker/routes.ts                |   38 +-
 apps/prototype-web/worker/tests/adminPanel.test.ts |    6 +-
 .../worker/tests/ask.governance.test.ts            |   10 +-
 .../worker/tests/ask.provider.test.ts              |    3 +-
 .../worker/tests/auth.workspace.test.ts            |   32 +-
 .../worker/tests/manage.dropRecord.test.ts         |  176 +
 .../worker/tests/manage.migration.test.ts          |  402 --
 .../prototype-web/worker/tests/manage.mode.test.ts |   81 +
 .../worker/tests/manage.reads.test.ts              |  232 -
 .../worker/tests/manage.v2.absence.test.ts         |  436 ++
 .../worker/tests/manage.v2.activityLog.test.ts     |  436 ++
 .../worker/tests/manage.v2.activityRows.test.ts    |  304 ++
 .../worker/tests/manage.v2.addBoxRoute.test.ts     |  161 +
 .../worker/tests/manage.v2.cancelSale.test.ts      |  404 ++
 .../worker/tests/manage.v2.collectPay.test.ts      | 1205 +++++
 .../worker/tests/manage.v2.collectedExcess.test.ts |  290 ++
 .../worker/tests/manage.v2.correct.test.ts         |  884 ++++
 .../worker/tests/manage.v2.deliver.test.ts         |  601 +++
 .../worker/tests/manage.v2.expense.test.ts         |  792 +++
 .../worker/tests/manage.v2.exportDelete.test.ts    |  389 ++
 .../worker/tests/manage.v2.figures.test.ts         |  751 +++
 .../worker/tests/manage.v2.formReads.test.ts       |  610 +++
 .../worker/tests/manage.v2.helpers.ts              |  266 +
 .../worker/tests/manage.v2.importTransfer.test.ts  |  478 ++
 .../worker/tests/manage.v2.mergeSplit.test.ts      |  484 ++
 .../tests/manage.v2.operationHandler.test.ts       |  499 ++
 .../tests/manage.v2.operations.setup.test.ts       |  421 ++
 .../worker/tests/manage.v2.ownerMoney.test.ts      |  958 ++++
 .../worker/tests/manage.v2.phaseGate.test.ts       |  273 +
 .../worker/tests/manage.v2.prepayment.test.ts      |  385 ++
 .../worker/tests/manage.v2.priceCorrection.test.ts |  433 ++
 .../worker/tests/manage.v2.products.test.ts        |  656 +++
 .../worker/tests/manage.v2.projectState.test.ts    |  217 +
 .../worker/tests/manage.v2.propertyStress.test.ts  |  559 +++
 .../worker/tests/manage.v2.reconcile.test.ts       |  569 +++
 .../tests/manage.v2.reconciliationLog.test.ts      |  360 ++
 .../worker/tests/manage.v2.routeAccess.test.ts     |  369 ++
 .../worker/tests/manage.v2.saleCreate.test.ts      |  647 +++
 .../tests/manage.v2.saleDeliveryCost.test.ts       |  486 ++
 .../worker/tests/manage.v2.saleDetails.test.ts     |  362 ++
 .../worker/tests/manage.v2.saleReturn.test.ts      |  341 ++
 .../worker/tests/manage.v2.saleRows.test.ts        |  238 +
 .../worker/tests/manage.v2.schema.test.ts          |  571 +++
 .../worker/tests/manage.v2.tracker.test.ts         |  413 ++
 .../worker/tests/manage.v2.undoDelivery.test.ts    |  349 ++
 .../worker/tests/manage.v2.unknownOpening.test.ts  |  497 ++
 .../worker/tests/manage.v2.windows.test.ts         |  408 ++
 .../worker/tests/manage.v2.writeOff.test.ts        |  589 +++
 .../worker/tests/manage.writes.test.ts             |  275 -
 .../worker/tests/noAutoFinancialEffect.test.ts     |  164 +-
 .../worker/tests/openFindings.security.test.ts     |  439 --
 .../worker/tests/projectLifecycle.test.ts          |   81 +-
 .../worker/tests/security.hardening.test.ts        |   10 +-
 docs/00-document-index.md                          |   12 +-
 .../FILE-SIZE-AND-RESPONSIBILITY-REGISTER.md       |    2 +-
 .../refactoring/OWNERSHIP-AND-TRUTH-REGISTRY.md    |   50 +-
 .../refactoring/generated/test-map.json            |  783 +--
 .../39-export-envelope-integrity-contract.md       |    4 +-
 .../40-technical-ownership-map-contract.md         |    2 +-
 .../EXECUTION-REPORT-AR.md                         |  150 -
 .../FOLLOW-UP-REMEDIATION-PROMPT-EN.md             |  126 -
 .../FOLLOW-UP-REMEDIATION-REPORT-2026-11-24.md     |  158 -
 .../OPEN-FINDINGS-AND-PROTOTYPE-CODE-PROMPT-EN.md  |   53 -
 docs/expansion/security-findings-status.md         |   78 +-
 docs/fixtures/export-goldens/MANIFEST.json         |  231 -
 .../current-pair-supplement.golden.json            |  477 --
 .../export-goldens/current-pair.golden.json        |  413 --
 .../historical-8-17-faithful.golden.json           |  328 --
 .../legacy-minimal-10-19.golden.json               |   14 -
 .../legacy-minimal-11-20.golden.json               |   14 -
 .../legacy-minimal-12-21.golden.json               |   14 -
 .../legacy-minimal-13-22.golden.json               |   14 -
 .../legacy-minimal-14-23.golden.json               |   14 -
 .../legacy-minimal-15-24.golden.json               |   14 -
 .../legacy-minimal-16-25.golden.json               |   14 -
 .../legacy-minimal-17-26.golden.json               |   14 -
 .../legacy-minimal-18-27.golden.json               |   14 -
 .../legacy-minimal-19-27.golden.json               |   14 -
 .../legacy-minimal-20-28.golden.json               |   14 -
 .../legacy-minimal-21-29.golden.json               |   14 -
 .../legacy-minimal-22-30.golden.json               |   14 -
 .../legacy-minimal-23-31.golden.json               |   14 -
 .../legacy-minimal-24-32.golden.json               |   14 -
 .../legacy-minimal-25-33.golden.json               |   14 -
 .../legacy-minimal-26-34.golden.json               |   14 -
 .../legacy-minimal-27-35.golden.json               |   14 -
 .../legacy-minimal-28-36.golden.json               |   14 -
 .../legacy-minimal-29-37.golden.json               |   14 -
 .../legacy-minimal-30-38.golden.json               |   14 -
 .../legacy-minimal-31-39.golden.json               |   14 -
 .../legacy-minimal-32-40.golden.json               |   14 -
 .../legacy-minimal-33-40.golden.json               |   14 -
 .../legacy-minimal-34-41.golden.json               |   14 -
 .../export-goldens/legacy-minimal-6-14.golden.json |   14 -
 .../export-goldens/legacy-minimal-7-15.golden.json |   14 -
 .../export-goldens/legacy-minimal-8-17.golden.json |   14 -
 .../export-goldens/legacy-minimal-9-18.golden.json |   14 -
 .../g82-guided-opening-import-fixtures.json        |   22 -
 .../text-density/w3-characterization.golden.txt    |   56 +-
 docs/manage-v2/AUDIT-REPORT.md                     |  559 +++
 docs/manage-v2/DELETION-MANIFEST.md                |   39 +
 docs/manage-v2/FIXTURES.md                         |   52 +
 docs/manage-v2/IMPACT.md                           |  366 ++
 docs/manage-v2/PHASE-MAP.md                        |   44 +
 docs/manage-v2/PLAN.md                             |  200 +
 docs/manage-v2/REVIEW.md                           |   77 +
 docs/manage-v2/SECURITY-EVIDENCE.md                |  139 +
 docs/manage-v2/TRACEABILITY.md                     |   94 +
 docs/manage-v2/TRACKER.md                          |  991 ++++
 docs/manage-v2/ZAI-TASK-TEMPLATE.md                |  116 +
 docs/manage-v2/micro-manage-concept-final.md       |  748 +++
 docs/manage-v2/micro-manage-spec-final.md          | 1087 ++++
 docs/manage-v2/micro-manage-ux-final.md            | 1243 +++++
 docs/manage-v2/reports/M1.1-evidence.md            |  143 +
 docs/manage-v2/reports/M1.1-report-AR.md           |   69 +
 docs/manage-v2/reports/M1.1a-report-AR.md          |   76 +
 docs/manage-v2/reports/M1.9a-report-AR.md          |  111 +
 docs/manage-v2/reports/M2.1-evidence.md            |  146 +
 docs/manage-v2/reports/M2.1-report-AR.md           |   51 +
 docs/manage-v2/reports/M2.10-evidence.md           |   51 +
 docs/manage-v2/reports/M2.10-report-AR.md          |   60 +
 docs/manage-v2/reports/M2.11-evidence.md           |   52 +
 docs/manage-v2/reports/M2.11-report-AR.md          |   46 +
 docs/manage-v2/reports/M2.12-evidence.md           |   40 +
 docs/manage-v2/reports/M2.12-report-AR.md          |   56 +
 docs/manage-v2/reports/M2.13-evidence.md           |   39 +
 docs/manage-v2/reports/M2.13-report-AR.md          |   57 +
 docs/manage-v2/reports/M2.2-evidence.md            |  161 +
 docs/manage-v2/reports/M2.2-report-AR.md           |   54 +
 docs/manage-v2/reports/M2.3-evidence.md            |  120 +
 docs/manage-v2/reports/M2.3-report-AR.md           |   55 +
 docs/manage-v2/reports/M2.4-evidence.md            |  143 +
 docs/manage-v2/reports/M2.4-report-AR.md           |   49 +
 docs/manage-v2/reports/M2.5-evidence.md            |  200 +
 docs/manage-v2/reports/M2.5-report-AR.md           |   65 +
 docs/manage-v2/reports/M2.6-evidence.md            |  104 +
 docs/manage-v2/reports/M2.6-report-AR.md           |   54 +
 docs/manage-v2/reports/M2.7-evidence.md            |   66 +
 docs/manage-v2/reports/M2.7-report-AR.md           |   57 +
 docs/manage-v2/reports/M2.8-evidence.md            |   58 +
 docs/manage-v2/reports/M2.8-report-AR.md           |   53 +
 docs/manage-v2/reports/M2.9-evidence.md            |   45 +
 docs/manage-v2/reports/M2.9-report-AR.md           |   41 +
 docs/manage-v2/reports/M3.1-evidence.md            |   42 +
 docs/manage-v2/reports/M3.1-report-AR.md           |   47 +
 docs/manage-v2/reports/M3.10-evidence.md           |   37 +
 docs/manage-v2/reports/M3.10-report-AR.md          |   32 +
 docs/manage-v2/reports/M3.11-evidence.md           |   42 +
 docs/manage-v2/reports/M3.11-report-AR.md          |   40 +
 docs/manage-v2/reports/M3.2-evidence.md            |   37 +
 docs/manage-v2/reports/M3.2-report-AR.md           |   44 +
 docs/manage-v2/reports/M3.3-evidence.md            |   32 +
 docs/manage-v2/reports/M3.3-report-AR.md           |   36 +
 docs/manage-v2/reports/M3.4-evidence.md            |   38 +
 docs/manage-v2/reports/M3.4-report-AR.md           |   41 +
 docs/manage-v2/reports/M3.5-evidence.md            |   29 +
 docs/manage-v2/reports/M3.5-report-AR.md           |   34 +
 docs/manage-v2/reports/M3.6-evidence.md            |   33 +
 docs/manage-v2/reports/M3.6-report-AR.md           |   38 +
 docs/manage-v2/reports/M3.7-evidence.md            |   29 +
 docs/manage-v2/reports/M3.7-report-AR.md           |   35 +
 docs/manage-v2/reports/M3.8-evidence.md            |   36 +
 docs/manage-v2/reports/M3.8-report-AR.md           |   42 +
 docs/manage-v2/reports/M3.9-evidence.md            |   45 +
 docs/manage-v2/reports/M3.9-report-AR.md           |   43 +
 docs/manage-v2/reports/M4.1-evidence.md            |   42 +
 docs/manage-v2/reports/M4.1-report-AR.md           |   40 +
 docs/manage-v2/reports/M4.2-evidence.md            |   43 +
 docs/manage-v2/reports/M4.2-report-AR.md           |   38 +
 docs/manage-v2/reports/M4.3-evidence.md            |   45 +
 docs/manage-v2/reports/M4.3-report-AR.md           |   38 +
 docs/manage-v2/reports/M4.4-evidence.md            |   44 +
 docs/manage-v2/reports/M4.4-report-AR.md           |   36 +
 docs/manage-v2/reports/M4.5-evidence.md            |   42 +
 docs/manage-v2/reports/M4.5-report-AR.md           |   38 +
 docs/manage-v2/reports/M5.1-evidence.md            |   63 +
 docs/manage-v2/reports/M5.1-report-AR.md           |   41 +
 docs/manage-v2/reports/M5.10-report-AR.md          |    5 +
 docs/manage-v2/reports/M5.11-report-AR.md          |    5 +
 docs/manage-v2/reports/M5.2-evidence.md            |   40 +
 docs/manage-v2/reports/M5.2-report-AR.md           |   49 +
 docs/manage-v2/reports/M5.3-evidence.md            |   66 +
 docs/manage-v2/reports/M5.3-report-AR.md           |   52 +
 docs/manage-v2/reports/M5.4-evidence.md            |   72 +
 docs/manage-v2/reports/M5.4-report-AR.md           |   52 +
 docs/manage-v2/reports/M5.5-evidence.md            |   51 +
 docs/manage-v2/reports/M5.5-report-AR.md           |   45 +
 docs/manage-v2/reports/M5.6-evidence.md            |   46 +
 docs/manage-v2/reports/M5.6-report-AR.md           |   47 +
 docs/manage-v2/reports/M5.7-evidence.md            |   33 +
 docs/manage-v2/reports/M5.7-report-AR.md           |   18 +
 docs/manage-v2/reports/M5.8-evidence.md            |   87 +
 docs/manage-v2/reports/M5.8-report-AR.md           |   23 +
 docs/manage-v2/reports/M5.9-evidence.md            |   74 +
 docs/manage-v2/reports/M5.9-report-AR.md           |   24 +
 docs/manage-v2/reports/M6.1-evidence.md            |   77 +
 docs/manage-v2/reports/M6.1-report-AR.md           |   25 +
 docs/manage-v2/reports/M6.3-evidence.md            |   35 +
 docs/manage-v2/reports/M6.3-report-AR.md           |   11 +
 docs/manage-v2/reports/M6.4-evidence.md            |   24 +
 docs/manage-v2/reports/M6.5-evidence.md            |  110 +
 docs/manage-v2/reports/M6.5-report-AR.md           |   41 +
 docs/manage-v2/reports/M7.1-evidence.md            |   36 +
 docs/manage-v2/reports/M7.2-evidence.md            |   47 +
 docs/manage-v2/reports/M7.3-evidence.md            |   26 +
 docs/manage-v2/reports/M7.4-evidence.md            |   30 +
 docs/manage-v2/reports/M7.5-evidence.md            |   38 +
 docs/manage-v2/reports/PHASE-2-report-AR.md        |   82 +
 docs/manage-v2/reports/PHASE-3-report-AR.md        |   94 +
 docs/manage-v2/reports/PHASE-4-report-AR.md        |   82 +
 docs/manage-v2/reports/PHASE-5-report-AR.md        |   93 +
 docs/manage-v2/reports/PHASE-6-report-AR.md        |  115 +
 .../reports/PHASE-7-READINESS-REPORT-AR.md         |  102 +
 docs/manage-v2/reports/POST-EXECUTION-AUDIT.md     |  124 +
 docs/manage-v2/reports/README.md                   |    4 +
 docs/manage-v2/reports/TEXT-CATALOG-AUDIT-AR.md    |   31 +
 docs/manage-v2/reports/WAVE-A-evidence.md          |  160 +
 docs/manage-v2/reports/WAVE-A-report-AR.md         |  113 +
 docs/manage-v2/reports/WAVE-B-evidence.md          |  336 ++
 docs/manage-v2/reports/WAVE-B-report-AR.md         |   80 +
 docs/manage-v2/reports/WAVE-C-evidence.md          |  452 ++
 docs/manage-v2/reports/WAVE-C-report-AR.md         |  200 +
 docs/manage-v2/reports/WAVE-D-evidence.md          |  253 +
 docs/manage-v2/reports/WAVE-D-report-AR.md         |  104 +
 docs/manage-v2/reports/WAVE-E-evidence.md          |  107 +
 docs/manage-v2/reports/WAVE-E-report-AR.md         |   68 +
 docs/manage-v2/reports/WAVE-G-evidence.md          |   58 +
 docs/manage-v2/reports/WAVE-G-report-AR.md         |   69 +
 docs/manage-v2/reports/WAVE-H-evidence.md          |   61 +
 docs/manage-v2/reports/WAVE-H-report-AR.md         |   66 +
 docs/manage-v2/reports/WAVE-J-evidence.md          |   38 +
 docs/manage-v2/reports/WAVE-J-report-AR.md         |   50 +
 docs/manage-v2/review-checklists/phase-2-review.md |   90 +
 docs/manage-v2/reviews/WAVE-A-review-AR.md         |   44 +
 docs/manage-v2/tasks/phase-1-prompt-EN.md          |  772 +++
 docs/manage-v2/tasks/phase-2-prompt-EN.md          |  332 ++
 docs/manage-v2/tasks/phase-3-prompt-EN.md          |   46 +
 docs/manage-v2/tasks/phase-4-prompt-EN.md          |   40 +
 docs/manage-v2/tasks/phase-5-prompt-EN.md          |   46 +
 docs/manage-v2/tasks/phase-6-prompt-EN.md          |  151 +
 docs/manage-v2/tasks/phase-7-prompt-EN.md          |   61 +
 docs/operations/control/generated/ACTIVE-WORK.md   |    1 -
 docs/operations/control/generated/AGENT-BRIEF.md   |    3 +-
 .../control/generated/MASTER-TRACKER.csv           |   35 +-
 .../operations/control/generated/MASTER-TRACKER.md |    3 +-
 .../control/generated/MASTER-TRACKER.xlsx          |  Bin 110383 -> 134268 bytes
 .../generated/MASTER-TRACKER.xlsx.meta.json        |    8 +-
 docs/operations/control/items/ARCH-005.json        |   10 +-
 docs/operations/control/items/ARCH-007.json        |  512 +-
 docs/operations/control/items/ARCH-013.json        |   10 +-
 docs/operations/control/items/DOC-008.json         |  305 +-
 docs/operations/control/items/DOC-016.json         |  309 +-
 docs/operations/control/items/DOC-017.json         |  262 +-
 docs/operations/control/items/DOC-018.json         |  233 +-
 docs/operations/control/items/DOC-019.json         |  245 +-
 docs/operations/control/items/DOC-020.json         |  316 +-
 docs/operations/control/items/DOC-024.json         |  293 +-
 docs/operations/control/items/DOC-026.json         |  241 +-
 docs/operations/control/items/DOC-027.json         |  215 +-
 docs/operations/control/items/DOC-044.json         |  143 -
 docs/operations/control/items/OPS-003.json         |  233 +-
 docs/operations/control/items/REM-001.json         |  223 +-
 docs/operations/control/items/REM-002.json         |  255 +-
 docs/operations/control/items/REM-003.json         |  216 +-
 docs/operations/control/items/TEST-001.json        |  183 +-
 docs/operations/control/workstreams/WS-254.json    |   81 -
 docs/quality/persistent-entity-touchpoints.json    |  642 +--
 knip.json                                          |   47 +
 package.json                                       |    6 +-
 pnpm-lock.yaml                                     |  573 ++-
 scripts/application-door-surfaces-baseline.json    |  727 +--
 scripts/application-house-edges-census.json        |  754 +--
 scripts/check-a11y-dialog-surfaces.mjs             |   61 +-
 scripts/check-a11y-dialog-surfaces.test.mjs        |   21 +-
 scripts/check-acceptance-value-anchors.mjs         |  315 +-
 scripts/check-acceptance-value-anchors.test.mjs    |  399 +-
 scripts/check-application-ambient-time.mjs         |   50 +-
 scripts/check-application-ambient-time.test.mjs    |   26 +-
 scripts/check-application-door-surfaces.test.mjs   |   16 +-
 scripts/check-application-readwrite.mjs            |  193 +-
 scripts/check-application-readwrite.test.mjs       |   86 +-
 scripts/check-date-arithmetic-ownership.mjs        |   16 +-
 scripts/check-date-arithmetic-ownership.test.mjs   |    7 +-
 scripts/check-deleted-imports.mjs                  |  190 +
 scripts/check-deleted-imports.test.mjs             |  165 +
 scripts/check-diagnostics-storage.test.mjs         |    5 +-
 scripts/check-doc-index-coverage.mjs               |    6 +-
 scripts/check-entity-touchpoints.mjs               |    5 +-
 scripts/check-file-size-ratchet.test.mjs           |   10 +-
 scripts/check-label-vocabulary.mjs                 |   98 +-
 scripts/check-label-vocabulary.test.mjs            |   15 +-
 scripts/check-layer-boundaries.test.mjs            |   26 +-
 scripts/check-lint-warning-baseline.mjs            |   12 +-
 scripts/check-lint-warning-baseline.test.mjs       |   37 +-
 scripts/check-manage-literal-text.mjs              |  145 +
 scripts/check-manage-literal-text.test.mjs         |   97 +
 scripts/check-module-boundaries.mjs                |  310 +-
 scripts/check-module-boundaries.test.mjs           |  203 +-
 scripts/check-money-minor-casts.mjs                |   17 +-
 scripts/check-money-minor-casts.test.mjs           |   64 +-
 scripts/check-runtime-cycles.test.mjs              |    6 +-
 scripts/check-storage-listener-guards.mjs          |    7 +-
 scripts/check-storage-listener-guards.test.mjs     |    8 +-
 scripts/file-size-ratchet-baseline.json            | 1332 +----
 scripts/file-size-ratchet-reanchors.json           | 1541 +++++-
 scripts/generate-test-map.test.mjs                 |   55 +-
 .../braces-elimination.parity.test.mjs             |   14 +-
 .../fixtures/stylelint-runs.json                   | 2602 +++++-----
 .../text-density-count.characterization.test.mjs   |   24 +-
 scripts/text_density_policy.py                     |   63 +-
 scripts/ui-application-import-baseline.json        |   52 +-
 src/domain/actual-time/index.ts                    |    2 -
 src/domain/actual-time/policies.ts                 |   92 -
 src/domain/actual-time/types.ts                    |   31 -
 src/domain/asset/index.ts                          |    2 -
 src/domain/asset/policies.ts                       |  466 --
 src/domain/asset/types.ts                          |  159 -
 src/domain/budget/index.ts                         |    2 -
 src/domain/budget/policies.ts                      |  278 -
 src/domain/budget/types.ts                         |  118 -
 src/domain/cash-continuity/index.ts                |    4 -
 src/domain/cash-continuity/observationPolicy.ts    |   70 -
 src/domain/cash-continuity/policies.ts             |  140 -
 src/domain/cash-continuity/types.ts                |  132 -
 src/domain/catalog/index.ts                        |    2 -
 src/domain/catalog/policies.ts                     |  225 -
 src/domain/catalog/types.ts                        |  156 -
 src/domain/costing/costSnapshot.ts                 |  238 +
 src/domain/costing/index.ts                        |   20 +
 src/domain/costing/types.ts                        |   76 +
 src/domain/craft-order/deliveryAttribution.ts      |   29 -
 src/domain/craft-order/deliveryContribution.ts     |   53 -
 src/domain/craft-order/deliveryTermsValidation.ts  |  118 -
 src/domain/craft-order/depositDerivations.ts       |   42 -
 src/domain/craft-order/index.ts                    |   64 -
 src/domain/craft-order/policies.ts                 | 1571 ------
 src/domain/craft-order/settlementInvariant.ts      |  102 -
 src/domain/craft-order/types.ts                    |  332 --
 src/domain/direct-sale/index.ts                    |    3 -
 src/domain/direct-sale/movements.ts                |  204 -
 src/domain/direct-sale/policies.test.ts            |  304 --
 src/domain/direct-sale/policies.ts                 |  381 --
 src/domain/direct-sale/s11SaleSlice.test.ts        |  562 ---
 src/domain/direct-sale/types.ts                    |  192 -
 src/domain/financial-analysis/index.ts             |    3 -
 .../financial-analysis/operatingBreakEven.ts       |  153 -
 src/domain/financial-analysis/policies.ts          |  980 ----
 src/domain/financial-analysis/types.ts             |  203 -
 src/domain/financial-event/index.ts                |   11 -
 src/domain/financial-event/policies.ts             |  557 ---
 src/domain/financial-event/types.ts                |  159 -
 src/domain/inventory-material/index.ts             |    2 -
 src/domain/inventory-material/policies.ts          |  351 --
 src/domain/inventory-material/types.ts             |  138 -
 src/domain/loan/index.ts                           |    2 -
 src/domain/loan/policies.ts                        |  157 -
 src/domain/loan/types.ts                           |   67 -
 src/domain/manage/config.ts                        |   42 +
 src/domain/manage/figures/index.ts                 |  201 +
 src/domain/manage/index.ts                         |  222 +
 src/domain/manage/invariants/aggregate.ts          |  152 +
 src/domain/manage/invariants/assertCore.ts         |   30 +
 src/domain/manage/invariants/index.ts              |   23 +
 src/domain/manage/invariants/stateChecks.ts        |  238 +
 src/domain/manage/invariants/structureChecks.ts    |  323 ++
 src/domain/manage/invariants/transitionChecks.ts   |  252 +
 src/domain/manage/invariants/types.ts              |  128 +
 src/domain/manage/ledger/accounts.ts               |   85 +
 src/domain/manage/ledger/balanceRule.ts            |   48 +
 src/domain/manage/ledger/buildCompoundEntry.ts     |  179 +
 src/domain/manage/ledger/buildEntry.ts             |  274 +
 src/domain/manage/ledger/buildReversalEntry.ts     |   54 +
 src/domain/manage/ledger/buildSupport.ts           |   30 +
 src/domain/manage/ledger/index.ts                  |   34 +
 src/domain/manage/ledger/registry.ts               |  241 +
 src/domain/manage/ledger/types.ts                  |  239 +
 src/domain/manage/ledger/validateEntry.ts          |  160 +
 src/domain/manage/money/fils.ts                    |  156 +
 src/domain/manage/money/index.ts                   |   17 +
 src/domain/manage/money/types.ts                   |   18 +
 src/domain/manage/operations/addBox.ts             |   87 +
 src/domain/manage/operations/addPriorBalance.ts    |   75 +
 src/domain/manage/operations/allocation.ts         |  207 +
 src/domain/manage/operations/cancelOperation.ts    |  217 +
 src/domain/manage/operations/cancelSale.ts         |  230 +
 src/domain/manage/operations/collect.ts            |  368 ++
 src/domain/manage/operations/correct.ts            |  449 ++
 src/domain/manage/operations/deliver.ts            |  348 ++
 src/domain/manage/operations/expense.ts            |  313 ++
 src/domain/manage/operations/mergeBoxes.ts         |  168 +
 src/domain/manage/operations/ownerMoney.ts         |  274 +
 src/domain/manage/operations/pay.ts                |  238 +
 src/domain/manage/operations/prepayment.ts         |  102 +
 src/domain/manage/operations/priceCorrection.ts    |  260 +
 src/domain/manage/operations/reconcile.ts          |  403 ++
 src/domain/manage/operations/saleCreate.ts         |  375 ++
 src/domain/manage/operations/saleDeliveryCost.ts   |  123 +
 src/domain/manage/operations/saleReturn.ts         |  236 +
 src/domain/manage/operations/setup.ts              |  149 +
 src/domain/manage/operations/splitBoxes.ts         |  152 +
 src/domain/manage/operations/support.ts            |  304 ++
 src/domain/manage/operations/transfer.ts           |  117 +
 src/domain/manage/operations/undoDelivery.ts       |  312 ++
 src/domain/manage/operations/writeOff.ts           |  124 +
 src/domain/manage/products.ts                      |  199 +
 src/domain/manage/saleDraft.ts                     |   64 +
 src/domain/owner-entitlement/index.ts              |   19 -
 src/domain/owner-entitlement/policies.ts           |  942 ----
 src/domain/owner-entitlement/types.ts              |  162 -
 src/domain/party/index.ts                          |    2 -
 src/domain/party/policies.test.ts                  |  112 -
 src/domain/party/policies.ts                       |   75 -
 src/domain/party/types.ts                          |   55 -
 src/domain/planning/policies.ts                    |    4 +-
 src/domain/planning/types.ts                       |    4 +-
 src/domain/received-loan/index.ts                  |    2 -
 src/domain/received-loan/policies.ts               |  204 -
 src/domain/received-loan/types.ts                  |   84 -
 src/domain/recurring-expense/index.ts              |    2 -
 src/domain/recurring-expense/policies.ts           |  647 ---
 src/domain/recurring-expense/types.ts              |  199 -
 src/domain/recurring-margin/index.ts               |    2 -
 src/domain/recurring-margin/policies.ts            |  410 --
 src/domain/recurring-margin/types.ts               |   98 -
 src/domain/supplier-purchase/index.ts              |    5 -
 src/domain/supplier-purchase/policies.ts           |  455 --
 src/domain/supplier-purchase/previewDerivations.ts |   27 -
 src/domain/supplier-purchase/types.ts              |  162 -
 tests/domain/actual-time.test.ts                   |  135 -
 tests/domain/amanah-loss.test.ts                   |  107 -
 tests/domain/asset.test.ts                         |  234 -
 tests/domain/assetResidual.test.ts                 |  252 -
 tests/domain/budget.test.ts                        |  381 --
 tests/domain/cash-continuity.test.ts               |  250 -
 tests/domain/catalog.test.ts                       |  164 -
 tests/domain/complex-six.characterization.test.ts  | 1069 ----
 tests/domain/costing.test.ts                       |   62 +
 tests/domain/craft-order-corrections.test.ts       |  390 --
 tests/domain/craft-order-d031.test.ts              |  236 -
 tests/domain/craft-order-d15-settlement.test.ts    |  527 --
 tests/domain/craft-order-delivery-terms.test.ts    |  449 --
 .../domain/craft-order-deposit-derivations.test.ts |  204 -
 tests/domain/craft-order-g3.test.ts                |  287 --
 tests/domain/craft-order-groups.test.ts            |  189 -
 tests/domain/craft-order-review-lock.test.ts       |  213 -
 tests/domain/craft-order.test.ts                   | 1209 -----
 ...aftOrderPolicyCharacterization.mutation.test.ts |  323 --
 tests/domain/expense-category-label.test.ts        |  149 -
 tests/domain/financial-analysis.test.ts            |  417 --
 tests/domain/financial-event.test.ts               |  703 ---
 tests/domain/inventory-material.test.ts            |  493 --
 tests/domain/loan.test.ts                          |  146 -
 ...DateValidityBoundaries.characterization.test.ts |  131 -
 tests/domain/moneyMessageCharacterization.test.ts  |  335 --
 tests/domain/operatingBreakEven.test.ts            |  439 --
 tests/domain/planning-independence.test.ts         |   30 +
 tests/domain/public-surface.test.ts                |  466 --
 tests/domain/raw-source-imports.d.ts               |   16 +
 tests/domain/receivedLoan.test.ts                  |  175 -
 tests/domain/recurring-expense.test.ts             |  528 --
 tests/domain/recurring-margin.test.ts              |  240 -
 .../rounding-boundaries.characterization.test.ts   |  120 -
 tests/domain/shared.test.ts                        |  150 +-
 tests/domain/supplier-purchase-corrections.test.ts |  278 -
 .../supplier-purchase-preview-derivations.test.ts  |  140 -
 .../domain/waste-context.characterization.test.ts  |  112 -
 tests/manage/invariants.test.ts                    | 1114 +++++
 tests/manage/ledger.test.ts                        | 1453 ++++++
 tests/manage/money.test.ts                         |  237 +
 tests/manage/specVersion.test.ts                   |   27 +
 tests/owner-entitlement.test.ts                    |  447 --
 1302 files changed, 83912 insertions(+), 228824 deletions(-)
```


### E4 — الإعدادات والملف الشخصي: الـ diff الكامل مع main والتحقق سطرًا-سطرًا

**الأمر:** `git diff origin/main..HEAD -- apps/prototype-web/client/src/pages/Settings.tsx apps/prototype-web/client/src/pages/Profile.tsx`

**الحجم الحرفي:** `Profile.tsx | 99 ++---` (69+ / 30− تقريبًا) و`Settings.tsx | 283 ++------` (المجموع: 69 insertions / 313 deletions). الـ diff الكامل لكل من الملفين معروض حرفيًا في كتلة الكود الملحقة بهذا البند (E4-ب) — والتحليل سطرًا-سطرًا هنا:

**Profile.tsx — كل المحذوف:**

| الأسطر المحذوفة (بالـ diff) | ما هي | تابعة للمانج القديم؟ |
|---|---|---|
| `walletCount` و`firstWalletName` و`unknownOpeningCount` من نوع حالة المشروع (المشروع `project:`) | حقول حقائق المحافظ من خدمة استمرارية النقد | ✅ نعم — مجال cash-continuity المحذوف (M6.1) |
| `cashContinuity` من تفكيك `usePrototypeServices` + `cashContinuity.overview()` من `Promise.all` | استدعاء الخدمة المحذوفة | ✅ نعم — نفس المجال |
| كتلتا العرض `<dt>المحفظة</dt>` و`<dt>حالة الرصيد الافتتاحي</dt>` ببطاقات «ما يقدّمه مشروعك» | عرض حقائق المحافظ المحذوفة | ✅ نعم — عرض بيانات الخدمة المحذوفة |

**ما لم يُمس أبدًا في Profile.tsx:** قسم العملة واللغة («الدينار الأردني · العربية · من اليمين لليسار» — باقٍ)، «آخر نسخة احتياطية متحققة» (باقٍ)، الهوية (ownerId/الاسم/البريد — باقية)، تعديل الاسم (باقٍ)، **ولا يوجد في الـ diff كله أي سطر يمس تسجيل الخروج أو حذف الحساب أو أي شيء على مستوى التطبيق** (الأمر `grep -iE "تسجيل الخروج|signout|sign-out|logout|حذف الحساب|delete.*account|account.*delete"` على الـ diff الكامل = **صفر إصابات** — خرج فارغًا).

**Settings.tsx — كل المحذوف (283 سطرًا):**

| الكتلة المحذوفة | ما هي | تابعة للمانج القديم؟ |
|---|---|---|
| قسم «فحص البيانات» كاملًا: المجموعة `check` + `SettingsDataCheckSection` + `runIntegrityCheckAfterReplacement` (بناء `IntegrityCheckService`/`StatementService` فوق المخزن وprojectFinance وcashContinuity) + حالة `restoreCheck` + `postReplacementCheckNote` + `openDataCheck` | فحص سلامة السجلات المالية القديمة | ✅ نعم — خدمتا finance/cash-continuity المحذوفتان |
| الإدخال الافتتاحي الموجّه كاملًا: `chooseGuidedOpeningImport` + `confirmGuidedOpeningImport` + `performGuidedOpeningImport` + `guidedPreview` + `GuidedOpeningImportPreview` + `guidedCardRef`/`guidedInputRef` + وصلة `?focus=guided-import` | استيراد الموقف الافتتاحي لمانج-في₁ | ✅ نعم — عائلة النقل المانية المحذوفة |
| قسم «قدرات المشروع» `SettingsCapabilitiesSection` (بتبعياته agreements وinventory وsupplierPurchases وcatalog) | إيقاف قدرات مانج-في₁ | ✅ نعم — كلها بيوت محذوفة |
| من سياق الخدمات: `actualTime` و`agreements` و`inventory` و`supplierPurchases` و`catalog` و`projectFinance` و`cashContinuity` و`guidedOpeningImport` | الخدمات المحذوفة | ✅ نعم |
| أيقونات lucide الثمانية غير المستعملة بعد الحذف (Activity وBellRing وCircleDollarSign وDownload وFileCheck2 وHammer وMoonStar وRotateCcw وSave وShield وUpload) | تنظيف الاستيرادات بعد الحذف | ✅ نعم (تبعية) |
| `actualTime.readOperatingMode()`/`saveOperatingMode` → `readOperatingMode(store)`/`saveOperatingMode(store,…)` من بيت التفضيلات | **نقل لا حذف** — بيت «طريقة العمل» انتقل مع مجال الوقت الفعلي المحذوف إلى `application/preferences/operatingMode` فوق مخزن التفضيلات المحفوظ | ✅ نعم (M6.1 — نفس السلوك حرفيًا: قراءة عند التركيب وحفظ عند الزر) |
| `setGuidedAttention` → `setDataSectionOpen` (ثلاثة مواضع) | تبسيط فتح طبقة البيانات بعد إزالة البطاقة الموجّهة | ✅ نعم (تبعية) |

**ما لم يُمس أبدًا في Settings.tsx:** تصدير البيانات (downloadRestoreBackup) والاستعادة الكاملة (confirmImport/startRollbackRestore/rollbackStatus) وبوابة حجم ملف الاستعادة (`isWithinImportFileBytes`) وحماية البيانات (`SettingsDataProtectionSection`) وتذكير النسخة الاحتياطية والمظهر (المظهر/الثيم) والوضع التشغيلي (نُقل لا حُذف) وتقرير التشخيص (`copyDiagnosticReport`) و«ابدأ من جديد» (startOver — بقيت بسلوكها) والاسم (قسم بيانات المشروع) — **وصفر إصابات لأي كلمة خروج/حذف حساب** (نفس أمر الـ grep أعلاه على الـ diff = فارغ).

**التحقق المستقل لسطوح التطبيق:** أسطح تسجيل الخروج/الجلسات الحية كلها خالية من إيداعات الفرع: `git log 5a9064e..HEAD -- <ملف>` = **صفر إيداعات** لكلٍ من `app/NetworkSessionContext.tsx` و`app/useNetworkSession.ts` و`application/network/sessionService.ts` و`components/profile/DeviceSessionsSection.tsx`؛ والملف الوحيد المعدل بالجوار (`application/network/index.ts`) تغييره حصري: إزالة تصدير قراءات سجلات مانج القديمة (M6.5 — لا علاقة له بالجلسات).


**E4-ب — الـ diff الكامل الحرفي لـ`Profile.tsx` مع `origin/main`:**

```diff
diff --git a/apps/prototype-web/client/src/pages/Profile.tsx b/apps/prototype-web/client/src/pages/Profile.tsx
index c0527c2e..79ef6d74 100644
--- a/apps/prototype-web/client/src/pages/Profile.tsx
+++ b/apps/prototype-web/client/src/pages/Profile.tsx
@@ -31,9 +31,6 @@ type ProfileState =
       owner: { ownerId: string; displayName: string | null; email: string | null };
       project: {
         activityName: string;
-        walletCount: number;
-        firstWalletName: string | null;
-        unknownOpeningCount: number;
         lastVerifiedExportAt: string | null;
       };
     };
@@ -44,8 +41,10 @@ export default function Profile() {
   const [location, navigate] = useLocation();
   const search = useSearch();
   const returnPath = useReturnPath();
-  const { ownerProfile, profiles, cashContinuity, preferences, dataVersion, notifyDataChanged } =
-    usePrototypeServices();
+  /* M6.1 (المرحلة ٦ — جرد الحذف): خدمة استمرارية النقد حُذفت مع مجالها —
+   * حقائق المحافظ والرصيد الافتتاحي زالت من ملف المشروع (لا نقد محلي بعد
+   * اليوم؛ مال مانج متصل أو لا شيء). */
+  const { ownerProfile, profiles, preferences, dataVersion, notifyDataChanged } = usePrototypeServices();
   /* EX-D22: قراءة حالة الحساب المشترك (لا كتابة ولا ربط بيانات محلية). */
   const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
   const [state, setState] = useState<ProfileState>({ phase: "loading" });
@@ -65,49 +64,39 @@ export default function Profile() {
 
   useEffect(() => {
     let active = true;
-    Promise.all([
-      ownerProfile.ensureLocal(),
-      profiles.load(),
-      cashContinuity.overview(),
-      preferences.readLastVerifiedExport(),
-    ]).then(([owner, profile, cash, exportInfo]) => {
-      if (!active) return;
-      if (!owner.ok) {
-        setState({ phase: "error", message: owner.message });
-        return;
-      }
-      if (!profile.ok) {
-        setState({ phase: "error", message: profile.message });
-        return;
-      }
-      if (!cash.ok) {
-        setState({ phase: "error", message: cash.message });
-        return;
-      }
-      if (!exportInfo.ok) {
-        setState({ phase: "error", message: exportInfo.message });
-        return;
-      }
-      setState({
-        phase: "ready",
-        owner: {
-          ownerId: owner.value?.ownerId ?? "—",
-          displayName: owner.value?.displayName ?? null,
-          email: owner.value?.email ?? null,
-        },
-        project: {
-          activityName: profile.value?.activityName ?? "",
-          walletCount: cash.value.wallets.length,
-          firstWalletName: cash.value.wallets[0]?.name ?? null,
-          unknownOpeningCount: cash.value.unknownOpeningCount,
-          lastVerifiedExportAt: exportInfo.exportedAt,
-        },
-      });
-    });
+    Promise.all([ownerProfile.ensureLocal(), profiles.load(), preferences.readLastVerifiedExport()]).then(
+      ([owner, profile, exportInfo]) => {
+        if (!active) return;
+        if (!owner.ok) {
+          setState({ phase: "error", message: owner.message });
+          return;
+        }
+        if (!profile.ok) {
+          setState({ phase: "error", message: profile.message });
+          return;
+        }
+        if (!exportInfo.ok) {
+          setState({ phase: "error", message: exportInfo.message });
+          return;
+        }
+        setState({
+          phase: "ready",
+          owner: {
+            ownerId: owner.value?.ownerId ?? "—",
+            displayName: owner.value?.displayName ?? null,
+            email: owner.value?.email ?? null,
+          },
+          project: {
+            activityName: profile.value?.activityName ?? "",
+            lastVerifiedExportAt: exportInfo.exportedAt,
+          },
+        });
+      },
+    );
     return () => {
       active = false;
     };
-  }, [ownerProfile, profiles, cashContinuity, preferences, dataVersion]);
+  }, [ownerProfile, profiles, preferences, dataVersion]);
 
   const isDirty =
     isEditing &&
@@ -366,26 +355,6 @@ export default function Profile() {
               <dt>العملة واللغة</dt>
               <dd>الدينار الأردني · العربية · من اليمين لليسار</dd>
             </div>
-            <div>
-              <dt>المحفظة</dt>
-              <dd>
-                {project.walletCount === 0
-                  ? "لم تُسجَّل محفظة بعد"
-                  : project.walletCount === 1
-                    ? project.firstWalletName
-                    : `${project.walletCount} محافظ مسجلة`}
-              </dd>
-            </div>
-            <div>
-              <dt>حالة الرصيد الافتتاحي</dt>
-              <dd>
-                {project.walletCount === 0
-                  ? "غير مسجل"
-                  : project.unknownOpeningCount > 0
-                    ? "غير محدد بعد — رصيد لم يُوثَّق"
-                    : "محدد"}
-              </dd>
-            </div>
             <div>
               <dt>آخر نسخة احتياطية متحققة</dt>
               <dd>
```

**E4-ج — الـ diff الكامل الحرفي لـ`Settings.tsx` مع `origin/main`:**

```diff
diff --git a/apps/prototype-web/client/src/pages/Settings.tsx b/apps/prototype-web/client/src/pages/Settings.tsx
index ca06c0d6..4aca7680 100644
--- a/apps/prototype-web/client/src/pages/Settings.tsx
+++ b/apps/prototype-web/client/src/pages/Settings.tsx
@@ -1,30 +1,18 @@
-import {
-  Activity,
-  ArrowRight,
-  BellRing,
-  ChevronLeft,
-  CircleDollarSign,
-  CircleUserRound,
-  Download,
-  FileCheck2,
-  Hammer,
-  MoonStar,
-  RotateCcw,
-  Save,
-  Shield,
-  SlidersHorizontal,
-  Upload,
-  WalletCards,
-} from "lucide-react";
+import { ArrowRight, ChevronLeft, CircleUserRound, SlidersHorizontal, WalletCards } from "lucide-react";
 import { type ChangeEvent, useEffect, useRef, useState } from "react";
-import { useLocation, useSearch } from "wouter";
+import { useLocation } from "wouter";
 import { useReturnPath } from "@/app/useReturnNavigation";
 import { withReturnTo } from "@/app/navigationContract";
 import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
 import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
-import type { OperatingModeValue } from "@/application/time";
+/* M6.1 (المرحلة ٦ — جرد الحذف): بيت «طريقة العمل» انتقل مع مجال الوقت
+ * الفعلي المحذوف إلى application/preferences/operatingMode فوق مخزن
+ * التفضيلات المحفوظ — نفس سلوك القراءة والحفظ حرفيًا. */
+import {
+  readOperatingMode,
+  saveOperatingMode as saveOperatingModeInPreferencesHouse,
+} from "@/application/preferences/operatingMode";
 import type { BoundRestoreIntent, TransferSummary } from "@/application/transfers";
-import type { GuidedOpeningImportPreview } from "@/application/transfers";
 /* S17 (DOC-026 / UNIT-044 — SDF-048): بوابة حجم ملف الاستعادة قبل قراءته —
  * من باب النقل العام (نفس البيت المملوك للعقد). */
 import { IMPORT_FILE_BYTES_LIMIT_MESSAGE, isWithinImportFileBytes } from "@/application/transfers";
@@ -36,16 +24,12 @@ import type { OperatingWorkMode } from "@/storage/local/types";
 import { localDiagnostics } from "@/application/diagnostics";
 
 import { SettingsDataProtectionSection } from "@/components/settings/SettingsDataProtectionSection";
-/* S17 (DOC-026 / UNIT-033): قسم «فحص البيانات» — صيانة قراءة فقط داخل
- * الإعدادات؛ نفس خدمة الفحص الواحدة (لا خدمة ثانية). */
-import { SettingsDataCheckSection } from "@/components/settings/SettingsDataCheckSection";
 import {
   SettingsOperatingModeSection,
   modeOptions,
   type OperatingModeState,
 } from "@/components/settings/SettingsOperatingModeSection";
 import { SettingsAppearanceSection } from "@/components/settings/SettingsAppearanceSection";
-import { SettingsCapabilitiesSection } from "@/components/settings/SettingsCapabilitiesSection";
 /* S03 (UNIT-038/UNIT-039): قسما «ما يقدّمه مشروعك» (تفضيل العرض من مصدره
  * الواحد) و«بيانات المشروع» (محرر الاسم المحروس داخل الإعدادات بعد قرار
  * دمج 038/039). */
@@ -62,39 +46,13 @@ import type { OfferingPreference } from "@/application/preferences";
 
 import { Button, type FeedbackKind } from "@/components/primitives";
 
-/* UXR-06 (F-011): فهرس المجموعات — وصول لا فئات تخزين؛ أربع مجموعات
- * تغطي كل إعداد قائم (المشروع/الاستخدام والقدرات/البيانات والنسخ
- * الاحتياطي/فحص البيانات) بلا فئة فارغة. */
-type SettingsGroupKey = "project" | "usage" | "data" | "check";
-/* UXR-08 (تصحيح كثافة داخل الحد المحروس): صياغة حكم فحص السلامة بعد
- * الاستبدال من prefix الحدث + لواحق الحالات المشتركة — النص المعروض
- * مطابق حرفيًّا لما كان يُركَّب يدويًّا في ثمانية نصوص كاملة؛ ثلاث لواحق
- * (ملاحظات/تعذّر/خلل) واحدة للمسارين، ولاحقا «سليم» يختلفان بكلمة
- * واحدة (المستعادة/المُدخلة) تبقى صريحين. لا تغيير أي معنى أو رسالة. */
-type ReplacementCheckOverall = "PASS" | "WARN" | "UNAVAILABLE" | "FAIL";
-function postReplacementCheckNote(
-  prefix: string,
-  overall: ReplacementCheckOverall,
-  healthyNumbersWord: string,
-): string {
-  switch (overall) {
-    case "PASS":
-      return `${prefix} سليم — الأرقام ${healthyNumbersWord} متسقة مع قواعدها (الاتساق لا الجدوى).`;
-    case "WARN":
-      return `${prefix} توجد ملاحظات للمراجعة — افتح فحص السلامة للتفاصيل.`;
-    case "UNAVAILABLE":
-      return `${prefix} تعذّرت قراءة بعض الفحوص — أعد تشغيل الفحص من أدواته.`;
-    default:
-      return `${prefix} يوجد خلل يحتاج تصحيحًا موثقًا — افتح فحص السلامة للتفاصيل.`;
-  }
-}
-/* UXR-08 (UXR-06 F-011 — تصحيح كثافة داخل الحد المحروس): وصف الصف يبقى فقط
- * حيث يضيف معلومة لا يقولها العنوان ولا محتوى المجموعة — «فحص البيانات»
- * يبقى بوصفه لأنه الإفصاح الوحيد في السكون عن «بلا إصلاح تلقائي» (جسم
- * القسم داخل <details> لا يُعد في السياسة)، بينما أوصاف المجموعات الثلاث
- * كانت تكرر أسماء صفوفها فحسب (SOP-03: لا شرح مكرر) وحصر الإعدادات فوق
- * سقفه المحروس 75. لا تغيير أسماء المجموعات التعاقدية ولا أي محتوى داخل
- * المجموعات ولا أي معنى. */
+/* M6.1 (المرحلة ٦): قسما «فحص البيانات» و«القدرات» أُزيلا مع مانج
+ * المالية القديمة (جرد الحذف) — الفهرس ثلاث مجموعات الآن.
+ *
+ * UXR-06 (F-011): فهرس المجموعات — وصول لا فئات تخزين؛ ثلاث مجموعات
+ * تغطي كل إعداد قائم (المشروع/الاستخدام/البيانات والنسخ الاحتياطي)
+ * بلا فئة فارغة. */
+type SettingsGroupKey = "project" | "usage" | "data";
 const SETTINGS_GROUPS: ReadonlyArray<{
   key: SettingsGroupKey;
   title: string;
@@ -109,7 +67,7 @@ const SETTINGS_GROUPS: ReadonlyArray<{
   },
   {
     key: "usage",
-    title: "الاستخدام والقدرات",
+    title: "الاستخدام",
     description: null,
     icon: SlidersHorizontal,
   },
@@ -119,12 +77,6 @@ const SETTINGS_GROUPS: ReadonlyArray<{
     description: null,
     icon: WalletCards,
   },
-  {
-    key: "check",
-    title: "فحص البيانات",
-    description: "قراءة صادقة لسلامة السجلات — بلا إصلاح تلقائي.",
-    icon: FileCheck2,
-  },
 ];
 
 export default function SettingsPage() {
@@ -132,26 +84,8 @@ export default function SettingsPage() {
   const [, navigate] = useLocation();
   /* S1-13: زر رجوع موحد — الأساس بديل قانوني، و?from (من صفحة الأساس) يُحترم. */
   const returnPath = useReturnPath();
-  const search = useSearch();
-  const {
-    actualTime,
-    transfers,
-    guidedOpeningImport,
-    preferences,
-    profiles,
-    agreements,
-    inventory,
-    supplierPurchases,
-    catalog,
-    dataVersion,
-    notifyDataChanged,
-    /* أمر استئناف S14 (2026-11-03 — A3): مالكات فحص السلامة بعد الاستبدال —
-     * الخدمة نفسها غادرت كومة الإقلاع وتُبنى عند الحاجة من سطحيها (نمط
-     * الخدمات الكسولة)، وهذان المصدران القائمان هما مدخلها الكنوني. */
-    projectFinance,
-    cashContinuity,
-    formDrafts,
-  } = usePrototypeServices();
+  const { transfers, preferences, profiles, formDrafts, dataVersion, notifyDataChanged } =
+    usePrototypeServices();
   /* S02-B (SH-04 — UNIT-042، إلغاء المالك المعتمد): بوابة الرمز حُذفت كاملة
    * — لا طلب PIN للتصدير/الاستيراد/التصفير ولا فعل معلق ينتظر رمزًا. حماية
    * البيانات مستقلة عن القفل وتبقى كما هي: المعاينة المراجعة والتأكيد
@@ -162,21 +96,6 @@ export default function SettingsPage() {
     kind: FeedbackKind;
     message: string;
   }>(null);
-  /* أمر استئناف S14 (2026-11-03 — A3): فحص السلامة بعد الاستبدال يُبنى عند
-   * الحاجة فوق المخزن الأحادي والمالكين القائمين نفسهم الذين كانت الخدمة
-   * تُبنى عليهم في السياق — لا مصدر ثانٍ ولا سلوك جديد؛ فقط لحظة البناء
-   * صارت عند أول حاجة فعلية فلا تدخل عائلة الفحوص كومة الإقلاع. */
-  async function runIntegrityCheckAfterReplacement() {
-    const finance = await import("@/application/finance");
-    const store = getPrototypeLocalStore();
-    return new finance.IntegrityCheckService(
-      store,
-      projectFinance,
-      new finance.StatementService(store, projectFinance),
-      cashContinuity,
-    ).run();
-  }
-
   async function copyDiagnosticReport() {
     setDiagnosticCopyResult(null);
     const clipboard = navigator.clipboard;
@@ -201,12 +120,6 @@ export default function SettingsPage() {
     }
   }
 
-  /* المجموعة ٥ (عقد ٣٩): حكم فحص السلامة بعد الاستعادة — يُعرض مع رابط التفاصيل. */
-  const [restoreCheck, setRestoreCheck] = useState<{
-    /* TOOL-001: «غير متاح» حالة صادقة مستقلة — الاتحاد الكامل لحالات الفحص. */
-    overall: "PASS" | "WARN" | "UNAVAILABLE" | "FAIL";
-    note: string;
-  } | null>(null);
   /* S02-A (SH-03): حالة النسخة السابقة الدائمة — من قاعدة الحماية عبر
    * readRestoreStatus لا من ذاكرة الصفحة، فتصمد بعد الإغلاق وإعادة
    * التحميل، وتحسم أي نية استبدال معلقة أولًا بصدق. */
@@ -216,35 +129,10 @@ export default function SettingsPage() {
    * «الدقة والإعدادات المالية» لا مجموعة لها عمدًا: لا وظيفة قائمة تسكنها،
    * والقائمة تمنع الفئة الفارغة (عقد SET). */
   const [activeGroup, setActiveGroup] = useState<SettingsGroupKey | null>(null);
-  const guidedCardRef = useRef<HTMLDivElement>(null);
-  /* S17 (DOC-026 / UNIT-033): قسم «فحص البيانات» — مطوي افتراضيًا (صيانة
-   * يدوية لا واجبًا يوميًا)؛ إشعار ما بعد الاستعادة يفتحه ويمرر النظر إليه. */
-  const [dataCheckOpen, setDataCheckOpen] = useState(false);
-  const dataCheckRef = useRef<HTMLDetailsElement>(null);
-  const openDataCheck = () => {
-    setDataCheckOpen(true);
-    dataCheckRef.current?.scrollIntoView({ block: "start" });
-  };
   /* Wave 4.2 — P-4.2-3 (T2): القسم الموحد «البيانات والنسخ الاحتياطي» —
-   * الطبقتان القديمتان دُمجتا في قسم واحد مفتوح افتراضيًا؛ الوصلة العميقة
-   * ?focus=guided-import وإشعارات التخزين يفتحانه ويُمرّران النظر إلى بطاقة
-   * الإدخال الافتتاحي (السلوكان القائمان محفوظان). القيمة المجهولة تُهمل. */
+   * الطبقتان القديمتان دُمجتا في قسم واحد مفتوح افتراضيًا؛ إشعارات التخزين
+   * تفتحه ليُرى أثرها (السلوك القائم محفوظ). القيمة المجهولة تُهمل. */
   const [dataSectionOpen, setDataSectionOpen] = useState(true);
-  const [guidedAttention, setGuidedAttention] = useState(() => {
-    try {
-      return new URLSearchParams(search ?? "").get("focus") === "guided-import";
-    } catch {
-      return false;
-    }
-  });
-  useEffect(() => {
-    if (guidedAttention) {
-      /* UXR-06 (F-011): الوصلة العميقة تفتح مجموعة البيانات مباشرة — السلوكان القائمان محفوظان. */
-      setActiveGroup("data");
-      setDataSectionOpen(true);
-      guidedCardRef.current?.scrollIntoView({ block: "start" });
-    }
-  }, [guidedAttention]);
   const [persistence, setPersistence] = useState<BrowserPersistenceReading | null>(null);
   /* ٥.٧: حالة النسخة المُتحققة وبوابة «ابدأ من جديد». */
   const [lastExport, setLastExport] = useState<string | null>(null);
@@ -290,9 +178,7 @@ export default function SettingsPage() {
     };
   }, [preferences, transfers, dataVersion]);
   const inputRef = useRef<HTMLInputElement>(null);
-  const guidedInputRef = useRef<HTMLInputElement>(null);
   const [preview, setPreview] = useState<BoundRestoreIntent | null>(null);
-  const [guidedPreview, setGuidedPreview] = useState<GuidedOpeningImportPreview | null>(null);
   /* S3-11: الإشعار يُعرض داخل القسم الذي أنتجه — لا في أسفل صفحة بطول ٨٤١ سطرًا. */
   const [notice, setNotice] = useState<{
     kind: FeedbackKind;
@@ -300,7 +186,7 @@ export default function SettingsPage() {
     section: "storage" | "mode";
   } | null>(null);
   /* جولة الاستئناف (استدلال QA حي): إشعارات التخزين (نجاح التصدير، رفض التلاعب،
-   * معاينة الاستيراد) تُعرض داخل طبقة «بيانات البداية والاستعادة» المطوية أصلًا —
+   * معاينة الاستيراد) تُعرض داخل طبقة «البيانات والنسخ الاحتياطي» المطوية أصلًا —
    * فتُفتح الطبقة مع كل إشعار تخزين حتى لا يبقى الأثر غير مرئي للمستخدم. */
   const toggleBackupReminder = () => {
     const next = !backupReminder;
@@ -316,7 +202,9 @@ export default function SettingsPage() {
   };
   const setStorageNotice = (kind: FeedbackKind, text: string) => {
     setNotice({ kind, text, section: "storage" });
-    setGuidedAttention(true);
+    /* جولة الاستئناف: إشعار التخزين يفتح طبقة البيانات المطوية أصلًا —
+     * فلا يبقى الأثر غير مرئي للمستخدم. */
+    setDataSectionOpen(true);
   };
   const setModeNotice = (kind: FeedbackKind, text: string) => setNotice({ kind, text, section: "mode" });
   const [isWorking, setIsWorking] = useState(false);
@@ -328,7 +216,9 @@ export default function SettingsPage() {
   useEffect(() => {
     let active = true;
     setOperatingMode({ phase: "loading" });
-    actualTime.readOperatingMode().then(result => {
+    /* M6.1 (المرحلة ٦): القراءة من بيت التفضيلات فوق المخزن الوحيد —
+     * نفس السلوك القائم (قراءة عند التركيب ومع كل دورة بيانات). */
+    readOperatingMode(getPrototypeLocalStore()).then(result => {
       if (!active) return;
       if (!result.ok) {
         setOperatingMode({ phase: "error", message: result.message });
@@ -341,7 +231,7 @@ export default function SettingsPage() {
     return () => {
       active = false;
     };
-  }, [actualTime, dataVersion]);
+  }, [dataVersion]);
 
   /* ── S03 (UNIT-039 P3.1/P3.2 — عقد §17): بيانات المشروع — الحالة المستقلة
    * (تحميل/غياب/تعذر/جاهز) من مصدر الهوية الواحد، وأساس النسخة المتوقع من
@@ -495,7 +385,9 @@ export default function SettingsPage() {
   async function saveOperatingMode() {
     setNotice(null);
     setIsSavingOperatingMode(true);
-    const result = await actualTime.saveOperatingMode({
+    /* M6.1 (المرحلة ٦): الحفظ من بيت التفضيلات فوق بوابة الدمج الموحدة —
+     * نفس السلوك القائم (حفظ عند الزر بلا تسقط حقول). */
+    const result = await saveOperatingModeInPreferencesHouse(getPrototypeLocalStore(), {
       workMode: selectedMode || null,
       actualTimeTrackingEnabled: trackingEnabled,
     });
@@ -622,7 +514,7 @@ export default function SettingsPage() {
         text: "تمت إعادة التعيين، لكن تعذر مسح مسودات النماذج غير المُسلّمة — لم يُسجّل أي أثر مالي؛ افتح النموذج وتجاهل مسودته.",
         section: "storage",
       });
-      setGuidedAttention(true);
+      setDataSectionOpen(true);
       return;
     }
     navigate("/setup");
@@ -656,7 +548,7 @@ export default function SettingsPage() {
       }
       setPreview(prepared.value);
       /* جولة الاستئناف: معاينة الاستيراد تعرض داخل القسم الموحد — نفتحه لتُرى. */
-      setGuidedAttention(true);
+      setDataSectionOpen(true);
     } catch {
       setStorageNotice("error", "تعذر قراءة الملف. بقيت بيانات هذا الجهاز دون تغيير.");
     } finally {
@@ -705,13 +597,6 @@ export default function SettingsPage() {
       "completion",
       "تم استبدال البيانات المحلية بالملف الذي راجعته؛ نسخة بياناتك السابقة محفوظة أدناه (تنزيل أو استرجاع كامل بمراجعة وتأكيد) — ومعها المسودات غير المُسلّمة معزولة كما كانت.",
     );
-    /* المجموعة ٥ (عقد ٣٩): فحص سلامة بعد الاستعادة مباشرة — قراءة جديدة فوق
-     * البيانات المستعادة، بلا إصلاح تلقائي؛ النتيجة إجمالية مع رابط للتفاصيل. */
-    const check = await runIntegrityCheckAfterReplacement();
-    setRestoreCheck({
-      overall: check.overall,
-      note: postReplacementCheckNote("فحص السلامة بعد الاستعادة:", check.overall, "المستعادة"),
-    });
     if (!result.value.profile) navigate("/setup");
   }
 
@@ -753,76 +638,7 @@ export default function SettingsPage() {
       return;
     }
     setPreview(prepared.value);
-    setGuidedAttention(true);
-  }
-
-  async function chooseGuidedOpeningImport(event: ChangeEvent<HTMLInputElement>) {
-    const file = event.target.files?.[0];
-    event.target.value = "";
-    if (!file) return;
-    setNotice(null);
-    /* UXR-06 (PERF-002): بوابة الواجهة قبل file.text() نفسها — بوابة الحد القائمة
-     * (S17) لا تُحمّل ملفًا ضخمًا إلى الذاكرة أصلًا؛ الرفض قبل أي قراءة. */
-    if (!isWithinImportFileBytes(file.size)) {
-      setStorageNotice("error", IMPORT_FILE_BYTES_LIMIT_MESSAGE);
-      return;
-    }
-    setIsWorking(true);
-    try {
-      if (!guidedOpeningImport) {
-        setStorageNotice("error", "جارٍ تجهيز أدوات البيانات بعد الإقلاع — أعد المحاولة بعد لحظة.");
-        return;
-      }
-      const prepared = await guidedOpeningImport.prepare(await file.text());
-      if (!prepared.ok) {
-        setStorageNotice("error", prepared.message);
-        return;
-      }
-      setGuidedPreview(prepared.value);
-    } catch {
-      setStorageNotice("error", "تعذر قراءة ملف البداية. بقيت بيانات هذا الجهاز دون تغيير.");
-    } finally {
-      setIsWorking(false);
-    }
-  }
-
-  async function confirmGuidedOpeningImport() {
-    if (!guidedPreview) return;
-    /* S02-B: نفس قاعدة الاستعادة الكاملة بلا رمز — تأكيد صريح بعد معاينة
-     * وحماية تقنية داخل حد الكتابة (بروتوكول S02-A). */
-    await performGuidedOpeningImport();
-  }
-
-  async function performGuidedOpeningImport() {
-    if (!guidedPreview) return;
-    if (!guidedOpeningImport) {
-      setStorageNotice("error", "جارٍ تجهيز أدوات البيانات بعد الإقلاع — أعد المحاولة بعد لحظة.");
-      return;
-    }
-    setNotice(null);
-    setIsWorking(true);
-    const result = await guidedOpeningImport.confirm(guidedPreview);
-    setIsWorking(false);
-    if (!result.ok) {
-      setStorageNotice("error", result.message);
-      return;
-    }
-    setGuidedPreview(null);
-    notifyDataChanged();
-    setStorageNotice(
-      "completion",
-      result.reused
-        ? "تم التعرف على هذه المحاولة مسبقًا؛ لم يتكرر أي أثر."
-        : "تم إدخال الموقف الافتتاحي المحدود مع إبقاء ما لم نعرفه خارج السجل.",
-    );
-    /* EXE-014 (DATA-001): فحص سلامة بعد الاستيراد الافتتاحي أيضًا — نفس
-     * قاعدة الاستعادة الكاملة: قراءة جديدة فوق ما كُتب، بلا إصلاح تلقائي،
-     * والنتيجة ظاهرة برابط التفاصيل. */
-    const check = await runIntegrityCheckAfterReplacement();
-    setRestoreCheck({
-      overall: check.overall,
-      note: postReplacementCheckNote("فحص السلامة بعد الاستيراد الافتتاحي:", check.overall, "المُدخلة"),
-    });
+    setDataSectionOpen(true);
   }
 
   const selectedModeDescription = modeOptions.find(option => option.value === selectedMode)?.description;
@@ -932,7 +748,6 @@ export default function SettingsPage() {
             <SettingsDataProtectionSection
               dataSectionOpen={dataSectionOpen}
               onToggleDataSection={setDataSectionOpen}
-              guidedAttention={guidedAttention}
               persistence={persistence}
               lastExport={lastExport}
               backupReminder={backupReminder}
@@ -943,9 +758,6 @@ export default function SettingsPage() {
               resetNameConfirmation={resetNameConfirmation}
               setResetNameConfirmation={setResetNameConfirmation}
               diagnosticCopyResult={diagnosticCopyResult}
-              guidedPreview={guidedPreview}
-              setGuidedPreview={setGuidedPreview}
-              restoreCheck={restoreCheck}
               rollbackStatus={rollbackStatus}
               downloadRestoreBackup={() => void downloadRestoreBackup()}
               startRollbackRestore={startRollbackRestore}
@@ -962,21 +774,9 @@ export default function SettingsPage() {
               notifyDataChanged={notifyDataChanged}
               onToggleBackupReminder={toggleBackupReminder}
               inputRef={inputRef}
-              chooseGuidedOpeningImport={chooseGuidedOpeningImport}
-              confirmGuidedOpeningImport={confirmGuidedOpeningImport}
               confirmImport={confirmImport}
-              openDataCheck={openDataCheck}
-              guidedCardRef={guidedCardRef}
-              guidedInputRef={guidedInputRef}
             />
           ) : null}
-          {/* S17 (DOC-026 / UNIT-033 — قرار المالك): «فحص البيانات» صيانة يدوية
-          داخل الإعدادات — نطاق بسيط بحالات صادقة، قراءة فقط بلا إصلاح آلي؛
-          السطح المستقل السابق (/tools/integrity) تقاعد ووصله القديم يوجه
-          إلى هنا (نفس الشريحة — بديل جاهز وروابط ورجوع محفوظان). */}
-          {activeGroup === "check" ? (
-            <SettingsDataCheckSection ref={dataCheckRef} open={dataCheckOpen} onToggle={setDataCheckOpen} />
-          ) : null}
 
           {activeGroup === "usage" ? (
             <SettingsOperatingModeSection
@@ -992,19 +792,6 @@ export default function SettingsPage() {
             />
           ) : null}
 
-          {/* SET-003: قدرات المشروع — إيقاف الإدخال لا يمس السجلات القائمة. */}
-          {activeGroup === "usage" ? (
-            <SettingsCapabilitiesSection
-              preferences={preferences}
-              agreements={agreements}
-              inventory={inventory}
-              supplierPurchases={supplierPurchases}
-              catalog={catalog}
-              dataVersion={dataVersion}
-              notifyDataChanged={notifyDataChanged}
-            />
-          ) : null}
-
           {activeGroup === "usage" ? (
             <SettingsAppearanceSection theme={theme} toggleTheme={toggleTheme} />
           ) : null}
```

### E5 — عدد الكبسات لكل رحلة (3.1–3.12): ملف UX مقابل الكود

**المنهجية:** عُدّت الكبسات من الكود مباشرة — كل كبسة زر/صف/خيار/حقل يجب أن يلمسه المستخدم، مع ملف:سطر لكل عنصر. «إدخال» = كتابة (لا يُعد كبسة إلا إذا تطلب الحقل كبسة لامسة قبل الكتابة — حسب «التركيز التلقائي» في الكود). أُثبت لكل عنصر موقعه:

| الرحلة | بالمستند | فعليًا من الكود | الفرق وسببه |
|---|---|---|---|
| **3.1** البداية | صندوق واحد: 2 كبسات + 2 إدخال · صندوقان: 4 + 3 | **مطابق**: صندوق واحد = حقل النقد (StartPage.tsx:138) + «ابدأ» (:179) = 2 + الاسم (:108 تركيز تلقائي) وإدخال النقد؛ صندوقان = +«نقد + حساب» (:126) + حقل الحساب (:153) = 4 | ✅ مطابق («نقد فقط» افتراضي :123؛ «لا أعرف الآن» كبسة واحدة :142 بديلة لحقل النقد) |
| **3.2** طلب مستقبلي بدفعة | 9 كبسات + 3 إدخال | **مطابق 9 + 3 (بعد G1)**: «بيع أو طلب» (QuickActionBar.tsx:28) + «منسف» (OpSaleLineSteps.tsx:94-141 onPick) + الكمية (OpSalePage.tsx:624) + «التقويم» (:750) + اختيار اليوم (منتقي التاريخ :760) + الاسم + الاقتراح «محمد» (NameField.tsx:30) + «جزء» (OpSalePage.tsx:809) + «حفظ» (:929) | ✅ مطابق بعد G1 — كان +1 (لمسة حقل مبلغ «جزء» بلا تركيز تلقائي) وأصلحه G1: الحقل ينفتح بنفسه جاهزًا للكتابة (autoFocus — OpSalePage.tsx:821؛ اختبار DOM «G1 (P-60)» بـOpSaleForm.dom.test.tsx) |
| **3.3** بيع مباشر كامل | 3 كبسات بلا إدخال (وببند نصي 5 + 2) | **مطابق 3**: «بيع أو طلب» (QuickActionBar.tsx:28) + المنتج (OpSaleLineSteps.tsx:94) + «حفظ وتم التسليم» (OpSalePage.tsx:936 — زر a.deliver_now للفرع غير المستقبلي)؛ «المبلغ كاملاً» افتراضي محدد من الخادم (OpSalePage.tsx:241 — setMoneyChoice("full") عند وجود سعر) = 0 كبسات | ✅ مطابق (وببند نصي: وصف :591 + صفه + «السعر النهائي» + إدخالان = 5 كبسات + إدخالان كما بالمستند) |
| **3.4** تسليم وتحصيل جزء | 4 كبسات + 1 إدخال | **مطابق 4 + 1 (بعد G1)**: «تم التسليم» على صف الطلب (NowPage.tsx:273-278 زر a.deliver) + «جزء» (OpDeliverPage.tsx:338) + «تأكيد» (:393) + «لن يُحصَّل» (OpDeliverPage.tsx:265-268 — زر f.short_writeoff بنافذة P-71)؛ حقل المبلغ ينفتح بنفسه (autoFocus :350) | ✅ مطابق بعد G1 — كان +1 (لمسة حقل المبلغ بلا autoFocus) وأصلحه G1 (autoFocus — OpDeliverPage.tsx:350؛ اختبار DOM «G1 (P-70)» بـOpWindows.dom.test.tsx) |
| **3.5** تحصيل دين | 3 كبسات (+1 صندوقان) | **مطابق 3**: صف «أم خالد» بالمستحقات المتأخرة (NowPage.tsx:355-361 زر/بطاقة → P-45) + «تحصيل» (BalanceLinePage.tsx:127) + «حفظ» (OpCollectPage.tsx:546)؛ المبلغ معبّى من الخادم (18.000 — بلا لمسة) | ✅ مطابق (والزر السريع كما بالمستند: «تحصيل أو سداد» → الاسم + الاقتراح + «حفظ») |
| **3.6** مصروف آجل (تسجيل) | 5 كبسات + 2 إدخال | **مطابق 5 + 2** (بمورد جديد): «مصروف أو شراء» (QuickActionBar.tsx:28) + «مواد وتغليف» (OpExpensePage.tsx:245) + «آجل» (:271 — يخفي مصدر الدفع ويُظهر المورد كما بالمستند) + حقل المورد (:301، بلا تركيز تلقائي) + «حفظ» (:348)؛ المبلغ تركيز تلقائي (:235)؛ باسم مورد موجود يظهر الاقتراح = كبسة سادسة | ✅ مطابق لسيناريو المستند («مطبعة النور» اسم جديد بلا اقتراح — الاقتراح كبسة إضافية عند وجوده) |
| **3.6** سداد لاحقًا | 5 كبسات + 1 إدخال | **مطابق 5 + 1**: «تحصيل أو سداد» (QuickActionBar.tsx:28) + «سداد» (اختيار الاتجاه بـOpCollectPage) + الاسم + الاقتراح + «حفظ» (OpCollectPage.tsx:546) | ✅ مطابق |
| **3.7** سحب شخصي | 4 كبسات + 1 إدخال | **3 + 1**: «إيداع أو سحب شخصي» (QuickActionBar.tsx:28) + «سحب» (OpOwnerPage.tsx:241) + «حفظ» (:348)؛ النوع «سحب شخصي» افتراضي (setKind("personal") ضمن onChange بالسطر 243-246)؛ **حقل المبلغ تركيز تلقائي** (OpOwnerPage.tsx:254 autoFocus) فلا لمسة | **−1**: الكود أسرع من المستند — تركيز تلقائي لحقل المبلغ |
| **3.8** مطابقة بفرق (S7) | 12 كبسة + 3 إدخال | **مطابق 12 + 3**: «ابدأ المطابقة» (NowPage.tsx:173) + حقل «الموجود» (ReconcilePage.tsx:365) + «التالي» (:475) + سؤال «دفعت مصروفاً؟» (:433 — أزرار أسئلة P-52) + مبلغ P-64 (المبلغ مُعبّى 40 فيُلمس ويُستبدل بـ25) + «كهرباء ومياه» (OpExpensePage.tsx:245) + «حفظ» (:348) + سؤال «سحبت لنفسك؟» (ReconcilePage.tsx:433) + مبلغ P-65 + «حفظ» + «إنهاء» (ReconcilePage.tsx:484) + «حسناً» (:500) | ✅ مطابق (وسيناريو الصندوقين S8: «تحويل؟» بP-51 = 6 كبسات كما بالمستند) |
| **3.9** العودة بعد انقطاع | 11 كبسة بلا إدخال | **مطابق 11**: «ابدأ» بالبطاقة (NowPage.tsx:162) + «تم التسليم» (ReturnOrdersPage.tsx:116) + «تأكيد» (OpDeliverPage.tsx:388) + «ما زال قائماً» (ReturnOrdersPage.tsx:136) + «التالي» (:151) + «حُصِّل أو سُدِّد» لمحمد (ReturnBalancesPage.tsx:128) + «ما زال قائماً» للمورد (:132) + «التالي» + «مطابق» (ReconcilePage.tsx:350) + «التالي» (:475) + «حسناً» (:500) | ✅ مطابق |
| **3.10** تصحيح حركة | 7 كبسات + 1 إدخال | **مطابق 7 + 1**: تبويب «المالية» (navigation.ts:23 — مقعد الشريط السفلي) + «عرض الكل» (FinancePage.tsx:371) + فلتر/بحث بـP-41 + صف الحركة (ActivityPage.tsx:200) + «تعديل» (ActivityDetailPage.tsx:245) + مبلغ P-64 المعَبّى (لمسة + إدخال 5) + «حفظ» (OpExpensePage.tsx:348) | ✅ مطابق |
| **3.11** إلغاء طلب عليه دفعة | 7 كبسات + 1 إدخال | **مطابق 7 + 1**: تبويب «الطلبات» (navigation.ts:24 → `/orders` = P-20 بـMicroRouter.tsx:234) + صف الطلب (TrackerPage.tsx:240 — OrderRow) + ⋯ (SaleDetailPage.tsx:49) + «إلغاء» (:93) + حقل الاحتفاظ المعَبّى (OpCancelSalePage.tsx:152 — لمسة + إدخال 12) + «رددته الآن» (:174) + «تأكيد» (:199) | ✅ مطابق |
| **3.12** مرتجع | 6 كبسات + 1 إدخال | **5 + 1**: صف الطلب (TrackerPage.tsx:240) + ⋯ (SaleDetailPage.tsx:49) + «مرتجع» (:94) + حقل المبلغ **تركيز تلقائي** (OpReturnPage.tsx:161 — بلا لمسة) + «رددته الآن» (:177) + «تأكيد» (:205) | **−1**: الكود أسرع من المستند — تركيز تلقائي لحقل مبلغ المرتجع (بلا رد (T2): 4 كبسات بدل 5 بالمستند) |

**الخلاصة (بعد G1):** 10 رحلات مطابقة حرفيًا للمستند (3.1 و3.2 و3.3 و3.4 و3.5 و3.6-تسجيل و3.6-سداد و3.8 و3.9 و3.10 و3.11)، وفرقان متبقيان موثقان بسببهما: −1 لتركيز تلقائي للمبلغ في P-65 وP-74 (OpOwnerPage.tsx:254 وOpReturnPage.tsx:161 — الكود أسرع من المستند)؛ وفرقا +1 لحقل مبلغ «جزء» في P-60/P-70 أصلحهما G1 (autoFocus — OpSalePage.tsx:821 وOpDeliverPage.tsx:350، واختبارا DOM الجديدان تثبتانه) — والكبسات الزائدة عند ظهور الاقتراحات أو صندوقين كما بالمستند (+1 صندوقان: BoxPicker يظهر بشرط twoBoxes مثل OpSalePage.tsx:827).

**اختبارات DOM تمشي الرحلات (دليل إضافي):** 3.1 بـ`StartPage.dom.test.tsx` (زر «ابدأ» معطل حتى مبلغ أو «لا أعرف» — G-08) · 3.2 و3.3 بـ`OpSaleForm.dom.test.tsx:226/:251` (P-61 تنفتح تلقائيًا و«جزء» = OP-PREPAYMENT؛ و«حفظ وتم التسليم» بتحصيل كامل افتراضي) · 3.4 و3.11 و3.12 بـ`OpWindows.dom.test.tsx` (نوافذ P-71/P-73/P-74) · 3.6 و3.7 و3.10 بـ`OpForms.dom.test.tsx` («آجل» يخفي المصدر ويُظهر المورد؛ «سحب شخصي» افتراضي؛ التاريخ الأصلي معبّأ) · 3.5 بـ`OpCollectPage` ضمن OpForms (المبلغ معبّى بكامل القائم من الخادم) · 3.8 بـ`ReconcilePage.dom.test.tsx:509` (التدفق الكامل بالأسئلة وإعادة حساب Δ بعد كل جواب) · 3.9 بـ`ReturnFlow.dom.test.tsx` (رحلة العودة كاملة: البطاقة أول P-10 ولا فتح تلقائي).


### E6 — رسالة رفض تعديل القيود (`invalid input syntax for type integer`): لماذا المشغّل مكتوب هيك

**الظاهرة:** محاولة `UPDATE ledger_entry` (من تجربة R-11 الحية بالتدقيق §5.2) تُرفض بالرسالة الحرفية:

```
ERROR: invalid input syntax for type integer: "… — ledger_entry is append-only (Manage §3.8): UPDATE and DELETE are rejected at the database level"
```

**الآلية (من الهجرة نفسها):** المشغّلان (الترIGGER) بـ`0018_manage_v2_schema.sql:360-371` صيغتهما:

```sql
CREATE OR REPLACE TRIGGER manage_ledger_entry_append_only
  BEFORE UPDATE OR DELETE ON ledger_entry
  FOR EACH ROW
  WHEN ((OLD.created_at::text || ' — ledger_entry is append-only (Manage §3.8): …')::pg_catalog.int4 IS NULL)
  EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();
```

عبارة `WHEN` لا تستطيع `RAISE` (رفع استثناء) — تستطيع فقط تقييم تعبير. فالتعبير المقصود به الخطأ: يدمج قيمة الصف مع نص الإشعار الكامل ثم يقيّده إلى `int4` — وبما أن النص ليس رقمًا، يرفع **PostgreSQL نفسه** الخطأ حاملًا الإشعار حرفيًا داخل رسالته، وتنهار الجملة قبل أي تعديل. ودالة التنفيذ `pg_catalog.suppress_redundant_updates_trigger()` (دالة كتالوجية حميدة) لا تُنفَّذ أبدًا لأن `WHEN` يفشل أولًا.

**يوجد سبب تقني موثق — وليست مصادفة:** رأس الهجرة (`0018:38-63`) يوثق الحصر حرفيًا: منعُ المنح (REVOKE) لا يحمي هذه الجداول (مالك الجدول يملك حقوقًا ضمنية لا تُسحب، وتطبيق الإنتاج هو مالك الجداول، وحاضنة الاختبار متصلة كـsuperuser — فمنع المنح لا يحمي أي مسار)، فالخيار الوحيد مُشغّل يرفض الجميع. **وشكل دالة `RAISE EXCEPTION` المباشر تعذّر إثباتًا:** مشغّل الهجرات الأساسي بالمستودع يقسم كل ملف على كل `;` بعد حذف أسطر `--`، فأي جسم plpgsql (يحتوي فاصلًا إجباريًا) يتشظى («unterminated dollar-quoted string» — بالتجربة الحية)، ودالة `LANGUAGE sql` لا تُعلن أصلًا `RETURNS trigger`. فبقيت صيغة الـ`WHEN`-الحارس: DDL خالص يعمل تحت مشغّلي الهجرات كليهما بلا جسم دالة.

**رمز الخطأ:** SQLSTATE `22P02` (invalid_text_representation) — خطأ تحويل رقم كما ظهر للمالك، لكن حمولته نصية كاملة تشرح الرفع الحقيقي (append-only §3.8).

**البديل الأوضح (مسجل لا منفَّذ — خارج الخمسة):** دالة plpgsql بـ`RAISE EXCEPTION 'ledger_entry is append-only…'` برمز `P0001` مخصص — يتطلب تحديث مشغّل الهجرات ليفهم الأجسام المقتبسة بالدولار (dollar-quoted) أو مشغّل هجرات ثالثًا — قرار بنية تحتية للمالك، والحل القائم يحقق غرض R-11 كاملًا (رفض الجميع حتى المالك والـsuperuser، مع إشعار حرفي داخل الرسالة) وتجربته الحية موثقة (الرفض الأربعة §5.2).

### E7 — الأزرار السريعة ثابتة تحت: الدليل

**الشريط (المكوّن):** `client/src/components/manage/QuickActionBar.tsx:28-35` — `<nav className="micro-manage-quickbar">` بأزراره الأربعة؛ ويُستعمل حصرًا في الصفحتين: `NowPage.tsx:386` (مشروعي الآن — P-10) و`FinancePage.tsx:377` (المالية — P-30)، وكلاهما يغلف صفحته بالصنف `micro-manage-page--with-quickbar` (NowPage.tsx:140 وFinancePage.tsx:119).

**الدليل على الثبات أسفل الشاشة (CSS):** `client/src/styles/manage.css:279-288`:

```css
.micro-manage-quickbar {
  position: sticky;
  bottom: calc(var(--vf-nav-height, 4.5rem) + env(safe-area-inset-bottom));
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  …
}
```

`position: sticky` مع `bottom: calc(ارتفاع الشريط السفلي + المنطقة الآمنة)` يثبت الشريط عند الحافة السفلى لإطار العرض فوق الشريط السفلي للتطبيق — أثناء تمرير محتوى الصفحة يبقى الشريط مرئيًا بأسفل الشاشة (سلوك الثبات المطلوب: لا يذهب مع التمرير)، ويسقط في موضعه الطبيعي عند بلوغ نهاية الصفحة. الطبقة مُثبتة أيضًا باختبار DOM: `NowPage.dom.test.tsx:440` («الأزرار السريعة C-07 بالترتيب الملزم الأربعة ووجهاتها»).

**ملاحظة مسجَّلة (لا تُصلح — خارج الخمسة):** الصنف المُضاف على الصفحة `micro-manage-page--with-quickbar` (NowPage.tsx:140/FinancePage.tsx:119) **ليس له أي قاعدة CSS** — بحث `rg "with-quickbar" client/src/styles/ client/src/index.css` = صفر إصابات؛ أي أنه علامة دلالية بلا أثر تنسيقي، والثبات كله من قاعدة `.micro-manage-quickbar` نفسها. لا أثر سلوكيًا (يُسجَّل للمالك كتحسين تنظيفي محتمل فقط).

### 16.3 اكتشافات سُجلت ولم تُصلح (خارج الخمسة المسموحة — القاعدة: سجّل ولا تصلح)

1. **فرق `origin/main..HEAD` يُظهر «تغييرات» ماركت/ديليفري لم يصنعها الفرع:** إصلاحا main الأمنيان `AUTHZ-04`/`AUTHZ-05` (فرض دور المالك على إنشاء طلب التوصيل وربط ملف المورد — الإيداع c707b279) أُودعا في main **بعد** نقطة تفرّع الفرع بـ73 دقيقة، فأسطرهما تظهر «محذوفة» في الفرق مع أن الفرع لم يمس الملفين (صفر إيداعات). **الدمج سيستوردهما تلقائيًا** — لا فعل مطلوب، لكن كان لا بد من توثيقه لأن مظهر الفرق يوحي بخطأ (التفصيل في E3).
2. **الصنف الدلالي `micro-manage-page--with-quickbar` بلا قاعدة CSS** (E7 أعلاه) — علامة ميتة بلا أثر.
3. **حقل مبلغ «جزء» في P-60 وP-70 بلا تركيز تلقائي** (OpSalePage.tsx:813 وOpDeliverPage.tsx:345) — كبسة إضافية على ما بتوقعات المستند (E5)؛ إضافة autoFocus ستغيّر سلوكًا فتُسجَّل فقط.
4. **نافذة «العودة بعد 60 دقيقة» (R-6) غير مشفَّرة كقيمة في أي كود** — كشف الانقطاع يعمل عند كل فتح للتطبيق (`absence-detect` من NowPage)؛ لا ثابت لنقله إلى config (ثابت بلا قارئ = كود ميت يرفضه knip، وبوّابة الفحص سلوك محظور التغيير) — تبقى الفروق الدلالية بين «كل فتح» و«عودة بعد ساعة» بلا تمييز عملي (الكشف خامل بلا شرط الغياب فلا أثر مالي).
5. **مرايا قيم القواعد في طبقة عرض العميل** (مانج-في₁ القاعدة R10/§14.3: صفر حافة عميل→مانج عند الحارس): `MANAGE_FILS_PER_JOD = 1000` وعتبات العمر R-19 وخطوة الكمية 1000 و«منازل العرض الثلاث» كلها تُعاد كتابتها حرفيًا في `moneyInput.ts` و`display.ts` و`OpSalePage.tsx` — الحارس يمنع قراءتها من `config.ts`، فبقيت مرايا موثقة بالترويسات (config.ts يوثقها بالاسم) — توحيدها تتطلب قرار مالك معماريًا (مسار مرجعي مشترك أو نقل العرض للخادم).

### 16.4 تحديث جدول القسم 2 (المنهجية)

الدلتا المطبقة على جدول §2 (لا غير): 8 بنود ⚠️ تحولت ✅ بقرارات الإصلاح الموثقة أعلاه — (1) كسر فهرسة هذا التقرير نفسه [F1] و(2) T49 و(3) T57 و(4) ملاحظة المنطقة 2 النفسها [F4] و(5) §14.4 [F2] و(6) §14.2 و(7) استثناء عد INV [F3/F4] و(8) AQ-1 [F5] — وبندا ❔ الرحلتان تحولا ✅ بعدّ الكبسات من الكود (E5: 8 رحلات مطابقة و4 فروق مفهومة موثقة). المجموع: 291→301 ✅ و14→6 ⚠️ و3→1 ❔ (الباقي: محلل إدخال العميل — نمط معتمد؛ والقرار ١٢-رحلة لا ١٣؛ والشريط السفلي تغييران موثقان؛ وplanning المؤجل؛ وSRV-07 الموصل المؤجل؛ وتحذيرات operations-control الإخبارية). **صفر ❌ كما كان.**

## 17. ملحق: الدفعة الأخيرة (G1–G5 وسؤالا المالك — 30/11/2026)

**التاريخ:** 30/11/2026 · **الفرع:** `feature/manage-v2` · **قاعدة هذا الملحق:** أمر المالك «آخر دفعة إصلاحات قبل ما أجرّب النظام بنفسي»: خمسة إصلاحات فقط (كل واحد بإيداعه وبوابة خضراء بعده)، ودمج `origin/main` **إلى داخل الفرع** (G5) بقرارات المالك الأربعة المسبقة لحسم التعارضات، وسؤالان يُجابان بلا أي تعديل. **ممنوع دمج الفرع مع `main`** — الدمج إلى `main` بقرار المالك بعد تجربته بنفسه.

### 17.0 فشل قائم قبل هذه الدفعة (سُجّل ولم يُصلح — قاعدة «سجّل وما تصلحه وكمّل»)

على رأس `ad78c8d5` (نهاية الدفعة السابقة — شجرة نظيفة قبل أي تعديل من هذه الدفعة) فشلت البوابة الكاملة باختبار واحد بالضبط:

```
FAIL worker/tests/manage.v2.saleCreate.test.ts > M3.2 — idempotency and routes >
     creates and edits through the routes end-to-end; foreign sales are invisible
AssertionError: expected { …(2) } to match object { status: 'scheduled' }
  - "status": "scheduled"   + "status": "overdue"
```

**السبب:** قنبلة زمنية في الاختبار نفسه — السطر `manage.v2.saleCreate.test.ts:576` يثبّت `plannedDeliveryOn: "2026-11-29"` في جسم الطلب عبر المسار الحقيقي `/api/manage-v2/sale-create`، والمسار يحسب حالة الطلب (`scheduled`/`overdue`) بساعة الخادم الحقيقية لا بساعة الاختبار؛ من 30/11/2026 (اليوم) صار التاريخ المثبّت في الماضي فيجيب المسار `overdue` بينما ينتظر الاختبار `scheduled`. **الفشل يبدأ حتمًا اليوم ويزداد كل يوم.** لم يُمسَّ بأمر المالك، وكل بوابات هذه الدفعة خضراء في كل شيء سوى هذا الاختبار الواحد بعينه (الحرفي في كل مرة: نفس الملف ونفس الاختبار ونفس التبديل scheduled/overdue).

### 17.1 الإصلاحات الخمسة

| # | الإيداع | الملفات | الاختبار/البرهان | `pnpm check` بعده |
|---|---|---|---|---|
| G1 حقل مبلغ «جزء» يفتح لحاله | `e7f62068` | `OpSalePage.tsx:821` (autoFocus على AmountField الحالي بتعليق مؤرخ) · `OpDeliverPage.tsx:350` (مثله) · اختبارا DOM الجديدان · `AUDIT-REPORT.md` (جدول E5: 3.2 و3.4 والخلاصة) · `file-size-ratchet-reanchors.json` (إرساء موثق 919→922 ARCH-007) | `OpSaleForm.dom.test.tsx` «G1 (P-60)»: بعد اختيار «جزء» (كبسة واحدة) يكون `document.activeElement` هو حقل المبلغ — و`OpWindows.dom.test.tsx` «G1 (P-70)» مثله للتسليم؛ عدّ كبسات الرحلتين 3.2 و3.4 في جدول E5 صار **مطابقًا حرفيًا للمستند** (9+3 و4+1) والخلاصة 10 رحلات مطابقة | ✅ إلا المُسجّل القائم §17.0 (الجذر 54/738 كاملة · التطبيق 201/1694 — اختبارا DOM الجديدان هما الزيادة) |
| G2 فحص الانقطاع عند الرجوع (R-6) | `fede0db3` | `application/manage/api/appReturn.ts` **جديد** (العتبة 60 بثابت إعدادات R-6 بالمكان المسموح للواجهة + دالة القرار + مستمع الرجوع بالساعة القابلة للحقن) · `api/index.ts` (رمز الباب الوحيد المعلن) · `main.tsx:11` (تسجيل واحد عند الإقلاع) · `manage.v2.absence.test.ts` (اختبار الخادم) · تسجيلات مرئية: `application-door-surfaces-baseline.json` (رمز الباب) · `application-house-edges-census.json` (حافة معفاة 15) · `check-application-readwrite.mjs` (تصنيف جسم القراءة 43) · مرايا الحراس الثلاثة + `file-size-ratchet-reanchors.json` (main.tsx 6→10) | **العميل** `appReturn.test.ts` 6 اختبارات: العتبة 60 · **الرجوع بعد 59 دقيقة: ما في فحص** · **الرجوع بعد 60 دقيقة: فحص واحد للعودة الواحدة** · الحد بالضبط (≥ لا >) · عودتان بعد العتبة فحصان · بلا خلفية مسجّلة لا فحص. **الخادم** (كان صحيحًا أصلًا — أُضيف البرهان): `manage.v2.absence.test.ts` «G2 (R-6)»: طلب `/api/manage-v2/absence-detect` مرتين للانقطاع نفسه ← `absence_event` **واحد بالضبط** (مفتوح، يبدأ من آخر عملية، INV-1+INV-2) | ✅ إلا المُسجّل القائم (الجذر 54/738 · التطبيق 202/1701 — ستة عميل + واحد خادم) |
| G3 اختبار مقارنة الأرقام المنسوخة | `82556c33` | `tests/manage/uiMirrorConstants.test.ts` **جديد** (اختبار واحد) | البديل المعتمد بأمر المالك (الحارس R10 يمنع الاستيراد من الطرفين: صفر استيراد عميل→مانج): القيم تُستورد من `config.ts` مباشرة والنسخ العميلية تُقرأ **نصًا خامًا** (`import.meta.glob raw` بنمط `specVersion.test.ts`) وتُستخرج أرقامها بتعبيرات حرفية: `MANAGE_FILS_PER_JOD` = `FILS_PER_JOD` (R-1) · حرفيات خطوة الكمية الأربعة بمحرر الطلب (زيادة/نقصان/عتبتا قفل النقصان) = `MANAGE_QUANTITY_MILLI_PER_UNIT` (R-3) · حرفيات المنازل الثلاث بمدخل المال (padStart/slice/نمط `\.\d{1,3}`) = خانات `FILS_PER_JOD` نفسه (1000=10³→3) — أي تغيير طرف بلا الآخر يفشل الاختبار. **عتبات العمر R-19 لا قيمة مقابلة لها في config.ts أصلًا** (ترويستها توثّق المرايا بلا قراءة لقرار R10؛ مسجّل §17.7) ومثبّتة سلوكيًا بكل صناديقها في `managePresentation.unit.test.ts:78` | ✅ إلا المُسجّل القائم (الجذر **55/739 كاملة** — هذا الاختبار هو الزيادة · التطبيق 202/1701) |
| G4 تنظيف CSS | `4745eb4c` | `NowPage.tsx:140` و`FinancePage.tsx:119` — حذف `micro-manage-page--with-quickbar` | البرهان البحثي الحرفي قبل الحذف وبعده: `rg "with-quickbar"` على الكود والأنماط والاختبارات = **إصابتان فقط** هما السطران (لا قاعدة CSS ولا اختبار يعتمد عليه)، وصفر بقايا بعد الحذف؛ واختبارات صفحات مانج كلها خضراء (14 ملفًا/170 اختبارًا) | ✅ إلا المُسجّل القائم (الجذر 55/739 · التطبيق 202/1701) |
| G5 دمج `origin/main` بالفرع | `1dd2e11d` (merge — لا rebase) | انظر جدول الحسم §17.4 | انظر أدلة G5 §17.4 | ✅ إلا المُسجّل القائم (الجذر 55/739 كاملة · التطبيق 203/1717) |

**الأرقام النهائية على رأس هذه الدفعة:** الجذر `55 ملفًا / 739 اختبارًا` كلها ناجحة، والتطبيق `203 ملفات / 1717 اختبارًا` منها **فشل واحد فقط هو المُسجّل القائم §17.0**، والبناء `bundle-budget: PASS` و`check-bundle-surfaces: PASS` (الأسطح كلها **تحت** أساس main بفارق كبير — الفرع حذف أضعاف ما أضاف) و`build-worker: OK 460,897 bytes` وكل الحراس خضراء.

### 17.2 G2 بالتفصيل — أين سكنت العتبة ولماذا

- **العتبة (`MANAGE_APP_RETURN_ABSENCE_MINUTES = 60` — R-6)** سكنت `application/manage/api/appReturn.ts` لأنه «المكان المسموح للواجهة» حرفيًا: حارس module-boundaries (R10/§14.3) يمنع أي ملف تحت `client/src` من استيراد `src/domain/manage` (صفر استيراد عميل→مانج عند الحارس — فُحص بتنفيذ الحارس بعد الإصلاح: PASS)، فلا يمكن للواجهة قراءة `config.ts`؛ وترويسة `config.ts` نفسها توثّق أن ثابتًا بلا قارئ دوميني كود ميت يرفضه knip. فثابت الواجهة سكن طبقة تطبيق مانج (بيت api) بجوار مستمع الرجوع الذي يقرؤه وحده.
- **الزمن المحيطي:** بقرار المالك OD-TIME لا `Date.now()` في طبقة التطبيق — المستمع يقرأ الساعة عبر منفذ `systemClock` الموثق (STR-618) بحافة جرد معفاة مسجّلة بقرار (R9/OD-10)، والمقارنة تحليل صريح (`Date.parse` بوسيط) وهو مسموح بقرار الحارس نفسه.
- **«مرة وحدة» (العميل):** حدث `visibilitychange` واحد = استدعاء `detectAbsence()` واحد على الأكثر (وفقط بعد بلوغ العتبة)؛ يُثبته اختبار «الرجوع بعد 60 دقيقة: فحص واحد بس للعودة الواحدة» واختبار «عودتان بعد العتبة: فحصان» (كل عودة بعد خلفية ≥60 دقيقة فحصها — انقطاعات مختلفة).
- **«انقطاع واحد بس» (الخادم — كان صحيحًا أصلًا وأُضيف البرهان):** الكود `worker/application/manage/absence.ts:70-94` — «المفتوح يتمدد لا يتكرر»: حدث مفتوح موجود (`complete IS NULL`) يُمدَّد `ended_on = today` بدل تكرار صف، وبالبناء لا يوجد أكثر من حدث مفتوح واحد. الاختبار الجديد «G2 (R-6)» يطلب المسار مرتين عبر HTTP للانقطاع نفسه ويتحقق من الصف الواحد بالضبط + خاتم INV.
- **فحص الفتح لم يتغير:** كشف P-10 عند الفتح (`NowPage.tsx:61`) كما هو — G5 أضافت كشف الرجوع فقط (R-6: «فتح التطبيق» = تشغيله **أو** الرجوع له بعد ≥60 دقيقة بالخلفية).

### 17.3 G3 بالتفصيل — البديل النصي وحدوده

الحارس منع الاستيراد من الطرفين فنُفّذ البديل الذي أقرّه المالك حرفيًا: «اختبار بيقرأ الملفين كنص ويقارن القيم» — `tests/manage/uiMirrorConstants.test.ts`. **حدود موثقة داخل الاختبار نفسه:** (1) عتبات R-19 لا نظير لها في `config.ts` (مرآة عرض خالصة بلا قارئ دوميني — توثيق config.ts نفسه) فلا مقارنة ممكنة ضدها وهي مثبتة سلوكيًا في `managePresentation.unit.test.ts:78` بكل صناديق R-19 الحرفية؛ (2) «المنازل الثلاث» ليست قيمة مستقلة بل مشتقة مباشرة من `FILS_PER_JOD` (عدد خاناته − 1 = 3) فقورنت بالاشتقاق نفسه من القيمة في `config.ts` لا برقم منسوخ ثانٍ.

### 17.4 G5 — الدمج بالتفصيل والأدلة

**الأمر:** `git merge origin/main` (merge لا rebase) لـ`a370557a` (PR #388 — إصلاحات النتائج المفتوحة WS-254/DOC-044) على رأس `4745eb4c`. نقطة التفرع كانت `5a9064e6`.

#### 17.4.1 جدول كل التعارضات وكيف حُسمت (القاعدة المطبقة مكتوبة صراحة)

| # | الملف المتعارض | التصنيف | القاعدة المطبقة (قرار المالك) | ما عُمل بالضبط |
|---|---|---|---|---|
| 1 | `client/src/app/manageOnlineGuard.ts` | مانج | ملفات مانج ← نسخة الفرع | `git checkout --ours` — نسخة الفرع (كتاب حارس وضع مانج-في₂)؛ يترتب عليه أثر موثق §17.7-2 |
| 2 | `client/src/app/manageOnlineGuard.test.ts` | مانج | ملفات مانج ← نسخة الفرع | مثله |
| 3 | `client/src/application/transfers/guidedOpeningImportService.ts` | مانج — محذوف بقرار المالك M6.1 | ملفات مانج ← نسخة الفرع (حذف) | `git rm` — الإبقاء على الحذف |
| 4 | `worker/api/manageMigration.ts` | مانج — محذوف بقرار المالك M6.5 (٣/D-8) | ملفات مانج ← نسخة الفرع (حذف) | `git rm` — الإبقاء على الحذف |
| 5 | `worker/api/manageWrites.ts` | مانج — محذوف بقرار المالك M6.5 | ملفات مانج ← نسخة الفرع (حذف) | `git rm` — الإبقاء على الحذف |
| 6 | `worker/routes.manage.ts` | مانج | ملفات مانج ← نسخة الفرع | نسخة الفرع (المسارات الخمسة: state/link-start/link-confirm/link-delete/mode — بلا عائلات الترحيل المحذوفة) |
| 7 | `docs/architecture/refactoring/generated/test-map.json` | مولّد | قرار المالك 1: إعادة توليد بأداته بعد حسم الباقي | `node scripts/generate-test-map.mjs` → «wrote … (pages 68, contracts 49)» |
| 8 | `docs/operations/control/generated/MASTER-TRACKER.xlsx.meta.json` | مولّد | قرار المالك 1: إعادة توليد بأداته | `python3 scripts/operations-control/generate_tracker.py --refresh-excel-meta` → «Excel provenance refreshed» |
| 9 | `scripts/file-size-ratchet-baseline.json` | قياس | قرار المالك 2: اتحاد مقيس | نسخة الفرع كاملة (207 صفًا) **+** صف `authorization.ts` الذي أضافه main (391 NORMAL) — لا إدخال ضاع |
| 10 | `scripts/file-size-ratchet-reanchors.json` | قياس | قرار المالك 2: اتحاد مقيس | نسخة الفرع كاملة (749 قيدًا) **+** القياسات الخمس من main (753): `authorization.ts` 391→410 و`deliveryRequest.ts` 616→621 و`market.ts` 710→720 (أُعيد قياسها على الشجرة المدموجة فطابقت قيم main لأن ملفات main وصلت كما هي) و`SettingsDataProtectionSection.tsx` أُعيد قياسه بعد الدمج **638→477** (نسخة الفرع الأنحف + تصريحات الأمانة من main) و`guidedOpeningImportService.ts` قيد main التاريخي 382→462 بملاحظة مؤرخة أن المسار محذوف بهذا الفرع (لا قياس لملف محذوف) |

**حواسم دلالية (ليست تعارضًا نصيًا لكنها من نفس القرارات):**

| الحالة | القاعدة المطبقة | ما عُمل |
|---|---|---|
| `guidedOpeningImportService.openFindings.test.ts` — ملف جديد وصل من main لوحدة حذفها الفرع بقرار المالك (M6.1/M6.5)؛ لو بقيت لفشل فحص الأنواع (استيراد وحدة غير موجودة) | قرار المالك 3: اختبار وحدة محذوفة كليًا ← يُحذف ويُسجل بسجل الحذف | `git rm` + **سطر جديد في `DELETION-MANIFEST.md`** بالسبب الكامل (M6.1/M6.5 + أنه وصل من main بالدمج) + إحالة دليل DOC-044 إليه |
| اختبار SRV-02 لغلاف الترحيل داخل `openFindings.security.test.ts` (يضرب `/api/manage/migrate/apply` — مسار حذفه الفرع بقرار المالك M6.5) | قرار المالك 4: اختبار مسار محذوف ← يُستبدل باختبار 404 بنفس الملف | استُبدل باختبار «the v1 migration apply route is GONE … an honest 404 even for a signed-in caller» — يتحقق `status 404` + `error.code "not_found"` لطالب **مسجّل دخول** (memberCookie) بجسم بحجم غلاف التصدير؛ **باقي الملف كما ورد من main حرفيًا** |
| `DOC-044.json` (وصل من main) يُحيل كدليل إلى الملف المحذوف أعلاه — فشّل `operations-control:check` | القاعدة العامة: أبسط حل يُبقي البوابة خضراء بلا ضياع | استُبدلت الإحالة بـ`docs/manage-v2/DELETION-MANIFEST.md` (السجل الصادق لمصير الاختبار على هذا الفرع) |
| `check-deleted-imports.test.mjs` — مرآة الحارس تتوقع 21 صفًا محذوفًا | إعادة إرساء مؤرخة بنفس الـPR | 21→22 بتعليق مؤرخ (قرار المالك رقم 3) |

**ما وصل من main بلا تعارض نصي (أخذناه كما هو):** `authorization.ts` (بُعد `requiredRole` — AUTHZ-04/05) · `market.ts` و`deliveryRequest.ts` (بوابات المالك) · `media.ts` و`router.ts` و`routes.ts` و`commands.ts` (SRV-02 المتدفق: القارئ المحدود يُلغى عند السقف) · `manage.ts` (قارئات الأجسام الصغيرة المحدودة) · `openFindings.security.test.ts` و`security.hardening.test.ts` · تحسينات نصية على `SettingsDataProtectionSection.tsx` و`transferResourceLimits.wave5.test.ts` (+4 اختبارات حد) · وثائق WS-254/DOC-044 وأدلتها · `bundle-surfaces-baseline.json`.

#### 17.4.2 دليل AUTHZ-04 وAUTHZ-05 بعد الدمج (الأسطر والاختبارات)

**الأسطر على الشجرة المدموجة (رأس `1dd2e11d`):**

- `worker/authorization.ts:311` — `requiredRole?: RequiredWorkspaceRole,` و`:332` — `if (requiredRole !== undefined && context.role !== requiredRole) {` (رفض 403 `workspace_role_forbidden`) — بُعد الدور الفعّال على مستوى الخادم.
- `worker/api/deliveryRequest.ts:159` — `const workspace = await requireWorkspaceContext(db(ctx), auth.identityId, workspaceId, "delivery", "owner");` — **AUTHZ-04**: إنشاء طلب التوصيل يتطلب دور المالك الفعّال.
- `worker/api/market.ts:412-414` — `const workspace = await requireWorkspaceContext(db(ctx), auth.identityId, …` بدور owner لمزوّد السوق — **AUTHZ-05**.

**الاختبارات ناجحة:** `worker/tests/openFindings.security.test.ts` — النتيجة الحرفية على الشجرة المدموجة:

```
 ✓ worker/tests/openFindings.security.test.ts (12 tests) 1420ms
 Test Files  1 passed (1)
      Tests  12 passed (12)
```

وفيها حرفيًا: «AUTHZ-04 — delivery request creation requires the ACTIVE OWNER role» (يرفض عضوًا فعّالًا غير مالك بـ403 workspace_role_forbidden ولا يُنشأ شيء، ومالك مساحة العمل ينشئ الطلب نفسه 201) و«AUTHZ-05 — the market supplier-profile save enforces the membership ROLE server-side» (يرفض عضوًا غير مالك ربط ملف مزوّد بمساحة العمل) — والباقي اختبارات SRV-02 (واحد منها هو اختبار 404 المستبدل بقرار المالك 4). وقد نجح الملف نفسه ضمن البوابة الكاملة (203 ملفات) على رأس الدمج.

#### 17.4.3 دليل «الفرق الفارغ» عن main بمسارات الماركت والديليفري (بثلاث نقاط)

الأمر على رأس الدمج `1dd2e11d` بمسارات خدمتي السوق والتوصيل كاملة (52 مسارًا حرفيًا: بيوتا التطبيق الثلاثة وصفحاتهما وعرض التسميات وواجهات العامل الـ11 والدومينين والمسارين وثلاث هجرات و13 ملف اختبار):

```bash
git diff origin/main...HEAD --stat -- <المسارات الحرفية الـ52 لماركت/ديليفري>
# EXIT=0 — الناتج: فارغ (لا سطر واحد)
```

**النتيجة: فارغ.** ⚠️ **إفصاح حرفي لضبط الأمر عند إعادة تشغيله:** لو شُغّل الأمر بنمط واسع مثل `client/src/pages/Delivery*` فسيظهر **ملف واحد**: `client/src/pages/DeliveryReview.tsx | 581 deletions` — وهي **شاشة مانج القديمة** («تسليم طلب مانج» — مسار `/orders/:id/deliver`) حذفها الفرع بقرار المالك M6.1 وسجلها في `DELETION-MANIFEST.md` موثقةً صراحة «**ليست مكوّن التوصيل** (IMPACT §13/§7)» — ليست من خدمة التوصيل. وكذلك أظهر الفحص العكسي أن الفروق المتبقية بين الفرع وmain التي تحمل كلمة delivery في أسمائها هي كلها ملفات **مانج المالية القديمة** المحذوفة بقرار المالك M6.1 (بيوت `finance/` و`fulfillment/ القديمة مثل deliveryAttribution وdeliveryContribution) — لا ملف ماركت أو ديليفري حقيقي واحد تغيّر.

#### 17.4.4 دليل اتحاد الراتشة (لا إدخال ضاع من أي طرف)

`node scripts/check-file-size-ratchet.mjs` على رأس الدمج:

```
file-size-ratchet: REANCHORED (documented) apps/prototype-web/worker/api/deliveryRequest.ts: 616 -> 621 (WATCH)
file-size-ratchet: REANCHORED (documented) apps/prototype-web/worker/api/market.ts: 710 -> 720 (WATCH)
file-size-ratchet: REANCHORED (documented) apps/prototype-web/worker/authorization.ts: 391 -> 410 (WATCH)
file-size-ratchet: PASS — 459 ملفًا مشمولًا (الأساس 207؛ انكماش 33؛ محذوف 2؛ إرساءات موثقة 70)؛ صفر نمو غير مبرر داخل الشريط أو عابره (R8-2/R8-F-005+F-006)؛ تراخيص الإرساء محسولة آليًا ضد شجرة OC (38 مرجعًا — F-028)
```

(الأساس 207 = 206 نسخة الفرع + صف authorization.ts من main؛ الإرساءات 70 = 65 نسخة الفرع + القياسات الخمس من main.)

### 17.5 جواب سؤال المالك الأول — أزرار الإعدادات (بلا أي تعديل)

**«ابدأ من جديد» (زر الإعدادات، `pages/Settings.tsx`):** بوابة تصفير **محلية** بثلاث خطوات (Settings.tsx:444-510): (1) لا تصفير قبل نسخة احتقاية ناجحة — `transfers.createVerifiedExport()` (السطر :457) تنشئ نسخة محلية **مُتحقَّقًا منها بتحليل دائري كامل** (`localTransferService.ts:363-381`) وتُنزَّل تلقائيًا كملف `micro-local-YYYY-MM-DD.json`؛ فشل التصدير يوقف كل شيء («لا يبدأ أي تصفير قبل نسخة احتياطية ناجحة»). (2) تأكيد بكتابة الاسم نفسه. (3) `transfers.resetAll()` (السطر :493) — **استبدال ذرّي محروس** للنسخة المحلية بلقطة فارغة معلنة (`localTransferService.ts:377-384`: العائلات الخمس المحلية الباقية فقط — `profile` و`ownerProfile` و`preferences` و`costEstimates` و`commandReceipts` — لا اختراع تاريخ) داخل بروتوكول الاستبدال المحروس مع نسخة رجوع دائمة، ثم مسح مسودات النماذج (`formDrafts.clearAll()` — Settings.tsx:510).

**وبيانات مانج على السيرفر؟ لا تُمس إطلاقًا.** البحث الحرفي `rg "manage"` على `Settings.tsx` وعلى `SettingsDataProtectionSection.tsx` = **صفر إصابات**: مسار «ابدأ من جديد» كله محلي (IndexedDB) ولا يستدعي أي واجهة `api/manage-v2/*` — فمشروع مانج على الخادم (الصناديق والعمليات والقيود والمنتجات) يبقى كما هو بعده سليمًا. (تصدير وحذف بيانات مانج على الخادم لهما مساران منفصلان تمامًا: `POST /api/account/projects/:id/export` و`/delete` — `worker/api/projectLifecycle.ts:255+` — بحكم §14.6 «تصدير أولًا بالهاش + رمز تأكيد حذف»، وهما **بلا أي مستهلك واجهة بعد** — بند خريطة الطريق بالمواصفة، غير مبنيين على أي سطح).

**«تصدير البيانات»:** نفس `createVerifiedExport()` — يصدّر **البيانات المحلية فقط** (العائلات الخمس أعلاه) بملف JSON واحد قابل للتحقق، ولا يشمل بيانات مانج على الخادم (مصدرها الخادم وحده بمسارات account أعلاه).

**«الاستعادة»:** قسم «النسخ الاحتياطي والاستعادة» (`SettingsDataProtectionSection.tsx:116+`): استيراد ملف النسخة المحلية عبر بروتوكول الاستعادة الآمن — معاينة قبلية تُظهر ما سيُستبدل («أرقامك الحالية مقابل محتوى الملف» — :247) ونسخة رجوع تُنشأ تلقائيًا قبل الاستبدال (EXE-014) — وتستبدل **البيانات المحلية** كلها؛ ولا تعرف شيئًا عن الخادم.

### 17.6 جواب سؤال المالك الثاني — كيف تجرّب الفرع بنفسك (طرق موجودة أصلًا — لا بنية جديدة ولا نشر إنتاج)

1. **نسخة معاينة Pages تلقائية من دفع الفرع (الموجودة أصلًا):** فرعك مفعل على Cloudflare Pages (AGENTS.md يوثق أن الدمج العادي إلى `main` ينشر تلقائيًا عبر Pages)، وقرارك الموثق في DOC-044 نصّ على «دفع الفرع مع احتمال إنشاء معاينة Pages تلقائية». الفرع مدفوع الآن إلى `origin/feature/manage-v2` (رأسه `1dd2e11d` مع إيداعات هذه الدفعة) — إن كانت معاينات الفروع مفعلة في مشروع Pages عندك فستجدها في لوحة Cloudflare Pages ← Deployments ← نشر الفرع، برابط معاينة بالشكل `<هاش>.<المشروع>.pages.dev`. **تنبيه صادق:** إن لم يكن ربط قاعدة البيانات مفعلًا في بيئة النشر فستعمل الواجهة كلها وتجيب أسطح الخادم بصدقها المعالج (رسالة عدم الاتصال Q270/E-OFFLINE) — تحقق من ربط DB في إعدادات المشروع قبل الحكم على أسطح مانج المتصلة.
2. **بناء جاهز من CI (الموجود أصلًا):** سير العمل `ci.yml` يرفع **أثر بناء PWA الإنتاجي كاملًا** (`micro-pwa-<هاش>` — محتوى `apps/prototype-web/dist/public` مع `_worker.js`) لكل تشغيل ويحفظه 30 يومًا — يُشغَّل على: أي **PR** (افتح PR من الفرع إلى main بنفسك إن أردت — CI وحده بلا أي دمج)، أو أي **وسم** `v*` على الفرع (مثال: `git tag v-manage-v2-trial && git push origin v-manage-v2-trial`)، أو تشغيل يدوي (workflow_dispatch). نزّل الأثر من صفحة Actions ← التشغيل ← Artifacts، ثم شغّله محليًا بأي مشغل Pages/Workers (مثل `wrangler pages dev <المجلد>` — أداة قياسية خارج المستودع) مع ربط قاعدتك المحلية إن أردت الأسطح المتصلة.
3. **تشغيل محلي من المصدر (الموثق في README):** `git checkout feature/manage-v2` ثم `corepack prepare pnpm@9.15.9 --activate` ثم `pnpm install --frozen-lockfile` ثم `pnpm --filter @micro/prototype-web dev` (خادم vite على http://localhost:5173 — واجهة العميل). **حدّها الصادق:** لا يوجد في المستودع سكربت تشغيل تفاعلي يجمع العميل مع العامل وقاعدة بيانات محلية معًا — التحقق الكامل الموثق هو البوابة (`pnpm check` — تشغّل العامل الحقيقي على PostgreSQL معزول عبر Miniflare في الاختبارات). الواجهة محليًا ستعمل بأسطحها وستجيب أسطح الخادم بعدم الاتصال ما لم توصل بيئة تشغيل عامل وقاعدة بنفسك.

**غير موجود في المستودع (ولم يُنشأ بأمر المالك):** لا بيئة staging مخصصة ولا مسار معاينة دائم غير ما أعلاه. **النشر إلى الإنتاج = الدمج إلى main (يحصل تلقائيًا عبر Pages) — يبقى بقرارك وحدك بعد تجربتك.**

### 17.7 اكتشافات هذه الدفعة المسجلة (لم تُصلح — «سجّل وكمّل»)

1. **قنبلة زمنية في اختبار saleCreate (فاشل اليوم فعلًا)** — التفصيل الكامل §17.0: `manage.v2.saleCreate.test.ts:576` يثبّت تاريخ تسليم مستقبليًا (2026-11-29) بينما المسار يحسب بالساعة الحقيقية؛ فشل حتمي بدأ 30/11/2026 ويزداد يوميًا. الإصلاح سطر واحد (تاريخ نسبي بـAMMAN_TODAY) لكنه **ممنوع** بقاعدة هذه الدفعة — يحتاج أمرك.
2. **إصلاح MNG-LOCAL-02 من main لم يصل عبر الدمج (أثر قاعدة «ملفات مانج ← نسخة الفرع»):** main أصلح `manageOnlineGuard.ts` ليغلق فاشلًا-مغلقًا عند وضع «مجهول» (قرار Q270 الموثق لديك في main عبر ec4c8928)؛ قواعد الدمج التي أقررتها أعطت منطقة مانج كلها للفرع، فبقيت نسخة الفرع من الحارس. إن أردت الإصلاح على الفرع فهو قرارك (محسوم الترحيل — أثره أن كتابة مالية محلية بلا اتصال تبقى رفضًا صادقًا بنمط الفرع الحالي لا بنمط main المغلق) — ولم يُلمس هنا.
3. **إصلاحات MNG-LOCAL-05/06 (main) للوحدة المحذوفة لا تنطبق:** أصلحت main سطر الاستثناء الخام وعداد الاستيراد المفتوح في `guidedOpeningImportService.ts` — والوحدة نفسها محذوفة على الفرع بقراريك M6.1/M6.5، فالإصلاحان بلا موضوع هنا (سجل الترجمة في DELETION-MANIFEST.md يحفظ الأثر).
4. **عتبات العمر R-19 بلا قيمة مرجعية في config.ts** (وراثة F3): مرايا العرض لا تُقرأ من config لقرار R10 المعماري — ثبتها G3 سلوكيًا في `managePresentation.unit.test.ts:78`؛ توحيدها القيمي يحتاج قرارك المعماري (مسار مرجعي مشترك أو نقل العرض للخادم) كما وثّق §16.3 أصلًا.

**خلاصة هذه الدفعة:** 5 إصلاحات بإيداعاتها الخمسة (`e7f62068` و`fede0db3` و`82556c33` و`4745eb4c` و`1dd2e11d`) + هذا الملحق؛ البوابة خضراء بالكامل إلا فشلًا واحدًا قائمًا قبل الدفعة (§17.0)؛ الدمج مع `main` نفسه لم يتم ويبقى قرارك بعد تجربتك.


---

## 18. ملحق: الدمج والنشر (30/11/2026 — أمر المالك H1–H4)

**القرار الحاكم (رسالة المالك):** «الكود معتمد من طرفي. قاعدة البيانات المربوطة حالياً (Neon عبر Cloudflare) هي قاعدة تجربة، وما فيها مستخدمين ولا بيانات لازم نحافظ عليها. عشان هيك قررت: ندمج مع main هلأ، وأجرّب على التطبيق المنشور. كمّل كل الخطوات للآخر بدون ما توقف.» — فأُلغي ما تبقى من خطة «الإصلاحات قبل التجربة» (لم يعُد لها موضوع) ونُفّذ H1–H4 أدناه.

### 18.1 H1 — نزع القنبلة الزمنية (إصلاح الاختبارات فقط، لا كود نظام)

**القنبلتان المكتشفتان والمصلحتان** (كل التواريخ الثابتة العابرة للمسارات — المسارات تحسب اليوم بساعة عمّان الحقيقية `ammanDateString(Date.now())` في `api/manageV2Shared.ts:117` و`api/manageV2Project.ts:136`):

| الملف | السطر القديم | العلة | الإصلاح |
|---|---|---|---|
| `worker/tests/manage.v2.saleCreate.test.ts` | `:575` — `plannedDeliveryOn: "2026-11-29"` | الفشل القائم المسجّل §17.0: تجاوز التقويم التاريخ فانقلب الطلب overdue بينما الاختبار يتوقع scheduled | `ROUTE_PLANNED_ON = localDatePlusDays(ammanDateString(Date.now()), 1)` — اليوم الحقيقي + 1 بالمساعدين الإنتاجيين نفسيهما (`worker/clock.ts` + `src/domain/shared/numeric.ts`) |
| `worker/tests/manage.v2.saleDetails.test.ts` | وصف المسار (`:342` قديمًا) — `plannedDeliveryOn: "2026-12-01"` | قنبلة مستقبلية: قراءة `GET /sale/{id}` تشتق الحالة من الساعة الحقيقية — كانت ستنقلب overdue بعد 2026-12-01 (بعد يومين من الإصلاح) | نفس `ROUTE_PLANNED_ON` أعلاه |

اليوم+1 (لا اليوم نفسه) يجنّب سباق منتصف الليل لو انقلب تاريخ عمّان بين حساب السطر وطلب المسار — والأصل كان مستقبلًا بأيام عند كتابته فاليوم+1 أصدق تمثيلًا للنية نفسها.

**أمر البحث الحرفي ونتيجته** (المسح الكامل لنطاق مانج):

```
rg -n '"20(2[5-9])-[01][0-9]-[0-3][0-9]"' apps/prototype-web/worker/tests/manage.v2.*.test.ts apps/prototype-web/worker/tests/manage.*.test.ts
# + فحص tests/manage وtests/domain واختبارات العميل (client/src/**/manage*) عن أي تاريخ ثابت أو ساعة حقيقية
```

النتيجة: كل الإصابات الباقية **سليمة البنية** بالتصنيف الحاكم: (أ) استدعاءات مباشرة تمرر `today` صريحًا (ساعة ثابتة متسقة داخل الاختبار — لا تعبر الساعة الحقيقية إطلاقًا)؛ (ب) تواريخ مقصودة الماضوية (مثل `windows.test.ts:105` — بيع «متأخر» مقصود يبقى متأخرًا أبدًا)؛ (ج) قيم أعمدة مخزنة تُقرأ كما هي (مثل `formReads.test.ts:493`)؛ (د) قراءات مسار بلا أي دلالة تاريخ (figures/sale-rows/reconciliations = شكل و404)؛ (هـ) E-NO-LINES/E-SALE-STATE/404 تقع قبل أي دلالة تاريخ (`saleCreate.ts:218` يرفض E-NO-LINES قبل قراءة التاريخ، وdeliver/prepayment/cost/return/cancel ترفض فقط المُسلَّم أو المُلغى — لا المتأخر)؛ (و) العميل يسقط ساعته في الاختبارات (`TrackerPage.dom.test.tsx:26` يثبّت `todayInAmman`، و`appReturn.test.ts:25` ساعة زائفة، وجلسات Profile نسبية بـDate.now) — **لا قنبلة ثالثة في كل نطاق مانج** (العامل 38 ملفًا + tests/manage وtests/domain + اختبارات العميل).

**الإيداع والبوابة:** commit `c04559fb` — `pnpm check` كاملة **exit 0**: الجذر 55 ملفًا/739 اختبارًا والتطبيق 203 ملفات/1717 اختبارًا (المصلحان: saleCreate 12/12 وsaleDetails 6/6) — الفشل القائم الوحيد المسجّل §17.0 أُغلق.

### 18.2 H2 — سكربت مسح بيانات مانج للتجربة (خطاف §14.6 حصرًا)

**السكربت:** `apps/prototype-web/scripts/manage-test-reset.mjs` — تشغيل يدوي فقط (ليس زر واجهة ولا مسار API):

- **البوابة أولًا (فشل مغلق):** لا اتصال بالقاعدة إطلاقًا قبل `MANAGE_ALLOW_TEST_RESET=1` صراحةً؛ ثم يرفض كذلك بلا مدخل حساب أو بلا `MANAGE_RESET_DATABASE_URL`.
- **المدخل:** `--account <معرف الحساب أو الإيميل>` — يُحسم الحساب أولًا (رفض للمجهول؛ رفض بالغموض لو لنفس الإيميل أكثر من حساب مع قائمة المعرفات).
- **المسح حصرًا بخطاف §14.6 الموثد:** `exportManageProject` (نسخة احتياطية ظرف كامل `micro-manage-export/2` بمعاينة SHA-256 تُكتب **قبل** المسح) ثم `deleteManageProject` بمعاينة متطابقة داخل معاملته — **لا سطر منطق حذف جديد**؛ الخطاف نفسه يمسح عائلات §3 الثلاث عشرة بترتيب FK + صف المشروع ويعيد تسليح حوارس append-only قبل الالتزام.
- **حدود بنيوية مشهودة بالاختبار:** صف الحساب نفسه (`network_identity`) باقٍ — مسح بيانات مانج لا حذف حساب؛ لا يُمسّ إلا مشروعات الحساب المحسوم وحدها؛ صفوف v1 القديمة (`manage_owner_link`/`manage_record`) نطاقها مساحة العمل وخارج الخطاف فلا تُمسّ (و0020 أسقطت `manage_record` أصلًا).

**الأمر الحرفي لك** (من جذر المستودع، Node ≥ 22.18 كما في `.nvmrc` — فك أنواع TS تلقائيًا):

```bash
MANAGE_ALLOW_TEST_RESET=1 \
MANAGE_RESET_DATABASE_URL='<رابط postgres الكامل من لوحة Neon>' \
node apps/prototype-web/scripts/manage-test-reset.mjs --account '<إيميلك الذي تدخل به للتطبيق>'
```

**من وين الرابط ومعرّف حسابك:** الرابط من لوحة Neon (console.neon.tech ← مشروعك ← Connection Details — بصيغة `postgresql://…?sslmode=require`) أو من لوحة Hyperdrive عندك في Cloudflare. المدخل الطبيعي هو **إيميلك**؛ وإن رُفض بالغموض (نفس الإيميل لأكثر من حساب) فاستخرج معرف الحساب الحرفي بـ`psql "$MANAGE_RESET_DATABASE_URL" -c "SELECT id, email FROM network_identity ORDER BY created_at;"` ومرّره بدل الإيميل. بعد كل مسح تُطبع عدادات الصفوف لكل جدول + مسار النسخة الاحتياطية، وإعادة تشغيله على حساب بلا مشروع = «لا شيء يُمسح» بخروج 0.

**الاختبار:** `apps/prototype-web/scripts/manage-test-reset.test.mjs` (5 اختبارات على القاعدة المعزولة لكل ملف؛ البذر كله عبر المسارات الحقيقية يلمس العائلات الثلاث عشرة كلها — بما فيها `absence_event` و`reconciliation`/`reconciliation_box` و`balance_line` — وتاريخ التسليم عبر المسار محسوب من ساعة عمّان الحقيقية +1 بدرس H1): (1) بلا المتغير: رفض كامل ولا صف تغيّر؛ (2) بالإيميل: المشروع + كل جدول من الـ13 = صفر بعده (لا أيتام) والنسخة الاحتياطية ظرف §14.6 صادق (format/version/digest بقيمة 64-hex)؛ (3) الحساب الآخر: مشروع كل صفوفه كما هي بالضبط وصفا الحسابين باقيان؛ (4) حساب مجهول: رفض قبل أي مسّ؛ (5) إيميل غامض لحسابين: رفض بلا مسّ، وبمعرف الحساب يعمل كما بالإيميل.

**التحقق اليدوي الفعلي تحت node مباشرة** (خارج vitest): PostgreSQL مدمج أُقلع وطُبقت عليه الهجرات الثلاثون بالترتيب ثم زُرع حساب + مشروع + صفوف؛ النتيجة الحرفية: بلا المتغير = رفض وخروج 1؛ بالمشروع = مسح بعدادات صفوف لكل جدول + ملف نسخة احتياطية واحد + بقاء صف الحساب؛ إعادة التشغيل = «لا مشروع مانج لهذا الحساب» بخروج 0.

**الإيداع والبوابة:** commit `6bf0dcd3` — `pnpm check` كاملة **exit 0**: الجذر 55/739 والتطبيق **204 ملفات/1722 اختبارًا** (الزيادة: ملف الاختبار الجديد بخمسة اختباراته).

### 18.3 H3 — الدمج مع main (بالترتيب الحرفي الذي أمرت به)

1. **البوابة على رأس الفرع قبل كل شيء:** exit 0 كاملة (18.1 و18.2 أعلاه — رأس الفرع `6bf0dcd3`).
2. **`git fetch` وحالة main:** لم تتقدم — `origin/main` = `a370557a` = نفسه merge-base (كان دُمج بالكامل في G5 بالإيداع `1dd2e11d`)، فلا دمج إضافي داخل الفرع ولا إعادة بوابة تتجاوز ما أعلاه.
3. **نقطة الرجوع:** وسم موثّق `pre-manage-v2` ← `a370557a` مرفوع إلى origin (كائن الوسم `7e85e4b6`).
4. **الدمج:** `git merge --no-ff feature/manage-v2` — إيداع الدمج **`c470f475` «Merge Manage v2»** (الأبوان: `a370557a` + `6bf0dcd3`)؛ `git diff 6bf0dcd3 c470f475` = **فارغ تمامًا** (شجرة main المدموجة تطابق شجرة رأس الفرع المدققة بالبوابة حرفيًا — لم تتقدم main فلم يُدرج أي شيء غير الفرع).
5. **البوابة على main بعد الدمج:** `pnpm check` كاملة **exit 0** — الجذر 55/739 والتطبيق 204/1722 كلها خضراء (على شجرة الدمج نفسها).
6. **الدفع:** `origin/main` = `c470f475` + `origin/feature/manage-v2` = `6bf0dcd3`.
7. **الفرع باقٍ** لم يُحذف (كما أمرت) — `pre-manage-v2` معه على origin.

### 18.4 H4 — النشر وقاعدة البيانات (بالأدلة: ملف وسطر)

**1) هل الدفع لـ main ينشر على Cloudflare لحاله؟ لا — من جهة المستودع إطلاقًا.** سير العمل الوحيد على الدفع إلى main هو `.github/workflows/ci.yml` وهو **فحوص فقط**: `on.push.branches: [main]` (`ci.yml:3-11`) وخطواته كلها تحقق (سحب ← فحص أسرار المدى `ci.yml:82-98` ← تثبيت ← audit ← `pnpm check` (`ci.yml:133-134`) ← knip (`ci.yml:142-145`) ← **رفع أثر بناء PWA للتنزيل** `micro-pwa-<هاش>` بمحتوى `apps/prototype-web/dist/public` لـ30 يومًا (`ci.yml:159-165`)) — **لا خطوة wrangler ولا أي نشر في الملف كله**. النشر الفعلي يتم عبر **ربط مشروع Cloudflare Pages عندك بالمستودع** (إعداد لوحة، خارج المستودع نهائيًا — بنية النشر نفسها: وضع متقدم `_worker.js`، `worker/README.md:3-8`). فإن كان الربط مفعلًا (وهو كذلك عندك — التطبيق المنشور مربوط بقاعدة Neon عبر Hyperdrive) فيبني Pages عندك على كل دفع إلى main ويطلق النشر من عنده؛ ولترى النتيجة: لوحة Cloudflare ← Workers & Pages ← مشروعك ← Deployments (سجل نشر main الجديد بعد الدفعة). وإن أردت النشر يدويًا دون الربط: `pnpm build` (من الجذر — يبني العميل + `_worker.js` إلى `apps/prototype-web/dist/public`) ثم الأمر القياسي خارج المستودع `npx wrangler pages deploy apps/prototype-web/dist/public --project-name='<اسم مشروعك في Pages>'`.

**2) الهجرات 0018/0019/0020 — من يطبقها ومتى؟ أنت يدويًا؛ لا أحد غيرك.** لا كود تشغيلي يطبقها: المسح الحرفي للعامل خارج الاختبارات = إشارات تعليقات فقط (`router.ts:103` وغيره)؛ الذي يطبقها آليًا هو **حزام الاختبارات وحده** (`tests/harness.ts:108-125` — على قاعدة معزولة لكل ملف اختبار)، وترويسات الهجرات الثلاث تنص حرفيًا «Repository migration ONLY — never applied to the shared Neon project by Z AI; the operator applies and verifies it»، والإجراء الموثق لك في `worker/README.md:65-74`: **الطبقة بالترتيب يدويًا** بالأمر الحرفي (من جذر المستودع):

```bash
psql '<رابط Neon الكامل>' -f apps/prototype-web/worker/db/migrations-pg/0018_manage_v2_schema.sql
psql '<رابط Neon الكامل>' -f apps/prototype-web/worker/db/migrations-pg/0019_manage_v2_idempotency.sql
psql '<رابط Neon الكامل>' -f apps/prototype-web/worker/db/migrations-pg/0020_drop_manage_record.sql
```

(الرابط من لوحة Neon ← مشروعك ← Connection Details؛ أو محرر SQL داخل لوحة Neon بنفس المحتوى. 0018 تنشئ جداول §3 مع حوارس append-only، 0019 جدول حجز idempotency، 0020 تُسقط جدول v1 القديم `manage_record` — لا بيانات حية فيها: نسخها كانت مشتقة محلية دائمًا بقرار D-1.)

**3) الإعدادات الناقصة للتطبيق الجديد — لا شيء جديد إطلاقًا لمانج v2:** مسارات مانج v2 كلها تستهلك ربط `DB` القائم وحده (`api/manageV2.ts:63,345` = `rawSqlOf(ctx.env)` فقط؛ `worker/env.ts` لا يحمل أي اسم متغير جديد لمانج). الملزِم الوحيد: **الهجرات الثلاث أعلاه على Neon** (بلاها ترجع مسارات مانج خطأ 500 لغياب الجداول). وكل ما عداه قائم مع عمل السوق/الديليفري عندك أصلًا: `nodejs_compat` (إعداد Pages مطلوب — `worker/README.md:54-59`)، وربط `DB` (Hyperdrive ← Neon)، و`MEDIA` (R2)، و`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`، ودخول Google بمنشأ الأصل نفسه — صفحات مانج في نفس SPA ودومين تسجيل الدخول نفسه فلا URIs إعادة توجيه جديدة (`worker/README.md:45-52`). وحدّ الحجم الحر مقبول: `_worker.js` = 460,897 بايت من أصل حد 1MB (خرج البناء في البوابة). **ما عليك في حسابات Cloudflare/Neon/Google إذًا شيء جديد سوى الهجرات الثلاث (خطوة 2 أعلاه)** — ولا سُجّل أي سر في المستودع ولا غُيّر أي إعداد.

### 18.5 نتائج CI الفعلية للدمج + الرشّات المسجلة (واحدة سُجلت ولم تُمسّ)

تشغيل CI الفعلي للدفع الأول ([run 1189](https://github.com/Qays7753/Micro/actions/runs/46434964171) على `c470f475`): فشل في خطوة «Verify domain and prototype» بفشلين بيئيين على نفس الشجرة التي مرّت البوابة المحلية exit 0 مرتين. دفعة الإصلاحات الأولى (`74212443` — مهلة أطول لP-72؛ رأس تشغيلها الفعلي `e535ea67`: شجرة `74212443` نفسها بلا سطر كود زائد — فوقه إيداع وثيقي صرف لأول نسخة هذا القسم) كشفت إعادة التشغيل ([run 1190](https://github.com/Qays7753/Micro/actions/runs/46439677003) محاولة 1) فشلًا ثالثًا (نقلي)، و(محاولة 2) مرّت البوابة كلها 204/204 فكشف خطوة knip (خطوة CI وحدها خارج سلسلة pnpm check المحلية) فشلًا رابعًا حقيقيًا. **الجذور الحقيقية الثلاثة عُولجت جميعًا بالإيداع `703b83e4`** (إصلاحات اختبارية/تصديرية، لا ادعاء واحد تغيّر حرفيًا):

1. **P-72 في `OpSaleForm.dom.test.tsx` (مانج — عُولج جذرها):** مهلة أطول لم تكن العلاج — إعادة الإنتاج المحلي أثبتت أن إشعار «زيادة محصَّلة» **لا يظهر أبدًا** أحيانًا: كبسة «سلّم الآن» قبل أن يتحدّد راديو «المبلغ كاملاً» الافتراضي (أثر يصل مع أرقام المسودة **غير المتزامنة**) تُوقع في فرع «بلا تحصيل» فيُسلسَل OP-DELIVER بلا collection فلا يُقرأ رفيق التسليم أصلًا ولا يظهر الإشعار. العلاج الحقيقي: **انتظار تحدّد الراديو قبل الكبسة** — النمط الموثق نفسه في الاختبار الشقيق «حفظ وتم التسليم» (أسطر 272-278 منه: نفس صنف الرشّة وثّق هناك بتدقيق ما بعد التنفيذ H1) — والمهلة أُعيدت إلى الافتراضي. الشاهد: 10/10 تشغيلات خضراء بعد الجذر مقابل فشل متكرر قبله.
2. **SRV-02/المسار المحذوف في `openFindings.security.test.ts` (فشل نقلي ECONNRESET):** مسار `migrate/apply` المحذوف (M6.5) يجيب 404 **قبل أن يُستهلك جسم الطلب الكبير** (300KB)، فيغلق workerd المقعد بينما ما زال undici يكتب الجسم — ECONNRESET كتابةً بلا أي استجابة وصلت (شوهد في CI run 1189/1190 وبمحلي 30/11/2026؛ إنتاجًا حافة Cloudflare تستوعب الطلب كاملًا). العلاج: إعادة محاولة محايدة تمامًا على هذا النقل وحده (حتى 3 محاولات، ECONNRESET فقط، لا شيء قُرئ ولا استجابة وصلت قبلها) — 14/14 تشغيلًا أخضر بعده مقابل نحو فشلٍ من كل 4 قبله.
3. **knip — تصدير ميت في `appReturn.ts:29` (فشل حقيقي كشفته محاولة 2):** `MANAGE_APP_RETURN_ABSENCE_MS` كان تصديرًا بلا أي مستهلك خارجي (يستهلكه `absenceCheckDueOnReturn` داخل الملف فقط)؛ حارس knip (خطوة CI وحدها، خارج سلسلة `pnpm check` المحلية — لذا لم يظهر في البوابات المحلية الأربع الخضراء) يرفض التصدير بلا قارئ: أُسقطت كلمة `export` وحدها والثابت باقٍ داخليًا كما هو (قيمته وتوثيقه واستهلاكه لم يتغيروا). الشاهد: `KNIP_DISABLE_RAW_TRANSFER=1 pnpm knip` محليًا exit 0 صفر إصابات بعدها.

**النتيجة النهائية للتشغيل الكامل بعد الجذور:** [run 1191](https://github.com/Qays7753/Micro/actions/runs/46447784762) على `c1bd6400` = **success كامل** — البوابة كلها (فحص أسرار المدى + audit + `pnpm check` بالجذر 55/739 والتطبيق 204/1722 + knip صفر إصابات + رفع أثر بناء PWA) خضراء على main.

**آخر فحص على آخر إيداع عند إغلاق هذا القسم:** [run 1192](https://github.com/Qays7753/Micro/actions/runs/46449743977) على `db82b19b` (إيداع الوثيقة الختامي ل§18.5 نفسها — لا سطر كود فيه) = **success كامل** أيضًا؛ فكل تشغيلات main بعد علاج الجذور الثلاثة (1191 ثم 1192) خضراء كاملة. إيداع هذه الدفعة الختامية (تسجيل البند المؤجل الثاني APP-DEF-2 وتحديث §18.7 أدناه) يُدفع بعده مباشرة، وفحصه على آخر إيداع هو الفيصل المُبلَّغ عنه برسالة التسليم.

**الرشّة الوحيدة المسجّلة غير المعالجة (بقرارك — الماركت لا يُقرّب):** API-01 في `security.hardening.test.ts` — اختبار أمن لمسار ماركت (`/api/market/quantity-check`) يطلق 70 طلبًا متتاليًا ويتوقع 429، والحد الافتراضي 60/دقيقة بنافذة ثابتة **تتصفر عند كل دقيقة جديدة** (`worker/ratelimit.ts:61-72,94-96,144`: الدلو يضم اسم النافذة فكل دقيقة صف جديد يبدأ من 1). على مشغّل CI البطيء تتوزع الطلبات على دقيقتين فلا تبلغ 60 في نافذة واحدة فيبقى الرفض false — رشّة قائمة في main نفسها قبل الدمج (وُجد في `a370557a` ونجح في [run 1188](https://github.com/Qays7753/Micro/actions/runs/45476994917) بالحظ الزمني؛ أصله إيداع `7d737e44`؛ ونجح في run 1190 نفسه). **الوصفة الحرفية لحسمها لاحقًا لو أردت (نمط موثق أصلًا في `auth.session.test.ts:277-291`):** قبل الحلقة زرع حد أدنى بالمسار الإداري — `PUT /api/admin/settings/rate.limits` بقيمة `{"quantityChecksPerMinute": 5}` ثم استرجاع الوضع السخي بعدها — فيصبح الرفض حتميًا في أي نافذة وعلى أي مشغّل بلا مساس بالادعاء.

### 18.6 الإيداعات الختامية لهذه الدفعة

| الإيداع | المحتوى |
|---|---|
| `c04559fb` | H1 — نزع القنبلة الزمنية (اختباران، البوابة exit 0: 55/739 + 203/1717) |
| `6bf0dcd3` | H2 — السكربت + اختباره الخمسة (البوابة exit 0: 55/739 + 204/1722) |
| `c470f475` | **Merge Manage v2** — دمج `--no-ff` على main (البوابة على main بعده exit 0: 55/739 + 204/1722؛ فرق شجرته عن رأس الفرع فارغ) + الوسم `pre-manage-v2` ← `a370557a` مرفوع |
| `74212443` | محاولة إصلاح أولى لP-72 بمهلة أطول (تبين لاحقًا أنها لم تعالج الجذر — تجاوزها `703b83e4`) |
| `703b83e4` | **الجذور الحقيقية الثلاثة لرشّات CI** (§18.5): انتظار راديو «المبلغ كاملاً» قبل كبسة التسليم في P-72 (نمط الاختبار الشقيق) + إعادة محاولة محايدة على ECONNRESET نقل المسار المحذوف + إسقاط التصدير الميت في appReturn.ts — لا ادعاء واحد تغيّر |
| `e535ea67` | أول إيداع لهذا الملحق: القسم 18 كاملًا (H1–H4) + تحديث TRACKER.md (سطر السجل الزمني + قسم البنود المؤجلة §5 بالبند APP-DEF-1) — البوابة أعيدت exit 0 قبل الدفع |
| `c1bd6400` ثم `db82b19b` | تحديثات الوثيقة بعد جذور الرشّات الثلاثة: §18.5/§18.6 بالقصة الكاملة ثم ختامها بتسجيل run 1191 على `c1bd6400` = success كامل — كلاهما إيداع وثيقي صرف لا كود فيه |
| إيداع هذه الدفعة الختامية | تسجيل APP-DEF-2 (knip — §18.7) في TRACKER.md §5 + تحديث §18.7 بالبندين معًا + تسجيل run 1192 على `db82b19b` (§18.5) — بوابة ما يلمسه تغيير وثيقي محليًا exit 0 (guards + operations-control + typecheck + lint + format + text-density + design-guards)، والبوابة الكاملة (الاختبارات والبناء) أعادها CI على الدفع نفسه |

### 18.7 البندان المؤجلان المسجلان في TRACKER.md (بنصّك — سُجلا ولم يُنفَّذا)

1. «زر "ابدأ من جديد" ما بيمسح بيانات مانج على السيرفر. لازم ينحسم لاحقاً مع حذف الحساب» — سُجل بقسم «البنود المؤجلة على مستوى التطبيق» في `docs/manage-v2/TRACKER.md` (البند **APP-DEF-1**، بند التطبيق الأول فيه) بمرجع هذا القسم.
2. «knip بيشتغل على CI بس، ولازم ينضاف لـ pnpm check المحلي» — سُجل بالقسم نفسه (البند **APP-DEF-2**): حارس knip خطوة CI مستقلة في `ci.yml` بعد `pnpm check` (بالأمر الموحّد `KNIP_DISABLE_RAW_TRANSFER=1 pnpm knip`) لا يستدعيها سكربت `check` المحلي في `package.json` إطلاقًا، فالتصدير الميت الذي رفضه knip في run 1190 (محاولة 2 — §18.5 أعلاه) لم يظهر في البوابات المحلية الخضراء قبله؛ ينحسم بإضافة الخطوة إلى سلسلة `check` المحلية بالأمر نفسه في دفعة قادمة بأمر المالك.

كلاهما سُجّل فقط ولم يُنفّذ في هذه الدفعة — كما أمرت.
