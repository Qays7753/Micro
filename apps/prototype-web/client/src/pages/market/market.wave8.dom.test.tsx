/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 8 (أمر docs/market/orders/wave-8.md الخطوة 5
 * «ما أُجّل» §19.1/G-05): فحوص واجهة إذن الإشعارات بعد الإضافة — أول
 * فتح standalone لـ S-01 بعد «أُضيف» في S-10 (الحالة added المسجلة على
 * الخادم) يطلب إذن إشعارات المتصفح مرة واحدة (حوار المتصفح ذاته — لا
 * ورقة ولا نص سوق جديد)، و«ليس الآن»/غير المضاف لا يسألان، و«رفض»
 * المتصفح الدائم يسدّ إعادة السؤال، ورفض الجلسة لا يكرر النداء في
 * التحميل نفسه (علم الجلسة). الـAPI محاكى عند حد النقل وكشف standalone
 * من وحدة pwa/install بمحاكاة مضبوطة.
 *
 * وجزء الخطوة 5 الثاني (360/320 بخط 200% والوصولية): فحوص مصدر على
 * الأسطر التي تنكسر (flex-wrap) وحقل البحث بلا تسمية، وعنوان صفحة واحد
 * لكل شاشات السوق (الموجة 8 عيّنت السبع الباقية — اكتمال أحد عشر عنواناً).
 */
import React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import MarketMyListings from "@/pages/market/MarketMyListings";
/* علم «مرة واحدة في الجلسة» على مستوى الوحدة — يُصفَّر بين الاختبارات
 * وإلا تسرب بينها (لا تخزين متصفح هنا أصلاً — حراس التشخيص). */
import { resetInstallNotificationAskForTest } from "@/application/market/marketInstallNotifications";

const wouterState = vi.hoisted(() => ({ path: "/market/vendor" }));
/* S-10 wiring: standalone = true — أول فتح لتطبيق السوق المضاف. */
const installState = vi.hoisted(() => ({ standalone: true }));
vi.mock("@/pwa/install", () => ({
  isIosSafari: () => false,
  isStandaloneMode: () => installState.standalone,
  isBeforeInstallPromptEvent: (event: Event) =>
    typeof (event as { prompt?: unknown }).prompt === "function" &&
    (event as { userChoice?: unknown }).userChoice instanceof Promise,
}));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => ({}),
  useSearch: () => {
    const queryAt = wouterState.path.indexOf("?");
    return queryAt === -1 ? "" : wouterState.path.slice(queryAt + 1);
  },
}));
const sessionState = vi.hoisted(() => ({
  session: { authenticated: true },
  loading: false,
  failed: false,
  refresh: async () => undefined,
  signIn: (returnTo: string) => {
    window.location.assign(`/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`);
  },
  signOutAndRefresh: async () => undefined,
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
}));

const fetchMock = vi.fn();
const NOW = Date.now();

class FakeNotification {
  static permission: "default" | "granted" | "denied" = "default";
  static requestPermissionCalls = 0;
  static nextAnswer: "granted" | "denied" = "granted";

  static reset(): void {
    FakeNotification.permission = "default";
    FakeNotification.requestPermissionCalls = 0;
    FakeNotification.nextAnswer = "granted";
  }

  static async requestPermission(): Promise<"granted" | "denied"> {
    FakeNotification.requestPermissionCalls += 1;
    FakeNotification.permission = FakeNotification.nextAnswer;
    return FakeNotification.nextAnswer;
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => data,
    text: async () => JSON.stringify(data),
    clone() {
      return this;
    },
  } as unknown as Response;
}

function viewPayload() {
  return {
    vendor: {
      displayName: "شركة النور للتغليف",
      vendorType: "شركة",
      verifiedStatus: "verified",
      verifiedReason: null,
    },
    activeListings: 2,
    activeListingsLimit: 50,
    stats30: { published: 12, views: 345, contacts: 21 },
    tabs: { published: 2, needsAction: 0, review: 0, drafts: 0, paused: 0 },
    rows: [
      {
        id: "lst_1",
        listingNo: 20901,
        title: "كراتين",
        status: "published",
        revisionStatus: "none",
        priceMode: "fixed",
        price: "12.500",
        showFrom: false,
        unitId: "carton",
        unitOther: null,
        coverUrl: null,
        reason: null,
        hiddenAt: null,
        hideInDays: null,
        updatedAt: NOW - 3_600_000,
        stats30: { views: 55, contacts: 4 },
      },
    ],
  };
}

