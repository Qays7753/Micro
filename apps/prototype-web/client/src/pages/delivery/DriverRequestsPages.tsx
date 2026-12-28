/**
 * D-05 «الطلبات» + D-06 «تفاصيل الطلب الجديد» بورقتيه + D-08 «عملي»
 * + D-09 «تفاصيل الحجز الجاري» كاملة (خطة التسليم 3ب ثم 3ج — المواصفة
 * §9): أجندة الطلبات الجديدة وردّ السائق (ورقتا D-06)، وعمله المؤكد
 * بقسم «مضى وقتها» (D-08 بأزرار الإجراء داخل الصفوف)، وبطاقة الخطوة
 * التالية للسائق بجدول 3.4.2 س3–س14 مع أوراق D-10 الأربع بوقت الجهاز
 * G-07 (طابور الانقطاء: تُحفظ بوقت الضغط وتُرسل وحدها عند عودة
 * الاتصال بوقتها الأصلي) والاعتراض على «لم يحضر» (قرار 18) و«سلّمت
 * المبلغ» (ر-ص9) وإلغاء السائق بعد التأكيد (11.3) وG-06 البلاغ.
 * 4أ: D-07 «وافق على الكل» (طلبات المشروع نفسه في اليوم نفسه بضغطة —
 * وقت جلب واحد وكل طلب بسعره)، وG-08 للسائق (إنشاء ورد وأجرة الإرجاع
 * قرار 19 بعد «أرجعت الغرض» داخل 48 ساعة من الإغلاق).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText, formatDeliveryMinor } from "@/components/delivery/Money";
import {
  driverApproveAll,
  driverApproveRequest,
  driverApologizeRequest,
  fetchDriverRequestDetail,
  fetchDeliveryV2DriverRequests,
  fetchDriverWork,
  type DeliveryV2BookingDetail as BookingDetail,
  type DeliveryV2BookingRow as BookingRow,
} from "@/application/delivery";
import { driverCard, type DriverCardButton } from "./driverExecutionCards";
import { bookingEventLine } from "./bookingEventLog";
import {
  businessDateFromTimestamp,
  formatLocalDateTime,
  formatTimestampTime,
} from "@/presentation/formatters";
import {
  OpenProposalSection,
  ProposalCreateSheet,
  proposalFareHint,
} from "@/components/delivery/ProposalSheet";
import { ApproveAllSheet } from "@/components/delivery/DriverApproveAllSheet";
import {
  DeliverSheet,
  DriverCancelSheet,
  FailureSheet,
  HandOverMoneySheet,
  ObjectNoShowSheet,
  OutboxWaitingBadge,
  PickupSheet,
  ReportSheet,
  ReturnSheet,
  useOutboxFlush,
  type DriverSheetContext,
} from "@/components/delivery/DriverExecutionSheets";

const HOUR = 60 * 60 * 1000;

/** 4أ — قرار 19: نافذة اقتراح أجرة الإرجاع بعد الإغلاق (48 ساعة). */
const RETURN_FARE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** 4أ — G-08 للمواقف نفسها (تعكس PROPOSAL_ALLOWED_STATUSES حرفيًا). */
function statusAllowsProposal(status: string): boolean {
  return status === "confirmed" || status === "with_driver" || status === "delivery_failed";
}

/** 4أ — D-05: تجميع طلبات المشروع نفسه في اليوم نفسه (بتاريخ الوصول
 *  بتوقيت عمّان — عبر أداة الأعمال القانونية لا قصًا خامًا R4/M-08). */
function groupKeyOf(row: BookingRow): string {
  const day = businessDateFromTimestamp(new Date(row.arrivalStart).toISOString());
  return `${row.projectName ?? "—"}·${day ?? ""}`;
}

type D09Sheet =
  | "approve"
  | "apologize"
  | "pickup"
  | "deliver"
  | "fail"
  | "return"
  | "object"
  | "hand"
  | "cancel"
  | "report"
  | "proposal"
  | "return_fare"
  | null;

