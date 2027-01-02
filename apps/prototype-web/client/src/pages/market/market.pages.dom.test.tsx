/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 1 (أمر docs/market/orders/wave-1.md الخطوة 5):
 * فحوص شاشات التصفح (jsdom) — M-01 بلا عنوان مكرر والشبكة عمودان
 * والبلاطات 4×2 وآخرها «كل الأقسام»، والزائر يرى الأسعار وكل ضغطة تحتاج
 * دخولاً تفتح طلب الدخول القائم (startGoogleSignIn بوجهة الرجوع)، وM-02
 * وM-03 وM-16 بسياقاتها. الـAPI محاكى عند حد النقل؛ و«320 بلا تمرير
 * أفقي» محروس بفحص CSS (الشبكة بminmax(0,1fr) فلا فيض).
 * الموجة 3 (أمر docs/market/orders/wave-3.md الخطوة 3): صفحة M-09 —
 * البنية الخمسة عشر (h1/h2/h3) والسطر الثابت، و«لم يعد متاحاً» بلا سبب،
 * وعرض المالك (تحديث سريع/عدّل والإحصاءات وبلا حفظ ولا بلاغ)، وM-12
 * للزائر عند الحفظ، والمشاهدات مرة لكل جلسة، والرقم بعد أول ضغطة تواصل.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import MarketHome from "@/pages/market/MarketHome";
import MarketCategories from "@/pages/market/MarketCategories";
import MarketCategory from "@/pages/market/MarketCategory";
import MarketSearchPanel from "@/pages/market/MarketSearchPanel";
import MarketListing from "@/pages/market/MarketListing";

