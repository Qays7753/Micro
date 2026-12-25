/** @vitest-environment jsdom */
/**
 * سوق-9 (أمر المالك 25/12/2026 — المرحلة 1-ب): التسعير «حسب الكمية» لا
 * يمكن إكماله — الجذر كما في الأمر: PriceTierBuilder كان يستدعي onChange
 * (بصف فارغ) ثم openTier(tiers.length) والمصفوفة لم تتحدث بعد فيقرأ
 * undefined.fromQty ويرمي «Cannot read properties of undefined (reading
 * 'fromQty')»، والشريحة الأولى معطلة ولا تُملأ من firstFrom. الإصلاح
 * بالكود الحرفي من الأمر: «أضف شريحة» يفتح الورقة بمسودة محلية (لا صف
 * فارغ في القيمة)، والأولى تُملأ من أقل طلب، وsaveSheet لا يحفظ مع
 * الأخطاء، وتغيير أقل طلب يحدّث بداية الأولى، وبلا أقل طلب الزر معطّل
 * بنص «تبدأ من أقل طلب.».
 *
 * القبول كما في الأمر: أقل طلب 10، ثم شريحتان، ثم التالي، ثم تغيير أقل
 * طلب إلى 20 فتتغير الشريحة الأولى — بلا أي خطأ في وحدة التحكم.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketEditor from "@/pages/market/MarketEditor";

const wouterState = vi.hoisted(() => ({ path: "/market/vendor/new", params: {} as Record<string, string> }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterState.path, (to: string) => (wouterState.path = to)],
  useParams: () => wouterState.params,
  useSearch: () => "",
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

const CATEGORIES = [
  {
    id: 1,
    parentId: null,
    nameFull: "التغليف والتعبئة",
    nameShort: "التغليف",
    icon: "Package",
    kind: "product",
    sort: 1,
    listingCount: 5,
  },
  {
    id: 10,
    parentId: 1,
    nameFull: "علب وصناديب كرتون",
    nameShort: "علب كرتون",
    icon: "Package",
    kind: "product",
    sort: 1,
    listingCount: 3,
  },
];

const REF_CATEGORIES = {
  categories: [
    {
      id: 1,
      properties: [
        {
          id: 101,
          name: "المادة",
          values: [
            { id: 1011, value: "كرتون مقوى" },
            { id: 1012, value: "كرتون عادي" },
          ],
        },
      ],
    },
    { id: 10, properties: [] },
  ],
};

const CITIES = {
  cities: [
    { id: 1, nameAr: "عمان", nameLatin: "Amman", areas: [{ id: 11, nameAr: "خلدا", nameLatin: "Khalda" }] },
  ],
};

function profilePayload() {
  return {
    vendor: {
      displayName: "شركة النور للتغليف",
      vendorType: "manufacturer",
      termsVersion: "2026-12-16",
      verifiedStatus: "none",
      verifiedReason: null,
      trustLevel: "new",
      memberSince: 1_735_000_000_000,
    },
    suggestedDisplayName: "مشروعي الأول",
    terms: {
      version: "2026-12-16",
      sections: [{ title: "ما هذا السوق", body: "سوق Micro يعرض إعلانات الموردين." }],
    },
    activeListings: 0,
    activeListingsLimit: 50,
    lastListingTemplate: null,
  };
}

function editorRoutes() {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/market/v2/vendor/profile" && method === "GET") {
      return jsonResponse(profilePayload());
    }
    if (url === "/api/market/v2/categories") return jsonResponse({ categories: CATEGORIES });
    if (url === "/api/market/ref/categories") return jsonResponse(REF_CATEGORIES);
    if (url === "/api/market/ref/cities") return jsonResponse(CITIES);
    if (url === "/api/market/v2/vendor/listings" && method === "POST") {
      return jsonResponse({ listing: { id: "lst_new" }, gallery: [] }, 201);
    }
    if (url === "/api/market/v2/vendor/listings/lst_new" && method === "POST") {
      return jsonResponse({
        listing: { id: "lst_new", status: "draft", revisionStatus: "none" },
        gallery: [{ mediaId: "md_new", sort: 1, kind: "cover", url: "/api/media/md_new" }],
      });
    }
    if (url === "/api/media?purpose=market_listing_media" && method === "POST") {
      return jsonResponse({ media: { id: "md_new" } });
    }
    if (url.endsWith("/media") && method === "POST") {
      return jsonResponse({
        gallery: [{ mediaId: "md_new", sort: 1, kind: "cover", url: "/api/media/md_new" }],
      });
    }
    return jsonResponse({ error: { code: "not_implemented" } }, 404);
  };
}

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  /* jsdom بلا scrollIntoView — التمرير لأول خطأ (23.17) يحتاجه كما في اختبار المحرر. */
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  consoleErrorSpy.mockRestore();
});

