/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 5 (أمر docs/market/orders/wave-5.md الخطوة 5):
 * فحوص واجهة إعلاناتي (jsdom) — S-01 البنية والترتيب (الصفان ثم المقاييس
 * الثلاثة ثم التبويبات الخمسة ثم القائمة ثم شريط الإضافة)، والضيف ببوابة
 * الدخول بوجهة الرجوع، وبلا ملف مورد 409 → «ابدأ البيع في السوق.»،
 * والتبويبات والاختيار الافتراضي «تحتاج إجراء» وإلا «منشورة» (مع القراءة
 * الأولى بلا ?tab — علة الجلد الأبدي اكتُشفت هنا وأصلحت)، و?tab= من
 * الرابط محترم، والبحث (يظهر بعد 6 إعلانات، يقرأ بq= ويحسب الأعداد
 * للمطابق، وبلا مطابق «لا إعلانات تطابق "{النص}".»)، وأزرار الصف لكل
 * حالة (جدول 3.1: تحديث سريع/أكّد التوفر/أعد النشر/أعد الإظهار/أكمل
 * الإعلان/عدّل وأعد الإرسال؛ pending بلا زر) وأسطر الـmeta بحسب الحالة و✓
 * في الزر بعد النجاح ثم إعادة القراءة (ح15)، و«⋯» بأفعالها بترتيبها
 * و«احذف» آخرها بنغمة problem، وS-09 ورقتا الإيقاف والحذف النهائي بزريهما،
 * وS-02 ورقة التحديث السريع (سطر يسري فوراً، السعر بنفس الطريقة، أقل طلب
 * ومضاعف وتوفر المنتجات، الخيارات بورقتها الثانية، الخروج بتغييرات،
 * والخدمة بلا وحدة ولا أقل طلب)، وM-09 شريط المورد و«تحديث سريع» فعّال
 * محروس في market.pages.dom.test.tsx، وإغلاق المحرر إلى التبويب الجديد في
 * market.editor.dom.test.tsx؛ و«320 بلا تمرير أفقي» محروس بفحص CSS.
 * الـAPI محاكى عند حد النقل.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import MarketMyListings from "@/pages/market/MarketMyListings";

const wouterState = vi.hoisted(() => ({ path: "/market/vendor" }));
const assignMock = vi.hoisted(() => vi.fn());
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => ({}),
  /* ووستر يعيد جملة الاستعلام وحدها — لا المسار كاملاً (تحليل ?tab). */
  useSearch: () => {
    const queryAt = wouterState.path.indexOf("?");
    return queryAt === -1 ? "" : wouterState.path.slice(queryAt + 1);
  },
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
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

const fetchMock = vi.fn();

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

/* ─── بيانات ثابتة متسقة عبر الاختبارات ─── */

const NOW = Date.now();

function myRow(id: string, status: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    listingNo: 20900 + Number(id.replace(/\D/g, "").slice(-2) || 1),
    title: `كراتين ${id}`,
    status,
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
    ...overrides,
  };
}

function viewPayload(overrides: Record<string, unknown> = {}) {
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
    rows: [myRow("lst_1", "published"), myRow("lst_2", "published")],
    ...overrides,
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

/** عرض المالك (M-09) الذي تقرأ منه ورقة التحديث السريع قيمها الحالية. */
function ownerPayload() {
  return {
    listing: {
      id: "lst_1",
      listingNo: 20901,
      title: "كراتين lst_1",
      subcategoryName: "كراتين شحن",
      mainCategoryIcon: "Package",
      condition: "new",
      madeInJordan: true,
      publishedAt: NOW - 86_400_000,
      views: 320,
      freshness: null,
      priceMode: "fixed",
      price: "12.500",
      priceNote: null,
      tiers: [],
      unitId: "carton",
      unitOther: null,
      minQty: "10",
      multiplier: "1",
      areaName: "خلدا",
      cityName: "عمان",
      availability: "available",
      deliveryMode: "deliver",
      deliverCities: [{ id: 1, name: "عمان" }],
      servesCities: [],
      paymentMethods: ["cash"],
      contactHours: { always: true, days: null, from: null, to: null },
      availableNow: true,
      hasWhatsapp: true,
      preferredChannel: "call",
      vendor: {
        id: "ven_1",
        displayName: "شركة النور للتغليف",
        verified: true,
        vendorType: "شركة",
        memberSince: NOW - 90 * 86_400_000,
        otherPublishedCount: 4,
      },
      gallery: [],
      options: [{ id: "o1", name: "40×30×20", price: "0.750", minQty: "10", availability: "available" }],
      description: null,
      properties: [],
    },
    status: "published",
    statusReason: null,
    stats: {
      days7: { views: 90, calls: 5, whatsapp: 3, saves: 2 },
      days30: { views: 320, calls: 18, whatsapp: 9, saves: 11 },
    },
  };
}

/** عدّ النداءات على مسار واحد (GET/POST معاً). */
function callsOf(pathPart: string, method?: string): number {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const path = String(input);
    if (!path.includes(pathPart)) return false;
    if (method === undefined) return true;
    return (init?.method ?? "GET").toUpperCase() === method;
  }).length;
}