const wouterState = vi.hoisted(() => ({ path: "/market", params: {} as Record<string, string> }));
const assignMock = vi.hoisted(() => vi.fn());
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => wouterState.params,
  useSearch: () => wouterState.path,
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionState,
}));
const sessionState = vi.hoisted(() => ({
  session: { authenticated: false },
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

const categoryNode = (
  id: number,
  nameFull: string,
  nameShort: string | null,
  parentId: number | null = null,
) => ({
  id,
  parentId,
  nameFull,
  nameShort,
  icon: "Package",
  kind: "product",
  sort: id,
  listingCount: 3,
});

const card = (id: string, title: string, overrides: Record<string, unknown> = {}) => ({
  id,
  listingNo: 20931,
  title,
  priceMode: "fixed",
  price: "12.500",
  showFrom: false,
  unitId: "carton",
  unitOther: null,
  minQty: "10",
  areaName: "خلدا",
  cityName: "عمان",
  publishedAt: 3_600_000,
  verified: true,
  badge: "used",
  stale: false,
  hasImage: false,
  coverUrl: null,
  delivers: true,
  ...overrides,
});

function homePayload() {
  return {
    categories: [
      categoryNode(1, "التغليف والتعبئة", "التغليف"),
      categoryNode(2, "المواد الغذائية والمشروبات", "مواد غذائية"),
      categoryNode(3, "الخضار والفواكه والمنتجات الزراعية", "خضار وفواكه"),
      categoryNode(4, "الأقمشة والجلود والخياطة", "أقمشة وخياطة"),
      categoryNode(5, "الأخشاب والنجارة", "الأخشاب"),
      categoryNode(6, "البناء والتشطيبات", "البناء"),
      categoryNode(7, "الورق والطباعة", "الطباعة"),
    ],
    latest: [card("lst_1", "كراتين شحن مضلعة 40×30 سم"), card("lst_2", "أكواب تغليف شفافة")],
    totalPublished: 2,
    emptyHome: false,
    latestNextCursor: null,
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "location", {
    value: { ...window.location, assign: assignMock },
    configurable: true,
    writable: true,
  });
  assignMock.mockClear();
  sessionState.session.authenticated = false;
  sessionState.loading = false;
  wouterState.path = "/market";
  wouterState.params = {};
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("M-01 — الرئيسية (الزائر)", () => {
  it("بلا عنوان مكرر: «السوق» مرة واحدة (h1 — القرار 1/16) والأسعار ظاهرة", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/home")) return jsonResponse(homePayload());
      return jsonResponse({}, 404);
    });
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.getByTestId("market-home")).toBeTruthy();
    });
    expect(screen.getAllByText("السوق")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "السوق" })).toBeTruthy();
    // الزائر يرى الأسعار (0.3(4)) والكمية والوسم.
    expect((await screen.findAllByText("12.500")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("الحد الأدنى للطلب: 10 كراتين")).toHaveLength(2);
    expect(screen.getAllByText("مستعمل").length).toBeGreaterThanOrEqual(1);
  });

  it("البلاطات 4×2: سبعة أقسام بترتيب الإدارة والثامنة «كل الأقسام»", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/home")) return jsonResponse(homePayload());
      return jsonResponse({}, 404);
    });
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.getByTestId("market-section-tiles")).toBeTruthy();
    });
    const tiles = screen.getByTestId("market-section-tiles").querySelectorAll("button");
    expect(tiles).toHaveLength(8);
    expect(tiles[7]?.textContent).toContain("كل الأقسام");
    expect(tiles[0]?.textContent).toContain("التغليف");
  });

  it("صف الأفعال: الضغط للزائر يفتح طلب الدخول القائم (startGoogleSignIn بوجهة الرجوع)", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/home")) return jsonResponse(homePayload());
      return jsonResponse({}, 404);
    });
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.getByTestId("market-quick-actions")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("أضف إعلاناً"));
    expect(assignMock).toHaveBeenCalledWith("/api/auth/google/start?returnTo=%2Fmarket");
    assignMock.mockClear();
    fireEvent.click(screen.getByText("إعلاناتي"));
    expect(assignMock).toHaveBeenCalledTimes(1);
    assignMock.mockClear();
    /* الموجة 6 (أمر wave-6.md الخطوة 3): «المحفوظة» عادت (MK-10) —
     * الزائر تفتح له ورقة M-12 بعنوان «سجّل دخولك لترى المحفوظة»
     * (بلا إحالة الدخول القائمة قبل قرار الزر). */
    const savedTile = screen.getByTestId("market-action-saved");
    expect(savedTile.textContent).toContain("المحفوظة");
    fireEvent.click(savedTile);
    expect(assignMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("market-login-sheet")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "سجّل دخولك لترى المحفوظة" })).toBeTruthy();
    expect(screen.getByTestId("market-login-body").textContent).toContain("تدخل بحساب Google");
  });

  it("المسجل يضيف إعلاناً إلى مساحة المورد القائمة (لا طلب دخول)", async () => {
    sessionState.session.authenticated = true;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/home")) return jsonResponse(homePayload());
      return jsonResponse({}, 404);
    });
    render(<MarketHome />);
    await waitFor(() => {
      expect(screen.getByTestId("market-quick-actions")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("أضف إعلاناً"));
    expect(assignMock).not.toHaveBeenCalled();
    /* الموجة 4 (أمر wave-4.md الخطوة 4): بعد الدخول يفحص الحد وبيانات
     * المورد قبل الدخول — الاستجابة 404 هنا تعني فشل الفحص فيدخل المحرر. */
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/vendor/new");
    });
  });

  it("السوق الفارغ: «السوق في بدايته.» لا رسالة فلاتر (§20)", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/home"))
        return jsonResponse({
          categories: [],
          latest: [],
          totalPublished: 0,
          emptyHome: true,
          latestNextCursor: null,
        });
      return jsonResponse({}, 404);
    });
    render(<MarketHome />);
    expect(await screen.findByText("السوق في بدايته.")).toBeTruthy();
    expect(screen.queryByText(/فلاتر|لا توجد نتائج/)).toBeNull();
    expect(screen.getByText("كن من أول الموردين واعرض ما تبيعه لأصحاب المشاريع.")).toBeTruthy();
  });

  it("التحميل الأول: ست بطاقات هيكل بلا مؤشر دوار، والخطأ بلا إعادة محاولة صادقة", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ error: "x" }, 500));
    render(<MarketHome />);
    expect(await screen.findAllByTestId("market-skeleton")).toHaveLength(6);
    expect(await screen.findByText("تعذّر تحميل السوق.")).toBeTruthy();
    expect(screen.getByText("أعد المحاولة")).toBeTruthy();
  });
});

describe("M-02 — كل الأقسام", () => {
  it("الاسم الكامل وعدد الإعلانات مع كل قسم — من الخادم", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/categories"))
        return jsonResponse({
          categories: [
            categoryNode(1, "التغليف والتعبئة", "التغليف"),
            categoryNode(2, "النقل والشحن", "النقل"),
          ],
        });
      return jsonResponse({}, 404);
    });
    render(<MarketCategories />);
    expect(await screen.findByText("التغليف والتعبئة")).toBeTruthy();
    expect(screen.getAllByText("3 إعلانات")).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 1, name: "كل الأقسام" })).toBeTruthy();
  });
});

describe("M-03 — القسم", () => {
  it("الشريط باسم القسم وصف الوسوم الفرعية أوله «الكل» وحالة الفراغ بلا فلاتر", async () => {
    wouterState.path = "/market/category/1";
    wouterState.params = { slug: "1" };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/categories"))
        return jsonResponse({
          categories: [
            categoryNode(1, "التغليف والتعبئة", "التغليف"),
            categoryNode(11, "علب وصناديب كرتون", null, 1),
          ],
        });
      if (path.startsWith("/api/market/v2/listings"))
        return jsonResponse({ items: [], total: 0, hasMore: false, nextCursor: null });
      return jsonResponse({}, 404);
    });
    render(<MarketCategory />);
    expect((await screen.findAllByText("التغليف والتعبئة")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("الكل")).toBeTruthy();
    expect(screen.getByText("علب وصناديب كرتون")).toBeTruthy();
    expect(await screen.findByText("لا توجد إعلانات في التغليف والتعبئة بعد.")).toBeTruthy();
    expect(screen.getByText("تصفح أقساماً أخرى")).toBeTruthy();
  });
});

