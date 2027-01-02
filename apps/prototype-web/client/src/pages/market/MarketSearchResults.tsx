/**
 * M-04 — النتائج (الموجة 1 + الموجة 2 أمر wave-2.md الخطوة 6؛ مواصفة
 * الشاشات M-04 والكونسبت §4/§10.3): نتائج البحث من كل السوق أو داخل قسم،
 * بسطر البحث المعتمد «بحث: {النص}» مع مسح (K1.3)، وصف الفلاتر (2.2.3)
 * والسطر المطبق وسطر النتائج بعدد aria-live وزر الترتيب (M-07) — كلها في
 * MarketFilterBar؛ الفلاتر في الرابط (§10.2-7) تُقرأ وتُكتب فيه، والشبكة
 * تُستبدل بهياكل عند كل تطبيق ويعود التمرير لأولها. والبحث داخل قسم بسطر
 * «النتائج في {القسم} فقط.» وزر «ابحث في كل السوق». حالات الفراغ: «لا
 * نتائج لـ"{النص}".» مع «تصفح الأقسام»، و«لا نتائج بهذه الفلاتر.» مع
 * «امسح الكل» عند فلاتر مطبقة. TabBar ظاهر (قرار 21).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { ChevronLeft, X } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import {
  browseV2Categories,
  browseV2Listings,
  marketCategoryProperties,
  readMarketFilters,
  writeMarketFilters,
  type AppliedMarketFilters,
  type BrowseListingCardDto,
  type MarketPropertyRefDto,
  writePendingAction,
  browseV2Facets,
  removeToSeeLabel,
  resetAllFilters,
} from "@/application/market";
import {
  browseCardToCardData,
  clearDimension,
  hydrateSavedCards,
  useSavedListings,
  useMarketReturnMemory,
} from "@/components/market";
import { useNetworkSession } from "@/app/useNetworkSession";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";
import { Button, EmptyState } from "@/components/primitives";
import {
  ListingGrid,
  MarketFilterBar,
  type FilterBarContext,
  type ListingCardData,
} from "@/components/market";

const PAGE_SIZE = 20;

export default function MarketSearchResults() {
  const searchParams = useSearch();
  const [location, navigate] = useLocation();
  const { session, signIn } = useNetworkSession();
  /* سوق-34: الحفظ من البطاقة في نتائج البحث — الحالة المشتركة نفسها. */
  const savedListings = useSavedListings(session);
  const [saveLogin, setSaveLogin] = useState(false);
  /* سوق-46: مخرج النتيجة الفارغة — يُطلب فقط عند فراغ بفلاتر مطبقة. */
  const [emptyExit, setEmptyExit] = useState<{
    dimension: Parameters<typeof removeToSeeLabel>[0];
    count: number;
  } | null>(null);
  const onSaveCard = useCallback(
    (listing: { id: string }) => {
      if (!session.authenticated) {
        writePendingAction({ listingId: listing.id, action: "save" });
        setSaveLogin(true);
        return;
      }
      savedListings.toggleSave(listing.id);
    },
    [session.authenticated, savedListings],
  );
  const params = new URLSearchParams(searchParams);
  const query = (params.get("q") ?? "").trim();
  const scope = params.get("scope") === "latest" ? "latest" : "search";
  const filters = useMemo(() => readMarketFilters(params), [searchParams]);

  const [categoryName, setCategoryName] = useState<string | null>(null);
  /* سوق-39: خريطة أسماء كل الأقسام والفروع — سطر الفلاتر المطبقة
   * يعرض أسماء لا معرفات، والاسم الغائب لا يعرض شيئاً حتى يصل. */
  const [categoryNames, setCategoryNames] = useState<Map<number, string>>(new Map());
  const [properties, setProperties] = useState<MarketPropertyRefDto[]>([]);
  const [categoryIds, setCategoryIds] = useState<number[]>([]);
  const [listings, setListings] = useState<ListingCardData[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان M-04/M-06 الثابت من الكتالوج (نتائج التصفح والبحث). */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.results"));
  }, []);

  useEffect(() => {
    browseV2Categories()
      .then(result => {
        setCategoryIds(result.categories.filter(node => node.parentId === null).map(node => node.id));
        setCategoryNames(new Map(result.categories.map(node => [node.id, node.nameFull] as const)));
        setCategoryName(result.categories.find(node => node.id === filters.categoryIds[0])?.nameFull ?? null);
      })
      .catch(() => setCategoryName(null));
  }, [filters.categoryIds]);

  useEffect(() => {
    if (filters.categoryIds.length !== 1) {
      setProperties([]);
      return;
    }
    let cancelled = false;
    marketCategoryProperties(filters.categoryIds[0]!)
      .then(result => {
        if (!cancelled) setProperties(result);
      })
      .catch(() => {
        if (!cancelled) setProperties([]);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.categoryIds]);

  /* معاملات الشبكة الكاملة من الفلاتر المطبقة (§10.3). */
  const listingParams = useMemo(
    () => ({
      q: query === "" ? null : query,
      categoryIds: filters.categoryIds.length > 0 ? filters.categoryIds : null,
      /* سوق-42: الفرع المختار من سياق البحث يُرسل فعلاً — كان يُقرأ من
       * الرابط ولا يصل الخادم فتعود نتائج السوق كله. */
      subcategoryId: filters.subcategoryId,
      cityIds: filters.cityIds.length > 0 ? filters.cityIds : null,
      areaIds: filters.areaIds.length > 0 ? filters.areaIds : null,
      deliverCityIds: filters.deliverCityIds.length > 0 ? filters.deliverCityIds : null,
      paymentMethods: filters.paymentMethods.length > 0 ? filters.paymentMethods : null,
      priceModes: filters.priceModes.length > 0 ? filters.priceModes : null,
      conditions: filters.conditions.length > 0 ? filters.conditions : null,
      availabilities: filters.availabilities.length > 0 ? filters.availabilities : null,
      postedWithin: filters.postedWithin,
      propertyValueIds: filters.propertyValueIds.length > 0 ? filters.propertyValueIds : null,
      verifiedOnly: filters.verifiedOnly,
      madeInJordan: filters.madeInJordan,
      sort: filters.sort,
      myCity: filters.myCityId,
      myArea: filters.myAreaId,
      vendorId: filters.vendorId,
      limit: PAGE_SIZE,
    }),
    [query, filters],
  );

  /* سوق-48: زر تبويب السوق من الخارج يعود هنا بمكانه وتمريره. */
  useMarketReturnMemory(location, searchParams, state === "ready" && listings.length > 0);

  /* سوق-50: تجاهل رد طلب أقدم من آخر طلب — تبديل سريع بين فلترين ورد
   * الأول متأخر لا يطغى على نتائج الثاني. */
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    setMore("idle");
    setState("loading");
    /* تحديث الشبكة بهياكل عند كل تطبيق وموضع التمرير يعود لأولها (2.2.3). */
    setListings([]);
    window.scrollTo(0, 0);
    browseV2Listings(listingParams)
      .then(result => {
        if (seq !== loadSeq.current) return;
        setListings(result.items.map(browseCardToCardData));
        hydrateSavedCards(result.items);
        setTotal(result.total);
        setNextCursor(result.nextCursor);
        setState("ready");
      })
      .catch(() => {
        if (seq !== loadSeq.current) return;
        setState("error");
      });
  }, [listingParams]);

  useEffect(() => {
    void load();
  }, [load]);

  const onLoadMore = useCallback(() => {
    if (nextCursor === null || more === "loading") return;
    const seq = loadSeq.current;
    setMore("loading");
    browseV2Listings({ ...listingParams, cursor: nextCursor })
      .then(result => {
        if (seq !== loadSeq.current) return;
        setListings(current => [...current, ...result.items.map(browseCardToCardData)]);
        hydrateSavedCards(result.items);
        setNextCursor(result.nextCursor);
        setMore("idle");
      })
      .catch(() => {
        setMore("error");
      });
  }, [listingParams, nextCursor, more]);

  useEffect(() => {
    if (state !== "ready" || listings.length > 0 || !hasFilters) {
      setEmptyExit(null);
      return;
    }
    let alive = true;
    browseV2Facets(listingParams)
      .then(facets => {
        if (alive) setEmptyExit(facets.noResultsExit);
      })
      .catch(() => {
        if (alive) setEmptyExit(null);
      });
    return () => {
      alive = false;
    };
  }, [state, listings.length, listingParams]);

  const onOpenListing = useCallback(
    (listing: ListingCardData) => {
      navigate(`/market/listing/${listing.id}`);
    },
    [navigate],
  );

  /* كتابة الفلاتر في الرابط (§10.2-7): q وscope يبقيان معها. */
  const onFiltersChange = useCallback(
    (next: AppliedMarketFilters) => {
      const target = new URLSearchParams();
      if (query !== "") target.set("q", query);
      if (scope === "latest" && query === "") target.set("scope", "latest");
      writeMarketFilters(target, next);
      const search = target.toString();
      navigate(`/market/search${search === "" ? "" : `?${search}`}`);
    },
    [navigate, query, scope],
  );

  const filterContext: FilterBarContext = useMemo(
    () => ({
      showCategory: true,
      showCondition: true,
      showJordan: true,
      services: false,
      properties,
      categoryIds,
      categoryName: id => categoryNames.get(id) ?? null,
      /* سوق-37: الأعداد داخل نتائج البحث الجاري — القسم فلتر عادي هنا
       * (يُرسل بcategoryIds أعلاه)؛ النص والمورد من الرابط. */
      categoryId: null,
      q: query === "" ? null : query,
      vendorId: filters.vendorId,
    }),
    [properties, categoryIds, categoryNames, query, filters.vendorId],
  );

  const hasFilters =
    filters.categoryIds.length > 0 ||
    filters.cityIds.length > 0 ||
    filters.areaIds.length > 0 ||
    filters.deliverCityIds.length > 0 ||
    filters.paymentMethods.length > 0 ||
    filters.priceModes.length > 0 ||
    filters.conditions.length > 0 ||
    filters.availabilities.length > 0 ||
    filters.postedWithin !== null ||
    filters.propertyValueIds.length > 0 ||
    filters.verifiedOnly ||
    filters.madeInJordan;
  /* سوق-30: إعلانات مورد واحد — العنوان باسمه من معامل الرابط
   * (vendorName يبقى عبر writeMarketFilters — يحدّث مفاتيحه وحدها). */
  const vendorName = params.get("vendorName");
  const title =
    filters.vendorId !== null && vendorName !== null
      ? tf("mk.s.vendor_listings", { الاسم: vendorName })
      : scope === "latest" && query === ""
        ? t("mk.s.latest")
        : t("mk.s.results");

  return (
    <section className="micro-page market-search-results" data-testid="market-search-results">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => {
            /* سوق-42: الرجوع من بحث داخل قسم يعيد القسم بفرعه المختار. */
            if (scope !== "latest" && filters.categoryIds.length === 1) {
              const subSuffix = filters.subcategoryId !== null ? `?sub=${filters.subcategoryId}` : "";
              navigate(`/market/category/${filters.categoryIds[0]}${subSuffix}`);
              return;
            }
            navigate(scope === "latest" ? "/market" : "/market/search/panel");
          }}
          aria-label={t("mk.nav.back")}
        >
          <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{title}</h1>
      </div>

      {query !== "" ? (
        <div className="market-search-line">
          <span>{tf("mk.results.search_line", { النص: query })}</span>
          <button
            type="button"
            className="market-search-line__clear"
            onClick={() => {
              /* سوق-42: «✕» يمسح النص المكتوب وحده — الفلاتر المعتمدة
               * (والقسم وفرعه) تبقى كما هي في الرابط. */
              const target = new URLSearchParams();
              if (scope === "latest") target.set("scope", "latest");
              writeMarketFilters(target, filters);
              const search = target.toString();
              navigate(`/market/search${search === "" ? "" : `?${search}`}`);
            }}
            aria-label={t("mk.search.clear")}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {categoryName !== null ? (
        <div className="market-search-scope">
          <span>{tf("mk.results.in_category_only", { القسم: categoryName })}</span>
          <Button
            action="quiet"
            onClick={() => {
              /* سوق-42: الفلاتر العامة (الموقع والتوصيل والدفع) تبقى —
               * فلاتر القسم وحدها تزول: القسم والفرع وقيم الخصائص. */
              const target = new URLSearchParams();
              if (query !== "") target.set("q", query);
              writeMarketFilters(target, {
                ...filters,
                categoryIds: [],
                subcategoryId: null,
                propertyValueIds: [],
              });
              const search = target.toString();
              navigate(`/market/search${search === "" ? "" : `?${search}`}`);
            }}
          >
            {t("mk.results.search_all_market")}
          </Button>
        </div>
      ) : null}

      {/* صف الفلاتر (2.2.3) والسطر المطبق وسطر النتائج وزر الترتيب (M-07). */}
      <MarketFilterBar
        filters={filters}
        onFiltersChange={onFiltersChange}
        context={filterContext}
        total={total}
        testId="market-search-filters"
      />

      {state === "loading" ? (
        <ListingGrid
          listings={[]}
          initialLoading={true}
          hasMore={false}
          moreLoading={false}
          moreError={false}
          onOpenListing={onOpenListing}
          onLoadMore={() => undefined}
        />
      ) : null}

      {state === "error" ? (
        <EmptyState
          title={t("mk.load.error_title")}
          description={t("mk.load.error_hint")}
          action={
            <Button action="secondary" onClick={() => void load()}>
              {t("mk.load.retry")}
            </Button>
          }
        />
      ) : null}

      {state === "ready" && listings.length === 0 ? (
        query !== "" && !hasFilters ? (
          <EmptyState
            title={tf("mk.empty.no_results", { النص: query })}
            description={t("mk.empty.no_results_hint")}
            action={
              <Button action="secondary" onClick={() => navigate("/market/categories")}>
                {t("mk.s.all_categories")}
              </Button>
            }
          />
        ) : (
          /* «لا نتائج بهذه الفلاتر.» (M-03/M-04) — سوق-46: زر الخادم
           * «أزل "{الفلتر}" لترى {N}» و«امسح الفلاتر» الذي يبقي القسم
           * والفرع ونص البحث (q يعاد كتابته في onFiltersChange). */
          <EmptyState
            title={t("mk.empty.no_filters")}
            action={
              <>
                {emptyExit !== null && emptyExit.count > 0 ? (
                  <Button
                    action="create"
                    onClick={() => onFiltersChange(clearDimension(filters, emptyExit.dimension))}
                  >
                    {removeToSeeLabel(emptyExit.dimension, emptyExit.count)}
                  </Button>
                ) : null}
                <Button action="secondary" onClick={() => onFiltersChange(resetAllFilters(filters))}>
                  {t("mk.a.clear_filters")}
                </Button>
              </>
            }
          />
        )
      ) : null}

      {state === "ready" && listings.length > 0 ? (
        <>
          {savedListings.saveError !== null ? (
            <p className="market-save-error" role="alert">
              {savedListings.saveError}
            </p>
          ) : null}
          <ListingGrid
            listings={listings}
            initialLoading={false}
            hasMore={nextCursor !== null && more !== "error"}
            moreLoading={more === "loading"}
            moreError={more === "error"}
            onOpenListing={onOpenListing}
            onLoadMore={() => void onLoadMore()}
            savedOf={listing => savedListings.isSaved(listing.id)}
            noticeOf={listing =>
              savedListings.isJustSaved(listing.id) ? { label: t("mk.card.saved_notice") } : null
            }
            onSave={onSaveCard}
          />
          {/* مساحة أسفل الشريط (قرار 21). */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
      {/* سوق-34: الزائر يضغط الحفظ في نتائج البحث — ورقة الدخول بعنوان
       * الحفظ، وبعد الدخول يُنفَّذ الفعل المعلَّق بلا ضغطة ثانية. */}
      {saveLogin ? (
        <LoginSheet
          open
          onDismiss={() => setSaveLogin(false)}
          action="save"
          onSignIn={() => {
            setSaveLogin(false);
            signIn(location);
          }}
        />
      ) : null}
    </section>
  );
}
