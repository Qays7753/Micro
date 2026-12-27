/**
 * M-11 «المحفوظة» (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوة 3؛ المواصفة M-11 والكونسبت §13.1): على /market/saved (فرعية
 * بشريط سفلي — سطح) — رأس برجوع والمربع «المحفوظة» بلا بحث، وسطر «{N}
 * إعلاناً»، وشبكة ListingCard (الأحدث حفظاً أولاً من الخادم) — بطاقات
 * المحفوظة: state="unavailable" بوسم «لم يعد متاحاً» وزر «أزل» يزيله
 * فوراً (ح15: ✓ في الزر ثم يغادر الصف)، وnotice «تغيّر السعر» تحت
 * السعر. إلغاء الحفظ من البطاقة هنا: الأيقونة تصير عادية والبطاقة تبقى
 * في مكانها حتى مغادرة الشاشة ويمكن إعادة الحفظ. الفارغ: «لا إعلانات
 * محفوظة بعد.» و«احفظ الإعلانات لترجع إليها بسرعة.» وزر «تصفح السوق»
 * (M-01). الزائر: ورقة M-12 بعنوان «سجّل دخولك لترى المحفوظة».
 */

import { useCallback, useEffect, useState } from "react";
import { MarketRowsSkeleton } from "@/components/market";
import { useLocation } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState, SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { t } from "@/application/market/strings";
import {
  fetchSavedListings,
  removeSavedListing,
  setSavedListingState,
  type SavedListingDto,
} from "@/application/market";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import {
  ListingCard,
  formatListingCount,
  type ListingBadge,
  type ListingCardData,
} from "@/components/market";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";
import { Button, EmptyState } from "@/components/primitives";

/** بطاقة المحفوظة — تحويل صف الخادم إلى بيانات البطاقة (الوسم أنقَل إلى
 * محدوده القانوني؛ الفاقد يسقط إلى بلا وسم). */
function toCardData(row: SavedListingDto): ListingCardData {
  const badge =
    row.badge === "unavailable" ||
    row.badge === "busy" ||
    row.badge === "used" ||
    row.badge === "made_in_jordan"
      ? (row.badge as ListingBadge)
      : null;
  return {
    id: row.id,
    listingNo: row.listingNo,
    title: row.title,
    priceMode: row.priceMode,
    price: row.price,
    showFrom: row.showFrom,
    unitId: row.unitId,
    unitOther: row.unitOther,
    minQty: row.minQty,
    areaName: row.areaName,
    cityName: row.cityName,
    publishedAt: row.publishedAt,
    verified: row.verified,
    badge,
    stale: row.stale,
    coverUrl: row.coverUrl,
    categoryIcon: null,
    delivers: row.delivers,
  };
}