describe("M-16 — لوحة البحث", () => {
  it("قبل الكتابة: الأقسام المقترحة؛ وبعد الكتابة: الأقسام المطابقة ثم صف البحث", async () => {
    wouterState.path = "/market/search/panel";
    const localStorageMock = (() => {
      let store: Record<string, string> = {};
      return {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => {
          store[key] = value;
        },
        removeItem: (key: string) => {
          delete store[key];
        },
        clear: () => {
          store = {};
        },
      };
    })();
    vi.stubGlobal("localStorage", localStorageMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/market/v2/categories"))
        return jsonResponse({
          categories: [
            categoryNode(1, "التغليف والتعبئة", "التغليف"),
            categoryNode(11, "علب وصناديب كرتون", null, 1),
          ],
        });
      return jsonResponse({}, 404);
    });
    const { rerender } = render(<MarketSearchPanel />);
    expect(await screen.findByText("أقسام مقترحة")).toBeTruthy();
    const input = document.querySelector("input");
    expect(input).not.toBeNull();
    fireEvent.change(input as HTMLInputElement, { target: { value: "التغليف والتعبئة" } });
    await waitFor(() => {
      expect(screen.getByTestId("market-search-row")).toBeTruthy();
    });
    expect(screen.getByTestId("market-search-row").textContent).toContain('ابحث عن "التغليف والتعبئة"');
    fireEvent.click(screen.getByTestId("market-search-row"));
    expect(wouterState.path).toContain("/market/search?q=");
    // العملية تُحفظ في الأخيرة على الجهاز (حتى 8).
    expect(localStorageMock.getItem("micro.market.recentSearches")).toContain("التغليف والتعبئة");
    rerender(<MarketSearchPanel />);
  });
});

/* ─── الموجة 3 (أمر wave-3.md الخطوة 3): صفحة M-09 — التفاصيل ─── */

function listingDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: "lst_1",
    listingNo: 20931,
    title: "كراتين شحن مضلعة 40×30 سم",
    subcategoryName: "كراتين شحن",
    mainCategoryIcon: "Package",
    condition: "new",
    madeInJordan: true,
    publishedAt: Date.now() - 3_600_000,
    views: 320,
    freshness: null,
    priceMode: "tiered",
    price: null,
    priceNote: null,
    tiers: [
      { fromQty: "10", unitPrice: "0.750" },
      { fromQty: "100", unitPrice: "0.700" },
    ],
    unitId: "carton",
    unitOther: null,
    minQty: "10",
    multiplier: "10",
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
      memberSince: Date.now() - 90 * 86_400_000,
      otherPublishedCount: 4,
    },
    gallery: [
      { mediaId: "m1", url: "/media/m1.jpg" },
      { mediaId: "m2", url: "/media/m2.jpg" },
    ],
    options: [
      { id: "o1", name: "40×30×20", price: "0.750", minQty: "10", availability: "available" },
      { id: "o2", name: "40×30×30", price: "0.900", minQty: "10", availability: "available" },
      { id: "o3", name: "40×30×40", price: "1.100", minQty: "10", availability: "available" },
      { id: "o4", name: "40×30×50", price: "1.300", minQty: "10", availability: "available" },
      { id: "o5", name: "40×30×60", price: "1.500", minQty: "10", availability: "available" },
    ],
    description: "كراتين مضلعة بكرتون مزدوج لشحن المواد الغذائية.",
    properties: [{ name: "المادة", value: "كرتون مزدوج" }],
    ...overrides,
  };
}

function ownerPayload() {
  return {
    listing: listingDetail(),
    status: "published",
    statusReason: null,
    stats: {
      days7: { views: 90, calls: 5, whatsapp: 3, saves: 2 },
      days30: { views: 320, calls: 18, whatsapp: 9, saves: 11 },
    },
  };
}

/** مسارات الشبكة للصفحة: التفاصيل والمشابهة (والمالك إن كان مسجلاً)
 * والنصيحة والبلاغ والوصول — حالة النصيحة قابلة للضبط. */
