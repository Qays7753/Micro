/**
 * D-11 «سجلّي» (خطة التسليم 3د — المواصفة §9/D-11): المقاييس الثلاثة
 * (التقييم والتوصيلات والأجور بفترتها) والأقسام الثلاثة (توصيلاتي
 * بفلاترها، وتقييماتي بحالة الاعتراض قرار 15 وزر D-12 لسبعة أيام،
 * ومبالغ لديك لكل مشروع بصفحته: الحجوزات وحالة التسوية والتواصل
 * و«سلّمت المبلغ» D-10.5).
 */
import { useCallback, useEffect, useState } from "react";
import { DeliveryErrorState, DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
import {
  fetchDriverLog,
  objectRating,
  driverHandOverMoney,
  type DeliveryV2DriverLog as DriverLog,
  type DeliveryV2DriverMoneyProject,
} from "@/application/delivery";

type Tab = "deliveries" | "ratings" | "money";

const DELIVERY_FILTERS = ["all", "completed", "not_completed", "cancelled"] as const;

function reasonLabel(key: string | null): string {
  if (key === null) return "";
  switch (key) {
    case "late":
      return t("rr.late");
    case "no_answer":
      return t("rr.no_answer");
    case "rude":
      return t("rr.rude");
    case "goods_damaged_or_missing":
      return t("rr.goods_damaged_or_missing");
    case "amount_not_paid":
      return t("rr.amount_not_paid");
    case "wrong_person_or_vehicle":
      return t("rr.wrong_person_or_vehicle");
    default:
      return t("rr.oc_other");
  }
}

export function DriverLogPage() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>("deliveries");
  const [filter, setFilter] = useState<(typeof DELIVERY_FILTERS)[number]>("all");
  const [period, setPeriod] = useState<"month" | "last_month" | "all">("month");
  /* إصلاح مراجعة الكود (الوكيل الثاني 27/12/2026): حالات منفصلة
   * loading/ready/error كما في MyBookingsPage — الفشل بلا بيانات للفترة
   * الحالية يعرض حالة الخطأ القائمة وزرها يعيد الطلب نفسه، وسجل الفترة
   * السابقة لا يُعرض على أنه سجل الفترة الجديدة (logPeriod يميّز الفترة). */
  const [log, setLog] = useState<DriverLog | null>(null);
  const [logPeriod, setLogPeriod] = useState<"month" | "last_month" | "all" | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [project, setProject] = useState<DeliveryV2DriverMoneyProject | null>(null);
  const [objection, setObjection] = useState<{ bookingId: string; bookingNo: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    setPhase("loading");
    fetchDriverLog(period)
      .then(result => {
        setLog(result);
        setLogPeriod(period);
        setProject(null);
        setPhase("ready");
      })
      /* الفشل لا يمسح سجل الفترة الظاهر — log يبقى، وlogPeriod يمنع
       * عرض سجل فترة سابقة على أنه سجل الفترة الجديدة. */
      .catch(() => setPhase("error"));
  }, [period]);
  useEffect(reload, [reload]);

  /* المعروض: سجل الفترة الحالية فقط — بيانات فترة أخرى لا تُعرض. */
  const shown = logPeriod === period ? log : null;

  /* الفشل بلا بيانات للفترة الحالية — حالة الخطأ القائمة وزرها يعيد
   * الطلب نفسه (لا window.location.reload). */
  if (shown === null && phase === "error") {
    return <DeliveryErrorState onRetry={() => void reload()} testId="d11-error" />;
  }
  if (shown === null) {
    return <DeliveryLoadingState testId="d11-loading" />;
  }

  const filteredDeliveries = shown.deliveries.filter(
    row =>
      filter === "all" ||
      (filter === "completed" && row.status === "completed") ||
      (filter === "not_completed" && row.status === "not_completed") ||
      (filter === "cancelled" &&
        (row.status === "cancelled" || row.status === "driver_declined" || row.status === "expired")),
  );

  const sendObjection = async () => {
    if (objection === null) return;
    setError(null);
    try {
      await objectRating(objection.bookingId);
      setObjection(null);
      reload();
    } catch {
      setError(t("v2.error.title"));
    }
  };

  return (
    <section className="micro-dl-page" data-testid="d11-log">
      {/* فشل تحديث/تحديث بعد فعل والسجل الظاهر باقٍ — خطأ أعلاها مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="d11-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{t("d11.title")}</h1>
      <p className="micro-dl-body" data-testid="d11-metrics">
        {shown.reputation.isNew
          ? t("rep.new_driver")
          : `★ ${shown.reputation.averageText} · ${tf("d11.rating_metric", {
              العدد: String(shown.reputation.ratingCount),
            })}`}{" "}
        · {shown.reputation.completedCount} {t("d11.deliveries_metric")} ·{" "}
        {deliveryMoneyText(shown.earnings.totalMinor, "compact")} ({t("d11.earnings_metric")})
      </p>
      <nav aria-label={t("d11.title")} data-testid="d11-period">
        {(["month", "last_month", "all"] as const).map(entry => (
          <button
            key={entry}
            type="button"
            aria-pressed={period === entry}
            data-testid={`d11-period-${entry}`}
            onClick={() => setPeriod(entry)}
          >
            {/* 4ج (الجزء 15 «النصوص»): مفاتيح تبديل الفترة من الكتالوج (§9/D-11). */}
            {entry === "month"
              ? t("d11.period_month")
              : entry === "last_month"
                ? t("d11.period_last_month")
                : t("d11.period_all")}
          </button>
        ))}
      </nav>
      <p className="micro-dl-body">{t("d11.earnings_hint")}</p>
      <nav aria-label={t("d11.title")} data-testid="d11-tabs">
        {(["deliveries", "ratings", "money"] as Tab[]).map(entry => (
          <button
            key={entry}
            type="button"
            aria-pressed={tab === entry}
            data-testid={`d11-tab-${entry}`}
            onClick={() => setTab(entry)}
          >
            {entry === "deliveries"
              ? t("d11.tab_deliveries")
              : entry === "ratings"
                ? t("d11.tab_ratings")
                : t("d11.tab_money")}
          </button>
        ))}
      </nav>

      {tab === "deliveries" ? (
        <section aria-label={t("d11.tab_deliveries")} data-testid="d11-deliveries">
          <nav data-testid="d11-delivery-filters">
            {DELIVERY_FILTERS.map(entry => (
              <button
                key={entry}
                type="button"
                aria-pressed={filter === entry}
                onClick={() => setFilter(entry)}
              >
                {/* 4ج (الجزء 15 «النصوص»): رقاقات الفلترة من الكتالوج (§9/D-11). */}
                {entry === "all"
                  ? t("d11.filter_all")
                  : entry === "completed"
                    ? t("d11.filter_completed")
                    : entry === "not_completed"
                      ? t("d11.filter_not_completed")
                      : t("d11.filter_cancelled")}
              </button>
            ))}
          </nav>
          {filteredDeliveries.length === 0 ? <EmptyState title={t("d11.empty_deliveries")} /> : null}
          <ul>
            {filteredDeliveries.map(row => (
              <li key={row.bookingId} className="micro-dl-row" data-testid="d11-delivery-row">
                <button
                  type="button"
                  className="micro-dl-row-main"
                  onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}
                >
                  {String(row.bookingNo)} · {row.projectName} ·{" "}
                  {/* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */}
                  {formatLocalDate(businessDateFromTimestamp(new Date(row.createdAt).toISOString())) ?? "—"}
                  {row.agreedFareMinor !== null
                    ? ` · ${deliveryMoneyText(row.agreedFareMinor, "compact")}`
                    : ""}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === "ratings" ? (
        <section aria-label={t("d11.tab_ratings")} data-testid="d11-ratings">
          {shown.ratings.length === 0 ? <EmptyState title={t("d11.empty_ratings")} /> : null}
          <ul>
            {shown.ratings.map(row => (
              <li key={row.bookingId} className="micro-dl-row" data-testid="d11-rating-row">
                <span className="micro-dl-row-main">
                  {"★".repeat(row.stars)}
                  {"☆".repeat(5 - row.stars)} · {row.projectName} ·{" "}
                  {formatLocalDate(businessDateFromTimestamp(new Date(row.createdAt).toISOString())) ?? "—"} ·{" "}
                  {String(row.bookingNo)}
                </span>
                {row.reasonKey !== null ? (
                  <span className="micro-dl-body"> · {reasonLabel(row.reasonKey)}</span>
                ) : null}
                {row.objectionState === "pending" ? (
                  <span className="micro-dl-body" data-testid={`d11-objection-${row.bookingNo}`}>
                    {t("d11.objection_pending")}
                  </span>
                ) : row.objectionState === "removed" ? (
                  <span className="micro-dl-body">{t("d11.objection_removed")}</span>
                ) : row.objectionState === "kept" ? (
                  <span className="micro-dl-body">{t("d11.objection_kept")}</span>
                ) : row.createdAt > Date.now() - 7 * 24 * 60 * 60 * 1000 ? (
                  <Button
                    action="secondary"
                    data-testid={`d12-open-${row.bookingNo}`}
                    onClick={() => setObjection({ bookingId: row.bookingId, bookingNo: row.bookingNo })}
                  >
                    {t("d11.objection")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === "money" ? (
        <section aria-label={t("d11.tab_money")} data-testid="d11-money">
          <p className="micro-dl-body" data-testid="d11-money-total">
            {deliveryMoneyText(shown.money.totalMinor, "detailed")}
          </p>
          {shown.money.projects.length === 0 ? <EmptyState title={t("d11.empty_money")} /> : null}
          <ul>
            {shown.money.projects.map(entry => (
              <li key={entry.projectId} className="micro-dl-row" data-testid="d11-money-project">
                <button type="button" className="micro-dl-row-main" onClick={() => setProject(entry)}>
                  {entry.projectName} · {deliveryMoneyText(entry.netMinor, "detailed")} ·{" "}
                  {tf("m15.bookings_count", { العدد: String(entry.bookingsCount) })}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {project !== null ? (
        <section className="micro-dl-page" data-testid="d11-project">
          <h2 className="micro-dl-section-title">{project.projectName}</h2>
          {project.phone !== null ? (
            <p className="micro-dl-body" data-testid="d11-project-contact">
              <a href={`tel:${project.phone}`}>{t("o04.call")}</a> ·{" "}
              <a href={`https://wa.me/${project.phone}`}>{t("o04.whatsapp")}</a>
            </p>
          ) : null}
          <ul>
            {project.bookings.map(row => (
              <li
                key={row.bookingId}
                className="micro-dl-body"
                data-testid={`d11-money-row-${row.bookingNo}`}
              >
                {String(row.bookingNo)} · {t("m15.recipient")}: {row.recipientName ?? "—"} ·{" "}
                {row.fareMinor !== null
                  ? `${t("m15.fare_deducted")}: ${deliveryMoneyText(row.fareMinor, "detailed")} · `
                  : ""}
                {t("m15.net")}: {deliveryMoneyText(row.netMinor, "detailed")} ·{" "}
                {row.state === "handed"
                  ? t("m15.state_handed")
                  : row.state === "awaiting_driver"
                    ? t("m15.state_awaiting")
                    : t("m15.state_not_handed")}
              </li>
            ))}
          </ul>
          <Button
            data-testid="d11-hand-money"
            disabled={project.bookings.every(row => row.handedAt !== null)}
            onClick={() => {
              const pending = project.bookings.find(row => row.handedAt === null);
              if (pending === undefined) return;
              void driverHandOverMoney(pending.bookingId).then(() => reload());
            }}
          >
            {tf("d10.hand_yes", {
              المجموع: deliveryMoneyText(project.netMinor, "compact") ?? "",
            })}
          </Button>
          <Button action="secondary" onClick={() => setProject(null)}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {objection !== null ? (
        <section className="micro-dl-sheet" data-testid="d12-sheet" aria-label={t("d12.title")}>
          <h2>{t("d12.title")}</h2>
          <p className="micro-dl-body">{t("d12.body")}</p>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button data-testid="d12-yes" onClick={() => void sendObjection()}>
            {t("d12.yes")}
          </Button>
          <Button action="secondary" onClick={() => setObjection(null)}>
            {t("d12.back")}
          </Button>
        </section>
      ) : null}
    </section>
  );
}

export default DriverLogPage;
