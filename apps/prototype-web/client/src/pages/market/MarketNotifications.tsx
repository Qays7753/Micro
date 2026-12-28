/**
 * مركز تنبيهات السوق (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوتان 0 و3؛ المواصفة G-03 «كما هو» والجزء 9 والجرس K1.1): على
 * /market/notifications (فرعية بشريط سفلي — سطح) — رأس برجوع والمربع
 * «تنبيهات السوق»، و«علّم الكل مقروءاً» (يختفي إن لا غير مقروء)،
 * والتجميع «اليوم/أمس/سابقاً» (مشتق نقية بالتاريخ المحلي)، والصف
 * (نقطة وعنوان أثقل لغير المقروء — السطر الثاني «السوق · منذ 5 دقائق»)
 * يعلّمه مقروءاً ويفتح وجهته (عمود «يفتح» في جدولي الجزء 9). المصدر
 * mk_notification وحده — لا Toast. الفارغ: «لا توجد إشعارات.». الزائر:
 * بوابة الدخول القياسية.
 */

import { useCallback, useEffect, useState } from "react";
import { MarketRowsSkeleton } from "@/components/market";
import { useLocation } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState, SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { t } from "@/application/market/strings";
import {
  fetchMarketNotifications,
  groupLabelKeyOf,
  groupMarketNotifications,
  markMarketNotificationsRead,
  marketNotificationTarget,
  renderMarketNotification,
  type MarketNotificationDto,
} from "@/application/market";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { formatRelativeTime } from "@/components/market";
import { Button, Notice } from "@/components/primitives";

const GROUP_ORDER = ["today", "yesterday", "earlier"] as const;

export default function MarketNotifications() {
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  const [items, setItems] = useState<MarketNotificationDto[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [now, setNow] = useState(() => Date.now());
  /* سوق-77 (أمر phase4-final): الصفحات 30 بالمؤشر — «عرض المزيد» بنمط
   * قوائم السوق (العددان فوق الكل والتعليم كذلك). */
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => {
    claimPageTitle(location, t("mk.doc.notifications"));
  }, []);

  const load = useCallback(() => {
    setPhase("loading");
    setMore("idle");
    fetchMarketNotifications()
      .then(result => {
        setItems(result.items);
        setUnread(result.unreadCount);
        setNextCursor(result.nextCursor);
        setNow(Date.now());
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, []);

  const loadMore = useCallback(() => {
    if (nextCursor === null || more === "loading") return;
    setMore("loading");
    fetchMarketNotifications(nextCursor)
      .then(result => {
        setItems(current => [...(current ?? []), ...result.items]);
        setNextCursor(result.nextCursor);
        setMore("idle");
      })
      .catch(() => {
        setMore("error");
      });
  }, [nextCursor, more]);

  useEffect(() => {
    if (!session.authenticated) return;
    void load();
  }, [session.authenticated, load]);

  /* الصف يعلّمه مقروءاً ويفتح وجهته — التعليم idempotent من الخادم،
   * والحالة المحلية تتحدث فوراً بلا إعادة قراءة. */
  const onOpenRow = (row: MarketNotificationDto) => {
    setItems(current =>
      current === null
        ? current
        : current.map(entry => (entry.id === row.id ? { ...entry, readAt: entry.readAt ?? now } : entry)),
    );
    if (unread > 0) setUnread(count => Math.max(0, count - (row.readAt === null ? 1 : 0)));
    markMarketNotificationsRead([row.id]).catch(() => undefined);
    const target = marketNotificationTarget(row.kind, row.params, row.listingId);
    if (target !== null) navigate(target);
  };

  /* «علّم الكل مقروءاً» — idempotent (الكل)؛ يختفي إن لا غير مقروء. */
  const onMarkAll = () => {
    setItems(current =>
      current === null
        ? current
        : current.map(entry => (entry.readAt === null ? { ...entry, readAt: now } : entry)),
    );
    setUnread(0);
    markMarketNotificationsRead(null).catch(() => undefined);
  };

  const groups = items === null ? null : groupMarketNotifications(items, now);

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
      <section className="market-nc micro-page" data-testid="market-nc-gate">
        <h1 className="market-screen-title">{t("mk.nc.title")}</h1>
        <Notice tone="neutral" className="market-guest-bar">
          <Button action="quiet" onClick={() => signIn("/market/notifications")}>
            {t("mk.guest.signin")}
          </Button>
        </Notice>
      </section>
    );
  }

  return (
    <section className="market-nc micro-page" data-testid="market-nc">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate("/market")}
          aria-label={t("mk.nav.back")}
        >
          <MARKET_ICONS.forward size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{t("mk.nc.title")}</h1>
      </div>

      {/* سوق-68: هيكل تحميل لصفوف القائمة. */}
      {phase === "loading" ? <MarketRowsSkeleton /> : null}
      {phase === "error" ? (
        <div className="market-nc__error" role="alert">
          <p>{t("mk.load.error_title")}</p>
          <button type="button" onClick={() => void load()}>
            {t("mk.load.retry")}
          </button>
        </div>
      ) : null}

      {phase === "ready" && groups !== null && items !== null && items.length === 0 ? (
        <p className="market-nc__empty" data-testid="market-nc-empty">
          {t("mk.nc.empty")}
        </p>
      ) : null}

      {phase === "ready" && groups !== null && items !== null && items.length > 0 ? (
        <>
          {unread > 0 ? (
            <button
              type="button"
              className="market-nc__mark-all"
              onClick={onMarkAll}
              data-testid="market-nc-mark-all"
            >
              {t("mk.nc.mark_all_read")}
            </button>
          ) : null}
          {GROUP_ORDER.map(key => {
            const rows = groups[key];
            if (rows.length === 0) return null;
            return (
              <div className="market-nc-group" key={key} data-testid={`market-nc-group-${key}`}>
                <h2 className="market-nc-group__title">{t(groupLabelKeyOf(key))}</h2>
                {rows.map(row => {
                  const unreadRow = row.readAt === null;
                  return (
                    <button
                      type="button"
                      className={unreadRow ? "market-nc-row market-nc-row--unread" : "market-nc-row"}
                      key={row.id}
                      onClick={() => onOpenRow(row)}
                      data-testid={`market-nc-row-${row.id}`}
                    >
                      {unreadRow ? <span className="market-nc-row__dot" aria-hidden="true" /> : null}
                      <span className="market-nc-row__body">
                        {unreadRow ? <span className="market-sr-only">{t("mk.nc.unread_aria")}</span> : null}
                        <p className="market-nc-row__title">
                          {renderMarketNotification(row.kind, row.params)}
                        </p>
                        <p className="market-nc-row__meta">
                          {t("mk.nc.scope")} · {formatRelativeTime(row.createdAt, now)}
                        </p>
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          {nextCursor !== null ? (
            <div className="market-nc__more">
              <button
                type="button"
                className="market-nc__more-btn"
                onClick={() => void loadMore()}
                disabled={more === "loading"}
                data-testid="market-nc-more"
              >
                {more === "loading" ? t("mk.nc.more_loading") : t("mk.d.show_more")}
              </button>
              {more === "error" ? (
                <p className="market-nc__more-error" role="alert">
                  {t("mk.load.more_error")}
                </p>
              ) : null}
            </div>
          ) : null}
          {/* مساحة أسفل الشريط (قرار 21): آخر المحتوى لا يغطيه TabBar. */}
          <div className="market-tab-space" aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