function detailRoutes(
  opts: { owner?: unknown; detailStatus?: number; safetyAckedAt?: number | null; detail?: unknown } = {},
) {
  const safetyAckedAt = opts.safetyAckedAt === undefined ? 123456 : opts.safetyAckedAt;
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    if (path === "/api/market/v2/listing/lst_1/owner") {
      if (opts.owner !== undefined) return jsonResponse(opts.owner, 200);
      return jsonResponse({ error: "forbidden" }, 403);
    }
    if (path === "/api/market/v2/listing/lst_1") {
      return jsonResponse(opts.detail ?? listingDetail(), opts.detailStatus ?? 200);
    }
    if (path === "/api/market/v2/listing/lst_1/similar") {
      return jsonResponse({ items: [card("lst_2", "أكواب تغليف شفافة")] });
    }
    if (path === "/api/market/v2/listing/lst_1/view" && method === "POST") {
      return jsonResponse({ views: 320 });
    }
    if (path === "/api/market/v2/listing/lst_1/saved") {
      return jsonResponse({ saved: false, count: 0 });
    }
    if (path === "/api/market/v2/listing/lst_1/contact" && method === "POST") {
      return jsonResponse({
        phone: "0791234567",
        whatsappPhone: "962791234567",
        preferredChannel: "call",
        message: "مرحباً، أطمحن للاستفسار عن: كراتين شحن مضلعة 40×30 سم.",
        reachabilityAfterMs: 30000,
      });
    }
    if (path === "/api/market/v2/listing/lst_1/report" && method === "POST") {
      return jsonResponse({ submitted: true }, 201);
    }
    if (path === "/api/market/v2/safety") return jsonResponse({ acknowledgedAt: safetyAckedAt });
    if (path === "/api/market/v2/safety/ack" && method === "POST") {
      return jsonResponse({ acknowledgedAt: 456789 });
    }
    if (path === "/api/market/v2/listing/lst_1/reachability" && method === "POST") {
      return jsonResponse({ submitted: true }, 201);
    }
    return jsonResponse({}, 404);
  });
}

function renderListing() {
  wouterState.path = "/market/listing/lst_1";
  wouterState.params = { id: "lst_1" };
  return render(<MarketListing />);
}

