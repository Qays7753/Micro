/**
 * M-01 — رئيسية السوق (الموجة 1؛ مواصفة الشاشات M-01 والكونسبت §5):
 * مربع «السوق» في الشريط هو h1 (لا PageHeader ولا عنوان منفصل)، ثم صف
 * الأفعال (شبكة من 3 والمميزة أولاً — القرار 2)، ثم الأقسام (4×2 بسبعة
 * أقسام و«كل الأقسام» ثامنة — قرار 17)، ثم «أحدث الإعلانات» مع «عرض
 * الكل» وشبكة عمودين تُحمَّل تدريجياً بمؤشر الخادم. لا «شاهدتها مؤخراً»
 * بعد (الموجة 6) ولا صف الفلاتر السريعة (أوراقها M-05…M-08 في الموجة 2).
 * الزائر: شريط ضيف (زر Google) وحقل بحث تحته والأسعار ظاهرة، وكل فعل
 * يحتاج دخولاً يفتح طلب الدخول القائم. السوق الفارغ: حالة «السوق في
 * بدايته» بلا رسالة فلاتر (§20). TabBar ظاهر (قرار 21) ومساحة أسفل آخر
 * المحتوى (آخر عنصر في الشاشة).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { t } from "@/application/market/strings";
import {
  browseV2Home,
  browseV2Listings,
  type BrowseListingCardDto,
} from "@/application/market/marketBrowseV2";
import { Button, EmptyState, Notice } from "@/components/primitives";
import {
  ListingGrid,
  QuickActions,
  SearchField,
  SectionTiles,
  type ListingCardData,
} from "@/components/market";

function toCardData(listing: BrowseListingCardDto): ListingCardData {
  return { ...listing, categoryIcon: null };
}

const CATEGORY_TILE_LIMIT = 7;
const HOME_PAGE_SIZE = 20;

export default function MarketHome() {
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, signIn } = useNetworkSession();
  const [home, setHome] = useState<{
    categories: { id: number; nameFull: string; nameShort: string | null; icon: string | null }[];
    latest: ListingCardData[];
    emptyHome: boolean;
    totalPublished: number;
    nextCursor: string | null;
  } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => {
    document.title = t("mk.doc.market");
  }, []);

  const load = useCallback(() => {
    setState("loading");
    setMore("idle");
    browseV2Home()
      .then(result => {
        setHome({
          categories: result.categories,
          latest: result.latest.map(toCardData),
          emptyHome: result.emptyHome,
          totalPublished: result.totalPublished,
          nextCursor: result.latestNextCursor,
        });
        setState("ready");
      })
      .catch(() => {
        setState("error");
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onLoadMore = useCallback(() => {
    if (home === null || home.nextCursor === null || more === "loading") return;
    setMore("loading");
    browseV2Listings({ limit: HOME_PAGE_SIZE, cursor: home.nextCursor })
      .then(result => {
        setHome(current =>
          current === null
            ? current
            : {
                ...current,
                latest: [...current.latest, ...result.items.map(toCardData)],
                nextCursor: result.nextCursor,
              },
        );
        setMore("idle");
      })
      .catch(() => {
        setMore("error");
      });
  }, [home, more]);

  const onOpenListing = useCallback(
    (listing: ListingCardData) => {
      navigate(`/market/listing/${listing.id}`);
    },
    [navigate],
  );

  /* الزائر: كل فعل يحتاج دخولاً يفتح طلب الدخول القائم (M-12 في موجته
   * 3؛ القائم هنا هو الدخول عبر Google مع العودة إلى نفس المكان). */
  const isGuest = !sessionLoading && session.authenticated !== true;
  const requireAuth = useCallback(
    (signedInAction: () => void) => {
      if (isGuest) {
        signIn(location);
        return;
      }
      signedInAction();
    },
    [isGuest, signIn, location],
  );

  const tiles = (home?.categories ?? []).slice(0, CATEGORY_TILE_LIMIT).map(node => ({
    id: String(node.id),
    nameShort: node.nameShort ?? node.nameFull,
    nameFull: node.nameFull,
    icon: node.icon,
  }));

  return (
    <section className="micro-page market-home" data-testid="market-home">
      <h1 className="market-screen-title">{t("mk.s.market")}</h1>

      {isGuest ? (
        <Notice tone="neutral" className="market-guest-bar">
          <Button action="quiet" onClick={() => signIn(location)}>
            {t("mk.guest.signin")}
          </Button>
        </Notice>
      ) : null}

      <div className="market-search-slot">
        <SearchField onOpenSearch={() => navigate("/market/search/panel")} />
      </div>

      <QuickActions
        onAddListing={() => requireAuth(() => navigate("/market/vendor/new"))}
        onMyListings={() => requireAuth(() => navigate("/market/vendor"))}
        onSaved={() => requireAuth(() => void 0)}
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

      {state === "ready" && home !== null && home.emptyHome ? (
        <EmptyState
          title={t("mk.home.empty_title")}
          description={t("mk.home.empty_body")}
          action={
            <Button action="create" onClick={() => requireAuth(() => navigate("/market/vendor/new"))}>
              {t("mk.qa.add")}
            </Button>
          }
        />
      ) : null}

      {state === "ready" && home !== null && !home.emptyHome ? (
        <>
          <SectionTiles
            tiles={tiles}
            onOpenCategory={tile => navigate(`/market/category/${tile.id}`)}
            onOpenAllCategories={() => navigate("/market/categories")}
          />
          <div className="market-section-head">
            <h2>{t("mk.s.latest")}</h2>
            <Button action="quiet" onClick={() => navigate("/market/search?scope=latest")}>
              {t("mk.home.view_all")}
            </Button>
          </div>
          <ListingGrid
            listings={home.latest}
            initialLoading={false}
            hasMore={home.nextCursor !== null && more !== "error"}
            moreLoading={more === "loading"}
            moreError={more === "error"}
            onOpenListing={onOpenListing}
            onLoadMore={() => void onLoadMore()}
          />
          {/* مساحة أسفل الشريط (قرار 21): آخر المحتوى لا يغطيه TabBar. */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
