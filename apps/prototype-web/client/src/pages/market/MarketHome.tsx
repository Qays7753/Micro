/**
 * M-01 — رئيسية السوق (الموجة 1؛ مواصفة الشاشات M-01 والكونسبت §5):
 * مربع «السوق» في الشريط هو h1 (لا PageHeader ولا عنوان منفصل)، ثم صف
 * الأفعال (المميزة أولاً — القرار 2؛ بلاطة «المحفوظة» محذوفة مؤقتاً بقرار
 * MK-10 إلى الموجة 6)، ثم الأقسام (4×2 بسبعة
 * أقسام و«كل الأقسام» ثامنة — قرار 17)، ثم «أحدث الإعلانات» مع «عرض
 * الكل» وشبكة عمودين تُحمَّل تدريجياً بمؤشر الخادم. لا «شاهدتها مؤخراً»
 * بعد (الموجة 6). الموجة 2 (الخطوة 6): صف الفلاتر السريعة الخمس (§M-01-4)
 * — «المدينة» تفتح M-08 بوضع filter ثم M-04 بالنتيجة، و«يوصّل لمنطقتي»
 * (بلا «منطقتي» يُسأل أولاً — 3.8) و«موثّق» و«دفع آجل» و«صنع في الأردن»
 * تنقل إلى M-04 بالفلتر مطبقاً؛ كلها ليست مفاتيح هنا (لا تحديد دائم).
 * الزائر: شريط ضيف (زر Google) وحقل بحث تحته والأسعار ظاهرة، وكل فعل
 * يحتاج دخولاً يفتح طلب الدخول القائم. السوق الفارغ: حالة «السوق في
 * بدايته» بلا رسالة فلاتر (§20). TabBar ظاهر (قرار 21) ومساحة أسفل آخر
 * المحتوى (آخر عنصر في الشاشة).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";
import { t, tf } from "@/application/market/strings";
import { writePendingAction } from "@/application/market";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";
import {
  browseV2Facets,
  browseV2Home,
  browseV2Listings,
  marketCities,
  fetchVendorProfile,
  type BrowseFacetsResponse,
  type BrowseListingCardDto,
  type MarketCityDto,
  fetchMarketNotifications,
  listRecentlyViewed,
} from "@/application/market";
import { Button, EmptyState, Notice } from "@/components/primitives";
import {
  MARKET_ICONS,
  hydrateSavedCards,
  useSavedListings,
  useMarketReturnMemory,
} from "@/components/market";
import { LimitDuplicateSheet } from "@/components/market/EditorSheets";
import { SavedTileGate } from "./marketHomeWave6";
import { MiniCard } from "./marketListingParts";

import {
  ListingGrid,
  browseCardToCardData,
  LocationSheet,
  QuickActions,
  SearchField,
  SectionTiles,
  useMyLocation,
  type ListingCardData,
  type LocationFilterSelection,
} from "@/components/market";

const CATEGORY_TILE_LIMIT = 7;
const HOME_PAGE_SIZE = 20;

export default function MarketHome() {
  const [location, navigate] = useLocation();
  const searchParams = useSearch();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  /* سوق-34: حالة الحفظ المشتركة — الزائر يرى ورقة الدخول والفعل يُعلَّق،
   * والمسجل يبدّل فوراً بترطيب من رد الرئيسية نفسه (لا طلب لكل بطاقة). */
  const savedListings = useSavedListings(session);
  const [saveLogin, setSaveLogin] = useState(false);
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
  const [home, setHome] = useState<{
    categories: { id: number; nameFull: string; nameShort: string | null; icon: string | null }[];
    latest: ListingCardData[];
    emptyHome: boolean;
    totalPublished: number;
    nextCursor: string | null;
  } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  /* الموجة 2 الخطوة 6: الفلاتر السريعة (§M-01-4) — ورقة المدينة M-08 بوضع
   * filter وسؤال «منطقتي» (3.8) لرقاقة «يوصّل لمنطقتي». */
  const [cities, setCities] = useState<MarketCityDto[]>([]);
  const [facets, setFacets] = useState<BrowseFacetsResponse | null>(null);
  const [locSheetOpen, setLocSheetOpen] = useState(false);
  const [askingLocation, setAskingLocation] = useState(false);
  const myLoc = useMyLocation(cities);

  useEffect(() => {
    let cancelled = false;
    marketCities()
      .then(result => {
        if (!cancelled) setCities(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    claimPageTitle(location, t("mk.doc.market"));
  }, []);

  /* سوق-48: زر تبويب السوق من الخارج يعود هنا بمكانه وتمريره. */
  useMarketReturnMemory(location, searchParams, state === "ready");
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    setState("loading");
    setMore("idle");
    browseV2Home()
      .then(result => {
        if (seq !== loadSeq.current) return;
        setHome({
          categories: result.categories,
          latest: result.latest.map(browseCardToCardData),
          emptyHome: result.emptyHome,
          totalPublished: result.totalPublished,
          nextCursor: result.latestNextCursor,
        });
        hydrateSavedCards(result.latest);
        setState("ready");
      })
      .catch(() => {
        if (seq !== loadSeq.current) return;
        setState("error");
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onLoadMore = useCallback(() => {
    if (home === null || home.nextCursor === null || more === "loading") return;
    const seq = loadSeq.current;
    setMore("loading");
    browseV2Listings({ limit: HOME_PAGE_SIZE, cursor: home.nextCursor })
      .then(result => {
        if (seq !== loadSeq.current) return;
        setHome(current =>
          current === null
            ? current
            : {
                ...current,
                latest: [...current.latest, ...result.items.map(browseCardToCardData)],
                nextCursor: result.nextCursor,
              },
        );
        hydrateSavedCards(result.items);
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

  /* الموجة 4 (أمر wave-4.md الخطوة 4): «أضف إعلاناً» بعد الدخول يفحص
   * الحد (§8.7/S-08): عند الحد ورقة الحد تدخل مكان التنقل؛ بلا مورد
   * يفتح المحرر ورقة S-03 بنفسه؛ وفشل الفحص يفتح المحرر (البوابة هناك). */
  const [limitSheet, setLimitSheet] = useState<{ open: boolean; active: number }>({
    open: false,
    active: 0,
  });
  /* الموجة 6 (أمر wave-6.md الخطوة 3): شارة «إعلاناتي» بعدد «تحتاج
   * إجراء» — من قراءة الجرس الواحدة (§19.1)؛ والبلاطة/الجرس/الدخول
   * في marketHomeWave6.tsx (فصل راتشة الحجم). */
  const [mineCount, setMineCount] = useState<number | null>(null);
  /* سوق-47: «شاهدتها مؤخراً» — معرفات من الجهاز، وبياناتها تُجلب عند
   * العرض، وتُخفى غير المتاحة (شرط الظهور نفسه في الخادم)، وفشل الطلب
   * يخفي القسم لا الرئيسية. */
  const [viewedIds] = useState<string[]>(() => listRecentlyViewed());
  const [viewedItems, setViewedItems] = useState<BrowseListingCardDto[] | null>(null);
  useEffect(() => {
    if (viewedIds.length === 0) {
      setViewedItems(null);
      return;
    }
    let alive = true;
    browseV2Listings({ ids: viewedIds, limit: 20 })
      .then(result => {
        if (!alive) return;
        /* الترتيب ترتيب المشاهدة (الجهاز) لا ترتيب الخادم — الأحدث أولاً. */
        const byId = new Map(result.items.map(item => [item.id, item]));
        setViewedItems(
          viewedIds
            .map(id => byId.get(id) ?? null)
            .filter((item): item is BrowseListingCardDto => item !== null),
        );
      })
      .catch(() => {
        if (alive) setViewedItems(null);
      });
    return () => {
      alive = false;
    };
  }, [viewedIds]);

  /* سوق-50: جرس الشريط العام وحده — التنبيهات تُقرأ هنا لشارة «تحتاج
   * إجراء» على بلاطة «إعلاناتي» بلا جرس ثانٍ. */
  useEffect(() => {
    if (!session.authenticated) {
      setMineCount(null);
      return;
    }
    let cancelled = false;
    fetchMarketNotifications()
      .then(result => {
        if (!cancelled) setMineCount(result.needsAction);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session.authenticated]);
  const [savedRequest, setSavedRequest] = useState(0);
  const onSavedTile = useCallback(() => {
    if (isGuest) {
      setSavedRequest(request => request + 1);
      return;
    }
    navigate("/market/saved");
  }, [isGuest, navigate]);
  const startAddListing = useCallback(() => {
    requireAuth(() => {
      fetchVendorProfile()
        .then(profile => {
          if (profile.activeListings >= profile.activeListingsLimit) {
            setLimitSheet({ open: true, active: profile.activeListings });
            return;
          }
          navigate("/market/vendor/new");
        })
        .catch(() => navigate("/market/vendor/new"));
    });
  }, [requireAuth, navigate]);

  const myCityName =
    myLoc.myLocation === null || myLoc.myLocation.cityId === null
      ? null
      : (cities.find(city => city.id === myLoc.myLocation?.cityId)?.nameAr ?? null);
  /* رقاقة «المدينة»: تفتح M-08 بوضع filter ثم M-04 بالنتيجة (§M-01-4). */
  const openCitySheet = () => {
    browseV2Facets({})
      .then(result => setFacets(result))
      .catch(() => setFacets(null));
    setLocSheetOpen(true);
  };
  const applyCityFilter = (selection: LocationFilterSelection) => {
    setLocSheetOpen(false);
    const target = new URLSearchParams();
    if (selection.cityIds.length > 0) target.set("city", selection.cityIds.join(","));
    if (selection.areaIds.length > 0) target.set("area", selection.areaIds.join(","));
    navigate(`/market/search?scope=latest${target.toString() === "" ? "" : `&${target}`}`);
  };
  /* «يوصّل لمنطقتي» بلا «منطقتي» يُسأل أولاً (3.8) ثم M-04 بفلتر «يوصّل
   * إلى: منطقتي» — ومثله «موثّق» و«دفع آجل» و«صنع في الأردن». */
  const goWithFilter = (append: string) => {
    navigate(`/market/search?scope=latest${append}`);
  };
  const deliverMy = () => {
    if (myLoc.myLocation === null || myLoc.myLocation.cityId === null) {
      setAskingLocation(true);
      return;
    }
    goWithFilter(`&deliver=${myLoc.myLocation.cityId}`);
  };

  const tiles = (home?.categories ?? []).slice(0, CATEGORY_TILE_LIMIT).map(node => ({
    id: String(node.id),
    nameShort: node.nameShort ?? node.nameFull,
    nameFull: node.nameFull,
    icon: node.icon,
  }));

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ليس «وضع زائر» —
   * شاشة الاتصال قبل أي استخدام لـauthenticated (بلا جلسة معروفة فقط).
   * رد 503 دائم يعرضها هنا كما في كل صفحة مذكورة في الأمر. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }

  return (
    <section className="micro-page market-home" data-testid="market-home">
      {/* الموجة 6 (K1.1): الجرس بجانب المربع — المسجل وحده (المصدر
       * mk_notification — الزائر بلا تنبيهات) وبشارة غير المقروء. */}
      {/* سوق-50: جرس واحد — جرس الشريط العام وحده (AppHeader)، لا جرس
       * ثانٍ في صفحة السوق. */}
      <div className="market-home-head">
        <h1 className="market-screen-title">{t("mk.s.market")}</h1>
      </div>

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
        onAddListing={startAddListing}
        onMyListings={() => requireAuth(() => navigate("/market/vendor"))}
        onSaved={onSavedTile}
        mineCount={mineCount}
      />

      {/* الفلاتر السريعة (§M-01-4): ليست مفاتيح هنا — كلها تنقل إلى M-04. */}
      <div className="market-filter-chips market-quick-chips" data-testid="market-quick-chips">
        <button type="button" className="market-chip" onClick={openCitySheet}>
          <span className="market-chip__label">{t("mk.fq.city")}</span>
          <MARKET_ICONS.chevron size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button type="button" className="market-chip" onClick={deliverMy}>
          <span className="market-chip__label">{t("mk.fq.deliver_my")}</span>
          <MARKET_ICONS.chevron size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button type="button" className="market-chip" onClick={() => goWithFilter("&verified=1")}>
          <span className="market-chip__label">{t("mk.fq.verified")}</span>
        </button>
        <button type="button" className="market-chip" onClick={() => goWithFilter("&pay=deferred")}>
          <span className="market-chip__label">{t("mk.fq.deferred")}</span>
        </button>
        <button type="button" className="market-chip" onClick={() => goWithFilter("&jordan=1")}>
          <span className="market-chip__label">{t("mk.card.tag_made_in_jordan")}</span>
        </button>
      </div>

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
            <Button action="create" onClick={startAddListing}>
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
          {viewedItems !== null && viewedItems.length > 0 ? (
            <section className="market-home__viewed" data-testid="market-home-viewed">
              <div className="market-section-head">
                <h2>{t("mk.home.recently_viewed")}</h2>
              </div>
              <div className="market-detail__similar">
                {viewedItems.map(listing => (
                  <button
                    type="button"
                    key={listing.id}
                    className="market-mini__press"
                    onClick={() => navigate(`/market/listing/${listing.id}`)}
                  >
                    <MiniCard listing={listing} />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <div className="market-section-head">
            <h2>{t("mk.s.latest")}</h2>
            <Button action="quiet" onClick={() => navigate("/market/search?scope=latest")}>
              {t("mk.home.view_all")}
            </Button>
          </div>
          {savedListings.saveError !== null ? (
            <p className="market-save-error" role="alert">
              {savedListings.saveError}
            </p>
          ) : null}
          <ListingGrid
            listings={home.latest}
            initialLoading={false}
            hasMore={home.nextCursor !== null && more !== "error"}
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
          {/* مساحة أسفل الشريط (قرار 21): آخر المحتوى لا يغطيه TabBar. */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}

      {/* M-08 بوضع filter لرقاقة «المدينة» — ثم M-04 بالنتيجة. */}
      <LocationSheet
        mode="filter"
        open={locSheetOpen}
        onDismiss={() => setLocSheetOpen(false)}
        cities={cities}
        counts={
          facets === null
            ? null
            : {
                cities: new Map(facets.cities.map(entry => [entry.id, entry.count])),
                areas: new Map(facets.areas.map(entry => [entry.id, entry.count])),
              }
        }
        selection={{ cityIds: [], areaIds: [] }}
        onApply={applyCityFilter}
        countParams={{}}
        initialCount={home?.totalPublished ?? null}
      />

      {/* سؤال «أين مشروعك؟» (3.8) لرقاقة «يوصّل لمنطقتي» ثم M-04. */}
      <LocationSheet
        mode="picker"
        open={askingLocation}
        onDismiss={() => setAskingLocation(false)}
        cities={cities}
        title={t("mk.loc.where_project")}
        onPick={pick => {
          setAskingLocation(false);
          void myLoc
            .save(pick, () => undefined)
            .then(() => {
              navigate(`/market/search?scope=latest&deliver=${pick.cityId}`);
            });
        }}
      />
      {/* الموجة 4 (أمر wave-4.md الخطوة 4): S-08 عند بلوغ الحد — من
       * «أضف إعلاناً» نفسه (§8.7)؛ «افتح إعلاناتي» إلى مساحة المورد
       * (القائمة الحية — S-01 موجة 5). */}
      <LimitDuplicateSheet
        open={limitSheet.open}
        kind="limit"
        activeListings={limitSheet.active}
        duplicateTitle={null}
        onDismiss={() => setLimitSheet({ open: false, active: 0 })}
        onOpenMine={() => {
          setLimitSheet({ open: false, active: 0 });
          navigate("/market/vendor");
        }}
        onOpenDuplicate={() => setLimitSheet({ open: false, active: 0 })}
      />
      {/* الموجة 6 (M-12/المحفوظة): الزائر يفتح ورقة الدخول بعنوان «سجّل
       * دخولك لترى المحفوظة» وبعد الدخول يذهب إلى M-11. */}
      <SavedTileGate
        openRequest={savedRequest}
        authenticated={session.authenticated === true}
        location={location}
        signIn={signIn}
        navigate={navigate}
      />
      {/* سوق-34: الزائر يضغط الحفظ في الشبكة — ورقة الدخول بعنوان الحفظ،
       * وبعد الدخول يُنفَّذ الحفظ المعلَّق بلا ضغطة ثانية (المخزن المشترك). */}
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
