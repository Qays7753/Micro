/**
 * لوحة الإدارة — الخطوة 5 (أ.6/أ.11 البند 5): عرض الحجز للقراءة —
 * شاشة الحجز الإدارية نفسها (A-09) بلا شريط قرار للحجز الذي ليس لدى
 * الإدارة: ما يجمعه A-09 من الطرفين والمسار والغرض والمبلغ، بلا أي زر
 * قرار — الحجز الذي له حالة إدارية مفتوحة تفتح شاشته القائمة (A-09) من
 * نتائج البحث نفسها، وهنا يظهر رابطها.
 *
 * المسار: /admin/delivery/bookings/:bookingNo — رابط مباشر يعمل بالتحديث
 * داخل الإطار (أ.13)، ويقبل المعرّف (bkg_…) كذلك في نقطة القراءة.
 *
 * ثغرة الخطوة 5 (أ.6 — Q129): «إلغاء الحجز الإداري» عاد هنا — إلغاء الحجز
 * الجاري بقرار إداري مع سبب إلزامي (أ.14.4) وتأكيد، عبر النقطة الخادمية
 * القائمة من الخطوة 2 حصراً (الحالات الجارية الثلاث التي يعمل عليها
 * الإلغاء) — لا شاشة مستقلة ولا تغيير في منطق الإلغاء الخادمي، والسطر في
 * السجل من الخادم، والصفحة تتحدث بعد القرار.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { deliveryMoneyText } from "@/components/delivery/Money";
import {
  cancelAdminBooking,
  fetchAdminBookingView,
  type AdminBookingViewResponse,
} from "@/application/admin";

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

/** الحالات الجارية الثلاث التي يعمل عليها الإلغاء الإداري خادمياً —
 * مطابقة حرفياً لـONGOING_BOOKING_STATUSES في adminPanel.ts: الخادم هو
 * الحاكم (يرفض غير الجارية 404)، والواجهة تعرض الزر للمدير عليها فقط. */
const ONGOING_BOOKING_STATUSES: ReadonlySet<string> = new Set([
  "awaiting_driver",
  "awaiting_price_approval",
  "confirmed",
]);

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
  /* ثغرة الخطوة 5 (أ.6 — Q129): ورقة إلغاء الحجز الجاري — سبب إلزامي
   * (3 أحرف = ADMIN_REASON_MIN، والخادم يتحقق) وتأكيد على الزر نفسه. */
  const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [decided, setDecided] = useState(false);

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
  const ongoing = ONGOING_BOOKING_STATUSES.has(booking.status);

  /* إلغاء الحجز الجاري بقرار إداري: النقطة الخادمية القائمة من الخطوة 2 حصراً —
   * السبب إلزامي (الخادم يحكم) والسطر من الخادم والصفحة تتحدث. */
  const runCancel = async () => {
    if (cancelBusy) return;
    setCancelBusy(true);
    setCancelError(null);
    try {
      await cancelAdminBooking(booking.bookingId, cancelReason.trim());
      setCancelSheetOpen(false);
      setCancelReason("");
      setDecided(true);
      load();
    } catch {
      setCancelError("تعذر تسجيل الإلغاء — أعد المحاولة.");
    } finally {
      setCancelBusy(false);
    }
  };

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
      {decided ? (
        <Notice tone="success" data-testid="admin-booking-view-decided">
          ُنفذ الإلغاء وسُجّل بفاعله وسببه في السجل.
        </Notice>
      ) : null}
      {/* ثغورة الخطوة 5 (أ.6 — Q129): «إلغي الحجز» للحجوز الجاري — ورقة
       * سبب إلزامي وتأكيد على الزر نفسه. */}
      {ongoing ? (
        <div className="admin-person-actions" data-testid="admin-booking-view-cancel-bar">
          <Button
            action="destructive"
            data-testid="admin-booking-cancel-open"
            onClick={() => setCancelSheetOpen(true)}
          >
            إلغي الحجز
          </Button>
        </div>
      ) : null}
      {cancelSheetOpen ? (
        <section
          className="admin-person-sheet"
          role="alertdialog"
          aria-label="إلغاء الحجز"
          data-testid="admin-booking-cancel-sheet"
        >
          <h2>إلغي الحجز</h2>
          <p className="micro-dl-caption">يُلغى الحجز الجاري بقرار إداري، ويبلّغ الطرفان بالسبب.</p>
          <label className="micro-field">
            <span className="micro-field-label">السبب (إلزامي)</span>
            <textarea
              rows={3}
              maxLength={300}
              data-testid="admin-booking-cancel-reason"
              value={cancelReason}
              onChange={event => setCancelReason(event.target.value)}
            />
          </label>
          {cancelReason.trim().length === 0 ? <p className="admin-person-hint">اكتب السبب.</p> : null}
          {cancelError !== null ? <Notice tone="error">{cancelError}</Notice> : null}
          <div className="admin-person-actions">
            <Button
              action="destructive"
              loading={cancelBusy}
              disabled={cancelReason.trim().length < 3}
              data-testid="admin-booking-cancel-confirm"
              onClick={() => void runCancel()}
            >
              إلغي الحجز
            </Button>
            <Button
              action="secondary"
              onClick={() => {
                setCancelSheetOpen(false);
                setCancelReason("");
                setCancelError(null);
              }}
            >
              تراجع
            </Button>
          </div>
        </section>
      ) : null}
      <p className="micro-dl-caption" data-testid="admin-booking-view-times">
        الطلب من {formatLocalDateTime(new Date(booking.readyFrom).toISOString()) ?? "—"} · الوصول{" "}
        {formatLocalDateTime(new Date(booking.arrivalStart).toISOString()) ?? "—"}
      </p>
      <p className="micro-admin-note">
        {ongoing
          ? "الإلغاء قرار إداري يُسجّل بفاعله وسببه في السجل — ويبلّغ الطرفين."
          : "عرض للقراءة — هذا الحجز ليس لديك في أي طابور قرار."}
      </p>
    </section>
  );
}