interface RoutesOptions {
  view?: () => unknown;
  profile?: unknown;
  owner?: unknown;
  ownerStatus?: number;
  listingsStatus?: number;
  listingsBody?: unknown;
  post?: () => unknown;
}

/** مسارات الشبكة للصفحة: القائمة والملف والتحويلات وعرض المالك. */
function myListingsRoutes(opts: RoutesOptions = {}) {
  const view = opts.view ?? viewPayload;
  const profile = opts.profile === undefined ? profilePayload() : opts.profile;
  const owner = opts.owner === undefined ? ownerPayload() : opts.owner;
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (path.startsWith("/api/market/v2/vendor/listings")) {
      if (opts.listingsStatus !== undefined) return jsonResponse(opts.listingsBody, opts.listingsStatus);
      return jsonResponse(view());
    }
    if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profile, 200);
    if (path.startsWith("/api/market/v2/listing/") && path.endsWith("/owner")) {
      return jsonResponse(owner, opts.ownerStatus ?? 200);
    }
    if (method === "POST" && /\/(confirm|republish|restore|pause|delete|quick-update)$/.test(path)) {
      return jsonResponse(opts.post ? opts.post() : { status: "published", revisionStatus: "none" }, 200);
    }
    return jsonResponse({}, 404);
  });
}

function renderMyListings() {
  return render(<MarketMyListings />);
}

const FOLLOWING = 4;

/** b يلي a في المستند؟ (ترتيب العرض — compareDocumentPosition). */
function follows(a: Element, b: Element): boolean {
  return (a.compareDocumentPosition(b) & FOLLOWING) !== 0;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  /* الموجة 6 (أمر wave-6.md الخطوة 3): jsdom يفتقر إلى matchMedia —
   * يستخدمه فحص standalone لورقة S-10 (نمط MicroRouter.setupRedirect
   * نفسه). */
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
  Object.defineProperty(window, "location", {
    value: { ...window.location, origin: "https://micro.test", assign: assignMock },
    configurable: true,
    writable: true,
  });
  assignMock.mockClear();
  sessionState.session.authenticated = true;
  wouterState.path = "/market/vendor";
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("S-01 — البنية والترتيب والحالات", () => {
  it("الضيف: بوابة الدخول بوجهة الرجوع (زر واحد لا قائمة)", async () => {
    sessionState.session.authenticated = false;
    myListingsRoutes();
    const { container } = renderMyListings();
    expect(await screen.findByTestId("market-ml-gate")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "إعلاناتي" })).toBeTruthy();
    expect(container.querySelector('[data-testid="market-ml-list"]')).toBeNull();
    /* سوق-71 (أمر باقي السوق 27/12/2026): الزر يفتح ورقة الدخول M-12 بعنوانها
     * (كان يدخل مباشرة) — الدخول نفسه من زر الورقة بوجهة الرجوع نفسها. */
    fireEvent.click(screen.getByRole("button", { name: "الدخول عبر Google" }));
    expect(await screen.findByText("سجّل دخولك لترى إعلاناتك")).toBeTruthy();
    fireEvent.click(await screen.findByTestId("market-login-signin"));
    expect(assignMock).toHaveBeenCalledTimes(1);
    expect(assignMock.mock.calls[0][0]).toContain(encodeURIComponent("/market/vendor"));
  });

  it("بلا ملف مورد (409 vendor_profile_required): «ابدأ البيع في السوق.» بأسطرها الثلاثة وشريط الإضافة — بلا تبويبات ولا قائمة", async () => {
    myListingsRoutes({
      listingsStatus: 409,
      listingsBody: { error: { code: "vendor_profile_required", reason: "complete_vendor_profile_first" } },
      profile: {
        vendor: null,
        suggestedDisplayName: "مشروعي",
        terms: { version: "2026-12-16", sections: [] },
        activeListings: 0,
        activeListingsLimit: 50,
        lastListingTemplate: null,
      },
    });
    renderMyListings();
    expect(await screen.findByText("ابدأ البيع في السوق.")).toBeTruthy();
    expect(screen.getByText("اعرض ما تبيعه لأصحاب المشاريع في الأردن.")).toBeTruthy();
    expect(screen.getByText("يتواصل معك المهتمون مباشرةً بالاتصال أو عبر واتساب.")).toBeTruthy();
    expect(screen.getByText("تابع عدد من شاهدوا إعلانك وتواصلوا معك.")).toBeTruthy();
    expect(screen.getByTestId("market-ml-add")).toBeTruthy();
    expect(screen.queryByTestId("market-ml-tabs")).toBeNull();
    expect(screen.queryByTestId("market-ml-list")).toBeNull();
  });

  it("الجاهز: الترتيب — الرأس فصفّا البيانات (S-03 والتوثيق زر يفتح S-04 — الموجة 6) ف«آخر 30 يوماً» بمقاييسها فالتبويبات الخمسة بأعدادها فالقائمة فشريط الإضافة", async () => {
    myListingsRoutes();
    renderMyListings();
    expect(await screen.findByTestId("market-ml-list")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "إعلاناتي" })).toBeTruthy();
    const vendorData = screen.getByTestId("market-ml-vendor-data");
    expect(vendorData.textContent).toContain("بيانات المورد");
    expect(vendorData.textContent).toContain("شركة النور للتغليف");
    const verification = screen.getByTestId("market-ml-verification");
    expect(verification.textContent).toContain("التوثيق");
    expect(verification.textContent).toContain("موثّق");
    /* الموجة 6 (أمر wave-6.md الخطوة 3): صف التوثيق صار زراً — يفتح ورقة
     * S-4 (الحالات الأربع تُقرأ من الملف). */
    expect(verification.tagName).toBe("BUTTON");
    fireEvent.click(verification);
    expect(screen.getByTestId("market-verification-sheet")).toBeTruthy();
    expect(screen.getByTestId("market-vf-verified")).toBeTruthy();
    const metrics = screen.getByText("آخر 30 يوماً");
    expect(screen.getByText("345")).toBeTruthy();
    expect(screen.getByText("21")).toBeTruthy();
    expect(screen.getByText("مشاهدات")).toBeTruthy();
    expect(screen.getByText("تواصل")).toBeTruthy();
    const tabs = screen.getByTestId("market-ml-tabs");
    const list = screen.getByTestId("market-ml-list");
    const add = screen.getByTestId("market-ml-add");
    expect(follows(vendorData, metrics)).toBe(true);
    expect(follows(metrics, tabs)).toBe(true);
    expect(follows(tabs, list)).toBe(true);
    expect(follows(list, add)).toBe(true);
    expect(screen.getByTestId("market-ml-tab-published").textContent).toBe("منشورة (2)");
    expect(screen.getByTestId("market-ml-tab-action").textContent).toBe("تتطلب إجراءً (0)");
    expect(screen.getByTestId("market-ml-tab-review").textContent).toBe("قيد المراجعة (0)");
    expect(screen.getByTestId("market-ml-tab-drafts").textContent).toBe("مسودات (0)");
    expect(screen.getByTestId("market-ml-tab-paused").textContent).toBe("موقوفة (0)");
  });

  it("زر الرجوع إلى السوق و«أضف إعلاناً» إلى المحرر وصف بيانات المورد يفتح ورقة S-03", async () => {
    myListingsRoutes();
    renderMyListings();
    await screen.findByTestId("market-ml-list");
    fireEvent.click(screen.getByLabelText("رجوع"));
    expect(wouterState.path).toBe("/market");
    wouterState.path = "/market/vendor";
    fireEvent.click(screen.getByTestId("market-ml-add"));
    expect(wouterState.path).toBe("/market/vendor/new");
    wouterState.path = "/market/vendor";
    fireEvent.click(screen.getByTestId("market-ml-vendor-data"));
    expect(await screen.findByTestId("market-vendor-profile-sheet")).toBeTruthy();
  });
});

