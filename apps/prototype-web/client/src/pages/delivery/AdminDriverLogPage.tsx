/**
 * A-06 «سجل السائق» (خطة التسليم 3أ — المواصفة §10/A-06): كل شيء عن
 * السائق على رقمه ولا يُحذف منه شيء — الرأس (الاسم و«السائق 1042»
 * وشارة الحالة و«اتصل»)، وثلاثة مقاييس (التقييم/أكمل X من Y/إشارات)،
 * وأزرار «نبّه» (A-16) و«أوقف السائق» (A-07) أو «أعد تفعيل السائق»،
 * وستة أقسام (الملف/الحجوزات/التقييمات/الإشارات والبلاغات/المبالغ/
 * السجل). الحجوزات والتقييمات والمبالغ والإشارات صفر صادق في 3أ
 * (جداولها تُبنى في 3ب–3د/4أ — D-003)؛ «السجل» يعرض الأحداث الدائمة.
 */
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { ContactBar } from "@/components/delivery/ContactBar";
import { t, tf } from "@/application/delivery/strings";
import { businessDateFromTimestamp } from "@/presentation/formatters";
import {
  fetchDeliveryDriverLog,
  reactivateDeliveryDriver,
  warnDeliveryDriver,
  vehicleTypeLabel,
  relativeSince,
  type AdminDriverLogDto,
} from "@/application/delivery";
import type { DeliveryStringKey } from "@/application/delivery/strings";

const TABS: { key: string; labelKey: DeliveryStringKey }[] = [
  { key: "profile", labelKey: "a06.tab_profile" },
  { key: "bookings", labelKey: "a06.tab_bookings" },
  { key: "ratings", labelKey: "a06.tab_ratings" },
  { key: "signals", labelKey: "a06.tab_signals" },
  { key: "money", labelKey: "a06.tab_money" },
  { key: "log", labelKey: "a06.tab_log" },
];