function profilePayload() {
  return {
    vendor: {
      displayName: "شركة النور للتغليف",
      vendorType: "manufacturer",
      termsVersion: "2026-12-16",
      verifiedStatus: "verified",
      verifiedReason: null,
      trustLevel: "new",
      memberSince: 1_735_000_000_000,
    },
    suggestedDisplayName: "مشروعي الأول",
    terms: {
      version: "2026-12-16",
      sections: [{ title: "ما هذا السوق", body: "سوق Micro يعرض إعلانات الموردين." }],
    },
    activeListings: 2,
    activeListingsLimit: 50,
    lastListingTemplate: null,
  };
}

/** مسارات الشبكة للصفحة مع حالة دعوة الإضافة المرادة (§19.1). */
function routesWithInviteState(inviteState: "shown" | "not_now" | "added" | null) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path === "/api/market/v2/vendor/install-invite") {
      return jsonResponse({ show: false, state: inviteState }, 200);
    }
    if (path.startsWith("/api/market/v2/vendor/listings")) return jsonResponse(viewPayload());
    if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload(), 200);
    if (path.startsWith("/api/market/v2/listing/") && path.endsWith("/owner")) {
      return jsonResponse({ listing: {}, contact: null }, 200);
    }
    if (path === "/api/auth/push-config") return jsonResponse({ configured: false, publicKey: null }, 200);
    return jsonResponse({}, 404);
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  FakeNotification.reset();
  resetInstallNotificationAskForTest();
  installState.standalone = true;
  vi.stubGlobal("Notification", FakeNotification);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("الموجة 8 الخطوة 5 — إذن الإشعارات بعد الإضافة (§19.1/G-05)", () => {
  it("أول فتح standalone بعد «أُضيف»: يطلب إذن المتصفح مرة واحدة (حوار المتصفح ذاته)", async () => {
    routesWithInviteState("added");
    render(<MarketMyListings />);
    await waitFor(() => {
      expect(FakeNotification.requestPermissionCalls).toBe(1);
    });
    /* لا ورقة سوق تُفتح في standalone ولا نص جديد — السلو كله حوار المتصفح. */
  });

  it("«ليس الآن» أو غير المضاف أو غير المورد: لا سؤال إطلاقاً", async () => {
    for (const state of ["not_now", "shown", null] as const) {
      fetchMock.mockReset();
      FakeNotification.reset();
      routesWithInviteState(state);
      render(<MarketMyListings />);
    }
    await waitFor(() => {
      expect(screenVendorPresent());
    });
    expect(FakeNotification.requestPermissionCalls).toBe(0);
  });

  it("«رفض» المتصفح الدائم: التحميل الثاني في الجلسة لا يكرر السؤال", async () => {
    FakeNotification.nextAnswer = "denied";
    routesWithInviteState("added");
    const { unmount } = render(<MarketMyListings />);
    await waitFor(() => {
      expect(FakeNotification.requestPermissionCalls).toBe(1);
    });
    unmount();
    /* التحميل الثاني (denied المسجلة متصفحياً): skipped — لا نداء ثانٍ. */
    routesWithInviteState("added");
    render(<MarketMyListings />);
    await waitFor(() => {
      expect(FakeNotification.requestPermissionCalls).toBe(1);
    });
  });

  it("غير standalone (المتصفح العادي): لا سؤال — الدعوة تُقرأ للورقة وحدها", async () => {
    installState.standalone = false;
    routesWithInviteState("added");
    render(<MarketMyListings />);
    await waitFor(() => {
      expect(screenVendorPresent());
    });
    expect(FakeNotification.requestPermissionCalls).toBe(0);
  });
});

function screenVendorPresent(): boolean {
  return document.body.textContent !== null && document.body.textContent.includes("شركة النور");
}

/* ─── الخطوة 5 (360/320 بخط 200% والوصولية) — فحوص مصدر بنمط فحوص CSS للموجات ─── */

function ruleBlockOf(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) return "";
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return "";
}

describe("الموجة 8 الخطوة 5 — 320 وبخط 200% بلا تمرير أفقي (فحص CSS)", () => {
  const contactCss = readFileSync("client/src/styles/market-contact.css", "utf8");
  const detailCss = readFileSync("client/src/styles/market-detail.css", "utf8");

  it("سطر رقم التواصل وزر النسخ ينكسر (flex-wrap) — الرقم سلسلة غير قابلة للكسر بخط 200%", () => {
    const lineBlock = ruleBlockOf(contactCss, ".market-contact__number-line");
    expect(lineBlock).toContain("flex-wrap: wrap");
    /* لا قصّ ولا مسح للرقم — الزر يهبط سطراً ثانياً وحده. */
    expect(lineBlock).not.toMatch(/overflow-x/);
  });

  it("سطر السعر الكبير وسطر المورد ينكسران — وحدة القياس ووسم التوثيق يهبطان سطراً ثانياً", () => {
    const priceBlock = ruleBlockOf(detailCss, ".market-price__main");
    expect(priceBlock).toContain("flex-wrap: wrap");
    const supplierBlock = ruleBlockOf(detailCss, ".market-supplier__name-line");
    expect(supplierBlock).toContain("flex-wrap: wrap");
  });
});

