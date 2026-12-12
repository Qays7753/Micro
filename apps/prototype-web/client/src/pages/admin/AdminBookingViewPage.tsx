/**
 * لوحة الإدارة — الخطوة 5 (أ.6/أ.11 البند 5): عرض الحجز للقراءة —
 * شاشة الحجز الإدارية نفسها (A-09) بلا شريط قرار للحجز الذي ليس لدى
 * الإدارة: ما يجمعه A-09 من الطرفين والمسار والغرض والمبلغ، بلا أي زر
 * قرار — الحجز الذي له حالة إدارية مفتوحة تفتح شاشته القائمة (A-09) من
 * نتائج البحث نفسها، وهنا يظهر رابطها.
 *
 * المسار: /admin/delivery/bookings/:bookingNo — رابط مباشر يعمل بالتحديث
 * داخل الإطار (أ.13)، ويقبل المعرّف (bkg_…) كذلك في نقطة القراءة.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { fetchAdminBookingView, type AdminBookingViewResponse } from "@/application/admin";

/** حالات الحجز الاثنتا عشرة (ديليفري v2) — كما تُعرض للمدير. */
const BOOKING_STATUS_LABELS: Record<string, string> = {
  awaiting_driver: "بانتظار سائق",
  awaiting_price_approval: "بانتظار قبول السعر",
  confirmed: "مؤكد",
  with_driver: "مع السائق",
  delivery_failed: "فشل التوصيل",
  delivered: "تم التوصيل",
  with_admin: "لدى الإدارة",
  completed: "منجز",
  not_completed: "غير منجز",
  cancelled: "ملغى",
  driver_declined: "رفضه السائق",
  expired: "منتهي",
};

/** غرض الحجز كما يقرأه المدير من مسودة الحجز نفسها (payload_json). */
interface BookingDraft {
  from?: { governorate?: string; area?: string; description?: string | null } | null;
  to?: { governorate?: string; area?: string; description?: string | null } | null;
  load?: { loadClass?: string | null; pieceCount?: number | null; description?: string | null } | null;
}

function routeLineOf(draft: BookingDraft | null): string | null {
  if (draft === null) return null;
  const from = draft.from?.governorate ?? null;
  const to = draft.to?.governorate ?? null;
  if (from === null && to === null) return null;
  return `${from ?? "—"} → ${to ?? "—"}`;
}

