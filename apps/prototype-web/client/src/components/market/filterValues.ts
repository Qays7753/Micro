/**
 * filterValues — سوق Micro (الموجة 2 — أمر docs/market/orders/wave-2.md
 * الخطوة 6): بناء صفوف قيم الفلاتر (§10.3) للأوراق M-05/M-06 والرقائق —
 * تسميات القيم المغلقة من الكتالوج والأعداد من facets (تحسب فوق بقية
 * الفلاتر بلا بعد الورقة نفسها — §10.2)، والقيم الصفرية تُرتب آخر القائمة
 * معطلة (§10.2)، وملخصات المختار للطي («عمان، الزرقاء» أو «الكل»)،
 * وخصائص القسم من مراجعه. تعيين صرف فوق FilterValueRow — بلا حالة.
 */

import { t } from "@/application/market/strings";
import type { BrowseFacetsResponse, BrowseListingsParams, MarketCityDto } from "@/application/market";
import type { FilterValueRow } from "./FilterRows";

/** قيمة خصائص القسم من مراجع الأقسام (§6.3 — القسم المعني فقط). */
export interface CategoryPropertyRef {
  id: number;
  name: string;
  values: { id: number; value: string }[];
}

/** مدخل «منطقتي» في ورقة «يوصّل إلى» (M-05 §3-1). */
export interface MyLocationRef {
  cityId: number | null;
  cityName: string | null;
}

const PAYMENT_IDS = ["cash", "cliq_transfer", "deferred", "checks"] as const;
const PRICE_IDS = ["fixed", "tiered", "from", "contact"] as const;
const CONDITION_IDS = ["new", "used"] as const;
const AVAILABILITY_IDS = ["available", "on_order", "busy"] as const;
const POSTED_IDS = ["24h", "week", "month"] as const;

export const PAYMENT_LABEL: Record<string, string> = {
  cash: t("mk.f.pay.cash"),
  cliq_transfer: t("mk.f.pay.cliq"),
  deferred: t("mk.f.pay.deferred"),
  checks: t("mk.f.pay.checks"),
};
export const PRICE_LABEL: Record<string, string> = {
  fixed: t("mk.f.price.fixed"),
  tiered: t("mk.f.price.tiered"),
  from: t("mk.f.price.from"),
  contact: t("mk.f.price.contact"),
};
export const CONDITION_LABEL: Record<string, string> = {
  new: t("mk.f.cond.new"),
  used: t("mk.f.cond.used"),
};
export const AVAILABILITY_LABEL: Record<string, string> = {
  available: t("mk.f.avail.available"),
  on_order: t("mk.f.avail.on_order"),
  busy: t("mk.f.avail.busy"),
};
export const POSTED_LABEL: Record<string, string> = {
  "24h": t("mk.f.since.24h"),
  week: t("mk.f.since.week"),
  month: t("mk.f.since.month"),
};

/** الصفرية آخر القائمة معطلة (§10.2). */
function zeroLast(rows: FilterValueRow[]): FilterValueRow[] {
  return [...rows.filter(row => row.count !== 0), ...rows.filter(row => row.count === 0)];
}

/** صفوف قيم مغلقة: تسمية الكتالوج والعدد من facets. */
function closedRows(
  ids: readonly string[],
  counts: { id: string; count: number }[] | undefined,
  labels: Record<string, string>,
): FilterValueRow[] {
  const byId = new Map((counts ?? []).map(entry => [entry.id, entry.count]));
  return zeroLast(ids.map(id => ({ key: id, label: labels[id] ?? id, count: byId.get(id) ?? 0 })));
}

export function paymentRows(facets: BrowseFacetsResponse | null): FilterValueRow[] {
  return closedRows(PAYMENT_IDS, facets?.paymentMethods, PAYMENT_LABEL);
}
export function priceRows(facets: BrowseFacetsResponse | null): FilterValueRow[] {
  return closedRows(PRICE_IDS, facets?.priceModes, PRICE_LABEL);
}
export function conditionRows(facets: BrowseFacetsResponse | null): FilterValueRow[] {
  return closedRows(CONDITION_IDS, facets?.conditions, CONDITION_LABEL);
}
export function availabilityRows(facets: BrowseFacetsResponse | null): FilterValueRow[] {
  return closedRows(AVAILABILITY_IDS, facets?.availabilities, AVAILABILITY_LABEL);
}
export function postedWithinRows(facets: BrowseFacetsResponse | null): FilterValueRow[] {
  return closedRows(POSTED_IDS, facets?.postedWithin, POSTED_LABEL);
}

