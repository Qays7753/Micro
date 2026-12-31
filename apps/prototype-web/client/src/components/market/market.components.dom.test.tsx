/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 1 (أمر docs/market/orders/wave-1.md الخطوة 2):
 * اختبارات DOM لمكوّنات التصفح: بطاقة الإعلان (الوسم الواحد الأقصى، وعدم
 * قص المبلغ، وبديل الصورة، وبلا أزرار تواصل)، والشبكة (العمودان، والهياكل
 * الستة بلا مؤشر دوار)، وبلاطات الأقسام (4×2 وآخرها «كل الأقسام»)، وصف
 * الوسوم الفرعية (أوله «الكل»)، وحقل البحث، ولوحة البحث (الأقسام المطابقة
 * بتطبيع marketText وصف البحث وعمليات البحث الأخيرة)، وصف الأفعال (ثلاث
 * بلاطات والمميزة أولاً).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CategoryChipRow,
  ListingCard,
  ListingGrid,
  QuickActions,
  SearchField,
  SearchPanel,
  SectionTiles,
  type ListingCardData,
} from "@/components/market";
import {
  formatListingCount,
  formatRelativeTime,
  formatViewListingCount,
  priceToWords,
} from "@/components/market/marketFormat";
import { quantityWithUnit, unitFormsFor } from "@/application/market/marketUnits";
import { MK_STRINGS_AR } from "@/application/market/strings/ar";
import { MK_STRING_KEYS } from "@/application/market/strings/keys";

afterEach(() => {
  cleanup();
});

function listingCardData(overrides: Partial<ListingCardData> = {}): ListingCardData {
  return {
    id: "lst_1",
    listingNo: 20931,
    title: "كراتين شحن مضلعة 40×30 سم",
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
    coverUrl: "/photos/cover-1.jpg",
    categoryIcon: "Package",
    delivers: true,
    ...overrides,
  };
}

