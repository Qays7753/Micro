/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوة 6):
 * اختبارات DOM لأوراق الفلاتر — M-05 (القيم والعدد والصفرية آخراً معطلة
 * وأول 6 ثم «عرض الكل»، وصف «منطقتي» و«غيّر» وبلا موقع يبدأ السؤال،
 * و«امسح» و«عرض {N} إعلاناً» بسلوك العد الصادق، والإغلاق بلا تطبيق)،
 * M-06 («الترتيب» أولاً بالخيارات الثلاثة، الطي بمختاره أو «الكل»، صف
 * الموقع يفتح M-08 فوقها، المفتاحان، «امسح الكل»)، M-07 (الخيارات
 * الثلاثة بكابشناتها؛ «الأقرب» بلا «منطقتي» يبدأ السؤال ثم يطبّق)،
 * وصف الرقائق (الترتيب والمفتاحان الفوريان والسطر المطبق و«امسح الكل»).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AllFiltersSheet, FilterSheet, MarketFilterBar, SortSheet } from "@/components/market";
import { browseV2Facets, browseV2Listings, getMyLocation, marketCities } from "@/application/market";
import { EMPTY_MARKET_FILTERS } from "@/application/market";

vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return {
    ...actual,
    browseV2Listings: vi.fn(),
    browseV2Facets: vi.fn(),
    getMyLocation: vi.fn(),
    putMyLocation: vi.fn(),
    marketCities: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const CITY_LIST = [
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
];

const FACETS = {
  cities: [
    { id: 1, count: 7 },
    { id: 2, count: 0 },
  ],
  areas: [
    { id: 101, cityId: 1, count: 5 },
    { id: 102, cityId: 1, count: 0 },
  ],
  deliverCities: [
    { id: 1, count: 4 },
    { id: 2, count: 0 },
  ],
  paymentMethods: [
    { id: "cash", count: 9 },
    { id: "cliq_transfer", count: 3 },
    { id: "deferred", count: 0 },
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

const FACETS_TYPED: import("@/application/market").BrowseFacetsResponse =
  FACETS as unknown as import("@/application/market").BrowseFacetsResponse;

describe("M-05 — ورقة فلتر واحد", () => {
  it("القيم بالعدد والصفرية آخر القائمة معطلة، وأول 6 ثم «عرض الكل ({N})» يكشف الباقي", () => {
    render(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[
          { key: "cash", label: "نقداً", count: 9 },
          { key: "cliq_transfer", label: "CliQ أو تحويل", count: 3 },
          { key: "deferred", label: "آجل", count: 0 },
          { key: "checks", label: "شيكات", count: 0 },
        ]}
        selected={[]}
        onApply={() => undefined}
        countDimension="paymentMethods"
        countParams={null}
        initialCount={null}
      />,
    );
    expect(screen.getByTestId("market-filter-row-cash").textContent).toContain("(9)");
    const order = screen.getByTestId("market-filter-sheet-rows").textContent ?? "";
    /* الصفرية آخراً (§10.2): نقداً وCliQ قبل آجل وشيكات. */
    expect(order.indexOf("نقداً")).toBeLessThan(order.indexOf("آجل"));
    expect((screen.getByTestId("market-filter-row-deferred") as HTMLButtonElement).disabled).toBe(true);
    /* 4 قيم لا تتجاوز 6 فلا زر «عرض الكل». */
    expect(screen.queryByTestId("market-filter-sheet-more")).toBeNull();
    expect(screen.getByText("عرض النتائج")).toBeTruthy(); /* بلا رقم بعد (bala initial) */
  });

  it("أول 6 قيم ثم «عرض الكل ({N})» يكشف الباقي في مكانه (ح14)", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      key: `v${i}`,
      label: `قيمة ${i}`,
      count: i,
    }));
    render(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="التسعير"
        kind="multi"
        rows={rows}
        selected={[]}
        onApply={() => undefined}
        countDimension="priceModes"
        countParams={null}
        initialCount={null}
      />,
    );
    expect(screen.queryByText("قيمة 8")).toBeNull(); /* مخفية بعد أول 6 */
    fireEvent.click(screen.getByTestId("market-filter-sheet-more"));
    expect(screen.getByText("قيمة 8")).toBeTruthy(); /* كُشفت في مكانها */
  });

  it("«امسح» يظهر مع اختيار والتطبيق بالزر وحده — والإغلاق (✕) لا يطبق", () => {
    const onApply = vi.fn();
    const { rerender } = render(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[{ key: "cash", label: "نقداً", count: 9 }]}
        selected={["cash"]}
        onApply={onApply}
        countDimension="paymentMethods"
        countParams={null}
        initialCount={null}
      />,
    );
    fireEvent.click(screen.getByTestId("market-filter-row-cash")); /* يزيل من نسخة العمل */
    expect(screen.queryByText("امسح")).toBeNull();
    fireEvent.click(screen.getByTestId("market-filter-row-cash")); /* يعيد */
    expect(screen.getByText("امسح")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "إغلاق" }));
    expect(onApply).not.toHaveBeenCalled(); /* الإغلاق بلا تطبيق */
    rerender(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[{ key: "cash", label: "نقداً", count: 9 }]}
        selected={["cash"]}
        onApply={onApply}
        countDimension="paymentMethods"
        countParams={null}
        initialCount={null}
      />,
    );
    /* نسخة العمل تعود للاختيار المطبق عند الفتح التالي. */
    expect(screen.getByTestId("market-filter-row-cash").getAttribute("aria-checked")).toBe("true");
  });

  it("صف «منطقتي» أول «يوصّل إلى» و«غيّر» — وبلا مدينة يبدأ السؤال (3.8)", () => {
    const onChange = vi.fn();
    render(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="التوصيل إلى"
        kind="multi"
        rows={[{ key: "1", label: "عمان", count: 4 }]}
        selected={[]}
        onApply={() => undefined}
        countDimension="deliverCityIds"
        countParams={null}
        initialCount={null}
        myLocation={{ cityId: null, cityName: null, onChange }}
      />,
    );
    expect(screen.getByTestId("market-filter-row-my").textContent).toContain("منطقتي");
    fireEvent.click(screen.getByTestId("market-filter-row-my").querySelector("button")!);
    expect(onChange).toHaveBeenCalledTimes(1); /* السؤال أولاً (3.8) */
    expect(screen.getByText("غيّر")).toBeTruthy();
    fireEvent.click(screen.getByText("غيّر"));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("العد المتأخر 300ms: الرقم القديم ثم الصفر «لا نتائج» معطلاً", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(browseV2Listings).mockResolvedValue({ total: 0, items: [], hasMore: false, nextCursor: null });
    render(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[{ key: "cash", label: "نقداً", count: 9 }]}
        selected={["cash"]}
        onApply={() => undefined}
        countDimension="paymentMethods"
        countParams={{ q: null }}
        initialCount={12}
      />,
    );
    const apply = screen.getByTestId("market-filter-sheet-apply") as HTMLButtonElement;
    expect(apply.textContent).toContain("12"); /* الرقم القديم أول الفتح */
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(apply.textContent).toContain("لا توجد نتائج");
    expect(apply.disabled).toBe(true);
  });
});

