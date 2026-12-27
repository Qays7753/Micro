/**
 * MarketFilterBar — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6؛ 2.2.3 و§10.3): صف الفلاتر والسطر المطبق وسطر النتائج في M-03
 * وM-04 — أول رقاقة «كل الفلاتر · {N}» تفتح M-06، ثم رقاقة لكل فلتر بترتيب
 * §10.3 (الموقع يفتح M-08، «يوصّل إلى» M-05 بصف «منطقتي» و«غيّر»، وطرق
 * الدفع/التسعير/الحالة/التوفر/وقت النشر/القسم/خصائص القسم أوراق M-05)،
 * والمفتاحان رقاقتا تبديل بلا ورقة تطبقان فوراً (قرار 8). تحته سطر
 * الفلاتر المطبقة بقيمة لكل اختيار و«امسح الكل». وسطر النتائج بعدد
 * aria-live وزر الترتيب (M-07). الأعداد من facets تُطلب مع كل فتح (تحسب
 * فوق بقية الفلاتر — الخادم لا يحتسِب بعد الورقة نفسها). «منطقتي» (3.8):
 * المسجل من الخادم والزائر من رابط الصفحة؛ وسؤاله M-08 بوضع picker.
 */

import { useEffect, useMemo, useState } from "react";
import { t } from "@/application/market/strings";
import {
  appliedFilterEntries,
  countAppliedFilters,
  removeFilterValue,
  resetAllFilters,
  type AppliedMarketFilters,
  type MarketFilterDimension,
  type MarketPostedWithin,
} from "@/application/market";
import {
  browseV2Facets,
  marketCities,
  type BrowseFacetsResponse,
  type BrowseListingsParams,
  type MarketCityDto,
} from "@/application/market";
import { formatListingCount } from "./marketFormat";
import {
  buildChips,
  chipDimension,
  clearDimension,
  sheetCountDimension,
  sheetDimension,
  sheetDimensionOf,
  sheetRows,
  sheetSelected,
  sheetTitle,
  toParams,
  toLocationCounts,
} from "./marketFilterBarShared";
import { AppliedFiltersRow, FilterChips, type FilterChipData } from "./FilterChips";
import { FilterSheet } from "./FilterSheet";
import { AllFiltersSheet } from "./AllFiltersSheet";
import { SortButton } from "./SortSheet";
import { LocationSheet } from "./LocationSheet";
import { useMyLocation } from "./useMyLocation";
import { type CategoryPropertyRef } from "./filterValues";

/** سياق شاشة الاستخدام — M-03 (قسم) أو M-04 (نتائج). */
export interface FilterBarContext {
  /** فلتر القسم (M-04 فقط — §3.9 صف 2). */
  showCategory: boolean;
  /** الحالة وصنع في الأردن — أقسام المنتجات (§3.9). */
  showCondition: boolean;
  showJordan: boolean;
  /** خدمات: «يخدم في» بدل «يوصّل إلى» (§3.9). */
  services: boolean;
  /** خصائص القسم المعني (M-03). */
  properties: CategoryPropertyRef[];
  /** الأقسام الرئيسية بمعرفاتها (M-04) وأسماؤها. */
  categoryIds: number[];
  categoryName: (id: number) => string | null;
  /* ─── سوق-37 (أمر باقي السوق): أعداد الفلاتر تخص السياق — القسم الثابت
   * للصفحة ونص البحث والمورد يُرسلون مع طلبات الأعداد كلها. ─── */
  /** القسم الثابت للصفحة (M-03 — أعداد داخل القسم لا السوق كله). */
  categoryId: number | null;
  /** نص البحث الجاري (M-04 — الأعداد داخل نتائجه). */
  q: string | null;
  /** سوق-30: مورد واحد — أعداده داخل قائمته. */
  vendorId: string | null;
}

export interface MarketFilterBarProps {
  filters: AppliedMarketFilters;
  onFiltersChange: (next: AppliedMarketFilters) => void;
  context: FilterBarContext;
  /** عدد النتائج الحالي لسطر النتائج — null يخفي السطر. */
  total: number | null;
  testId?: string;
}

const CLOSED_SHEET_DIMENSIONS = [
  "deliver",
  "payment",
  "price",
  "condition",
  "availability",
  "postedWithin",
  "category",
] as const;