/** صفوف الأقسام الرئيسية (M-04) — الأسماء من شجرة الأقسام. */
export function categoryRows(
  facets: BrowseFacetsResponse | null,
  categoryName: (id: number) => string | null,
  categoryIds: number[],
): FilterValueRow[] {
  const byId = new Map((facets?.categories ?? []).map(entry => [entry.id, entry.count]));
  return zeroLast(
    categoryIds.map(id => ({
      key: String(id),
      label: categoryName(id) ?? String(id),
      count: byId.get(id) ?? 0,
    })),
  );
}

/** صفوف المدن في «يوصّل إلى»/«يخدم في» (M-05 §3) بالأعداد. */
export function deliverCityRows(
  facets: BrowseFacetsResponse | null,
  cities: MarketCityDto[],
): FilterValueRow[] {
  const byId = new Map((facets?.deliverCities ?? []).map(entry => [entry.id, entry.count]));
  return zeroLast(
    cities.map(city => ({ key: String(city.id), label: city.nameAr, count: byId.get(city.id) ?? 0 })),
  );
}

/** صفوف قيم خاصية قسم واحد (M-03 — القسم المعني فقط). */
export function propertyRows(
  property: CategoryPropertyRef,
  facetValues: { id: number; count: number }[] | undefined,
): FilterValueRow[] {
  const byId = new Map((facetValues ?? []).map(entry => [entry.id, entry.count]));
  return zeroLast(
    property.values.map(value => ({
      key: String(value.id),
      label: value.value,
      count: byId.get(value.id) ?? 0,
    })),
  );
}

/** تسمية قيمة مغلقة واحدة (رقائق وسطور ملخص). */
export function closedValueLabel(dimension: string, value: string): string | null {
  const map =
    dimension === "paymentMethods"
      ? PAYMENT_LABEL
      : dimension === "priceModes"
        ? PRICE_LABEL
        : dimension === "conditions"
          ? CONDITION_LABEL
          : dimension === "availabilities"
            ? AVAILABILITY_LABEL
            : dimension === "postedWithin"
              ? POSTED_LABEL
              : null;
  return map === null ? null : (map[value] ?? null);
}

/** ملخص المختار للطي والرقائق: القيم بأسمائها مفصولة «، » أو «الكل». */
export function selectionSummary(
  values: string[],
  dimension: string,
  facetlessLabel: (value: string) => string | null,
): string | null {
  if (values.length === 0) return null;
  return values.map(value => facetlessLabel(value) ?? closedValueLabel(dimension, value) ?? value).join("، ");
}

/** ملخص الموقع المطبق: المدن والمناطق بأسمائها (M-06 صف الموقع). */
export function locationSummaryOf(
  cityIds: number[],
  areaIds: number[],
  cities: MarketCityDto[],
): string | null {
  const cityById = new Map(cities.map(city => [city.id, city.nameAr] as const));
  const areaById = new Map(cities.flatMap(city => city.areas.map(area => [area.id, area.nameAr] as const)));
  const names = [
    ...cityIds.map(id => cityById.get(id) ?? String(id)),
    ...areaIds.map(id => areaById.get(id) ?? String(id)),
  ];
  return names.length > 0 ? names.join("، ") : null;
}

/** بعد الشبكة الذي تدمجه ورقة البعد في معاملات العد. */
export type CountDimension = keyof Pick<
  BrowseListingsParams,
  | "categoryIds"
  | "deliverCityIds"
  | "paymentMethods"
  | "priceModes"
  | "conditions"
  | "availabilities"
  | "postedWithin"
  | "propertyValueIds"
>;

/** معاملات الشبكة كاملة من الفلاتر المطبقة (M-05/M-06 لأزرار العد). */
export function filtersToParams(
  filters: import("@/application/market").AppliedMarketFilters,
): Partial<BrowseListingsParams> {
  return {
    subcategoryId: filters.subcategoryId,
    categoryIds: filters.categoryIds.length > 0 ? filters.categoryIds : null,
    cityIds: filters.cityIds.length > 0 ? filters.cityIds : null,
    areaIds: filters.areaIds.length > 0 ? filters.areaIds : null,
    deliverCityIds: filters.deliverCityIds.length > 0 ? filters.deliverCityIds : null,
    paymentMethods: filters.paymentMethods.length > 0 ? filters.paymentMethods : null,
    priceModes: filters.priceModes.length > 0 ? filters.priceModes : null,
    conditions: filters.conditions.length > 0 ? filters.conditions : null,
    availabilities: filters.availabilities.length > 0 ? filters.availabilities : null,
    postedWithin: filters.postedWithin,
    propertyValueIds: filters.propertyValueIds.length > 0 ? filters.propertyValueIds : null,
    verifiedOnly: filters.verifiedOnly,
    madeInJordan: filters.madeInJordan,
    sort: filters.sort,
    myCity: filters.myCityId,
    myArea: filters.myAreaId,
  };
}
