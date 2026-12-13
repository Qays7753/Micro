/**
 * M-04 — النتائج (الموجة 1؛ مواصفة الشاشات M-04 والكونسبت §4/§10.5):
 * نتائج البحث من كل السوق أو داخل قسم، بسطر البحث المعتمد «بحث: {النص}»
 * مع مسح (K1.3)، وسطر النتائج «{N} إعلان» وزر «ترتيب» (الأحدث وحده الآن
 * — الورقة M-07 في الموجة 2)، والبحث داخل قسم بسطر «النتائج في {القسم}
 * فقط.» وزر «ابحث في كل السوق». حالات الفراغ: «لا نتائج لـ"{النص}".» مع
 * «تصفح الأقسام»، و«لا نتائج بهذه الفلاتر.» مع «امسح الفلاتر» عند فلاتر
 * مطبقة. من «عرض الكل» في M-01: العنوان «أحدث الإعلانات» بلا سطر بحث.
 * TabBar ظاهر (قرار 21) ومساحة أسفل آخر المحتوى.
 */

import { useCallback, useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ChevronLeft, X } from "lucide-react";
import { t, tf } from "@/application/market/strings";
import {
  browseV2Categories,
  browseV2Listings,
  type BrowseListingCardDto,
} from "@/application/market/marketBrowseV2";
import { Button, EmptyState } from "@/components/primitives";
import { formatListingCount, ListingGrid, type ListingCardData } from "@/components/market";

function toCardData(listing: BrowseListingCardDto): ListingCardData {
  return { ...listing, categoryIcon: null };
}

const PAGE_SIZE = 20;

export default function MarketSearchResults() {
  const searchParams = useSearch();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(searchParams);
  const query = (params.get("q") ?? "").trim();
  const scope = params.get("scope") === "latest" ? "latest" : "search";
  const categoryIdParam = Number(params.get("category"));
  const categoryId = Number.isSafeInteger(categoryIdParam) && categoryIdParam > 0 ? categoryIdParam : null;
  const subParam = Number(params.get("sub"));
  const subcategoryId = Number.isSafeInteger(subParam) && subParam > 0 ? subParam : null;

  const [categoryName, setCategoryName] = useState<string | null>(null);
  const [listings, setListings] = useState<ListingCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => {
    if (categoryId === null) {
      setCategoryName(null);
      return;
    }
    browseV2Categories()
      .then(result => {
        setCategoryName(result.categories.find(node => node.id === categoryId)?.nameFull ?? null);
      })
      .catch(() => {
        setCategoryName(null);
      });
  }, [categoryId]);

  const load = useCallback(() => {
    setMore("idle");
    setState("loading");
    browseV2Listings({
      q: query === "" ? null : query,
      categoryId,
      subcategoryId,
      limit: PAGE_SIZE,
    })
      .then(result => {
        setListings(result.items.map(toCardData));
        setTotal(result.total);
        setNextCursor(result.nextCursor);
        setState("ready");
      })
      .catch(() => {
        setState("error");
      });
  }, [query, categoryId, subcategoryId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onLoadMore = useCallback(() => {
    if (nextCursor === null || more === "loading") return;
    setMore("loading");
    browseV2Listings({
      q: query === "" ? null : query,
      categoryId,
      subcategoryId,
      limit: PAGE_SIZE,
      cursor: nextCursor,
    })
      .then(result => {
        setListings(current => [...current, ...result.items.map(toCardData)]);
        setNextCursor(result.nextCursor);
        setMore("idle");
      })
      .catch(() => {
        setMore("error");
      });
  }, [query, categoryId, subcategoryId, nextCursor, more]);

  const onOpenListing = useCallback(
    (listing: ListingCardData) => {
      navigate(`/market/listing/${listing.id}`);
    },
    [navigate],
  );

  const hasFilters = categoryId !== null || subcategoryId !== null;
  const title = scope === "latest" && query === "" ? t("mk.s.latest") : t("mk.s.results");

  return (
    <section className="micro-page market-search-results" data-testid="market-search-results">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate(scope === "latest" ? "/market" : "/market/search/panel")}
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
            onClick={() => navigate("/market/search?scope=latest")}
            aria-label={t("mk.search.clear")}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {categoryId !== null && categoryName !== null ? (
        <div className="market-search-scope">
          <span>{tf("mk.results.in_category_only", { القسم: categoryName })}</span>
          <Button
            action="quiet"
            onClick={() =>
              navigate(
                query === ""
                  ? "/market/search?scope=latest"
                  : `/market/search?q=${encodeURIComponent(query)}`,
              )
            }
          >
            {t("mk.results.search_all_market")}
          </Button>
        </div>
      ) : null}

      {state === "ready" ? (
        <div className="market-results-line">
          <span className="market-results-line__count" aria-live="polite">
            {formatListingCount(total)}
          </span>
          <button
            type="button"
            className="market-results-line__sort"
            aria-label={`الترتيب: ${t("mk.sort.newest")}`}
          >
            {t("mk.sort.newest")}
          </button>
        </div>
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
          <EmptyState
            title={query !== "" ? tf("mk.empty.no_results", { النص: query }) : t("mk.empty.no_filters")}
            action={
              <Button action="secondary" onClick={() => navigate("/market/search?scope=latest")}>
                {hasFilters ? t("mk.a.clear_filters") : t("mk.home.view_all")}
              </Button>
            }
          />
        )
      ) : null}

      {state === "ready" && listings.length > 0 ? (
        <>
          <ListingGrid
            listings={listings}
            initialLoading={false}
            hasMore={nextCursor !== null && more !== "error"}
            moreLoading={more === "loading"}
            moreError={more === "error"}
            onOpenListing={onOpenListing}
            onLoadMore={() => void onLoadMore()}
          />
          {/* مساحة أسفل الشريط (قرار 21). */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
