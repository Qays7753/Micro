/**
 * FilterChips — صف الفلاتر والسطر المطبق (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوة 4؛ مواصفة الشاشات 2.2.3 والكونسبت
 * §10.2): `FilterChips` صف أفقي يتمرر، أول رقاقة «كل الفلاتر» بأيقونة
 * filters وعدد الفلاتر المفعلة عند وجودها، ثم رقاقة لكل فلتر باسمه وسهم
 * CaretDown في النهاية («الموقع ⌄»)؛ وبعد التطبيق بشكل المحددة: قيمة
 * واحدة باسمها («عمان») وأكثر بالعدد («الموقع · 2») وبلا سهم وفيها «✕»
 * تزيل الفلتر. والمفتاحان («موثّق» و«صنع في الأردن») رقاقة تبديل بلا سهم
 * وبلا ورقة وبأيقونة selected في البداية عند التحديد [قرار 8].
 * `AppliedFiltersRow` (سطر الفلاتر المطبقة): تحت الصف، يظهر فقط مع فلتر
 * مطبق، قيمة لكل اختيار مطبق بزر إزالة «✕»، وفي آخره «امسح الكل» —
 * ينكسر أسطراً ولا يتمرر. النصوص كلها من الكتالوج.
 */

import { X } from "lucide-react";
import { MARKET_ICONS } from "./marketIcons";
import { t, tf } from "@/application/market/strings";

/** رقاقة من صف الفلاتر كما يبنيها الصفحة (M-03/M-04). */
export interface FilterChipData {
  /** بعد الفلتر — للتمييز والاختبارات. */
  key: string;
  /** التسمية الظاهرة (اسم الفلتر). */
  label: string;
  /** ملخص الاختيار بعد التطبيق: قيمة واحدة باسمها أو عدد القيم. */
  applied?: string | null;
  /** عدد القيم المطبقة (للتبديل بالشكل المحدد وللرقاقة الأولى). */
  appliedCount?: number;
  /** مفتاح تبديل بلا ورقة (موثّق/صنع في الأردن) [قرار 8]. */
  toggle?: boolean;
  /** رقاقة «كل الفلاتر» — بأيقونة filters وعدد الفلاتر المفعلة. */
  allFilters?: boolean;
  disabled?: boolean;
  /** سوق-43: «✕» على قيمة خاصية يزيل هذه القيمة وحدها. */
  removedValueId?: number;
}

export interface FilterChipsProps {
  chips: FilterChipData[];
  /** عدد الفلاتر المفعلة كله (رقاقة «كل الفلاتر · N»). */
  appliedCount: number;
  onChipPress: (chip: FilterChipData) => void;
  /** إزالة فلتر مطبق بزر «✕» (بلا ورقة). */
  onRemoveChip?: (chip: FilterChipData) => void;
  testId?: string;
}

export function FilterChips({ chips, appliedCount, onChipPress, onRemoveChip, testId }: FilterChipsProps) {
  return (
    <div
      className="market-filter-chips"
      data-testid={testId ?? "market-filter-chips"}
      role="group"
      aria-label={t("mk.a11y.filter_row")}
    >
      {chips.map(chip => {
        const applied = chip.applied !== undefined && chip.applied !== null && chip.applied !== "";
        /* سوق-43: «كل الفلاتر» مفعّلة فقط حين فيه فلاتر فعلاً. */
        const className = [
          "market-chip",
          applied || chip.appliedCount ? "market-chip--selected" : "",
          chip.toggle === true ? "market-chip--toggle" : "",
          chip.disabled === true ? "market-chip--disabled" : "",
        ]
          .filter(Boolean)
          .join(" ");
        /* الرقاقة المطبقة زرّان شقيقان (لا تداخل أزرار): فتح الفلتر و«✕»
         * إزالته — الشكل واحد في market.css عبر الغلاف. */
        const removable = applied && chip.toggle !== true && chip.allFilters !== true;
        return (
          <span
            key={chip.key}
            className={
              removable
                ? "market-filter-chip-wrap market-filter-chip-wrap--applied"
                : "market-filter-chip-wrap"
            }
          >
            <button
              type="button"
              className={className}
              aria-pressed={chip.toggle === true ? applied : undefined}
              disabled={chip.disabled === true}
              onClick={() => onChipPress(chip)}
            >
              {chip.allFilters === true ? (
                <MARKET_ICONS.filters size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : null}
              {chip.toggle === true && applied ? (
                <MARKET_ICONS.check size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : null}
              <span className="market-chip__label">
                {chip.allFilters === true
                  ? appliedCount > 0
                    ? tf("mk.f.all_with_count", { N: String(appliedCount) })
                    : t("mk.f.all")
                  : chip.toggle === true
                    ? chip.label
                    : chip.appliedCount !== undefined && chip.appliedCount > 1
                      ? `${chip.label} · ${chip.appliedCount}`
                      : (chip.applied ?? chip.label)}
              </span>
              {chip.toggle === true || removable ? null : (
                <MARKET_ICONS.chevron size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
            {removable ? (
              <button
                type="button"
                className="market-chip__remove"
                aria-label={tf("mk.f.remove_filter", { الفلتر: chip.label })}
                onClick={() => onRemoveChip?.(chip)}
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

/** قيمة مطبقة واحدة في سطر الفلاتر المطبقة (§10.2-4). */
export interface AppliedFilterChip {
  key: string;
  label: string;
}

export interface AppliedFiltersRowProps {
  entries: AppliedFilterChip[];
  onRemove: (chip: AppliedFilterChip) => void;
  onClearAll: () => void;
  testId?: string;
}

/** سطر الفلاتر المطبقة تحت صف الفلاتر — يظهر فقط عند وجود فلتر مطبق. */
export function AppliedFiltersRow({ entries, onRemove, onClearAll, testId }: AppliedFiltersRowProps) {
  if (entries.length === 0) return null;
  return (
    <div
      className="market-applied-row"
      data-testid={testId ?? "market-applied-row"}
      role="group"
      aria-label={t("mk.a11y.applied_filters")}
    >
      {entries.map(entry => (
        <span key={entry.key} className="market-chip market-chip--selected market-applied-chip">
          <span className="market-chip__label">{entry.label}</span>
          <button
            type="button"
            className="market-chip__remove"
            aria-label={tf("mk.f.remove_filter", { الفلتر: entry.label })}
            onClick={() => onRemove(entry)}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </span>
      ))}
      <button type="button" className="market-link-button market-applied-clear" onClick={onClearAll}>
        {t("mk.f.clear_all")}
      </button>
    </div>
  );
}