describe("M-09 — تفاصيل الإعلان (الصفحة)", () => {
  it("البنية: h1 المربع وh2 العنوان وh3 الأقسام وسطر التعريف بالعدد والسطر الثابت", async () => {
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-listing")).toBeTruthy();
    });
    expect(screen.getByRole("heading", { level: 1, name: "تفاصيل الإعلان" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "كراتين شحن مضلعة 40×30 سم" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "الخيارات المتاحة (5)" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "إعلانات مشابهة" })).toBeTruthy();
    /* سطر التعريف: رقم الإعلان والوقت النسبي والمشاهدات بقاعدة 10.6. */
    expect(screen.getByText(/الإعلان 20931 · منذ ساعة · شوهد 320 مرة/)).toBeTruthy();
    /* السطر الثابت 2.2.7 أسفل الصفحة. */
    expect(screen.getByText("Micro يربطك بالمورد فقط، ولا يتدخل في الاتفاق أو الدفع.")).toBeTruthy();
    /* الحفظ فوق الصورة وحده وشريط التواصل الثابت حاضر بلا TabBar تحته. */
    expect(screen.getByTestId("market-detail-save")).toBeTruthy();
    expect(screen.getByTestId("market-contact-bar")).toBeTruthy();
    /* المنطقة باسم المورد لقارئ الشاشة (الخطوة 5: h1/h2/h3 والمنطقة). */
    expect(screen.getByRole("region", { name: "التواصل مع شركة النور للتغليف" })).toBeTruthy();
    expect(screen.getByTestId("market-contact-call")).toBeTruthy();
    expect(screen.getByTestId("market-contact-whatsapp")).toBeTruthy();
    /* الوسوم: القسم الفرعي و«جديد» و«صنع في الأردن». */
    expect(screen.getByText("كراتين شحن")).toBeTruthy();
    expect(screen.getByText("جديد")).toBeTruthy();
    expect(screen.getByText("صنع في الأردن")).toBeTruthy();
    /* الخيارات: أول 3 ثم «عرض كل الخيارات (5)». */
    expect(screen.getByText("عرض كل الخيارات (5)")).toBeTruthy();
    expect(screen.queryByText("40×30×60")).toBeNull();
    /* سوق-28 (أمر market-part1): صفوف معلومات التعامل كاملة — أقل طلب
     * بالمضاعف والتوصيل والدفع والساعات بحالتها (كلها من رد الخادم). */
    expect(screen.getByText(/10 كرتونة · يُطلب بمضاعفات 10/)).toBeTruthy();
    expect(screen.getByText("التوصيل إلى عمان")).toBeTruthy();
    expect(screen.getByText("نقداً")).toBeTruthy();
    expect(screen.getByText("في أي وقت · متاح الآن")).toBeTruthy();
  });

  it("«لم يعد متاحاً» بلا سبب مع المشابهة وزر العودة إلى السوق", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/market/v2/listing/lst_1") return jsonResponse({ error: "gone" }, 410);
      if (path === "/api/market/v2/listing/lst_1/similar")
        return jsonResponse({ items: [card("lst_2", "أكواب تغليف شفافة")] });
      return jsonResponse({}, 404);
    });
    renderListing();
    expect(await screen.findByText("هذا الإعلان لم يعد متاحاً.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "تفاصيل الإعلان" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "إعلانات مشابهة" })).toBeTruthy();
    /* السبب لا يُذكر في أي مكان. */
    expect(screen.queryByText(/حُذف|مسحوق|إيقاف|رفض/)).toBeNull();
    fireEvent.click(screen.getByText("ارجع إلى السوق"));
    expect(wouterState.path).toBe("/market");
  });

  it("عرض المالك: «تحديث سريع» فعال (S-02 الموجة 5) و«عدّل» ينقل للمحرر الجديد والإحصاءات 7/30 وبلا حفظ ولا تواصل", async () => {
    sessionState.session.authenticated = true;
    detailRoutes({ owner: ownerPayload() });
    renderListing();
    await waitFor(() => {
      expect(screen.getByText("تحديث سريع")).toBeTruthy();
    });
    expect(screen.getByText("عدّل")).toBeTruthy();
    /* الموجة 5 (أمر wave-5.md الخطوة 4): «تحديث سريع» صار فعلاً — يفتح ورقة
     * S-02 (اختبار الورقة نفسها في فحوص إعلاناتي بالموجة 5)، و«عدّل»
     * ينقل لمحرر النشر الجديد بوضع التعديل. */
    expect((screen.getByText("تحديث سريع").closest("button") as HTMLButtonElement).disabled).toBe(false);
    /* الإحصاءات 7/30 تحت سطر التعريف — أرقام 30 يوماً. */
    expect(screen.getByText(/مشاهدات 320 · تواصل 27 · حفظ 11/)).toBeTruthy();
    expect(screen.getByText(/اتصال 18 · واتساب 9/)).toBeTruthy();
    /* المالك: بلا حفظ وبلا شريط تواصل وبلا «إعلانات أخرى». */
    expect(screen.queryByTestId("market-detail-save")).toBeNull();
    expect(screen.queryByTestId("market-contact-bar")).toBeNull();
    expect(screen.queryByText(/إعلانات أخرى من/)).toBeNull();
    fireEvent.click(screen.getByTestId("market-owner-edit"));
    expect(wouterState.path).toBe("/market/vendor/listing/lst_1/edit");
  });

  it("وضع المعاينة (الموجة 4 — S-06): ?preview=1 للمالك — الشريط معطل بسطر «للمعاينة فقط.»", async () => {
    sessionState.session.authenticated = true;
    detailRoutes({ owner: ownerPayload() });
    wouterState.path = "/market/listing/lst_1?preview=1";
    wouterState.params = { id: "lst_1" };
    render(<MarketListing />);
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-bar")).toBeTruthy();
    });
    /* الزران معطلان والسطر تحتهما «للمعاينة فقط.» (S-06) — بلا شريط المالك. */
    expect((screen.getByTestId("market-contact-call") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("market-contact-status").textContent).toContain("للمعاينة فقط.");
    expect(screen.queryByTestId("market-owner-edit")).toBeNull();
    expect(screen.queryByTestId("market-detail-save")).toBeNull();
  });

  it("ورقة more للمالك فيها «شارك» وحدها (بلا بلاغ)", async () => {
    sessionState.session.authenticated = true;
    detailRoutes({ owner: ownerPayload() });
    renderListing();
    await waitFor(() => {
      expect(screen.getByText("تحديث سريع")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    expect(await screen.findByTestId("market-more-sheet")).toBeTruthy();
    expect(screen.getAllByText("شارك").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("أبلغ عن الإعلان")).toBeNull();
  });

  it("الزائر يضغط الحفظ فيرى M-12 بعنوان الحفظ (بلا طلب دخول للتواصل هنا)", async () => {
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-save")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-save"));
    expect(await screen.findByText("سجّل دخولك لحفظ الإعلان")).toBeTruthy();
    /* بلا نداء نقطة الحفظ قبل الدخول. */
    const savedCalls = fetchMock.mock.calls.filter(([p]) => String(p).endsWith("/saved"));
    expect(savedCalls).toHaveLength(0);
  });

  it("المشاهدات مرة واحدة لكل جلسة عميل لكل إعلان", async () => {
    detailRoutes();
    const { unmount } = renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-listing")).toBeTruthy();
    });
    const viewsCalls = () =>
      fetchMock.mock.calls.filter(([p, init]) => String(p).endsWith("/view") && init?.method === "POST");
    expect(viewsCalls()).toHaveLength(1);
    unmount();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-listing")).toBeTruthy();
    });
    /* العلامة في الجلسة تمنع النداء الثاني داخلها نفسها. */
    expect(viewsCalls()).toHaveLength(1);
  });

  it("التواصل بعد الضغطة (المسجل المقروء نصيحته): الرقم يظهر سطراً تحت الزرين ويُحفظ على الجهاز", async () => {
    sessionState.session.authenticated = true;
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-call")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-contact-call"));
    expect(await screen.findByTestId("market-contact-number")).toBeTruthy();
    /* سوق-33: الرقم بصيغة العرض «079 123 4567» (كان خاماً). */
    expect(screen.getByText("079 123 4567")).toBeTruthy();
    /* MK-17: الرقم يُحفظ على الجهاز بعد أول ضغطة. */
    expect(window.localStorage.getItem("micro.market.listing-phone.v1")).toContain("lst_1");
  });

  it("سوق-27: زر واتساب يفتح رقم واتساب لا رقم الاتصال، والرقم يُحفظ لكل قناة", async () => {
    sessionState.session.authenticated = true;
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-whatsapp")).toBeTruthy();
    });
    let captured = "";
    const openSpy = vi.spyOn(window, "open").mockImplementation(url => {
      captured = String(url);
      return {
        closed: false,
        location: {
          set href(value: string) {
            captured = String(value);
          },
          get href() {
            return captured;
          },
        },
        close: () => {},
      } as unknown as Window;
    });
    try {
      fireEvent.click(screen.getByTestId("market-contact-whatsapp"));
      await waitFor(() => {
        expect(captured).toContain("wa.me/962791234567");
      });
      /* رقم الاتصال المحلي لا يُفتح لواتساب. */
      expect(captured).not.toContain("0791234567");
      /* والرقم يُحفظ لكل قناة (listingId:whatsapp) مع آخر رقم للسطر. */
      const saved = window.localStorage.getItem("micro.market.listing-phone.v1") ?? "";
      expect(saved).toContain("lst_1:whatsapp");
      expect(saved).toContain("962791234567");
    } finally {
      openSpy.mockRestore();
    }
  });
});