describe("الموجة 8 الخطوة 5 — الوصولية: حقل البحث بتسمية وعنوان صفحة واحد لكل شاشة", () => {
  it("حقل البحث في إعلاناتي له aria-label من الكتالوج (العنصر النائب وحده ليس تسمية دائمة)", () => {
    const page = readFileSync("client/src/pages/market/MarketMyListings.tsx", "utf8");
    expect(page).toContain('aria-label={t("mk.ml.search_placeholder")}');
  });

  /* أمر ما قبل الإطلاق 6.5 (SYS-58): الصفحات العامة تسجّل ملكية عنوانها
   * عبر claimPageTitle(location, …) كي لا تكتب القشرة فوقه —
   * الإدارة (إطارها المستقل خارج القشرة العامة) تبقى على document.title. */
  it("كل شاشات السوق العشر تعيّن عنوانها من الكتالوج بملكية الصفحة، ومركز التنبيهات القديم صار إحالة إلى المركز الواحد — لا شاشة بلا عنوان", () => {
    const titled: Array<[string, string]> = [
      ["client/src/pages/market/MarketHome.tsx", 'claimPageTitle(location, t("mk.doc.market"))'],
      ["client/src/pages/market/MarketCategories.tsx", 'claimPageTitle(location, t("mk.doc.categories"))'],
      ["client/src/pages/market/MarketCategory.tsx", 'claimPageTitle(location, t("mk.doc.category"))'],
      ["client/src/pages/market/MarketSearchPanel.tsx", 'claimPageTitle(location, t("mk.doc.search"))'],
      ["client/src/pages/market/MarketSearchResults.tsx", 'claimPageTitle(location, t("mk.doc.results"))'],
      ["client/src/pages/market/MarketListing.tsx", 'claimPageTitle(location, t("mk.doc.listing"))'],
      ["client/src/pages/market/MarketSaved.tsx", 'claimPageTitle(location, t("mk.m11.title") + " · Micro")'],
      /* ش5 (أمر مركز إشعارات واحد 29/12/2026): مركز تنبيهات السوق
       * القديم صار إحالة بديلة إلى المركز الواحد /notifications — لم يعد
       * شاشة بعنوان خاص، وعنوان «الإشعارات» يعود الآن من تسمية الملاحة
       * للمسار الواحد (navigation.ts) ويُثبت في OwnerNotifications.dom.test.tsx. */
      ["client/src/pages/market/MarketNotifications.tsx", 'Redirect to="/notifications" replace'],
      ["client/src/pages/market/MarketMyListings.tsx", 'claimPageTitle(location, t("mk.doc.my_listings"))'],
      ["client/src/pages/market/MarketEditor.tsx", 'claimPageTitle(location, t("mk.doc.editor"))'],
      ["client/src/pages/admin/AdminMarketPage.tsx", 'document.title = t("mk.adm.doc_title")'],
    ];
    for (const [file, needle] of titled) {
      const page = readFileSync(file, "utf8");
      expect(page.includes(needle), `${file} misses ${needle}`).toBe(true);
    }
  });

  it("مفاتيح العناوين السبعة الجديدة في الكتالوج بنصها العربي — اللاحقة « · Micro» داخل النص", () => {
    const ar = readFileSync("client/src/application/market/strings/ar.ts", "utf8");
    const keys = readFileSync("client/src/application/market/strings/keys.ts", "utf8");
    const titles: Array<[string, string]> = [
      ["mk.doc.categories", "كل الأقسام · Micro"],
      ["mk.doc.category", "قسم · Micro"],
      ["mk.doc.search", "البحث في السوق · Micro"],
      ["mk.doc.results", "النتائج · Micro"],
      ["mk.doc.listing", "تفاصيل الإعلان · Micro"],
      ["mk.doc.my_listings", "إعلاناتي · Micro"],
      ["mk.doc.editor", "محرر الإعلان · Micro"],
    ];
    for (const [key, value] of titles) {
      expect(ar.includes(`"${key}": "${value}"`), `${key} -> ${value}`).toBe(true);
      expect(keys.includes(`"${key}"`), `keys.ts ${key}`).toBe(true);
    }
  });
});
