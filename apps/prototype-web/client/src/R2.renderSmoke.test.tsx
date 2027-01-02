/** @vitest-environment jsdom */

/*
 * R2 — حصانة العرض لكل المسارات (render smoke) في الوضعين فاتح/داكن.
 * ---------------------------------------------------------------------------
 * يركّب التطبيق الحقيقي كاملًا (مزوّد الخدمات الحقيقي فوق fake-indexeddb)
 * بعد إتمام الإقلاع الأول (حفظ ملف النشاط)، ثم يمرّ على كل مسار مسجّل في
 * الموجّه ويؤكد أن الصفحة تُعرض بلا انفجار ولا حدود أخطاء. الوضع الداكن
 * يُفعَّل عبر التفضيل المحفوظ الحقيقي (مسار ThemeContext الكامل) — لا
 * بمحاكاة صنف مباشرة. هذا الأساس هو نفسه مصصفة تكافؤ الوضعين في W5.
 */
import "fake-indexeddb/auto";
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import App from "@/App";
import { createBrowserLocalStore } from "@/storage/local/createBrowserLocalStore";
import { ProfileService } from "@/application/profile/profileService";
import { PreferenceService } from "@/application/preferences/preferenceService";

/* jsdom يفتقر إلى matchMedia (يستخدمه ThemeContext ومطابقة التقليل الحركي). */
beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

async function completeFirstRun(theme: "light" | "dark") {
  const store = createBrowserLocalStore();
  const profiles = new ProfileService(store);
  const preferences = new PreferenceService(store);
  const saved = await profiles.create("ورشة الاختبار");
  if (!saved.ok) throw new Error("profile save failed: " + saved.message);
  const themed = await preferences.save(theme);
  if (!themed.ok) throw new Error("theme preference save failed: " + themed.message);
}