describe("S-01 — التبويبات والافتراضي", () => {
  it("الافتراضي «تحتاج إجراء» إن لم يكن صفراً: القراءة الأولى بلا ?tab تُبعث ثم التبديل بإعادة قراءة", async () => {
    let reads = 0;
    myListingsRoutes({
      view: () => {
        reads += 1;
        return viewPayload({
          tabs: { published: 2, needsAction: 3, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_3", "needs_confirm", { hideInDays: 5 })],
        });
      },
    });
    renderMyListings();
    expect(await screen.findByTestId("market-ml-list")).toBeTruthy();
    expect(reads).toBe(2);
    const action = screen.getByTestId("market-ml-tab-action");
    expect(action.getAttribute("aria-selected")).toBe("true");
    expect(action.textContent).toBe("تتطلب إجراءً (3)");
    expect(screen.getByTestId("market-ml-row-lst_3")).toBeTruthy();
  });

  it("needsAction صفر: الافتراضي «منشورة» بلا إعادة قراءة زائدة (قفل المفتاح — قراءة واحدة)", async () => {
    let reads = 0;
    myListingsRoutes({ view: () => ((reads += 1), viewPayload()) });
    renderMyListings();
    await screen.findByTestId("market-ml-list");
    expect(reads).toBe(1);
    expect(screen.getByTestId("market-ml-tab-published").getAttribute("aria-selected")).toBe("true");
  });

  it("?tab=review من الرابط محترم: يبدأ عليه مباشرة بقراءة واحدة", async () => {
    let reads = 0;
    myListingsRoutes({
      view: () => (
        (reads += 1),
        viewPayload({
          tabs: { published: 0, needsAction: 0, review: 1, drafts: 0, paused: 0 },
          rows: [myRow("lst_4", "pending")],
        })
      ),
    });
    wouterState.path = "/market/vendor?tab=review";
    renderMyListings();
    expect(await screen.findByTestId("market-ml-row-lst_4")).toBeTruthy();
    expect(reads).toBe(1);
    expect(screen.getByTestId("market-ml-tab-review").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("market-ml-row-lst_4").textContent).toContain("قيد المراجعة");
  });

  it("ضغط «مسودات» يقرأ بtab=drafts؛ والتبويب الفارغ بنصه («لا مسودات.»)", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({ tabs: { published: 2, needsAction: 0, review: 0, drafts: 1, paused: 0 }, rows: [] }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-empty");
    expect(screen.getByText("لا توجد إعلانات منشورة.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-ml-tab-drafts"));
    await waitFor(() => {
      expect(screen.getByText("لا توجد مسودات.")).toBeTruthy();
    });
    const draftsCall = fetchMock.mock.calls.find(([input]) => String(input).includes("tab=drafts"));
    expect(draftsCall).toBeTruthy();
  });
});

describe("S-01 — البحث", () => {
  it("أقل من 6 إعلانات: لا بحث؛ وبعد 6: البحث يقرأ بq= ويعرض أعداد المطابق مع سطر البحث ومسحه", async () => {
    let querySeen: string | null = null;
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 7, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: Array.from({ length: 7 }, (_, i) => myRow(`lst_1${i}`, "published")),
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-list");
    const input = await screen.findByTestId("market-ml-search");
    expect(input.getAttribute("placeholder")).toBe("ابحث في إعلاناتك");
    fetchMock.mockImplementation(async (input2: RequestInfo | URL) => {
      const path = String(input2);
      if (path.startsWith("/api/market/v2/vendor/listings")) {
        const url = new URL(path, "https://micro.test");
        querySeen = url.searchParams.get("q");
        if (querySeen !== null && querySeen !== "") {
          return jsonResponse(
            viewPayload({
              tabs: { published: 2, needsAction: 0, review: 0, drafts: 0, paused: 0 },
              rows: [myRow("lst_10", "published"), myRow("lst_11", "published")],
            }),
          );
        }
        return jsonResponse(
          viewPayload({
            tabs: { published: 7, needsAction: 0, review: 0, drafts: 0, paused: 0 },
            rows: Array.from({ length: 7 }, (_, i) => myRow(`lst_1${i}`, "published")),
          }),
        );
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload(), 200);
      return jsonResponse({}, 404);
    });
    fireEvent.change(input, { target: { value: "كراتين" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => {
      expect(screen.getByText("بحث: كراتين")).toBeTruthy();
    });
    expect(querySeen).toBe("كراتين");
    expect(screen.getByTestId("market-ml-tab-published").textContent).toBe("منشورة (2)");
    fireEvent.click(screen.getByTestId("market-ml-search-clear"));
    await waitFor(() => {
      expect(screen.queryByText("بحث: كراتين")).toBeNull();
    });
    expect(screen.getByTestId("market-ml-tab-published").textContent).toBe("منشورة (7)");
  });

  it("بلا مطابق: لا إعلانات تطابق نص البحث — بنصّه الحرفي", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 7, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: Array.from({ length: 7 }, (_, i) => myRow(`lst_1${i}`, "published")),
        }),
    });
    renderMyListings();
    const input = await screen.findByTestId("market-ml-search");
    fetchMock.mockImplementation(async (input2: RequestInfo | URL) => {
      const path = String(input2);
      if (path.startsWith("/api/market/v2/vendor/listings")) {
        return jsonResponse(
          viewPayload({ tabs: { published: 0, needsAction: 0, review: 0, drafts: 0, paused: 0 }, rows: [] }),
        );
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload(), 200);
      return jsonResponse({}, 404);
    });
    fireEvent.change(input, { target: { value: "لا شيء" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(await screen.findByText('لا توجد إعلانات تطابق "لا شيء".')).toBeTruthy();
  });
});

describe("S-01 — أزرار الصف لكل حالة (جدول 3.1) وأسطر الـmeta", () => {
  function actionOf(id: string) {
    return screen.getByTestId(`market-order-action-${id}`);
  }

  it("published: «تحديث سريع» يفتح S-02؛ والmeta إحصاء 30 يوماً للصف؛ والسعر بصيغة البطاقة بوحدة واحدة؛ والصف يفتح التفاصيل", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          rows: [myRow("lst_1", "published", { stats30: { views: 120, contacts: 9 } })],
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
        }),
    });
    renderMyListings();
    const row = await screen.findByTestId("market-ml-row-lst_1");
    expect(actionOf("lst_1").textContent).toBe("تحديث سريع");
    expect(row.textContent).toContain("المشاهدات 120 · التواصل 9");
    expect(row.textContent).toContain("12.500 د / كرتونة · الإعلان 20901");
    expect(row.textContent).not.toContain("كرتونة / كرتونة");
    fireEvent.click(actionOf("lst_1"));
    expect(await screen.findByTestId("market-ml-quick")).toBeTruthy();
    wouterState.path = "/market/vendor";
    fireEvent.click(
      screen.getByTestId("market-ml-row-lst_1").querySelector(".market-order-row__main") as HTMLElement,
    );
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/listing/lst_1");
    });
  });

  it("needs_confirm: «أكّد التوفر» → POST + «تم» (✓ — ح15) ثم إعادة القراءة والتبويب يخلو", async () => {
    let reads = 0;
    const gate: { resolve: ((value: Response) => void) | null } = { resolve: null };
    const confirmResult = { status: "published", revisionStatus: "none" };
    const firstView = viewPayload({
      tabs: { published: 0, needsAction: 1, review: 0, drafts: 0, paused: 0 },
      rows: [myRow("lst_2", "needs_confirm", { hideInDays: 5 })],
    });
    const afterView = viewPayload({
      tabs: { published: 0, needsAction: 0, review: 0, drafts: 0, paused: 0 },
      rows: [],
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      /* تحويلات الفعل قبل مسار القائمة — المسار نفسه يبدأ بـ vendor/listings. */
      if (method === "POST" && path.endsWith("/confirm")) return jsonResponse(confirmResult, 200);
      if (path.startsWith("/api/market/v2/vendor/listings")) {
        reads += 1;
        /* البذرة ثم إعادة قراءة الافتراضي (action) — العرض الأول؛ ثم إعادة
         * القراءة بعد الفعل مقيّدة يدوياً كي يُقاس ✓ والزر المعطّل قبل
         * الانتقال (ح15). */
        if (reads <= 2) return jsonResponse(firstView);
        return new Promise(resolve => {
          gate.resolve = resolve;
        });
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload(), 200);
      if (method === "POST" && path.endsWith("/confirm")) return jsonResponse(confirmResult, 200);
      return jsonResponse({}, 404);
    });
    renderMyListings();
    const row = await screen.findByTestId("market-ml-row-lst_2");
    expect(row.textContent).toContain("يُخفى بعد 5 أيام إن لم تؤكد توفره.");
    expect(row.textContent).toContain("المشاهدات 55 · التواصل 4");
    fireEvent.click(actionOf("lst_2"));
    await waitFor(() => {
      expect(callsOf("/listings/lst_2/confirm", "POST")).toBe(1);
    });
    await waitFor(() => {
      expect(actionOf("lst_2").textContent).toBe("✓"); /* سوق-68: ✓ في الزر بلا كلمة «تم» */
    });
    expect(actionOf("lst_2").hasAttribute("disabled")).toBe(true);
    gate.resolve?.(jsonResponse(afterView));
    await waitFor(() => {
      expect(screen.getByText("لا يوجد ما يتطلب إجراءً.")).toBeTruthy();
    });
  });

  it("hidden: «أعد النشر» → POST republish؛ وpaused: «أعد الإظهار» → POST restore؛ وmeta الإخفاء بتاريخه", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 0, needsAction: 2, review: 0, drafts: 0, paused: 1 },
          rows: [myRow("lst_3", "hidden", { hiddenAt: NOW - 86_400_000 }), myRow("lst_5", "paused")],
        }),
    });
    renderMyListings();
    const hidden = await screen.findByTestId("market-ml-row-lst_3");
    expect(hidden.textContent).toContain("أُخفي");
    expect(actionOf("lst_3").textContent).toBe("أعد النشر");
    fireEvent.click(actionOf("lst_3"));
    await waitFor(() => {
      expect(callsOf("/listings/lst_3/republish", "POST")).toBe(1);
    });
    expect(actionOf("lst_5").textContent).toBe("أعد الإظهار");
    fireEvent.click(actionOf("lst_5"));
    await waitFor(() => {
      expect(callsOf("/listings/lst_5/restore", "POST")).toBe(1);
    });
  });

  it("draft: «أكمل الإعلان» والصف كلاهما إلى المحرر؛ وneeds_edit: «عدّل وأعد الإرسال» مع سببه", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 0, needsAction: 1, review: 0, drafts: 1, paused: 0 },
          rows: [myRow("lst_6", "needs_edit", { reason: "العنوان مخالف" })],
        }),
    });
    renderMyListings();
    const needsEdit = await screen.findByTestId("market-ml-row-lst_6");
    expect(needsEdit.textContent).toContain("السبب: العنوان مخالف");
    expect(actionOf("lst_6").textContent).toBe("عدّل وأعد الإرسال");
    fireEvent.click(actionOf("lst_6"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor/listing/lst_6/edit");
    });
  });

  it("draft: زر «أكمل الإعلان» إلى المحرر وضغط الصف إلى المحرر أيضاً (S-05)", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 0, needsAction: 0, review: 0, drafts: 1, paused: 0 },
          rows: [myRow("lst_7", "draft")],
        }),
    });
    wouterState.path = "/market/vendor?tab=drafts";
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_7");
    expect(actionOf("lst_7").textContent).toBe("أكمل الإعلان");
    fireEvent.click(
      screen.getByTestId("market-ml-row-lst_7").querySelector(".market-order-row__main") as HTMLElement,
    );
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor/listing/lst_7/edit");
    });
  });

  it("pending: بلا زر سريع (ولا ⋯ تفتح أفعالاً)؛ والصف إلى التفاصيل؛ وadmin_suspended: بلا أزرار وسببه ظاهر", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 0, needsAction: 1, review: 1, drafts: 0, paused: 0 },
          rows: [myRow("lst_8", "pending"), myRow("lst_9", "admin_suspended", { reason: "مخالفة مثبتة" })],
        }),
    });
    renderMyListings();
    const pending = await screen.findByTestId("market-ml-row-lst_8");
    expect(pending.querySelector(".market-order-row__action")).toBeNull();
    fireEvent.click(pending.querySelector(".market-order-row__main") as HTMLElement);
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/listing/lst_8");
    });
    const admin = screen.getByTestId("market-ml-row-lst_9");
    expect(admin.textContent).toContain("موقوف من الإدارة");
    expect(admin.textContent).toContain("السبب: مخالفة مثبتة");
    expect(admin.querySelector(".market-order-row__action")).toBeNull();
    fireEvent.click(screen.getByTestId("market-order-more-lst_9"));
    await waitFor(() => {
      expect(screen.getByTestId("market-ml-more").querySelectorAll("button.market-sheet-action").length).toBe(
        0,
      );
    });
  });
});

