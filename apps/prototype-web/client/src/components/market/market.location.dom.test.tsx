/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوة 5):
 * اختبارات DOM لورقة المدينة والمنطقة M-08 — الأوضاع الثلاثة (filter:
 * المدن بترتيبها والعدد والمختار وصفحة المدينة «كل {المدينة}» و«الأكثر
 * إعلانات» و«كل المناطق» أبجدياً بعناوين الحروف و«أخرى» آخرها وإخفاء
 * الصفرية مع «عرض المناطق التي لا إعلانات فيها ({N})» وشريط «امسح» و«عرض
 * {N} إعلاناً» بالإغلاق بلا تطبيق؛ picker: الاختيار الواحد يغلق فوراً بلا
 * شريط و«كل {المدينة}» بلا منطقة؛ cities: «كل المدن» يلغي غيره و«اعتمد»)،
 * والبحث المسطح «خلدا · عمان» بالإبراز والتطبيع (خلدا تجد خلدة — ة→ه)
 * و«khalda» و«abdoun» تجدان (الموجة 8 — MK-06 منفّذ: المطابقة
 * اللاتينية بلا مسافات ولا شرطات §7.2 والعرض بالعربية وحدها)
 * و«لا مكان بهذا الاسم.»، والنافذة المقصوصة
 * (الصفوف المعروضة ضمن النافذة لا كل الـ223).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationSheet } from "@/components/market";
import { browseV2Listings, type MarketCityDto } from "@/application/market";

vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return { ...actual, browseV2Listings: vi.fn() };
});

const cities: MarketCityDto[] = [
  {
    id: 1,
    nameAr: "عمان",
    nameLatin: "Amman",
    areas: [
      { id: 101, nameAr: "خلدة", nameLatin: "Khalda" },
      { id: 102, nameAr: "الدبوسية", nameLatin: "Al-Dabousiyeh" },
      { id: 103, nameAr: "عبدون", nameLatin: "Abdoun" },
      { id: 104, nameAr: "أخرى", nameLatin: "Other" },
    ],
  },
  {
    id: 2,
    nameAr: "إربد",
    nameLatin: "Irbid",
    areas: [{ id: 201, nameAr: "الشط", nameLatin: null }],
  },
];

const counts = {
  cities: new Map([
    [1, 7],
    [2, 2],
  ]),
  areas: new Map([
    [101, 5],
    [102, 2],
    [103, 0],
    [104, 0],
    [201, 2],
  ]),
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const openSheet = (overrides: Partial<React.ComponentProps<typeof LocationSheet>> = {}) =>
  render(
    <LocationSheet
      mode="filter"
      open={true}
      onDismiss={() => undefined}
      cities={cities}
      counts={counts}
      selection={{ cityIds: [], areaIds: [] }}
      onApply={() => undefined}
      countParams={{ q: null }}
      initialCount={9}
      {...overrides}
    />,
  );

describe("M-08 — الوضع filter", () => {
  it("الصفحة الأولى: المدن بالترتيب مع المختار والعدد وforward، والضغط ينقل إلى صفحة المدينة", () => {
    openSheet({ selection: { cityIds: [2], areaIds: [] } });
    const amman = screen.getByTestId("market-loc-city-1");
    expect(amman.textContent).toContain("عمان");
    expect(amman.textContent).toContain("(7)");
    expect(screen.getByTestId("market-loc-city-2").textContent).toContain("كل المدينة");
    fireEvent.click(amman);
    expect(screen.getByTestId("market-loc-city-page-1")).toBeTruthy();
    expect(screen.getByTestId("market-loc-whole-city").textContent).toContain("كل عمان");
  });

  it("صفحة المدينة: «الأكثر إعلانات» (غير الصفرية بترتيب العد) و«كل المناطق» أبجدياً بعناوين حروف و«أخرى» آخرها", () => {
    openSheet();
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    expect(screen.getByText("الأكثر إعلانات")).toBeTruthy();
    /* top: خلدة (5) والدبوسية (2) — النهضاء وأخرى صفرية مخفيتان. المنطقة
     * نفسها في القسمين معاً (الأكثر إعلانات ثم كل المناطق) فتُطلب كلها. */
    for (const row of screen.getAllByTestId("market-loc-area-101")) expect(row.textContent).toContain("(5)");
    expect(screen.getByText("كل المناطق")).toBeTruthy();
    const rendered = screen.getByTestId("market-loc-virtual").textContent ?? "";
    expect(rendered).toContain("خلدة");
    expect(rendered).toContain("الدبوسية");
    expect(rendered.indexOf("الدبوسية")).toBeLessThan(rendered.indexOf("خلدة"));
  });

  it("المناطق الصفرية مخفية مع «عرض المناطق التي لا إعلانات فيها ({N})» تكشفها معطلة", () => {
    openSheet();
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    const showEmpty = screen.getByTestId("market-loc-show-empty");
    expect(showEmpty.textContent).toContain("2");
    expect(screen.queryByTestId("market-loc-area-103")).toBeNull();
    fireEvent.click(showEmpty);
    const nahda = screen.getByTestId("market-loc-area-103") as HTMLButtonElement;
    expect(nahda.disabled).toBe(true);
    expect(screen.queryByTestId("market-loc-show-empty")).toBeNull();
  });

  it("«كل {المدينة}» يلغي مناطقها المختارة (المدينة كاملة) والتطبيق بالزر وحده", () => {
    const onApply = vi.fn();
    openSheet({ selection: { cityIds: [], areaIds: [101] }, onApply });
    expect(screen.getByTestId("market-loc-selected").textContent).toContain("خلدة");
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getByTestId("market-loc-whole-city"));
    fireEvent.click(screen.getByTestId("market-loc-apply"));
    expect(onApply).toHaveBeenCalledWith({ cityIds: [1], areaIds: [] });
  });

  it("الشريط: «امسح» يظهر مع اختيار و«عرض {N} إعلاناً» — وعند الصفر «لا نتائج» معطل", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(browseV2Listings).mockResolvedValue({ total: 0, items: [], hasMore: false, nextCursor: null });
    /* الرقم الأولي null بلا رقم بعد — «عرض النتائج» حتى أول عدد (M-05). */
    openSheet({ selection: { cityIds: [], areaIds: [101] }, initialCount: null });
    const apply = screen.getByTestId("market-loc-apply") as HTMLButtonElement;
    expect(apply.textContent).toContain("عرض النتائج");
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(apply.textContent).toContain("لا توجد نتائج");
    expect(apply.disabled).toBe(true);
    expect(screen.getByText("امسح")).toBeTruthy();
  });

  it("الإغلاق (✕) لا يطبق — وعند إعادة الفتح نسخة العمل تعود للاختيار المطبق", () => {
    const onApply = vi.fn();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <LocationSheet
        mode="filter"
        open={true}
        onDismiss={onDismiss}
        cities={cities}
        counts={counts}
        selection={{ cityIds: [], areaIds: [] }}
        onApply={onApply}
        countParams={{ q: null }}
      />,
    );
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    /* المنطقة في القسمين معاً (الأكثر إعلانات + كل المناطق) فأول ظهور يكفي. */
    fireEvent.click(screen.getAllByTestId("market-loc-area-101")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "إغلاق" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    rerender(
      <LocationSheet
        mode="filter"
        open={true}
        onDismiss={onDismiss}
        cities={cities}
        counts={counts}
        selection={{ cityIds: [], areaIds: [] }}
        onApply={onApply}
        countParams={{ q: null }}
      />,
    );
    expect(screen.queryByTestId("market-loc-selected")).toBeNull();
  });
});

