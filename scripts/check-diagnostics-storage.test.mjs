import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  REGISTERED_DIAGNOSTICS_ADAPTER,
  REGISTERED_ENTRIES,
  checkDiagnosticsStorage,
  webStorageAccessSites,
} from "./check-diagnostics-storage.mjs";
import { ROOT } from "./check-runtime-cycles.mjs";

/* R11 ARCH-010 (موجة المتابعة 2026-10-15): اختبار الحارس المخصص نفسه —
 * يثبت أنه يمر على الشجرة الحية، ويرفض كل صنف وصول جديد غير مسجل
 * (مرجع مجرد، مستقبِل عام، وصول محسوب حرفي، تفكيك كائن، اسم مستعار)،
 * ولا يُخدع بالتعليقات، ويحترم المواضع المسجلة بالضبط، ويفشل على تسجيل
 * متقادم وعلى توجيه المهايئ عبر منفذ التخزين المالية/المحلية. */

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "diag-storage-guard-"));
  fs.mkdirSync(path.join(dir, "apps", "prototype-web", "client", "src", "application", "demo"), {
    recursive: true,
  });
  fs.mkdirSync(path.dirname(path.join(dir, REGISTERED_DIAGNOSTICS_ADAPTER)), { recursive: true });
  return dir;
}

function withRegisteredTree(dir) {
  for (const entry of REGISTERED_ENTRIES) {
    const target = path.join(dir, entry.file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, "export const ok = 1;\n", "utf8");
  }
}

function writeClientFile(dir, rel, content) {
  const target = path.join(dir, "apps", "prototype-web", "client", "src", rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, "utf8");
  return target;
}

function runCli(repoRoot) {
  return execFileSync(
    process.execPath,
    [path.join(ROOT, "scripts", "check-diagnostics-storage.mjs"), repoRoot],
    { encoding: "utf8" },
  );
}

