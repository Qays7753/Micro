/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 1 (أمر docs/market/orders/wave-1.md الخطوة 5):
 * فحوص شاشات التصفح (jsdom) — M-01 بلا عنوان مكرر والشبكة عمودان
 * والبلاطات 4×2 وآخرها «كل الأقسام»، والزائر يرى الأسعار وكل ضغطة تحتاج
 * دخولاً تفتح طلب الدخول القائم (startGoogleSignIn بوجهة الرجوع)، وM-02
 * وM-03 وM-16 بسياقاتها. الـAPI محاكى عند حد النقل؛ و«320 بلا تمرير
 * أفقي» محروس بفحص CSS (الشبكة بminmax(0,1fr) فلا فيض).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import MarketHome from "@/pages/market/MarketHome";
import MarketCategories from "@/pages/market/MarketCategories";
import MarketCategory from "@/pages/market/MarketCategory";
import MarketSearchPanel from "@/pages/market/MarketSearchPanel";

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
    expect(screen.getAllByText("أقل طلب: 10 كراتين")).toHaveLength(2);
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
    fireEvent.click(screen.getByText("المحفوظة"));
    expect(assignMock).toHaveBeenCalledTimes(1);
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
    expect(wouterState.path).toBe("/market/vendor/new");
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
    expect(await screen.findByText("لا إعلانات في التغليف والتعبئة بعد.")).toBeTruthy();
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

  it("المبلغ لا يُقص أبداً — nowrap بلا قص، والمنطقة هي التي تُقص أولاً", () => {
    /* المبلغ nowrap بلا text-overflow أبداً؛ المنطقة وحدها تحتوي القص. */
    const amountBlock = ruleBlock(marketCss, ".market-card__price-amount");
    expect(amountBlock).toContain("white-space: nowrap");
    expect(amountBlock).not.toContain("text-overflow");
    const areaBlock = ruleBlock(marketCss, ".market-card__area");
    expect(areaBlock).toContain("text-overflow: ellipsis");
  });
});