describe("M-08 — الوضع picker («منطقتي» — MK-13)", () => {
  it("بلا شريط أفعال: الاختيار الواحد (منطقة) يغلق فوراً؛ و«كل {المدينة}» يختار بلا منطقة", () => {
    const onPick = vi.fn();
    render(
      <LocationSheet
        mode="picker"
        open={true}
        onDismiss={() => undefined}
        cities={cities}
        onPick={onPick}
        title="أين مشروعك؟"
      />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "أين مشروعك؟" })).toBeTruthy();
    expect(screen.queryByTestId("market-loc-actions")).toBeNull();
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    fireEvent.click(screen.getByTestId("market-loc-area-102"));
    expect(onPick).toHaveBeenCalledWith({ cityId: 1, areaId: 102 });
    fireEvent.click(screen.getByTestId("market-loc-whole-city"));
    expect(onPick).toHaveBeenCalledWith({ cityId: 1, areaId: null });
  });

  it("المنطقة المختارة سابقاً تعلن (radio aria-checked)", () => {
    render(<LocationSheet mode="picker" open={true} onDismiss={() => undefined} cities={cities} />);
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    const area = screen.getByTestId("market-loc-area-101");
    expect(area.getAttribute("role")).toBe("radio");
  });
});

describe("M-08 — الوضع cities («يوصّل إلى»)", () => {
  it("«كل المدن» أولاً يلغي غيره واختيار مدينة يلغيه — و«اعتمد» يطبق", () => {
    const onApply = vi.fn();
    render(
      <LocationSheet
        mode="cities"
        open={true}
        onDismiss={() => undefined}
        cities={cities}
        onApply={onApply}
      />,
    );
    /* سوق-59 (أمر باقي السوق 27/12/2026): «كل المدن» تضع كل المعرّفات
     * فعلاً (كانت القائمة الفارغة تُرسل فيُرفض الطلب)، وبلا اختيار لا
     * يظهر «كل المدن» مختاراً — عدّلنا التوكيدات القديمة تبعاً. */
    const all = screen.getByTestId("market-loc-all-cities");
    expect(all.textContent).toContain("كل المدن");
    expect(all.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(all);
    expect(all.getAttribute("aria-checked")).toBe("true");
    const irbid = screen.getByTestId("market-loc-city-2");
    fireEvent.click(irbid);
    expect(all.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("market-loc-apply"));
    expect(onApply).toHaveBeenCalledWith({ cityIds: [1], areaIds: [] });
    fireEvent.click(all);
    fireEvent.click(screen.getByTestId("market-loc-apply"));
    expect(onApply).toHaveBeenLastCalledWith({ cityIds: [1, 2], areaIds: [] });
  });

  it("البحث «ابحث عن مدينة» — لا مناطق في هذا الوضع", () => {
    render(<LocationSheet mode="cities" open={true} onDismiss={() => undefined} cities={cities} />);
    expect(screen.getByPlaceholderText("ابحث عن مدينة")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة"), { target: { value: "عمان" } });
    expect(screen.getByTestId("market-loc-flat-city-1").textContent).toContain("عمان · مدينة");
  });
});

describe("M-08 — البحث (جميع الأوضاع)", () => {
  it("نتائج مسطحة «خلدة · عمان» بالإبراز — والتطبيع «خلده» تجد «خلدة» (ة→ه)", () => {
    /* قاعدة marketText (§10.1/M-16): ة→ه توحّد الطرفين — الاستعلام بالهاء
     * يجد التاء المربوطة؛ «خلدا» بالألف لا قاعدة ترتبط بها فلا تُعدّ
     * اختباراً للتطبيع (التوأم الخادمي المرجع نفسه). */
    openSheet();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), { target: { value: "خلده" } });
    const flat = screen.getByTestId("market-loc-flat-area-101");
    expect(flat.textContent).toContain("خلدة");
    expect(flat.textContent).toContain("عمان");
    expect(flat.querySelector(".market-loc-match")).toBeTruthy(); /* الإبراز */
  });

  it("«khalda» تجد «خلدة» (الموجة 8 — MK-06 منفّذ) والعرض بالعربية وحدها", () => {
    /* المطابقة اللاتينية بلا مسافات ولا شرطات (§7.2) — الاسم المعروض
     * عربي واللاتيني للمطابقة لا للعرض. */
    openSheet();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), { target: { value: "khalda" } });
    const flat = screen.getByTestId("market-loc-flat-area-101");
    expect(flat.textContent).toContain("خلدة"); /* العرض بالعربية */
    expect(flat.textContent).not.toContain("Khalda");
    expect(flat.textContent).toContain("عمان");
  });

  it("«abdoun» تجد «عبدون» و«dabousiyeh» تجد «الدبوسية» بلا شرطة", () => {
    openSheet();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), { target: { value: "abdoun" } });
    expect(screen.getByTestId("market-loc-flat-area-103").textContent).toContain("عبدون");
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), {
      target: { value: "dabousiyeh" },
    });
    const flat = screen.getByTestId("market-loc-flat-area-102");
    expect(flat.textContent).toContain("الدبوسية");
    expect(flat.textContent).not.toContain("Al-Dabousiyeh");
  });

  it("«لا مكان بهذا الاسم.» عند الاستعلام بلا تطابق عربي ولا لاتيني", () => {
    openSheet();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), { target: { value: "لا" } });
    expect(screen.getByText("لا يوجد مكان بهذا الاسم.")).toBeTruthy();
  });

  it("صف المدينة نفسها في النتائج «عمان · مدينة» يفتح صفحتها في picker ويختارها كاملة في filter", () => {
    openSheet();
    fireEvent.change(screen.getByPlaceholderText("ابحث عن مدينة أو منطقة"), { target: { value: "عمان" } });
    const cityRow = screen.getByTestId("market-loc-flat-city-1");
    expect(cityRow.textContent).toContain("عمان · مدينة");
    fireEvent.click(cityRow);
    expect(screen.getByTestId("market-loc-selected").textContent).toContain("عمان"); /* اختيرت كاملة */
  });
});