/* ─── الموجة 3 (أمر wave-3.md الخطوة 4): المسارات الأربعة حيّة ─── */

describe("الخطوة 4 — المسارات الأربعة (M-12/M-13/M-14/M-15)", () => {
  const contactCalls = () =>
    fetchMock.mock.calls.filter(([p, init]) => String(p).endsWith("/contact") && init?.method === "POST");

  it("M-12: ضغطة اتصال للزائر تفتح ورقة الدخول بعنوانها ولا توصل، والفعل المعلّق ينفّذ بعد الدخول", async () => {
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-call")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-contact-call"));
    expect(await screen.findByText("سجّل دخولك للتواصل مع المورد")).toBeTruthy();
    /* لا تواصل قبل الدخول — والفعل معلّق في الجلسة. */
    expect(contactCalls()).toHaveLength(0);
    expect(window.sessionStorage.getItem("micro.market.pending-action.v1")).toContain('"channel":"call"');
    /* بعد الدخول (تحويلة ثم عودة للشاشة نفسها — إعادة تحميل كاملة):
     * الجلسة مسجلة والفعل نفسه ينفّذ — الرقم يظهر سطراً (بلا فتح نافذة بلا
     * إيماءة) ويمحى المعلّق. */
    cleanup();
    sessionState.session.authenticated = true;
    render(<MarketListing />);
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-number")).toBeTruthy();
    });
    expect(contactCalls()).toHaveLength(1);
    expect(window.sessionStorage.getItem("micro.market.pending-action.v1")).toBe(null);
  });

  it("M-13: أول ضغطة تواصل للمسجل غير المقروء نصيحته تفتحها؛ «فهمت، تابع» يسجّلها ثم يكمل التواصل", async () => {
    sessionState.session.authenticated = true;
    detailRoutes({ safetyAckedAt: null });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-call")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-contact-call"));
    expect(await screen.findByTestId("market-safety-sheet")).toBeTruthy();
    /* الإغلاق بلا الزر: لا تواصل ولا تسجيل. */
    fireEvent.click(screen.getByRole("button", { name: "إغلاق" }));
    await waitFor(() => {
      expect(screen.queryByTestId("market-safety-sheet")).toBeNull();
    });
    expect(contactCalls()).toHaveLength(0);
    const ackCalls = () =>
      fetchMock.mock.calls.filter(
        ([p, init]) => String(p).endsWith("/safety/ack") && init?.method === "POST",
      );
    expect(ackCalls()).toHaveLength(0);
    /* الضغطة التالية تعيد النصيحة (لم تُقرأ). */
    fireEvent.click(screen.getByTestId("market-contact-call"));
    expect(await screen.findByTestId("market-safety-sheet")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-safety-confirm"));
    await waitFor(() => {
      expect(ackCalls()).toHaveLength(1);
    });
    /* «فهمت، تابع» تنفّذ التواصل الذي بدأه — الرقم يظهر سطراً. */
    expect(await screen.findByTestId("market-contact-number")).toBeTruthy();
    expect(contactCalls()).toHaveLength(1);
    /* مرة واحدة: بعد القراءة المسجلة لا تعود الورقة في الضغطة التالية —
     * التواصل يمضي مباشرة. */
    fireEvent.click(screen.getByTestId("market-contact-call"));
    await waitFor(() => {
      expect(contactCalls()).toHaveLength(2);
    });
    expect(screen.queryByTestId("market-safety-sheet")).toBeNull();
  });

  it("M-14: بلاغ الضيف يفتح ورقة الدخول بعنوانه، وبعد الإرسال يحل السطر محل البلاغ في ورقة more", async () => {
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    fireEvent.click(await screen.findByTestId("market-more-report"));
    expect(await screen.findByText("سجّل دخولك للإبلاغ عن الإعلان")).toBeTruthy();
    /* لا بلاغ قبل الدخول — والفعل معلّق. */
    const reportCalls = () =>
      fetchMock.mock.calls.filter(([p, init]) => String(p).endsWith("/report") && init?.method === "POST");
    expect(reportCalls()).toHaveLength(0);
    /* بعد الدخول (إعادة تحميل كاملة): ورقة البلاغ مفتوحة، وبعد الإرسال يحل
     * السطر مكانه في more. */
    cleanup();
    sessionState.session.authenticated = true;
    render(<MarketListing />);
    expect(await screen.findByTestId("market-report-sheet")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-report-reason-spam"));
    fireEvent.click(screen.getByTestId("market-report-submit"));
    await waitFor(() => {
      expect(reportCalls()).toHaveLength(1);
    });
    /* ص9 (أمر 29/12/2026): النجاح يُعلن داخل الورقة «وصل بلاغك.» ولا تُغلق
     * صامتة (كانت المشكلة 9: إغلاق بلا أي رسالة) — ثم يغلقها المستخدم. */
    expect(await screen.findByTestId("market-report-submitted")).toBeTruthy();
    expect(screen.getByText("وصل بلاغك.")).toBeTruthy();
    fireEvent.click(
      document.querySelector('[data-testid="market-report-sheet"] .market-sheet__close') as HTMLElement,
    );
    fireEvent.click(screen.getByTestId("market-detail-more"));
    expect(await screen.findByTestId("market-more-reported")).toBeTruthy();
    expect(screen.getByText("أبلغت عن هذا الإعلان.")).toBeTruthy();
  });

  it("ص9: تفاصيل الخادم بعلم viewerReported=true تُظهر «أبلغت عن هذا الإعلان.» في كل زيارة من الزائر نفسه", async () => {
    sessionState.session.authenticated = true;
    detailRoutes({ detail: { ...listingDetail(), viewerReported: true } });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    /* من قراءة الخادم لا من ذاكرة مشتركة — كل زيارة تعرضه. */
    expect(await screen.findByTestId("market-more-reported")).toBeTruthy();
    expect(screen.getByText("أبلغت عن هذا الإعلان.")).toBeTruthy();
    expect(screen.queryByTestId("market-more-report")).toBeNull();
  });

  it("M-15: بعد المهلة من الإعدادات وعودة الظهور تظهر الورقة مرة لكل إعلان في اليوم والإجابة تُرسل", async () => {
    sessionState.session.authenticated = true;
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-call")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-contact-call"));
    expect(await screen.findByTestId("market-contact-number")).toBeTruthy();
    /* قبل المهلة (۳۰ ثانية من الإعدادات): لا ورقة. */
    document.dispatchEvent(new Event("visibilitychange"));
    expect(screen.queryByTestId("market-reachability-sheet")).toBeNull();
    /* بعد المهلة: الورقة تظهر مرة واحدة. */
    const realNow = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(realNow + 31_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByTestId("market-reachability-sheet")).toBeTruthy();
    /* «نعم»: الإجابة تُرسل للخادم والورقة تُغلق. */
    fireEvent.click(screen.getByTestId("market-reachability-yes"));
    await waitFor(() => {
      const reachCalls = fetchMock.mock.calls.filter(
        ([p, init]) => String(p).endsWith("/reachability") && init?.method === "POST",
      );
      expect(reachCalls).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByTestId("market-reachability-sheet")).toBeNull();
    });
    /* عودة ظهور أخرى في اليوم نفسه: لا ورقة ثانية لكل إعلان. */
    nowSpy.mockReturnValue(realNow + 120_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(screen.queryByTestId("market-reachability-sheet")).toBeNull();
    nowSpy.mockRestore();
  });
});