describe("S-01 — «⋯» (ورقة الأفعال)", () => {
  it("published: الأفعال الخمسة بترتيبها الموثق و«احذف» آخرها بنغمة problem؛ و«عدّل» إلى المحرر؛ و«شارك» بورقتها ونصها", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    expect(await screen.findByTestId("market-ml-more")).toBeTruthy();
    const order = ["confirm", "edit", "share", "pause", "delete"];
    const buttons = order.map(action => screen.getByTestId(`market-ml-more-${action}`));
    for (let i = 1; i < buttons.length; i += 1) {
      expect(follows(buttons[i - 1], buttons[i])).toBe(true);
    }
    expect(buttons[4].textContent).toBe("احذف");
    expect(buttons[4].className).toContain("market-ml-more__danger");
    fireEvent.click(screen.getByTestId("market-ml-more-edit"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor/listing/lst_1/edit");
    });
    wouterState.path = "/market/vendor";
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    await screen.findByTestId("market-ml-more");
    fireEvent.click(screen.getByTestId("market-ml-more-share"));
    expect(await screen.findByTestId("market-share-sheet")).toBeTruthy();
    expect(screen.getByTestId("market-share-text").textContent).toContain("كراتين lst_1");
    expect(screen.getByTestId("market-share-text").textContent).toContain("/market/listing/lst_1");
  });
});