export default function MarketSaved() {
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  const [items, setItems] = useState<SavedListingDto[] | null>(null);
  const [count, setCount] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  /* «أزل» — ✓ في الزر (ح15) ثم يغادر الصف؛ وإلغاء الحفظ من البطاقة
   * يبقيها في مكانها حتى مغادرة الشاشة (§M-11 السلوك). */
  const [removing, setRemoving] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    claimPageTitle(location, t("mk.m11.title") + " · Micro");
  }, []);

  const load = useCallback(() => {
    setPhase("loading");
    fetchSavedListings()
      .then(result => {
        setItems(result.items);
        setCount(result.count);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, []);

  useEffect(() => {
    if (!session.authenticated) return;
    void load();
  }, [session.authenticated, load]);

  /* «أزل» يزيله فوراً (ح15): «تم» في الزر ثم الصف يغادر القائمة. */
  const onRemove = (card: ListingCardData) => {
    if (removing !== null) return;
    setRemoving(card.id);
    removeSavedListing(card.id)
      .then(() => {
        setRemoved(card.id);
        window.setTimeout(() => {
          setItems(current => (current === null ? current : current.filter(row => row.id !== card.id)));
          setCount(removedCount => Math.max(0, removedCount - 1));
          setRemoving(null);
          setRemoved(null);
        }, 700);
      })
      .catch(() => {
        setRemoving(null);
      });
  };

  /* إلغاء الحفظ من البطاقة هنا: تبقى في مكانها (الأيقونة تصير عادية)
   * ويمكن إعادة الحفظ — لا إعادة قراءة؛ كل صف في القائمة محفوظ أصلاً
   * فالحالة المحلية تبدأ ممتلئة. */
  const [savedMap, setSavedMap] = useState<Map<string, boolean>>(new Map());
  const onToggle = (card: ListingCardData) => {
    const current = savedMap.get(card.id) ?? true;
    const next = !current;
    setSavedMap(currentMap => new Map(currentMap).set(card.id, next));
    setSavedListingState(card.id, next).catch(() => {
      setSavedMap(currentMap => new Map(currentMap).set(card.id, current));
    });
  };

  const onOpen = (card: ListingCardData) => {
    navigate(`/market/listing/${card.id}`);
  };

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فشل الفحص ليس «غير مسجل» — شاشة
   * الاتصال قبل بوابة الدخول (بلا جلسة معروفة فقط)، وتحميل صادق بدل
   * وميض البوابة. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }
  if (sessionLoading) {
    return <SessionCheckLoading />;
  }
  if (!session.authenticated) {
    return (
      <section className="market-saved micro-page" data-testid="market-saved-gate">
        <div className="market-screen-head">
          <button
            type="button"
            className="market-screen-head__back"
            onClick={() => navigate("/market")}
            aria-label={t("mk.nav.back")}
          >
            <MARKET_ICONS.forward size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <h1 className="market-screen-title">{t("mk.m11.title")}</h1>
        </div>
        <LoginSheet
          open
          onDismiss={() => navigate("/market")}
          action="saved"
          onSignIn={() => signIn("/market/saved")}
        />
      </section>
    );
  }

  return (
    <section className="market-saved micro-page" data-testid="market-saved">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate("/market")}
          aria-label={t("mk.nav.back")}
        >
          <MARKET_ICONS.forward size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{t("mk.m11.title")}</h1>
      </div>

      {/* سوق-68: هيكل تحميل لصفوف القائمة. */}
      {phase === "loading" ? <MarketRowsSkeleton /> : null}
      {phase === "error" ? (
        <div className="market-saved__error" role="alert">
          <p>{t("mk.load.error_title")}</p>
          <button type="button" onClick={() => void load()}>
            {t("mk.load.retry")}
          </button>
        </div>
      ) : null}

      {phase === "ready" && items !== null && items.length === 0 ? (
        <EmptyState
          title={t("mk.m11.empty_title")}
          description={t("mk.m11.empty_body")}
          action={
            <Button action="secondary" onClick={() => navigate("/market")} data-testid="market-saved-browse">
              {t("mk.m11.browse")}
            </Button>
          }
        />
      ) : null}

      {phase === "ready" && items !== null && items.length > 0 ? (
        <>
          <p className="market-saved__count" data-testid="market-saved-count">
            {formatListingCount(count)}
          </p>
          <div className="market-grid-wrap">
            <div
              className="market-grid"
              role="group"
              aria-label={t("mk.a11y.grid")}
              data-testid="market-saved-grid"
            >
              {items.map(row => (
                <ListingCard
                  key={row.id}
                  listing={toCardData(row)}
                  onOpen={onOpen}
                  now={now}
                  saved={savedMap.get(row.id) ?? true}
                  onSave={onToggle}
                  state={row.state}
                  notice={row.priceChanged ? { label: t("mk.m11.price_changed") } : null}
                  onRemove={card => void onRemove(card)}
                  removeDone={removed === row.id}
                />
              ))}
            </div>
          </div>
          {/* مساحة أسفل الشريط (قرار 21): آخر المحتوى لا يغطيه TabBar. */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
