/**
 * LocationSheet — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 5؛ المواصفة M-08 والقرار 9 والكونسبت §7.2): قشرة ورقة المدينة
 * والمنطقة بأوضاعها الثلاثة —
 * - `filter`: فلتر الموقع و«المدينة» في M-01 — مدن كاملة أو مناطق محددة
 *   (متعدد)، مع الأعداد (تُطلب مع كل فتح) وسطر المختار رقائق ب«✕»،
 *   والمناطق الصفرية مخفية مع «عرض المناطق التي لا إعلانات فيها ({N})»،
 *   وشريط «امسح» و«عرض {N} إعلاناً» بسلوك M-05 (العدد المتأخر 300ms
 *   يحسبه فوق معاملات الأب بلا بعد الموقع — والرقم الحالي الأولي؛ بلا
 *   رقم بعد — «عرض النتائج» — حين لا رقم أصلاً أو عند فشل العد).
 * - `picker`: «منطقتي» (MK-13) — مدينة ومنطقة واحدة اختيارية، بلا شريط
 *   أفعال: الاختيار يغلق فوراً (وموقع الإعلان في موجته بالنمط نفسه).
 * - `cities`: «يوصّل إلى» و«يخدم في» — مدن متعددة بلا مناطق، أول صف
 *   «كل المدن» يلغي غيره واختيار مدينة يلغيه، والأساسي «اعتمد».
 * الصفحة الأولى المدن الأربع عشرة بترتيب الإدارة (LocationSheetCitiesPage)،
 * ثم صفحة المدينة (LocationSheetCityPage)، والبحث مثبت في الأعلى بنتائج
 * مسطحة «خلدا · عمان» (LocationSheetSearchResults) بإبراز المطابقة وتطبيع
 * marketText (الاسم اللاتيني يعمل حين تُراجع البيانات — MK-06). الإغلاق
 * (سحب/«✕»/رجوع) لا يطبق: نسخة العمل تُهمل فور الإغلاق وتعود للاختيار
 * المطبق عند الفتح التالي (M-05). قسمة الملف بأمر المالك — الفصل لا
 * الإرساء: الأنواع والمساعدات في locationSheetTypes.ts، والصفوف في
 * LocationSheetRows.tsx، والصفحتان والبحث في ملفاتها الثلاثة.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import type { BrowseListingsParams, MarketCityDto } from "@/application/market";
import { formatViewListingCount } from "./marketFormat";
import { MarketSheet } from "./MarketSheet";
import { useDeferredListingCount } from "./useDeferredListingCount";
import { LocationSheetCitiesPage } from "./LocationSheetCitiesPage";
import { LocationSheetCityPage } from "./LocationSheetCityPage";
import { LocationSheetSearchResults } from "./LocationSheetSearchResults";
import {
  nameMatches,
  TOP_AREAS_LIMIT,
  alphabeticalAreas,
  type AreaRowItem,
  type LocationFilterSelection,
  type LocationSheetCounts,
  type LocationSheetMode,
  type LocationSheetProps,
} from "./locationSheetTypes";

export type {
  LocationFilterSelection,
  LocationPick,
  LocationSheetCounts,
  LocationSheetMode,
  LocationSheetProps,
} from "./locationSheetTypes";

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
  areaRequired = false,
}: LocationSheetProps) {
  /* نسخة العمل: تُطبق ب«عرض {N} إعلاناً» أو «اعتمد» فقط — الإغلاق بلا
   * تطبيق (سحب/«✕»/رجوع النظام) يهملها فوراً وتعود للاختيار المطبق
   * عند كل فتح (M-05: «الإغلاق بلا تطبيق»). */
  const [working, setWorking] = useState<LocationFilterSelection>(selection);
  const [pageCityId, setPageCityId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [showEmptyAreas, setShowEmptyAreas] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);

  /* إعادة الضبط عند الفتح وعند الإغلاق — كلاهما يرجع نسخة العمل للاختيار
   * المطبق. هوية prop الاختيار تتغير مع كل رسم من الأب فلا تدخل
   * الاعتماديات. */
  const openedRef = useRef(false);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const resetWork = () => {
    setWorking(selectionRef.current);
    setPageCityId(null);
    setQuery("");
    setShowEmptyAreas(false);
    setScrollTop(0);
  };
  useEffect(() => {
    if (open && !openedRef.current) resetWork();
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

  /* العد المتأخر 300ms (سلوك M-05): فوق معاملات الأب بلا بعد الموقع ونسخة
   * العمل الحالية (المختار في filter — مدن أو مناطق «أو»).
   * سوق-2 (المرحلة 1-ب): null حين الورقة مغلقة — لا طلبات عد خلف ورقة
   * مغلق أصلاً. */
  const countFilters = useMemo(() => {
    if (mode !== "filter" || countParams === null || !open) return null;
    return {
      ...countParams,
      cityId: null,
      cityIds: working.cityIds,
      areaIds: working.areaIds,
    } satisfies BrowseListingsParams;
  }, [mode, open, countParams, working.cityIds, working.areaIds]);
  const deferred = useDeferredListingCount(countFilters, initialCount);
  /* بلا رقم بعد (لم يصل أول عدد أصلاً) أو عند الفشل: «عرض النتائج» بلا رقم —
   * لا يُدّعى الصفر إلا بعد عدد مؤكد (M-05 «السلوك» — رقم صادق). */
  const applyLabel =
    deferred.failed || deferred.count === null
      ? t("mk.f.view_results")
      : formatViewListingCount(deferred.count);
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
    return { cityHits, areaHits };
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
  const openCity = (city: MarketCityDto) => {
    setPageCityId(city.id);
    setQuery("");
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

  return (
    <MarketSheet
      title={sheetTitle}
      open={open}
      onDismiss={() => {
        resetWork();
        onDismiss();
      }}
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
      {/* سطر المختار رقائق ب«✕» (2.2.3): يظهر حين في الاختيار شيء — أثناء
       * البحث كذلك (المواصفة M-08 §1244)؛ picker وحده بلا سطر (اختيار واحد). */}
      {mode !== "picker" && (working.cityIds.length > 0 || working.areaIds.length > 0) ? (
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
        {searchResults !== null ? (
          <LocationSheetSearchResults
            mode={mode}
            query={query}
            results={searchResults}
            working={working}
            onCityHit={city => {
              if (mode === "picker") openCity(city);
              else if (mode === "cities") {
                setWorking(current => ({
                  cityIds: current.cityIds.includes(city.id)
                    ? current.cityIds.filter(id => id !== city.id)
                    : [...current.cityIds, city.id],
                  areaIds: [],
                }));
              } else wholeCity(city.id);
            }}
            onAreaHit={hit => toggleArea(hit.areaId)}
            onPick={onPick}
          />
        ) : pageCity !== null ? (
          <LocationSheetCityPage
            mode={mode}
            areaRequired={areaRequired}
            city={pageCity}
            /* سوق-45: «كل {المدينة}» مختارة فقط إن كانت المدينة في
             * القائمة ولم تُفتح منطقة منها (toggleArea يُبقي cityIds —
             * ملاحظة 26/12 — فالحالة تُحسم بالعرض لا بالبيان). */
            whole={
              working.cityIds.includes(pageCity.id) &&
              !pageCity.areas.some(area => working.areaIds.includes(area.id))
            }
            topAreas={topAreas}
            shownAreas={shownAreas}
            zeroAreasCount={zeroAreasCount}
            showEmptyAreas={showEmptyAreas}
            query={query}
            scrollTop={scrollTop}
            working={working}
            onBack={() => {
              setPageCityId(null);
              setQuery("");
            }}
            onWholeCity={wholeCity}
            onToggleArea={toggleArea}
            onPick={onPick}
            onShowEmpty={() => setShowEmptyAreas(true)}
          />
        ) : (
          <LocationSheetCitiesPage
            mode={mode}
            cities={cities}
            working={working}
            cityCount={cityCount}
            onOpenCity={openCity}
            onToggleCity={city =>
              setWorking(current => {
                const checked = current.cityIds.includes(city.id);
                return {
                  cityIds: checked
                    ? current.cityIds.filter(id => id !== city.id)
                    : [...current.cityIds, city.id],
                  areaIds: [],
                };
              })
            }
            onSelectAllCities={() =>
              /* سوق-59: كل المدن بمعرّفاتها الفعلية — والضغط عليها مكتملة
               * يفرغها (مربع اختيار). */
              setWorking({
                cityIds:
                  cities.length > 0 && working.cityIds.length === cities.length
                    ? []
                    : cities.map(city => city.id),
                areaIds: [],
              })
            }
          />
        )}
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
