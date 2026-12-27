/**
 * Market applied-filter state (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوة 3): نوع الفلاتر المطبقة وقراءتها
 * وكتابتها في URLSearchParams بمفاتيح الربط القصيرة (cat, sub, city, area,
 * deliver, pay, price, cond, avail, since, prop, verified, jordan, sort, my)،
 * وعدّها لرقاقة «كل الفلاتر · {N}»، وتسمية قيمها للسطر المطبق، ومسحها
 * فرادى وكلاً (أسماء الأفعال من الكتالوج في المكوّنات — هنا القيم والعدد).
 *
 * حفظ الفلاتر من الرابط (§10.2-7): تبقى عند الرجوع من التفاصيل وتُمسح عند
 * الخروج من السوق — لا تخزين على الجهاز إطلاقاً (الرابط وحده الحالة).
 * كل قيمة تُرسل للخادم حيث يُتحقق منها (400 بالحقل) — هنا التسامح: قيمة
 * رديئة في الرابط تُهمل لا تفجّر الشاشة (الرابط من صنع العميل نفسه).
 */

import { t, type MkStringKey, tf } from "./strings";

/** الترتيب (§10.4) — الأحدث افتراضي؛ الأقرب يحتاج «منطقتي»؛ الأكثر تواصلاً. */
export type MarketSort = "newest" | "nearest" | "most_contacted";

/** وقت النشر (اختيار واحد — نافذة تراكمية). */
export type MarketPostedWithin = "24h" | "week" | "month";

/** الفلاتر المطبقة كاملة كما تُقرأ وتُكتب في رابط الصفحة. */
export interface AppliedMarketFilters {
  /** الأقسام الرئيسية (فلتر M-04 — متعدد). */
  categoryIds: number[];
  /** القسم الفرعي (M-03 — اختيار واحد من صف الوسوم). */
  subcategoryId: number | null;
  /** مدن كاملة (كل مناطقها) — بعد الموقع «أو» مع المناطق. */
  cityIds: number[];
  areaIds: number[];
  deliverCityIds: number[];
  paymentMethods: string[];
  priceModes: string[];
  conditions: string[];
  availabilities: string[];
  postedWithin: MarketPostedWithin | null;
  propertyValueIds: number[];
  verifiedOnly: boolean;
  madeInJordan: boolean;
  sort: MarketSort;
  /** «منطقتي» للزائر في الرابط (للمسجل في الخادم — MK-13). */
  myCityId: number | null;
  myAreaId: number | null;
  /** سوق-30 (أمر market-part1): معرّف مورد نصي من الرابط (?vendor=). */
  vendorId: string | null;
}

export const EMPTY_MARKET_FILTERS: AppliedMarketFilters = {
  categoryIds: [],
  subcategoryId: null,
  cityIds: [],
  areaIds: [],
  deliverCityIds: [],
  paymentMethods: [],
  priceModes: [],
  conditions: [],
  availabilities: [],
  postedWithin: null,
  propertyValueIds: [],
  verifiedOnly: false,
  madeInJordan: false,
  sort: "newest",
  myCityId: null,
  myAreaId: null,
  vendorId: null,
};

const CLOSED_PAYMENT = ["cash", "cliq_transfer", "deferred", "checks"] as const;
const CLOSED_PRICE = ["fixed", "tiered", "from", "contact"] as const;
const CLOSED_CONDITION = ["new", "used"] as const;
const CLOSED_AVAILABILITY = ["available", "on_order", "busy"] as const;
const CLOSED_POSTED: readonly MarketPostedWithin[] = ["24h", "week", "month"];
const CLOSED_SORT: readonly MarketSort[] = ["newest", "nearest", "most_contacted"];

const intList = (raw: string | null): number[] => {
  if (raw === null) return [];
  const parts = raw
    .split(",")
    .map(part => part.trim())
    .filter(part => /^\d{1,10}$/.test(part));
  return parts.map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
};

const closedList = (raw: string | null, allowed: readonly string[]): string[] => {
  if (raw === null) return [];
  const parts = raw
    .split(",")
    .map(part => part.trim())
    .filter(part => part !== "");
  return parts.filter(part => allowed.includes(part));
};