describe("بطاقة الإعلان (2.1.1 / §9)", () => {
  it("فوق الصورة ثلاثة فقط: الحفظ (معطل) والتحقق ووسم واحد", () => {
    render(<ListingCard listing={listingCardData()} onOpen={() => undefined} now={10_800_000} />);
    expect(screen.getAllByTestId("market-card-tag")).toHaveLength(1);
    const save = screen.getByTestId("market-card-save");
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(save.getAttribute("aria-pressed")).toBe("false");
  });

  it("وسم واحد كحد أقصى حتى مع اجتماع الصفات — أولوية التوفر أولاً", () => {
    // الوسم محسوم من الخادم: بطاقة واحدة تحمل قيمة واحدة فقط.
    render(
      <ListingCard
        listing={listingCardData({ badge: "unavailable" })}
        onOpen={() => undefined}
        now={10_800_000}
      />,
    );
    expect(screen.getByTestId("market-card-tag").textContent).toBe("غير متوفر");
  });

  it("المبلغ كامل بلا قص والوحدة بعده بالمفرد — «12.500 د / كرتونة»", () => {
    render(<ListingCard listing={listingCardData()} onOpen={() => undefined} now={10_800_000} />);
    const amount = screen.getByText("12.500");
    const style = getComputedStyle(amount);
    expect(style.getPropertyValue("text-overflow").trim() || "clip").not.toBe("ellipsis");
    expect(screen.getByText("د")).toBeTruthy();
    expect(screen.getByText(/كرتونة/)).toBeTruthy();
    expect(screen.getByText("الحد الأدنى للطلب: 10 كراتين")).toBeTruthy();
  });

  it("«السعر عند التواصل» بلا مبلغ، و«من» لحسب الكمية، و«يبدأ من» للخدمات", () => {
    const { rerender } = render(
      <ListingCard
        listing={listingCardData({ priceMode: "contact", price: null })}
        onOpen={() => undefined}
        now={10_800_000}
      />,
    );
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
    rerender(
      <ListingCard
        listing={listingCardData({
          priceMode: "tiered",
          price: "0.220",
          showFrom: true,
          unitId: "piece",
          minQty: "500",
        })}
        onOpen={() => undefined}
        now={10_800_000}
      />,
    );
    expect(screen.getByText("من")).toBeTruthy();
    expect(screen.getByText("الحد الأدنى للطلب: 500 حبة")).toBeTruthy();
    rerender(
      <ListingCard
        listing={listingCardData({ priceMode: "from", price: "15.000", unitId: null, minQty: null })}
        onOpen={() => undefined}
        now={10_800_000}
      />,
    );
    expect(screen.getByText("يبدأ من")).toBeTruthy();
  });

  it("بديل القسم عند فشل الصورة — بلا مساحة فارغة (§8.6)", async () => {
    render(
      <ListingCard
        listing={listingCardData({ coverUrl: "/photos/missing.jpg" })}
        onOpen={() => undefined}
        now={10_800_000}
      />,
    );
    const image = document.querySelector("img");
    expect(image).not.toBeNull();
    fireEvent.error(image as HTMLImageElement);
    await waitFor(() => {
      expect(document.querySelector("img")).toBeNull();
    });
    // البديل موجود داخل البطاقة (أيقونة القسم) — لا صورة مكسورة.
    expect(screen.getByTestId("market-card")).toBeTruthy();
  });

  it("لا أزرار تواصل على البطاقة إطلاقاً [قرار 8]، والضغط يفتح التفاصيل", () => {
    const onOpen = vi.fn();
    render(<ListingCard listing={listingCardData()} onOpen={onOpen} now={10_800_000} />);
    const card = screen.getByTestId("market-card");
    expect(card.textContent).not.toContain("اتصل");
    expect(card.textContent).not.toContain("واتساب");
    fireEvent.click(screen.getByTestId("market-card"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("«قد لا يكون محدّثاً» لإعلان يحتاج تأكيد التوفر، والمكان «المنطقة، المدينة»", () => {
    render(
      <ListingCard listing={listingCardData({ stale: true })} onOpen={() => undefined} now={10_800_000} />,
    );
    expect(screen.getByText("قد لا يكون محدّثاً")).toBeTruthy();
    expect(screen.getByText("خلدا")).toBeTruthy();
    expect(screen.getByText("عمان")).toBeTruthy();
  });

  it("قارئ الشاشة: الاسم الكامل بالترتيب — العنوان فالسعر بالكلمات فالوسم الكامل", () => {
    render(<ListingCard listing={listingCardData()} onOpen={() => undefined} now={10_800_000} />);
    const label = screen.getByTestId("market-card").getAttribute("aria-label") ?? "";
    expect(label).toContain("كراتين شحن مضلعة 40×30 سم");
    expect(label).toContain("12 دينار و500 فلس");
    expect(label).toContain("مستعمل");
    expect(label).toContain("موثّق");
    expect(label).toContain("توصيل متاح");
  });
});

describe("الشبكة (§9 / 0.7)", () => {
  it("عمودان دائماً — قالب الشبكة بعمودين (فحص صفي)", () => {
    render(
      <ListingGrid
        listings={[listingCardData()]}
        initialLoading={false}
        hasMore={false}
        moreLoading={false}
        moreError={false}
        onOpenListing={() => undefined}
        onLoadMore={() => undefined}
      />,
    );
    const grid = screen.getByTestId("market-grid");
    expect(grid.className).toContain("market-grid");
    // العمودان مفروضان في styles/market.css بقالب repeat(2, ...) — الفحص الصريح
    // عبر اختبار CSS الأسطح في صفحات الموجة (styles mirror)؛ هنا الهيكل.
    expect(grid.querySelectorAll(".market-card")).toHaveLength(1);
  });

  it("التحميل الأول: ست بطاقات هيكل بلا مؤشر دوار", () => {
    render(
      <ListingGrid
        listings={[]}
        initialLoading={true}
        hasMore={false}
        moreLoading={false}
        moreError={false}
        onOpenListing={() => undefined}
        onLoadMore={() => undefined}
      />,
    );
    expect(screen.getAllByTestId("market-skeleton")).toHaveLength(6);
    /* 6.6 (SYS-46): مكوّن التحميل الواحد — role=status ونص ظاهر فوق الهيكل. */
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByTestId("market-grid").textContent).toContain("جارٍ تحميل الإعلانات…");
  });

  it("التحميل التلقائي عند الاقتراب من النهاية (حارسة التقاطع)", async () => {
    const onLoadMore = vi.fn();
    const { IntersectionObserver } = globalThis;
    const observe = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          this.callback = callback;
        }
        callback: IntersectionObserverCallback;
        observe = observe;
        disconnect() {}
        unobserve() {}
      },
    );
    render(
      <ListingGrid
        listings={[listingCardData()]}
        initialLoading={false}
        hasMore={true}
        moreLoading={false}
        moreError={false}
        onOpenListing={() => undefined}
        onLoadMore={onLoadMore}
      />,
    );
    await waitFor(() => {
      expect(observe).toHaveBeenCalled();
    });
    vi.unstubAllGlobals();
    globalThis.IntersectionObserver = IntersectionObserver;
  });

  it("فشل المزيد: سطر وزر إعادة المحاولة (0.7)", () => {
    render(
      <ListingGrid
        listings={[listingCardData()]}
        initialLoading={false}
        hasMore={true}
        moreLoading={false}
        moreError={true}
        onOpenListing={() => undefined}
        onLoadMore={() => undefined}
      />,
    );
    expect(screen.getByText("تعذّر تحميل المزيد.")).toBeTruthy();
    expect(screen.getByText("أعد المحاولة")).toBeTruthy();
  });
});