describe("M-06 — كل الفلاتر", () => {
  const context = {
    showCategory: true,
    showCondition: true,
    showJordan: true,
    services: false,
    properties: [{ id: 31, name: "المادة", values: [{ id: 311, value: "كرتون" }] }],
    facets: FACETS_TYPED,
    cities: CITY_LIST,
    categoryIds: [1, 2],
    categoryName: (id: number) => (id === 1 ? "النقل" : null),
    myLocation: { cityId: 1, cityName: "عمان" },
  };

  it("«الترتيب» أولاً بالخيارات الثلاثة ثم الطي لكل فلتر بمختاره أو «الكل»", () => {
    render(
      <AllFiltersSheet
        open={true}
        onDismiss={() => undefined}
        filters={{ ...EMPTY_MARKET_FILTERS, paymentMethods: ["cash"] }}
        context={context}
        onApply={() => undefined}
        onOpenLocation={() => undefined}
        onOpenMyLocation={() => undefined}
        countParams={null}
        initialCount={5}
      />,
    );
    expect(screen.getByText("كل الفلاتر")).toBeTruthy(); /* عنوان الورقة */
    expect(screen.getByTestId("market-all-filters-sheet").textContent).toContain("الترتيب");
    expect(screen.getByText("الأحدث")).toBeTruthy();
    expect(screen.getByText("الأقرب")).toBeTruthy();
    expect(screen.getByText("الأكثر تواصلاً")).toBeTruthy();
    expect(screen.getByText("امسح الكل")).toBeTruthy();
    expect(screen.getByTestId("market-all-filters-location")).toBeTruthy(); /* صف الموقع بلا طي */
    /* ملخص المختار: نقداً (فلتر الدفع) و«الكل» لبقية الأبعاد. */
    expect(screen.getByTestId("market-all-filters-body").textContent).toContain("نقداً");
  });

  it("«امسح الكل» والأساسي يطبقان — والإغلاق (✕) لا يطبق شيئاً", () => {
    const onApply = vi.fn();
    render(
      <AllFiltersSheet
        open={true}
        onDismiss={() => undefined}
        filters={{ ...EMPTY_MARKET_FILTERS, verifiedOnly: true }}
        context={context}
        onApply={onApply}
        onOpenLocation={() => undefined}
        onOpenMyLocation={() => undefined}
        countParams={null}
        initialCount={7}
      />,
    );
    fireEvent.click(screen.getByTestId("market-all-filters-apply"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ verifiedOnly: true }));
    fireEvent.click(screen.getByRole("button", { name: "إغلاق" }));
    expect(onApply).toHaveBeenCalledTimes(1); /* الإغلاق بلا تطبيق */
  });
});

