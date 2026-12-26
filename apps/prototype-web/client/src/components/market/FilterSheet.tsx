/**
 * FilterSheet — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6؛ المواصفة M-05): ورقة فلتر واحد — رأس باسم الفلتر و«✕»،
 * صفوف القيم (Checkbox متعدد أو Radio اختيار واحد — وقت النشر) بالعدد
 * «(84)» والصفرية معطلة آخر القائمة، أول 6 قيم ثم «عرض الكل ({N})» يكشف
 * الباقي في مكانه (ح14)، وصف «منطقتي ({المدينة})» و«غيّر» أول ورقة
 * «يوصّل إلى»، وشريط «امسح» و«عرض {N} إعلاناً» بعدّاد 300ms (لا نتائج
 * معطلاً عند الصفر المؤكد؛ «عرض النتائج» بلا رقم قبل أول عدد أو عند
 * الفشل)، والإغلاق (سحب/«✕»/رجوع) لا يطبق شيئاً (M-05 «السلوك»).
 */

import { useEffect, useRef, useState } from "react";
import { t, tf } from "@/application/market/strings";
import type { BrowseListingsParams } from "@/application/market";
import { formatViewListingCount } from "./marketFormat";
import { MARKET_ICONS } from "./marketIcons";
import { MarketSheet } from "./MarketSheet";
import { useDeferredListingCount } from "./useDeferredListingCount";
import { CheckboxRow, RadioRow, type FilterValueRow } from "./FilterRows";

const PREVIEW_VALUES = 6;

export interface FilterSheetProps {
  open: boolean;
  onDismiss: () => void;
  /** اسم الفلتر في الرأس («طرق الدفع»...). */
  title: string;
  /** متعدد (Checkbox) أو اختيار واحد (Radio — وقت النشر). */
  kind: "multi" | "single";
  rows: FilterValueRow[];
  /** مفاتيح القيم المطبقة حالياً (نسخة العمل تبدأ منها). */
  selected: string[];
  onApply: (next: string[]) => void;
  /** صف «منطقتي» أول ورقة «يوصّل إلى» (M-05 §3): الاختيار يعني مدينتي
   * وحدها؛ وبلا مدينة محفوظة يبدأ السؤال (3.8) عبر onChange؛ و«غيّر»
   * يفتح M-08 بوضع picker. */
  myLocation?: { cityId: number | null; cityName: string | null; onChange: () => void } | null;
  /** بعد الشبكة الذي تدمجه الورقة في معاملات العد — يعرفه المستدعي. */
  countDimension?:
    | "categoryIds"
    | "deliverCityIds"
    | "paymentMethods"
    | "priceModes"
    | "conditions"
    | "availabilities"
    | "postedWithin"
    | "propertyValueIds";
  /** معاملات العد فوقها يحسب الزر — بأبعاد الأب مدمجة باختيار الورقة. */
  countParams: BrowseListingsParams | null;
  initialCount: number | null;
  testId?: string;
}

