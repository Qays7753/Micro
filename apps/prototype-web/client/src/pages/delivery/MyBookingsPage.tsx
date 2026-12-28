/**
 * O-09 «حجوزاتي» (خطة التسليم 3ب — المواصفة §8/O-09): قسم «بانتظار قرارك»
 * بقراراته المباشرة (وافق/اعرض)، و«القادمة» و«المنتهية» بصفوف الحجز،
 * والبحث، وشريط إيقاف المشروع (O-16). §0.1: المنطق الآن والشكل لاحقاً.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { formatTimestampTime } from "@/presentation/formatters";
import { RatingSheet } from "@/components/delivery/RatingSheet";
import { useNetworkSession } from "@/app/useNetworkSession";
import { SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import {
  approveBookingPrice,
  fetchOwnerBookings,
  fetchOwnerBalances,
  ownerConfirmMoneyReceipt,
  type DeliveryV2BookingRow as BookingRow,
  type DeliveryV2OwnerBalances,
} from "@/application/delivery";

function statusKey(status: string): DeliveryStringKey {
  switch (status) {
    case "awaiting_driver":
      return "st.awaiting_driver";
    case "awaiting_price_approval":
      return "st.awaiting_price";
    case "confirmed":
      return "st.confirmed";
    case "with_driver":
      return "st.with_driver";
    case "delivery_failed":
      return "st.delivery_failed";
    case "delivered":
      return "st.delivered";
    case "with_admin":
      return "st.with_admin";
    case "completed":
      return "st.completed";
    case "not_completed":
      return "st.not_completed";
    case "cancelled":
      return "st.cancelled";
    case "driver_declined":
      return "st.driver_declined";
    default:
      return "st.expired";
  }
}

export function Row({ row, action }: { row: BookingRow; action?: ReactNode }) {
  const [, navigate] = useLocation();
  return (
    <button
      type="button"
      className="micro-dl-row"
      data-testid="o09-row"
      onClick={() => navigate(`/v2/bookings/${row.bookingId}`)}
    >
      <span className="micro-dl-row-main">
        {row.driverName ?? row.projectName ?? "—"} · {t(statusKey(row.status))}
      </span>
      <span className="micro-dl-body">
        {/* 4ج (الجزء 15 «النصوص»/§0.5): وقتا الجلب والتسليم عبر النواة الكنونية لا getHours بلا فترة. */}
        {row.fromGovernorate} ← {row.toGovernorate || row.fromGovernorate} ·{" "}
        {row.pickupAt !== null
          ? tf("bk.pickup_at", { الوقت: formatTimestampTime(new Date(row.pickupAt).toISOString()) ?? "" })
          : tf("bk.until", { الوقت: formatTimestampTime(new Date(row.arrivalEnd).toISOString()) ?? "" })}{" "}
        · {deliveryMoneyText(row.agreedFareMinor ?? row.offeredFareMinor ?? "0", "detailed")}
      </span>
      {action}
    </button>
  );
}

