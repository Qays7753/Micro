# Micro Manage v2 — تقرير التدقيق الشامل (AUDIT-REPORT)

**التاريخ:** 30/11/2026 · **الرأس المدقَّق:** `8ace2af2` على `feature/manage-v2` (متزامن مع البعيد، شجرة نظيفة) · **المدقِّق:** ZAI بأمر المالك · **القاعدة:** قراءة وتشغيل فقط — **لم يُعدَّل أي كود** بهذا التدقيق.

**المراجع الملزمة:** `micro-manage-spec-final.md` (v1.1) + `micro-manage-ux-final.md` + `micro-manage-concept-final.md` + `PLAN.md`/`TRACKER.md`/`REVIEW.md`/`IMPACT.md`.

---

## 1. الحكم

**جاهز مع ملاحظات.**

البوابة الكاملة خضراء (`pnpm check` exit 0 على رأس التدقيق نفسه)، وكل الاختبارات المعيارية (S1–S9 وT1–T60) موجودة وناجحة، والحسابات اليدوية الثلاث طابقت المواصفة والنظام بالضبط، وكل القواعد الحاكمة مؤكدة بدليل. الملاحظات (§3) لا تمنع الجاهزية: أبرزها أثر فهرسة هذا التقرير نفسه (الملاحظة 1) وبندان معماريان جزئيان (§14.2 و§14.4).

---

## 2. ملخص الأرقام لكل منطقة

| # | المنطقة | ✅ | ⚠️ | ❌ | ❔ |
|---|---|---|---|---|---|
| 1 | البناء والاختبارات | 84 | 3 | 0 | 0 |
| 2 | منطق الدفتر | 27 | 1 | 0 | 0 |
| 3 | العمليات (§5) | 26 | 0 | 0 | 0 |
| 4 | الأرقام (§8/§8.2) | 15 | 1 | 0 | 0 |
| 5 | وحدة المال | 4 | 0 | 0 | 1 |
| 6 | النصوص والتنسيق | 11 | 2 | 0 | 0 |
| 7 | الرحلات والشاشات | 76 | 1 | 0 | 2 |
| 8 | حدود المكونات | 5 | 1 | 0 | 0 |
| 9 | الكود الميت والحذف | 7 | 1 | 0 | 0 |
| 10 | الأمن | 2 | 1 | 0 | 0 |
| 11 | مطابقة المواصفات (R/INV/§14) | 34 | 3 | 0 | 0 |
| **المجموع** | | **291** | **14** | **0** | **3** |

(العدّ بندًا تحقق منه بدليل؛ التفصيل في جداول كل منطقة أدناه.)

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
