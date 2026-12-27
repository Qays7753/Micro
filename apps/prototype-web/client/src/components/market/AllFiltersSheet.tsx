/**
 * AllFiltersSheet — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6؛ المواصفة M-06): «كل الفلاتر» — الرأس «كل الفلاتر» و«✕»، ثم
 * «الترتيب» بعنوان وبالخيارات الثلاثة (3.10)، ثم لكل فلتر Disclosure
 * بعنوانه وتحته ملخص المختار («عمان، الزرقاء») أو «الكل» وداخله صفوف M-05
 * نفسها (أول 6 ثم «عرض الكل ({N})»)، والموقع صف بلا طي يفتح M-08 فوقها،
 * والمفتاحان ToggleRow (موثّق فقط/صنع في الأردن — أقسام المنتجات)، وشريط
 * «امسح الكل» و«عرض {N} إعلاناً» بسلوك M-05، والإغلاق بلا ضغط الزر لا
 * يطبق شيئاً.
 */

import { useEffect, useRef, useState } from "react";
import { t, tf } from "@/application/market/strings";
import {
  BrowseFacetsResponse,
  BrowseListingsParams,
  MarketCityDto,
  MarketPostedWithin,
  MarketSort,
  countAppliedFilters,
  type AppliedMarketFilters,
} from "@/application/market";
import { formatViewListingCount } from "./marketFormat";
import { MarketSheet } from "./MarketSheet";
import { useDeferredListingCount } from "./useDeferredListingCount";
import { ToggleRow, type FilterValueRow } from "./FilterRows";
import { DeliverMyRow, DisclosureRow, SortRadioGroup, ValueRows } from "./AllFiltersParts";
import {
  filtersToParams,
  availabilityRows,
  categoryRows,
  closedValueLabel,
  conditionRows,
  deliverCityRows,
  locationSummaryOf,
  paymentRows,
  postedWithinRows,
  priceRows,
  propertyRows,
  type CategoryPropertyRef,
  type MyLocationRef,
} from "./filterValues";

const PREVIEW_VALUES = 6;

/** سياق الأبعاد الظاهرة في هذه الشاشة (M-03/M-04 بحسب نوع القسم). */
export interface AllFiltersContext {
  /** فلتر القسم (M-04 فقط). */
  showCategory: boolean;
  /** الحالة وصنع في الأردن — أقسام المنتجات (§3.9). */
  showCondition: boolean;
  showJordan: boolean;
  /** خدمات: «يخدم في» بدل «يوصّل إلى» (§3.9). */
  services: boolean;
  /** خصائص القسم (M-03 — القسم المعني فقط). */
  properties: CategoryPropertyRef[];
  facets: BrowseFacetsResponse | null;
  cities: MarketCityDto[];
  /** الأقسام الرئيسية بمعرفاتها (M-04). */
  categoryIds: number[];
  categoryName: (id: number) => string | null;
  myLocation: MyLocationRef | null;
}

export interface AllFiltersSheetProps {
  open: boolean;
  onDismiss: () => void;
  filters: AppliedMarketFilters;
  context: AllFiltersContext;
  onApply: (next: AppliedMarketFilters) => void;
  /** صف الموقع يفتح M-08 ورقة ثانية فوق هذه. */
  onOpenLocation: () => void;
  /** «غيّر» بجانب «منطقتي» (M-05 §3) — يفتح M-08 بوضع picker. */
  onOpenMyLocation: () => void;
  countParams: BrowseListingsParams | null;
  initialCount: number | null;
  /* سوق-44 (أمر باقي السوق): رقعة نتيجة الورقة الثانية فوق هذه (الموقع
   * أو «منطقتي») تُدمج في مسودة العمل — المسودة لا تضيع بفتحها. */
  overlayPatch?: Partial<AppliedMarketFilters> | null;
}