export function MarketFilterBar({ filters, onFiltersChange, context, total, testId }: MarketFilterBarProps) {
  const [sheet, setSheet] = useState<string | null>(null);
  const [cities, setCities] = useState<MarketCityDto[]>([]);
  const [facets, setFacets] = useState<BrowseFacetsResponse | null>(null);
  const myLoc = useMyLocation(cities);

  useEffect(() => {
    let cancelled = false;
    marketCities()
      .then(result => {
        if (!cancelled) setCities(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  /* أعداد القيم تُطلب مع كل فتح (§10.2) — الخادم يحسب كل بعد فوق بقية
   * الفلاتر بلا بعد الورقة نفسه. */
  useEffect(() => {
    if (sheet === null) return;
    let cancelled = false;
    browseV2Facets(toParams(filters, context))
      .then(result => {
        if (!cancelled) setFacets(result);
      })
      .catch(() => {
        if (!cancelled) setFacets(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sheet, filters, context]);

  /* «منطقتي» الفعّال: المسجل من الخادم، والزائر من رابط الصفحة (MK-13). */
  const myLocation = myLoc.signedIn
    ? myLoc.myLocation
    : filters.myCityId !== null
      ? { cityId: filters.myCityId, areaId: filters.myAreaId }
      : null;
  const myCityName =
    myLocation === null || myLocation.cityId === null
      ? null
      : (cities.find(city => city.id === myLocation.cityId)?.nameAr ?? null);
  const saveMyLocation = (pick: { cityId: number; areaId: number | null }) => {
    void myLoc.save(pick, next => {
      onFiltersChange({ ...filters, myCityId: next.cityId, myAreaId: next.areaId });
    });
  };

  const cityById = new Map(cities.map(city => [city.id, city.nameAr] as const));
  const areaById = new Map(cities.flatMap(city => city.areas.map(area => [area.id, area.nameAr] as const)));
  const propValueById = new Map(
    context.properties.flatMap(property => property.values.map(value => [value.id, value.value] as const)),
  );

  const chips = useMemo(
    () => buildChips(filters, context, cityById, areaById),
    [filters, context, cityById, areaById],
  );
  const appliedEntries = appliedFilterEntries(filters, {
    cityName: id => cityById.get(id) ?? null,
    areaName: id => areaById.get(id) ?? null,
    categoryName: id => context.categoryName(id) ?? null,
    propertyLabel: id => propValueById.get(id) ?? null,
  });
  const facetCounts = useMemo(() => toLocationCounts(facets), [facets]);

  const countBase = (without: MarketFilterDimension): BrowseListingsParams =>
    toParams(clearDimension(filters, without), context);
  const toIds = (values: string[]): number[] =>
    values.map(Number).filter(id => Number.isSafeInteger(id) && id > 0);

  /* سوق-44 (أمر باقي السوق): الورقة الثانية (الموقع أو «منطقتي») تُعرض
   * فوق ورقة مفتوحة — الخلفية تبقى مفتوحة بمسودتها (working لا يُعاد
   * ضبطه إلا عند فتح جديد) والرجوع يعود إليها بكل ما اختاره. */
  const [sheetReturn, setSheetReturn] = useState<string | null>(null);
  const [overlayPatch, setOverlayPatch] = useState<Partial<AppliedMarketFilters> | null>(null);
  const overlayOpen = sheet === "location" || sheet === "picker";
  const openOverlay = (name: "location" | "picker") => {
    setSheetReturn(sheet === null ? null : sheet);
    setSheet(name);
  };
  const closeOverlay = () => {
    setSheet(sheetReturn);
    setSheetReturn(null);
  };
  const openPicker = () => openOverlay("picker");
  /* سوق-44: الورقة الخلفية تعتبر نفسها مفتوحة والثانية فوقها. */
  const sheetOpen = (name: string): boolean => sheet === name || (overlayOpen && sheetReturn === name);

  return (
    <>
      <FilterChips
        chips={chips}
        appliedCount={countAppliedFilters(filters)}
        onChipPress={chip => {
          if (chip.allFilters === true) {
            setSheet("all");
            return;
          }
          if (chip.key === "verified") {
            onFiltersChange({ ...filters, verifiedOnly: !filters.verifiedOnly });
            return;
          }
          if (chip.key === "jordan") {
            onFiltersChange({ ...filters, madeInJordan: !filters.madeInJordan });
            return;
          }
          setSheet(chip.key);
        }}
        onRemoveChip={chip =>
          onFiltersChange(
            /* سوق-43: «✕» على قيمة خاصية واحدة يزيلها وحدها؛ البقية كما
             * كانت تمسح البعد كله. */
            chip.removedValueId !== undefined
              ? {
                  ...filters,
                  propertyValueIds: filters.propertyValueIds.filter(id => id !== chip.removedValueId),
                }
              : clearDimension(filters, chipDimension(chip.key)),
          )
        }
        testId={testId}
      />
      <AppliedFiltersRow
        entries={appliedEntries.map(entry => ({
          key: `${entry.dimension}:${entry.value}`,
          label: entry.label,
        }))}
        onRemove={entry => {
          const separator = entry.key.indexOf(":");
          const dimension = entry.key.slice(0, separator) as MarketFilterDimension;
          const raw = entry.key.slice(separator + 1);
          onFiltersChange(removeFilterValue(filters, dimension, /^\d+$/.test(raw) ? Number(raw) : raw));
        }}
        onClearAll={() => onFiltersChange(resetAllFilters(filters))}
      />
      {total !== null ? (
        <div className="market-results-line">
          <span className="market-results-line__count" aria-live="polite">
            {formatListingCount(total)}
          </span>
          <SortButton
            current={filters.sort}
            myCityName={myCityName}
            cities={cities}
            onSaveMyLocation={saveMyLocation}
            onSortChange={sort => onFiltersChange({ ...filters, sort })}
          />
        </div>
      ) : null}

      {/* M-06 «كل الفلاتر». */}
      <AllFiltersSheet
        open={sheetOpen("all")}
        onDismiss={() => setSheet(null)}
        filters={filters}
        context={{
          showCategory: context.showCategory,
          showCondition: context.showCondition,
          showJordan: context.showJordan,
          services: context.services,
          properties: context.properties,
          facets,
          cities,
          categoryIds: context.categoryIds,
          categoryName: context.categoryName,
          myLocation:
            myLocation === null || myLocation.cityId === null
              ? null
              : { cityId: myLocation.cityId, cityName: myCityName },
        }}
        onApply={next => {
          setSheet(null);
          onFiltersChange(next);
        }}
        onOpenLocation={() => openOverlay("location")}
        onOpenMyLocation={openPicker}
        overlayPatch={overlayPatch}
        countParams={toParams(filters, context)}
        initialCount={total}
      />

      {/* M-05: أبعاد القيم المغلقة + خصائص القسم (ورقة لكل بعد). */}
      <FilterSheet
        open={CLOSED_SHEET_DIMENSIONS.some(name => sheetOpen(name)) || sheet?.startsWith("prop:") === true}
        onDismiss={() => setSheet(null)}
        title={sheetTitle(sheet, context)}
        kind={sheetOpen("postedWithin") ? "single" : "multi"}
        rows={sheetRows(sheet, filters, context, facets, cities)}
        selected={sheetSelected(sheet, filters)}
        countDimension={sheetCountDimension(sheet)}
        myLocation={
          sheetOpen("deliver")
            ? {
                cityId: myLocation === null ? null : myLocation.cityId,
                cityName: myCityName,
                onChange: openPicker,
              }
            : null
        }
        onApply={next => {
          const dimension = sheetDimension(sheet);
          const ids = toIds(next);
          const patch: Partial<AppliedMarketFilters> = {};
          if (dimension === "deliver") patch.deliverCityIds = ids;
          if (dimension === "category") patch.categoryIds = ids;
          if (dimension === "properties") patch.propertyValueIds = ids;
          if (dimension === "payment") patch.paymentMethods = next;
          if (dimension === "price") patch.priceModes = next;
          if (dimension === "condition") patch.conditions = next;
          if (dimension === "availability") patch.availabilities = next;
          if (dimension === "postedWithin")
            patch.postedWithin = (next[0] ?? null) as MarketPostedWithin | null;
          setSheet(null);
          onFiltersChange({ ...filters, ...patch });
        }}
        countParams={countBase(sheetDimensionOf(sheet))}
        initialCount={total}
      />
      {/* M-08 فلتر الموقع (ورقة ثانية فوق M-06 عند فتحها منها). */}
      <LocationSheet
        mode="filter"
        open={sheetOpen("location")}
        onDismiss={closeOverlay}
        cities={cities}
        counts={facetCounts}
        selection={{ cityIds: filters.cityIds, areaIds: filters.areaIds }}
        onApply={selection => {
          /* سوق-44: نتيجة الورقة الثانية تُطبق فوراً وتُدمج في مسودة
           * «كل الفلاتر» إن كانت فوقها، ثم الرجوع إليها. */
          if (sheetReturn === "all") {
            setOverlayPatch({ cityIds: selection.cityIds, areaIds: selection.areaIds });
          }
          setSheet(sheetReturn);
          setSheetReturn(null);
          onFiltersChange({ ...filters, cityIds: selection.cityIds, areaIds: selection.areaIds });
        }}
        countParams={countBase("location")}
        initialCount={total}
      />

      {/* M-08 بوضع picker — سؤال «منطقتي» («غيّر»/الأقرب بلا موقع — 3.8). */}
      <LocationSheet
        mode="picker"
        open={sheetOpen("picker")}
        onDismiss={closeOverlay}
        cities={cities}
        title={t("mk.loc.where_project")}
        onPick={pick => {
          /* سوق-44: «منطقتي» فوق «كل الفلاتر» — الموقع الجديد يُطبق ويُدمج
           * في المسودة ثم الرجوع إليها. */
          if (sheetReturn === "all") {
            setOverlayPatch({ myCityId: pick.cityId, myAreaId: pick.areaId });
          }
          setSheet(sheetReturn);
          setSheetReturn(null);
          saveMyLocation(pick);
        }}
      />
    </>
  );
}
