/**
 * LocationSheetSearchResults — سوق Micro (الموجة 2 — أمر
 * docs/market/orders/wave-2.md الخطوة 5): نتائج البحث المسطحة في ورقة
 * الموقع M-08 — «أثناء الكتابة: نتائج مسطحة من كل المدن»: الصف «خلدا ·
 * عمان» (المنطقة body و« · {المدينة}» caption) والمدينة نفسها صف
 * «عمان · مدينة»، والمطابقة مبرزة بـbody-strong (market-loc-match)،
 * ولا نتائج: «لا مكان بهذا الاسم.» الضغط: picker يفتح صفحة المدينة
 * (المدن) أو يختار (المناطق)، وcities يبدّل المدينة، وfilter يختار
 * المدينة كاملة أو يبدّل المنطقة. قسمة الملف الأصلية (LocationSheet.tsx)
 * بأمر المالك — الفصل لا الإرساء.
 */
import { t } from "@/application/market/strings";
import type { MarketCityDto } from "@/application/market";
import { HighlightedName } from "./LocationSheetRows";
import type { AreaRowItem, LocationPick, LocationSheetMode } from "./locationSheetTypes";

export interface LocationSearchResults {
  cityHits: MarketCityDto[];
  areaHits: AreaRowItem[];
}

interface SearchResultsProps {
  mode: LocationSheetMode;
  query: string;
  results: LocationSearchResults;
  onCityHit: (city: MarketCityDto) => void;
  onAreaHit: (hit: AreaRowItem) => void;
  onPick: ((pick: LocationPick) => void) | undefined;
}

export function LocationSheetSearchResults({
  mode,
  query,
  results,
  onCityHit,
  onAreaHit,
  onPick,
}: SearchResultsProps) {
  const hasResults = results.cityHits.length > 0 || results.areaHits.length > 0;
  return (
    <div className="market-loc-list" data-testid="market-loc-search-results">
      {results.cityHits.map(city => (
        <button
          key={`sc-${city.id}`}
          type="button"
          className="market-loc-flat"
          data-testid={`market-loc-flat-city-${city.id}`}
          onClick={() => onCityHit(city)}
        >
          <span className="market-filter-row__label">
            <HighlightedName name={city.nameAr} query={query} />
          </span>
          <span className="market-loc-flat__city">{` · ${t("mk.loc.city_label")}`}</span>
        </button>
      ))}
      {results.areaHits.map(hit => (
        <button
          key={`sa-${hit.areaId}`}
          type="button"
          className="market-loc-flat"
          data-testid={`market-loc-flat-area-${hit.areaId}`}
          onClick={() => {
            if (mode === "picker") {
              onPick?.({ cityId: hit.city.id, areaId: hit.areaId });
              return;
            }
            onAreaHit(hit);
          }}
        >
          <span className="market-filter-row__label">
            <HighlightedName name={hit.areaName} query={query} />
          </span>
          <span className="market-loc-flat__city">{` · ${hit.city.nameAr}`}</span>
        </button>
      ))}
      {hasResults ? null : <p className="market-loc-empty">{t("mk.loc.no_match")}</p>}
    </div>
  );
}
