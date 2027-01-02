/**
 * M-03 — القسم (الموجة 1 + الموجة 2 أمر wave-2.md الخطوة 6؛ مواصفة
 * الشاشات M-03 والكونسبت §4/§10.3): الشريط باسم القسم الكامل (h1)، وصف
 * الوسوم الفرعية (أوله «الكل» — اختيار الفرع في الرابط sub)، وصف الفلاتر
 * (2.2.3) والسطر المطبق وسطر النتائج بعدد aria-live وزر الترتيب (M-07) —
 * كلها في MarketFilterBar؛ فلاتر القسم بحسب نوعه (3.9: خدمات «يخدم في»
 * وبلا الحالة؛ خصائص القسم)، والفلاتر في الرابط (§10.2-7) والشبكة تُستبدل
 * بهياكل عند كل تطبيق ويعود التمرير لأولها. حالات الفراغ: «لا إعلانات في
 * {القسم} بعد.» بلا رسالة فلاتر (§20) مع زر «أضف إعلاناً» ورابط «تصفح
 * أقساماً أخرى» (M-02)؛ والفرع الفارغ وزر «اعرض كل {القسم}»؛ و«لا نتائج
 * بهذه الفلاتر.» مع «امسح الكل». المربع يبحث في القسم (M-16). TabBar
 * ظاهر (قرار 21).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { ChevronLeft } from "lucide-react";
import { tf, t } from "@/application/market/strings";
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
  clearDimension,
  browseCardToCardData,
  hydrateSavedCards,
  useSavedListings,
  useMarketReturnMemory,
} from "@/components/market";
import { Button, EmptyState } from "@/components/primitives";
import {
  CategoryChipRow,
  ListingGrid,
  MarketFilterBar,
  SearchField,
  type FilterBarContext,
  type ListingCardData,
} from "@/components/market";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";

import { LoginSheet } from "@/components/market/SafetyLoginSheets";

const PAGE_SIZE = 20;

interface CategoryView {
  id: number;
  nameFull: string;
  kind: "product" | "service" | "both" | null;
  subs: { id: number; name: string }[];
}

export default function MarketCategory() {
  const { slug } = useParams<{ slug: string }>();
  const searchParams = useSearch();
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  /* سوق-34: الحفظ من البطاقة في شبكة القسم — الحالة المشتركة نفسها
   * (المخزن) والترطيب من رد التصفح مباشرة. */
  const savedListings = useSavedListings(session);
  const [saveLogin, setSaveLogin] = useState(false);
  /* سوق-46: مخرج النتيجة الفارغة — الخادم يختار البعد الذي تعيد إزالته
   * وحده أكبر عدد، ويُطلب فقط عند فراغ بفلاتر مطبقة. */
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
  const categoryId = Number(slug);
  const isValidId = Number.isSafeInteger(categoryId) && categoryId > 0;
  const params = new URLSearchParams(searchParams);
  const filters = useMemo(() => readMarketFilters(params), [searchParams]);

  const [category, setCategory] = useState<CategoryView | null>(null);
  const [categoryIds, setCategoryIds] = useState<number[]>([]);
  const [properties, setProperties] = useState<MarketPropertyRefDto[]>([]);
  const [listings, setListings] = useState<ListingCardData[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "missing">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان M-03 الثابت — اسم القسم الحقيقي في h1 نفسه. */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.category"));
  }, []);

  useEffect(() => {
    setState("loading");
    setListings([]);
    setCategory(null);
    if (!isValidId) {
      setState("missing");
      return;
    }
    browseV2Categories()
      .then(result => {
        setCategoryIds(result.categories.filter(node => node.parentId === null).map(node => node.id));
        const node = result.categories.find(entry => entry.id === categoryId && entry.parentId === null);
        if (node === undefined) {
          setState("missing");
          return;
        }
        setCategory({
          id: node.id,
          nameFull: node.nameFull,
          kind: node.kind,
          subs: result.categories
            .filter(entry => entry.parentId === categoryId)
            .map(entry => ({ id: entry.id, name: entry.nameFull })),
        });
      })
      .catch(() => {
        setState("error");
      });
  }, [categoryId, isValidId]);

  /* خصائص القسم المعني (§3.9 — القسم وحده). */
  useEffect(() => {
    if (category === null) {
      setProperties([]);
      return;
    }
    let cancelled = false;
    marketCategoryProperties(category.id)
      .then(result => {
        if (!cancelled) setProperties(result);
      })
      .catch(() => {
        if (!cancelled) setProperties([]);
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  const listingParams = useMemo(
    () => ({
      categoryId,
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
      limit: PAGE_SIZE,
    }),
    [categoryId, filters],
  );

  /* سوق-48: زر تبويب السوق من الخارج يعود هنا بمكانه وتمريره. */
  useMarketReturnMemory(location, searchParams, state === "ready" && listings.length > 0);

  /* سوق-50: تجاهل رد طلب أقدم من آخر طلب — وإعادة المحاولة بعد خطأ
   * تطلب من جديد ولا تبقى الصفحة فارغة. */
  const loadSeq = useRef(0);
  const reload = useCallback(() => {
    const seq = ++loadSeq.current;
    setMore("idle");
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
    if (category === null) return;
    /* تحديث الشبكة بهياكل عند كل تطبيق ويعود التمرير لأولها (2.2.3). */
    setListings([]);
    setMore("idle");
    setState("loading");
    window.scrollTo(0, 0);
    reload();
  }, [category, reload]);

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
    if (state !== "ready" || listings.length > 0 || !hasAppliedFilters(filters)) {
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

  /* كتابة الفلاتر في رابط القسم (§10.2-7) — الفلاتر والفرع معاً. */
  const onFiltersChange = useCallback(
    (next: AppliedMarketFilters) => {
      const target = new URLSearchParams();
      writeMarketFilters(target, next);
      const search = target.toString();
      navigate(`/market/category/${categoryId}${search === "" ? "" : `?${search}`}`);
    },
    [navigate, categoryId],
  );

  const isGuest = !sessionLoading && session.authenticated !== true;
  /* سوق-38: القيمة «service» لا «services» — قسم الخدمات يعرض فلاتره
   * («يخدم في») لا فلاتر المنتجات («الحالة» و«صنع في الأردن»). */
  const services = category?.kind === "service";
  const filterContext: FilterBarContext = useMemo(
    () => ({
      showCategory: false,
      showCondition: !services,
      showJordan: !services,
      services,
      properties,
      categoryIds,
      /* سوق-39: أسماء القسم وفروعه — رقاقة الفرتر بالاسم لا بالرقم. */
      categoryName: id =>
        category === null
          ? null
          : id === category.id
            ? category.nameFull
            : (category.subs.find(sub => sub.id === id)?.name ?? null),
      /* سوق-37: أعداد الفلاتر داخل القسم تخص القسم نفسه. */
      categoryId: Number.isSafeInteger(categoryId) && categoryId > 0 ? categoryId : null,
      q: null,
      vendorId: filters.vendorId,
    }),
    [services, properties, categoryIds, categoryId, filters.vendorId, category],
  );
  /* صف الفلاتر يظهر مع نتائج أو فلاتر مطبقة — لا مع الفراغ الكامل (§20). */
  const filterChipsVisible =
    category !== null &&
    state === "ready" &&
    (listings.length > 0 || hasAppliedFilters(filters) || filters.subcategoryId !== null);

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ليس «وضع زائر» —
   * شاشة الاتصال قبل أي استخدام لـauthenticated (بلا جلسة معروفة فقط).
   * رد 503 دائم يعرضها هنا كما في كل صفحة مذكورة في الأمر. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }

  return (
    <section className="micro-page market-category" data-testid="market-category">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate("/market")}
          aria-label={t("mk.nav.back")}
        >
          <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{category?.nameFull ?? t("mk.s.market")}</h1>
      </div>

      {category !== null ? (
        <div className="market-search-slot">
          <SearchField
            onOpenSearch={() =>
              navigate(
                `/market/search/panel?category=${category.id}${filters.subcategoryId !== null ? `&sub=${filters.subcategoryId}` : ""}`,
              )
            }
            categoryName={category.nameFull}
          />
        </div>
      ) : null}

      {category !== null && category.subs.length > 0 ? (
        <CategoryChipRow
          subs={category.subs.map(sub => ({ id: String(sub.id), name: sub.name }))}
          selectedId={filters.subcategoryId === null ? null : String(filters.subcategoryId)}
          onSelect={subId =>
            onFiltersChange({ ...filters, subcategoryId: subId === null ? null : Number(subId) })
          }
        />
      ) : null}

      {/* صف الفلاتر (2.2.3) بحسب نوع القسم (3.9) والسطر المطبق وسطر
       * النتائج وزر الترتيب — بعد جاهزية القسم (لا مع الفراغ الكامل §20). */}
      {filterChipsVisible ? (
        <MarketFilterBar
          filters={filters}
          onFiltersChange={onFiltersChange}
          context={filterContext}
          total={total}
          testId="market-category-filters"
        />
      ) : null}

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
            <Button action="secondary" onClick={() => void reload()}>
              {t("mk.load.retry")}
            </Button>
          }
        />
      ) : null}

      {state === "missing" ? (
        /* سوق-51: رابط قسم غير موجود أو موقوف ليس «السوق فارغ». */
        <EmptyState
          title={t("mk.cat.missing")}
          action={
            <Button action="secondary" onClick={() => navigate("/market/categories")}>
              {t("mk.s.all_categories")}
            </Button>
          }
        />
      ) : null}

      {state === "ready" && category !== null ? (
        <>
          {listings.length === 0 ? (
            /* بلا فلاتر: فراغ القسم بلا رسالة فلاتر (§20)؛ والفرع الفارغ
             * زر «اعرض كل {القسم}»؛ وبفلاتر: «لا نتائج بهذه الفلاتر.» مع
             * «امسح الكل». */
            hasAppliedFilters(filters) ? (
              <EmptyState
                title={t("mk.empty.no_filters")}
                action={
                  <>
                    {/* سوق-46: «أزل "{الفلتر}" لترى {N}» — اختيار الخادم،
                     * و«امسح الفلاتر» يبقي القسم والفرع (ونص البحث حالة
                     * الرابط) ويمسح الفلاتر وحدها. */}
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
            ) : filters.subcategoryId !== null ? (
              <EmptyState
                title={tf("mk.empty.subcategory", {
                  الفرع: category.subs.find(sub => sub.id === filters.subcategoryId)?.name ?? "",
                })}
                action={
                  <Button action="quiet" onClick={() => onFiltersChange({ ...filters, subcategoryId: null })}>
                    {tf("mk.empty.show_all_category", { القسم: category.nameFull })}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title={tf("mk.empty.category", { القسم: category.nameFull })}
                description={
                  <button
                    type="button"
                    className="market-link-button"
                    onClick={() => navigate("/market/categories")}
                  >
                    {t("mk.empty.browse_other")}
                  </button>
                }
                action={
                  <Button
                    action="create"
                    onClick={() => (isGuest ? signIn(location) : navigate("/market/vendor/new"))}
                  >
                    {t("mk.qa.add")}
                  </Button>
                }
              />
            )
          ) : (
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
            </>
          )}
          {/* مساحة أسفل الشريط (قرار 21). */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
      {/* سوق-34: الزائر يضغط الحفظ في شبكة القسم — ورقة الدخول بعنوان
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

/** هل في الفلاتر المطبقة شيء (غير الفرع — الفرع له حالته الخاصة). */
function hasAppliedFilters(filters: AppliedMarketFilters): boolean {
  return (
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
    filters.madeInJordan
  );
}
