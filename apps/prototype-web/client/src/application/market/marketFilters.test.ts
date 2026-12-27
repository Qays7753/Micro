/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوتان 3 و7):
 * حالة الفلاتر المطبقة في رابط الصفحة (§10.2-7) — الرابط وحده الحالة:
 * الفلاتر تُقرأ وتُكتب في URLSearchParams بمفاتيحه القصيرة فتبقى عند
 * الرجوع من التفاصيل وتُمسح عند الخروج من السوق، بلا تخزين على الجهاز
 * إطلاقاً. القيم الرديئة في الرابط تُهمل لا تفجّر الشاشة (الخادم يتحقق —
 * 400 بحقل الخطأ عند الإرسال)، والعدّ لرقاقة «كل الفلاتر · {N}»، والمسح
 * فرادى وكلاً، والتسميات للسطر المطبق.
 */
import { describe, expect, it } from "vitest";
import {
  appliedFilterEntries,
  countAppliedFilters,
  EMPTY_MARKET_FILTERS,
  readMarketFilters,
  removeFilterValue,
  resetAllFilters,
  resetFilterDimension,
  writeMarketFilters,
  type AppliedMarketFilters,
} from "./marketFilters";

const FULL_FILTERS: AppliedMarketFilters = {
  // سوق-30: بلا مورد افتراضياً.
  vendorId: null,
  categoryIds: [10, 30],
  subcategoryId: 11,
  cityIds: [1],
  areaIds: [101, 102],
  deliverCityIds: [2],
  paymentMethods: ["cash", "deferred"],
  priceModes: ["tiered"],
  conditions: ["used"],
  availabilities: ["available", "busy"],
  postedWithin: "week",
  propertyValueIds: [311, 321],
  verifiedOnly: true,
  madeInJordan: true,
  sort: "nearest",
  myCityId: 1,
  myAreaId: 101,
};

describe("حفظ الفلاتر من الرابط (§10.2-7) — الرابط وحده الحالة", () => {
  it("الرجوع من التفاصيل: قراءة الرابط نفسه تعيد الفلاتر نفسها (لا تخزين على الجهاز)", () => {
    const params = new URLSearchParams();
    writeMarketFilters(params, FULL_FILTERS);
    /* رابط صفحة النتائج كما يكتبه التطبيق — نفس الرابط يُقرأ عند العودة
     * من التفاصيل (back) فالفلاتر باقية فيه. */
    const url = `/market/search?${params.toString()}`;
    const reread = readMarketFilters(new URLSearchParams(url.slice(url.indexOf("?") + 1)));
    expect(reread).toEqual(FULL_FILTERS);
    /* لا مفتاح تخزين على الجهاز إطلاقاً — العنصر الوحيد المسموح localStorage
     * في السوق هو سجل عمليات البحث (M-16)، لا الفلاتر. */
  });

  it("الخروج من السوق: رابط بلا فلاتر يعيد الفارغ — والافتراضي «الأحدث»", () => {
    const read = readMarketFilters(new URLSearchParams(""));
    expect(read).toEqual(EMPTY_MARKET_FILTERS);
    expect(read.sort).toBe("newest");
    /* الفلاتر لا تكتب إلا مع وجودها: الفارغ يكتب رابطاً صفراً. */
    const written = writeMarketFilters(new URLSearchParams(), EMPTY_MARKET_FILTERS);
    expect(written.toString()).toBe("");
  });

  it("المفاتيح القصيرة نفسها بأمر الموجة (cat/sub/city/area/deliver/pay/price/cond/avail/since/prop/verified/jordan/sort/my)", () => {
    const params = new URLSearchParams();
    writeMarketFilters(params, FULL_FILTERS);
    expect(params.get("cat")).toBe("10,30");
    expect(params.get("sub")).toBe("11");
    expect(params.get("city")).toBe("1");
    expect(params.get("area")).toBe("101,102");
    expect(params.get("deliver")).toBe("2");
    expect(params.get("pay")).toBe("cash,deferred");
    expect(params.get("price")).toBe("tiered");
    expect(params.get("cond")).toBe("used");
    expect(params.get("avail")).toBe("available,busy");
    expect(params.get("since")).toBe("week");
    expect(params.get("prop")).toBe("311,321");
    expect(params.get("verified")).toBe("1");
    expect(params.get("jordan")).toBe("1");
    expect(params.get("sort")).toBe("nearest");
    expect(params.get("my")).toBe("1,101");
    /* «الأحدث» الافتراضي لا يُكتب (لا sort في الرابط). */
    const newest = writeMarketFilters(new URLSearchParams(), { ...FULL_FILTERS, sort: "newest" });
    expect(newest.get("sort")).toBe(null);
  });
});

