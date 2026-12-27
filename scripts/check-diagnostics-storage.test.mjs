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
    expect(stdout).toMatch(
      /428 ملف إنتاج/ /* أمر باقي السوق (DOC-056، فحوص ما قبل الـPR 27/12/2026): 422→428 — ستة ملفات إنتاج جديدة في بيت السوق: browseCardView.ts (سوق-50 التحويل الموحد) وMarketSkeleton.tsx (سوق-68 هياكل التحميل) وuseMarketReturnMemory.ts وmarketSavedStore.ts (نقلهما من طبقة التطبيق إلى المكوّنات — حدود الاستيراد) وmarketRecentViewed.ts (سوق-47 سجل المشاهدة — وصول localStorage الوحيد الجديد موضع مسجل) وmarketTabReturn.ts (سوق-48 — بلا وصول تخزين)؛ التسجيل موضع واحد بالضبط كالمعتاد. */ /* المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — فحوص ما قبل الـPR 27/12/2026): 418→422 — باب إجابات تدفق العودة (manage/returnFlow/{index,returnFlowAnswers}.ts) ووحدتا الروابط (components/manage/formLinks.ts) وصفحات البنود الجديدة (OpCollectPage.shortfall وmanage.phase2c.dates وReturnFlow وPwaRuntimeNotice) دخلت الشجرة؛ وصول التخزين الوحيد في returnFlowAnswers.ts موضع مسجل بالضبط. */ /* M-11 (أمر 26/12/2026، DOC-053): 416→418 — ملفا الواجهة النشطة ووجهة الفتح (application/session/activeSurface.ts وصفحة SurfaceRootPage.tsx — لا وصول تخزين متصفح في الصفحة؛ الوصول الوحيد في الخدمة موضع مسجل بالضبط)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* المرحلة 1-أ (أمر المالك 25/12/2026، DOC-047): 410→416 — ملفا M-01 (networkSessionFetch.ts وConnectionFailedState.tsx — منطق الجلب الموحد وشاشة تعذر الاتصال، لا وصول تخزين متصفح) وأربعة ملفات خ2/خ3 (بيت الجلسة application/session/{accountSignoutClearance,index,accountIdentityTransition}.ts وباب التخزين storage/local/accountStoreClearance.ts — وصول localStorage الوحيد في accountIdentityTransition.ts موضع مسجل بالضبط)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17/DOC-046، نفس-الـPR 24/12/2026): 409→410 — وحدة حالة تقويم الطلبات النقية (application/manage/ordersCalendarState.ts — دالة نقية بلا أي وصول لتخزين المتصفح) دخلت الشجرة؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* أمر ما قبل الإطلاق 6.7 (23/12/2026): 408→409 — خطاف حوار أوراق التوصيل sheetDialogA11y.ts (SYS-50؛ تركيز وEsc فقط، لا وصول تخزين)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* أمر ما قبل الإطلاق 6.6 (23/12/2026): 407→408 — LoadingState.tsx أولية التحميل الواحد (SYS-46؛ ورقة بلا أي وصول لتخزين المتصفح)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* أمر ما قبل الإطلاق 6.3 (23/12/2026): 403→407 — أربعة ملفات إنتاجية لجرس إشعارات المالك ومركزه الموحّد (application/owner/{ownerNotifications,index}.ts وcomponents/layout/OwnerNotificationsBell.tsx وpages/OwnerNotifications.tsx — كلها قراءة واجهات/شبكة بلا أي وصول لتخزين المتصفح)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* أمر ما قبل الإطلاق 6.2 (23/12/2026): 402→403 — وحدة مشاركة ملف السائق (application/delivery/shareDriverProfile.ts — navigator.share وnavigator.clipboard وwindow.location فقط، لا وصول لتخزين المتصفح) دخلت الشجرة؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026 — إصلاح فشل CI على ba8a2ded عند text-density): 398→402 — سطر 4.6 المنسي قسم السجل الأمني الجديد (components/profile/SecurityLogSection.tsx — فشل CI عند text-density أخفى تحديث التثبيت فتُكمل هنا) وثلاثية كتالوج نصوص ملف الحساب (application/profile/strings/{keys,ar,index}.ts — قراءة صرفة)؛ كلها بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 5، نفس-الـPR 20/12/2026): 397→398 — وحدة إذن الإشعارات بعد الإضافة (application/market/marketInstallNotifications.ts — §19.1/G-05) دخلت الشجرة بلا أي وصول لتخزين المتصفح (قراءة Notification.permission النقية وطلب الإذن عبر حوار المتصفح ذاته)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 3، نفس-الـPR 20/12/2026): 399→397 — ملفا خدمة السوق القديم للعميل (application/market/{marketService,marketEstimate}.ts) غادرا الشجرة مع حذف السوق القديم (بقية ملفات الخطوة 3 في العامل خارج مسح هذا الحارس)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1، أمر إصلاح المالك 20/12/2026): 402→399 — الثلاثة ملفات الإنتاجية المحذوفة بالتبديل (pages/MarketReview.tsx وpages/MarketListingEditor.tsx وcomponents/market/AdminListingReadView.tsx) غادرت الشجرة بأمر الخطوة 1؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوتان 2 و3، نفس-الـPR 19/12/2026): 394→402 — الثمانية ملفات الإنتاجية الجديدة لشاشة مراجعة السوق (صفحة الإطار AdminMarketPage وأجزاؤها السبعة: قائمة الإعلانات وشاشة قرارها ومعاينتها وتبويبا البلاغات والتوثيق والأقسام ونماذج الأقسام المفصولة — كلها قراءة وأوامر HTTP عبر باب الشبكة حصراً) دخلت الشجرة بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026): 393→394 — خدمة شاشة مراجعة السوق العميلية (application/admin/marketAdminService.ts) دخلت الشجرة بلا أي وصول لتخزين المتصفح (قراءات وأوامر HTTP عبر باب الشبكة حصراً)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): 391→393 — ملفا كتالوج نصوص شاشة الإدارة المفصلان (application/market/strings/{wave7Keys,wave7Ar}.ts — DOC-034: قراءة صرفة) دخلا الشجرة بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3 جزء 5 — قسما راتشة الحجم، نفس-الـPR 19/12/2026): 389→391 — ملفا أجزاء الموجة 6 (pages/market/marketHomeWave6.tsx لأجزاء رأس M-01 وmarketMyListingsWave6.tsx لورقتي S-4/S-10) دخلا الشجرة بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3 جزء 4، نفس-الـPR 19/12/2026): 387→389 — الصفحتان الجديدتان للخطوة 3 (M-11 pages/market/MarketSaved.tsx ومركز التنبيهات MarketNotifications.tsx — رُفعتا قبل ربطهما بالمسارات بنمط البروتوكول نفسه) دخلتا الشجرة بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3 جزء 1، نفس-الـPR 19/12/2026): 385→387 — الورقتان الجديدتان للخطوة 3 (S-04 pages/market/marketVerificationSheet.tsx وS-10 pages/market/marketInstallInviteSheet.tsx — أجزاء عرض رُفعتا قبل ربطهما بنمط البروتوكول الموثق) دخلتا الشجرة بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 18/12/2026): 378→385 — سبعة ملفات client/src إنتاجية جديدة كلها بلا أي وصول لتخزين المتصفح: خدمتا المحفوظة والتنبيهات (application/market/{marketSaved,marketNotifications}.ts — تعيين وإزالة وتعليم idempotent عبر باب الشبكة) وخدمتا التوثيق والدعوة (marketVerification.ts وmarketInstallInvite.ts) ومشتقات عرض التنبيهات النقية (marketNotificationsView.ts — التجميع ونصوص الجزء 9) وكتالوج الموجة المفصول (strings/{wave6Keys,wave6Ar}.ts — DOC-034: قراءة صرفة)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4، نفس-الـPR 18/12/2026): 373→378 — ستة ملفات client/src إنتاجية جديدة كلها بلا أي وصول لتخزين المتصفح (صفحة إعلاناتي S-01 pages/market/MarketMyListings.tsx وأجزاؤها الأربعة المفصولة: أوراق الصف وأوراق التأكيد marketMyListingsSheets.tsx وورقة التحديث السريع S-02 marketMyListingsQuick.tsx بورقة الخيار marketMyListingsOption.tsx وأجزاء العرض marketMyListingsParts.tsx ومدقق التحديث السريع marketValidationQuick.ts) مع حذف مساحة المورد القديمة MarketVendorWorkspace.tsx (-1، سجل الحذف M1.9/D-10)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4 جزء 1): 371→373 — ملفا مكوّني صف إعلاناتي (شارة الحالة ListingStatusBadge وصف الإعلان OrderRow — components/market) كلاهما عرض خالص بلا أي وصول لتخزين المتصفح؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 3، نفس-الـPR 16/12/2026): 367→371 — أربعة ملفات client/src إنتاجية جديدة كلها بلا أي وصول تخزين متصفح: خدمة إعلاناتي ومشتقات عرضها النقية (application/market/{marketMyListings,marketMyListingsView}.ts) وكتالوجها المفصول (strings/{myListingsKeys,myListingsAr}.ts — DOC-034). */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 4، نفس-الـPR 16/12/2026): 357→367 — عشرة ملفات محرر النشر S-05 الجديدة في pages/market (الصفحة وحالتها ورسائلها وأجزاء خطواتها الثلاثة وأوراقها وأقسامها الثلاثة المفصولة بعد دخول الصفحة شريط WATCH: الساعات والمعاينة وبيانات المورد) كلها بلا أي وصول تخزين متصفح (مسودة الانقطاع المسجلة وحدها في وحدتها). */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3، نفس-الـPR 16/12/2026): 351→357 — ستة ملفات client/src إنتاجية جديدة كلها بلا أي وصول تخزين: أربعة مكوّنات المحرر (components/market/{EditorControls,EditorSheets,PhotoUploader,PriceTierBuilder}.tsx) وملفا فصل كتالوج نصوص المحرر (application/market/strings/{editorKeys,editorAr}.ts — DOC-034). */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 2، نفس-الـPR 16/12/2026): 347→351 — أربعة ملفات client/src إنتاجية جديدة: خدمة المحرر وقواعد التحقق والتصغير على الجهاز (application/market/{marketEditor,marketValidation,marketImageResize}.ts — بلا أي وصول تخزين) ومسودة الانقطاع المسجلة marketEditorDraftLocal.ts — الموضع المسجل الثامن. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 346→347 — ملف ربط التواصل المفصول (pages/market/marketListingContact.ts — فصل DOC-034 لحل راتشة الحجم) دخل الشجرة بلا أي وصول تخزين. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 344→346 — ملفا الخطوة 4 المسجلان (الفعل المعلّق بعد الدخول M-12 وعلامة ورقة الوصول M-15) دخلا الشجرة بلا أي وصول غير مسجل. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 340→344 — أربعة ملفات client/src إنتاجية جديدة كلها بلا أي وصول غير مسجل: صفحة M-09 pages/market/MarketListing.tsx وأجزاؤها marketListingParts.tsx ووحدتا الخطوة 3 المسجلتان (علامة مشاهدات الجلسة marketListingViews.ts — الموضع المسجل الخامس — وسجل الرقم المحفوظ marketContactPhone.ts — الموضع الرابع)؛ التسجيل الآن موضعان في بيت السوق لا واحد فقط. */ /* الموجة 2 (سوق Micro — الخطوة 6، 15/12/2026): 323→331 — ثمانية ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: أوراق الفلاتر components/market/{FilterSheet,AllFiltersSheet,AllFiltersParts,SortSheet}.tsx وصف الرقائق MarketFilterBar.tsx ومساعداه {marketFilterBarShared.ts, filterValues.ts} وحالة «منطقتي» useMyLocation.ts — عرض خالص بلا أي تخزين؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 2 (سوق Micro — أمر المالك «الفصل لا الإرساء» 15/12/2026): 318→323 — قسمة LocationSheet.tsx لحل فشل حارس حجم الملف أضافت خمسة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: components/market/locationSheetTypes.ts (الأنواع والمساعدات النقية) وLocationSheetRows.tsx (صف المنطقة والنافذة المقصوصة) وLocationSheetCityPage.tsx (صفحة المدينة) وLocationSheetCitiesPage.tsx (صفحة المدن) وLocationSheetSearchResults.tsx (البحث المسطح) — عرض خالص بلا أي تخزين؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* الموجة 2 (سوق Micro — أمر wave-2.md الخطوات 3-5، نفس-الـPR 15/12/2026): 312→318 — ستة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: application/market/marketFilters.ts وcomponents/market/useDeferredListingCount.ts (الخطوة 3 — الرابط وحده حالة الفلاتر §10.2-7 والعدد المتأخر في الذاكرة)، وcomponents/market/{MarketSheet,FilterChips,FilterRows}.tsx (الخطوة 4 — الورقة والرقائق وصفوف الفلاتر عرض خالص)، وcomponents/market/LocationSheet.tsx (الخطوة 5 رُفعت ناقصة بأمر المالك — ورقة الموقع عرض خالص)؛ الرقم أُعيد تثبيته إلى 318 الذي يطبعه الحارس بعد رفع الخطوة 5 (كان 317 عند c09665a4 قبلها)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 286→291 — خمسة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح (حقل البحث components/layout/AdminSearch.tsx ومكون عرض الإعلان components/market/AdminListingReadView.tsx وصفحة الشخص pages/admin/AdminPersonPage.tsx وصفحة عرض الحجز pages/admin/AdminBookingViewPage.tsx وخدمة البحث application/admin/adminSearchService.ts)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): 285→286 — أربعة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح (صفحة «بانتظارك» pages/admin/AdminAwaitingPage.tsx وحاوية قائمة+تفاصيل components/layout/AdminQueueLayout.tsx وسياق عدد البند components/layout/AdminAwaitingCount.tsx وخدمة القراءة الموحدة application/admin/adminAwaitingService.ts) وثلاثة غادرت مع استبدال لوحة /admin القديمة (AdminPanel وAdminUserSearch وAdminCancelBooking — بحث المستخدمين وإيقافهم في الخطوة 5)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* لوحة الإدارة — الخطوة 3 (نفس-الـPR 12/12/2026): 280→285 — خمسة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: الإطار الإداري components/layout/AdminShell.tsx وفرع موجّه الإدارة الكسول app/AdminRouter.tsx وحارس تحويل المدير app/AdminRouteBarrier.tsx وصفحة السجل pages/admin/AdminAuditPage.tsx وجداول تسمياته pages/admin/adminAuditLabels.tsx (كلها قراءة وأوامر HTTP عبر باب الشبكة حصرًا خلف الجلسة الإدارية)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* المهمة 5 (نفس-الـPR 10/12/2026): 279→280 — ملف إنتاجي واحد جديد بلا أي وصول لتخزين المتصفح: شاشة إعدادات الإدارة pages/admin/AdminSettingsPage.tsx (قراءة وكتابة عبر باب الشبكة فقط لقائمة مختبِري ديليفري v2)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* ديليفري v2 — الجزء 4ج (نفس-الـPR 09/12/2026): 278→279 — ملف إنتاجي واحد جديد بلا أي وصول لتخزين المتصفح: ميفيوم أسطر السجل الدائم لأحداث الحجز pages/delivery/bookingEventLog.ts (تحويل صرف إلى أسطر الكتالوج 2.2.4/13.5 — قراءة صرفة لا تمس تخزينًا) ؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* ديليفري v2 — الجزء 4ج (نفس-الـPR 08/12/2026): 276→278 — ملفان إنتاجيان جديدان من «حذف الحساب» بلا أي وصول لتخزين المتصفح: خدمة مانج الخادمية application/network/accountMangeService.ts (تصدير ومسح عبر باب الشبكة حصرًا خلف الجلسة) وقسم حذف الحساب components/profile/DeleteAccountSection.tsx (كلمة التأكيد والتصدير قبل الحذف عبر الخدمة)؛ المدخلان المسجلان بالضبط كما هما. */ /* الجزء 4ب (نفس-الـPR 08/12/2026 — ملحق م.2 وإزالة القديم): 292→276 — أسطح العميل v1 الستة عشر غادرت الشجرة بملفاتها (سبع صفحات pages/{Delivery,DeliveryBookingDetail,DeliveryBookingEditor,DeliveryDrivers,DeliveryReviewQueue,DriverPortal,DriverBookingDetail} وستة مكوّنات components/delivery/{BookingRow,RouteLine,NextActionCard,ProjectSwitcher,DriverCard,RatingStars} وخدمة application/delivery/deliveryService.ts ووحدتا presentation/{deliveryLabels,bookingSummaryText}) — كلها كانت خالية من مواضع التسجيل فبقي التسجيل موضعًا واحدًا بالضبط كما هو؛ إعادة إرساء موثقة نفس-الـPR (نمط M6.1 نفسه). */ /* ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): 285→292 — سبعة ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: خدمة الدفعة الثانية application/delivery/deliveryPart4aService.ts وأورقتا components/delivery/{ProposalSheet,DriverApproveAllSheet}.tsx (G-08 وD-07) وصفحات الإدارة الثلاث pages/delivery/{AdminFlagsPage,AdminDocumentsPage,AdminRouteRequestsPage}.tsx (A-11/A-12/A-13) وصفحة المنتقي pages/delivery/DriverPickerPage.tsx (O-14) — كلها قراءة وأوامر HTTP عبر باب الشبكة حصرًا؛ المدخلان المسجلان بالضبط كما هما. */ /* ديليفري v2 — الجزء 3د: 284→285 (عدّ تنقيحي — الوحدات الثلاث الجديدة للجزء)؛ المدخلان المسجلان كما هما. */ /* ديليفري v2 — الجزء 3د (نفس-الـPR 06/12/2026): 282→284 — صفحة D-11 pages/delivery/DriverLogPage.tsx وورقة O-12 components/delivery/RatingSheet.tsx؛ المدخلان المسجلان كما هما. */ /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): 278→282 — عارض نصوص الإشعارات §12 (pages/delivery/notificationTexts.ts) ووحدتا بطاقات السائق (driverExecutionCards) وأوراق D-10 المشتركة (انتقلت إلى components/delivery بنفس-الـPR للطبقة المنطقية — عدّ الملفات لا يتغير بالنقل لكن الوحدتين جديدتان على الشجرة)؛ المدخلان المسجلان كما هما. */ /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): 275→278 — صفحات الإدارة الثلاث الجديدة pages/delivery/{AdminDeliveryCasesPage,AdminCaseDetailPage,AdminProjectPage}.tsx وكلها قراءة وأوامر HTTP عبر باب الشبكة خلف admin؛ المدخلان المسجلان كما هما. */ /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): 274→275 — ملف أوراق D-10 الجديد pages/delivery/DriverExecutionSheets.tsx (أوامر HTTP عبر الطابور المسجل G-07 والخدمة)؛ المدخلان المسجلان كما هما. */ /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): 273→274 — صفحة O-15 الجديدة pages/delivery/OwnerMoneyPage.tsx بلا أي وصول لتخزين المتصفح (كل قراءتها وأرقامها من الخادم عبر باب الشبكة)؛ المدخلان المسجلان بالضبط كما هما. */ /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): 271→273 — ملفان جديدان: خدمة التنفيذ application/delivery/deliveryExecutionV2Service.ts (قراءة وكتابة عبر باب الشبكة حصرًا خلف الجلسة والمفتاح) ومهايئ طابور الانقطاء storage/delivery/offlineOutboxStorage.ts — الموضع الإنتاجي المسجل الثاني لتخزين المتصفح بقرار G-07 (خطوات السائق الأربع تُحفظ على الهاتف بوقتها وتُرسل وحدها عند عودة الاتصال)؛ مسجل في حارس التشخيص وفي persistent-entity-touchpoints مع اختباره؛ المدخلان المسجلان بالضبط. */ /* ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): 263→271 — ثمانية ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: صفحات الجزء السبع pages/delivery/{DeliveryDirectoryPage, DriverPublicProfilePage, BookingFormPage, MyBookingsPage, BookingDetailPage, DriverRequestsPages, QuickProjectPages}.tsx وخدمة الحجز application/delivery/deliveryBookingV2Service.ts (قراءة وكتابة عبر باب الشبكة حصرًا والمصادقة عبر requireSession والمفتاح delivery_v2 فاشل مغلق)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* ديليفري v2 — الجزء 3أ (نفس-الـPR 06/12/2026): 246→263 — سبعة عشر ملف client/src إنتاجيًا جديدًا لأسطح السائق D-01…D-16 ولوحة الإدارة A-01…A-07 (صفحات pages/delivery الثماني للسائق والسبع للإدارة واختيار الدور وخدمة deliveryDriverV2Service) كلها خالية من أي وصول لتخزين المتصفح: قراءة وكتابة عبر باب الشبكة حصرًا والمصادقة عبر requireSession — التسجيل يبقى موضعًا واحدًا بالضبط. */ /* ديليفري v2 — الجزء 2ب (نفس-الـPR 06/12/2026): 239→246 — سبعة مكوّنات قطع التوصيل الجديدة كلها خالية من أي وصول لتخزين المتصفح: Money وContactBar وRatingStars وRouteLine وDriverCard وNextActionCard وBookingRow (عرض خالص عبر باب الشبكة والكتالوج — النسخ في ContactBar عبر navigator.clipboard مباشرة لا تخزين متصفح)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): 231→239 — ثمانية ملفات client/src إنتاجية جديدة كلها خالية من أي وصول لتخزين المتصفح: خدمة العميل application/delivery/deliveryV2Service.ts وثلاثية كتالوج النصوص application/delivery/strings/{keys,ar,index}.ts ومبدّل المشروعات components/delivery/ProjectSwitcher.tsx وصفحات البوابة والإشعارات pages/delivery/{DeliveryV2Gate,DeliveryNotificationsPage,DeliveryNotificationsSetupPage}.tsx؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* G2 (أمر المالك — الدفعة الأخيرة، نفس-الـPR 30/11/2026): 228→229 — ملف عميل إنتاجي واحد جديد بلا أي وصول لتخزين المتصفح: application/manage/api/appReturn.ts (مستمع عودة التطبيق لفحص الانقطاع R-6 — كتابة HTTP وحيدة عبر باب الشبكة)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* M6.2: ملفا طبقة القدرات حُذفا معها — العداد أُعيد إرساؤه موثقًا */ /* تدقيق ما بعد التنفيذ (أمر المالك 2026-11-29، نفس-الـPR): 226→228 — ملفا عرض جديدان من دفعة التدقيق H/M9 بلا أي وصول لتخزين المتصفح: مكوّن الاسم المشترك components/manage/NameField.tsx (C-05 باقتراحات R-14) وصفحة النسخ السابقة pages/manage/ActivityVersionsPage.tsx (P-43 كاملة)؛ التسجيل يبقى موضعًا واحدًا بالضبط. */ /* M1.7–M1.9 (الموجة C — أمر تنفيذ المرحلة ١ + إذن تصحيح M1.9a المحدَّث 2026-11-26): 436→439 — إضافات client/src الإنتاجية الوحيدة في الموجة هي ملفات كتالوج النصوص الثلاثة (application/manage/strings/keys.ts + ar.ts + index.ts — M1.8 §10/§11/D-7؛ قراءة صرفة بلا أي وصول لتخزين المتصفح)؛ ملفات M1.7 النطاقية تحت src/domain خارج مسح هذا الحارس (client/src فقط) وM1.9 لم تضف ملفات عميل؛ التسجيل يبقى موضعًا واحدًا بالضبط. M5.3 (مانج-في₂ المرحلة 5، نفس-الـPR 2026-11-28): 456→460 — صفحات مانج الأربع الجديدة (المتتبّع P-20 وتفاصيل الطلب P-21 ومنتجاتي P-22 ومحرر المنتج P-23/24 — أسطح عرض بلا أي وصول لتخزين المتصفح). M5.4 (مانج-في₂ المرحلة 5، نفس-الـPR 2026-11-28): 460→465 — أسطح مالية مانج الخمسة الجديدة (P-30/P-31/P-32/P-33 وصف الحركة C-10 — أسطح عرض بلا أي وصول لتخزين المتصفح). M5.5 (نفس-الـPR): 465→470 — أسطح الصناديق الأربعة P-37/P-38/P-39/P-40 ومكوّن أجزاء بطاقات المالية (قسمة السطح — بلا أي وصول لتخزين المتصفح). M5.6 (نفس-الـPR): 470→475 — أسطح الحركات والمستحقات الخمسة P-41/P-42/P-44/P-45/P-46 وموديولا خادمهما (activityLog وoperationDetails — بلا أي وصول لتخزين المتصفح). M5.7 (نفس-الـPR): 475→477 — نافذة المطابقة وموديول فروقها وقسمة أشكال القراءات (shapes.ts — بلا أي وصول لتخزين المتصفح). M5.8 (نفس-الـPR): 477→485 — نماذج العمليات الثمانية P-60–P-68 وأجزاؤها المشتركة (opFormParts) وثلاث قراءات خادمها وملف مسارها وأشكالها (بلا أي وصول لتخزين المتصفح). M5.9 (نفس-الـPR): 485→494 — نوافذ المواقف الثماني P-70–P-80 ومكوّن خطوات البند المقسوم وقراءة سياق التسليم (بلا أي وصول لتخزين المتصفح). M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): 494→228 — موجة حذف الإدارة القديمة أزالت 266 ملف إنتاج من client/src (الصفحات والمكوّنات والخدمات المالية القديمة)؛ كلها كانت خالية من مواضع التسجيل فبقي التسجيل موضعًا واحدًا بالضبط كما هو؛ إعادة إرساء موثقة نفس-الـPR. */ /* OPS-011 (أمر المالك — البرومبت الموحّد الجزء 2، نفس-الـPR 2026-12-01): 229→231 — ملفا إنتاج جديدان بلا أي وصول لتخزين المتصفح: بوابة الجلسة app/RequireNetworkSession.tsx وسطح القراءة العام pages/Privacy.tsx (كلاهما عرض خالص عبر باب الشبكة)؛ التسجيل يبقى موضعًا واحدًا بالضبط */,
    ); /* M1.3 (حدود النطاق / IMPACT S3 — أمر تنفيذ المرحلة ١، 2026-11-26): 437→436 — حذف ملف البطاقة components/ask/AskDraftCard.tsx (إزالة المسودة المالية من «اسأل Micro» حتى إعادة تصميمها على النظام الجديد)؛ الملف كان خاليًا من التسجيل والتخزين أصلًا فلا موضع تسجيل ولا استثناء يتغير. Post-Group 6 continuous completion (DOC-041، 2026-11-22 — أمر المالك 7593b9c4): 427→436 — وحدة لوحة المشرف المنفصلة (adminPanelService + باب application/admin + AdminPanel/AdminUserSearch/AdminCancelBooking — G02/Q129) وطبقة Ask Micro محايدة المزود (askPolicy + بطاقة المسودة AskDraftCard — §5)؛ كلها قراءات وأوامر خادمية موثقة، لا وصول لتخزين المتصفح إطلاقًا؛ التسجيل يبقى موضعًا واحدًا بالضبط. */
    /* EX-D23 M3+M6 (DOC-040، 2026-11-14): 419→422 — خدمة Manage المتصلة وقسمها وحارس الوضع. Post-Group 6 W1 (DOC-041، 2026-11-21): 422→424 — مكونا ملف الحساب (بطاقة إنشاء المشروع وقسم جلسات الأجهزة). Post-Group 6 W3 (DOC-041، 2026-11-21): 424→425 — قسم تنبيهات Web Push أفضل الجهد في ملف الحساب (G09 د-6؛ لا وصول لتخزين المتصفح — إذن المتصفح واشتراك الخادم فقط). Post-Group 6 continuous completion (DOC-041، 2026-11-22 — أمر المالك 7593b9c4): 425→427 — خدمة دورة الأدوار (accountRolesService) وقسم «أدوارك» في ملف الحساب (RolesSection — G01 دورة الدور)؛ كلاهما أوامر خادمية موثقة فقط، لا وصول لتخزين المتصفح إطلاقًا؛ التسجيل يبقى موضعًا واحدًا بالضبط. */
    const { ok, stats } = checkDiagnosticsStorage(ROOT);
    expect(ok).toBe(true);
    /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): +1 — سجل عمليات البحث
     * الأخيرة على الجهاز (M-16) صار الموضع المسجل الثالث بسابقة diagnostics
     * المحلي نفسها؛ والعدد 291→312 بملفات الموجة الإنتاجية الجديدة. */
    expect(stats.registeredEntries).toBe(
      12,
    ); /* أمر باقي السوق (DOC-056، 27/12/2026): 11→12 — سجل «شاهدتها مؤخراً» على الجهاز (market/marketRecentViewed.ts — سوق-47) سجل موضعاً موثقاً بنمط سجل البحث نفسه (R11-W1A-NF-001). */ /* المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — بند #31، فحوص ما قبل الـPR 27/12/2026): 10→11 — إجابات بطاقات «العودة بعد الانقطاع» في تخزين الجلسة (returnFlowAnswers.ts بمفتاح حدث الانقطاع) سجلت موضعًا بالضبط بنمط المواضع المسجلة (R11-W1A-NF-001). */ /* M-11 (أمر حماية البيانات والتوصيل 26/12/2026، DOC-053): 9→10 — آخر اختيار «الواجهة النشطة» على هذا الهاتف (micro.shell.activeSurface.v1 في application/session/activeSurface.ts) سجل موضعاً عاشراً موثقاً بنمط علامة آخر حساب نفسه؛ يُتحقق منه مقابل الجلسة عند كل فتح ويُمسح عند الخروج الناجح. */ /* المرحلة 1 (خ3 — أمر المالك 25/12/2026، DOC-047): 8→9 — علامة آخر حساب داخل على هذا الهاتف (micro.session.last-identity.v1 في application/session/accountIdentityTransition.ts) سجلت موضعاً تاسعاً موثقاً بنمط مهايئ الطابور نفسه؛ تُنسى عند الخروج الناجح ولا تُمسح عند انتهاء الجلسة وحده. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 2، نفس-الـPR 16/12/2026): 7→8 — مسودة المحرر على الجهاز عند الانقطاع (S-06) سجلت موضعاً ثامناً موثقاً بنمط علامة مشاهدات الجلسة نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 5→7 — الفعل المعلّق بعد الدخول (M-12) وعلامة ورقة الوصول لليوم (M-15) سجلا موضعين سادساً وسابعاً موثقين بنمط الرقم المحفوظ نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 4→5 — علامة مشاهدات الإعلان في الجلسة (POST /view مرة لكل جلسة لكل إعلان) سجل موضع خامس موثق بنمط الرقم المحفوظ نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 2 و4، نفس-الـPR 16/12/2026): 3→4 — الرقم المحفوظ على الجهاز لكل إعلان بعد أول ضغطة تواصل (MK-17) سجل موضع رابع موثق بنمط سجل البحث نفسه. */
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