export function AllFiltersSheet({
  open,
  onDismiss,
  filters,
  context,
  onApply,
  onOpenLocation,
  onOpenMyLocation,
  countParams,
  initialCount,
  overlayPatch = null,
}: AllFiltersSheetProps) {
  const [working, setWorking] = useState<AppliedMarketFilters>(filters);
  const openedRef = useRef(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const resetWork = () => setWorking(filtersRef.current);
  useEffect(() => {
    if (open && !openedRef.current) resetWork();
    openedRef.current = open;
  }, [open]);
  /* سوق-44: نتيجة الورقة الثانية تُدمج في المسودة — كائن جديد لكل نتيجة
   * فلا تُطبق الرقعة نفسها مرتين. */
  const overlayPatchRef = useRef<Partial<AppliedMarketFilters> | null>(overlayPatch);
  useEffect(() => {
    if (overlayPatch === null || overlayPatch === overlayPatchRef.current) return;
    overlayPatchRef.current = overlayPatch;
    setWorking(current => ({ ...current, ...overlayPatch }));
  }, [overlayPatch]);

  /* العد المتأخر فوق معاملات الأب مع نسخة العمل كلها (M-05 بسلوكه).
   * سوق-2 (المرحلة 1-ب): null حين الورقة مغلقة — لا طلبات عد خلف ورقة
   * مغلق أصلاً، والحلقة القديمة كانت تعمل حتى والمغلقة. */
  const deferred = useDeferredListingCount(
    open && countParams !== null ? { ...countParams, ...filtersToParams(working) } : null,
    initialCount,
  );
  const applyLabel =
    deferred.failed || deferred.count === null
      ? t("mk.f.view_results")
      : formatViewListingCount(deferred.count);
  const applyDisabled = deferred.count === 0 && !deferred.failed;

  const toggleIn = (dimension: keyof AppliedMarketFilters, value: string) => {
    setWorking(current => {
      const list = [...(current[dimension] as string[])];
      const next = list.includes(value) ? list.filter(item => item !== value) : [...list, value];
      return { ...current, [dimension]: next } as AppliedMarketFilters;
    });
  };

  const rowsFor = (dimension: string): FilterValueRow[] => {
    switch (dimension) {
      case "paymentMethods":
        return paymentRows(context.facets);
      case "priceModes":
        return priceRows(context.facets);
      case "conditions":
        return conditionRows(context.facets);
      case "availabilities":
        return availabilityRows(context.facets);
      case "postedWithin":
        return postedWithinRows(context.facets);
      default:
        return [];
    }
  };

  const myRow = deliverMyRow(context, working);
  const deliverLabel = context.services ? t("mk.f.name.deliver_services") : t("mk.f.name.deliver");

  return (
    <MarketSheet
      title={t("mk.f.all")}
      open={open}
      onDismiss={() => {
        resetWork();
        onDismiss();
      }}
      testId="market-all-filters-sheet"
    >
      <div className="market-filter-sheet__list" data-testid="market-all-filters-body">
        {/* الترتيب أولاً (M-06 §2) — اختيار واحد يطبق مع الزر. */}
        <p className="market-loc-group-title">{t("mk.sort.label")}</p>
        <SortRadioGroup
          value={working.sort}
          cityName={context.myLocation?.cityName ?? null}
          onChange={sort => setWorking(current => ({ ...current, sort }))}
        />
        {/* الموقع: صف بلا طي — يفتح M-08 ورقة ثانية فوق هذه (M-06 §3). */}
        <button
          type="button"
          className="market-filter-row"
          data-testid="market-all-filters-location"
          onClick={onOpenLocation}
        >
          <span className="market-filter-row__label">{t("mk.f.name.location")}</span>
          <span className="market-filter-row__caption">
            {locationSummaryOf(filters.cityIds, filters.areaIds, context.cities) ?? t("mk.chips.all")}
          </span>
        </button>
        <DisclosureRow
          title={deliverLabel}
          summary={locationSummaryOf(working.deliverCityIds, [], context.cities)}
          rows={deliverCityRows(context.facets, context.cities)}
          selected={working.deliverCityIds.map(String)}
          onToggle={value => toggleIn("deliverCityIds", value)}
          firstRow={
            myRow === null ? null : (
              <DeliverMyRow
                row={myRow}
                selected={
                  working.deliverCityIds.length === 1 &&
                  myRow.id !== null &&
                  working.deliverCityIds[0] === myRow.id
                }
                onToggle={() => {
                  if (myRow.id === null) {
                    onOpenMyLocation();
                    return;
                  }
                  toggleDeliverMy(working, setWorking, context);
                }}
                onOpenMyLocation={onOpenMyLocation}
              />
            )
          }
        />
        <DisclosureRow
          title={t("mk.f.name.payment")}
          summary={closedSummary(working.paymentMethods, "paymentMethods")}
          rows={rowsFor("paymentMethods")}
          selected={working.paymentMethods}
          onToggle={value => toggleIn("paymentMethods", value)}
        />
        <DisclosureRow
          title={t("mk.f.name.price")}
          summary={closedSummary(working.priceModes, "priceModes")}
          rows={rowsFor("priceModes")}
          selected={working.priceModes}
          onToggle={value => toggleIn("priceModes", value)}
        />
        {context.showCondition ? (
          <DisclosureRow
            title={t("mk.f.name.condition")}
            summary={closedSummary(working.conditions, "conditions")}
            rows={rowsFor("conditions")}
            selected={working.conditions}
            onToggle={value => toggleIn("conditions", value)}
          />
        ) : null}
        <DisclosureRow
          title={t("mk.f.name.availability")}
          summary={closedSummary(working.availabilities, "availabilities")}
          rows={rowsFor("availabilities")}
          selected={working.availabilities}
          onToggle={value => toggleIn("availabilities", value)}
        />
        <DisclosureRow
          title={t("mk.f.name.since")}
          summary={closedSummary(working.postedWithin === null ? [] : [working.postedWithin], "postedWithin")}
          rows={rowsFor("postedWithin")}
          selected={working.postedWithin === null ? [] : [working.postedWithin]}
          onToggle={value =>
            setWorking(current => ({
              ...current,
              postedWithin: (current.postedWithin === value ? null : value) as MarketPostedWithin,
            }))
          }
          kind="single"
        />
        {context.showCategory ? (
          <DisclosureRow
            title={t("mk.f.name.category")}
            summary={categorySummary(working.categoryIds, context.categoryName)}
            rows={categoryRows(context.facets, context.categoryName, context.categoryIds)}
            selected={working.categoryIds.map(String)}
            onToggle={value =>
              setWorking(current => {
                const id = Number(value);
                return {
                  ...current,
                  categoryIds: current.categoryIds.includes(id)
                    ? current.categoryIds.filter(item => item !== id)
                    : [...current.categoryIds, id],
                };
              })
            }
          />
        ) : null}
        {context.properties.map(property => (
          <DisclosureRow
            key={property.id}
            title={property.name}
            summary={propertySummary(property, working.propertyValueIds)}
            rows={propertyRows(property, context.facets?.propertyValues)}
            selected={working.propertyValueIds.map(String)}
            onToggle={value =>
              setWorking(current => {
                const id = Number(value);
                return {
                  ...current,
                  propertyValueIds: current.propertyValueIds.includes(id)
                    ? current.propertyValueIds.filter(item => item !== id)
                    : [...current.propertyValueIds, id],
                };
              })
            }
          />
        ))}
        <ToggleRow
          label={t("mk.f.verified_only")}
          checked={working.verifiedOnly}
          onToggle={next => setWorking(current => ({ ...current, verifiedOnly: next }))}
        />
        {context.showJordan ? (
          <ToggleRow
            label={t("mk.card.tag_made_in_jordan")}
            checked={working.madeInJordan}
            onToggle={next => setWorking(current => ({ ...current, madeInJordan: next }))}
          />
        ) : null}
      </div>
      <div className="market-sheet-actions" data-testid="market-all-filters-actions">
        {countAppliedFilters(working) > 0 ? (
          <button
            type="button"
            className="market-link-button"
            onClick={() =>
              setWorking(current => ({
                ...current,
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
              }))
            }
          >
            {t("mk.f.clear_all")}
          </button>
        ) : null}
        <button
          type="button"
          className="market-loc-apply"
          data-testid="market-all-filters-apply"
          disabled={applyDisabled}
          onClick={() => onApply(working)}
        >
          {applyLabel}
        </button>
      </div>
    </MarketSheet>
  );
}

function deliverMyRow(
  context: AllFiltersContext,
  working: AppliedMarketFilters,
): (FilterValueRow & { id: number | null }) | null {
  if (
    working.deliverCityIds.length === 1 &&
    context.myLocation?.cityId != null &&
    working.deliverCityIds[0] === context.myLocation.cityId
  ) {
    return {
      key: "my",
      label: t("mk.f.my_location"),
      caption: context.myLocation.cityName ?? undefined,
      count: null,
      id: context.myLocation.cityId,
    };
  }
  if (context.myLocation !== null && context.myLocation.cityId !== null) {
    return {
      key: "my",
      label: t("mk.f.my_location"),
      caption: context.myLocation.cityName ?? undefined,
      count: null,
      id: context.myLocation.cityId,
    };
  }
  return { key: "my", label: t("mk.f.my_location"), count: null, id: null };
}

function toggleDeliverMy(
  working: AppliedMarketFilters,
  setWorking: (updater: (current: AppliedMarketFilters) => AppliedMarketFilters) => void,
  context: AllFiltersContext,
): void {
  const myCity = context.myLocation?.cityId ?? null;
  if (myCity === null) return;
  setWorking(current => ({
    ...current,
    deliverCityIds:
      current.deliverCityIds.length === 1 && current.deliverCityIds[0] === myCity ? [] : [myCity],
  }));
}

/** ملخص قيم مغلقة مفصولة «، » (نمط «عمان، الزرقاء» — M-06). سوق-39:
 * القيمة بلا اسم معروف تُتجاوز — لا قيمة خام ولا رقم للمستخدم أبداً. */
function closedSummary(values: string[], dimension: string): string | null {
  if (values.length === 0) return null;
  const labels = values
    .map(value => closedValueLabel(dimension, value))
    .filter((label): label is string => label !== null);
  return labels.length === 0 ? null : labels.join("، ");
}

/** ملخص الأقسام بأسمائها — الاسم الغائب يُتجاوز (سوق-39). */
function categorySummary(ids: number[], categoryName: (id: number) => string | null): string | null {
  if (ids.length === 0) return null;
  const labels = ids.map(id => categoryName(id)).filter((label): label is string => label !== null);
  return labels.length === 0 ? null : labels.join("، ");
}

/** ملخص قيم خاصية بأسمائها — القيمة الغائبة تُتجاوز (سوق-39). */
function propertySummary(property: CategoryPropertyRef, valueIds: number[]): string | null {
  if (valueIds.length === 0) return null;
  const byId = new Map(property.values.map(value => [value.id, value.value] as const));
  const labels = valueIds.map(id => byId.get(id) ?? null).filter((label): label is string => label !== null);
  return labels.length === 0 ? null : labels.join("، ");
}