describe("M-07 — الترتيب", () => {
  it("الخيارات الثلاثة بكابشناتها والاختيار يطبّق ويغلق فوراً", () => {
    const onSortChange = vi.fn();
    render(
      <SortSheet
        open={true}
        onDismiss={() => undefined}
        current="newest"
        myCityName="عمان"
        cities={CITY_LIST}
        onSaveMyLocation={() => undefined}
        onSortChange={onSortChange}
      />,
    );
    expect(screen.getByText("ترتيب النتائج")).toBeTruthy();
    expect(screen.getByText("إلى عمان")).toBeTruthy(); /* كابشن الأقرب */
    expect(screen.getByText("في آخر 30 يوماً")).toBeTruthy(); /* الأكثر تواصلاً */
    fireEvent.click(screen.getByTestId("market-filter-row-most_contacted"));
    expect(onSortChange).toHaveBeenCalledWith("most_contacted");
  });

  it("«الأقرب» بلا «منطقتي» يبدأ السؤال (3.8) ثم يطبّق", async () => {
    const onSortChange = vi.fn();
    vi.mocked(getMyLocation).mockResolvedValue({ cityId: null, areaId: null });
    render(
      <SortSheet
        open={true}
        onDismiss={() => undefined}
        current="newest"
        myCityName={null}
        cities={CITY_LIST}
        onSaveMyLocation={pick => {
          void pick;
        }}
        onSortChange={onSortChange}
      />,
    );
    expect(screen.getByText("حدّد منطقتك أولاً")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-filter-row-nearest"));
    /* السؤال فوق الورقة: «أين مشروعك؟» — اختيار منطقة يطبّق الأقرب. */
    expect(screen.getByRole("heading", { level: 2, name: "أين مشروعك؟" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getByTestId("market-loc-area-101"));
    await waitFor(() => expect(onSortChange).toHaveBeenCalledWith("nearest"));
  });
});

describe("صف الرقائق والسطر المطبق (2.2.3 في M-03/M-04)", () => {
  const barContext = {
    showCategory: true,
    showCondition: true,
    showJordan: true,
    services: false,
    properties: [] as never[],
    categoryIds: [1, 2],
    categoryName: (id: number) => (id === 1 ? "النقل" : null),
    /* سوق-37 (أمر باقي السوق): حقول سياق الأعداد الجديدة — فارغة هنا. */
    categoryId: null,
    q: null,
    vendorId: null,
  };

  it("«كل الفلاتر · {N}» بترتيب §10.3، والمفتاحان فوريان، والسطر المطبق و«امسح الكل»", async () => {
    vi.mocked(browseV2Facets).mockResolvedValue(FACETS_TYPED);
    vi.mocked(marketCities).mockResolvedValue(CITY_LIST);
    vi.mocked(getMyLocation).mockResolvedValue({ cityId: null, areaId: null });
    const onFiltersChange = vi.fn();
    const { rerender } = render(
      <MarketFilterBar
        filters={{ ...EMPTY_MARKET_FILTERS, verifiedOnly: true, cityIds: [1] }}
        onFiltersChange={onFiltersChange}
        context={barContext}
        total={9}
      />,
    );
    await waitFor(() => expect(screen.getByText("كل الفلاتر · 2")).toBeTruthy());
    /* المفتاح «موثّق» تبديل مباشر بلا ورقة (قرار 8) — بالاسم الحرفي
     * (صف M-06 المحمول يعرض «موثّق فقط» أيضاً فالتمييز بالتطابق). */
    fireEvent.click(screen.getByRole("button", { name: "موثّق" }));
    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ verifiedOnly: false }));
    /* السطر المطبق: قيمة لكل اختيار و«امسح الكل». */
    expect(screen.getByTestId("market-applied-row").textContent).toContain("عمان");
    fireEvent.click(screen.getByText("امسح الكل"));
    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ cityIds: [] }));
    rerender(
      <MarketFilterBar
        filters={{ ...EMPTY_MARKET_FILTERS, verifiedOnly: false, cityIds: [] }}
        onFiltersChange={onFiltersChange}
        context={barContext}
        total={9}
      />,
    );
    expect(screen.queryByTestId("market-applied-row")).toBeNull();
    /* سطر النتائج بعدد aria-live وزر الترتيب (M-07). */
    expect(screen.getByTestId("market-sort-button")).toBeTruthy();
  });

  it("سوق-39: أسماء لا أرقام — كل ورقة باختيارات من كل نوع بلا نص رقمي وحده، والفلتر بلا اسم يبقى مطبقاً و«امسح» يزيله", async () => {
    const onFiltersChange = vi.fn();
    const namesContext = {
      ...barContext,
      categoryName: (id: number) => (id === 1 ? "النقل" : null),
      properties: [{ id: 31, name: "المادة", values: [{ id: 311, value: "كرتون" }] }] as never[],
    };
    const richFilters: import("@/application/market").AppliedMarketFilters = {
      ...EMPTY_MARKET_FILTERS,
      categoryIds: [1, 88],
      subcategoryId: 3,
      cityIds: [1],
      areaIds: [101],
      deliverCityIds: [2],
      paymentMethods: ["cash"],
      priceModes: ["fixed"],
      conditions: ["new"],
      availabilities: ["available"],
      postedWithin: "week",
      propertyValueIds: [311, 99],
      verifiedOnly: true,
      madeInJordan: true,
    };
    const view = render(
      <MarketFilterBar
        filters={richFilters}
        onFiltersChange={onFiltersChange}
        context={namesContext}
        total={9}
      />,
    );
    /* السطر المطبق: أسماء فقط — القيم بلا أسماء (88 و3 و99) لا تظهر رقماً. */
    const applied = screen.getByTestId("market-applied-row");
    expect(applied.textContent).toContain("النقل");
    expect(applied.textContent).toContain("نقداً");
    expect(applied.textContent).not.toContain("88");
    expect(applied.textContent).not.toContain("99");
    /* ورقة «كل الفلاتر» فوق كل بُعد باختياراته — الملخصات بالأسماء، ولا
     * يظهر أي معرّف خام للمستخدم في الورقة كلها. */
    fireEvent.click(screen.getByText(/كل الفلاتر/));
    await waitFor(() => expect(screen.getByRole("button", { name: "إغلاق" })).toBeTruthy());
    const sheetBody = document.body.textContent ?? "";
    expect(sheetBody).toContain("عمان");
    expect(sheetBody).toContain("نقداً");
    expect(sheetBody).not.toContain("88");
    expect(sheetBody).not.toContain("99");
    /* الفلتر بلا اسم معروف ما زال مطبقاً (رابط الصفحة لم يتغير) — و«امسح
     * الكل» في السطر يزيله مع البقية. */
    view.unmount();
    const view2 = render(
      <MarketFilterBar
        filters={richFilters}
        onFiltersChange={onFiltersChange}
        context={namesContext}
        total={9}
      />,
    );
    fireEvent.click(screen.getByTestId("market-applied-row").querySelector(".market-applied-clear")!);
    expect(onFiltersChange).toHaveBeenCalled();
    const cleared = onFiltersChange.mock.calls.at(-1)![0] as typeof richFilters;
    /* سوق-46 (أمر باقي السوق): «امسح الفلاتر» يبقي القسم والفرع — القيم
     * بلا أسماء تبقى في الرابط والفلاتر وحدها تُمسح. */
    expect(cleared.categoryIds).toEqual([1, 88]);
    expect(cleared.subcategoryId).toBe(3);
    expect(cleared.cityIds).toEqual([]);
    expect(cleared.propertyValueIds).toEqual([]);
    view2.unmount();
  });
});