export function DriverRequestsPage() {
  const [, navigate] = useLocation();
  const [view, setView] = useState<Awaited<ReturnType<typeof fetchDeliveryV2DriverRequests>> | null>(null);
  /* M-23 (أمر phase4-final): حالات منفصلة — تحميل ثم جاهز أو خطأ، وإعادة
   * المحاولة تعيد الطلب نفسه، والفشل لا يمسح القائمة الظاهرة. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  /* 4أ — D-07: ورقة «وافق على الكل» لمجموعة طلبات المشروع نفسه باليوم نفسه. */
  const [approveAllGroup, setApproveAllGroup] = useState<BookingRow[] | null>(null);

  const reload = useCallback(() => {
    setPhase("loading");
    fetchDeliveryV2DriverRequests()
      .then(result => {
        setView(result);
        setPhase("ready");
      })
      /* القائمة الظاهرة تبقى عند فشل التحديث. */
      .catch(() => setPhase("error"));
  }, []);
  useEffect(reload, [reload]);

  /* 4أ — D-05: مجموعات «المشروع نفسه في اليوم نفسه» (رأس المجموعة فيه
   * زر «وافق على الكل» لاثنين أو أكثر — المواصفة §9/D-05). */
  const groups = useMemo(() => {
    if (view === null) return [] as { key: string; rows: BookingRow[] }[];
    const map = new Map<string, BookingRow[]>();
    for (const row of view.newRequests) {
      const key = groupKeyOf(row);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return [...map.entries()].map(([key, rows]) => ({ key, rows }));
  }, [view]);

  /* M-23: الفشل بلا قائمة — خطأ بالكتالوج وإعادة الطلب نفسه. */
  if (view === null && phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="d05-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => void reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (view === null) {
    return (
      <section className="micro-dl-page" data-testid="d05-loading">
        <SessionCheckLoading />
      </section>
    );
  }
  return (
    <section className="micro-dl-page" data-testid="d05-requests">
      <h1 className="micro-dl-page-title">{t("d05.title")}</h1>
      {/* M-23: فشل تحديث والقائمة الظاهرة باقية — خطأ أعلاها مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="d05-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      {view.newRequests.length === 0 && view.awaitingOwnerPrice.length === 0 ? (
        <EmptyState title={t("d05.empty")} />
      ) : null}
      {groups.map(group => (
        <section key={group.key} data-testid="d05-group" aria-label={group.rows[0]?.projectName ?? ""}>
          <h2 className="micro-dl-section-title">
            {group.rows[0]?.projectName ?? "—"} · {tf("d05.requests", { N: String(group.rows.length) })}
          </h2>
          {group.rows.length >= 2 ? (
            <Button
              action="secondary"
              data-testid="d05-approve-all-open"
              onClick={() => setApproveAllGroup(group.rows)}
            >
              {t("d07.group")}
            </Button>
          ) : null}
          <ul>
            {group.rows.map(row => (
              <li key={row.bookingId} className="micro-dl-row" data-testid="d05-row">
                <button
                  type="button"
                  className="micro-dl-row-main"
                  onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}
                >
                  {row.projectName ?? "—"} · {row.fromGovernorate} ←{" "}
                  {row.toGovernorate || row.fromGovernorate}
                  {row.offeredFareMinor !== null
                    ? ` · ${deliveryMoneyText(row.offeredFareMinor, "detailed")}`
                    : ` · ${t("d05.set_price")}`}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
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
      {approveAllGroup !== null ? (
        <ApproveAllSheet
          group={approveAllGroup}
          onDone={() => {
            setApproveAllGroup(null);
            reload();
          }}
          onClose={() => setApproveAllGroup(null)}
        />
      ) : null}
    </section>
  );
}

export function DriverRequestDetailPage({ bookingId }: { bookingId?: string }) {
  const [, navigate] = useLocation();
  const params = useParams<{ bookingId?: string }>();
  const id = bookingId ?? params.bookingId ?? "";
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [sheet, setSheet] = useState<D09Sheet>(null);
  const [price, setPrice] = useState("");
  const [pickupAt, setPickupAt] = useState(0);
  const [reason, setReason] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  /* 4ج (الجزء 15 «النصوص» — 2.2.4): أكثر من 4 أحداث ⇒ آخر 3 وزر اعرض. */
  const [logExpanded, setLogExpanded] = useState(false);

  const reload = useCallback(() => {
    fetchDriverRequestDetail(id)
      .then(body => setBooking(body.booking))
      /* إصلاح مراجعة الكود (الوكيل الثاني 27/12/2026): فشل التحديث الدوري
       * (كل 30 ثانية أو عند عودة الظهور) لا يمسح الحجز الظاهر — كان يمسحه
       * بsetBooking(null) فتختفي التفاصيل ويظهر التحميل إلى الأبد؛ نجاح
       * التحديث التالي يحدّثه كالمعتاد. */
      .catch(() => undefined);
  }, [id]);

  /* 4ج (الجزء 15 «الحالات والسلوك» — الشاشة تتحدث وحدها، 09/12/2026):
   * إن تصرّف المشروع والصفحة مفتوحة فبطاقة الخطوة التالية للسائق تتحدث —
   * تحديث دوري خفيف كل 30 ثانية وهي ظاهرة، ودفعة عند العودة إليها
   * (نمط appReturn نفسه)؛ Toast «تحدّث الحجز» عنصر شكل (§0.1). */
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);
  /* M-23 (أمر phase4-final): الجلب الأولي بحالات منفصلة — تحميل ثم جاهز
   * أو خطأ، وإعادة المحاولة تعيد الطلب نفسه. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const load = useCallback(() => {
    setPhase("loading");
    fetchDriverRequestDetail(id)
      .then(body => {
        setBooking(body.booking);
        setPrice(body.booking.offeredFareMinor ?? "");
        setPickupAt(body.booking.readyFrom);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  // G-07: تفريغ طابور الانقطاع عند فتح الشاشة وعند عودة الاتصال.
  const outbox = useOutboxFlush(reload);
  useEffect(() => {
    if (outbox.rejected.length > 0) {
      /* 4ج (الجزء 15 «النصوص»): اسم الخطوة العام من الكتالوج لا حرفية. */
      setBanner(
        tf("g07.rejected", {
          الخطوة: t("g07.step_generic"),
          السبب: outbox.rejected[outbox.rejected.length - 1],
        }),
      );
    }
  }, [outbox.rejected]);

  /* M-23: الفشل خطأ بالكتالوج مع إعادة المحاولة — لا شاشة بيضاء. */
  if (booking === null && phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="d09-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => void load()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (booking === null) {
    return (
      <section className="micro-dl-page" data-testid="d09-loading">
        <SessionCheckLoading />
      </section>
    );
  }
  const project = booking.counterpart;
  const awaiting = booking.status === "awaiting_driver" || booking.status === "awaiting_price_approval";
  /* 4أ — قرار 19: أهلية اقتراح أجرة الإرجاع (س10) — الحجز المرجوع المغلق
   * داخل 48 ساعة من الإغلاق؛ الخادم يحرس الباقي (الملكية والنافذة). */
  const returnFareEligible =
    booking.status === "not_completed" &&
    booking.execution.notCompletedReason === "returned" &&
    booking.execution.closedAt !== null &&
    Date.now() < booking.execution.closedAt + RETURN_FARE_WINDOW_MS;

  const sheetContext: DriverSheetContext = {
    bookingId: id,
    bookingNo: booking.bookingNo,
    fullDay: booking.fullDay,
    projectName: project.projectName ?? project.displayName ?? "",
    recipientLabel: booking.draft.contactPerson?.name ?? project.projectName ?? "",
    codAmountMinor: booking.codAmountMinor,
    agreedFareMinor: booking.agreedFareMinor,
    money: booking.money,
    onDone: () => {
      setSheet(null);
      reload();
    },
  };

  const card = awaiting
    ? null
    : driverCard(
        {
          status: booking.status,
          effectiveStatus: booking.effectiveStatus,
          noShowSettled: booking.noShowSettled,
          fullDay: booking.fullDay,
          bookingNo: booking.bookingNo,
          pickupAt: booking.pickupAt,
          pickupRecordedAt: booking.execution.pickupRecordedAt,
          deliveredAt: booking.execution.deliveredAt,
          failedAt: booking.execution.failedAt,
          arrivalStart: booking.arrivalStart,
          arrivalEnd: booking.arrivalEnd,
          projectName: project.projectName ?? project.displayName,
          apologyReason: booking.apologyReason,
          failureReason: booking.execution.failureReason,
          notCompletedReason: booking.execution.notCompletedReason,
          statusReason: booking.execution.statusReason,
          adminNote: booking.execution.adminNote,
          noShowObjectedAt: booking.execution.noShowObjectedAt,
          noShowReportedAt: booking.execution.noShowReportedAt,
          codAmountMinor: booking.codAmountMinor,
          money: booking.money,
          lastCancelReasonKey: lastReasonKeyOf(booking, "booking_cancelled"),
        },
        Date.now(),
      );

  const doApprove = () => {
    void driverApproveRequest(id, price, pickupAt).then(result => {
      /* M-10 (أمر 26/12/2026): بعد قبول الطلب وتأكيده يوجَّه السائق إلى
       * «عملي» — الحجز المؤكد يظهر هناك بلا إشعار ولا رابط مباشر (كان يخرج
       * من قائمة الطلبات فلا يجد طريقاً إليه)؛ وإن انتظر سعره موافقة
       * المشروع فبقي في الطلبات حيث طلباته بانتظار قراره/قرارهم. */
      navigate(result.confirmedDirectly ? "/v2/driver/work" : "/v2/driver/requests");
    });
  };
  const doApologize = () => {
    void driverApologizeRequest(id, reason).then(() => navigate("/v2/driver/requests"));
  };

  const buttonLabel = (button: DriverCardButton): string =>
    button === "pickup"
      ? booking.fullDay
        ? t("db.pickup_fd")
        : t("db.pickup")
      : button === "deliver"
        ? booking.fullDay
          ? t("db.deliver_fd")
          : t("db.deliver")
        : button === "fail"
          ? booking.fullDay
            ? t("db.fail_fd")
            : t("db.fail")
          : button === "return"
            ? booking.fullDay
              ? t("db.return_fd")
              : t("db.return")
            : button === "hand"
              ? t("db.hand")
              : button === "object"
                ? t("db.object")
                : t("db.cancel");

  const onSheetButton = (button: DriverCardButton) => {
    if (button === "report") setSheet("report");
    else setSheet(button);
  };

  return (
    <section className="micro-dl-page" data-testid={awaiting ? "d06-detail" : "d09-detail"}>
      <h1 className="micro-dl-page-title">
        {awaiting
          ? tf("d06.title", { المشروع: project.projectName ?? project.displayName ?? "" })
          : tf("d09.title", { رقم: String(booking.bookingNo) })}
      </h1>
      {banner !== null ? (
        <Notice tone="error" data-testid="g07-rejected-banner">
          {banner}
        </Notice>
      ) : null}
      <OutboxWaitingBadge bookingId={id} />
      {booking.modifiedAt !== null ? (
        <Notice tone="info" data-testid="d06-modified">
          {t("d05.modified_badge")}
        </Notice>
      ) : null}
      {booking.fullDayOverlap !== null ? (
        <Notice tone="info" data-testid="d06-overlap">
          {tf("d06.full_day_overlap", {
            المشروع: booking.fullDayOverlap.projectName,
            /* 4ج (الجزء 15 «النصوص»/§0.5): طرفا النافذة وقتا نهار بص/م عبر النواة الكنونية لا getHours بلا فترة (قرار 7). */
            البداية: formatTimestampTime(new Date(booking.fullDayOverlap.start).toISOString()) ?? "",
            النهاية: formatTimestampTime(new Date(booking.fullDayOverlap.end).toISOString()) ?? "",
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
        {/* 4ج (الجزء 15 «النصوص»/§0.5): الموعد عبر النواة الكنونية لا toLocale المحلية. */}
        {t("d06.pickup_hint")} · {t("o05.ready_from")}{" "}
        {formatLocalDateTime(new Date(booking.readyFrom).toISOString()) ?? ""}
      </p>
      {booking.agreedFareMinor !== null ? (
        <p className="micro-dl-body" data-testid="d09-fare">
          {deliveryMoneyText(booking.agreedFareMinor, "detailed")}
        </p>
      ) : booking.offeredFareMinor !== null ? (
        <p className="micro-dl-body" data-testid="d06-fare">
          {tf("d06.fare_your_price", {
            السعر: formatDeliveryMinor(booking.offeredFareMinor, "detailed") ?? "",
          })}
        </p>
      ) : (
        <p className="micro-dl-body">{t("d06.fare_no_price")}</p>
      )}
      {/* 4أ — 2.2.2: «اقترح {الطرف} 5 د.» تحت الأجرة حين اقتراح سعر مفتوح. */}
      {booking.openProposal !== null && booking.openProposal.proposedFareMinor !== null ? (
        <p className="micro-dl-caption" data-testid="d09-fare-hint">
          {proposalFareHint(booking.openProposal, project.projectName ?? project.displayName ?? "—")}
        </p>
      ) : null}
      {/* 3ج — قاعدة المال قبل التسليم (س5) وكتلة «لديك لـ{المشروع}». */}
      {booking.codAmountMinor !== null && booking.effectiveStatus === "with_driver" ? (
        <Notice tone="info" data-testid="d09-money-rule">
          <p>{tf("dr5.explain_money", { المبلغ: deliveryMoneyText(booking.codAmountMinor, "compact") })}</p>
          <p className="micro-dl-body">{tf("dr5.rule", { المشروع: sheetContext.projectName })}</p>
        </Notice>
      ) : null}
      {booking.money.netMinor !== null && booking.money.confirmedAt === null ? (
        <p className="micro-dl-body" data-testid="d09-money-line">
          {tf("d10.result", {
            المشروع: sheetContext.projectName,
            الصافي: deliveryMoneyText(booking.money.netMinor, "detailed"),
          })}
          {booking.money.handedAt === null
            ? ""
            : ` — ${tf("d10.hand_state", { المشروع: sheetContext.projectName })}`}
        </p>
      ) : null}
      {card !== null ? (
        <Notice tone="info" data-testid={`d09-card-${card.caseId}`}>
          <p>{tf(card.sentenceKey, card.vars)}</p>
          {card.explainKey !== null ? (
            <p className="micro-dl-body" data-testid={`d09-card-${card.caseId}-explain`}>
              {tf(card.explainKey, card.vars)}
            </p>
          ) : null}
          {card.buttons
            .filter(button => button !== "report")
            .map(button => (
              <Button
                key={button}
                data-testid={`d09-btn-${button}`}
                action={button === "cancel" ? "destructive" : "save"}
                onClick={() => onSheetButton(button)}
              >
                {buttonLabel(button)}
              </Button>
            ))}
          <Button action="ghost" data-testid="d09-btn-report" onClick={() => setSheet("report")}>
            {t("g06.title")}
          </Button>
        </Notice>
      ) : null}

      {/* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): السجل الدائم D-09 — سطر كل
          حدث من الكتالوج log.* بمتغيراته (لا رمز الخام)، وأكثر من 4 ⇒ آخر 3
          وزر «اعرض كل الخطوات». الأحدث في الأسفل — القصة من أولها. */}
      <section aria-label={t("o10.log_section")} data-testid="d09-log">
        <h2 className="micro-dl-section-title">{t("o10.log_section")}</h2>
        <ul>
          {(logExpanded || booking.events.length <= 4 ? booking.events : booking.events.slice(-3)).map(
            event => (
              <li key={event.id} className="micro-dl-body">
                {bookingEventLine(event, {
                  driverName: booking.driverName ?? "—",
                  projectName: booking.projectName,
                })}
                {" — "}
                {formatLocalDateTime(new Date(event.createdAt).toISOString()) ?? ""}
              </li>
            ),
          )}
        </ul>
        {booking.events.length > 4 && !logExpanded ? (
          <Button action="secondary" onClick={() => setLogExpanded(true)} data-testid="d09-log-expand">
            {tf("o10.show_all_steps", { العدد: String(booking.events.length) })}
          </Button>
        ) : null}
      </section>

      {awaiting ? (
        <footer className="micro-dl-actionbar" data-testid="d06-actions">
          <Button data-testid="d06-approve-open" onClick={() => setSheet("approve")}>
            {t("d06.approve")}
          </Button>{" "}
          <Button data-testid="d06-apologize-open" onClick={() => setSheet("apologize")}>
            {t("d06.apologize")}
          </Button>
        </footer>
      ) : null}

      {/* 4أ — G-08 للسائق: القسم المفتوح (الرد حين اقترح المشروع)، وإنشاء
          اقتراح في مؤكد/مع السائق/تعذّر، وأجرة الإرجاع بعد «أرجعت الغرض».
          داخل 48 ساعة من الإغلاق (قرار 19). */}
      {booking.openProposal !== null ? (
        <OpenProposalSection
          proposal={booking.openProposal}
          viewerSide="driver"
          counterpartName={project.projectName ?? project.displayName ?? "—"}
          booking={booking}
          onAnswered={reload}
        />
      ) : null}
      {!awaiting ? (
        <footer className="micro-dl-actionbar" data-testid="d09-actions">
          {statusAllowsProposal(booking.status) && booking.openProposal === null ? (
            <Button action="secondary" data-testid="d09-proposal-open" onClick={() => setSheet("proposal")}>
              {t("g08.entry")}
            </Button>
          ) : null}
          {returnFareEligible ? (
            <Button
              action="secondary"
              data-testid="d09-return-fare-open"
              onClick={() => setSheet("return_fare")}
            >
              {t("g08.return_title")}
            </Button>
          ) : null}
        </footer>
      ) : null}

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

      {sheet === "pickup" ? <PickupSheet context={sheetContext} /> : null}
      {sheet === "deliver" ? <DeliverSheet context={sheetContext} /> : null}
      {sheet === "fail" ? <FailureSheet context={sheetContext} /> : null}
      {sheet === "return" ? <ReturnSheet context={sheetContext} /> : null}
      {sheet === "object" ? <ObjectNoShowSheet context={sheetContext} /> : null}
      {sheet === "hand" ? <HandOverMoneySheet context={sheetContext} /> : null}
      {sheet === "cancel" ? <DriverCancelSheet context={sheetContext} /> : null}
      {sheet === "report" ? (
        <ReportSheet
          bookingId={id}
          bookingNo={booking.bookingNo}
          side="driver"
          projectId={null}
          onDone={() => {
            setSheet(null);
            reload();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {/* 4أ — G-08: ورقة اقتراح السائق (السعر والموعد ووقت الجلب إن لم يستلم). */}
      {sheet === "proposal" ? (
        <ProposalCreateSheet
          booking={booking}
          side="driver"
          onDone={() => {
            setSheet(null);
            reload();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {/* 4أ — قرار 19: ورقة أجرة الإرجاع (حقل واحد معبّأ بالأجرة الحالية). */}
      {sheet === "return_fare" ? (
        <ProposalCreateSheet
          booking={booking}
          side="driver"
          returnFare
          onDone={() => {
            setSheet(null);
            reload();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </section>
  );
}

/** آخر سبب إلغاء من السجل الدائم (مفتاح 11.3). */
function lastReasonKeyOf(booking: BookingDetail, eventType: string): string | null {
  for (let index = booking.events.length - 1; index >= 0; index -= 1) {
    if (booking.events[index].eventType === eventType) {
      try {
        const detail = JSON.parse(booking.events[index].detailJson ?? "{}") as { reasonKey?: unknown };
        return detail.reasonKey === undefined ? null : String(detail.reasonKey);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** D-08 «عملي» — «مضى وقتها» وأزرار الإجراء داخل الصفوف (ر-س2). */
export function DriverWorkPage() {
  const [, navigate] = useLocation();
  const [rows, setRows] = useState<BookingRow[] | null>(null);
  const [sheet, setSheet] = useState<{ row: BookingRow; sheet: Exclude<D09Sheet, null> } | null>(null);
  /* M-23 (أمر phase4-final): حالات منفصلة — لا شاشة بيضاء عند التحميل أو الفشل. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");

  const reload = useCallback(() => {
    setPhase("loading");
    fetchDriverWork()
      .then(body => {
        setRows(body.work);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, []);
  useEffect(reload, [reload]);
  const outbox = useOutboxFlush(reload);

  if (rows === null && phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="d08-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => void reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (rows === null) {
    return (
      <section className="micro-dl-page" data-testid="d08-loading">
        <SessionCheckLoading />
      </section>
    );
  }

  const isStale = (row: BookingRow): boolean =>
    (row.status === "confirmed" && row.pickupAt !== null && Date.now() > row.pickupAt + HOUR) ||
    (row.status === "with_driver" && Date.now() > row.arrivalEnd);
  const stale = rows.filter(isStale);
  const fresh = rows.filter(row => !isStale(row));

  const rowButtons = (row: BookingRow) => {
    const buttons: DriverCardButton[] = [];
    if (row.status === "confirmed") buttons.push("pickup", "cancel");
    if (row.status === "with_driver") buttons.push("deliver", "fail");
    if (row.status === "delivery_failed") buttons.push("deliver", "return");
    if (row.status === "delivered" && row.codHandedAt === null && row.codReceivedMinor !== null)
      buttons.push("hand");
    return buttons.map(button => (
      <Button
        key={`${row.bookingId}-${button}`}
        data-testid={`d08-btn-${button}`}
        action={button === "cancel" ? "destructive" : "secondary"}
        onClick={e => {
          e.stopPropagation();
          setSheet({ row, sheet: button === "report" ? "report" : button });
        }}
      >
        {button === "pickup"
          ? t("db.pickup")
          : button === "deliver"
            ? t("db.deliver")
            : button === "fail"
              ? t("db.fail")
              : button === "return"
                ? t("db.return")
                : button === "hand"
                  ? t("db.hand")
                  : t("db.cancel")}
      </Button>
    ));
  };

  const contextOf = (row: BookingRow): DriverSheetContext => ({
    bookingId: row.bookingId,
    bookingNo: row.bookingNo,
    fullDay: row.fullDay,
    projectName: row.projectName ?? "",
    recipientLabel: "",
    codAmountMinor: row.codAmountMinor,
    agreedFareMinor: row.agreedFareMinor,
    money: { receivedMinor: row.codReceivedMinor, handedAt: row.codHandedAt, netMinor: row.netMinor },
    onDone: () => {
      setSheet(null);
      reload();
    },
  });

  return (
    <section className="micro-dl-page" data-testid="d08-work">
      <h1 className="micro-dl-page-title">{t("d08.title")}</h1>
      {outbox.rejected.length > 0 ? (
        <Notice tone="error" data-testid="d08-g07-rejected">
          {/* 4ج (الجزء 15 «النصوص»): اسم الخطوة العام من الكتالوج لا حرفية. */}
          {tf("g07.rejected", {
            الخطوة: t("g07.step_generic"),
            السبب: outbox.rejected[outbox.rejected.length - 1],
          })}
        </Notice>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title={t("dw.empty")} action={<p className="micro-dl-body">{t("dw.empty_sub")}</p>} />
      ) : null}
      {stale.length > 0 ? (
        <section aria-label={t("dw.stale")} data-testid="d08-stale">
          <h2 className="micro-dl-section-title">{tf("dw.stale_filter", { العدد: String(stale.length) })}</h2>
          <ul>
            {stale.map(row => (
              <li key={row.bookingId} className="micro-dl-row" data-testid="d08-stale-row">
                <button
                  type="button"
                  onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}
                  className="micro-dl-row-main"
                >
                  {/* 4ج (الجزء 15 «النصوص»/§0.5): الموعد عبر النواة الكنونية لا toLocale المحلية. */}
                  {row.projectName ?? "—"} · {t("dw.stale")} ·{" "}
                  {formatLocalDateTime(new Date(row.pickupAt ?? row.arrivalEnd).toISOString()) ?? ""}
                </button>
                {rowButtons(row)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ul data-testid="d08-rows">
        {fresh.map(row => (
          <li key={row.bookingId} className="micro-dl-row" data-testid="d08-row">
            <button
              type="button"
              className="micro-dl-row-main"
              onClick={() => navigate(`/v2/driver/requests/${row.bookingId}`)}
            >
              {/* 4ج (الجزء 15 «النصوص»/§0.5): وقتا الجلب والتسليم عبر النواة الكنونية لا getHours بلا فترة. */}
              {row.projectName ?? "—"} · {t("dw.pickup_badge")}{" "}
              {row.pickupAt !== null ? (formatTimestampTime(new Date(row.pickupAt).toISOString()) ?? "") : ""}{" "}
              · {t("dw.deliver_badge")} {formatTimestampTime(new Date(row.arrivalEnd).toISOString()) ?? ""}
              {row.codAmountMinor !== null
                ? ` · ${tf("dw.cod", { المبلغ: deliveryMoneyText(row.codAmountMinor, "compact") })}`
                : ""}
            </button>
            {rowButtons(row)}
          </li>
        ))}
      </ul>
      {sheet !== null ? (
        <section className="micro-dl-page">
          {sheet.sheet === "pickup" ? <PickupSheet context={contextOf(sheet.row)} /> : null}
          {sheet.sheet === "deliver" ? <DeliverSheet context={contextOf(sheet.row)} /> : null}
          {sheet.sheet === "fail" ? <FailureSheet context={contextOf(sheet.row)} /> : null}
          {sheet.sheet === "return" ? <ReturnSheet context={contextOf(sheet.row)} /> : null}
          {sheet.sheet === "hand" ? <HandOverMoneySheet context={contextOf(sheet.row)} /> : null}
          {sheet.sheet === "cancel" ? <DriverCancelSheet context={contextOf(sheet.row)} /> : null}
        </section>
      ) : null}
    </section>
  );
}