async function fillStepOne() {
  fireEvent.click(screen.getByTestId("market-editor-category"));
  await screen.findByTestId("market-categories-sheet", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-category-main-1"));
  await screen.findByTestId("market-category-sub-10", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-category-sub-10"));
  await waitFor(() => {
    expect(screen.queryByTestId("market-categories-sheet")).toBeNull();
  });
  fireEvent.click(screen.getByTestId("market-editor-condition-new"));
  fireEvent.click(screen.getByTestId("market-editor-property-101"));
  await screen.findByTestId("market-property-sheet", {}, { timeout: 3000 });
  fireEvent.click(screen.getByTestId("market-choice-1011"));
  await waitFor(() => {
    expect(screen.queryByTestId("market-property-sheet")).toBeNull();
  });
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "cover.jpg", { type: "image/jpeg" })] },
  });
  await screen.findByTestId("market-photo-tile", {}, { timeout: 3000 });
  fireEvent.change(screen.getByTestId("market-editor-title"), {
    target: { value: "كراتين شحن مضلعة 40×30 سم" },
  });
  fireEvent.change(screen.getByTestId("market-editor-description"), {
    target: { value: "كراتين شحن قوية بمقاسات متعددة تناسب التغليف الصناعي." },
  });
  fireEvent.click(screen.getByTestId("market-editor-next"));
  await screen.findByTestId("market-editor-step-2", {}, { timeout: 3000 });
}