export function FilterSheet({
  open,
  onDismiss,
  title,
  kind,
  rows,
  selected,
  onApply,
  myLocation = null,
  countDimension,
  countParams,
  initialCount,
  testId,
}: FilterSheetProps) {
  /* نسخة العمل: تُطبق ب«عرض {N} إعلاناً» وحده — الإغلاق بلا تطبيق. */
  const [working, setWorking] = useState<string[]>(selected);
  const [showAll, setShowAll] = useState(false);
  const openedRef = useRef(false);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const resetWork = () => {
    setWorking(selectedRef.current);
    setShowAll(false);
  };
  useEffect(() => {
    if (open && !openedRef.current) resetWork();
    openedRef.current = open;
  }, [open]);

  /* أول 6 قيم ثم «عرض الكل ({N})» يكشف الباقي في مكانه (ح14). */
  const visibleRows = showAll || rows.length <= PREVIEW_VALUES ? rows : rows.slice(0, PREVIEW_VALUES);

  /* العد المتأخر 300ms فوق معاملات الأب مع نسخة العمل الحالية (M-05) —
   * دمج اختيار الورقة في بعد واحد يعرفه المستدعي (يعرف بعد الفلتر).
   * سوق-2 (المرحلة 1-ب): null حين الورقة مغلقة — لا طلبات عد خلف ورقة
   * مغلق أصلاً. */
  const deferred = useDeferredListingCount(
    open && countParams !== null ? { ...countParams, ...mergeSelection(countDimension, working) } : null,
    initialCount,
  );
  const applyLabel =
    deferred.failed || deferred.count === null
      ? t("mk.f.view_results")
      : formatViewListingCount(deferred.count);
  const applyDisabled = deferred.count === 0 && !deferred.failed;

  return (
    <MarketSheet
      title={title}
      open={open}
      onDismiss={() => {
        resetWork();
        onDismiss();
      }}
      testId={testId ?? "market-filter-sheet"}
    >
      <div className="market-filter-sheet__list" data-testid="market-filter-sheet-rows">
        {myLocation === null ? null : (
          <div className="market-filter-row market-filter-row--my" data-testid="market-filter-row-my">
            <button
              type="button"
              className="market-filter-row__my-toggle"
              role="checkbox"
              aria-checked={myLocationSelected(myLocation, working)}
              onClick={() => {
                if (myLocation.cityId === null) {
                  myLocation.onChange();
                  return;
                }
                setWorking(current =>
                  current.length === 1 && current[0] === String(myLocation.cityId)
                    ? []
                    : [String(myLocation.cityId)],
                );
              }}
            >
              <span
                className={
                  myLocationSelected(myLocation, working)
                    ? "market-filter-row__box market-filter-row__box--checked"
                    : "market-filter-row__box"
                }
                aria-hidden="true"
              >
                {myLocationSelected(myLocation, working) ? (
                  <MARKET_ICONS.check size={16} strokeWidth={2} />
                ) : null}
              </span>
              <span className="market-filter-row__label">
                {myLocation.cityName === null
                  ? t("mk.f.my_location")
                  : tf("mk.f.my_location_city", { المدينة: myLocation.cityName })}
              </span>
            </button>
            <button
              type="button"
              className="market-link-button market-filter-row__change"
              onClick={myLocation.onChange}
            >
              {t("mk.f.change")}
            </button>
          </div>
        )}
        {visibleRows.map(row =>
          kind === "single" ? (
            <RadioRow
              key={row.key}
              row={row}
              selected={working.includes(row.key)}
              onSelect={() => setWorking([row.key])}
            />
          ) : (
            <CheckboxRow
              key={row.key}
              row={row}
              checked={working.includes(row.key)}
              onToggle={() =>
                setWorking(current =>
                  current.includes(row.key) ? current.filter(key => key !== row.key) : [...current, row.key],
                )
              }
            />
          ),
        )}
        {!showAll && rows.length > PREVIEW_VALUES ? (
          <button
            type="button"
            className="market-link-button market-filter-sheet__more"
            data-testid="market-filter-sheet-more"
            onClick={() => setShowAll(true)}
          >
            {tf("mk.f.view_all", { N: String(rows.length) })}
          </button>
        ) : null}
      </div>
      <div className="market-sheet-actions" data-testid="market-filter-sheet-actions">
        {working.length > 0 ? (
          <button type="button" className="market-link-button" onClick={() => setWorking([])}>
            {t("mk.f.clear")}
          </button>
        ) : null}
        <button
          type="button"
          className="market-loc-apply"
          data-testid="market-filter-sheet-apply"
          disabled={applyDisabled}
          onClick={() => onApply(working)}
        >
          {applyLabel}
        </button>
      </div>
    </MarketSheet>
  );
}

/** يدمج نسخة العمل في بعد الشبكة الواحد الذي تعرفه الورقة (M-05). */
function mergeSelection(
  dimension: FilterSheetProps["countDimension"],
  working: string[],
): Partial<BrowseListingsParams> {
  if (dimension === undefined) return {};
  if (dimension === "postedWithin") return { postedWithin: working[0] ?? null };
  if (dimension === "categoryIds" || dimension === "deliverCityIds" || dimension === "propertyValueIds") {
    return { [dimension]: working.map(Number).filter(id => Number.isSafeInteger(id) && id > 0) };
  }
  return { [dimension]: working };
}

/** هل صف «منطقتي» مختاراً — working = مدينتي وحدها. */
function myLocationSelected(myLocation: { cityId: number | null }, working: string[]): boolean {
  return myLocation.cityId !== null && working.length === 1 && working[0] === String(myLocation.cityId);
}