export default function AdminBookingViewPage() {
  const params = useParams<{ bookingNo?: string }>();
  const bookingNo = params.bookingNo ?? "";
  const [, navigate] = useLocation();
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [view, setView] = useState<AdminBookingViewResponse | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "refused" | "missing">("loading");

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminBookingView(bookingNo)
      .then(body => {
        setView(body);
        setPhase("ready");
      })
      .catch(cause => {
        if (cause instanceof ApiError && cause.status === 403) setPhase("refused");
        else if (cause instanceof ApiError && cause.status === 404) setPhase("missing");
        else setPhase("error");
      });
  }, [bookingNo]);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإدارة…
      </div>
    );
  }

  if (sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-booking-view-session-failed">
        <h1>الحجز</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
        <Button action="secondary" onClick={() => void refresh()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-booking-view-refused">
        <h1>الحجز</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ فتح الحجز…
      </div>
    );
  }

  if (phase === "missing" || phase === "refused" || phase === "error" || view === null) {
    return (
      <section className="micro-dl-page" data-testid="admin-booking-view-missing">
        <EmptyState
          title={phase === "refused" ? "هذه الشاشة لحساب الإدارة وحده." : "لا يوجد حجز بهذا الرقم."}
          action={
            <Button action="secondary" onClick={() => navigate("/admin")}>
              ارجع إلى بانتظارك
            </Button>
          }
        />
      </section>
    );
  }

  const { booking, owner, driver, openCase } = view;
  let draft: BookingDraft | null = null;
  try {
    const parsed = JSON.parse(booking.payloadJson ?? "{}") as { draft?: BookingDraft | null };
    draft = parsed.draft ?? null;
  } catch {
    draft = null;
  }
  const routeLine = routeLineOf(draft);

  return (
    <section className="micro-dl-page" data-testid="admin-booking-view">
      <h1 className="micro-dl-page-title">الحجز {booking.bookingNo}</h1>
      <p className="micro-dl-body" data-testid="admin-booking-view-status">
        {BOOKING_STATUS_LABELS[booking.status] ?? booking.status} · {booking.projectName}
      </p>
      {/* بلا شريط قرار (أ.11 البند 5): الحجز ليس لدى الإدارة — وإذا فُتحت له
       * حالة إدارية فالرابط إليها ظاهر. */}
      {openCase !== null ? (
        <Notice tone="info" data-testid="admin-booking-view-case">
          لهذا الحجز حالة لدى الإدارة —{" "}
          <button
            type="button"
            className="admin-link-button"
            data-testid="admin-booking-view-case-link"
            onClick={() => navigate(`/admin/delivery/cases/${openCase.caseId}`)}
          >
            افتح شاشة الحجز الإدارية
          </button>
        </Notice>
      ) : null}

      <section aria-label="صاحب المشروع" data-testid="admin-booking-view-owner">
        <h2 className="micro-dl-section-title">صاحب المشروع</h2>
        <p className="micro-dl-body">
          {owner.name ?? "—"}
          {owner.phone !== null ? ` · ${owner.phone}` : ""}
        </p>
      </section>
      <section aria-label="السائق" data-testid="admin-booking-view-driver">
        <h2 className="micro-dl-section-title">السائق</h2>
        <p className="micro-dl-body">
          {driver.name ?? "—"}
          {driver.driverNo !== null ? ` · السائق ${driver.driverNo}` : ""}
          {driver.phone !== null ? ` · ${driver.phone}` : ""}
        </p>
      </section>
      {routeLine !== null ? (
        <section aria-label="المسار" data-testid="admin-booking-view-route">
          <h2 className="micro-dl-section-title">المسار</h2>
          <p className="micro-dl-body">{routeLine}</p>
          <p className="micro-dl-caption">
            {draft?.from?.area ?? ""} {draft?.from?.area ? "·" : ""} {draft?.to?.area ?? ""}
          </p>
        </section>
      ) : null}
      {draft?.load != null ? (
        <section aria-label="الغرض" data-testid="admin-booking-view-load">
          <h2 className="micro-dl-section-title">الغرض</h2>
          <p className="micro-dl-body">
            {draft.load.description ?? "—"}
            {draft.load.pieceCount != null ? ` · ${draft.load.pieceCount} قطعة` : ""}
          </p>
        </section>
      ) : null}
      {booking.codAmountMinor !== null ? (
        <section className="micro-dl-money" data-testid="admin-booking-view-money">
          <p className="micro-dl-body">
            المبلغ المحصل: {deliveryMoneyText(booking.codAmountMinor, "detailed")}
            {booking.netMinor !== null ? ` · الصافي: ${deliveryMoneyText(booking.netMinor, "detailed")}` : ""}
            {booking.codHandedAt !== null ? " · سُلّم المبلغ" : ""}
            {booking.codConfirmedAt !== null ? " · أُكد الاستلام" : ""}
          </p>
        </section>
      ) : booking.agreedFareMinor !== null || booking.offeredFareMinor !== null ? (
        <section className="micro-dl-money" data-testid="admin-booking-view-money">
          <p className="micro-dl-body">
            الأجرة: {deliveryMoneyText(booking.agreedFareMinor ?? booking.offeredFareMinor, "detailed")}
          </p>
        </section>
      ) : null}
      {booking.adminNote !== null ? (
        <p className="micro-dl-body" data-testid="admin-booking-view-admin-note">
          ملاحظة الإدارة: {booking.adminNote}
        </p>
      ) : null}
      <p className="micro-dl-caption" data-testid="admin-booking-view-times">
        الطلب من {formatLocalDateTime(new Date(booking.readyFrom).toISOString()) ?? "—"} · الوصول{" "}
        {formatLocalDateTime(new Date(booking.arrivalStart).toISOString()) ?? "—"}
      </p>
      <p className="micro-admin-note">عرض للقراءة — هذا الحجز ليس لديك في أي طابور قرار.</p>
    </section>
  );
}
