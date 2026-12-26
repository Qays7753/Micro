/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوة 4):
 * اختبارات DOM للمكوّنات المشتركة — الورقة (2.1.12: العنوان و«✕»، رجوع
 * النظام صفحةً أولاً ثم إغلاقاً)، وصف الفلاتر والسطر المطبق (2.2.3:
 * «كل الفلاتر · N»، الرقاقة المطبقة بقيمتها وزر إزالتها، «امسح الكل»،
 * والمفتاحان رقاقة تبديل)، وصفوف القيم (الاختيار والتعطيل الصفري والعدد
 * بcaption والمفتاح المباشر والقسم القابل للطي بملخص «الكل») — والعدد
 * المتأخر 300ms مع إلغاء الطلب السابق (§M-05). «تقليل الحركة» تلاشٍ
 * في market.css (media query فوق jsdom — يغطيها فحص أنماط الموجة 1).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AppliedFiltersRow,
  CheckboxRow,
  Disclosure,
  FilterChips,
  MarketSheet,
  RadioRow,
  ToggleRow,
  useDeferredListingCount,
  type FilterChipData,
} from "@/components/market";
import { browseV2Listings } from "@/application/market";

/* الموجة 8 (الخطوة 0): المطابقة اللاتينية تعمّ باب السوق بالتوأمين
 * areaNameMatches/normalizeLatinText — الوحدة المستهلكة هنا (useDeferredListingCount
 * فوق browseV2Listings وحده) فالوعد الجزئي الحيّ يبقي الواجهة صادقة. */
vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return { ...actual, browseV2Listings: vi.fn() };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("الورقة (2.1.12 — MarketSheet)", () => {
  it("رأس بعنوان h2 وزر «✕» (aria إغلاق) يغلقها", () => {
    const onDismiss = vi.fn();
    render(
      <MarketSheet title="طرق الدفع" open={true} onDismiss={onDismiss}>
        <p>محتوى الورقة</p>
      </MarketSheet>,
    );
    expect(screen.getByTestId("market-sheet")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "طرق الدفع" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "إغلاق" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("رجوع النظام: يعود صفحة أولاً (onSystemBack true يستهلكه) ثم يغلق من الأولى", async () => {
    const onDismiss = vi.fn();
    const onSystemBack = vi.fn(() => true);
    render(
      <MarketSheet title="الموقع" open={true} onDismiss={onDismiss} onSystemBack={onSystemBack}>
        <p>محتوى</p>
      </MarketSheet>,
    );
    /* سوق-3 (المرحلة 1-ب): رجوع حقيقي عبر history.back() (تتغير الحالة
     * فعلاً كما في المتصفح) بدل popState ملفق — حارس سوق-3 أول سطر في
     * onPopState يتجاهل الرجوع الذي يصل والورقة أثر التاريخ الحالي،
     * والملفقق لا يغيّر الحالة فيصطدم بالحارس. التوكيدات كما هي. */
    window.history.back();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(onSystemBack).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
    onSystemBack.mockReturnValue(false);
    window.history.back();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("وضع الصفحات: ارتفاع ثابت (لا تقفز الورقة بين الصفحات) بالclass المخصص", () => {
    render(
      <MarketSheet title="الموقع" open={true} onDismiss={() => undefined} pages={true}>
        <p>صفحة المدن</p>
      </MarketSheet>,
    );
    expect(screen.getByTestId("market-sheet").className).toContain("market-sheet--pages");
  });
});

describe("صف الفلاتر والسطر المطبق (2.2.3)", () => {
  const chips: FilterChipData[] = [
    { key: "all", label: "كل الفلاتر", allFilters: true },
    { key: "location", label: "الموقع" },
    { key: "payment", label: "طرق الدفع", applied: "عمان", appliedCount: 1 },
    { key: "verified", label: "موثّق", toggle: true, applied: "موثّق", appliedCount: 1 },
  ];

  it("«كل الفلاتر · {N}» والسهم للفلتر العادي وبلا سهم للمفتاح والرقاقة المطبقة", () => {
    const onChipPress = vi.fn();
    render(<FilterChips chips={chips} appliedCount={2} onChipPress={onChipPress} />);
    expect(screen.getByText("كل الفلاتر · 2")).toBeTruthy();
    const locationChip = screen.getByRole("button", { name: /الموقع/ });
    expect(locationChip.querySelector("svg")).toBeTruthy(); /* سهم CaretDown */
    const verifiedChip = screen.getByRole("button", { name: /موثّق/ });
    expect(verifiedChip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(verifiedChip);
    expect(onChipPress).toHaveBeenCalledWith(chips[3]);
  });

  it("الرقاقة المطبقة: «✕» إزالة الفلتر بلا ورقة (زر شقيق لا متداخل)", () => {
    const onRemoveChip = vi.fn();
    render(
      <FilterChips
        chips={chips}
        appliedCount={2}
        onChipPress={() => undefined}
        onRemoveChip={onRemoveChip}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "أزل طرق الدفع" }));
    expect(onRemoveChip).toHaveBeenCalledWith(chips[2]);
  });

  it("السطر المطبق: قيمة لكل اختيار بزر إزالة و«امسح الكل» — يختفي بلا فلاتر", () => {
    const onRemove = vi.fn();
    const onClearAll = vi.fn();
    const { rerender } = render(
      <AppliedFiltersRow
        entries={[
          { key: "city-1", label: "عمان" },
          { key: "pay-deferred", label: "آجل" },
        ]}
        onRemove={onRemove}
        onClearAll={onClearAll}
      />,
    );
    expect(screen.getByTestId("market-applied-row")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "أزل آجل" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "امسح الكل" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    rerender(<AppliedFiltersRow entries={[]} onRemove={onRemove} onClearAll={onClearAll} />);
    expect(screen.queryByTestId("market-applied-row")).toBeNull();
  });
});

describe("صفوف القيم (M-05)", () => {
  it("صف متعدد: الاختيار بaria-checked والعدد بcaption والصف الصفري معطل", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <CheckboxRow row={{ key: "cash", label: "نقداً", count: 84 }} checked={false} onToggle={onToggle} />,
    );
    const row = screen.getByTestId("market-filter-row-cash");
    expect(row.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("(84)")).toBeTruthy();
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(
      <CheckboxRow row={{ key: "checks", label: "شيكات", count: 0 }} checked={false} onToggle={onToggle} />,
    );
    const zeroRow = screen.getByTestId("market-filter-row-checks") as HTMLButtonElement;
    expect(zeroRow.disabled).toBe(true);
    expect(zeroRow.className).toContain("market-filter-row--disabled");
  });

  it("صف اختيار واحد: role=radio وaria-checked والمختار يعلن", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <RadioRow row={{ key: "24h", label: "آخر 24 ساعة", count: 3 }} selected={false} onSelect={onSelect} />,
    );
    const row = screen.getByTestId("market-filter-row-24h");
    expect(row.getAttribute("role")).toBe("radio");
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledTimes(1);
    rerender(
      <RadioRow row={{ key: "week", label: "آخر أسبوع", count: 7 }} selected={true} onSelect={onSelect} />,
    );
    expect(screen.getByTestId("market-filter-row-week").getAttribute("aria-checked")).toBe("true");
  });

  it("المفتاح المباشر: التبديل فوري (قرار 8 — بلا ورقة)", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<ToggleRow label="موثّق فقط" checked={false} onToggle={onToggle} />);
    const toggle = screen.getByTestId("market-toggle-row");
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(true);
    rerender(<ToggleRow label="صنع في الأردن" checked={true} onToggle={onToggle} />);
    expect(screen.getByTestId("market-toggle-row").getAttribute("aria-checked")).toBe("true");
  });

  it("القسم القابل للطي: ملخص المختار والفتح يظهر القيم (M-06)", () => {
    render(
      <Disclosure title="طرق الدفع" summary="آجل">
        <CheckboxRow
          row={{ key: "cash", label: "نقداً", count: 4 }}
          checked={false}
          onToggle={() => undefined}
        />
      </Disclosure>,
    );
    expect(screen.getByText("آجل")).toBeTruthy();
    expect(screen.queryByTestId("market-filter-row-cash")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /طرق الدفع/ }));
    expect(screen.getByTestId("market-filter-row-cash")).toBeTruthy();
    expect(screen.getByRole("button", { name: /طرق الدفع/ }).getAttribute("aria-expanded")).toBe("true");
  });

  it("القسم القابل للطي بلا مختار: الملخص «الكل»", () => {
    render(
      <Disclosure title="الحالة">
        <CheckboxRow
          row={{ key: "new", label: "جديد", count: 2 }}
          checked={false}
          onToggle={() => undefined}
        />
      </Disclosure>,
    );
    expect(screen.getByText("الكل")).toBeTruthy();
  });
});

