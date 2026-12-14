/**
 * FilterRows — صفوف قيم الفلاتر (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوة 4؛ مواصفة الشاشات M-05 و2.2.3):
 * `CheckboxRow` صف قيمة متعدد (Checkbox في البداية ثم القيمة body ثم
 * العدد بcaption «(84)» — القيم الصفرية معطلة في آخر القائمة)،
 * `RadioRow` صف اختيار واحد بالشكل نفسه، `ToggleRow` مفتاح تبديل
 * مباشر (موثّق فقط/صنع في الأردن — قرار 8)، و`Disclosure` قسم قابل للطي
 * بعنوان الفلتر وتحته caption بالمختار («عمان، الزرقاء») أو «الكل»
 * (M-06). الصفوف فوق size.row-plain — الرموز القائمة وحدها في market.css.
 * النصوص كلها من الكتالوج؛ الأعداد من الخادم (0.5(9)).
 */

import { useState } from "react";
import { MARKET_ICONS } from "./marketIcons";
import { t } from "@/application/market/strings";

/** قيمة فلتر واحدة كما تُعرض في ورقة الفلتر (M-05). */
export interface FilterValueRow {
  key: string;
  /** التسمية الظاهرة للقيمة. */
  label: string;
  /** العدد من الخادم بجانب القيمة — null يخفي العدد (صف «منطقتي»). */
  count?: number | null;
  /** caption صغير تحت/بجوار التسمية (مثل «إلى {المدينة}» في M-07). */
  caption?: string | null;
}

export interface CheckboxRowProps {
  row: FilterValueRow;
  checked: boolean;
  onToggle: (row: FilterValueRow) => void;
  /** تعطيل الصف (القيم الصفرية آخر القائمة §10.2). */
  disabled?: boolean;
}

/** صف قيمة متعدد — Checkbox في البداية والعدد بـcaption في النهاية. */
export function CheckboxRow({ row, checked, onToggle, disabled = false }: CheckboxRowProps) {
  const zero = row.count === 0;
  const isDisabled = disabled || zero;
  return (
    <button
      type="button"
      className={isDisabled ? "market-filter-row market-filter-row--disabled" : "market-filter-row"}
      role="checkbox"
      aria-checked={checked}
      aria-disabled={isDisabled === true ? true : undefined}
      disabled={isDisabled === true}
      data-testid={`market-filter-row-${row.key}`}
      onClick={() => onToggle(row)}
    >
      <span
        className={
          checked ? "market-filter-row__box market-filter-row__box--checked" : "market-filter-row__box"
        }
        aria-hidden="true"
      >
        {checked ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
      </span>
      <span className="market-filter-row__label">{row.label}</span>
      {row.caption ? <span className="market-filter-row__caption">{row.caption}</span> : null}
      {row.count !== null && row.count !== undefined ? (
        <span className="market-filter-row__count">({row.count})</span>
      ) : null}
    </button>
  );
}

export interface RadioRowProps {
  row: FilterValueRow;
  selected: boolean;
  onSelect: (row: FilterValueRow) => void;
  disabled?: boolean;
}

/** صف اختيار واحد (وقت النشر في M-05 والترتيب في M-06/M-07). */
export function RadioRow({ row, selected, onSelect, disabled = false }: RadioRowProps) {
  const isDisabled = disabled || row.count === 0;
  return (
    <button
      type="button"
      className={isDisabled ? "market-filter-row market-filter-row--disabled" : "market-filter-row"}
      role="radio"
      aria-checked={selected}
      aria-disabled={isDisabled === true ? true : undefined}
      disabled={isDisabled === true}
      data-testid={`market-filter-row-${row.key}`}
      onClick={() => onSelect(row)}
    >
      <span
        className={
          selected ? "market-filter-row__dot market-filter-row__dot--selected" : "market-filter-row__dot"
        }
        aria-hidden="true"
      />
      <span className="market-filter-row__label">{row.label}</span>
      {row.caption ? <span className="market-filter-row__caption">{row.caption}</span> : null}
      {row.count !== null && row.count !== undefined ? (
        <span className="market-filter-row__count">({row.count})</span>
      ) : null}
    </button>
  );
}

export interface ToggleRowProps {
  /** «موثّق فقط» / «صنع في الأردن» (M-06 — قرار 8: تبديل مباشر بلا ورقة). */
  label: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}

/** مفتاح مباشر — التبديل يطبّق فوراً (بلا ورقة ولا زر تطبيق). */
export function ToggleRow({ label, checked, onToggle }: ToggleRowProps) {
  return (
    <button
      type="button"
      className="market-filter-row market-filter-row--toggle"
      role="switch"
      aria-checked={checked}
      data-testid="market-toggle-row"
      onClick={() => onToggle(!checked)}
    >
      <span className="market-filter-row__label">{label}</span>
      <span
        className={
          checked ? "market-filter-row__switch market-filter-row__switch--on" : "market-filter-row__switch"
        }
        aria-hidden="true"
      >
        <span className="market-filter-row__switch-knob" />
      </span>
    </button>
  );
}

export interface DisclosureProps {
  /** عنوان الفلتر (M-06: كل فلتر قسم قابل للطي). */
  title: string;
  /** ملخص المختار تحت العنوان — «الكل» عند لا اختيار. */
  summary?: string | null;
  children: React.ReactNode;
}

/** قسم قابل للطي (M-06): عنوان الفلتر والمختار أو «الكل»، والطي مفتوحاً
 * أو مغلقاً — الحركة تلاشٍ مع «تقليل الحركة» (market.css). */
export function Disclosure({ title, summary, children }: DisclosureProps) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={open ? "market-disclosure market-disclosure--open" : "market-disclosure"}
      data-testid="market-disclosure"
    >
      <button
        type="button"
        className="market-disclosure__head"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        <span className="market-disclosure__title">{title}</span>
        <span className="market-disclosure__summary">{summary ?? t("mk.chips.all")}</span>
        <MARKET_ICONS.chevron size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {open ? <div className="market-disclosure__body">{children}</div> : null}
    </div>
  );
}
