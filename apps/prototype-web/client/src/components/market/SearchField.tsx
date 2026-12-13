/**
 * SearchField — حقل البحث في الرئيسية للزائر وتحت شريط السوق (الموجة 1؛
 * مواصفة الشاشات M-01 والقرار 1): زر شكل الحقل بلا كتابة فيه هنا — الضغط
 * يفتح M-16 (لوحة البحث) حيث لوحة المفاتيح والكتابة. النص الإرشادي من
 * كتالوج mk.*؛ وفي سياق قسم (M-03) «ابحث في {القسم}».
 */

import { t, tf } from "@/application/market/strings";
import { MARKET_ICONS } from "./marketIcons";

export interface SearchFieldProps {
  /** فتح لوحة البحث M-16. */
  onOpenSearch: () => void;
  /** سياق القسم في M-03 — يبدّل النص الإرشادي إلى «ابحث في {القسم}». */
  categoryName?: string | null;
}

export function SearchField({ onOpenSearch, categoryName }: SearchFieldProps) {
  const SearchIcon = MARKET_ICONS.search;
  const placeholder =
    categoryName === undefined || categoryName === null || categoryName === ""
      ? t("mk.search.placeholder")
      : tf("mk.search.placeholder_in_category", { القسم: categoryName });
  return (
    <button
      type="button"
      className="market-search-field"
      onClick={onOpenSearch}
      aria-label={placeholder}
      data-testid="market-search-field"
    >
      <SearchIcon size={20} strokeWidth={1.5} aria-hidden="true" />
      <span className="market-search-field__placeholder">{placeholder}</span>
    </button>
  );
}
