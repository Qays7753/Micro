/**
 * marketFilterBarShared — سوق Micro — الموجة 2 (أمر
 * docs/market/orders/wave-2.md الخطوة 6): مساعدات صف الفلاتر — أبعاد
 * الرقائق وأوراقها، ومسح الأبعاد، ومعاملات الشبكة من الفلاتر المطبقة،
 * وبناء رقائق الصف بترتيب §10.3، وأعداد الموقع من facets. قسمة الملف
 * الأصلية (MarketFilterBar.tsx) — كل مكوّن تحت 400 nbLOC.
 */

import { t } from "@/application/market/strings";
import type { FilterChipData } from "./FilterChips";
import type { FilterValueRow } from "./FilterRows";
import {
  availabilityRows,
  categoryRows,
  closedValueLabel,
  conditionRows,
  deliverCityRows,
  paymentRows,
  postedWithinRows,
  priceRows,
  propertyRows,
  type CategoryPropertyRef,
} from "./filterValues";
import type {
  AppliedMarketFilters,
  BrowseFacetsResponse,
  BrowseListingsParams,
  MarketCityDto,
  MarketFilterDimension,
  MarketPostedWithin,
} from "@/application/market";
import type { FilterBarContext, MarketFilterBarProps } from "./MarketFilterBar";

export function chipDimension(key: string): MarketFilterDimension {
  switch (key) {
    case "location":
      return "location";
    case "deliver":
      return "deliver";
    case "payment":
      return "payment";
    case "price":
      return "price";
    case "condition":
      return "condition";
    case "availability":
      return "availability";
    case "postedWithin":
      return "postedWithin";
    case "category":
      return "category";
    default:
      return "properties";
  }
}

export function sheetDimension(sheet: string | null): string {
  return sheet === null ? "" : sheet.startsWith("prop:") ? "properties" : sheet;
}

export function sheetDimensionOf(sheet: string | null): MarketFilterDimension {
  return chipDimension(sheetDimension(sheet));
}

export function sheetTitle(sheet: string | null, context: FilterBarContext): string {
  if (sheet === null) return "";
  switch (sheet) {
    case "deliver":
      return context.services ? t("mk.f.name.deliver_services") : t("mk.f.name.deliver");
    case "payment":
      return t("mk.f.name.payment");
    case "price":
      return t("mk.f.name.price");
    case "condition":
      return t("mk.f.name.condition");
    case "availability":
      return t("mk.f.name.availability");
    case "postedWithin":
      return t("mk.f.name.since");
    case "category":
      return t("mk.f.name.category");
    default: {
      const property = context.properties.find(item => `prop:${item.id}` === sheet);
      return property?.name ?? "";
    }
  }
}

export function sheetCountDimension(
  sheet: string | null,
): import("./FilterSheet").FilterSheetProps["countDimension"] {
  switch (sheetDimension(sheet)) {
    case "deliver":
      return "deliverCityIds";
    case "payment":
      return "paymentMethods";
    case "price":
      return "priceModes";
    case "condition":
      return "conditions";
    case "availability":
      return "availabilities";
    case "postedWithin":
      return "postedWithin";
    case "category":
      return "categoryIds";
    default:
      return "propertyValueIds";
  }
}

export function sheetSelected(sheet: string | null, filters: AppliedMarketFilters): string[] {
  switch (sheetDimension(sheet)) {
    case "deliver":
      return filters.deliverCityIds.map(String);
    case "payment":
      return filters.paymentMethods;
    case "price":
      return filters.priceModes;
    case "condition":
      return filters.conditions;
    case "availability":
      return filters.availabilities;
    case "postedWithin":
      return filters.postedWithin === null ? [] : [filters.postedWithin];
    case "category":
      return filters.categoryIds.map(String);
    default:
      return filters.propertyValueIds.map(String);
  }
}

export function sheetRows(
  sheet: string | null,
  filters: AppliedMarketFilters,
  context: FilterBarContext,
  facets: BrowseFacetsResponse | null,
  cities: MarketCityDto[],
): FilterValueRow[] {
  const dimension = sheetDimension(sheet);
  switch (dimension) {
    case "deliver":
      return deliverCityRows(facets, cities);
    case "payment":
      return paymentRows(facets);
    case "price":
      return priceRows(facets);
    case "condition":
      return conditionRows(facets);
    case "availability":
      return availabilityRows(facets);
    case "postedWithin":
      return postedWithinRows(facets);
    case "category":
      return categoryRows(facets, context.categoryName, context.categoryIds);
    default: {
      const property = context.properties.find(item => `prop:${item.id}` === sheet);
      if (property === undefined) return [];
      return propertyRows(property, facets?.propertyValues);
    }
  }
}

export function clearDimension(
  filters: AppliedMarketFilters,
  dimension: MarketFilterDimension,
): AppliedMarketFilters {
  return {
    ...filters,
    categoryIds: dimension === "category" ? [] : filters.categoryIds,
    subcategoryId: dimension === "category" || dimension === "subcategory" ? null : filters.subcategoryId,
    cityIds: dimension === "location" ? [] : filters.cityIds,
    areaIds: dimension === "location" ? [] : filters.areaIds,
    deliverCityIds: dimension === "deliver" ? [] : filters.deliverCityIds,
    paymentMethods: dimension === "payment" ? [] : filters.paymentMethods,
    priceModes: dimension === "price" ? [] : filters.priceModes,
    conditions: dimension === "condition" ? [] : filters.conditions,
    availabilities: dimension === "availability" ? [] : filters.availabilities,
    postedWithin: dimension === "postedWithin" ? null : filters.postedWithin,
    propertyValueIds: dimension === "properties" ? [] : filters.propertyValueIds,
    verifiedOnly: dimension === "verified" ? false : filters.verifiedOnly,
    madeInJordan: dimension === "jordan" ? false : filters.madeInJordan,
  };
}