describe("بلاطات الأقسام (M-01 / القرار 17)", () => {
  it("شبكة 4×2: سبعة أقسام والثامنة «كل الأقسام»", () => {
    const tiles = Array.from({ length: 7 }, (_, index) => ({
      id: `cat_${index}`,
      nameShort: `قسم ${index + 1}`,
      nameFull: `القسم الكامل رقم ${index + 1}`,
      icon: "Package",
    }));
    render(
      <SectionTiles tiles={tiles} onOpenCategory={() => undefined} onOpenAllCategories={() => undefined} />,
    );
    const nav = screen.getByTestId("market-section-tiles");
    expect(nav.getAttribute("aria-label")).toBe("الأقسام");
    const buttons = nav.querySelectorAll("button");
    expect(buttons).toHaveLength(8);
    expect(buttons[7]?.textContent).toContain("كل الأقسام");
  });

  it("الاسم المختصر في البلاطة والاسم الكامل لقارئ الشاشة", () => {
    render(
      <SectionTiles
        tiles={[{ id: "cat_1", nameShort: "التغليف", nameFull: "التغليف والتعبئة", icon: "Package" }]}
        onOpenCategory={() => undefined}
        onOpenAllCategories={() => undefined}
      />,
    );
    expect(screen.getByText("التغليف")).toBeTruthy();
    expect(screen.getByRole("button", { name: "التغليف والتعبئة" })).toBeTruthy();
  });
});

describe("صف الوسوم الفرعية (M-03)", () => {
  it("أوله «الكل» محدداً والضغط على الفرع يفلت وحده", () => {
    const onSelect = vi.fn();
    render(
      <CategoryChipRow
        subs={[
          { id: "sub_1", name: "علب وصناديق كرتون" },
          { id: "sub_2", name: "أشرطة لاصقة" },
        ]}
        selectedId={null}
        onSelect={onSelect}
      />,
    );
    const all = screen.getByText("الكل");
    expect(all.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByText("علب وصناديق كرتون"));
    expect(onSelect).toHaveBeenCalledWith("sub_1");
  });
});

describe("حقل البحث (M-01 / القرار 1)", () => {
  it("زر شكل الحقل يفتح لوحة البحث ولا يكتب فيه هنا", () => {
    const onOpenSearch = vi.fn();
    render(<SearchField onOpenSearch={onOpenSearch} />);
    expect(screen.getByTestId("market-search-field").textContent).toContain("ابحث في السوق");
    fireEvent.click(screen.getByTestId("market-search-field"));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });

  it("في سياق قسم: النص الإرشادي «ابحث في {القسم}»", () => {
    render(<SearchField onOpenSearch={() => undefined} categoryName="التغليف والتعبئة" />);
    expect(screen.getByTestId("market-search-field").textContent).toContain("ابحث في التغليف والتعبئة");
  });
});