export function AdminDriverLogPage() {
  const params = useParams<{ id?: string }>();
  const driverProfileId = params.id ?? "";
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [log, setLog] = useState<AdminDriverLogDto | null>(null);
  const [tab, setTab] = useState("profile");
  const [warnSheet, setWarnSheet] = useState(false);
  const [warnText, setWarnText] = useState("");
  const [reactivateSheet, setReactivateSheet] = useState(false);
  const [reactivateReason, setReactivateReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverLog(driverProfileId)
      .then(result => {
        if (!cancelled) {
          setLog(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [driverProfileId]);

  if (phase === "loading") return null;
  if (phase === "error" || log === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const sendWarn = async () => {
    if (warnText.trim().length < 3) {
      setError(t("verr.generic"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await warnDeliveryDriver(driverProfileId, warnText.trim());
      setWarnSheet(false);
      setWarnText("");
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const sendReactivate = async () => {
    if (reactivateReason.trim().length < 3) {
      setError(t("verr.generic"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await reactivateDeliveryDriver(driverProfileId, reactivateReason.trim());
      setReactivateSheet(false);
      const refreshed = await fetchDeliveryDriverLog(driverProfileId);
      setLog(refreshed);
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a06-driver-log">
      <header className="micro-dl-profile-head">
        <span className="micro-dl-body-strong">{log.displayName}</span>
        <span className="micro-dl-caption">{tf("adm.driver_no", { الرقم: log.driverNo })}</span>
        <span className="micro-dl-badge" data-tone={log.status === "approved" ? "done" : "problem"}>
          {log.status === "suspended_new" ? t("adm.status_suspended") : t("adm.status_approved")}
        </span>
      </header>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <ContactBar phone={log.phone} channels="call" />
      <div className="micro-dl-metrics">
        <div>
          <span className="micro-dl-metric">{t("a06.rating")}</span>
          <span className="micro-dl-caption">—</span>
        </div>
        <div>
          <span className="micro-dl-metric">
            {tf("a06.completed_of", { X: log.metrics.completed, Y: log.metrics.confirmed })}
          </span>
          <span className="micro-dl-caption">{t("a06.completed_unit")}</span>
        </div>
        <div>
          <span className="micro-dl-metric">{tf("a06.signals", { N: log.metrics.signals30 })}</span>
          <span className="micro-dl-caption">{tf("a06.signals_unit", { M: log.metrics.bookings30 })}</span>
        </div>
      </div>
      <div className="micro-dl-actions-row">
        <Button action="secondary" onClick={() => setWarnSheet(true)} data-testid="a06-warn-open">
          {t("a06.warn")}
        </Button>
        {log.status === "suspended_new" ? (
          <Button
            action="secondary"
            onClick={() => setReactivateSheet(true)}
            data-testid="a06-reactivate-open"
          >
            {t("a06.reactivate")}
          </Button>
        ) : (
          <Button
            action="secondary"
            onClick={() => navigate(`/v2/admin/delivery/drivers/${driverProfileId}/suspend`)}
            data-testid="a06-suspend-open"
          >
            {t("a06.suspend")}
          </Button>
        )}
      </div>

      <div className="micro-dl-chips">
        {TABS.map(item => (
          <button
            key={item.key}
            type="button"
            className="micro-dl-chip"
            data-selected={tab === item.key ? "true" : "false"}
            onClick={() => setTab(item.key)}
            data-testid={`a06-tab-${item.key}`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === "profile" ? (
        <dl className="micro-dl-kv">
          <div>
            <dt>{t("d13.name")}</dt>
            <dd>{log.displayName}</dd>
          </div>
          <div>
            <dt>{t("d02.s1.national_label")}</dt>
            <dd>{log.nationalIdNo}</dd>
          </div>
          <div>
            <dt>{t("d02.s4.gov_label")}</dt>
            <dd>{log.homeGovernorate}</dd>
          </div>
          <div>
            <dt>{t("d02.s4.area_label")}</dt>
            <dd>{log.homeArea}</dd>
          </div>
          <div>
            <dt>{t("d02.s4.serve_label")}</dt>
            <dd>{log.servingGovernorates.join("، ")}</dd>
          </div>
          <div>
            <dt>{t("d13.vehicle_type")}</dt>
            <dd>{log.vehicleType === null ? "" : vehicleTypeLabel(log.vehicleType)}</dd>
          </div>
          <div>
            <dt>{t("d13.plate")}</dt>
            <dd>{log.plateNo}</dd>
          </div>
          {log.evidence.map(doc => (
            <div key={doc.id}>
              <dt>{doc.category}</dt>
              <dd>
                {doc.expiresAt === null
                  ? "—"
                  : (businessDateFromTimestamp(new Date(doc.expiresAt).toISOString()) ?? "—")}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {tab === "bookings" ? (
        log.bookings.length === 0 ? (
          <p className="micro-dl-body">{t("a06.no_bookings")}</p>
        ) : (
          <ul className="micro-dl-plain-list">
            {log.bookings.map(booking => (
              <li key={booking.bookingNo}>
                {tf("comp.booking_no_caption", { الرقم: booking.bookingNo })} — {booking.status}
              </li>
            ))}
          </ul>
        )
      ) : null}

      {tab === "ratings" ? <p className="micro-dl-body">{t("a06.no_ratings")}</p> : null}
      {tab === "signals" ? <p className="micro-dl-body">{t("a06.no_money")}</p> : null}
      {tab === "money" ? <p className="micro-dl-body">{t("a06.no_money")}</p> : null}

      {tab === "log" ? (
        <ul className="micro-dl-plain-list">
          {log.events.map(event => (
            <li key={event.id} data-testid="a06-log-row">
              <span className="micro-dl-body">{event.eventType}</span>
              <span className="micro-dl-caption">
                {tf("a02.since", { المدة: relativeSince(event.createdAt, Date.now()) })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {warnSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a06-warn-sheet">
          <h2 className="micro-dl-section-title">{tf("a16.title", { الاسم: log.displayName })}</h2>
          <label className="micro-dl-field">
            <textarea
              value={warnText}
              onChange={event => setWarnText(event.target.value)}
              maxLength={300}
              data-testid="a06-warn-text"
            />
          </label>
          <p className="micro-dl-caption">{tf("a16.preview", { النص: warnText })}</p>
          <Button block loading={busy} onClick={() => void sendWarn()} data-testid="a06-warn-send">
            {t("a16.send")}
          </Button>
        </div>
      ) : null}

      {reactivateSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a06-reactivate-sheet">
          <h2 className="micro-dl-section-title">{t("a06.reactivate")}</h2>
          <label className="micro-dl-field">
            <span>{t("a06.reactivate_reason")}</span>
            <textarea
              value={reactivateReason}
              onChange={event => setReactivateReason(event.target.value)}
              maxLength={300}
            />
          </label>
          <Button
            block
            loading={busy}
            onClick={() => void sendReactivate()}
            data-testid="a06-reactivate-send"
          >
            {t("a06.reactivate")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default AdminDriverLogPage;
