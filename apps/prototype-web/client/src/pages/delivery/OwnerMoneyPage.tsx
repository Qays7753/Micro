/**
 * O-15 «مبالغ لدى السائقين» (خطة التسليم 3ج — المواصفة §8/O-15 + ر-ص9):
 * رصيد المشروع لدى سائقيه (الموجب بقرار المجموع والسالب المنفصل بقرار 13)،
 * و«ما استلمته» آخر 30 يومًا، وصفحة السائق الواحد بحجوزاته غير المسوّاة
 * (المستلم والأجرة المخصومة والصافي وحالته) واختيارها وتأكيد الاستلام
 * (O-11.6) — كل الأرقام من الخادم حصرًا (المجاميع من الخادم).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
import { useNetworkSession } from "@/app/useNetworkSession";
import { SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import {
  fetchDriverBalance,
  fetchOwnerBalances,
  ownerConfirmMoneyReceipt,
  type DeliveryV2BookingMoneyRow,
  type DeliveryV2DriverBalanceDetail,
  type DeliveryV2OwnerBalances,
} from "@/application/delivery";

const stateLabel: Record<DeliveryV2BookingMoneyRow["state"], DeliveryStringKey> = {
  not_handed: "m15.state_not_handed",
  handed: "m15.state_handed",
  awaiting_driver: "m15.state_awaiting",
  settled: "m15.state_settled",
};

export function OwnerMoneyPage() {
  const [, navigate] = useLocation();
  /* M-16 (أمر 27/12/2026): مشروع الجلسة الواحد (M-06) بدل تخمين أول مشروع. */
  const { session } = useNetworkSession();
  const projectId = session.project?.id ?? null;
  const [view, setView] = useState<DeliveryV2OwnerBalances | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    if (projectId === null) return;
    /* M-23: التصفير عند بدء الطلب — لا تبقى شاشة الخطأ بعد نجاح إعادة المحاولة. */
    setFailed(false);
    fetchOwnerBalances(projectId)
      .then(result => setView(result))
      .catch(() => setFailed(true));
  }, [projectId]);
  useEffect(reload, [reload]);

  if (projectId === null) {
    return (
      <section className="micro-dl-page" data-testid="o15-empty">
        <EmptyState title={t("o09.empty")} />
      </section>
    );
  }
  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="o15-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={reload}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  /* M-23: التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (view === null) {
    return (
      <section className="micro-dl-page" data-testid="o15-loading">
        <SessionCheckLoading />
      </section>
    );
  }

  return (
    <section className="micro-dl-page" data-testid="o15-list">
      <h1 className="micro-dl-page-title">{t("m15.title")}</h1>
      {view.driversCount === 0 && view.negativeDrivers.length === 0 ? (
        <EmptyState title={t("m15.empty")} />
      ) : (
        <p className="micro-dl-body" data-testid="o15-total">
          {deliveryMoneyText(view.totalMinor, "detailed")} ·{" "}
          {tf("m15.total_sub", { العدد: String(view.driversCount) })}
        </p>
      )}
      <ul data-testid="o15-drivers">
        {view.drivers.map(driver => (
          <li key={driver.driverProfileId}>
            <button
              type="button"
              className="micro-dl-row"
              data-testid="o15-driver-row"
              onClick={() => navigate(`/v2/money/${driver.driverProfileId}`)}
            >
              <span className="micro-dl-row-main">
                {driver.displayName ?? "—"}
                {driver.driverNo !== null
                  ? ` · ${tf("o04.driver_no", { رقم: String(driver.driverNo) })}`
                  : ""}
              </span>
              <span className="micro-dl-body">
                {deliveryMoneyText(driver.netMinor, "detailed")} ·{" "}
                {tf("m15.bookings_count", { العدد: String(driver.bookingsCount) })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {view.negativeDrivers.length > 0 ? (
        <section aria-label={t("m15.owe_title")} data-testid="o15-negative">
          <h2 className="micro-dl-section-title">{t("m15.owe_title")}</h2>
          <ul>
            {view.negativeDrivers.map(driver => (
              <li key={driver.driverProfileId} className="micro-dl-body">
                {tf("m15.owe_row", {
                  السائق: driver.displayName ?? "—",
                  المبلغ: deliveryMoneyText(driver.netMinor, "detailed"),
                })}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label={t("m15.settled")} data-testid="o15-settled">
        <h2 className="micro-dl-section-title">{t("m15.settled")}</h2>
        {view.recentlySettled.length === 0 ? (
          <p className="micro-dl-body">{t("m15.settled_empty")}</p>
        ) : (
          <ul>
            {view.recentlySettled.map(row => (
              <li key={row.bookingId} className="micro-dl-body" data-testid="o15-settled-row">
                {/* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */}
                {String(row.bookingNo)} · {deliveryMoneyText(row.netMinor, "detailed")} ·{" "}
                {formatLocalDate(
                  businessDateFromTimestamp(new Date(row.confirmedAt ?? row.createdAt).toISOString()),
                ) ?? "—"}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

export function OwnerDriverMoneyPage() {
  const params = useParams<{ driverProfileId?: string }>();
  const driverProfileId = params.driverProfileId ?? "";
  const [detail, setDetail] = useState<DeliveryV2DriverBalanceDetail | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /* M-16: مشروع الجلسة الواحد بدل تخمين أول مشروع (الصفحة نفسها). */
  const { session } = useNetworkSession();
  const projectId = session.project?.id ?? null;

  /* M-23 (أمر phase4-final): حالات منفصلة — تحميل ثم جاهز أو خطأ مع
   * إعادة المحاولة، لا شاشة بيضاء عند فشل تفاصيل رصيد السائق. */
  const [detailFailed, setDetailFailed] = useState(false);
  const reload = useCallback(() => {
    if (projectId === null) return;
    setDetailFailed(false);
    fetchDriverBalance(projectId, driverProfileId)
      .then(result => {
        setDetail(result);
        setSelected([]);
      })
      .catch(() => setDetailFailed(true));
  }, [projectId, driverProfileId]);
  useEffect(reload, [reload]);

  /* M-23: مشروع الجلسة بلا فحص جلسة مكتمل — تحميل لا بياض. */
  if (projectId === null) {
    return (
      <section className="micro-dl-page" data-testid="o15-driver-loading">
        <SessionCheckLoading />
      </section>
    );
  }
  if (detailFailed) {
    return (
      <section className="micro-dl-page" data-testid="o15-driver-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => void reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (detail === null) {
    return (
      <section className="micro-dl-page" data-testid="o15-driver-loading">
        <SessionCheckLoading />
      </section>
    );
  }
  const selectable = detail.bookings.filter(row => row.confirmedAt === null);
  const totalSelected = selectable
    .filter(row => selected.includes(row.bookingId))
    .reduce((sum, row) => sum + BigInt(row.netMinor), 0n);

  const confirm = () => {
    if (selected.length === 0) return;
    setError(null);
    void ownerConfirmMoneyReceipt(projectId, selected)
      .then(() => reload())
      .catch(() => setError(t("v2.error.title")));
  };

  return (
    <section className="micro-dl-page" data-testid="o15-driver">
      <h1 className="micro-dl-page-title">
        {detail.driver.displayName ?? "—"}
        {detail.driver.driverNo !== null
          ? ` · ${tf("o04.driver_no", { رقم: String(detail.driver.driverNo) })}`
          : ""}
      </h1>
      {detail.driver.phone !== null ? (
        <p className="micro-dl-body">
          <a href={`tel:${detail.driver.phone}`} data-testid="o15-call">
            {t("o04.call")}
          </a>
          {" · "}
          <a href={`https://wa.me/${detail.driver.phone}`} data-testid="o15-whatsapp">
            {t("o04.whatsapp")}
          </a>
        </p>
      ) : null}
      <p className="micro-dl-body" data-testid="o15-driver-net">
        {t("m15.net")}: {deliveryMoneyText(detail.netMinor, "detailed")}
      </p>
      <ul data-testid="o15-driver-bookings">
        {detail.bookings.map(row => (
          <li key={row.bookingId} className="micro-dl-row">
            <label data-testid={`o15-money-row-${row.bookingNo}`}>
              <input
                type="checkbox"
                disabled={row.confirmedAt !== null}
                checked={selected.includes(row.bookingId)}
                onChange={e => {
                  setSelected(current =>
                    e.target.checked
                      ? [...current, row.bookingId]
                      : current.filter(id => id !== row.bookingId),
                  );
                }}
              />
              <span className="micro-dl-body">
                {String(row.bookingNo)} · {t("m15.recipient")}: {row.recipientName ?? "—"} ·{" "}
                {row.fareMode === "driver_deducts"
                  ? `${t("m15.fare_deducted")}: ${deliveryMoneyText(row.fareMinor ?? "0", "detailed")} ·`
                  : ""}{" "}
                {t("m15.net")}: {deliveryMoneyText(row.netMinor, "detailed")} · {t(stateLabel[row.state])}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button data-testid="o15-confirm" disabled={selected.length === 0} onClick={confirm}>
        {tf("o11.money_yes", { المجموع: deliveryMoneyText(String(totalSelected), "compact") })}
      </Button>
    </section>
  );
}

export default OwnerMoneyPage;