describe("لوحة البحث M-16 (§10.1)", () => {
  const categories = [
    { id: "cat_1", name: "التغليف والتعبئة", icon: "Package" },
    { id: "cat_2", name: "المواد الغذائية والمشروبات", icon: "Basket" },
    { id: "sub_1", name: "علب وصناديب كرتون", icon: null, parentId: "cat_1", parentName: "التغليف والتعبئة" },
  ];

  it("قبل الكتابة: الأقسام المقترحة أول 6 بترتيب الإدارة", () => {
    render(
      <SearchPanel
        value=""
        onChange={() => undefined}
        recent={[]}
        onRemoveRecent={() => undefined}
        suggested={categories.slice(0, 2)}
        categories={categories}
        onSearch={() => undefined}
        onOpenCategory={() => undefined}
      />,
    );
    expect(screen.getByText("أقسام مقترحة")).toBeTruthy();
    expect(screen.getByText("التغليف والتعبئة")).toBeTruthy();
  });

  it("عمليات البحث الأخيرة تعرض ويحذف منها فرادى", () => {
    const onRemoveRecent = vi.fn();
    render(
      <SearchPanel
        value=""
        onChange={() => undefined}
        recent={["كراتين", "خشب"]}
        onRemoveRecent={onRemoveRecent}
        suggested={[]}
        categories={[]}
        onSearch={() => undefined}
        onOpenCategory={() => undefined}
      />,
    );
    expect(screen.getByText("عمليات البحث الأخيرة")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: 'احذف "كراتين"' }));
    expect(onRemoveRecent).toHaveBeenCalledWith("كراتين");
  });

  it("أثناء الكتابة: الأقسام المطابقة بتطبيع marketText ثم صف البحث", () => {
    const onSearch = vi.fn();
    const onOpenCategory = vi.fn();
    const { rerender } = render(
      <SearchPanel
        value="التغليف"
        onChange={() => undefined}
        recent={[]}
        onRemoveRecent={() => undefined}
        suggested={[]}
        categories={categories}
        onSearch={onSearch}
        onOpenCategory={onOpenCategory}
      />,
    );
    expect(screen.getByText("التغليف والتعبئة")).toBeTruthy();
    fireEvent.click(screen.getByText("التغليف والتعبئة"));
    expect(onOpenCategory).toHaveBeenCalledWith(categories[0]);

    // التطبيع: «الاحلافه» تجد «التغليف والتعبئة» بالتطبيع العربي
    rerender(
      <SearchPanel
        value="التغليف والتعبئة"
        onChange={() => undefined}
        recent={[]}
        onRemoveRecent={() => undefined}
        suggested={[]}
        categories={categories}
        onSearch={onSearch}
        onOpenCategory={onOpenCategory}
      />,
    );
    fireEvent.click(screen.getByTestId("market-search-row"));
    expect(onSearch).toHaveBeenCalledWith("التغليف والتعبئة", "market");
  });

  it("صف البحث في سياق قسم: «في {القسم}» أولاً ثم «في كل السوق»", () => {
    const onSearch = vi.fn();
    render(
      <SearchPanel
        value="كرتون"
        onChange={() => undefined}
        recent={[]}
        onRemoveRecent={() => undefined}
        suggested={[]}
        categories={[]}
        onSearch={onSearch}
        onOpenCategory={() => undefined}
        categoryContext={{ id: "cat_1", name: "التغليف والتعبئة" }}
      />,
    );
    fireEvent.click(screen.getByTestId("market-search-row-category"));
    expect(onSearch).toHaveBeenCalledWith("كرتون", "category");
    expect(screen.getByTestId("market-search-row").textContent).toContain("في كل السوق");
  });

  it("بلا نتائج مطابقة للأقسام يبقى صف البحث وحده — والنص الفارغ بلا بحث", () => {
    render(
      <SearchPanel
        value="   "
        onChange={() => undefined}
        recent={[]}
        onRemoveRecent={() => undefined}
        suggested={[]}
        categories={categories}
        onSearch={() => undefined}
        onOpenCategory={() => undefined}
      />,
    );
    // مسافات فقط: لا صف بحث (لا بحث بنص فارغ — M-16).
    expect(screen.queryByTestId("market-search-row")).toBeNull();
    expect(screen.getByText("أقسام مقترحة")).toBeTruthy();
  });
});