describe("S-09 — تأكيد الإيقاف والحذف", () => {
  it("«أوقف»: ورقة «أوقف الإعلان؟» بجسدها وزريها — التأكيد يبعث pause و«ابقِه ظاهراً» يلغي بلا إرسال", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    await screen.findByTestId("market-ml-more");
    fireEvent.click(screen.getByTestId("market-ml-more-pause"));
    const sheet = await screen.findByTestId("market-confirm-sheet");
    expect(sheet.textContent).toContain("أوقف الإعلان؟");
    expect(sheet.textContent).toContain("يختفي من السوق حتى تعيد إظهاره.");
    expect(screen.getByTestId("market-confirm-confirm").textContent).toBe("أوقف");
    expect(screen.getByTestId("market-confirm-cancel").textContent).toBe("ابقِه ظاهراً");
    fireEvent.click(screen.getByTestId("market-confirm-cancel"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-confirm-sheet")).toBeNull();
    });
    expect(callsOf("/listings/lst_1/pause", "POST")).toBe(0);
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    await screen.findByTestId("market-ml-more");
    fireEvent.click(screen.getByTestId("market-ml-more-pause"));
    await screen.findByTestId("market-confirm-sheet");
    fireEvent.click(screen.getByTestId("market-confirm-confirm"));
    await waitFor(() => {
      expect(callsOf("/listings/lst_1/pause", "POST")).toBe(1);
    });
  });

  it("«احذف»: ورقة «احذف الإعلان نهائياً؟» بجسدها — «احذف نهائياً» يبعث delete و«لا تحذف» يلغي بلا إرسال", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    await screen.findByTestId("market-ml-more");
    fireEvent.click(screen.getByTestId("market-ml-more-delete"));
    const sheet = await screen.findByTestId("market-confirm-sheet");
    expect(sheet.textContent).toContain("احذف الإعلان نهائياً؟");
    expect(sheet.textContent).toContain("سيُحذف الإعلان نهائياً ولن يظهر لأحد. لا يمكن التراجع.");
    expect(screen.getByTestId("market-confirm-confirm").textContent).toBe("احذف نهائياً");
    expect(screen.getByTestId("market-confirm-confirm").className).toContain("danger");
    expect(screen.getByTestId("market-confirm-cancel").textContent).toBe("لا تحذف");
    fireEvent.click(screen.getByTestId("market-confirm-cancel"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-confirm-sheet")).toBeNull();
    });
    expect(callsOf("/listings/lst_1/delete", "POST")).toBe(0);
    fireEvent.click(screen.getByTestId("market-order-more-lst_1"));
    await screen.findByTestId("market-ml-more");
    fireEvent.click(screen.getByTestId("market-ml-more-delete"));
    await screen.findByTestId("market-confirm-sheet");
    fireEvent.click(screen.getByTestId("market-confirm-confirm"));
    await waitFor(() => {
      expect(callsOf("/listings/lst_1/delete", "POST")).toBe(1);
    });
  });
});