function navigateTo(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/* كل مسارات الموجّه المسجّلة (127 — ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): +1 الصفحة التقنية الداخلية /settings/technical؛ 126 — أمر «المكونات المحفوظة» 31/12/2026 (م2): +1 صفحة «مكوناتي» /manage/saved-components؛ 125 — أمر «مواعيد الدفع» 30/12/2026 (د2): +1 شاشة مواعيد الدفع /manage/payment-dates؛ 124 — أمر «راجع فلوسك» 29/12/2026 (ر4): +1 شاشة المراجعة الواحدة /manage/review؛ 123 — M-17 (أمر 26/12/2026): حُذف مسار إيقاف المشروع المستقل /v2/admin/delivery/projects/suspend مع شاشته — الإيقاف داخل صفحة المشروع الإدارية نفسها؛ أمر ما قبل الإطلاق 6.3 23/12/2026: +1 مركز إشعارات المالك الموحّد /notifications (SYS-42/45)؛ الموجة 6 سوق Micro 19/12/2026: +2 مسارا
 * المحفوظة /market/saved ومركز تنبيهات السوق /market/notifications؛ الموجة 4 سوق Micro 16/12/2026: +1 تعديل الإعلان على /market/vendor/listing/:id/edit؛ الموجة 1 سوق Micro 14/12/2026: +4
 * مسارات التصفح /market/categories و/market/category/:id و/market/search
 * و/market/search/panel — M-02/M-03/M-04/M-16؛ كانت 116 عند الخطوة 5
 * للوحة الإدارة أ.6/D-010، الخطوة 3:
 * +1 مسار السجل /admin/audit داخل الإطار الإداري المستقل (AdminShell)؛
 * المهمة 5 10/12/2026: +1 مسار إعدادات
 * الإدارة /admin/settings لقائمة مختبِري ديليفري v2 — شاشة إدارية بفعل حفظ
 * مؤكد؛ M6.1 المرحلة ٦: القائمة أُعيد إرساؤها
 * على الموجّه الحي بعد حذف مسارات مانج المالية القديمة كلها مع صفحاتها؛
 * مسارات مانج-في₂ (M5.1–M5.9) والسوق والتوصيل وبوابة السائق واسأل ولوحة
 * المشرف وأدواتي هي الناجية؛ +2 ديليفري v2 — الجزء 2أ 06/12/2026؛ +17 أسطح 3أ 06/12/2026؛
 * +12 أسطح الجزء 3ب 06/12/2026 — الدليل والملف والرابط المشارك /d/{رقم}
 * والحجز وطلبات السائق وعمله وإيقاف المشروع)؛ +4 أسطح الجزء 4أ 07/12/2026 —
 * منتقي السائق O-14 /v2/booking/pick وصفحات الإدارة الثلاث A-11/A-12/A-13؛
 * المسارات ذات
 * المعاملات تُفتح بمعرّف تجريبي — الصفحة تعرض فراغها الصادق (غير موجود/خطأ
 * قراءة) وهو نفسه ضمن العقد. R10-B4/F-015: القائمة مغطاة ميكانيكيًا
 * — اختبار المزامنة RouterSmokeSync.r10b.test.ts يفشل عند أي انجراف بين
 * هذه القائمة وأنماط الموجّه. */
const ROUTES: readonly string[] = [
  "/manage/start",
  "/manage/settings",
  /* أمر «راجع فلوسك» 29/12/2026 (ر4): شاشة المراجعة الواحدة — وr6
   * جعل مسارات العودة الثلاث تحويلات إليها فبقيت القائمة مغطاة ميكانيكيًا. */
  "/manage/review",
  /* أمر «مواعيد الدفع» 30/12/2026 (د2): شاشة المواعيد. */
  "/manage/payment-dates",
  /* أمر «المكونات المحفوظة» 31/12/2026 (م2): صفحة «مكوناتي». */
  "/manage/saved-components",
  "/manage/return/orders",
  "/manage/return/balances",
  "/manage/return/confirm",
  "/manage/tracker",
  "/manage/sale/sale-x",
  "/manage/products/new",
  "/manage/products",
  "/manage/finance/income",
  "/manage/finance/position",
  "/manage/finance/sources",
  "/manage/finance",
  "/manage/balances/add-prior",
  "/manage/balances/line-x",
  "/manage/balances",
  "/manage/reconcile",
  "/manage/op/sale-delivery",
  "/manage/op/sale-delivery/sale-x",
  "/manage/op/prepayment",
  "/manage/op/prepayment/sale-x",
  "/manage/op/sale",
  "/manage/op/collect",
  "/manage/op/expense",
  "/manage/op/owner",
  "/manage/op/transfer",
  "/manage/op/deliver/sale-x",
  "/manage/op/cancel-sale/sale-x",
  "/manage/op/return/sale-x",
  "/manage/op/undo-delivery/sale-x",
  "/manage/op/price-correction/sale-x",
  "/manage/op/writeoff",
  "/manage/op/write-off",
  "/manage/op/tracker-hide/sale-x",
  "/manage/op/cancel/op-x",
  "/manage/activity",
  "/manage/activity/op-x",
  "/manage/activity/op-x/versions",
  "/manage/boxes",
  "/manage/boxes/add",
  "/manage/boxes/merge",
  "/manage/boxes/split",
  "/setup",
  "/tools",
  /* NAV-001: السوق — سطح إعلان «قريبًا» يرسم في الوضعين. */
  "/market",
  /* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4): شاشات التصفح الجديدة. */
  "/market/categories",
  "/market/category/10",
  "/market/search",
  "/market/search/panel",
  "/market/vendor",
  "/market/vendor/new",
  "/market/vendor/listing/lst_smoke_sample/edit",
  "/market/listing/lst_smoke_sample",
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3): المحفوظة ومركز
   * تنبيهات السوق — فرعيتان بشريط سفلي. */
  "/market/saved",
  "/market/notifications",
  "/market/review",
  /* أمر ما قبل الإطلاق 6.3 (SYS-42/45): مركز إشعارات المالك الموحّد —
   * خلف بوابة الجلسة؛ حالة الزائر (بوابة الدخول) تُرسم بلا انهيار. */
  "/notifications",
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): المسارات السبعة
   * القديمة صارت إحالات لحظية إلى نظائرها v2 الحية في الموجّه — تبقى في
   * القائمة عمداً لتثبت شرط القبول: لا رابط قديم يعطي صفحة مكسورة
   * (تُرسم نظائرها v2 خلف البوابات الصادقة نفسها). */
  "/delivery",
  "/delivery/booking/new",
  "/delivery/booking/dlv_smoke_sample",
  "/delivery/drivers",
  "/delivery/review",
  "/driver",
  "/driver/booking/dlv_smoke_sample",
  /* ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): G-03
   * صندوق الإشعارات وG-05 تفعيلها — خلف بوابة المفتاح الصادقة
   * (delivery_v2 مغلق حتى 4ج) وبوابة الجلسة؛ حالة الخطأ/الإغلاق
   * الصادقة تُرسم بلا انهيار (نمط EX-D19 نفسه). */
  "/v2/notifications",
  "/v2/notifications/setup",
  /* ديليفري v2 — الجزء 3أ 06/12/2026: أسطح السائق D-01…D-16 ولوحة
   * الإدارة A-01…A-07 — كلها خلف بوابة المفتاح الصادقة (فارغة هنا). */
  "/v2/choose-role",
  "/v2/driver/apply",
  "/v2/driver/apply/1",
  "/v2/driver/status",
  "/v2/driver/welcome",
  "/v2/driver/profile",
  "/v2/driver/prices",
  "/v2/driver/route",
  "/v2/driver/edit",
  "/v2/admin/delivery",
  "/v2/admin/delivery/requests",
  "/v2/admin/delivery/requests/req-x",
  "/v2/admin/delivery/changes/chg-x",
  "/v2/admin/delivery/drivers",
  "/v2/admin/delivery/drivers/drv-x",
  "/v2/admin/delivery/drivers/drv-x/suspend",
  /* ديليفري v2 — الجزء 3ب 06/12/2026: الدليل والحجز والرد — الدليل وملف
   * السائق والرابط المشارك /d/{رقم} عامة للزائر خلف بوابة المفتاح الصادقة،
   * والباقي خلف الجلسة والمفتاح (حالة الخطأ/الإغلاق الصادقة تُرسم بلا
   * انهيار — نمط 3أ نفسه). */
  "/v2/directory",
  "/v2/directory/login",
  "/v2/directory/driver/drv-x",
  "/d/1042",
  "/v2/quick-project",
  "/v2/booking/new",
  "/v2/bookings",
  "/v2/bookings/bk-x",
  /* ديليفري v2 — الجزء 3ج 06/12/2026: O-15 المبالغ لدى السائقين وصفحة
   * السائق الواحد (+2 مسارين). */
  "/v2/money",
  "/v2/money/drv-x",
  /* ديليفري v2 — الجزء 3ج (إدارة): A-08 وA-09 وA-15 (+3 مسارات). */
  "/v2/admin/delivery/cases",
  "/v2/admin/delivery/cases/case-x",
  "/v2/admin/delivery/projects/prj-x",
  "/v2/driver/requests",
  "/v2/driver/requests/bk-x",
  "/v2/driver/work",
  /* ديليفري v2 — الجزء 3د 06/12/2026: D-11 «سجلّي» (+1 مسار). */
  "/v2/driver/log",
  /* M-17 (أمر 26/12/2026): مسار إيقاف المشروع المستقل حُذف مع شاشته —
   * الإيقاف داخل صفحة المشروع الإدارية نفسها الآن. */
  /* ديليفري v2 — الجزء 4أ: A-11 وA-12 وA-13 وO-14 (+4 مسارات). */
  "/v2/admin/delivery/flags",
  "/v2/admin/delivery/documents",
  "/v2/admin/delivery/route-requests",
  "/v2/booking/pick",
  /* EX-D21 (Phase B): مدخل Ask Micro الشامل — عمق موحد للسياقين. */
  "/ask",
  /* الاستكمال المستمر (G02/Q129 — أمر المالك 7593b9c4، نفس-الـPR 2026-11-22):
   * لوحة المشرف — الزائر غير الموثق يرى بوابة الدخول الصادقة (تُرسم داخل
   * <main> الخاص بالصدفة كأي مسار — عقد الدخان نفسه). */
  "/admin",
  "/admin/settings",
  "/admin/audit",
  "/tools/calculator",
  "/tools/estimate/estimate-x",
  "/tools/hour-value",
  "/tools/sales-quantity",
  "/tools/invoice-share",
  "/tools/idea-review",
  "/tools/integrity",
  "/finance",
  "/finance/more",
  "/orders",
  "/review",
  "/settings",
  "/settings/technical",
  "/profile",
  /* صفحة الخصوصية (الجزء 2 — مسار عام بلا بوابة). */
  "/privacy",
  "/",
  /* المسار الافتراضي (catch-all): صفحة غير موجود الصادقة. */
  "/no-such-route-x",
];