export function toParams(filters: AppliedMarketFilters, context: FilterBarContext): BrowseListingsParams {
  /* سوق-37: القسم الثابت للصفحة ونص البحث والمورد يرسلون مع كل طلبات
   * الأعداد (الفئات وcountBase وcountParams) فتخص الأعداد سياقها. */
  return {
    categoryId: context.categoryId,
    q: context.q,
    vendorId: context.vendorId ?? filters.vendorId,
    categoryIds: context.showCategory && filters.categoryIds.length > 0 ? filters.categoryIds : null,
    subcategoryId: filters.subcategoryId,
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

export function toLocationCounts(
  facets: BrowseFacetsResponse | null,
): { cities: Map<number, number>; areas: Map<number, number> } | null {
  if (facets === null) return null;
  return {
    cities: new Map(facets.cities.map(entry => [entry.id, entry.count])),
    areas: new Map(facets.areas.map(entry => [entry.id, entry.count])),
  };
}

export function buildChips(
  filters: AppliedMarketFilters,
  context: FilterBarContext,
  cityById: Map<number, string>,
  areaById: Map<number, string>,
): FilterChipData[] {
  const deliverLabel = context.services ? t("mk.f.name.deliver_services") : t("mk.f.name.deliver");
  const chips: FilterChipData[] = [
    { key: "all", label: t("mk.f.all"), allFilters: true },
    {
      key: "location",
      label: t("mk.f.name.location"),
      applied:
        filters.cityIds.length === 1 && filters.areaIds.length === 0
          ? (cityById.get(filters.cityIds[0]!) ?? null)
          : filters.cityIds.length === 0 && filters.areaIds.length === 1
            ? (areaById.get(filters.areaIds[0]!) ?? null)
            : null,
      appliedCount: filters.cityIds.length + filters.areaIds.length,
    },
    {
      key: "deliver",
      label: deliverLabel,
      applied:
        filters.deliverCityIds.length === 1 ? (cityById.get(filters.deliverCityIds[0]!) ?? null) : null,
      appliedCount: filters.deliverCityIds.length,
    },
    {
      key: "payment",
      label: t("mk.f.name.payment"),
      applied:
        filters.paymentMethods.length === 1 ? (paymentLabel(filters.paymentMethods[0]!) ?? null) : null,
      appliedCount: filters.paymentMethods.length,
    },
    { key: "verified", label: t("mk.fq.verified"), toggle: true, appliedCount: filters.verifiedOnly ? 1 : 0 },
    {
      key: "postedWithin",
      label: t("mk.f.name.since"),
      applied: filters.postedWithin === null ? null : (postedLabel(filters.postedWithin) ?? null),
      appliedCount: filters.postedWithin === null ? 0 : 1,
    },
  ];
  const rest: FilterChipData[] = [];
  if (context.showCategory)
    rest.push({ key: "category", label: t("mk.f.name.category"), appliedCount: filters.categoryIds.length });
  rest.push({ key: "price", label: t("mk.f.name.price"), appliedCount: filters.priceModes.length });
  if (context.showCondition)
    rest.push({ key: "condition", label: t("mk.f.name.condition"), appliedCount: filters.conditions.length });
  rest.push({
    key: "availability",
    label: t("mk.f.name.availability"),
    appliedCount: filters.availabilities.length,
  });
  const appliedProps = filters.propertyValueIds;
  for (const property of context.properties) {
    const selectedValues = property.values.filter(value => appliedProps.includes(value.id));
    rest.push({
      key: `prop:${property.id}`,
      label: property.name,
      applied: selectedValues.length === 1 ? selectedValues[0]!.value : null,
      appliedCount: selectedValues.length,
      /* سوق-43: معرّف القيمة الواحدة — «✕» يزيلها وحدها لا البعد كله. */
      removedValueId: selectedValues.length === 1 ? selectedValues[0]!.id : undefined,
    });
  }
  if (context.showJordan)
    rest.push({
      key: "jordan",
      label: t("mk.card.tag_made_in_jordan"),
      toggle: true,
      appliedCount: filters.madeInJordan ? 1 : 0,
    });
  return [...chips, ...rest];
}

function paymentLabel(value: string): string | null {
  const labels: Record<string, string> = {
    cash: t("mk.f.pay.cash"),
    cliq_transfer: t("mk.f.pay.cliq"),
    deferred: t("mk.f.pay.deferred"),
    checks: t("mk.f.pay.checks"),
  };
  return labels[value] ?? null;
}

function postedLabel(value: string): string | null {
  const labels: Record<string, string> = {
    "24h": t("mk.f.since.24h"),
    week: t("mk.f.since.week"),
    month: t("mk.f.since.month"),
  };
  return labels[value] ?? null;
}