describe("S-02 — ورقة التحديث السريع", () => {
  it("الفتح: العنوان والعنوان الفرعي وسطر «يسري فوراً...» والسعر بوحدته وأقل طلب والمضاعف والتوفر الثلاثي وسطر «عدّل» و«احفظ»", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-action-lst_1"));
    expect(await screen.findByTestId("market-ml-quick")).toBeTruthy();
    await screen.findByTestId("market-ml-quick-price");
    const sheet = screen.getByTestId("market-ml-quick");
    expect(sheet.textContent).toContain("تحديث سريع");
    expect(sheet.textContent).toContain("كراتين lst_1 · الإعلان 20901");
    expect(sheet.textContent).toContain("يسري فوراً بلا مراجعة، ويُحتسب تأكيداً للتوفر.");
    expect(sheet.textContent).toContain("سعر الكرتونة");
    expect(screen.getByTestId("market-ml-quick-price").getAttribute("value")).toBe("12.500");
    expect(screen.getByTestId("market-ml-quick-min-qty").getAttribute("value")).toBe("10");
    expect(screen.getByTestId("market-ml-quick-multiplier").getAttribute("value")).toBe("1");
    expect(screen.getByTestId("market-ml-quick-availability-available")).toBeTruthy();
    expect(screen.getByTestId("market-ml-quick-availability-on_order")).toBeTruthy();
    expect(screen.getByTestId("market-ml-quick-availability-out_of_stock")).toBeTruthy();
    expect(sheet.textContent).toContain('لتعديل بيانات أخرى، استخدم "عدّل".');
    expect(screen.getByTestId("market-ml-quick-save").textContent).toBe("احفظ");
    expect(screen.getByTestId("market-ml-quick-option-o1").textContent).toContain("40×30×20");
  });

  it("الحفظ: تغيير السعر والتوفر → POST بجسمه ثم «تم» ثم الإغلاق وإعادة القراءة", async () => {
    let postedBody: unknown = null;
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-action-lst_1"));
    await screen.findByTestId("market-ml-quick");
    await screen.findByTestId("market-ml-quick-price");
    fireEvent.change(screen.getByTestId("market-ml-quick-price"), { target: { value: "13.000" } });
    fireEvent.click(screen.getByTestId("market-ml-quick-availability-on_order"));
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "POST" && path.endsWith("/quick-update")) {
        postedBody = init?.body ? JSON.parse(String(init.body)) : null;
        return jsonResponse({ status: "published", revisionStatus: "none" }, 200);
      }
      if (path.startsWith("/api/market/v2/vendor/listings")) {
        return jsonResponse(
          viewPayload({
            tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
            rows: [myRow("lst_1", "published", { price: "13.000" })],
          }),
        );
      }
      if (path.startsWith("/api/market/v2/vendor/profile")) return jsonResponse(profilePayload(), 200);
      if (path.startsWith("/api/market/v2/listing/") && path.endsWith("/owner"))
        return jsonResponse(ownerPayload(), 200);
      return jsonResponse({}, 404);
    });
    fireEvent.click(screen.getByTestId("market-ml-quick-save"));
    await waitFor(() => {
      expect(postedBody).not.toBeNull();
    });
    expect(postedBody).toMatchObject({
      price: "13.000",
      minQty: "10",
      multiplier: "1",
      availability: "on_order",
    });
    await waitFor(() => {
      expect(screen.getByTestId("market-ml-quick-save").textContent).toBe("✓"); /* سوق-68 */
    });
    await waitFor(
      () => {
        expect(screen.queryByTestId("market-ml-quick")).toBeNull();
      },
      { timeout: 3000 },
    );
    await waitFor(() => {
      expect(screen.getByTestId("market-ml-row-lst_1").textContent).toContain("13.000");
    });
  });

  it("الخروج بتغييرات: «لديك تغييرات لم تُحفظ.» — «تابع التعديل» يبقي و«تجاهل التغييرات» يغلق بلا إرسال", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-action-lst_1"));
    await screen.findByTestId("market-ml-quick");
    await screen.findByTestId("market-ml-quick-price");
    fireEvent.change(screen.getByTestId("market-ml-quick-price"), { target: { value: "20.000" } });
    fireEvent.click(
      screen.getByTestId("market-ml-quick").querySelector(".market-sheet__close") as HTMLElement,
    );
    const exit = await screen.findByTestId("market-ml-quick-exit");
    expect(exit.textContent).toContain("لديك تغييرات لم تُحفظ.");
    expect(screen.getByTestId("market-ml-quick-exit-continue").textContent).toBe("تابع التعديل");
    expect(screen.getByTestId("market-ml-quick-exit-discard").textContent).toBe("تجاهل التغييرات");
    fireEvent.click(screen.getByTestId("market-ml-quick-exit-continue"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-ml-quick-exit")).toBeNull();
    });
    expect(screen.getByTestId("market-ml-quick")).toBeTruthy();
    fireEvent.click(
      screen.getByTestId("market-ml-quick").querySelector(".market-sheet__close") as HTMLElement,
    );
    await screen.findByTestId("market-ml-quick-exit");
    fireEvent.click(screen.getByTestId("market-ml-quick-exit-discard"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-ml-quick")).toBeNull();
    });
    expect(callsOf("/quick-update", "POST")).toBe(0);
  });

  it("خدمة (بلا وحدة): «سعر الخدمة» بلا أقل طلب ولا مضاعف وتوفرها «متاح/مشغول»", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_4", "published", { unitId: null, priceMode: "fixed", price: "50.000" })],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_4");
    fireEvent.click(screen.getByTestId("market-order-action-lst_4"));
    const sheet = await screen.findByTestId("market-ml-quick");
    await screen.findByTestId("market-ml-quick-price");
    expect(sheet.textContent).toContain("سعر الخدمة");
    expect(screen.queryByTestId("market-ml-quick-min-qty")).toBeNull();
    expect(screen.queryByTestId("market-ml-quick-multiplier")).toBeNull();
    expect(screen.getByTestId("market-ml-quick-availability-available")).toBeTruthy();
    expect(screen.getByTestId("market-ml-quick-availability-busy")).toBeTruthy();
    expect(screen.queryByTestId("market-ml-quick-availability-on_order")).toBeNull();
  });

  it("الخيارات: ورقة الخيار الثانية «احفظ الخيار» تعدّل سعره في القائمة", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-action-lst_1"));
    await screen.findByTestId("market-ml-quick");
    await screen.findByTestId("market-ml-quick-option-o1");
    fireEvent.click(screen.getByTestId("market-ml-quick-option-o1"));
    expect(await screen.findByTestId("market-ml-option")).toBeTruthy();
    fireEvent.change(screen.getByTestId("market-ml-option-price"), { target: { value: "0.900" } });
    fireEvent.click(screen.getByTestId("market-ml-option-save"));
    await waitFor(() => {
      expect(screen.getByTestId("market-ml-quick-option-o1").textContent).toContain("0.900");
    });
  });

  it("تعذّر تحميل العرض (403): «تعذّر تحميل الإعلان.» مع «أعد المحاولة»", async () => {
    myListingsRoutes({
      view: () =>
        viewPayload({
          tabs: { published: 1, needsAction: 0, review: 0, drafts: 0, paused: 0 },
          rows: [myRow("lst_1", "published")],
        }),
      ownerStatus: 403,
      owner: { error: "forbidden" },
    });
    renderMyListings();
    await screen.findByTestId("market-ml-row-lst_1");
    fireEvent.click(screen.getByTestId("market-order-action-lst_1"));
    const fail = await screen.findByText("تعذّر تحميل الإعلان.");
    expect(fail).toBeTruthy();
    expect(screen.getByTestId("market-ml-quick-retry").textContent).toBe("أعد المحاولة");
  });
});

