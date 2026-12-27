/**
 * LocationSheetCityPage — سوق Micro (الموجة 2 — أمر docs/market/orders/wave-2.md
 * الخطوة 5): صفحة المدينة في ورقة الموقع M-08 — الرأس اسم المدينة وزر رجوع،
 * ثم «كل {المدينة}» أول صف (filter يلغي مناطقها المختارة؛ picker يختارها
 * بلا منطقة — «منطقتي» MK-13)، ثم «الأكثر إعلانات» (8 مناطق إعلانات)، ثم
 * «كل المناطق» أبجدياً بعناوين الحروف و«أخرى» آخرها، والمناطق الصفرية
 * مخفية مع «عرض المناطق التي لا إعلانات فيها ({N})». قسمة الملف الأصلية
 * (LocationSheet.tsx) بأمر المالك — الفصل لا الإرساء.
 */
import { ChevronLeft } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import type { MarketCityDto } from "@/application/market";
import { AreaRow, VirtualAreaRows } from "./LocationSheetRows";
import { MARKET_ICONS } from "./marketIcons";
import type {
  AreaRowItem,
  LocationFilterSelection,
  LocationPick,
  LocationSheetMode,
} from "./locationSheetTypes";

interface CityPageProps {
  mode: LocationSheetMode;
  /** سوق-60: المنطقة إلزامية (ورقة الإعلان) — بلا «كل {المدينة}». */
  areaRequired?: boolean;
  city: MarketCityDto;
  whole: boolean;
  topAreas: AreaRowItem[];
  shownAreas: { letter: string | null; area: AreaRowItem }[];
  zeroAreasCount: number;
  showEmptyAreas: boolean;
  query: string;
  scrollTop: number;
  working: LocationFilterSelection;
  onBack: () => void;
  onWholeCity: (cityId: number) => void;
  onToggleArea: (areaId: number) => void;
  onPick?: (pick: LocationPick) => void;
  onShowEmpty: () => void;
}

export function LocationSheetCityPage({
  mode,
  areaRequired = false,
  city,
  whole,
  topAreas,
  shownAreas,
  zeroAreasCount,
  showEmptyAreas,
  query,
  scrollTop,
  working,
  onBack,
  onWholeCity,
  onToggleArea,
  onPick,
  onShowEmpty,
}: CityPageProps) {
  return (
    <div className="market-loc-list market-loc-city-page" data-testid={`market-loc-city-page-${city.id}`}>
      <div className="market-loc-page-head">
        <button type="button" className="market-loc-back" aria-label={t("mk.nav.back")} onClick={onBack}>
          <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {/* سوق-45: رأس الصفحة اسم المدينة نفسها. */}
        <span className="market-loc-page-head__title">{city.nameAr}</span>
      </div>
      {/* «كل {المدينة}»: filter يلغي مناطقها المختارة؛ picker يختار المدينة
       * بلا منطقة (المنطقة اختيارية لـ«منطقتي» — MK-13). سوق-60: ورقة
       * الإعلان وحدها تخفيه — المنطقة فيها إلزامية (S-05.3). */}
      {mode === "picker" && areaRequired ? null : (
        <button
          type="button"
          className="market-filter-row"
          role={mode === "picker" ? "radio" : "checkbox"}
          aria-checked={whole}
          data-testid="market-loc-whole-city"
          onClick={() => {
            if (mode === "picker") {
              onPick?.({ cityId: city.id, areaId: null });
              return;
            }
            onWholeCity(city.id);
          }}
        >
          <span
            className={
              mode === "picker"
                ? "market-filter-row__dot market-filter-row__dot--selected"
                : "market-filter-row__box"
            }
            style={{ visibility: mode === "picker" ? "visible" : undefined }}
            aria-hidden="true"
          >
            {mode !== "picker" && whole ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
          </span>
          <span className="market-filter-row__label">{tf("mk.loc.all_city", { المدينة: city.nameAr })}</span>
        </button>
      )}
      {topAreas.length > 0 ? (
        <>
          <p className="market-loc-group-title">{t("mk.loc.top_areas")}</p>
          {topAreas.map(area => (
            <AreaRow
              key={`top-${area.areaId}`}
              area={area}
              query={query}
              mode={mode}
              checked={working.areaIds.includes(area.areaId)}
              onToggleArea={onToggleArea}
              onPick={onPick}
            />
          ))}
        </>
      ) : null}
      <p className="market-loc-group-title">{t("mk.loc.all_areas")}</p>
      <VirtualAreaRows
        rows={shownAreas}
        mode={mode}
        working={working}
        onToggleArea={onToggleArea}
        onPick={onPick}
        scrollTop={scrollTop}
        query={query}
      />
      {mode === "filter" && zeroAreasCount > 0 && !showEmptyAreas ? (
        <button
          type="button"
          className="market-link-button market-loc-show-empty"
          data-testid="market-loc-show-empty"
          onClick={onShowEmpty}
        >
          {tf("mk.loc.show_empty_areas", { N: String(zeroAreasCount) })}
        </button>
      ) : null}
    </div>
  );
}
