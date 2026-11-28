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

/* كل مسارات الموجّه المسجّلة (125 = أنماط القائمة كاملة؛ /ask أُضيف EX-D21،
 * و/admin أُضيف G02/Q129 بالاستكمال المستمر 2026-11-22، و/manage/start أُضيف
 * مانج-في₂ M5.1 2026-11-28، ومسارات المالية الأربعة أُضيفت M5.4
 * ومسارات الصناديق الأربعة أُضيفت M5.5
 * ومسارات الحركات والمستحقات الخمسة أُضيفت M5.6
 * ومسار نافذة المطابقة أُضيف M5.7)؛ المسارات ذات
 * المعاملات تُفتح بمعرّف تجريبي — الصفحة تعرض فراغها الصادق (غير موجود/خطأ
 * قراءة) وهو نفسه ضمن العقد. R10-B4/F-015: القائمة صارت مغطاة ميكانيكيًا
 * — اختبار المزامنة RouterSmokeSync.r10b.test.ts يفشل عند أي انجراف بين
 * هذه القائمة وأنماط الموجّه (كانت 9 أنماط + الافتراضي غائبة والتعليق
 * يقول 55 بينما 56). */
const ROUTES: readonly string[] = [
  "/",
  "/orders",
  "/orders/new",
  "/orders/order-x",
  "/orders/order-x/deliver",
  "/orders/draft/draft-x",
  "/orders/draft/draft-x/agreement",
  "/orders/draft/draft-x/cost",
  "/finance",
  "/finance/activity",
  "/finance/statement",
  "/finance/owner-entitlement",
  "/finance/g5/declaration",
  "/finance/new/event-x",
  "/finance/withdraw",
  "/cash",
  "/cash/count",
  "/cash/distribute",
  "/cash/transfer",
  "/cash/wallet/wallet-x",
  "/cash/wallet/wallet-x/adjust",
  "/cash/wallet/wallet-x/opening-later",
  "/cash/wallet/new",
  "/cash/entry/entry-x/reverse",
  "/schedule",
  "/schedule/schedule-x",
  "/inventory",
  "/inventory/material/material-x/confirm",
  "/inventory/material/new",
  "/inventory/movement/movement-x",
  "/inventory/movement/movement-x/reverse",
  "/catalog",
  "/suppliers",
  "/suppliers/purchase/purchase-x",
  "/suppliers/purchase/purchase-x/payment",
  "/assets",
  "/assets/asset-x",
  "/assets/new",
  "/loans",
  "/loans/loan-x",
  "/loans/new",
  "/parties",
  "/collect",
  "/profile",
  "/settings",
  "/tools",
  /* NAV-001: السوق — سطح إعلان «قريبًا» يرسم في الوضعين. */
  "/market",
  "/market/vendor",
  "/market/vendor/new",
  "/market/listing/lst_smoke_sample",
  "/market/review",
  "/delivery",
  "/delivery/booking/new",
  "/delivery/booking/dlv_smoke_sample",
  "/delivery/drivers",
  /* إغلاق فجوات §17 (2026-11-12، مطالبة WS-249): طابور مراجعة التوصيل
   * للمراجع المخول — سطح قارئ كطابور مراجعة السوق (OD17/OD22/OD28–OD31). */
  "/delivery/review",
  "/driver",
  "/driver/booking/dlv_smoke_sample",
  /* EX-D21 (Phase B): مدخل Ask Micro الشامل — عمق موحد للسياقين. */
  "/ask",
  /* الاستكمال المستمر (G02/Q129 — أمر المالك 7593b9c4، نفس-الـPR 2026-11-22):
   * لوحة المشرف — الزائر غير الموثق يرى بوابة الدخول الصادقة (تُرسم داخل
   * <main> الخاص بالصدفة كأي مسار — عقد الدخان نفسه). */
  "/admin",
  /* R10-B4/F-015: الأنماط العشرة الغائبة — بترتيب الموجّه نفسه. */
  /* الإحالة الموثقة EXE-009: المسار الموازي القديم لسحب المالك يعبر إلى المدخل الموحد. */
  "/finance/new/owner_withdrawal_cash",
  "/finance/more",
  "/finance/upcoming",
  "/finance/recurring",
  "/finance/recurring/new",
  "/finance/recurring/reminder-x",
  "/finance/recurring/reminder-x/edit",
  /* FIN-001: القرض المستلم — المحرر والتفصيل قبل نمط :id الأعم. */
  "/loans/received/new",
  "/loans/received/loan-x",
  /* المسار الافتراضي (catch-all): صفحة غير موجود الصادقة. */
  "/no-such-route-x",
  "/tools/calculator",
  "/tools/estimate/estimate-x",
  "/tools/hour-value",
  "/tools/sales-quantity",
  "/tools/invoice-share",
  "/tools/idea-review",
  "/tools/integrity",
  "/review",
  "/foundation",
  "/direct-sales/new",
  "/direct-sales/sale-x",
  "/share/preview",
  "/setup",
  "/manage/start",
  "/manage/settings",
  "/manage/return/orders",
  "/manage/return/balances",
  "/manage/return/confirm",
  "/manage/tracker",
  "/manage/sale/sale-x",
  "/manage/products",
  "/manage/products/new",
  "/manage/products/product-x",
  "/manage/finance",
  "/manage/finance/income",
  "/manage/finance/position",
  "/manage/finance/sources",
  "/manage/boxes",
  "/manage/boxes/add",
  "/manage/boxes/merge",
  "/manage/boxes/split",
  "/manage/activity",
  "/manage/activity/op-x",
  "/manage/reconcile",
  "/manage/balances",
  "/manage/balances/line-x",
  "/manage/balances/add-prior",
  "/manage/op/sale",
  "/manage/op/collect",
  "/manage/op/expense",
  "/manage/op/owner",
  "/manage/op/transfer",
  "/manage/op/sale-delivery",
  "/manage/op/sale-delivery/sale-x",
  "/manage/op/prepayment",
  "/manage/op/prepayment/sale-x",
  "/manage/op/deliver/sale-x",
  "/manage/op/cancel-sale/sale-x",
  "/manage/op/return/sale-x",
  "/manage/op/undo-delivery/sale-x",
  "/manage/op/price-correction/sale-x",
  "/manage/op/writeoff",
  "/manage/op/write-off",
  "/manage/op/tracker-hide/sale-x",
  "/manage/op/cancel/op-x",
];

async function mountApp() {
  const utils = render(<App />);
  /* الإقلاع: انتظار عبور بوابة الإقلاع (جارٍ فتح مشروعك المحلي… تختفي). */
  await waitFor(
    () => {
      expect(screen.queryByText("جارٍ فتح مشروعك المحلي…")).toBeNull();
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
