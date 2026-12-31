/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوتان 6 و7):
 * فحص رقاقات M-01 السريعة الخمس (§M-01-4) على الرئيسية الحقيقية —
 * «المدينة» تفتح ورقة M-08 بوضع filter ثم تنقل إلى M-04 بالنتيجة (city/area
 * في الرابط)، و«يوصّل لمنطقتي» للزائر بلا «منطقتي» تبدأ سؤال «أين مشروعك؟»
 * (3.8) ثم تنقل بفلتر deliver، و«موثّق» و«دفع آجل» و«صنع في الأردن» تنقل
 * إلى M-04 بالفلتر مطبقاً في الرابط — وكلها ليست مفاتيح هنا: لا تحديد
 * دائم (بلا aria-pressed كبطاقات التبديل).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketHome from "@/pages/market/MarketHome";

const wouterState = vi.hoisted(() => ({ path: "/market" }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => ({}) as Record<string, string>,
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
    void returnTo;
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

const CITY_LIST = {
  cities: [
    {
      id: 1,
      nameAr: "عمان",
      nameLatin: "Amman",
      areas: [
        { id: 101, nameAr: "خلدة", nameLatin: null },
        { id: 102, nameAr: "النهضة", nameLatin: null },
      ],
    },
    { id: 2, nameAr: "إربد", nameLatin: "Irbid", areas: [{ id: 201, nameAr: "الشط", nameLatin: null }] },
  ],
};

const FACETS = {
  cities: [
    { id: 1, count: 7 },
    { id: 2, count: 2 },
  ],
  areas: [
    { id: 101, cityId: 1, count: 5 },
    { id: 102, cityId: 1, count: 2 },
    { id: 201, cityId: 2, count: 2 },
  ],
  deliverCities: [],
  paymentMethods: [
    { id: "cash", count: 9 },
    { id: "cliq_transfer", count: 3 },
    { id: "deferred", count: 1 },
    { id: "checks", count: 0 },
  ],
  priceModes: [
    { id: "fixed", count: 6 },
    { id: "tiered", count: 0 },
    { id: "from", count: 2 },
    { id: "contact", count: 1 },
  ],
  conditions: [
    { id: "new", count: 8 },
    { id: "used", count: 0 },
  ],
  availabilities: [
    { id: "available", count: 7 },
    { id: "on_order", count: 2 },
    { id: "busy", count: 1 },
  ],
  postedWithin: [
    { id: "24h", count: 3 },
    { id: "week", count: 5 },
    { id: "month", count: 9 },
  ],
  categories: [],
  propertyValues: [],
  verified: 2,
  madeInJordan: 1,
};

function homePayload() {
  return {
    categories: [
      { id: 1, nameFull: "التغليف والتعبئة", nameShort: "التغليف", icon: "Package", parentId: null },
    ],
    latest: [],
    totalPublished: 7,
    emptyHome: false,
    latestNextCursor: null,
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.startsWith("/api/market/v2/home")) return jsonResponse(homePayload());
    if (path.startsWith("/api/market/ref/cities")) return jsonResponse(CITY_LIST);
    if (path.startsWith("/api/market/v2/facets")) return jsonResponse(FACETS);
    return jsonResponse({}, 404);
  });
  sessionState.session.authenticated = false;
  sessionState.loading = false;
  wouterState.path = "/market";
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

async function renderHome() {
  const view = render(<MarketHome />);
  await waitFor(() => {
    expect(screen.getByTestId("market-quick-chips")).toBeTruthy();
  });
  return view;
}

describe("M-01 — الرقاقات السريعة الخمس (§M-01-4)", () => {
  it("خمس رقاقات بترتيبها — وليست مفاتيح: لا تحديد دائم (بلا aria-pressed)", async () => {
    await renderHome();
    const chips = screen.getByTestId("market-quick-chips").querySelectorAll("button");
    expect(chips).toHaveLength(5);
    expect(chips[0]?.textContent).toContain("المدينة");
    expect(chips[1]?.textContent).toContain("التوصيل إلى منطقتي");
    expect(chips[2]?.textContent).toContain("موثّق");
    expect(chips[3]?.textContent).toContain("دفع آجل");
    expect(chips[4]?.textContent).toContain("صنع في الأردن");
    /* بلا تحديد دائم: ليست رقاقات تبديل (قرار 8 للمفتاحين في M-03/M-04). */
    for (const chip of chips) {
      expect(chip.getAttribute("aria-pressed")).toBeNull();
    }
  });

  it("«موثّق» و«دفع آجل» و«صنع في الأردن» تنقل إلى M-04 بالفلتر في الرابط", async () => {
    await renderHome();
    fireEvent.click(screen.getByText("موثّق"));
    expect(wouterState.path).toBe("/market/search?scope=latest&verified=1");
    fireEvent.click(screen.getByText("دفع آجل"));
    expect(wouterState.path).toBe("/market/search?scope=latest&pay=deferred");
    fireEvent.click(screen.getByText("صنع في الأردن"));
    expect(wouterState.path).toBe("/market/search?scope=latest&jordan=1");
  });

  it("«المدينة» تفتح M-08 بوضع filter ثم تنقل إلى M-4 بالنتيجة في الرابط", async () => {
    await renderHome();
    fireEvent.click(screen.getByText("المدينة"));
    /* ورقة الموقع تفتح بالمدن بأعدادها. */
    await waitFor(() => {
      expect(screen.getByTestId("market-loc-city-1").textContent).toContain("(7)");
    });
    /* منطقة محددة: الرابط يحمل area وحدها (منطقة دون مدينة). */
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getAllByTestId("market-loc-area-101")[0]!);
    fireEvent.click(screen.getByTestId("market-loc-apply"));
    expect(wouterState.path).toBe("/market/search?scope=latest&area=101");
    /* «كل عمان» (المدينة كاملة): الرابط يحمل city وحدها. */
    fireEvent.click(screen.getByText("المدينة"));
    await waitFor(() => {
      expect(screen.getByTestId("market-loc-city-1")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getByTestId("market-loc-whole-city"));
    fireEvent.click(screen.getByTestId("market-loc-apply"));
    expect(wouterState.path).toBe("/market/search?scope=latest&city=1");
  });

  it("«يوصّل لمنطقتي» للزائر بلا «منطقتي» يبدأ السؤال (3.8) ثم ينقل بفلتر التوصيل", async () => {
    await renderHome();
    fireEvent.click(screen.getByText("التوصيل إلى منطقتي"));
    /* سؤال «أين مشروعك؟» فوق الورقة — وضع picker. */
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "أين مشروعك؟" })).toBeTruthy();
    });
    expect(screen.queryByTestId("market-loc-actions")).toBeNull();
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getByTestId("market-loc-area-101"));
    await waitFor(() => {
      expect(wouterState.path).toBe("/market/search?scope=latest&deliver=1");
    });
  });
});