describe("سوق-9: التسعير حسب الكمية", () => {
  it("أقل طلب 10 ثم شريحتان ثم التالي ثم تغيير أقل طلب إلى 20 فتتغير الشريحة الأولى — بلا خطأ في وحدة التحكم", async () => {
    fetchMock.mockImplementation(editorRoutes());
    wouterState.path = "/market/vendor/new";
    wouterState.params = {};
    render(<MarketEditor />);
    await screen.findByRole("heading", { level: 1 });

    await fillStepOne();

    /* تسعير حسب الكمية + وحدة + أقل طلب 10 */
    fireEvent.click(screen.getByTestId("market-editor-price-mode-tiered"));
    fireEvent.click(screen.getByTestId("market-editor-unit"));
    await screen.findByTestId("market-unit-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-carton"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-unit-sheet")).toBeNull();
    });
    fireEvent.change(screen.getByTestId("market-editor-min-qty"), { target: { value: "10" } });

    /* الشريحة الأولى: «أضف شريحة» يفتح الورقة بلا أي صف فارغ في القيمة —
     * «من كمية» معبأة من أقل طلب (10) ومقفلة، والسعر فارغ يُكتب. */
    fireEvent.click(screen.getByTestId("market-tier-add"));
    const fromInput = (await screen.findByTestId(
      "market-tier-from-input",
      {},
      { timeout: 3000 },
    )) as HTMLInputElement;
    expect(fromInput.value).toBe("10");
    expect(fromInput.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("market-tier-price-input"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByTestId("market-tier-save"));
    await screen.findByTestId("market-tier-row-1", {}, { timeout: 3000 });
    expect(screen.getByTestId("market-tier-row-1").textContent).toContain("من 10");

    /* الشريحة الثانية: «من كمية» مفتوحة تُكتب (20) بسعر أقل */
    fireEvent.click(screen.getByTestId("market-tier-add"));
    const secondFrom = (await screen.findByTestId(
      "market-tier-from-input",
      {},
      { timeout: 3000 },
    )) as HTMLInputElement;
    expect(secondFrom.disabled).toBe(false);
    fireEvent.change(screen.getByTestId("market-tier-from-input"), { target: { value: "20" } });
    fireEvent.change(screen.getByTestId("market-tier-price-input"), { target: { value: "11" } });
    fireEvent.click(screen.getByTestId("market-tier-save"));
    await screen.findByTestId("market-tier-row-2", {}, { timeout: 3000 });
    expect(screen.getByTestId("market-tier-row-1").textContent).toContain("من 10");
    expect(screen.getByTestId("market-tier-row-2").textContent).toContain("من 20");

    /* «التالي» يعبر — كان الانتهاء من الشريحة الأولى نفسه مستحيلاً */
    fireEvent.click(screen.getByTestId("market-editor-availability-available"));
    fireEvent.click(screen.getByTestId("market-editor-next"));
    await screen.findByTestId("market-editor-step-3", {}, { timeout: 3000 });

    /* رجوع ثم تغيير أقل طلب إلى 20 فتتغير الشريحة الأولى */
    fireEvent.click(screen.getByRole("button", { name: "رجوع" }));
    await screen.findByTestId("market-editor-step-2", {}, { timeout: 3000 });
    fireEvent.change(screen.getByTestId("market-editor-min-qty"), { target: { value: "20" } });
    await waitFor(() => {
      expect(screen.getByTestId("market-tier-row-1").textContent).toContain("من 20");
    });

    /* بلا أي خطأ في وحدة التحكم خلال المسار كله */
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("بلا أقل طلب: «أضف شريحة» معطّل وتحته «تبدأ من أقل طلب.» — والحفظ بالفارغ لا يضيف صفاً", async () => {
    fetchMock.mockImplementation(editorRoutes());
    wouterState.path = "/market/vendor/new";
    wouterState.params = {};
    render(<MarketEditor />);
    await screen.findByRole("heading", { level: 1 });
    await fillStepOne();

    fireEvent.click(screen.getByTestId("market-editor-price-mode-tiered"));
    fireEvent.click(screen.getByTestId("market-editor-unit"));
    await screen.findByTestId("market-unit-sheet", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-choice-carton"));
    await waitFor(() => {
      expect(screen.queryByTestId("market-unit-sheet")).toBeNull();
    });
    /* أقل طلب فارغ: الزر معطّل والنص الموجود تحته. */
    expect((screen.getByTestId("market-tier-add") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("market-tier-add-hint").textContent).toBe("تبدأ من أقل طلب.");

    /* مع أقل طلب: الحفظ بالسعر الفارغ لا يحفظ ولا يغلق (الورقة تبقى). */
    fireEvent.change(screen.getByTestId("market-editor-min-qty"), { target: { value: "10" } });
    await waitFor(() => {
      expect((screen.getByTestId("market-tier-add") as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId("market-tier-add"));
    await screen.findByTestId("market-tier-save", {}, { timeout: 3000 });
    fireEvent.click(screen.getByTestId("market-tier-save"));
    expect(await screen.findByTestId("market-tier-price-input")).toBeTruthy();
    expect(screen.queryByTestId("market-tier-row-1")).toBeNull();
    /* والخطأ يظهر تحت الحقل */
    fireEvent.change(screen.getByTestId("market-tier-price-input"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByTestId("market-tier-save"));
    await screen.findByTestId("market-tier-row-1", {}, { timeout: 3000 });
  });
});