describe("العدد المتأخر 300ms (§M-05 — إلغاء الطلب السابق)", () => {
  function Probe({ params, initial }: { params: { q: string | null } | null; initial: number | null }) {
    const state = useDeferredListingCount(params, initial);
    return (
      <p
        data-testid="probe"
        data-count={state.count === null ? "null" : String(state.count)}
        data-loading={String(state.loading)}
        data-failed={String(state.failed)}
      />
    );
  }

  const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  it("الرقم القديم ظاهر أثناء الطلب ثم يتبدل بعد 300ms من آخر تغيير", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(browseV2Listings).mockResolvedValue({ total: 42, items: [], hasMore: false, nextCursor: null });
    const { rerender } = render(<Probe params={{ q: "خلدا" }} initial={7} />);
    expect(screen.getByTestId("probe").dataset.count).toBe("7");
    expect(screen.getByTestId("probe").dataset.loading).toBe("true");
    await settle(500);
    expect(screen.getByTestId("probe").dataset.count).toBe("42");
    expect(screen.getByTestId("probe").dataset.loading).toBe("false");
    /* الرقم القديم يبقى أثناء طلب التغيير التالي ثم يتبدل. */
    vi.mocked(browseV2Listings).mockResolvedValue({ total: 9, items: [], hasMore: false, nextCursor: null });
    rerender(<Probe params={{ q: "عصير" }} initial={7} />);
    expect(screen.getByTestId("probe").dataset.count).toBe("42");
    await settle(500);
    expect(screen.getByTestId("probe").dataset.count).toBe("9");
    expect(vi.mocked(browseV2Listings)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(browseV2Listings)).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 1 }));
  });

  it("الفشل: failed=true والرقم القديم يبقى (الزر «عرض النتائج» بلا رقم)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(browseV2Listings).mockRejectedValue(new Error("offline"));
    render(<Probe params={{ q: "x" }} initial={5} />);
    await settle(500);
    expect(screen.getByTestId("probe").dataset.failed).toBe("true");
    expect(screen.getByTestId("probe").dataset.count).toBe("5");
  });

  it("تغيير المعاملات قبل 300ms يلغي الطلب السابق فلا يُطلق", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(browseV2Listings).mockResolvedValue({ total: 1, items: [], hasMore: false, nextCursor: null });
    const { rerender } = render(<Probe params={{ q: "أ" }} initial={0} />);
    await settle(200); /* أقل من المهل */
    rerender(<Probe params={{ q: "ب" }} initial={0} />); /* إلغاء الأول قبل إطلاقه */
    expect(vi.mocked(browseV2Listings)).not.toHaveBeenCalled();
    await settle(500);
    expect(vi.mocked(browseV2Listings)).toHaveBeenCalledTimes(1); /* الأخير وحده */
  });
});
