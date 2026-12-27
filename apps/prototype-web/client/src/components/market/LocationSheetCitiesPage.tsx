/**
 * LocationSheetCitiesPage — سوق Micro (الموجة 2 — أمر
 * docs/market/orders/wave-2.md الخطوة 5): الصفحة الأولى لورقة الموقع M-08 —
 * المدن الأربع عشرة بترتيب الإدارة (3.8) بصفوف size.row-1line:
 * - `filter`: الاسم، وتحته caption بالمختار منها («كل المدينة» أو
 *   «{N} مناطق»)، والعدد «(84)»، وforward — الضغط ينقل إلى مناطقها؛
 *   المدن الصفرية معطلة في الآخر.
 * - `picker`: الاسم وforward، والضغط ينقل إلى مناطقها.
 * - `cities`: Checkbox والاسم؛ أول صف «كل المدن» واختياره يلغي غيره
 *   واختيار مدينة يلغيه.
 * قسمة الملف الأصلية (LocationSheet.tsx) بأمر المالك — الفصل لا الإرساء.
 */
import { t, tf } from "@/application/market/strings";
import type { MarketCityDto } from "@/application/market";
import { MARKET_ICONS } from "./marketIcons";
import {
  areasCountText,
  type LocationFilterSelection,
  type LocationSheetCounts,
  type LocationSheetMode,
} from "./locationSheetTypes";

interface CitiesPageProps {
  mode: LocationSheetMode;
  cities: MarketCityDto[];
  working: LocationFilterSelection;
  cityCount: (cityId: number) => number | null;
  onOpenCity: (city: MarketCityDto) => void;
  onToggleCity: (city: MarketCityDto) => void;
  onSelectAllCities: () => void;
}

export function LocationSheetCitiesPage({
  mode,
  cities,
  working,
  cityCount,
  onOpenCity,
  onToggleCity,
  onSelectAllCities,
}: CitiesPageProps) {
  if (mode === "cities") {
    /* سوق-59 (أمر باقي السوق): «كل المدن» = كل معرّفات المدن المحمّلة فعلاً
     * (كانت القائمة الفارغة تُرسل فيُرفض الطلب)، ومختار حين العدد كامل —
     * وبلا اختيار لا شيء مختار. */
    const allCities = cities.length > 0 && working.cityIds.length === cities.length;
    return (
      <div className="market-loc-list" data-testid="market-loc-cities">
        <button
          type="button"
          className="market-filter-row"
          role="checkbox"
          aria-checked={allCities}
          data-testid="market-loc-all-cities"
          onClick={onSelectAllCities}
        >
          <span
            className={
              allCities ? "market-filter-row__box market-filter-row__box--checked" : "market-filter-row__box"
            }
            aria-hidden="true"
          >
            {allCities ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
          </span>
          <span className="market-filter-row__label">{t("mk.loc.all_cities")}</span>
        </button>
        {cities.map(city => {
          const checked = working.cityIds.includes(city.id);
          return (
            <button
              key={city.id}
              type="button"
              className="market-filter-row"
              role="checkbox"
              aria-checked={checked}
              data-testid={`market-loc-city-${city.id}`}
              onClick={() => onToggleCity(city)}
            >
              <span
                className={
                  checked
                    ? "market-filter-row__box market-filter-row__box--checked"
                    : "market-filter-row__box"
                }
                aria-hidden="true"
              >
                {checked ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
              </span>
              <span className="market-filter-row__label">{city.nameAr}</span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="market-loc-list" data-testid="market-loc-cities">
      {/* سوق-45: المدن الصفرية آخر القائمة (معطلة كما كانت). */}
      {[...cities]
        .sort((a, b) => Number(cityCount(a.id) === 0) - Number(cityCount(b.id) === 0))
        .map(city => {
          const selectedAreas = working.areaIds.filter(id => city.areas.some(area => area.id === id)).length;
          /* سوق-45: «كل المدينة» في السطر الأول فقط إن لم تُفتح منطقة. */
          const whole = working.cityIds.includes(city.id) && selectedAreas === 0;
          const caption = whole
            ? t("mk.loc.whole_city")
            : selectedAreas > 0
              ? areasCountText(selectedAreas, t, tf)
              : null;
          const count = cityCount(city.id);
          const disabled = mode === "filter" && count === 0;
          return (
            <button
              key={city.id}
              type="button"
              className="market-loc-city"
              data-testid={`market-loc-city-${city.id}`}
              disabled={disabled}
              onClick={() => onOpenCity(city)}
            >
              <span className="market-loc-city__name">{city.nameAr}</span>
              {caption ? <span className="market-loc-city__caption">{caption}</span> : null}
              {count !== null ? <span className="market-loc-city__count">({count})</span> : null}
              <span className="market-loc-city__forward" aria-hidden="true">
                ‹
              </span>
            </button>
          );
        })}
    </div>
  );
}
