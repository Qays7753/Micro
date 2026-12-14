/**
 * LocationSheet — ورقة المدينة والمنطقة M-08 (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوة 5؛ المواصفة M-08 والقرار 9 والكونسبت
 * §7.2): ثلاثة أوضاع حرفياً كجدول M-08 —
 * - `filter`: فلتر الموقع و«المدينة» في M-01 — مدن كاملة أو مناطق محددة
 *   (متعدد)، مع الأعداد (تُطلب مع كل فتح) وسطر المختار رقائق ب«✕»،
 *   والمناطق الصفرية مخفية مع «عرض المناطق التي لا إعلانات فيها ({N})»،
 *   وشريط «امسح» و«عرض {N} إعلاناً» بسلوك M-05 (العدد المتأخر 300ms
 *   يحسبه فوق معاملات الأب بلا بعد الموقع — والرقم الحالي الأولي).
 * - `picker`: «منطقتي» (MK-13) — مدينة ومنطقة واحدة اختيارية، بلا شريط
 *   أفعال: الاختيار يغلق فوراً (وموقع الإعلان في موجته بالنمط نفسه).
 * - `cities`: «يوصّل إلى» و«يخدم في» — مدن متعددة بلا مناطق، أول صف
 *   «كل المدن» يلغي غيره واختيار مدينة يلغيه، والأساسي «اعتمد».
 * الصفحة الأولى المدن الأربع عشرة بترتيب الإدارة (وتحتها في filter
 * المختار والعدد وforward)، ثم صفحة المدينة («كل {المدينة}» ثم «الأكثر
 * إعلانات» 8 ثم «كل المناطق» أبجدياً بعناوين حروف مثبتة و«أخرى» آخرها)،
 * والبحث مثبت في الأعلى بنتائج مسطحة «خلدا · عمان» بإبراز المطابقة
 * وتطبيع marketText (الاسم اللاتيني يعمل حين تُراجع البيانات — MK-06).
 * القوائم الطويلة (223 صفاً) بعرض افتراضي: نافذة مقصوصة على التمرير
 * بارتفاع صف ثابت — بلا مكتبة جديدة. نصوص المفاتيح من الكتالوج وحده.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, X } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import { normalizeArabicText, type BrowseListingsParams, type MarketCityDto } from "@/application/market";
import { formatViewListingCount } from "./marketFormat";
import { MARKET_ICONS } from "./marketIcons";
import { MarketSheet } from "./MarketSheet";
import { useDeferredListingCount } from "./useDeferredListingCount";

export type LocationSheetMode = "filter" | "picker" | "cities";

/** اختيار فلتر الموقع (M-03/M-04): مدن كاملة أو مناطق محددة — «أو» بينهما. */
export interface LocationFilterSelection {
  cityIds: number[];
  areaIds: number[];
}

/** اختيار واحد (picker): مدينة ومنطقة اختيارية («منطقتي» — MK-13). */
export interface LocationPick {
  cityId: number;
  areaId: number | null;
}

/** أعداد الموقع من facets: مدينة ثم منطقة (تعاد مع كل فتح في filter). */
export interface LocationSheetCounts {
  cities: Map<number, number>;
  areas: Map<number, number>;
}

export interface LocationSheetProps {
  mode: LocationSheetMode;
  open: boolean;
  onDismiss: () => void;
  /** القائمة الكاملة (14 مدينة بمناطقها) — من marketCities() المحملة مرة. */
  cities: MarketCityDto[];
  /** الأعداد — filter وحده (M-08 «الأداء»). */
  counts?: LocationSheetCounts | null;
  /** الاختيار المطبق حالياً (filter/cities) — نسخة العمل تعمل فوقه. */
  selection?: LocationFilterSelection;
  onApply?: (selection: LocationFilterSelection) => void;
  /** picker: الاختيار يغلق فوراً (بلا شريط أفعال). */
  onPick?: (pick: LocationPick) => void;
  /** العنوان (الافتراضي «الموقع»؛ «أين مشروعك؟» لسؤال «منطقتي»). */
  title?: string;
  /** معاملات الأب المطبقة بلا بعد الموقع (filter): فوقها يحسب العد المتأخر. */
  countParams?: BrowseListingsParams | null;
  /** الرقم الحالي الأولي (العدد الكلي الحالي للشبكة) يظهر قبل أول تحديث. */
  initialCount?: number | null;
}