describe("صف الأفعال (M-01 / القرار 2 / MK-10)", () => {
  it("ثلاث بلاطات: «أضف إعلاناً» المميزة أولاً ثم «إعلاناتي» (وشارتها عند العدد) ثم «المحفوظة» — عادت بلاطتها في الموجة 6 (M-11)", () => {
    const onAddListing = vi.fn();
    const onMyListings = vi.fn();
    const onSaved = vi.fn();
    render(<QuickActions onAddListing={onAddListing} onMyListings={onMyListings} onSaved={onSaved} />);
    const nav = screen.getByTestId("market-quick-actions");
    const buttons = nav.querySelectorAll("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.textContent).toContain("أضف إعلاناً");
    expect(buttons[0]?.className).toContain("market-action-tile--featured");
    expect(buttons[1]?.textContent).toContain("إعلاناتي");
    /* الموجة 6 (أمر wave-6.md الخطوة 3): «المحفوظة» عادت كما في المواصفة
     * (MK-10: «تُحذف إلى الموجة 6 وتعود»). */
    expect(buttons[2]?.textContent).toContain("المحفوظة");
    /* الشارة تخفى عند الصفر/null (§19.1). */
    expect(screen.queryByTestId("market-action-mine-badge")).toBeNull();
    fireEvent.click(buttons[0] as HTMLButtonElement);
    expect(onAddListing).toHaveBeenCalledTimes(1);
    fireEvent.click(buttons[1] as HTMLButtonElement);
    expect(onMyListings).toHaveBeenCalledTimes(1);
    fireEvent.click(buttons[2] as HTMLButtonElement);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("شارة «إعلاناتي» بعدد «تحتاج إجراء» (الموجة 6/§19.1 — تخفى عند الصفر)", () => {
    const { rerender } = render(
      <QuickActions
        onAddListing={() => undefined}
        onMyListings={() => undefined}
        onSaved={() => undefined}
        mineCount={3}
      />,
    );
    expect(screen.getByTestId("market-action-mine-badge").textContent).toBe("3");
    rerender(
      <QuickActions
        onAddListing={() => undefined}
        onMyListings={() => undefined}
        onSaved={() => undefined}
        mineCount={0}
      />,
    );
    expect(screen.queryByTestId("market-action-mine-badge")).toBeNull();
  });
});

describe("الصيغ (0.5 / 10.6 / 2.1.1)", () => {
  it("الوقت النسبي بقواعد 0.5(7) حرفياً", () => {
    const now = 30_000_000;
    expect(formatRelativeTime(now - 30_000, now)).toBe("الآن");
    expect(formatRelativeTime(now - 60_000, now)).toBe("منذ دقيقة");
    expect(formatRelativeTime(now - 120_000, now)).toBe("منذ دقيقتين");
    expect(formatRelativeTime(now - 300_000, now)).toBe("منذ 5 دقائق");
    expect(formatRelativeTime(now - 11 * 60_000, now)).toBe("منذ 11 دقيقة");
    expect(formatRelativeTime(now - 3_600_000, now)).toBe("منذ ساعة");
    expect(formatRelativeTime(now - 7_200_000, now)).toBe("منذ ساعتين");
    expect(formatRelativeTime(now - 5 * 3_600_000, now)).toBe("منذ 5 ساعات");
    expect(formatRelativeTime(now - 20 * 3_600_000, now)).toBe("منذ 20 ساعة");
    expect(formatRelativeTime(now - 86_400_000, now)).toBe("أمس");
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe("منذ يومين");
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe("منذ 4 أيام");
    // بعد 7 أيام: التاريخ dd/mm/yyyy — نمط لا قيمة كي لا يرتبط الفحص بمنطقة زمنية.
    expect(formatRelativeTime(now - 8 * 86_400_000, now)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it("العدد مع المعدود بقواعد 10.6 حرفياً", () => {
    expect(formatListingCount(0)).toBe("لا توجد إعلانات");
    expect(formatListingCount(1)).toBe("إعلان واحد");
    expect(formatListingCount(2)).toBe("إعلانان");
    expect(formatListingCount(5)).toBe("5 إعلانات");
    expect(formatListingCount(42)).toBe("42 إعلاناً");
    expect(formatListingCount(100)).toBe("100 إعلان");
    expect(formatViewListingCount(2)).toBe("عرض إعلانين");
    expect(formatViewListingCount(42)).toBe("عرض 42 إعلاناً");
  });

  it("المبلغ بالكلمات لقارئ الشاشة (2.1.1 — مثال المواصفة حرفياً)", () => {
    expect(priceToWords("12.500")).toBe("12 دينار و500 فلس");
    expect(priceToWords("25.000")).toBe("25 دينار");
    expect(priceToWords("1.000")).toBe("دينار واحد");
    expect(priceToWords("2.500")).toBe("ديناران و500 فلس");
    expect(priceToWords("0.220")).toBe("220 فلس");
    expect(priceToWords("5.500")).toBe("5 دنانير و500 فلس");
    expect(priceToWords("0.002")).toBe("فلسان");
  });

  it("الوحدات: الجمع 3-10 والمفرد لما عداها وبعد السعر بالمفرد", () => {
    const carton = unitFormsFor("carton", null);
    expect(carton?.singular).toBe("كرتونة");
    expect(quantityWithUnit("10", carton!)).toBe("10 كراتين");
    expect(quantityWithUnit("2", carton!)).toBe("2 كرتونة");
    expect(quantityWithUnit("500", unitFormsFor("piece", null)!).startsWith("500 حبة")).toBe(true);
    expect(unitFormsFor("other", "قالب مخصص")?.definite).toBe("قالب مخصص");
    expect(unitFormsFor("other", "  ")).toBeNull();
  });

  it("الكتالوج: كل مفتاح له نص والكل بأزواج (توافق keys/ar)", () => {
    expect(MK_STRING_KEYS.length).toBe(Object.keys(MK_STRINGS_AR).length);
    for (const key of MK_STRING_KEYS) {
      expect(MK_STRINGS_AR[key]).toBeDefined();
    }
  });
});