function ruleBlock(css: string, selector: string): string {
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

describe("320 بلا تمرير أفقي (فحص CSS)", () => {
  const marketCss = readFileSync("client/src/styles/market.css", "utf8");

  it("الشبكة عمودان دائماً بأعمدة minmax(0,1fr) — لا فيض أفقي على 320", () => {
    expect(marketCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    // البلاطات 4×2.
    expect(marketCss).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
  });

  it("المبلغ لا يُقص أبداً — nowrap بلا قص، والمنطقة الطويلة تلتف ولا تُقص", () => {
    /* المبلغ nowrap بلا text-overflow أبداً. المنطقة كانت تُقص بعلامة «…»،
     * ومرجع الرحلات (ف32، أمر 2/1/2027) يمنع النص المقصوص على 360: تلتف. */
    const amountBlock = ruleBlock(marketCss, ".market-card__price-amount");
    expect(amountBlock).toContain("white-space: nowrap");
    expect(amountBlock).not.toContain("text-overflow");
    const areaBlock = ruleBlock(marketCss, ".market-card__area");
    expect(areaBlock).toContain("white-space: normal");
    expect(areaBlock).not.toContain("text-overflow: ellipsis");
  });

  /* الموجة 3 (أمر wave-3.md الخطوة 3): ملف أنماط الصفحة الثالث — الوصف
   * المقصوص 6 أسطر بline-clamp وشريط المشابهة يُمرَّر أفقيًا داخل حاويته
   * وحدها فلا فيض أفقي على 320 خارج الشريط. */
  const listingCss = readFileSync("client/src/styles/market-listing.css", "utf8");

  it("الوصف المقصوص 6 أسطر ثم «عرض المزيد» — line-clamp 6", () => {
    const clampBlock = ruleBlock(listingCss, ".market-detail__description--clamped");
    expect(clampBlock).toContain("-webkit-line-clamp: 6");
  });

  it("شريط المشابهة يُمرَّر أفقيًا داخل حاويته وحدها — لا فيض على 320", () => {
    const similarBlock = ruleBlock(listingCss, ".market-detail__similar");
    expect(similarBlock).toContain("overflow-x: auto");
    const cardBlock = ruleBlock(listingCss, ".market-mini");
    expect(cardBlock).not.toContain("width: 100%");
  });
});

describe("سوق-28 — صفوف معلومات التعامل (منتج وخدمة)", () => {
  it("خدمة: «يخدم في» نطاقها والدفع والساعات خارج الوقت وأقل طلب بالمضاعف", async () => {
    detailRoutes({
      detail: listingDetail({
        priceMode: "from",
        price: "20.000",
        deliveryMode: "deliver_services",
        deliverCities: [],
        servesCities: [
          { id: 1, name: "عمان" },
          { id: 2, name: "الزرقاء" },
        ],
        paymentMethods: ["cash", "deferred"],
        contactHours: { always: false, days: ["الأحد", "الإثنين"], from: "09:00", to: "17:00" },
        availableNow: false,
        unitId: "piece",
        minQty: "2",
        multiplier: null,
      }),
    });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-listing")).toBeTruthy();
    });
    /* نطاق الخدمة بمدنه. */
    expect(screen.getByText("يخدم في: عمان، الزرقاء")).toBeTruthy();
    /* الدفع بطريقتيه. */
    expect(screen.getByText("نقداً، آجل")).toBeTruthy();
    /* الساعات مع «خارج ساعات التواصل». */
    expect(screen.getByText("الأحد، الإثنين 09:00–17:00 · خارج ساعات التواصل")).toBeTruthy();
    /* أقل طلب بلا مضاعف. */
    expect(screen.getAllByText(/2 حبة/).length).toBeGreaterThanOrEqual(1);
  });
});

