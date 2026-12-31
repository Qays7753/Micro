/**
 * A-15 «المشروع» للإدارة (خطة التسليم 3ج — المواصفة §10/A-15): أقسامه
 * الثلاثة (الحجوزات/الإشارات/السجل) و«نبّه» A-16 وعدد الإشارات خلال 30
 * يومًا. M-17 (أمر 26/12/2026): إيقاف حجز التوصيل هنا بجانب «إعادة
 * التوصيل» بسببه الإلزامي وخطوة تأكيد ورسالة عند الفشل — الشاشة
 * المستقلة القديمة كانت تطلب «مشاريعي» فتكون فارغة دائماً (المدير لا
 * يملك مشاريع) فحُذفت مع مساريها.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams } from "wouter";
import { DeliveryErrorState, DeliveryLoadingState } from "@/components/delivery/PageStates";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { adminDeliveryMoneyText } from "@/components/delivery/Money";
import { businessDateFromTimestamp, formatLocalDate, formatLocalDateTime } from "@/presentation/formatters";
import {
  adminNotify,
  fetchAdminProject,
  restoreProjectDeliveryApi,
  suspendProjectDeliveryApi,
  type DeliveryV2AdminProjectView as AdminProjectView,
} from "@/application/delivery";

type Segment = "bookings" | "flags" | "log";

export function AdminProjectPage() {
  const params = useParams<{ projectId?: string }>();
  const projectId = params.projectId ?? "";
  const [view, setView] = useState<AdminProjectView | null>(null);
  /* إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026): التحميل ليس خطأ —
   * حالات منفصلة loading/ready/error، وفشل التحديث لا يمسح البيانات الظاهرة. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [segment, setSegment] = useState<Segment>("bookings");
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifyText, setNotifyText] = useState("");
  const [error, setError] = useState<string | null>(null);
  /* أ.14 قرار 3 (لوحة الإدارة — D-009): إعادة حجز التوصيل بسببه الإلزامي —
   * الحقل بجانب زر الإعادة في شاشة المشروع الحالية نفسها. */
  const [restoreReason, setRestoreReason] = useState("");
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  /* M-17 (أمر 26/12/2026): إيقاف حجز التوصيل بسببه الإلزامي وخطوة تأكيد
   * ورسالة عند الفشل — داخل شاشة المشروع بجانب الإعادة (الشاشة
   * المستقلة القديمة حُذفت: كانت تطلب مشاريع المدير نفسه فتفرغ دائماً). */
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendConfirmOpen, setSuspendConfirmOpen] = useState(false);
  const [suspendedNotice, setSuspendedNotice] = useState<string | null>(null);
  const [suspendBusy, setSuspendBusy] = useState(false);

  const reload = useCallback(() => {
    fetchAdminProject(projectId)
      .then(result => {
        setView(result);
        setPhase("ready");
      })
      /* الفشل لا يمسح المشروع الظاهر — view يبقى كما هو. */
      .catch(() => setPhase("error"));
  }, [projectId]);
  useEffect(reload, [reload]);

  /* الفشل بلا بيانات — حالة الخطأ القائمة وإعادتها تعيد الطلب نفسه. */
  if (view === null && phase === "error") {
    return <DeliveryErrorState onRetry={() => void reload()} testId="a15-error" />;
  }
  if (view === null) {
    return <DeliveryLoadingState testId="a15-loading" />;
  }

  const send = async () => {
    setError(null);
    try {
      await adminNotify("project", projectId, notifyText.trim());
      setNotifyOpen(false);
      setNotifyText("");
    } catch {
      setError(t("v2.error.title"));
    }
  };

  const restore = async () => {
    setRestoreBusy(true);
    setError(null);
    try {
      await restoreProjectDeliveryApi(projectId, restoreReason);
      setRestoredNotice(t("a15.restored"));
      setRestoreReason("");
      reload();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setRestoreBusy(false);
    }
  };

  /* M-17: الإيقاف بعد التأكيد فقط — الضغطة الأولى تفتح التأكيد، و«نعم،
   * أوقف» وحدها ترسل. الفشل يظهر رسالة (كان يُبتلع بصمت في الشاشة القديمة). */
  const suspend = async () => {
    setSuspendBusy(true);
    setError(null);
    try {
      const impact = await suspendProjectDeliveryApi(projectId, suspendReason);
      setSuspendedNotice(tf("a15.cancelled_n", { N: String(impact.cancelledOpenRequests) }));
      setSuspendConfirmOpen(false);
      setSuspendReason("");
      reload();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setSuspendBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a15-project">
      {/* فشل تحديث بعد فعل والمشروع الظاهر باقٍ — خطأ أعلاه مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="a15-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{view.projectName}</h1>
      {view.suspended ? (
        <Notice tone="error" data-testid="a15-suspended">
          {tf("o16.banner", { المشروع: view.projectName, السبب: view.suspensionReason ?? "" })}
        </Notice>
      ) : null}
      {/* أ.14 قرار 3: إعادة حجز التوصيل بسببه الإلزامي — الحقل بجانب زر
       * الإعادة، والزر مقفول حتى 3 أحرف كنمط الإيقاف نفسه. */}
      {restoredNotice !== null ? (
        <Notice tone="info" data-testid="a15-restore-done">
          {restoredNotice}
        </Notice>
      ) : null}
      {/* M-17 (أمر 26/12/2026): أثر الإيقاف — عدد الطلبات الملغاة. */}
      {suspendedNotice !== null ? (
        <Notice tone="info" data-testid="a15-suspend-done">
          {suspendedNotice}
        </Notice>
      ) : null}
      {view.suspended ? (
        <div data-testid="a15-restore-box" className="micro-dl-sheet">
          <label className="micro-dl-field">
            <span>{t("a15.restore_reason")}</span>
            <input
              data-testid="a15-restore-reason"
              value={restoreReason}
              maxLength={300}
              onChange={e => setRestoreReason(e.target.value)}
            />
          </label>
          <Button
            data-testid="a15-restore-btn"
            disabled={restoreBusy || restoreReason.trim().length < 3}
            onClick={() => void restore()}
          >
            {t("a15.restore")}
          </Button>
        </div>
      ) : null}
      {/* M-17 (أمر 26/12/2026): إيقاف حجز التوصيل للمشروع — الحقل بجانب
       * زر الإيقاف، مقفول دون سبب (3 أحرف على الأقل)، بجانب صندوق الإعادة
       * نفسه. يظهر للمشروع غير الموقوف فقط (الموقوف يعرض الإعادة بدلاً منه). */}
      {view.suspended ? null : (
        <div data-testid="a15-suspend-box" className="micro-dl-sheet">
          <label className="micro-dl-field">
            <span>{t("a15.reason")}</span>
            <input
              data-testid="a15-suspend-reason"
              value={suspendReason}
              maxLength={300}
              onChange={e => setSuspendReason(e.target.value)}
            />
          </label>
          <Button
            data-testid="a15-suspend-btn"
            disabled={suspendReason.trim().length < 3}
            onClick={() => setSuspendConfirmOpen(true)}
          >
            {t("a15.suspend")}
          </Button>
        </div>
      )}
      {suspendConfirmOpen ? (
        <section
          className="micro-dl-sheet"
          data-testid="a15-suspend-confirm"
          aria-label={t("a15.suspend_confirm_title")}
        >
          <h2>{t("a15.suspend_confirm_title")}</h2>
          <p className="micro-dl-body">{tf("a15.suspend_confirm_body", { السبب: suspendReason })}</p>
          {error !== null ? (
            <Notice tone="error" data-testid="a15-suspend-error">
              {error}
            </Notice>
          ) : null}
          <Button data-testid="a15-suspend-confirm-btn" disabled={suspendBusy} onClick={() => void suspend()}>
            {t("a15.suspend_confirm_yes")}
          </Button>
          <Button
            action="secondary"
            data-testid="a15-suspend-cancel"
            onClick={() => setSuspendConfirmOpen(false)}
          >
            {t("o11.back")}
          </Button>
        </section>
      ) : null}
      <p className="micro-dl-body" data-testid="a15-flags-count">
        {tf("a15.flags_count", { إشارات: String(view.flags.length), حجوزات: String(view.bookings.length) })}
      </p>
      <nav aria-label={t("a15.segment_bookings")} data-testid="a15-segments">
        {(["bookings", "flags", "log"] as Segment[]).map(seg => (
          <button
            key={seg}
            type="button"
            data-testid={`a15-segment-${seg}`}
            aria-pressed={segment === seg}
            onClick={() => setSegment(seg)}
          >
            {seg === "bookings"
              ? t("a15.segment_bookings")
              : seg === "flags"
                ? t("a15.segment_flags")
                : t("a15.segment_log")}
          </button>
        ))}
      </nav>
      {segment === "bookings" ? (
        <ul data-testid="a15-bookings">
          {view.bookings.map(row => (
            <li key={row.bookingId} className="micro-dl-body" data-testid="a15-booking-row">
              {String(row.bookingNo)} · {row.driverName ?? "—"} ·{" "}
              {/* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ والوقت عبر النواة الكنونية لا toLocale المحلية. */}
              {adminDeliveryMoneyText(row.agreedFareMinor ?? row.offeredFareMinor ?? "0", "detailed")} ·{" "}
              {formatLocalDate(businessDateFromTimestamp(new Date(row.createdAt).toISOString())) ?? "—"}
            </li>
          ))}
          {view.bookings.length === 0 ? <p className="micro-dl-body">{t("a08.empty")}</p> : null}
        </ul>
      ) : null}
      {segment === "flags" ? (
        <ul data-testid="a15-flags">
          {view.flags.map((flag, index) => (
            <li key={index} className="micro-dl-body" data-testid="a15-flag-row">
              {formatLocalDate(businessDateFromTimestamp(new Date(flag.createdAt).toISOString())) ?? "—"} ·{" "}
              {flag.kind}
            </li>
          ))}
          {view.flags.length === 0 ? <p className="micro-dl-body">{t("a08.empty")}</p> : null}
        </ul>
      ) : null}
      {segment === "log" ? (
        <ul data-testid="a15-log">
          {view.log.map((entry, index) => (
            <li key={index} className="micro-dl-body" data-testid="a15-log-row">
              {formatLocalDateTime(new Date(entry.at).toISOString()) ?? "—"} · {entry.kind}
              {entry.bookingNo !== null ? ` · ${String(entry.bookingNo)}` : ""}
            </li>
          ))}
          {view.log.length === 0 ? <p className="micro-dl-body">{t("a08.empty")}</p> : null}
        </ul>
      ) : null}
      <footer className="micro-dl-actionbar" data-testid="a15-actions">
        <Button action="secondary" data-testid="a15-notify" onClick={() => setNotifyOpen(true)}>
          {t("a15.notify")}
        </Button>
      </footer>
      {notifyOpen ? (
        <section className="micro-dl-sheet" data-testid="a15-notify-sheet" aria-label={t("a16.title")}>
          <h2>{tf("a16.title", { الاسم: view.projectName })}</h2>
          <label className="micro-dl-field">
            <span>{t("a16.text")}</span>
            <textarea
              data-testid="a15-notify-text"
              rows={3}
              maxLength={300}
              value={notifyText}
              onChange={e => setNotifyText(e.target.value)}
            />
          </label>
          <p className="micro-dl-body">{tf("a16.preview", { النص: notifyText })}</p>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a15-notify-send"
            disabled={notifyText.trim().length < 3}
            onClick={() => void send()}
          >
            {t("a16.send")}
          </Button>
          <Button action="secondary" onClick={() => setNotifyOpen(false)}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}
    </section>
  );
}

export default AdminProjectPage;