async function mountApp() {
  const utils = render(<App />);
  /* الإقلاع: انتظار عبور بوابة الإقلاع (جارٍ فتح مشروعك… تختفي — #52
   * المرحلة 2-ج: النص المعتمد بلا «المحلي»). */
  await waitFor(
    () => {
      expect(screen.queryByText("جارٍ فتح مشروعك…")).toBeNull();
    },
    { timeout: 4000 },
  );
  return utils;
}

async function assertRoutePainted(path: string) {
  navigateTo(path);
  await waitFor(
    () => {
      const boundary = document.querySelector(".micro-error-boundary");
      if (boundary) throw new Error("error boundary mounted at " + path);
      const main = document.querySelector("main, section, form");
      expect(main).not.toBeNull();
      expect(document.body.textContent?.length ?? 0).toBeGreaterThan(0);
    },
    { timeout: 4000 },
  );
}

describe("R2 render smoke — every route mounts in both themes", () => {
  beforeAll(async () => {
    await completeFirstRun("light");
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
  });
  afterAll(() => {
    cleanup();
  });

  it("light theme: all registered routes render without crashing", async () => {
    const { unmount } = await mountApp();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    for (const route of ROUTES) {
      await assertRoutePainted(route);
    }
    unmount();
  }, 120_000);

  it("dark theme: all registered routes render without crashing (real preference path)", async () => {
    await completeFirstRun("dark");
    const { unmount } = await mountApp();
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true), {
      timeout: 4000,
    });
    for (const route of ROUTES) {
      await assertRoutePainted(route);
    }
    unmount();
  }, 120_000);

  it("keyboard operability: interactive elements are native controls and Tab reaches the create FAB", async () => {
    /* jsdom يحتفظ بالموقع بين الاختبارات — نعود للرئيسية قبل التركيب. */
    window.history.pushState({}, "", "/");
    const { unmount } = await mountApp();
    const interactive = Array.from(
      document.querySelectorAll("button, a, input, select, textarea, [tabindex]"),
    );
    expect(interactive.length).toBeGreaterThan(3);
    /* لا عناصر «قابلة للنقر» غير أصلية: أي عنصر يحمل onclick دون أن يكون زرًا/رابطًا
     * يكسر عقد لوحة المفاتيح. */
    const fakeButtons = Array.from(document.querySelectorAll("[onclick]")).filter(
      el => !(el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement),
    );
    expect(fakeButtons).toEqual([]);

    /* NAV-001 (2026-09-16): زر «سجّل» المركزي أُزيل — عقد لوحة المفاتيح يُثبت
     * الآن الوصول بالتبويب إلى مقاعد الشريط الخمسة نفسها (الرئيسية). */
    const navRegion = document.querySelector('nav[aria-label="التنقل الرئيسي"]');
    /* M5.2 (قرار ١١/D-12): مقعد الفتح صار «مشروعي الآن». */
    const navButton = Array.from(document.querySelectorAll(".micro-bottom-nav button")).find(el =>
      el.textContent?.includes("مشروعي الآن"),
    );
    expect(navButton).toBeTruthy();
    expect(navRegion).toBeTruthy();
    const user = userEvent.setup();
    const starting = document.activeElement;
    let guard = 0;
    while (document.activeElement !== navButton && guard < 60) {
      await user.tab();
      guard += 1;
    }
    expect(document.activeElement).toBe(navButton);
    expect(starting).not.toBe(navButton);
    unmount();
  }, 30_000);
});