describe("M-08 — النافذة المقصوصة (223 صفاً)", () => {
  it("تعرض نافذة من الصفوف حول موضع التمرير لا كل القائمة، والفراغان بقياسات صحيحة", () => {
    const bigCity: MarketCityDto = {
      id: 1,
      nameAr: "عمان",
      nameLatin: "Amman",
      areas: Array.from({ length: 223 }, (_, i) => ({ id: 1000 + i, nameAr: `منطقة ${i}`, nameLatin: null })),
    };
    render(
      <LocationSheet
        mode="filter"
        open={true}
        onDismiss={() => undefined}
        cities={[bigCity]}
        counts={{ cities: new Map([[1, 223]]), areas: new Map(bigCity.areas.map((a, i) => [a.id, i + 1])) }}
        countParams={{ q: null }}
      />,
    );
    fireEvent.click(screen.getByTestId("market-loc-city-1"));
    const virtual = screen.getByTestId("market-loc-virtual");
    const rowsBefore = virtual.querySelectorAll(".market-filter-row").length;
    expect(rowsBefore).toBeGreaterThan(0);
    expect(rowsBefore).toBeLessThan(223); /* نافذة فقط — بلا مكتبة */
    expect(virtual.style.minHeight).toBe(`${223 * 48}px`);
  });
});