const TOP_AREAS_LIMIT = 8;
const VIRTUAL_ROW_HEIGHT = 48;
const VIRTUAL_WINDOW = 14;
const VIRTUAL_OVERSCAN = 6;

/** تطابق الاسم — العربي دائماً واللاتيني إن روجعت البيانات (MK-06). */
function nameMatches(query: string, nameAr: string, nameLatin: string | null): boolean {
  const normalized = normalizeArabicText(query);
  if (normalized === "") return true;
  if (normalizeArabicText(nameAr).includes(normalized)) return true;
  return nameLatin !== null && nameLatin.trim() !== "" && normalizeArabicText(nameLatin).includes(normalized);
}

/** مواضع الاسم الأصلي المقابلة لأول تطابق مطبّع (الإبراز body-strong). */
function highlightRange(name: string, query: string): [number, number] | null {
  const normalized = normalizeArabicText(query);
  if (normalized === "") return null;
  /* كل محرف أصلي يقابل محرفاً مطبعاً واحداً في الحالة السائدة (بلا تشكيل). */
  const chars: { flat: string; index: number }[] = [];
  for (let i = 0; i < name.length; i += 1) {
    const ch = name[i]!;
    if (/[\u064B-\u0652]/.test(ch)) continue; /* تشكيل يُهمل */
    chars.push({ flat: normalizeArabicText(ch), index: i });
  }
  const flattened = chars.map(part => part.flat).join("");
  const at = flattened.indexOf(normalized);
  if (at < 0) return null;
  const start = chars[at]?.index ?? 0;
  const end = chars[at + normalized.length - 1]?.index ?? start;
  return [start, Math.max(start + 1, end + 1)];
}

function HighlightedName({ name, query }: { name: string; query: string }) {
  const range = highlightRange(name, query);
  if (range === null) return <>{name}</>;
  const [start, end] = range;
  return (
    <>
      {name.slice(0, start)}
      <b className="market-loc-match">{name.slice(start, end)}</b>
      {name.slice(end)}
    </>
  );
}

function areasCountText(count: number): string {
  if (count === 1) return t("mk.loc.one_area");
  if (count === 2) return t("mk.loc.two_areas");
  return tf("mk.loc.n_areas", { N: String(count) });
}

interface AreaRowItem {
  city: MarketCityDto;
  areaId: number;
  areaName: string;
  count: number;
}

/** ترتيب المناطق أبجدياً و«أخرى» آخرها — مع عناوين الحروف عند تغيرها. */
function alphabeticalAreas(areas: AreaRowItem[]): { letter: string | null; area: AreaRowItem }[] {
  const sorted = [...areas].sort((a, b) => {
    if (a.areaName === "أخرى") return 1;
    if (b.areaName === "أخرى") return -1;
    return a.areaName.localeCompare(b.areaName, "ar");
  });
  const out: { letter: string | null; area: AreaRowItem }[] = [];
  let lastLetter: string | null = null;
  for (const area of sorted) {
    const letter = area.areaName.slice(0, 1);
    const changed = letter !== lastLetter && area.areaName !== "أخرى";
    out.push({ letter: changed ? letter : null, area });
    lastLetter = letter;
  }
  return out;
}

interface AreaRowProps {
  area: AreaRowItem;
  query: string;
  mode: LocationSheetMode;
  checked: boolean;
  onToggleArea: (areaId: number) => void;
  onPick?: (pick: LocationPick) => void;
}