describe("320 بلا تمرير أفقي (فحص CSS — القاعدة نفسها في كل موجات السوق)", () => {
  const rowCss = readFileSync("client/src/styles/market-my-listings.css", "utf8");
  const quickCss = readFileSync("client/src/styles/market-my-listings-quick.css", "utf8");

  it("سطر أفعال الصف تحت علامة 64: حشوة محسوبة، وتحت 360 تُصفّر — لا فيض أفقي على 320", () => {
    expect(rowCss).toContain(".market-order-row__actions");
    expect(rowCss).toContain("padding-inline-start: calc(64px + var(--space-3));");
    const narrow = rowCss.indexOf("@media (max-width: 359px)");
    expect(narrow).toBeGreaterThan(-1);
    const block = rowCss.slice(
      narrow,
      rowCss.indexOf("}", rowCss.indexOf("padding-inline-start: 0;", narrow)) + 1,
    );
    expect(block).toContain("padding-inline-start: 0;");
  });

  it("شبكة المقاييس الثلاثة أعمدة قابلة للانكماش والتبويبات تتمرر داخل حاويها وحدها", () => {
    expect(rowCss).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);");
    expect(rowCss).toContain("overflow-x: auto;");
    expect(rowCss).toContain("scrollbar-width: none;");
  });

  it("اسم الخيار في ورقة التحديث مقصوص بلا فيض (ellipsis + min-width: 0)", () => {
    expect(quickCss).toContain("text-overflow: ellipsis;");
    expect(quickCss).toContain("min-width: 0;");
  });
});
