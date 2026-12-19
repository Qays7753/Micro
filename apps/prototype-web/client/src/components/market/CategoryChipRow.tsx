/**
 * CategoryChipRow — صف الوسوم الفرعية في M-03 (الموجة 1؛ مواصفة الشاشات
 * M-03 والكونسبت §10.3/فلتر 1): صف أفقي يتمرر، اختيار واحد، أوله «الكل»
 * محدداً افتراضاً. الضغط على القسم الفرعي يفلت نتائجه وحده.
 */

import { t } from "@/application/market/strings";

export interface CategoryChip {
  id: string;
  name: string;
}

export interface CategoryChipRowProps {
  subs: CategoryChip[];
  /** الفرع المحدد — null يعني «الكل». */
  selectedId: string | null;
  onSelect: (subId: string | null) => void;
}

export function CategoryChipRow({ subs, selectedId, onSelect }: CategoryChipRowProps) {
  return (
    <div className="market-chip-row" role="tablist" data-testid="market-subcategory-chips">
      <button
        type="button"
        role="tab"
        aria-selected={selectedId === null}
        className={selectedId === null ? "market-chip market-chip--selected" : "market-chip"}
        onClick={() => onSelect(null)}
      >
        {t("mk.chips.all")}
      </button>
      {subs.map(sub => (
        <button
          key={sub.id}
          type="button"
          role="tab"
          aria-selected={selectedId === sub.id}
          className={selectedId === sub.id ? "market-chip market-chip--selected" : "market-chip"}
          onClick={() => onSelect(sub.id)}
        >
          {sub.name}
        </button>
      ))}
    </div>
  );
}