function AreaRow({ area, query, mode, checked, onToggleArea, onPick }: AreaRowProps) {
  const disabled = mode === "filter" && area.count === 0;
  const showCount = mode === "filter";
  return (
    <button
      type="button"
      className={disabled ? "market-filter-row market-filter-row--disabled" : "market-filter-row"}
      role={mode === "picker" ? "radio" : "checkbox"}
      aria-checked={checked}
      aria-disabled={disabled === true ? true : undefined}
      disabled={disabled === true}
      data-testid={`market-loc-area-${area.areaId}`}
      onClick={() => {
        if (mode === "picker") {
          onPick?.({ cityId: area.city.id, areaId: area.areaId });
          return;
        }
        onToggleArea(area.areaId);
      }}
    >
      <span
        className={mode === "picker" ? "market-filter-row__dot" : "market-filter-row__box"}
        aria-hidden="true"
      >
        {mode !== "picker" && checked ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
      </span>
      <span className="market-filter-row__label">
        <HighlightedName name={area.areaName} query={query} />
      </span>
      {showCount ? <span className="market-filter-row__count">({area.count})</span> : null}
    </button>
  );
}

export function LocationSheet({
  mode,
  open,
  onDismiss,
  cities,
  counts = null,
  selection = { cityIds: [], areaIds: [] },
  onApply,
  onPick,
  title,
  countParams = null,
  initialCount = null,
}: LocationSheetProps) {
  /* نسخة العمل: تُطبق ب«عرض {N} إعلاناً» أو «اعتمد» فقط — الإغلاق بلا
   * تطبيق (سحب/«✕»/رجوع) ينساها (M-05). */
  const [working, setWorking] = useState<LocationFilterSelection>(selection);
  const [pageCityId, setPageCityId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [showEmptyAreas, setShowEmptyAreas] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);

  /* إعادة الضبط عند الفتح فقط (لا عند كل رسم — هوية prop الاختيار تتغير
   * مع كل رسم من الأب فلا تدخل الاعتماديات). */
  const openedRef = useRef(false);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  useEffect(() => {
    if (open && !openedRef.current) {
      setWorking(selectionRef.current);
      setPageCityId(null);
      setQuery("");
      setShowEmptyAreas(false);
      setScrollTop(0);
    }
    openedRef.current = open;
  }, [open]);

  const pageCity = cities.find(city => city.id === pageCityId) ?? null;
  const sheetTitle = title ?? t("mk.loc.sheet_title");

  const onSystemBack = useMemo(
    () => () => {
      if (pageCityId !== null) {
        setPageCityId(null);
        setQuery("");
        return true;
      }
      return false;
    },
    [pageCityId],
  );

  const areaCount = (areaId: number) => (counts === null ? null : (counts.areas.get(areaId) ?? 0));
  const cityCount = (cityId: number) => (counts === null ? null : (counts.cities.get(cityId) ?? 0));

  const flatAreas = useMemo<AreaRowItem[]>(() => {
    const out: AreaRowItem[] = [];
    for (const city of cities) {
      for (const area of city.areas) {
        out.push({ city, areaId: area.id, areaName: area.nameAr, count: areaCount(area.id) ?? 0 });
      }
    }
    return out;
  }, [cities, counts]);

  /* العد المتأخر 300ms (سلوك M-05): فوق معاملات الأب بلا بعد الموقع وبنسخة
   * العمل الحالية (المختار في filter — مدن أو مناطق «أو»). */
  const countFilters = useMemo(() => {
    if (mode !== "filter" || countParams === null) return null;
    return {
      ...countParams,
      cityId: null,
      cityIds: working.cityIds,
      areaIds: working.areaIds,
    } satisfies BrowseListingsParams;
  }, [mode, countParams, working.cityIds, working.areaIds]);
  const deferred = useDeferredListingCount(countFilters, initialCount);
  const applyLabel = deferred.failed ? t("mk.f.view_results") : formatViewListingCount(deferred.count ?? 0);
  const applyDisabled = deferred.count === 0 && !deferred.failed;

  const searchResults = useMemo(() => {
    const trimmed = query.trim();
    if (trimmed === "") return null;
    const areaHits = flatAreas
      .filter(entry => {
        const area = entry.city.areas.find(a => a.id === entry.areaId);
        return nameMatches(trimmed, entry.areaName, area?.nameLatin ?? null);
      })
      .slice(0, 20);
    const cityHits = cities.filter(city => nameMatches(trimmed, city.nameAr, city.nameLatin)).slice(0, 14);
    return { areaHits, cityHits };
  }, [query, flatAreas, cities]);

  const toggleArea = (areaId: number) => {
    setWorking(current => ({
      cityIds: current.cityIds,
      areaIds: current.areaIds.includes(areaId)
        ? current.areaIds.filter(id => id !== areaId)
        : [...current.areaIds, areaId],
    }));
  };
  const wholeCity = (cityId: number) => {
    const city = cities.find(c => c.id === cityId);
    setWorking(current => ({
      cityIds: current.cityIds.includes(cityId) ? current.cityIds : [...current.cityIds, cityId],
      areaIds: current.areaIds.filter(id => !city?.areas.some(area => area.id === id)),
    }));
  };
  const removeCity = (cityId: number) => {
    const city = cities.find(c => c.id === cityId);
    setWorking(current => ({
      cityIds: current.cityIds.filter(id => id !== cityId),
      areaIds: current.areaIds.filter(id => !city?.areas.some(area => area.id === id)),
    }));
  };

  /* صفحة المدينة: computed في جسم المكوّن (لا شروط على الـhooks). */
  const pageAreas = useMemo(
    () =>
      pageCity === null
        ? []
        : pageCity.areas.map(area => ({
            city: pageCity,
            areaId: area.id,
            areaName: area.nameAr,
            count: areaCount(area.id) ?? 0,
          })),
    [pageCity, counts],
  );
  const topAreas = useMemo(() => {
    if (counts === null || pageCity === null) return [] as AreaRowItem[];
    return [...pageAreas]
      .sort((a, b) => b.count - a.count)
      .filter(area => area.count > 0)
      .slice(0, TOP_AREAS_LIMIT);
  }, [counts, pageAreas, pageCity]);
  const zeroAreasCount = useMemo(
    () =>
      mode === "filter" && counts !== null && pageCity !== null
        ? pageAreas.filter(area => area.count === 0).length
        : 0,
    [mode, counts, pageAreas, pageCity],
  );
  const shownAreas = useMemo(() => {
    if (pageCity === null) return [];
    const base =
      mode === "filter" && counts !== null && !showEmptyAreas
        ? pageAreas.filter(area => area.count > 0 || working.areaIds.includes(area.areaId))
        : pageAreas;
    return alphabeticalAreas(base);
  }, [pageCity, mode, counts, showEmptyAreas, pageAreas, working.areaIds]);

  const renderCitiesPage = () => {
    if (mode === "cities") {
      const allCities = working.cityIds.length === 0;
      return (
        <div className="market-loc-list" data-testid="market-loc-cities">
          <button
            type="button"
            className="market-filter-row"
            role="checkbox"
            aria-checked={allCities}
            data-testid="market-loc-all-cities"
            onClick={() => setWorking({ cityIds: [], areaIds: [] })}
          >
            <span
              className={
                allCities
                  ? "market-filter-row__box market-filter-row__box--checked"
                  : "market-filter-row__box"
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
                onClick={() =>
                  setWorking(current => ({
                    cityIds: checked
                      ? current.cityIds.filter(id => id !== city.id)
                      : [...current.cityIds, city.id],
                    areaIds: [],
                  }))
                }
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
        {cities.map(city => {
          const selectedAreas = working.areaIds.filter(id => city.areas.some(area => area.id === id)).length;
          const whole = working.cityIds.includes(city.id);
          const caption = whole
            ? t("mk.loc.whole_city")
            : selectedAreas > 0
              ? areasCountText(selectedAreas)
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
              onClick={() => {
                setPageCityId(city.id);
                setQuery("");
              }}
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
  };

  const renderCityPage = (city: MarketCityDto) => {
    const whole = working.cityIds.includes(city.id);
    return (
      <div className="market-loc-list market-loc-city-page" data-testid={`market-loc-city-page-${city.id}`}>
        <div className="market-loc-page-head">
          <button
            type="button"
            className="market-loc-back"
            aria-label={t("mk.nav.back")}
            onClick={() => {
              setPageCityId(null);
              setQuery("");
            }}
          >
            <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        {/* «كل {المدينة}»: filter يلغي مناطقها المختارة؛ picker يختار المدينة
         * بلا منطقة (المنطقة اختيارية لـ«منطقتي» — MK-13). */}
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
            wholeCity(city.id);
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
                onToggleArea={toggleArea}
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
          onToggleArea={toggleArea}
          onPick={onPick}
          scrollTop={scrollTop}
          query={query}
        />
        {mode === "filter" && zeroAreasCount > 0 && !showEmptyAreas ? (
          <button
            type="button"
            className="market-link-button market-loc-show-empty"
            data-testid="market-loc-show-empty"
            onClick={() => setShowEmptyAreas(true)}
          >
            {tf("mk.loc.show_empty_areas", { N: String(zeroAreasCount) })}
          </button>
        ) : null}
      </div>
    );
  };

  const renderSearch = () => {
    const results = searchResults!;
    const hasResults = results.cityHits.length > 0 || results.areaHits.length > 0;
    return (
      <div className="market-loc-list" data-testid="market-loc-search-results">
        {results.cityHits.map(city => (
          <button
            key={`sc-${city.id}`}
            type="button"
            className="market-loc-flat"
            data-testid={`market-loc-flat-city-${city.id}`}
            onClick={() => {
              if (mode === "picker") {
                setPageCityId(city.id);
                setQuery("");
                return;
              }
              if (mode === "cities") {
                setWorking(current => ({
                  cityIds: current.cityIds.includes(city.id)
                    ? current.cityIds.filter(id => id !== city.id)
                    : [...current.cityIds, city.id],
                  areaIds: [],
                }));
                return;
              }
              wholeCity(city.id);
            }}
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
              toggleArea(hit.areaId);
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
  };

  const bodyContent =
    searchResults !== null
      ? renderSearch()
      : pageCity !== null
        ? renderCityPage(pageCity)
        : renderCitiesPage();

  return (
    <MarketSheet
      title={sheetTitle}
      open={open}
      onDismiss={onDismiss}
      onSystemBack={onSystemBack}
      pages={true}
      testId="market-location-sheet"
    >
      <div className="market-loc-search" data-testid="market-loc-search">
        <input
          type="text"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setPageCityId(null);
          }}
          placeholder={
            mode === "cities"
              ? t("mk.loc.search_cities")
              : pageCity === null
                ? t("mk.loc.search")
                : tf("mk.loc.search_in_city", { المدينة: pageCity.nameAr })
          }
          aria-label={mode === "cities" ? t("mk.loc.search_cities") : t("mk.loc.search")}
        />
      </div>
      {mode !== "picker" && query === "" && (working.cityIds.length > 0 || working.areaIds.length > 0) ? (
        <div className="market-applied-row market-loc-selected" data-testid="market-loc-selected">
          {working.cityIds.map(cityId => {
            const city = cities.find(c => c.id === cityId);
            if (city === undefined) return null;
            return (
              <span key={`c-${cityId}`} className="market-chip market-chip--selected market-applied-chip">
                <span className="market-chip__label">{city.nameAr}</span>
                <button
                  type="button"
                  className="market-chip__remove"
                  aria-label={tf("mk.f.remove_filter", { الفلتر: city.nameAr })}
                  onClick={() => removeCity(cityId)}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </span>
            );
          })}
          {working.areaIds.map(areaId => {
            const hit = flatAreas.find(a => a.areaId === areaId);
            if (hit === undefined) return null;
            return (
              <span key={`a-${areaId}`} className="market-chip market-chip--selected market-applied-chip">
                <span className="market-chip__label">{hit.areaName}</span>
                <button
                  type="button"
                  className="market-chip__remove"
                  aria-label={tf("mk.f.remove_filter", { الفلتر: hit.areaName })}
                  onClick={() => toggleArea(areaId)}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}
      <div
        className="market-loc-scroll"
        data-testid="market-loc-scroll"
        onScroll={event => setScrollTop((event.target as HTMLDivElement).scrollTop)}
      >
        {bodyContent}
      </div>
      {mode === "filter" ? (
        <div className="market-sheet-actions" data-testid="market-loc-actions">
          {working.cityIds.length > 0 || working.areaIds.length > 0 ? (
            <button
              type="button"
              className="market-link-button"
              onClick={() => setWorking({ cityIds: [], areaIds: [] })}
            >
              {t("mk.f.clear")}
            </button>
          ) : null}
          <button
            type="button"
            className="market-loc-apply"
            data-testid="market-loc-apply"
            disabled={applyDisabled}
            onClick={() => onApply?.(working)}
          >
            {applyLabel}
          </button>
        </div>
      ) : null}
      {mode === "cities" ? (
        <div className="market-sheet-actions" data-testid="market-loc-actions">
          <button
            type="button"
            className="market-loc-apply"
            data-testid="market-loc-apply"
            onClick={() => onApply?.(working)}
          >
            {t("mk.loc.confirm")}
          </button>
        </div>
      ) : null}
    </MarketSheet>
  );
}

/** نافذة مقصوصة على التمرير (223 صفاً بلا مكتبة جديدة — M-08 الأداء):
 * ارتفاع صف ثابت 48px، وتُعرض نافذة الصفوف حول scrollTop مع فراغين علوياً
 * وسفلياً بارتفاعين صحيحين (فرق القياس عن مكتبة كاملة موثق في تقرير
 * الموجة)، وعناوين الحروف تثبت داخل النافذة. */
interface VirtualAreaRowsProps {
  rows: { letter: string | null; area: AreaRowItem }[];
  mode: LocationSheetMode;
  working: LocationFilterSelection;
  onToggleArea: (areaId: number) => void;
  onPick?: (pick: LocationPick) => void;
  scrollTop: number;
  query: string;
}

function VirtualAreaRows({
  rows,
  mode,
  working,
  onToggleArea,
  onPick,
  scrollTop,
  query,
}: VirtualAreaRowsProps) {
  const first = Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
  const windowSize = VIRTUAL_WINDOW + VIRTUAL_OVERSCAN * 2;
  const visible = rows.slice(first, first + windowSize);
  const topSpacer = first * VIRTUAL_ROW_HEIGHT;
  const bottomSpacer = Math.max(0, (rows.length - (first + visible.length)) * VIRTUAL_ROW_HEIGHT);
  return (
    <div
      className="market-loc-virtual"
      data-testid="market-loc-virtual"
      style={{ minHeight: `${rows.length * VIRTUAL_ROW_HEIGHT}px` }}
    >
      {topSpacer > 0 ? <div style={{ height: `${topSpacer}px` }} aria-hidden="true" /> : null}
      {visible.map((row, index) =>
        row.letter !== null ? (
          <p key={`l-${row.letter}-${first + index}`} className="market-loc-letter">
            {row.letter}
          </p>
        ) : (
          <AreaRow
            key={`a-${row.area.areaId}`}
            area={row.area}
            query={query}
            mode={mode}
            checked={working.areaIds.includes(row.area.areaId)}
            onToggleArea={onToggleArea}
            onPick={onPick}
          />
        ),
      )}
      {bottomSpacer > 0 ? <div style={{ height: `${bottomSpacer}px` }} aria-hidden="true" /> : null}
    </div>
  );
}