const singleInt = (raw: string | null): number | null => {
  if (raw === null || !/^\d{1,10}$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};

const flag = (raw: string | null): boolean => raw === "1" || raw === "true";

/** يقرأ الفلاتر من معاملات الرابط — القيم الرديئة تُهمل (الخادم يتحقق). */
export function readMarketFilters(params: URLSearchParams): AppliedMarketFilters {
  const sortRaw = params.get("sort");
  const myParts = intList(params.get("my"));
  return {
    categoryIds: intList(params.get("cat")),
    subcategoryId: singleInt(params.get("sub")),
    cityIds: intList(params.get("city")),
    areaIds: intList(params.get("area")),
    deliverCityIds: intList(params.get("deliver")),
    paymentMethods: closedList(params.get("pay"), CLOSED_PAYMENT),
    priceModes: closedList(params.get("price"), CLOSED_PRICE),
    conditions: closedList(params.get("cond"), CLOSED_CONDITION),
    availabilities: closedList(params.get("avail"), CLOSED_AVAILABILITY),
    postedWithin: (CLOSED_POSTED as readonly string[]).includes(params.get("since") ?? "")
      ? (params.get("since") as MarketPostedWithin)
      : null,
    propertyValueIds: intList(params.get("prop")),
    verifiedOnly: flag(params.get("verified")),
    madeInJordan: flag(params.get("jordan")),
    sort: (CLOSED_SORT as readonly string[]).includes(sortRaw ?? "newest")
      ? ((sortRaw ?? "newest") as MarketSort)
      : "newest",
    myCityId: myParts.length > 0 ? myParts[0]! : null,
    myAreaId: myParts.length > 1 ? myParts[1]! : null,
    vendorId: params.get("vendor"),
  };
}

const writeIntList = (params: URLSearchParams, key: string, values: number[]): void => {
  if (values.length > 0) params.set(key, values.join(","));
  else params.delete(key);
};

const writeTextList = (params: URLSearchParams, key: string, values: string[]): void => {
  if (values.length > 0) params.set(key, values.join(","));
  else params.delete(key);
};

/** يكتب الفلاتر كلها في معاملات الرابط (يحذف الفارغ) — الرابط وحده الحالة. */
export function writeMarketFilters(params: URLSearchParams, filters: AppliedMarketFilters): URLSearchParams {
  writeIntList(params, "cat", filters.categoryIds);
  if (filters.subcategoryId !== null) params.set("sub", String(filters.subcategoryId));
  else params.delete("sub");
  writeIntList(params, "city", filters.cityIds);
  writeIntList(params, "area", filters.areaIds);
  writeIntList(params, "deliver", filters.deliverCityIds);
  writeTextList(params, "pay", filters.paymentMethods);
  writeTextList(params, "price", filters.priceModes);
  writeTextList(params, "cond", filters.conditions);
  writeTextList(params, "avail", filters.availabilities);
  if (filters.postedWithin !== null) params.set("since", filters.postedWithin);
  else params.delete("since");
  writeIntList(params, "prop", filters.propertyValueIds);
  if (filters.verifiedOnly) params.set("verified", "1");
  else params.delete("verified");
  if (filters.madeInJordan) params.set("jordan", "1");
  else params.delete("jordan");
  if (filters.sort !== "newest") params.set("sort", filters.sort);
  else params.delete("sort");
  if (filters.myCityId !== null) {
    params.set("my", [filters.myCityId, filters.myAreaId].filter(id => id !== null).join(","));
  } else {
    params.delete("my");
  }
  if (filters.vendorId !== null) params.set("vendor", String(filters.vendorId));
  else params.delete("vendor");
  return params;
}

/** أبعاد الفلترة (بلا الترتيب و«منطقتي» — ليسا فلترين). */
export type MarketFilterDimension =
  | "category"
  | "subcategory"
  | "location"
  | "deliver"
  | "payment"
  | "price"
  | "condition"
  | "availability"
  | "postedWithin"
  | "properties"
  | "verified"
  | "jordan";

/** عدد الفلاتر المفعّلة لرقاقة «كل الفلاتر · {N}» — بعد لكل فلتر مطبق. */
export function countAppliedFilters(filters: AppliedMarketFilters): number {
  let count = 0;
  if (filters.categoryIds.length > 0 || filters.subcategoryId !== null) count += 1;
  if (filters.cityIds.length > 0 || filters.areaIds.length > 0) count += 1;
  if (filters.deliverCityIds.length > 0) count += 1;
  if (filters.paymentMethods.length > 0) count += 1;
  if (filters.priceModes.length > 0) count += 1;
  if (filters.conditions.length > 0) count += 1;
  if (filters.availabilities.length > 0) count += 1;
  if (filters.postedWithin !== null) count += 1;
  if (filters.propertyValueIds.length > 0) count += 1;
  if (filters.verifiedOnly) count += 1;
  if (filters.madeInJordan) count += 1;
  return count;
}

/** يمسح بعداً كاملاً (القيم والفارق) — للفتح الجديد والفتح المتكرر. */
export function resetFilterDimension(
  filters: AppliedMarketFilters,
  dimension: MarketFilterDimension,
): AppliedMarketFilters {
  const next = {
    ...filters,
    categoryIds: [...filters.categoryIds],
    cityIds: [...filters.cityIds],
    areaIds: [...filters.areaIds],
    deliverCityIds: [...filters.deliverCityIds],
    paymentMethods: [...filters.paymentMethods],
    priceModes: [...filters.priceModes],
    conditions: [...filters.conditions],
    availabilities: [...filters.availabilities],
    propertyValueIds: [...filters.propertyValueIds],
  };
  switch (dimension) {
    case "category":
      next.categoryIds = [];
      next.subcategoryId = null;
      break;
    case "subcategory":
      next.subcategoryId = null;
      break;
    case "location":
      next.cityIds = [];
      next.areaIds = [];
      break;
    case "deliver":
      next.deliverCityIds = [];
      break;
    case "payment":
      next.paymentMethods = [];
      break;
    case "price":
      next.priceModes = [];
      break;
    case "condition":
      next.conditions = [];
      break;
    case "availability":
      next.availabilities = [];
      break;
    case "postedWithin":
      next.postedWithin = null;
      break;
    case "properties":
      next.propertyValueIds = [];
      break;
    case "verified":
      next.verifiedOnly = false;
      break;
    case "jordan":
      next.madeInJordan = false;
      break;
  }
  return next;
}

/** يمسح كل الفلاتر (سوق-46: الترتيب و«منطقتي» والقسم والفرع يبقون —
 * «امسح الفلاتر» يمسح الفلاتر وحدها؛ القسم والفرع سياق الصفحة ونص البحث
 * حالة الرابط خارج الفلاتر أصلاً). */
export function resetAllFilters(filters: AppliedMarketFilters): AppliedMarketFilters {
  return {
    ...EMPTY_MARKET_FILTERS,
    sort: filters.sort,
    myCityId: filters.myCityId,
    myAreaId: filters.myAreaId,
    categoryIds: filters.categoryIds,
    subcategoryId: filters.subcategoryId,
  };
}

/** نص «أزل "{الفلتر}" لترى {N}» — سوق-46: العدد والمعدود بصيغه الصحيحة. */
export function removeToSeeLabel(dimension: MarketFilterDimension, count: number): string {
  const labels: Record<MarketFilterDimension, Parameters<typeof t>[0]> = {
    category: "mk.f.name.category",
    subcategory: "mk.f.name.category",
    location: "mk.f.name.location",
    deliver: "mk.f.name.deliver",
    payment: "mk.f.name.payment",
    price: "mk.f.name.price",
    condition: "mk.f.name.condition",
    availability: "mk.f.name.availability",
    postedWithin: "mk.f.name.since",
    properties: "mk.f.name.properties",
    verified: "mk.fq.verified",
    jordan: "mk.card.tag_made_in_jordan",
  };
  const الفلتر = t(labels[dimension]);
  if (count === 1) return tf("mk.empty.remove_one", { الفلتر });
  if (count === 2) return tf("mk.empty.remove_two", { الفلتر });
  if (count >= 3 && count <= 10) return tf("mk.empty.remove_few", { الفلتر, N: String(count) });
  return tf("mk.empty.remove_many", { الفلتر, N: String(count) });
}

/** يمسح قيمة واحدة من بعد (زر «✕» في السطر المطبق) — يرجع نسخة جديدة. */
export function removeFilterValue(
  filters: AppliedMarketFilters,
  dimension: MarketFilterDimension,
  value: string | number,
): AppliedMarketFilters {
  const next = {
    ...filters,
    categoryIds: [...filters.categoryIds],
    cityIds: [...filters.cityIds],
    areaIds: [...filters.areaIds],
    deliverCityIds: [...filters.deliverCityIds],
    paymentMethods: [...filters.paymentMethods],
    priceModes: [...filters.priceModes],
    conditions: [...filters.conditions],
    availabilities: [...filters.availabilities],
    propertyValueIds: [...filters.propertyValueIds],
  };
  switch (dimension) {
    case "category":
      if (typeof value === "number") next.categoryIds = next.categoryIds.filter(id => id !== value);
      break;
    case "subcategory":
      next.subcategoryId = null;
      break;
    case "location":
      next.cityIds = typeof value === "number" ? next.cityIds.filter(id => id !== value) : next.cityIds;
      next.areaIds = typeof value === "number" ? next.areaIds.filter(id => id !== value) : next.areaIds;
      break;
    case "deliver":
      if (typeof value === "number") next.deliverCityIds = next.deliverCityIds.filter(id => id !== value);
      break;
    case "payment":
      next.paymentMethods = next.paymentMethods.filter(id => id !== value);
      break;
    case "price":
      next.priceModes = next.priceModes.filter(id => id !== value);
      break;
    case "condition":
      next.conditions = next.conditions.filter(id => id !== value);
      break;
    case "availability":
      next.availabilities = next.availabilities.filter(id => id !== value);
      break;
    case "postedWithin":
      next.postedWithin = null;
      break;
    case "properties":
      if (typeof value === "number") next.propertyValueIds = next.propertyValueIds.filter(id => id !== value);
      break;
    case "verified":
      next.verifiedOnly = false;
      break;
    case "jordan":
      next.madeInJordan = false;
      break;
  }
  return next;
}

/** مدخل سطر الفلاتر المطبقة (§10.2-4): قيمة مطبقة واحدة بتسميتها. */
export interface AppliedFilterEntry {
  dimension: MarketFilterDimension;
  value: string | number;
  label: string;
}

/** أسماء المراجع لتحويل المعرفات إلى أسماء (من الخادم — ref-cities/categories). */
export interface MarketFilterRefs {
  cityName: (id: number) => string | null;
  areaName: (id: number) => string | null;
  categoryName: (id: number) => string | null;
  propertyLabel: (id: number) => string | null;
}

const PAYMENT_LABEL: Record<string, MkStringKey> = {
  cash: "mk.f.pay.cash",
  cliq_transfer: "mk.f.pay.cliq",
  deferred: "mk.f.pay.deferred",
  checks: "mk.f.pay.checks",
};
const PRICE_LABEL: Record<string, MkStringKey> = {
  fixed: "mk.f.price.fixed",
  tiered: "mk.f.price.tiered",
  from: "mk.f.price.from",
  contact: "mk.f.price.contact",
};
const CONDITION_LABEL: Record<string, MkStringKey> = {
  new: "mk.f.cond.new",
  used: "mk.f.cond.used",
};
const AVAILABILITY_LABEL: Record<string, MkStringKey> = {
  available: "mk.f.avail.available",
  on_order: "mk.f.avail.on_order",
  busy: "mk.f.avail.busy",
};
const POSTED_LABEL: Record<string, MkStringKey> = {
  "24h": "mk.f.since.24h",
  week: "mk.f.since.week",
  month: "mk.f.since.month",
};

/** يسمّي القيم المطبقة كلها لسطر الفلاتر المطبقة — الأسماء من المراجع
 * والقيم المغلقة من الكتالوج. سوق-39 (أمر باقي السوق): ممنوع عرض معرّف
 * للمستخدم أبداً — القيمة بلا اسم معروف (لم يصل الاسم بعد) لا تظهر رقاقة
 * ولا رقماً، وتبقى مطبقة و«امسح» يزيلها. */
export function appliedFilterEntries(
  filters: AppliedMarketFilters,
  refs: MarketFilterRefs,
): AppliedFilterEntry[] {
  const entries: AppliedFilterEntry[] = [];
  const pushNamed = (
    dimension: AppliedFilterEntry["dimension"],
    value: string | number,
    label: string | null,
  ) => {
    if (label !== null) entries.push({ dimension, value, label });
  };
  for (const id of filters.categoryIds) {
    pushNamed("category", id, refs.categoryName(id));
  }
  if (filters.subcategoryId !== null) {
    pushNamed("subcategory", filters.subcategoryId, refs.categoryName(filters.subcategoryId));
  }
  for (const id of filters.cityIds) {
    pushNamed("location", id, refs.cityName(id));
  }
  for (const id of filters.areaIds) {
    pushNamed("location", id, refs.areaName(id));
  }
  for (const id of filters.deliverCityIds) {
    pushNamed("deliver", id, refs.cityName(id));
  }
  for (const id of filters.paymentMethods) {
    pushNamed("payment", id, PAYMENT_LABEL[id] === undefined ? null : t(PAYMENT_LABEL[id]));
  }
  for (const id of filters.priceModes) {
    pushNamed("price", id, PRICE_LABEL[id] === undefined ? null : t(PRICE_LABEL[id]));
  }
  for (const id of filters.conditions) {
    pushNamed("condition", id, CONDITION_LABEL[id] === undefined ? null : t(CONDITION_LABEL[id]));
  }
  for (const id of filters.availabilities) {
    pushNamed("availability", id, AVAILABILITY_LABEL[id] === undefined ? null : t(AVAILABILITY_LABEL[id]));
  }
  if (filters.postedWithin !== null) {
    pushNamed(
      "postedWithin",
      filters.postedWithin,
      POSTED_LABEL[filters.postedWithin] === undefined ? null : t(POSTED_LABEL[filters.postedWithin]),
    );
  }
  for (const id of filters.propertyValueIds) {
    pushNamed("properties", id, refs.propertyLabel(id));
  }
  if (filters.verifiedOnly) {
    entries.push({ dimension: "verified", value: "verified", label: t("mk.f.verified_only") });
  }
  if (filters.madeInJordan) {
    entries.push({ dimension: "jordan", value: "jordan", label: t("mk.card.tag_made_in_jordan") });
  }
  return entries;
}
