/**
 * M-03 — القسم (الموجة 1؛ مواصفة الشاشات M-03 والكونسبت §4/§10.3):
 * الشريط باسم القسم الكامل (h1)، وصف الوسوم الفرعية (أوله «الكل»)،
 * ثم الشبكة بعمودين وتحميل تدريجي، وحالة الفراغ «لا إعلانات في {القسم}
 * بعد.» بلا رسالة فلاتر (§20) مع زر «أضف إعلاناً» ورابط «تصفح أقساماً
 * أخرى» (M-02)؛ والفرع الفارغ «لا إعلانات في {الفرع} بعد.» وزر «اعرض كل
 * {القسم}» يعيد الوسم إلى «الكل». المربع يبحث في القسم (يفتح M-16
 * بسياق القسم — placeholder «ابحث في {القسم}»). صف الفلاتر وسطر النتائج
 * في موجتهما (الفلاتر أوراق الموجة 2). TabBar ظاهر (قرار 21).
 */

import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { ChevronLeft } from "lucide-react";
import { tf, t } from "@/application/market/strings";
import {
  browseV2Categories,
  browseV2Listings,
  type BrowseListingCardDto,
} from "@/application/market/marketBrowseV2";
import { Button, EmptyState } from "@/components/primitives";
import { CategoryChipRow, ListingGrid, SearchField, type ListingCardData } from "@/components/market";
import { useNetworkSession } from "@/app/useNetworkSession";

function toCardData(listing: BrowseListingCardDto): ListingCardData {
  return { ...listing, categoryIcon: null };
}

const PAGE_SIZE = 20;

interface CategoryView {
  id: number;
  nameFull: string;
  icon: string | null;
  subs: { id: number; name: string }[];
}

export default function MarketCategory() {
  const { slug } = useParams<{ slug: string }>();
  const searchParams = useSearch();
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, signIn } = useNetworkSession();
  const categoryId = Number(slug);
  const isValidId = Number.isSafeInteger(categoryId) && categoryId > 0;
  const preselectedSub = Number(new URLSearchParams(searchParams).get("sub"));

  const [category, setCategory] = useState<CategoryView | null>(null);
  const [selectedSub, setSelectedSub] = useState<number | null>(
    Number.isSafeInteger(preselectedSub) && preselectedSub > 0 ? preselectedSub : null,
  );
  const [listings, setListings] = useState<ListingCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "missing">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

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
        const node = result.categories.find(entry => entry.id === categoryId && entry.parentId === null);
        if (node === undefined) {
          setState("missing");
          return;
        }
        setCategory({
          id: node.id,
          nameFull: node.nameFull,
          icon: node.icon,
          subs: result.categories
            .filter(entry => entry.parentId === categoryId)
            .map(entry => ({ id: entry.id, name: entry.nameFull })),
        });
      })
      .catch(() => {
        setState("error");
      });
  }, [categoryId, isValidId]);

  const reload = useCallback(() => {
    setMore("idle");
    browseV2Listings({
      categoryId,
      subcategoryId: selectedSub,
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
  }, [categoryId, selectedSub]);

  useEffect(() => {
    if (category === null) return;
    setListings([]);
    setMore("idle");
    setState("loading");
    reload();
  }, [category, reload]);

  const onLoadMore = useCallback(() => {
    if (nextCursor === null || more === "loading") return;
    setMore("loading");
    browseV2Listings({
      categoryId,
      subcategoryId: selectedSub,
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
  }, [categoryId, selectedSub, nextCursor, more]);

  const onOpenListing = useCallback(
    (listing: ListingCardData) => {
      navigate(`/market/listing/${listing.id}`);
    },
    [navigate],
  );

  const isGuest = !sessionLoading && session.authenticated !== true;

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
                `/market/search/panel?category=${category.id}${selectedSub !== null ? `&sub=${selectedSub}` : ""}`,
              )
            }
            categoryName={category.nameFull}
          />
        </div>
      ) : null}

      {category !== null && category.subs.length > 0 ? (
        <CategoryChipRow
          subs={category.subs.map(sub => ({ id: String(sub.id), name: sub.name }))}
          selectedId={selectedSub === null ? null : String(selectedSub)}
          onSelect={subId => setSelectedSub(subId === null ? null : Number(subId))}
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
        <EmptyState
          title={tf("mk.empty.category", { القسم: t("mk.s.market") })}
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
            selectedSub !== null ? (
              <EmptyState
                title={tf("mk.empty.subcategory", {
                  الفرع: category.subs.find(sub => sub.id === selectedSub)?.name ?? "",
                })}
                action={
                  <Button action="quiet" onClick={() => setSelectedSub(null)}>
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
            <ListingGrid
              listings={listings}
              initialLoading={false}
              hasMore={nextCursor !== null && more !== "error"}
              moreLoading={more === "loading"}
              moreError={more === "error"}
              onOpenListing={onOpenListing}
              onLoadMore={() => void onLoadMore()}
            />
          )}
          {/* مساحة أسفل الشريط (قرار 21). */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
