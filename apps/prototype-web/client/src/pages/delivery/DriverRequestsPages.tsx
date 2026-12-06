/**
 * D-05 «الطلبات» + D-06 «تفاصيل الطلب الجديد» بورقتيه + D-08 «عملي»
 * (خطة التسليم 3ب — المواصفة §9): أجندة الطلبات الجديدة للسائق وردّه
 * (ورقة أ: وافق بـ{السعر} والجلب داخل الحدود — قرار 16 واليوم الكامل
 * ثابت بقرار 3 وتقاطع اليوم الكامل تنبيه بقرار 7؛ وورقة ب: اعتذر بسببه)
 * وعمله المؤكد. §0.1: المنطق الآن والشكل لاحقاً.
 */
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText, formatDeliveryMinor } from "@/components/delivery/Money";
import {
  driverApproveRequest,
  driverApologizeRequest,
  fetchDriverRequestDetail,
  fetchDeliveryV2DriverRequests,
  fetchDriverWork,
  type DeliveryV2BookingDetail as BookingDetail,
  type DeliveryV2BookingRow as BookingRow,
} from "@/application/delivery";

const HOUR = 60 * 60 * 1000;

export function DriverRequestsPage() {
  const [, navigate] = useLocation();
  const [view, setView] = useState<Awaited<ReturnType<typeof fetchDeliveryV2DriverRequests>> | null>(null);

  useEffect(() => {
    fetchDeliveryV2DriverRequests()
      .then(result => setView(result))
      .catch(() => setView(null));
  }, []);

  if (view === null) return null;
  return (
    <section className="micro-dl-page" data-testid="d05-requests">
      <h1 className="micro-dl-page-title">{t("d05.title")}</h1>
      {view.newRequests.length === 0 && view.awaitingOwnerPrice.length === 0 ? (
        <EmptyState title={t("d05.empty")} />
      ) : null}
      <ul>
        {view.newRequests.map(row => (
          <li key={row.bookingId} className="micro-dl-row" data-testid="d05-row">
            <button
              type="button"
              className="micro-dl-row-main"
              onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}
            >
              {row.projectName ?? "—"} · {row.fromGovernorate} ← {row.toGovernorate || row.fromGovernorate}
              {row.offeredFareMinor !== null
                ? ` · ${deliveryMoneyText(row.offeredFareMinor, "detailed")}`
                : ` · ${t("d05.set_price")}`}
            </button>
          </li>
        ))}
      </ul>
      {view.awaitingOwnerPrice.length > 0 ? (
        <section aria-label={t("d05.awaiting_section")}>
          <h2 className="micro-dl-section-title">
            {tf("d05.awaiting_section", { N: String(view.awaitingOwnerPrice.length) })}
          </h2>
          <ul>
            {view.awaitingOwnerPrice.map(row => (
              <li key={row.bookingId} className="micro-dl-row" data-testid="d05-awaiting-row">
                <button type="button" onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}>
                  {row.projectName ?? "—"} · {deliveryMoneyText(row.agreedFareMinor, "detailed")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

export function DriverRequestDetailPage({ bookingId }: { bookingId?: string }) {
  const [, navigate] = useLocation();
  const params = useParams<{ bookingId?: string }>();
  const id = bookingId ?? params.bookingId ?? "";
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [sheet, setSheet] = useState<"approve" | "apologize" | null>(null);
  const [price, setPrice] = useState("");
  const [pickupAt, setPickupAt] = useState(0);
  const [reason, setReason] = useState("");

  useEffect(() => {
    fetchDriverRequestDetail(id)
      .then(body => {
        setBooking(body.booking);
        setPrice(body.booking.offeredFareMinor ?? "");
        setPickupAt(body.booking.readyFrom);
      })
      .catch(() => setBooking(null));
  }, [id]);

  if (booking === null) return null;
  const project = booking.counterpart;

  const doApprove = () => {
    void driverApproveRequest(id, price, pickupAt).then(() => navigate("/v2/driver/requests"));
  };
  const doApologize = () => {
    void driverApologizeRequest(id, reason).then(() => navigate("/v2/driver/requests"));
  };

  return (
    <section className="micro-dl-page" data-testid="d06-detail">
      <h1 className="micro-dl-page-title">
        {tf("d06.title", { المشروع: project.projectName ?? project.displayName ?? "" })}
      </h1>
      {booking.modifiedAt !== null ? (
        <Notice tone="info" data-testid="d06-modified">
          {t("d05.modified_badge")}
        </Notice>
      ) : null}
      {booking.fullDayOverlap !== null ? (
        <Notice tone="info" data-testid="d06-overlap">
          {tf("d06.full_day_overlap", {
            المشروع: booking.fullDayOverlap.projectName,
            البداية: new Date(booking.fullDayOverlap.start).getHours().toString(),
            النهاية: new Date(booking.fullDayOverlap.end).getHours().toString(),
          })}
        </Notice>
      ) : null}
      <section aria-label={t("o10.project_section")}>
        <h2 className="micro-dl-section-title">{t("o10.project_section")}</h2>
        <p className="micro-dl-body" data-testid="d06-project">
          {project.displayName ?? "—"}
          {project.phone !== null ? (
            <>
              {" · "}
              <a href={`tel:${project.phone}`}>{t("o04.call")}</a>
              {" · "}
              <a href={`https://wa.me/${project.phone}`}>{t("o04.whatsapp")}</a>
            </>
          ) : null}
        </p>
      </section>
      <p className="micro-dl-body" data-testid="d06-route">
        {booking.draft.from.governorate} ← {booking.draft.to.governorate || booking.draft.from.governorate}
      </p>
      <p className="micro-dl-body" data-testid="d06-times">
        {t("d06.pickup_hint")} · {t("o05.ready_from")} {new Date(booking.readyFrom).toLocaleString("ar-JO")}
      </p>
      {booking.offeredFareMinor !== null ? (
        <p className="micro-dl-body" data-testid="d06-fare">
          {tf("d06.fare_your_price", {
            السعر: formatDeliveryMinor(booking.offeredFareMinor, "detailed") ?? "",
          })}
        </p>
      ) : (
        <p className="micro-dl-body">{t("d06.fare_no_price")}</p>
      )}
      <footer className="micro-dl-actionbar" data-testid="d06-actions">
        <Button data-testid="d06-approve-open" onClick={() => setSheet("approve")}>
          {t("d06.approve")}
        </Button>{" "}
        <Button data-testid="d06-apologize-open" onClick={() => setSheet("apologize")}>
          {t("d06.apologize")}
        </Button>
      </footer>
      {sheet === "approve" ? (
        <section
          className="micro-dl-sheet"
          data-testid="d06-approve-sheet"
          aria-label={t("d06.approve_title")}
        >
          <h2>{t("d06.approve_title")}</h2>
          <label className="micro-dl-field">
            <span>{t("d06.price")}</span>
            <input
              data-testid="d06-price"
              inputMode="numeric"
              value={price}
              onChange={e => setPrice(e.target.value)}
            />
          </label>
          <label className="micro-dl-field">
            <span>{t("d06.pickup_time")}</span>
            <input
              type="datetime-local"
              data-testid="d06-pickup"
              onChange={e => setPickupAt(new Date(e.target.value).getTime() || booking.readyFrom)}
            />
          </label>
          <Button block data-testid="d06-approve" disabled={price.length === 0} onClick={doApprove}>
            {tf("d06.approve_with", { السعر: formatDeliveryMinor(price, "detailed") ?? price })}
          </Button>
        </section>
      ) : null}
      {sheet === "apologize" ? (
        <section
          className="micro-dl-sheet"
          data-testid="d06-apologize-sheet"
          aria-label={t("d06.apologize_title")}
        >
          <h2>{t("d06.apologize_title")}</h2>
          <label className="micro-dl-field">
            <span>{t("g09.reason")}</span>
            <input
              data-testid="d06-apologize-reason"
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
          </label>
          <Button block data-testid="d06-apologize" onClick={doApologize}>
            {t("d06.apologize_yes")}
          </Button>
        </section>
      ) : null}
    </section>
  );
}

export function DriverWorkPage() {
  const [rows, setRows] = useState<BookingRow[] | null>(null);
  useEffect(() => {
    fetchDriverWork()
      .then(body => setRows(body.work))
      .catch(() => setRows(null));
  }, []);
  if (rows === null) return null;
  return (
    <section className="micro-dl-page" data-testid="d08-work">
      <h1 className="micro-dl-page-title">{t("d08.title")}</h1>
      {rows.length === 0 ? <EmptyState title={t("d08.empty")} /> : null}
      <ul>
        {rows.map(row => (
          <li key={row.bookingId} className="micro-dl-row" data-testid="d08-row">
            {row.projectName ?? "—"} · {t("st.confirmed")} · {row.fromGovernorate} ←{" "}
            {row.toGovernorate || row.fromGovernorate}
            {row.pickupAt !== null
              ? ` · ${tf("bk.pickup_at", { الوقت: new Date(row.pickupAt).getHours().toString() })}`
              : ""}
          </li>
        ))}
      </ul>
    </section>
  );
}
