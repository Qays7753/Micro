/**
 * AllFiltersParts — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6): أجزاء ورقة «كل الفلاتر» M-06 — مجموعة الترتيب الثلاثية
 * (3.10)، وصف «منطقتي» و«غيّر» في «يوصّل إلى»، وقسم الطي الواحد وصفوف
 * القيم المشتركة (أول 6 ثم «عرض الكل ({N})» — ح14). قسمة الملف الأصلية
 * (AllFiltersSheet.tsx) بأمر المالك — الفصل لا الإرساء.
 */

import { useState } from "react";
import { t, tf } from "@/application/market/strings";
import type { MarketSort } from "@/application/market";
import { MARKET_ICONS } from "./marketIcons";
import { CheckboxRow, Disclosure, RadioRow, type FilterValueRow } from "./FilterRows";

const PREVIEW_VALUES = 6;

/** مجموعة الترتيب الثلاثية (M-06 §2/M-07 — 3.10). */
export function SortRadioGroup({
  value,
  cityName,
  onChange,
}: {
  value: MarketSort;
  cityName: string | null;
  onChange: (sort: MarketSort) => void;
}) {
  return (
    <div data-testid="market-all-filters-sort" role="radiogroup" aria-label={t("mk.sort.label")}>
      <RadioRow
        row={{ key: "newest", label: t("mk.sort.newest"), count: null }}
        selected={value === "newest"}
        onSelect={() => onChange("newest")}
      />
      <RadioRow
        row={{
          key: "nearest",
          label: t("mk.sort.nearest"),
          caption:
            cityName === null ? t("mk.sort.nearest_need") : tf("mk.sort.nearest_to", { المدينة: cityName }),
          count: null,
        }}
        selected={value === "nearest"}
        onSelect={() => onChange("nearest")}
      />
      <RadioRow
        row={{
          key: "most_contacted",
          label: t("mk.sort.most_contacted"),
          caption: t("mk.sort.most_contacted_caption"),
          count: null,
        }}
        selected={value === "most_contacted"}
        onSelect={() => onChange("most_contacted")}
      />
    </div>
  );
}

/** صف «منطقتي» في «يوصّل إلى» — اختيار يعني مدينتي و«غيّر» يفتح M-08. */
export function DeliverMyRow({
  row,
  selected,
  onToggle,
  onOpenMyLocation,
}: {
  row: FilterValueRow;
  selected: boolean;
  onToggle: () => void;
  onOpenMyLocation: () => void;
}) {
  return (
    <div className="market-filter-row" data-testid="market-filter-row-my">
      <button
        type="button"
        className="market-filter-row__my-toggle"
        role="checkbox"
        aria-checked={selected}
        onClick={onToggle}
      >
        <span
          className={
            selected ? "market-filter-row__box market-filter-row__box--checked" : "market-filter-row__box"
          }
          aria-hidden="true"
        >
          {selected ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
        </span>
        <span className="market-filter-row__label">{row.label}</span>
        {row.caption ? <span className="market-filter-row__caption">{row.caption}</span> : null}
      </button>
      <button
        type="button"
        className="market-link-button market-filter-row__change"
        onClick={onOpenMyLocation}
      >
        {t("mk.f.change")}
      </button>
    </div>
  );
}

/** Disclosure واحد بصفوف M-05 نفسها (أول 6 ثم «عرض الكل» — ح14). */
export function DisclosureRow({
  title,
  summary,
  rows,
  selected,
  onToggle,
  firstRow = null,
  kind = "multi",
}: {
  title: string;
  summary: string | null;
  rows: FilterValueRow[];
  selected: string[];
  onToggle: (value: string) => void;
  firstRow?: React.ReactNode;
  kind?: "multi" | "single";
}) {
  return (
    <Disclosure title={title} summary={summary}>
      <ValueRows rows={rows} selected={selected} onToggle={onToggle} firstRow={firstRow} kind={kind} />
    </Disclosure>
  );
}

/** صفوف القيم المشتركة: أول 6 ثم «عرض الكل ({N})» يكشف الباقي (M-05). */
export function ValueRows({
  rows,
  selected,
  onToggle,
  firstRow,
  kind,
}: {
  rows: FilterValueRow[];
  selected: string[];
  onToggle: (value: string) => void;
  firstRow?: React.ReactNode;
  kind: "multi" | "single";
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll || rows.length <= PREVIEW_VALUES ? rows : rows.slice(0, PREVIEW_VALUES);
  return (
    <div data-testid="market-value-rows">
      {firstRow}
      {visible.map(row =>
        kind === "single" ? (
          <RadioRow
            key={row.key}
            row={row}
            selected={selected.includes(row.key)}
            onSelect={() => onToggle(row.key)}
          />
        ) : (
          <CheckboxRow
            key={row.key}
            row={row}
            checked={selected.includes(row.key)}
            onToggle={() => onToggle(row.key)}
          />
        ),
      )}
      {!showAll && rows.length > PREVIEW_VALUES ? (
        <button
          type="button"
          className="market-link-button market-filter-sheet__more"
          onClick={() => setShowAll(true)}
        >
          {tf("mk.f.view_all", { N: String(rows.length) })}
        </button>
      ) : null}
    </div>
  );
}
