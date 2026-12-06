/**
 * O-10 «تفاصيل الحجز» (خطة التسليم 3ب — المواصفة §8/O-10 حتى حالة «مؤكد»):
 * بطاقة الخطوة التالية بحسب الحالة (ص1/ص2/ص3/ص4/ص16/ص17/ص18)، وقسم
 * السائق بلوحة بعد التأكيد (قرار 17)، والقرارات: وافق على السعر، ورفضه
 * (O-11.1)، والإلغاء بوضعيّه (G-09 — قرار 11)، والسجل الدائم.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  approveBookingPrice,
  cancelBooking,
  fetchBooking,
  rejectBookingPrice,
  type DeliveryV2BookingDetail as BookingDetail,
} from "@/application/delivery";
import { fetchDeliveryV2Projects } from "@/application/delivery";

function statusKey(status: string): string {
  const map: Record<string, string> = {
    awaiting_driver: "st.awaiting_driver",
    awaiting_price_approval: "st.awaiting_price",
    confirmed: "st.confirmed",
    driver_declined: "st.driver_declined",
    cancelled: "st.cancelled",
    expired: "st.expired",
  };
  return map[status] ?? "st.expired";
}

export function BookingDetailPage({ bookingId }: { bookingId: string }) {
  const [, navigate] = useLocation();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(projects => setProjectId(projects.length > 0 ? projects[0].id : null))
      .catch(() => setProjectId(null));
  }, []);

  const reload = useCallback(() => {
    fetchBooking(bookingId)
      .then(body => setBooking(body.booking))
      .catch(() => setBooking(null));
  }, [bookingId]);
  useEffect(reload, [reload]);

  if (booking === null) {
    return <section className="micro-dl-page"><EmptyState title={t("v2.error.title")} action={<Button onClick={reload}>{t("v2.error.action")}</Button>} /></section>;
  }

  const driver = booking.counterpart;
  const fare = booking.agreedFareMinor ?? booking.offeredFareMinor;

  const doApprove = () => {
    if (projectId === null) return;
    void approveBookingPrice(bookingId, projectId).then(reload);
  };
  const doReject = () => setRejectOpen(true);
  const doRejectConfirm = () => {
    if (projectId === null) return;
    void rejectBookingPrice(bookingId, projectId).then(() => { setRejectOpen(false); reload(); });
  };
  const doCancel = () => {
    if (projectId === null) return;
    const mode = booking.status === "awaiting_driver" ? "before_reply" : "after_confirm";
    void cancelBooking(bookingId, projectId, mode, cancelReason).then(() => { setConfirmCancel(false); reload(); });
  };

  return (
    <section className="micro-dl-page" data-testid="o10-detail">
      <h1 className="micro-dl-page-title">{tf("o10.title", { رقم: String(booking.bookingNo) })}</h1>
      {booking.status === "awaiting_driver" ? (
        <Notice tone="info" data-testid="o10-card-awaiting">
          <p>{tf("card.awaiting", { السائق: driver.displayName ?? "" })}</p>
          <p className="micro-dl-body">{tf("card.awaiting_sub", { الوقت: new Date(booking.arrivalStart).getHours().toString() })}</p>
        </Notice>
      ) : null}
      {booking.status === "awaiting_price_approval" ? (
        <Notice tone="waiting" data-testid="o10-card-price">
          <p>{tf("card.price_wait", { السائق: driver.displayName ?? "", السعر: fare ?? "" })}</p>
          <Button data-testid="o10-price-approve" onClick={doApprove}>{t("card.price_approve")}</Button>{" "}
          <Button data-testid="o10-price-reject" onClick={doReject}>{t("card.price_reject")}</Button>
        </Notice>
      ) : null}
      {booking.status === "confirmed" ? <Notice tone="info" data-testid="o10-card-confirmed">{tf("card.confirmed", { السائق: driver.displayName ?? "", اليوم: "", الوقت: booking.pickupAt !== null ? new Date(booking.pickupAt).getHours().toString() : "" })}</Notice> : null}
      {booking.status === "driver_declined" ? <Notice tone="neutral" data-testid="o10-card-apologized">{tf("card.apologized", { السائق: driver.displayName ?? "", السبب: booking.apologyReason ?? "" })}</Notice> : null}
      {booking.status === "cancelled" ? <Notice tone="neutral">{t("card.cancelled")}</Notice> : null}
      {booking.status === "expired" ? <Notice tone="neutral">{t("card.expired")}</Notice> : null}

      <section aria-label={t("o10.driver_section")} data-testid="o10-driver">
        <h2 className="micro-dl-section-title">{driver.kind === "driver" ? t("o10.driver_section") : t("o10.project_section")}</h2>
        <p className="micro-dl-body">
          {driver.displayName ?? "—"}
          {driver.driverNo !== null ? ` · ${tf("o04.driver_no", { رقم: String(driver.driverNo) })}` : ""}
          {driver.phone !== null ? (
            <>
              {" · "}
              <a href={`tel:${driver.phone}`}>{t("o04.call")}</a>
              {" · "}
              <a href={`https://wa.me/${driver.phone}`}>{t("o04.whatsapp")}</a>
            </>
          ) : null}
        </p>
        {driver.plateNo !== null ? (
          <p className="micro-dl-body" data-testid="o10-plate">
            {t("o10.plate")} <strong>{driver.plateNo}</strong> — {t("o10.plate_note")}
          </p>
        ) : null}
      </section>

      <p className="micro-dl-body" data-testid="o10-route">
        {t(statusKey(booking.status))} · {booking.draft.from.governorate} ← {booking.draft.to.governorate || booking.draft.from.governorate}
      </p>
      <p className="micro-dl-body" data-testid="o10-times">
        {t("o05.ready_from")} {new Date(booking.readyFrom).toLocaleString("ar-JO")}
        {booking.pickupAt !== null ? ` · ${tf("bk.pickup_at", { الوقت: new Date(booking.pickupAt).toLocaleTimeString("ar-JO") })}` : ""}
        {` · ${tf("bk.until", { الوقت: new Date(booking.arrivalEnd).toLocaleTimeString("ar-JO") })}`}
      </p>
      {fare !== null ? <p className="micro-dl-body" data-testid="o10-fare">{tf("bk.money", { المبلغ: fare })}</p> : null}
      {booking.draft.notes !== null ? <p className="micro-dl-body">{booking.draft.notes}</p> : null}

      <section aria-label={t("o10.log_section")} data-testid="o10-log">
        <h2 className="micro-dl-section-title">{t("o10.log_section")}</h2>
        <ul>
          {booking.events.map(event => (
            <li key={event.id} className="micro-dl-body">
              {new Date(event.createdAt).toLocaleString("ar-JO")} — {event.eventType}
            </li>
          ))}
        </ul>
      </section>

      <footer className="micro-dl-actionbar" data-testid="o10-actions">
        {booking.status === "awaiting_driver" || booking.status === "confirmed" ? (
          <Button tone="danger" data-testid="o10-cancel" onClick={() => setConfirmCancel(true)}>
            {booking.status === "awaiting_driver" ? t("g09.cancel_request_yes") : t("g09.cancel_booking_yes")}
          </Button>
        ) : null}
      </footer>

      {confirmCancel ? (
        <section className="micro-dl-sheet" data-testid="g09-sheet" aria-label={t("g09.cancel_confirm_title")}>
          <h2>{booking.status === "awaiting_driver" ? t("g09.cancel_request_title") : t("g09.cancel_booking_title")}</h2>
          {booking.status === "confirmed" ? (
            <>
              <h3>{t("g09.cancel_confirm_title")}</h3>
              <label className="micro-dl-field">
                <span>{t("g09.reason")}</span>
                <input data-testid="g09-reason" value={cancelReason} onChange={e => setCancelReason(e.target.value)} />
              </label>
            </>
          ) : (
            <p className="micro-dl-body">{tf("g09.cancel_request_body", { السائق: driver.displayName ?? "" })}</p>
          )}
          <Button tone="danger" data-testid="g09-confirm" onClick={doCancel}>
            {booking.status === "awaiting_driver" ? t("g09.cancel_request_yes") : t("g09.cancel_booking_yes")}
          </Button>
          <Button tone="text" onClick={() => setConfirmCancel(false)}>{t("o11.back")}</Button>
        </section>
      ) : null}

      {rejectOpen ? (
        <section className="micro-dl-sheet" data-testid="o11-sheet" aria-label={t("o11.reject_title")}>
          <h2>{t("o11.reject_title")}</h2>
          <p className="micro-dl-body">{tf("o11.reject_body", { السائق: driver.displayName ?? "" })}</p>
          <Button tone="danger" data-testid="o11-confirm" onClick={doRejectConfirm}>{t("o11.reject_yes")}</Button>
          <Button tone="text" onClick={() => setRejectOpen(false)}>{t("o11.back")}</Button>
        </section>
      ) : null}
    </section>
  );
}

export default BookingDetailPage;