describe("قراءة متسامحة — القيم الرديئة تُهمل لا تفجّر الشاشة", () => {
  it("كل مفتاح رديء يُهمل وحده والباقي يُقرأ", () => {
    const params = new URLSearchParams(
      "cat=abc&cat2=&sub=-5&city=1,x&area=0&pay=gold,checks&price=tiered&cond=used" +
        "&avail=busy&since=year&prop=311&verified=x&jordan=true&sort=popular&my=1,2",
    );
    const read = readMarketFilters(params);
    expect(read.categoryIds).toEqual([]); /* cat=abc يُهمل */
    expect(read.subcategoryId).toBe(null); /* -5 ليس موجباً */
    expect(read.cityIds).toEqual([1]); /* الجزء الرديء وحده يُسقط */
    expect(read.areaIds).toEqual([]); /* 0 ليس موجباً */
    expect(read.paymentMethods).toEqual(["checks"]); /* gold خارج الكانون */
    expect(read.priceModes).toEqual(["tiered"]);
    expect(read.conditions).toEqual(["used"]);
    expect(read.availabilities).toEqual(["busy"]);
    expect(read.postedWithin).toBe(null); /* year خارج النوافذ */
    expect(read.propertyValueIds).toEqual([311]);
    expect(read.verifiedOnly).toBe(false); /* x ليست 1/true */
    expect(read.madeInJordan).toBe(true); /* true مقبولة */
    expect(read.sort).toBe("newest"); /* popular خارج الترتيبات */
    expect(read.myCityId).toBe(1);
    expect(read.myAreaId).toBe(2);
  });
});

describe("العد والمسح والتسمية", () => {
  it("عدد الفلاتر المفعّلة لرقاقة «كل الفلاتر · {N}» — بعدٌ واحد لكل فلتر", () => {
    expect(countAppliedFilters(EMPTY_MARKET_FILTERS)).toBe(0);
    expect(countAppliedFilters({ ...EMPTY_MARKET_FILTERS, cityIds: [1], areaIds: [101] })).toBe(1);
    expect(countAppliedFilters({ ...EMPTY_MARKET_FILTERS, categoryIds: [10], subcategoryId: 11 })).toBe(1);
    expect(countAppliedFilters({ ...EMPTY_MARKET_FILTERS, sort: "nearest", myCityId: 1 })).toBe(0);
    expect(countAppliedFilters(FULL_FILTERS)).toBe(11);
  });

  it("مسح بعد كامل يعيد قيمه وتبقى بقية الأبعاد والترتيب و«منطقتي»", () => {
    const clearedLocation = resetFilterDimension(FULL_FILTERS, "location");
    expect(clearedLocation.cityIds).toEqual([]);
    expect(clearedLocation.areaIds).toEqual([]);
    expect(clearedLocation.paymentMethods).toEqual(["cash", "deferred"]);
    expect(clearedLocation.sort).toBe("nearest");
    const clearedAll = resetAllFilters(FULL_FILTERS);
    /* سوق-46 (أمر باقي السوق): «امسح الفلاتر» يبقي القسم والفرع — الفلاتر
     * وحدها تُمسح. */
    expect(clearedAll).toEqual({
      ...EMPTY_MARKET_FILTERS,
      sort: "nearest",
      myCityId: 1,
      myAreaId: 101,
      categoryIds: FULL_FILTERS.categoryIds,
      subcategoryId: FULL_FILTERS.subcategoryId,
    });
  });

  it("إزالة قيمة واحدة (زر «✕» في السطر المطبق) تمسحها وحدها", () => {
    const after = removeFilterValue(FULL_FILTERS, "payment", "cash");
    expect(after.paymentMethods).toEqual(["deferred"]);
    const afterArea = removeFilterValue(FULL_FILTERS, "location", 101);
    expect(afterArea.areaIds).toEqual([102]);
    const afterToggle = removeFilterValue(FULL_FILTERS, "verified", "verified");
    expect(afterToggle.verifiedOnly).toBe(false);
  });

  it("تسميات السطر المطبق: الكانونية من الكتالوج والمعرّفات من المراجع", () => {
    const entries = appliedFilterEntries(FULL_FILTERS, {
      cityName: id => (id === 1 ? "عمان" : null),
      areaName: id => (id === 101 ? "خلدا" : null),
      categoryName: id => (id === 10 ? "التغليف والتعبئة" : null),
      propertyLabel: id => (id === 311 ? "كرتون" : null),
    });
    const labels = entries.map(entry => entry.label);
    expect(labels).toContain("التغليف والتعبئة"); /* cat=10 من المراجع */
    expect(labels).toContain("عمان"); /* المدينة من المراجع */
    expect(labels).toContain("خلدا"); /* المنطقة من المراجع */
    expect(labels).toContain("نقداً"); /* الكانوني من الكتالوج */
    expect(labels).toContain("آجل"); /* deferred من الكتالوج */
    expect(labels).toContain("مستعمل"); /* used */
    expect(labels).toContain("مشغول حالياً"); /* busy — أو قيمة الكتالوج */
    expect(labels).toContain("كرتون"); /* خاصية من المراجع */
    expect(labels).toContain("موثّق فقط");
    /* سوق-39 (أمر باقي السوق): المعرّف بلا اسم معروف لا يعرض رقاقة ولا
     * رقماً خاماً — يبقى مطبقاً و«امسح» يزيله (كان يظهر كما هو). */
    expect(labels).not.toContain("102");
    expect(labels).not.toContain("321");
  });
});