describe("check-diagnostics-storage (R11 ARCH-010 dedicated guard)", () => {
  it("passes on the live repository tree with exactly the one registered entry", { timeout: 15_000 }, () => {
    const stdout = runCli(ROOT);
    expect(stdout).toContain("PASS");
    /* 370 (كانت 369 بعد ARCH-012): R11 موجة المتابعة الموحدة (2026-10-16)
     * أضافت وحدة W2b application/transfers/transferTopLevelDataKeys.ts (اشتقاق
     * المفاتيح المسموحة وحمولة الرفض — لا وصول لتخزين المتصفح) فنما عدّ
     * الملفات المزروعة 369→370؛ والتسجيل يبقى موضعًا واحدًا بالضبط (مهايئ
     * التشخيص). تحديث العدّ المتوقع هنا هو بروتوكول الراتشة نفسه (تحديث
     * بنفس الـPR مع السبب الموثق).
     * S02 (2026-10-27): وحدات القفل السبع حُذفت مع تقاعد ٠٤٢ وأُضيفت وحدات
     * حماية الاستبدال الأربع (البروتوكول، التطبيع/البصمة المنفصلان، محرك
     * قاعدة الحماية، تقاعد السجل) — العدّ المزروع صار 368؛ والتسجيل يبقى
     * موضعًا واحدًا بالضبط (مهايئ التشخيص).
     * S03 (2026-10-28): قسما الإعدادات الجديدان (بيانات المشروع — دمج
     * 038/039، وما يقدّمه مشروعك — 038) أُضيفا كملفي إنتاج مزروعين فصار
     * العدّ 370؛ التسجيل يبقى موضعًا واحدًا بالضبط (مهايئ التشخيص).
     * S04 (DOC-013، 2026-10-28): سجل رصد الأرصدة (cashObservation) أُضيف
     * كملف إنتاج مزروع فصار العدّ 371؛ التسجيل يبقى موضعًا واحدًا
     * بالضبط (مهايئ التشخيص).
     * S04 (لاحق، DOC-013): خدمة العدّ المستقلة (cashCountService) أُضيفت
     * كملف إنتاج مزروع فصار العدّ 372؛ والتسجيل يبقى موضعًا واحدًا بالضبط. */
    /* S05 (DOC-014، 2026-10-29): +counterpartyCommitGuard.ts (حد كتابة الأطراف
     * عند التخزين — لا وصول لتخزين المتصفح) فنما العدّ 372→373؛ بروتوكول
     * الراتشة نفسه (تحديث بنفس الـPR مع السبب الموثق). */
    /* S07-MR-001 (DOC-016، 2026-10-30): +inventoryCommitGuard.ts (حارس التزام
     * المخزون النقي — بصمات CAS داخل حد الكتابة وحتمية داخل الحد؛ لا وصول
     * لتخزين المتصفح) فنما العدّ 373→374؛ بروتوكول الراتشة نفسه (تحديث
     * بنفس الـPR مع السبب الموثق — أمر S08 القسم ١ المنشور في 73c1a344). */
    /* S08 (DOC-017، 2026-10-30): +assetCommitGuard.ts (حارس التزام أحداث/سجلات
     * الأصول النقي — بصمات CAS داخل حد الكتابة وحتمية داخل الحد؛ لا وصول
     * لتخزين المتصفح) فنما العدّ 374→375؛ بروتوكول الراتشة نفسه (تحديث
     * بنفس الـPR مع السبب الموثق — أمر S08 المنشور في 73c1a344). */
    /* S10 (DOC-019، 2026-10-31 — أمر b56967d8): +13 ملف إنتاج مزروعًا في
     * client/src — بيت أدوات التخطيط التطبيقي (planning/index.ts،
     * planningToolsService.ts) ومكوناته الثلاثة (LegacyEstimateEditor،
     * PlanningGroupEditor، SavedCalculations) وصفحات T02–T05 الأربع
     * (HourValue، SalesQuantity، InvoiceShare، IdeaReview) ونوعا التخزين
     * (planningCalculationTypes.ts، costItemTypes.ts) وكعب اختبار الحد
     * (planningCalculatorTestHarness.ts — نمط formDraftTestHarness؛ لا
     * وصول لتخزين المتصفح) وplanningCalculationLifecycle.ts (دورة الحفظ
     * الكسولة المنفصلة لميزانية الدخول) فنما العدّ 375→388؛ بروتوكول الراتشة نفسه
     * (تحديث بنفس الـPR مع السبب الموثق)؛ التسجيل يبقى موضعًا واحدًا
     * بالضبط (مهايئ التشخيص).
     * S10-MR-001 (أمر S11 عند b33a8877، 2026-10-31): 388→389 — نواة قرار
     * التزام حساب التخطيط المشتركة costEstimateCommitGuard.ts (نقي بلا
     * وصول تخزين)؛ نفس البروتوكول.
     * S11 (DOC-020، 2026-10-31): 389→390 — نواة قرار التزام كتابة البيع
     * المشتركة directSaleCommitGuard.ts (نقية بلا وصول تخزين)؛ نفس
     * البروتوكول ولا موضع تسجيل جديد.
     * S11 (DOC-020، 2026-10-31 — إكمال): 390→391 — خدمة التطبيق الكسولة
     * directSaleMovements.ts (client/src؛ نقية بلا وصول تخزين)؛ نواة
     * المجال movements.ts تحت src/domain خارج نطاق مسح client/src لهذا
     * الحارس (تغطيها حراس المجال الأخرى)؛ نفس البروتوكول ولا موضع
     * تسجيل جديد. */
    /* S12 fix-first (أمر 2158b0fc §5، 52885e78): 391→392 — حارس نية إنشاء
     * الاتفاق الكنوني (storage/local/agreementCreationIntentGuard.ts — طبقة
     * تخزين نقية بلا وصول تخزين متصفح؛ إصلاح S12-FIN-001)؛ تحديث الدبوس
     * نفس-الـPR مع بقية تثبيتات شريحة S13.
     * S13 (DOC-022 / WS-238 — أمر 2158b0fc §6، 1f3fdaf8): 392→396 — الملفات
     * الإنتاجية الجديدة لشريحة S13 (scheduleReads وscheduleReadsTestHarness
     * وscheduleProposal وunifiedFollowUpService — كلها نقية بلا وصول تخزين
     * متصفح)؛ نفس البروتوكول ولا موضع تسجيل جديد. */
    /* S14 (DOC-023): ثلاثة ملفات جديدة (المنسق وكعب اختباره ووحدة الحد) — 396 ← 399. */
    /* S15 (DOC-024 — تنفيذ S15 بالأمر الموحد، نفس-الـPR): 399 ← 393 —
     * صافي ستة ملفات إنتاج (في نطاق هذا الحارس) غادرت الشجرة مع تنفيذ S15:
     * عائلة المشاركة ببابها (share/index.ts وshareMessageService.ts و
     * SharePreview.tsx — إلغاء 040 بلا بديل)، وreadShortCashHorizon
     * (تأجيل 021 بلا مستهلك)، وصفحات المالية المُستبدلة (CorrectionsLayer
     * وDepositsLayer وFinanceMore.tsx مقابل لوحة الوظائف الجديدة ملفًا
     * واحدًا) — لا موضع تسجيل جديد ولا استثناء إضافي؛ نفس البروتوكول.
     * (ملكات المجال owner-safe-withdrawal الثلاث خارج نطاق عدّ هذا الحارس
     * — تقاعدها محسوس في حراس المجال.) */
    /* S16 (UNIT-043): صفحة التوصيل + وحدة حالة الخدمات — 393 -> 395. */
    /* S17 (DOC-026): وحدة حدود موارد الاستيراد + قسم فحص البيانات داخل
     * الإعدادات مقابل تقاعد صفحة ToolsIntegrity — 395 -> 396 (صافي +1). */
    /* إغلاق فجوات §17 (WS-249، 2026-11-12): صفحة طابور مراجعة التوصيل
     * (DeliveryReviewQueue.tsx — OD17/OD22/OD28–OD31) — 415 -> 416؛
     * (EX-D21/EX-D19 Phase B 2026-11-14: NetworkSessionContext + AskMicro + askMicroService) — 416 -> 419؛
     * نقية بلا أي وصول تخزين متصفح؛ لا موضع تسجيل جديد ولا استثناء.
     * (Stage C S13 — أمر المالك 2026-11-14، DOC-038/WS-249): تقاعد وحدة
     * futureServices.ts الميتة (إعلانات «قريبًا» لخدمات حية بلا مستهلكين —
     * R5-7) — 419 -> 418؛ لا موضع تسجيل جديد ولا استثناء.
     * (Workstream A DOC-039/WS-249 — أمر المالك 2026-11-14): وحدة عرض
     * bookingSummaryText.ts الجديدة (R1-17 — سطرا ملخص القرار على بطاقات
     * الحجز) — 418 -> 419؛ نقية بلا أي وصول تخزين متصفح. */
    /* أمر «مواعيد الدفع» (د2/الإغلاق، DOC-067، 30/12/2026): 443→444 — ملف إنتاجي واحد جديد (شاشة المواعيد PaymentDatesPage.tsx)؛ العدد مقيس من الحارس على الشجرة الحية. */
    /* أمر «استرجاع المشروع» 01/01/2027 (WS-278/DOC-080): 468→471 — ثلاثة ملفات إنتاج عميلية جديدة (SettingsProjectRestoreSection.tsx وuseProjectRestore.ts وprojectRestoreService.ts) بلا أي وصول تخزين متصفح؛ لا موضع تسجيل جديد ولا استثناء. */
    expect(stdout).toMatch(
      /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263) وأمر «راجع
       * فلوسك» (ر4/الإغلاق، DOC-063، 30/12/2026): 441→444 — خدمة المركز
       * الواحدة ownerNotificationCenter.ts في بيت المالك، وشاشة المراجعة
       * MoneyReviewPage.tsx وجسر رجوع النماذج formReturn.ts — كلها ملفات
       * إنتاج عميلية بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد؛ العدد
       * مقيس من الحارس على الشجرة المدمجة. */
      /* دمج «أبلغ عن مشكلة» فوق main عند 4f6af2f5 (30/12/2026): 447→453 — «مواعيد الدفع» على main أضافت ملفًا واحدًا (PaymentDatesPage.tsx) فوق 446 المشتركة، وأمر «أبلغ عن مشكلة» أضاف ستة ملفات إنتاج عميلية (خدمة البلاغات وبابها ونموذج البلاغ ومدخل الإعدادات وقسمها وصفحة الإدارة)؛ العدد مقيس من الحارس على الشجرة المدموجة. */
      /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027 (DOC-078/WS-276): 461→465 — أربع ملفات إنتاج عميلية جديدة (صفحة إدارة المساعد الذكي AdminAskPage.tsx وأجزاؤها المقسولة AdminAskSections.tsx وخدمتها admin/askAdminService.ts وقوائم نصوصها adminAskLabels.ts) نقية بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد؛ العدد مقيس من الحارس على الشجرة. */
      /527 ملف إنتاج/ /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): 517→527 — عشرة ملفات إنتاج جديدة لقالب النماذج (القالب وسطر الأثر وخطافاته وأجسام حفظ البيع ومدخل أثر الخادم) بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد. مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 507→517 — عشرة ملفات إنتاج عميلية جديدة للمركز (صفحة المركز ومكوّنات البطاقة والورقة والمعاينة والبوابة وشريط الرسالة وبيت controlCenter وخدمته)؛ وموضع مسجل جديد (13) */ /* أمر النسخ الليلي المشفّر — الفرع البديل (DOC-081/WS-279) 2/1/2027: 505→507 — ملفان إنتاجيان عميليان (pages/admin/AdminBackupCard.tsx وapplication/admin/backupService.ts) بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد؛ العدد مقيس من الحارس. */ /* دمج main (PR #510 «استرجاع المشروع») 01/01/2027: 502→505 — ملفات الاسترجاع الثلاثة. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح7، DOC-079/WS-277، 01/01/2027): 496→502 — ستة ملفات إنتاج عميلية جديدة (منسّق المحادثات ونصوصها ومنسّق قسم الإعدادات ونصوصه في بيت ask، ومكوّن القائمة AskHistoryList ومكوّن القسم SettingsAssistantSection)؛ كلها بلا أي وصول لتخزين المتصفح من المكوّنات ولا موضع تسجيل جديد. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح6، DOC-079/WS-277، 01/01/2027): 492→496 — أربعة ملفات إنتاج عميلية جديدة (منسّق الصوت وباب تسجيل المتصفح ونصوصه في بيت ask، ومكوّن الصوت AskVoice.tsx)؛ كلها بلا أي وصول لتخزين المتصفح ولا موضع تسجيل جديد. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح5، DOC-079/WS-277، 01/01/2027): 486→492 — ستة ملفات إنتاج عميلية جديدة (منسّق المساعد وقواعده ونصوصه وعقدا رسائله وعقد طريق السؤال في بيت ask، ومكوّن المساعد AskAssistant.tsx)؛ كلها بلا أي وصول لتخزين المتصفح ولا موضع تسجيل جديد. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح4, DOC-079/WS-277، 01/01/2027): 481→486 — خمسة ملفات إنتاج عميلية جديدة (نموذج بطاقة التسجيل وقيم أجوبته وفحصه في بيت ask، ومنسّق الحفظ askRecording.ts الذي يستدعي دالة الحفظ المحقونة، ومكوّن البطاقة AskCardView.tsx)؛ كلها بلا أي وصول لتخزين المتصفح. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح1–ح3، DOC-079/WS-277، 01/01/2027): 468→481 — ثلاثة عشر ملف إنتاج عميلياً جديداً (بيت التطبيق ask: المتحكّم والمحادثة والحالة والسؤال والشرح والبداية والأزرار والنصوص والخيط والشبكة؛ ومكونات الشاشة AskScreen وAskStart وaskMask؛ والصفحة AskMicro)؛ كلها نقية بلا أي وصول لتخزين المتصفح، ولا موضع تسجيل جديد ولا استثناء. */ /* دمج PR #508 01/01/2027: 465→468 — ملفات التسجيل الثلاثة في فرع الفهم. */ /* دمج origin/feat/number-explanations (f1177072 — PR #503) فوق fix/admin-corrections بعد دمج origin/main (913dfa00 — PR #501)، 31/12/2026: 460→461 — lib/settingsAnchors.ts (ش4، DOC-074) فوق 458 في main (شاشة «مكوناتي») وملفَي أمر «تصحيحات لوحة الإدارة» (DOC-075) — كلها بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد؛ العدد مقيس من الحارس على الشجرة المدموجة. */ /* أمر «سبب تغيّر الربح، ونصوص المالية والحساب، وتنبيه حساب Google» (DOC-074/WS-272، 31/12/2026): 457→458 — lib/settingsAnchors.ts (مرساة مكان زر «نزّل نسخة من بيانات مشروعك»، ش4) ملف إنتاج عميلي نقي بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد؛ العدد مقيس من الحارس على الشجرة. */ /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (DOC-075): 458→460 — ملفان إنتاجيان عميليان جديدان (components/delivery/AdminBookingMoney.tsx وpages/delivery/AdminBookingEvents.tsx) بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد. */ /* دمج أمر «المكونات المحفوظة» فوق main عند d699b5a1 (31/12/2026): 457→458 — ملف إنتاج عميلي واحد (شاشة «مكوناتي» SavedComponentsPage.tsx) فوق شجرة main المدموجة عند d699b5a1؛ العدد مقيس من الحارس على الشجرة المدموجة. */ /* دمج main (PR #499) في DOC-072/WS-270، 31/12/2026: 455→457 — MessageSheet.tsx وwhatsappMessage.ts فوق ملفي البحث. */ /* أمر «البحث داخل الصفحات» (30/12/2026، DOC-071/WS-269): 453→455 فوق شجرة «أبلغ عن مشكلة» المدموجة — ملفان إنتاجيان عميليان (application/searchText.ts وcomponents/manage/SearchField.tsx) نقية بلا أي وصول تخزين متصفح؛ العدد مقيس من الحارس على الشجرة المدموجة. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 446→452 — ستة ملفات إنتاج عميلية جديدة فوق دمج main (خدمة البلاغات وبابها ونموذج البلاغ ومدخل الإعدادات وقسمها وصفحة الإدارة). */ /* أمر «مواعيد الدفع» (د2/الإغلاق، DOC-067، 30/12/2026): 446→447 فوق شجرة «تم الحفظ» المدموجة — ملف إنتاجي واحد جديد للفرع (شاشة المواعيد PaymentDatesPage.tsx)؛ العدد مقيس من الحارس على الشجرة المدموجة النهائية. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): 444→446 — ملفان إنتاجيان عميليان (مخزن رسالة الحفظ saveNotice.ts وبابه manage/index.ts) بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد. */ /* ح3 (أمر pre-trial-hardening 28/12/2026): 437→440 — ثلاثة ملفات إنتاج عميلية (وحدة إرسال الأعطال crashReporter وخدمة قائمة الأعطال وصفحة /admin/errors)؛ الثلاثة بلا أي وصول تخزين متصفح ولا موضع تسجيل جديد. */ /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): 437→438 — مكوّن الحارس المشترك useBeforeUnloadGuard.ts أُضاف لنماذج مانج (+1)؛ مقيس من الحارس. */ /* M-24 (إغلاق الجولة الثانية، 28/12/2026): 440→437 — الملفات الميتة الأربعة حُذفت (formDraftTestHarness وFormDraftRestoreBanner وuseFormDraft وG5DeclarationEditor − 4) ومكوّن الحالات المشترك PageStates أُضاف مع M-23 (+1)؛ العدد مقيس من الحارس على الشجرة الحية. */ /* دمج التموين فوق دمج العموم (أمر المتابعة 27/12/2026): 434→440 — ستة ملفات تمويل إنتاجية فوق الأربعة والثلاثين بعد دمج العموم؛ العدد مقيس من الحارس على الشجرة المدمجة */,
    ); /* M1.3 (حدود النطاق / IMPACT S3 — أمر تنفيذ المرحلة ١، 2026-11-26): 437→436 — حذف ملف البطاقة components/ask/AskDraftCard.tsx (إزالة المسودة المالية من «اسأل Micro» حتى إعادة تصميمها على النظام الجديد)؛ الملف كان خاليًا من التسجيل والتخزين أصلًا فلا موضع تسجيل ولا استثناء يتغير. Post-Group 6 continuous completion (DOC-041، 2026-11-22 — أمر المالك 7593b9c4): 427→436 — وحدة لوحة المشرف المنفصلة (adminPanelService + باب application/admin + AdminPanel/AdminUserSearch/AdminCancelBooking — G02/Q129) وطبقة Ask Micro محايدة المزود (askPolicy + بطاقة المسودة AskDraftCard — §5)؛ كلها قراءات وأوامر خادمية موثقة، لا وصول لتخزين المتصفح إطلاقًا؛ التسجيل يبقى موضعًا واحدًا بالضبط. */
    /* EX-D23 M3+M6 (DOC-040، 2026-11-14): 419→422 — خدمة Manage المتصلة وقسمها وحارس الوضع. Post-Group 6 W1 (DOC-041، 2026-11-21): 422→424 — مكونا ملف الحساب (بطاقة إنشاء المشروع وقسم جلسات الأجهزة). Post-Group 6 W3 (DOC-041، 2026-11-21): 424→425 — قسم تنبيهات Web Push أفضل الجهد في ملف الحساب (G09 د-6؛ لا وصول لتخزين المتصفح — إذن المتصفح واشتراك الخادم فقط). Post-Group 6 continuous completion (DOC-041، 2026-11-22 — أمر المالك 7593b9c4): 425→427 — خدمة دورة الأدوار (accountRolesService) وقسم «أدوارك» في ملف الحساب (RolesSection — G01 دورة الدور)؛ كلاهما أوامر خادمية موثقة فقط، لا وصول لتخزين المتصفح إطلاقًا؛ التسجيل يبقى موضعًا واحدًا بالضبط. */
    const { ok, stats } = checkDiagnosticsStorage(ROOT);
    expect(ok).toBe(true);
    /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): +1 — سجل عمليات البحث
     * الأخيرة على الجهاز (M-16) صار الموضع المسجل الثالث بسابقة diagnostics
     * المحلي نفسها؛ والعدد 291→312 بملفات الموجة الإنتاجية الجديدة. */
    expect(stats.registeredEntries).toBe(
      13,
    ); /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 12→13 — علامة إغلاق رسالة المستخدمين على الجهاز (application/controlCenter/announcementDismissal.ts — البند 4) موضع مسجل جديد بمفتاح واحد بلا بيانات شخصية. */ /* أمر باقي السوق (DOC-056، 27/12/2026): 11→12 — سجل «شاهدتها مؤخراً» على الجهاز (market/marketRecentViewed.ts — سوق-47) سجل موضعاً موثقاً بنمط سجل البحث نفسه (R11-W1A-NF-001). */ /* المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — بند #31، فحوص ما قبل الـPR 27/12/2026): 10→11 — إجابات بطاقات «العودة بعد الانقطاع» في تخزين الجلسة (returnFlowAnswers.ts بمفتاح حدث الانقطاع) سجلت موضعًا بالضبط بنمط المواضع المسجلة (R11-W1A-NF-001). */ /* M-11 (أمر حماية البيانات والتوصيل 26/12/2026، DOC-053): 9→10 — آخر اختيار «الواجهة النشطة» على هذا الهاتف (micro.shell.activeSurface.v1 في application/session/activeSurface.ts) سجل موضعاً عاشراً موثقاً بنمط علامة آخر حساب نفسه؛ يُتحقق منه مقابل الجلسة عند كل فتح ويُمسح عند الخروج الناجح. */ /* المرحلة 1 (خ3 — أمر المالك 25/12/2026، DOC-047): 8→9 — علامة آخر حساب داخل على هذا الهاتف (micro.session.last-identity.v1 في application/session/accountIdentityTransition.ts) سجلت موضعاً تاسعاً موثقاً بنمط مهايئ الطابور نفسه؛ تُنسى عند الخروج الناجح ولا تُمسح عند انتهاء الجلسة وحده. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 2، نفس-الـPR 16/12/2026): 7→8 — مسودة المحرر على الجهاز عند الانقطاع (S-06) سجلت موضعاً ثامناً موثقاً بنمط علامة مشاهدات الجلسة نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 5→7 — الفعل المعلّق بعد الدخول (M-12) وعلامة ورقة الوصول لليوم (M-15) سجلا موضعين سادساً وسابعاً موثقين بنمط الرقم المحفوظ نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 4→5 — علامة مشاهدات الإعلان في الجلسة (POST /view مرة لكل جلسة لكل إعلان) سجل موضع خامس موثق بنمط الرقم المحفوظ نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 2 و4، نفس-الـPR 16/12/2026): 3→4 — الرقم المحفوظ على الجهاز لكل إعلان بعد أول ضغطة تواصل (MK-17) سجل موضع رابع موثق بنمط سجل البحث نفسه. */
    expect(stats.exemptedSites).toBeGreaterThanOrEqual(1);
  });

  it("ARCH-012: a reintroduced legacy drafts adapter is no longer registered and is rejected", () => {
    /* R11 ARCH-012 (2026-10-15): التقاعد أزال التسجيل التراثي — إعادة إدخال
     * مهايئ مسودات تراثي في طبقة التطبيق (المسار القديم نفسه أو أي جار)
     * خرق غير مسجل يُرفض فورًا؛ الاستثناء لا يعود إلا بقرار مالك جديد
     * يوسع التسجيل صراحةً. */
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "application/drafts/legacyFormDraftMigration.ts",
      [
        "export function browserLegacyFormDraftStorage() {",
        "  return globalThis.localStorage;",
        "}",
        "",
      ].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(
      violations.some(
        v => v.rule === "unregistered-web-storage-access" && v.key.includes("legacyFormDraftMigration.ts:2"),
      ),
    ).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects a new unregistered direct globalThis.localStorage access in an application service", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "application/demo/demoService.ts",
      [
        "export function bad() {",
        "  const storage = globalThis.localStorage;",
        "  return storage.getItem('x');",
        "}",
        "",
      ].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("unregistered-web-storage-access");
    expect(violations[0].key).toContain("application/demo/demoService.ts:2");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects a bare sessionStorage reference (abstract identifier, no receiver)", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "application/demo/sessionLeak.ts",
      ["export function bad() {", "  return sessionStorage.getItem('x');", "}", ""].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.key.includes("sessionLeak.ts:2"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects a window.localStorage access (receiver variant)", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "components/Demo.tsx",
      ["export function Demo() {", "  return window.localStorage;", "}", ""].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.key.includes("components/Demo.tsx:2"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects the computed literal access variant globalThis['localStorage']", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "lib/computed.ts",
      ["export function bad() {", "  return globalThis['localStorage'];", "}", ""].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(
      violations.some(v => v.key.includes("lib/computed.ts:2") && v.key.includes("computed literal access")),
    ).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects the object destructuring alias variant", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "application/demo/destructure.ts",
      ["export function bad() {", "  const { localStorage: ls } = globalThis;", "  return ls;", "}", ""].join(
        "\n",
      ),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(
      violations.some(v => v.key.includes("destructure.ts:2") && v.key.includes("object binding pattern")),
    ).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects the const-alias of the bare global (identifier aliasing)", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "application/demo/alias.ts",
      ["export function bad() {", "  const ls = localStorage;", "  return ls;", "}", ""].join("\n"),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.key.includes("alias.ts:2"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects optional-chaining globalThis?.localStorage (formatting variant)", () => {
    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(
      dir,
      "pwa/optional.ts",
      ["export function bad() {", "  return globalThis?.localStorage?.getItem?.('x') ?? null;", "}", ""].join(
        "\n",
      ),
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.key.includes("pwa/optional.ts:2"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("is not fooled by comments or unrelated property names, and allows the registered adapter's own access", () => {
    const sites = webStorageAccessSites(
      "x.ts",
      [
        "// globalThis.localStorage mentioned in a comment only",
        "/* const ls = localStorage; */",
        "export type S = { getItem(k: string): string | null };",
        "export const key = 'micro.diagnostics.v1';",
        "export function storageUnavailable() { throw new Error('diagnostics storage unavailable'); }",
        "",
      ].join("\n"),
    );
    expect(sites).toHaveLength(0);
  });

  it("accepts the registered diagnostics adapter file's real access but flags the same access one directory away", () => {
    const adapterContent = fs.readFileSync(path.join(ROOT, REGISTERED_DIAGNOSTICS_ADAPTER), "utf8");
    const sites = webStorageAccessSites(REGISTERED_DIAGNOSTICS_ADAPTER, adapterContent);
    expect(sites.length).toBeGreaterThanOrEqual(1);
    expect(sites.every(s => s.kind === "global-receiver property access")).toBe(true);

    const dir = tempRepo();
    withRegisteredTree(dir);
    writeClientFile(dir, "storage/diagnostics/impostor.ts", "export const ls = globalThis.localStorage;\n");
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.key.includes("storage/diagnostics/impostor.ts"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("fails on a stale registration (registered entry left the tree)", () => {
    const dir = tempRepo();
    const target = path.join(dir, REGISTERED_DIAGNOSTICS_ADAPTER);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    /* لا ننشئ المهايئ المسجل إطلاقًا — التسجيل متقادم */
    writeClientFile(dir, "application/demo/ok.ts", "export const ok = 1;\n");
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.rule === "registered-entry-stale")).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("fails when the diagnostics adapter is routed through the financial/local storage port (boundary separation)", () => {
    const dir = tempRepo();
    for (const entry of REGISTERED_ENTRIES) {
      const target = path.join(dir, entry.file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "export const ok = 1;\n", "utf8");
    }
    const target = path.join(dir, REGISTERED_DIAGNOSTICS_ADAPTER);
    fs.writeFileSync(
      target,
      [
        "import type { PrototypeLocalStore } from '@/storage/local/types';",
        "export function bad(store: PrototypeLocalStore) { return store; }",
        "export const ls = globalThis.localStorage;",
        "",
      ].join("\n"),
      "utf8",
    );
    const { ok, violations } = checkDiagnosticsStorage(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.rule === "diagnostics-adapter-routed-through-local-storage-port")).toBe(
      true,
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
