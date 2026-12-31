import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { countsAsNameMention, generate, ROOT } from "./generate-test-map.mjs";

/** دبوس انجراف خريطة G2 (STR-619): الأدلة الملتزمة تطابق الشجرة الحية دائمًا.
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): إعادة إرساء موثقة — حذفت
 * الموجةُ أدلة رقابة كثيرة مع الكود المحذوف (اختبارات العائلات المالية
 * القديمة)، فصارت 43 عقدًا بلا استشهادات (تُدرج في مجموعة السبب الموثق
 * أدناه — وثائقها التاريخية باقية حتى موجة وثائق M6.6)، وصفحة واحدة بلا
 * أي دليل (G5DeclarationEditor — يتيمة: بلا مسار ولا مستورد ولا اختبار؛
 * تُدرج صراحةً كغير مغطاة حتى حسم مآلها). */
describe("generate-test-map (Wave G2 — STR-619 drift pin)", () => {
  it("every page has control evidence or is explicitly listed as uncovered", () => {
    const data = generate();
    /* M6.1: الصفحة اليتيمة الوحيدة بعد جرد الحذف — مدرجة صراحةً (القائمة
     * المعلنة التي يسمح عنوان الاختبار بها) حتى حسم مالكها. */
    /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026):
     * +marketListingParts — أجزاء صفحة M-09 المقسولة؛ منطقها كله مغطى عبر
     * اختبار الصفحة نفسها (market.pages.dom.test.tsx يستورد الصفحة
     * التي تستورد أجزاءها) فأُعلنت صراحةً (نمط DriverLogPage المعلن)؛
     * صفحة MarketListing نفسها صارت مغطاة بدليل مباشر في الالتزام نفسه. */
    expect(data.pages.withoutDirectEvidence).toEqual([
      /* M-24 (إغلاق الجولة الثانية، 28/12/2026): صفحتان غادرتا القائمة —
       * G5DeclarationEditor حُذف مع الملفات الميتة الأربعة، وDriverLogPage
       * غطيت بدليلها المباشر (DriverLogPage.dom.test.tsx من إصلاح مراجعة 1
       * و2deda92a — الوعد الذي وثقته الموجة 3د «دفعة الاختبارات التالية»
       * تحقق)؛ 23 ← 21 صفحة معلنة (تضييق موثق لا صمت). */
      /* M-11 (أمر حماية البيانات والتوصيل 26/12/2026): وجهة الفتح حسب
       * الواجهة النشطة — وسيط قرار/تحويل؛ بلا اختبار جديد (تنقل — قاعدة
       * الأمر) فتُعلن صراحةً (نمط DriverLogPage المعلن). */
      "pages/SurfaceRootPage.tsx",
      /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027
       * (DOC-078/WS-276): أجزاء صفحة إدارة المساعد الذكي المقسولة (قسما
       * الاستهلاك وأسئلة التحسين) — سطحها مغطى عبر اختبار الصفحة نفسها
       * (AdminAskPage.dom.test.tsx يستورد الصفحة التي تستورد أجزاءها)
       * فتُعلن صراحةً (نمط DriverLogPage المعلن)؛ الصفحة نفسها غطيت
       * بدليلها المباشر في الالتزام نفسه. */
      "pages/admin/AdminAskSections.tsx",
      /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوتان 2 و3، نفس-الـPR
       * 19/12/2026): صفحة شاشة مراجعة السوق الجديدة وأجزاؤها السبعة —
       * الوعد تحقق في الخطوة 4 (نفس-الـPR 19/12/2026): الصفحة غُطيت
       * بدليلها المباشر (market.wave7.dom.test.tsx يستوردها — 20 فحصاً
       * تغطي التبويبات الأربعة وأزرار القرار والإطار و320) فتُرفع من
       * هذه القائمة كما في الموجتين 4 و5 (MarketEditor وMarketSaved)؛
       * الأجزاء السبعة المقسولة كأجزاء M-09 المقسولة تبقى معلنة —
       * منطقها النقي مغطى بفحوص الخادم وسطحها عبر اختبار الصفحة نفسها. */
      "pages/admin/adminMarketCategoriesForm.tsx",
      "pages/admin/adminMarketCategoriesTab.tsx",
      /* ص11 (أمر 29/12/2026 — نفس الـPR): شاشة قرار الإعلان غادرت القائمة —
       * غُطيت بدليلها المباشر (adminMarketListingDecision.dom.test.tsx
       * يستوردها: انقطاع الشبكة في «اقبل» يعرض رسالة الانقطاع الصادقة
       * وخطأ السيرفر يبقي رسالته — نمط MarketEditor في الموجة 4 نفسه)؛
       * الأجزاء المقسولة تبقى معلنة كما هي. */
      "pages/admin/adminMarketListingPreview.tsx",
      "pages/admin/adminMarketListingsTab.tsx",
      "pages/admin/adminMarketReportsTab.tsx",
      "pages/admin/adminMarketVerificationTab.tsx",
      /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (DOC-075): وحدة سجل أحداث
       * الحجز في مجلد صفحات التوصيل (تحتاج مولّد الجملة القائم
       * bookingEventLog — R7 يمنع المكوّنات من استيراد الصفحات)؛ سطحها
       * مغطى عبر اختبار صفحة عرض الحجز نفسها (AdminBookingEvents.dom.test.tsx
       * يستورد الصفحة التي تستورد الوحدة) فتُعلن صراحةً كأجزاء الصفحات
       * المقسولة أعلاه. */
      "pages/delivery/AdminBookingEvents.tsx",
      /* M-24 (إغلاق الجولة الثانية، 28/12/2026): DriverLogPage غطيت بدليلها
       * المباشر (DriverLogPage.dom.test.tsx — 2deda92a وe32368c4) فحُذفت
       * من القائمة المعلنة كما وعدت الموجة 3د. */
      /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 4، نفس-الـPR
       * 16/12/2026): صفحة المحرر S-05 وأجزاؤها الستة — اختبارات
       * الواجهة كاملة في الخطوة 5 (market.editor.dom.test.tsx
       * يستورد الصفحة) فتُرفع MarketEditor من هذه القائمة عندها
       * (نمط إعلان MarketSearchResults في الموجة 1 نفسه)؛ الأجزاء
       * كأجزاء M-09 المقسولة تُغطى عبر اختبار الصفحة نفسها. */
      /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 5، نفس-الـPR 18/12/2026):
       * صفحة إعلاناتي S-01 غطيت بدليلها المباشر (market.wave5.dom.test.tsx
       * يستوردها — 28 فحصاً) فتُرفع من هذه القائمة كما وعد إدخال الخطوة 4
       * (نمط MarketEditor في الموجة 4 نفسه)؛ أجزاؤها الأربعة المقسولة تبقى
       * معلنة — منطقها النقي مغطى بفحوص الخطوة 3 والخادم وسطحها عبر
       * اختبار الصفحة نفسها. */
      /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 4، نفس-الـPR 19/12/2026):
       * الصفحتان M-11 (MarketSaved) ومركز التنبيهات (MarketNotifications)
       * والورقتان S-04 وS-10 غُطين بدليلهن المباشر (market.wave6.dom.test.tsx
       * يستورد الصفحتين ويفتح الورقتين — 15 فحصاً) فتُرفعن من هذه القائمة
       * كما وعد إدخال الخطوة 3 (نمط رفع MarketEditor في الموجة 4 نفسه)؛
       * أجزاء الصفحات المفصولة (marketHomeWave6 وmarketMyListingsWave6
       * وأجزاء المحرر والمحرر السريع) تبقى معلنة — منطقها النقي مغطى
       * بفحوص الخطوة 2 والخادم وسطحها عبر اختبار الصفحة الأم نفسها. */
      "pages/market/MarketSearchResults.tsx",
      "pages/market/marketEditorContact.tsx",
      "pages/market/marketEditorFields.tsx",
      "pages/market/marketEditorHours.tsx",
      /* ص12 (أمر 29/12/2026 — نفس الـPR): جزء المعاينة غادر القائمة —
       * غُطي بدليله المباشر (marketEditorPreview.test.tsx يستورد
       * buildPreviewCard: شرائح 12 و11 تعرض «من 11.000 د / كرتونة»
       * بالبطاقة نفسها — نمط MarketEditor في الموجة 4 نفسه). */
      "pages/market/marketEditorPricing.tsx",
      /* المرحلة 1-ب (سوق Micro — أمر phase1-b-market، نفس-الـPR 25/12/2026):
       * جزء المحرر وورقة التحديث السريع غُطيا بدليلهما المباشر
       * (market.phase1b.silentFailures.dom.test.tsx يستوردهما — إعلان فشل
       * الحفظ فيهما من سوق-10) فتُرفعان من هذه القائمة (نمط رفع
       * MarketEditor في الموجة 4 نفسه). */
      "pages/market/marketEditorSheets.tsx",
      "pages/market/marketHomeWave6.tsx",
      "pages/market/marketListingParts.tsx",
      "pages/market/marketMyListingsOption.tsx",
      "pages/market/marketMyListingsParts.tsx",
      "pages/market/marketMyListingsSheets.tsx",
      /* الموجة 6 (قسم راتشة الحجم للجزء 5 — نفس-الـPR 19/12/2026): ملفا
       * الأجزاء المفصولان (أجزاء رأس M-01 وورقتا S-4/S-10) — تغطيهما
       * اختبارات الصفحات الأم في الخطوة 4. */
      "pages/market/marketMyListingsWave6.tsx",
    ]);
    /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): +MarketSearchResults
     * (M-04) — منطق نطاقها مغطى بقبول الخادم 11/11 (نص الاستعلام وسطر
     * «{N} إعلان» وحالات «لا نتائج لـ/بهذه الفلاتر»)، وشاهدها الدوم يُفتح
     * من اختبار M-16 (يفتح M-04 بالضغط) فأُعلنت صراحةً (نمط G5 و
     * DriverLogPage المعلنين) بدل بقاءها فجوة صامتة. */
    /* ديليفري v2 — الجزء 3د (نفس-الـPR 06/12/2026): +DriverLogPage (D-11) —
     * منطقها مغطى بقبول الخادم 8/8 وعقد خدمتها؛ شاهدها الدوم (قسم التقييمات
     * وورقة D-12) يُضاف في دفعة الاختبارات التالية للجزء، فأُعلنت صراحةً
     * (نمط G5 المعلن) بدل بقاءها فجوة صامتة. */
    expect(
      Object.entries(data.pages.map)
        .filter(
          ([k]) =>
            /* M-24 (إغلاق الجولة الثانية، 28/12/2026): سطرا G5DeclarationEditor
             * (الملف حُذف) وDriverLogPage (غطيت بدليلها المباشر) أزيل من
             * الفلتر — الفحص صار أصرى على الباقين. */
            /* M-11 (أمر حماية البيانات والتوصيل 26/12/2026): وجهة الفتح
             * حسب الواجهة النشطة — وسيط قرار/تحويل بلا اختبار جديد (تنقل —
             * قاعدة الأمر)؛ مدرجة في withoutDirectEvidence أدناه. */
            k !== "pages/SurfaceRootPage.tsx" &&
            k !== "pages/market/MarketSearchResults.tsx" &&
            k !== "pages/market/marketListingParts.tsx" &&
            k !== "pages/market/MarketEditor.tsx" &&
            k !== "pages/market/marketEditorContact.tsx" &&
            k !== "pages/market/marketEditorFields.tsx" &&
            k !== "pages/market/marketEditorHours.tsx" &&
            /* ص12: جزء المعاينة غطي بدليله المباشر فتحقق كالصفحات المغطاة. */
            k !== "pages/market/marketEditorPricing.tsx" &&
            k !== "pages/market/marketEditorSheets.tsx" &&
            /* الموجة 6 (أمر wave-6.md الخطوة 3 جزء 1 — نفس-الـPR 19/12/2026):
             * الورقتان الجديدتان S-04 وS-10 — مضمون الإدخال نفسه أعلاه. */
            k !== "pages/market/marketInstallInviteSheet.tsx" &&
            k !== "pages/market/marketMyListingsOption.tsx" &&
            k !== "pages/market/marketMyListingsParts.tsx" &&
            k !== "pages/market/marketMyListingsSheets.tsx" &&
            k !== "pages/market/marketVerificationSheet.tsx" &&
            /* الموجة 6 (أمر wave-6.md الخطوة 3 جزء 4 — نفس-الـPR 19/12/2026):
             * الصفحتان الجديدتان M-11 ومركز التنبيهات — مضمون الإدخال نفسه أعلاه. */
            k !== "pages/market/MarketNotifications.tsx" &&
            k !== "pages/market/MarketSaved.tsx" &&
            k !== "pages/market/marketHomeWave6.tsx" &&
            k !== "pages/market/marketMyListingsWave6.tsx" &&
            /* الموجة 7 (أمر wave-7.md الخطوتان 2 و3 — نفس-الـPR 19/12/2026):
             * شاشة مراجعة السوق الجديدة وأجزاؤها — مضمون الإدخال نفسه أعلاه. */
            k !== "pages/admin/AdminMarketPage.tsx" &&
            k !== "pages/admin/adminMarketCategoriesForm.tsx" &&
            k !== "pages/admin/adminMarketCategoriesTab.tsx" &&
            /* ص11: شاشة القرار غطيت بدليلها المباشر فتحقق كالصفحات المغطاة. */
            k !== "pages/admin/adminMarketListingPreview.tsx" &&
            k !== "pages/admin/adminMarketListingsTab.tsx" &&
            k !== "pages/admin/adminMarketReportsTab.tsx" &&
            k !== "pages/admin/adminMarketVerificationTab.tsx" &&
            /* أمر تصحيحات الإدارة 31/12/2026 (DOC-075): وحدة سجل الأحداث
             * المعلنة أعلاه — سطحها عبر اختبار صفحة عرض الحجز. */
            k !== "pages/delivery/AdminBookingEvents.tsx" &&
            /* أجزاء صفحة إدارة المساعد الذكي المقسولة (DOC-078، 01/01/2027) —
             * مضمون الإدخال نفسه في القائمة المعلنة أعلاه. */
            k !== "pages/admin/AdminAskSections.tsx",
        )
        .every(([, v]) => v.evidence.length > 0),
    ).toBe(true);
  });

  it("contract coverage is complete: literal citations, curated concept links, or the documented-reason set", () => {
    const data = generate();
    const DOCUMENTED_REASON = new Set([
      "04-limited-sync-contract.md",
      "18-network-identity-workspace-access-contract.md",
      "19-services-notification-manage-boundary-contract.md",
      "20-market-need-response-listing-moderation-contract.md",
      "21-delivery-request-quote-status-privacy-contract.md",
      "22-network-moderation-consent-audit-contract.md",
      "23-network-data-lifecycle-recovery-contract.md",
      "24-network-data-classification-field-dictionary-contract.md",
      "25-network-money-representation-contract.md",
      /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): عقود الإدارة المالية
       * القديمة — تنفيذها وأدلة رقابتها (اختباراتها) حُذفت في جرد الحذف،
       * ووثائق العقود باقية كمخططات تاريخية حتى موجة الوثائق M6.6؛ كلها
       * بلا استشهادات حية فتُدرج هنا بسبب موثق لا صامتًا. */
      "01-financial-result-contract.md",
      "02-order-lifecycle-contract.md",
      "05-financial-p0-policies.md",
      "06-financial-event-prototype-contract.md",
      "07-schedule-capacity-prototype-contract.md",
      "08-expense-classification-prototype-contract.md",
      "09-supplier-purchase-prototype-contract.md",
      "10-cash-continuity-prototype-contract.md",
      "11-inventory-material-consumption-prototype-contract.md",
      "12-financial-insights-g5-prototype-contract.md",
      "13-actual-material-per-order-prototype-contract.md",
      "14-period-result-allocation-policy-prototype-contract.md",
      "15-catalog-reference-prototype-contract.md",
      "16-optional-operating-mode-and-actual-time-contract.md",
      "17-contribution-break-even-short-cash-g5-contract.md",
      "18-derived-monthly-order-schedule-g6-a-contract.md",
      "19-bounded-local-schedule-recurrence-g6-b-contract.md",
      "20-agreement-source-follow-up-g7-a-contract.md",
      "21-guided-opening-import-prototype-contract.md",
      "22-bounded-operating-capacity-pilot-contract.md",
      "23-general-financial-event-correction-boundary-proposal-v1.md",
      "27-guided-financial-entry-contract.md",
      "28-selective-inventory-tracking-contract.md",
      "29-group4-deep-finance-contract.md",
      "30-unified-activity-reader-contract.md",
      "31-period-statement-depth-contract.md",
      "32-local-period-statement-markdown-contract.md",
      "33-manual-share-preview-contract.md",
      "34-correction-history-trail-contract.md",
      "35-integrity-continuity-checks-contract.md",
      "41-recurring-expense-reminders-contract.md",
      "42-optional-expense-budgets-goals-contract.md",
      "43-asset-depreciation-prototype-contract.md",
    ]);
    for (const [contract, entry] of Object.entries(data.contracts.map)) {
      const hasEvidence = entry.citations.length > 0 || (entry.curated ?? []).length > 0;
      expect(hasEvidence || DOCUMENTED_REASON.has(contract)).toBe(true);
    }
    expect(data.contracts.total).toBe(49);
  });

  /* R10-B4/F-020: دقة مطابقة الإشارة بالاسم — سقوط الإيجابيات الكاذبة
   * (جزء المعرّف والمسار الحرفي) وبقاء الإشارات الحقيقية. */
  it("name-mention matching is precise: identifier substrings and path literals never count", () => {
    /* جزء معرّف أطول ليس إشارة للصفحة (كان يحسب خامًا). */
    expect(countsAsNameMention("override async listCashWallets() {", "CashWallets")).toBe(false);
    expect(countsAsNameMention("store.listCashWallets()", "CashWallets")).toBe(false);
    /* مسار حرفي داخل جدول حارس ليس تغطية. */
    expect(countsAsNameMention('const T = { "pages/AgreementEditor.tsx": 13 };', "AgreementEditor")).toBe(
      false,
    );
    expect(countsAsNameMention('readFileSync("pages/CashWallets.tsx")', "CashWallets")).toBe(false);
    /* الإشارات الحقيقية تبقى: مصفوفة عقد مصدر، وعنوان رحلة. */
    expect(countsAsNameMention('  "CashOpeningLaterEditor",\n', "CashOpeningLaterEditor")).toBe(true);
    expect(countsAsNameMention('it("المسار المجهول يفشل بأمان: NotFound بلا انفجار", …', "NotFound")).toBe(
      true,
    );
    /* الاسم المرفق بشرطة سفلية جزء من معرّف — لا يحتسب. */
    expect(countsAsNameMention("CashWalletsHeader", "CashWallets")).toBe(false);
  });

  it("committed evidence JSON matches the live tree (no silent drift)", () => {
    const committed = JSON.parse(
      fs.readFileSync(`${ROOT}/docs/architecture/refactoring/generated/test-map.json`, "utf8"),
    );
    const live = generate();
    delete committed.head;
    delete live.head;
    expect(live).toEqual(committed);
  });
});