export function MyBookingsPage() {
  const [, navigate] = useLocation();
  /* M-16 (أمر 27/12/2026): مشروع الجلسة الواحد (M-06) بدل تخمين أول
   * مشروع — حجوزات المشروع الثاني المخفية لم تعد ممكنة. */
  const { session, loading: sessionLoading } = useNetworkSession();
  const projectId = session.project?.id ?? null;
  const [query, setQuery] = useState<string | null>(null);
  const [view, setView] = useState<Awaited<ReturnType<typeof fetchOwnerBookings>> | null>(null);
  const [balances, setBalances] = useState<DeliveryV2OwnerBalances | null>(null);
  /* M-23 (أمر phase4-final): حالات منفصلة — تحميل ثم جاهز أو خطأ؛ فشل
   * البحث أو التحديث لا يمسح القائمة الظاهرة، و«حاول مرة أخرى» تعيد
   * الطلب نفسه (لا window.location.reload)، والنصوص من الكتالوج. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [approveFailed, setApproveFailed] = useState(false);
  /* 3د — O-12: ورقة التقييم (صف «قيّم» بنجمة مسبقة الاختيار — المواصفة 2.1.4). */
  const [rating, setRating] = useState<{ row: BookingRow; stars: number } | null>(null);

  const reload = useCallback(() => {
    if (projectId === null) return;
    setPhase("loading");
    fetchOwnerBookings(projectId, query)
      .then(result => {
        setView(result);
        setPhase("ready");
      })
      /* الفشل لا يمسح القائمة الظاهرة — view يبقى كما هو. */
      .catch(() => setPhase("error"));
    // 3ج — صف المبالغ (O-15): الرصيد غير المسوّى من الخادم حصرًا.
    fetchOwnerBalances(projectId)
      .then(result => setBalances(result))
      .catch(() => setBalances(null));
  }, [projectId, query]);
  useEffect(() => {
    if (projectId === null) return;
    void reload();
  }, [projectId, reload]);

  /* M-23: لا «لا مشروع» أثناء فحص الجلسة — تحميل أولاً. */
  if (sessionLoading) {
    return (
      <section className="micro-dl-page" data-testid="o09-loading">
        <SessionCheckLoading />
      </section>
    );
  }
  if (projectId === null) {
    return (
      <section className="micro-dl-page" data-testid="o09-empty">
        <EmptyState
          title={t("o09.empty")}
          action={<Button onClick={() => navigate("/v2/directory")}>{t("o09.show_drivers")}</Button>}
        />
      </section>
    );
  }
  /* الفشل بلا قائمة ظاهرة — خطأ بالكتالوج وإعادة الطلب نفسه. */
  if (view === null && phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="o09-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => void reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (view === null) {
    return (
      <section className="micro-dl-page" data-testid="o09-loading">
        <SessionCheckLoading />
      </section>
    );
  }

  const approve = (row: BookingRow) => {
    void approveBookingPrice(row.bookingId, projectId)
      .then(() => fetchOwnerBookings(projectId, query).then(setView))
      /* M-23: فشل القبول يظهر خطأً — لا نجاحاً صامتاً. */
      .catch(() => setApproveFailed(true));
  };

  /* 3ج — صفوف «بانتظار قرارك» الجديدة: «وصل» (كل شيء سليم) و«سلّم السائق
   * المبلغ» (استلمت) — القرار داخل التفاصيل أو مباشرة من الصف. */
  const waiting3c = view.upcoming.filter(
    row => row.status === "delivered" || (row.codHandedAt !== null && row.codConfirmedAt === null),
  );

  /* 3د — صفوف «قيّم» (O-09): مكتمل بلا تقييم والنافذة (48 ساعة) مفتوحة. */
  const ratable = view.ended.filter(
    row =>
      row.status === "completed" &&
      row.ratedStars === null &&
      row.ratingWindowUntil !== null &&
      row.ratingWindowUntil > Date.now(),
  );

  return (
    <section className="micro-dl-page" data-testid="o09-bookings">
      {approveFailed ? (
        <Notice tone="error" role="alert" data-testid="o09-approve-error">
          {t("v2.error.title")}{" "}
          <Button
            action="outline"
            onClick={() => {
              setApproveFailed(false);
              void reload();
            }}
          >
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      {/* M-23: فشل بحث أو تحديث والقائمة الظاهرة باقية — خطأ أعلاها مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="o09-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      {view.suspension.suspended ? (
        <Notice tone="error">{tf("o16.banner", { المشروع: "", السبب: view.suspension.reason ?? "" })}</Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{t("o01.tab_bookings")}</h1>
      {balances !== null && (balances.driversCount > 0 || balances.negativeDrivers.length > 0) ? (
        <button
          type="button"
          className="micro-dl-row"
          data-testid="o09-money-row"
          onClick={() => navigate("/v2/money")}
        >
          <span className="micro-dl-row-main">{t("m15.title")}</span>
          <span className="micro-dl-body">
            {deliveryMoneyText(balances.totalMinor, "detailed")} ·{" "}
            {tf("m15.total_sub", { العدد: String(balances.driversCount) })}
          </span>
        </button>
      ) : null}
      <input
        data-testid="o09-search"
        placeholder={t("o09.search_placeholder")}
        value={query ?? ""}
        onChange={e => setQuery(e.target.value === "" ? null : e.target.value)}
      />
      {query !== null && view.matched !== null ? (
        view.matched.length === 0 ? (
          <EmptyState title={tf("o09.search_empty", { النص: query })} />
        ) : (
          <ul>
            {view.matched.map(row => (
              <li key={row.bookingId}>
                <Row row={row} />
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <section aria-label={t("o09.waiting")} data-testid="o09-waiting">
            <h2 className="micro-dl-section-title">
              {t("o09.waiting")} ({view.waitingDecision.length + waiting3c.length})
            </h2>
            {view.waitingDecision.map(row => (
              <Row
                key={row.bookingId}
                row={row}
                action={
                  <span>
                    <Button data-testid="o09-approve" onClick={() => approve(row)}>
                      {t("o09.approve")}
                    </Button>{" "}
                    <Button data-testid="o09-show" onClick={() => navigate(`/v2/bookings/${row.bookingId}`)}>
                      {t("o09.show")}
                    </Button>
                  </span>
                }
              />
            ))}
            {waiting3c.map(row => (
              <Row
                key={row.bookingId}
                row={row}
                action={
                  <span>
                    {row.codHandedAt !== null && row.netMinor !== null ? (
                      <Button
                        data-testid="o09-money-received"
                        onClick={() =>
                          void ownerConfirmMoneyReceipt(projectId, [row.bookingId]).then(() =>
                            fetchOwnerBookings(projectId, query).then(setView),
                          )
                        }
                      >
                        {t("c.received_money")}
                      </Button>
                    ) : null}{" "}
                    <Button data-testid="o09-show" onClick={() => navigate(`/v2/bookings/${row.bookingId}`)}>
                      {t("o09.show")}
                    </Button>
                  </span>
                }
              />
            ))}
          </section>
          <section aria-label={t("o09.upcoming")} data-testid="o09-upcoming">
            <h2 className="micro-dl-section-title">{t("o09.upcoming")}</h2>
            <section aria-label={t("o09.rate_row")} data-testid="o09-rating">
              {ratable.length === 0 ? null : (
                <ul>
                  {ratable.map(row => (
                    <li key={row.bookingId} className="micro-dl-row" data-testid="o09-rate-row">
                      <span className="micro-dl-row-main">
                        {row.driverName ?? row.projectName ?? "—"} ·{" "}
                        {tf("o09.rate_row", { السائق: row.driverName ?? "—" })}
                      </span>
                      <span className="micro-dl-body" role="radiogroup">
                        {[1, 2, 3, 4, 5].map(star => (
                          <button
                            key={star}
                            type="button"
                            role="radio"
                            aria-checked={false}
                            aria-label={tf("o12.stars_aria", { N: String(star) })}
                            data-testid={`o09-rate-star-${row.bookingId}-${star}`}
                            onClick={() => setRating({ row, stars: star })}
                          >
                            ☆
                          </button>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {view.upcoming.length === 0 ? <p className="micro-dl-body">{t("o09.empty_upcoming")}</p> : null}
            {view.upcoming.map(row => (
              <Row key={row.bookingId} row={row} />
            ))}
          </section>
          <section aria-label={t("o09.ended")} data-testid="o09-ended">
            <h2 className="micro-dl-section-title">
              {t("o09.ended")} ({view.ended.length})
            </h2>
            {view.ended.map(row => (
              <Row key={row.bookingId} row={row} />
            ))}
          </section>
        </>
      )}

      {rating !== null ? (
        <RatingSheet
          context={{
            bookingId: rating.row.bookingId,
            bookingNo: rating.row.bookingNo,
            driverName: rating.row.driverName,
            createdAt: rating.row.createdAt,
            initialStars: rating.stars,
            onDone: () => {
              setRating(null);
              fetchOwnerBookings(projectId, query).then(setView);
            },
            onClose: () => setRating(null),
          }}
        />
      ) : null}
    </section>
  );
}

export default MyBookingsPage;