describe("سوق-29 — رابط المشاركة يعمل خارج التطبيق", () => {
  it("النص برابط مطلق وسعر بصيغة البطاقة لطرق التسعير (حسب الكمية: من أقل شريحة)", async () => {
    detailRoutes();
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    /* زر «شارك» في ورقة more ثم نص الورقة. */
    const shareButton = await screen.findByRole("button", { name: "شارك" });
    fireEvent.click(shareButton);
    const text = (await screen.findByTestId("market-share-text")).textContent ?? "";
    /* الرابط المطلق يفتح الإعلان من متصفح آخر بلا تسجيل. */
    expect(text).toContain(`${window.location.origin}/market/listing/lst_1`);
    expect(text).toMatch(/:\/\/.+\/market\/listing\/lst_1/);
    /* السعر بصيغة البطاقة: حسب الكمية ← «من» أقل شريحة بالوحدة. */
    expect(text).toContain("من 0.700 د / كرتونة");
    expect(text).toContain("على سوق Micro:");
    expect(text).toContain("كراتين شحن مضلعة 40×30 سم");
  });

  it("ثابت ويبدأ من وعند التواصل بصيغها", async () => {
    detailRoutes({ detail: listingDetail({ priceMode: "fixed", price: "12.500", tiers: [] }) });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    fireEvent.click(await screen.findByRole("button", { name: "شارك" }));
    expect((await screen.findByTestId("market-share-text")).textContent).toContain("12.500 د / كرتونة");

    cleanup();
    detailRoutes({ detail: listingDetail({ priceMode: "from", price: "20.000", tiers: [] }) });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    fireEvent.click(await screen.findByRole("button", { name: "شارك" }));
    expect((await screen.findByTestId("market-share-text")).textContent).toContain(
      "يبدأ من 20.000 د / كرتونة",
    );

    cleanup();
    detailRoutes({ detail: listingDetail({ priceMode: "contact", price: null, tiers: [] }) });
    renderListing();
    await waitFor(() => {
      expect(screen.getByTestId("market-detail-more")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-detail-more"));
    fireEvent.click(await screen.findByRole("button", { name: "شارك" }));
    expect((await screen.findByTestId("market-share-text")).textContent).toContain("السعر عند التواصل");
  });
});
