/**
 * O-10 «تفاصيل الحجز» كاملة (خطة التسليم 3ب ثم 3ج — المواصفة §8/O-10
 * وجدول 3.4.1 ص1–ص18): بطاقة الخطوة التالية لكل حالة ووقت (بطاقات 3ب
 * القائمة للصباح + بطاقات 3ج للتنفيذ والإغلاق والمال)، وقسم السائق بلوحته
 * بعد التأكيد (قرار 17 — الحالات المفتوحة حصرًا)، وكتلة المال (2.2.2)
 * وزوج التسوية، وأوراق القرار O-11 كلها، والقرارات القائمة (قرار السعر
 * O-11.1 والإلغاء G-09 بوضعيّه)، وG-06 البلاغ، والسجل الدائم بأسطر 13.5.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { DeliveryErrorState, DeliveryLoadingState } from "@/components/delivery/PageStates";
import { Button, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
/* M-19: تمييز 409 (سباق الحجز) عن خطأ الاتصال العام. */
import { ApiError } from "@/application/network";
import { deliveryMoneyText, formatDeliveryMinor } from "@/components/delivery/Money";
import { bookingEventLine } from "./bookingEventLog";
import { formatLocalDateTime, formatTimestampTime } from "@/presentation/formatters";
import {
  approveBookingPrice,
  cancelBooking,
  fetchBooking,
  rejectBookingPrice,
  type DeliveryV2BookingDetail as BookingDetail,
} from "@/application/delivery";
import {
  ownerConfirmArrival,
  ownerConfirmCompletion,
  ownerConfirmMoneyReceipt,
  ownerRecordNoShow,
  ownerReportNotArrived,
  ownerReportProblem,
} from "@/application/delivery";
import { ownerCard } from "./bookingOwnerCards";
import {
  NOT_ARRIVED_REASON_KEYS,
  OWNER_CANCEL_REASON_KEYS,
  PROBLEM_REASON_KEYS,
  ReasonList,
  ReportSheet,
  majorInputToMinor,
  reasonKeyToLabel,
} from "@/components/delivery/ExecutionSheetsShared";
import { RatingSheet } from "@/components/delivery/RatingSheet";
import {
  OpenProposalSection,
  ProposalCreateSheet,
  proposalFareHint,
} from "@/components/delivery/ProposalSheet";
import type { DeliveryV2OpenProposal as OpenProposal } from "@/application/delivery";

/** 4أ — المواقف التي يظهر فيها G-08 (تعكس PROPOSAL_ALLOWED_STATIEWS حرفيًا). */
function bookingStatusAllowsProposal(status: string): boolean {
  return status === "confirmed" || status === "with_driver" || status === "delivery_failed";
}

function statusKey(status: string): DeliveryStringKey {
  const map: Record<string, DeliveryStringKey> = {
    awaiting_driver: "st.awaiting_driver",
    awaiting_price_approval: "st.awaiting_price",
    confirmed: "st.confirmed",
    driver_declined: "st.driver_declined",
    cancelled: "st.cancelled",
    expired: "st.expired",
  };
  return map[status] ?? "st.expired";
}

/** آخر حدث من نوع معين (بتفكيك detailJson لسبب الإلغاء/الإدارة). */
function lastEvent(
  booking: BookingDetail,
  types: string[],
): { type: string; detail: Record<string, unknown> } | null {
  for (let index = booking.events.length - 1; index >= 0; index -= 1) {
    const event = booking.events[index];
    if (types.includes(event.eventType)) {
      let detail: Record<string, unknown> = {};
      try {
        detail = JSON.parse(event.detailJson ?? "{}") as Record<string, unknown>;
      } catch {
        detail = {};
      }
      return { type: event.eventType, detail };
    }
  }
  return null;
}

type SheetName =
  "noshow" | "arrived" | "notarrived" | "problem" | "report" | "money" | "rating" | "proposal" | null;

export function BookingDetailPage({ bookingId }: { bookingId?: string }) {
  const params = useParams<{ bookingId?: string }>();
  const id = bookingId ?? params.bookingId ?? "";
  const [, navigate] = useLocation();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  /* إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026): التحميل ليس خطأ —
   * كان null يعني «خطأ» فتظهر رسالة الخطأ أثناء التحميل الأول؛ حالات
   * منفصلة loading/ready/error، وفشل التحديث لا يمسح البيانات الظاهرة. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  /* M-16 (أمر 27/12/2026): معرّف المشروع يعود مع بيانات الحجز من الخادم
   * (booking.projectId) — كل زر في التفاصيل يعمل على مشروع ذلك الحجز، لا
   * على تخمين أول مشروع (كان يرسل رقم المشروع الأول فيرفضه الخادم لحجز
   * مشروع ثانٍ). */
  const projectId = booking?.projectId ?? null;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReasonKey, setCancelReasonKey] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [arrivedAmount, setArrivedAmount] = useState("");
  const [sheetReasonKey, setSheetReasonKey] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  /* 4أ — O-13: «احجز الطلب نفسه» بورقتها (للسائق نفسه أم لسائق آخر). */
  const [o13Open, setO13Open] = useState(false);
  /* 4ج (الجزء 15 «النصوص» — 2.2.4): أكثر من 4 أحداث ⇒ آخر 3 وزر
   * «اعرض كل الخطوات ({العدد})» — السجل يُقرأ من أوله والأحدث في الأسفل. */
  const [logExpanded, setLogExpanded] = useState(false);
  /* 4أ — G-08: اقتراح تغيير الاتفاق للمواقف المؤكدة (confirmed/مع السائق/تعذّر). */
  const proposalAllowed =
    bookingStatusAllowsProposal(booking?.status ?? "") && (booking?.openProposal ?? null) === null;

  const reload = useCallback(() => {
    fetchBooking(id)
      .then(body => {
        setBooking(body.booking);
        setPhase("ready");
      })
      /* الفشل لا يمسح الحجز الظاهر — booking يبقى كما هو. */
      .catch(() => setPhase("error"));
  }, [id]);
  useEffect(reload, [reload]);

  /* 4ج (الجزء 15 «الحالات والسلوك» — الشاشة تتحدث وحدها، 09/12/2026): إن
   * تصرّف الطرف الآخر والصفحة مفتوحة فالبطاقة تتحدث بلا إعادة تحميل —
   * تحديث دوري خفيف كل 30 ثانية وهي ظاهرة، ودفعة عند العودة إليها
   * (visibilitychange — نمط appReturn الموثق نفسه في مانج)؛ وإشعار Toast
   * «تحدّث الحجز: {الحدث}» عنصر شكل (Toast مكوّن مكتبة — §0.1 مع
   * مكتبة التصميم). */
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

  const closeSheet = useCallback(() => {
    setSheet(null);
    setSheetReasonKey(null);
    setSheetError(null);
    setArrivedAmount("");
  }, []);

  /* الفشل بلا بيانات — حالة الخطأ القائمة وإعادتها تعيد الطلب نفسه. */
  if (booking === null && phase === "error") {
    return <DeliveryErrorState onRetry={() => void reload()} testId="o10-error" />;
  }
  if (booking === null) {
    return <DeliveryLoadingState testId="o10-loading" />;
  }

  const driver = booking.counterpart;
  const fare = booking.agreedFareMinor ?? booking.offeredFareMinor;
  const exec = booking.execution;
  const cancelEvent = lastEvent(booking, ["booking_cancelled"]);
  const adminEvent = lastEvent(booking, [
    "owner_reported_problem",
    "owner_reported_not_arrived",
    "driver_objected_no_show",
    "moved_to_admin_stuck",
  ]);
  const card = ownerCard(
    {
      status: booking.status,
      effectiveStatus: booking.effectiveStatus,
      noShowSettled: booking.noShowSettled,
      fullDay: booking.fullDay,
      bookingNo: booking.bookingNo,
      pickupAt: booking.pickupAt,
      pickupRecordedAt: exec.pickupRecordedAt,
      deliveredAt: exec.deliveredAt,
      arrivalStart: booking.arrivalStart,
      arrivalEnd: booking.arrivalEnd,
      driverName: driver.displayName,
      apologyReason: booking.apologyReason,
      agreedFareMinor: booking.agreedFareMinor,
      failureReason: exec.failureReason,
      notCompletedReason: exec.notCompletedReason,
      statusReason: exec.statusReason,
      adminNote: exec.adminNote,
      noShowObjectedAt: exec.noShowObjectedAt,
      noShowReportedAt: exec.noShowReportedAt,
      codAmountMinor: booking.codAmountMinor,
      money: booking.money,
      lastAdminEventType: adminEvent?.type ?? null,
      lastAdminReasonKey:
        adminEvent?.detail.reasonKey === undefined ? null : String(adminEvent.detail.reasonKey),
      lastCancelReasonKey:
        cancelEvent?.detail.reasonKey === undefined ? null : String(cancelEvent.detail.reasonKey),
    },
    Date.now(),
  );

  const runAction = async (action: () => Promise<void>) => {
    setSheetError(null);
    try {
      await action();
      closeSheet();
      reload();
    } catch (error) {
      /* M-19 (أمر 26/12/2026): فعل متزامن آخر غيّر الحجز قبل فعل المستخدم
       * (استلم السائق/ألغى/أغلقت الإدارة…) — 409 يعيد تحميل الحجز ويعرض
       * رسالة المراجعة لا خطأ الاتصال العام؛ المستخدم يرى رقم السائق
       * ومبلغه بالمسار الموجود فيؤكده أو يعترض عليه. */
      if (error instanceof ApiError && error.status === 409) {
        closeSheet();
        reload();
        setSheetError(t("v2.conflict.reload"));
        return;
      }
      setSheetError(t("v2.error.title"));
    }
  };

  const doApprove = () => {
    if (projectId === null) return;
    void approveBookingPrice(id, projectId).then(reload);
  };
  const doReject = () => setRejectOpen(true);
  const doRejectConfirm = () => {
    if (projectId === null) return;
    void rejectBookingPrice(id, projectId).then(() => {
      setRejectOpen(false);
      reload();
    });
  };
  const doCancel = () => {
    if (projectId === null) return;
    const mode = booking.status === "awaiting_driver" ? "before_reply" : "after_confirm";
    void cancelBooking(
      id,
      projectId,
      mode,
      mode === "after_confirm" ? (cancelReasonKey ?? "other") : undefined,
    )
      .then(() => {
        setConfirmCancel(false);
        reload();
      })
      /* M-19: إلغاء متزامن مع فعل السائق — 409 يعيد تحميل الحجز ويعرض
       * رسالة المراجعة (لا نجاح صامت ولا تجاهل). */
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 409) {
          setConfirmCancel(false);
          reload();
          setSheetError(t("v2.conflict.reload"));
        }
      });
  };

  const buttonLabel: Record<string, string> = {
    arrived: t("c.arrived"),
    noshow: t("c.noshow"),
    not_arrived: t("c.not_arrived"),
    all_good: t("c.all_good"),
    problem: t("c.problem"),
    received_money: t("c.received_money"),
    book_again: t("c.book_again"),
    send_other: t("c.send_other"),
    modify: t("c.modify"),
  };
  const onCardButton = (key: string) => {
    if (key === "arrived") {
      setArrivedAmount(formatDeliveryMinor(booking.codAmountMinor, "compact") ?? "");
      setSheet("arrived");
    } else if (key === "noshow") setSheet("noshow");
    else if (key === "not_arrived") setSheet("notarrived");
    else if (key === "all_good") void runAction(() => ownerConfirmCompletion(id, projectId ?? ""));
    else if (key === "problem") setSheet("problem");
    else if (key === "received_money") setSheet("money");
    else if (key === "book_again")
      // 4أ — O-13: ورقة «للسائق نفسه أم لسائق آخر؟» ثم O-05 معبّأ إلا التواريخ.
      setO13Open(true);
    else if (key === "send_other") navigate("/v2/directory");
  };

  const money = booking.money;
  const moneyState =
    money.handedAt !== null && money.confirmedAt !== null
      ? "settled"
      : money.handedAt !== null
        ? "handed"
        : money.confirmedAt !== null
          ? "awaiting_driver"
          : "not_handed";

  return (
    <section className="micro-dl-page" data-testid="o10-detail">
      {/* فشل تحديث (دوري أو بعد فعل) والحجز الظاهر باقٍ — خطأ أعلاه مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="o10-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{tf("o10.title", { رقم: String(booking.bookingNo) })}</h1>
      {booking.status === "awaiting_driver" ? (
        <Notice tone="info" data-testid="o10-card-awaiting">
          <p>{tf("card.awaiting", { السائق: driver.displayName ?? "" })}</p>
          <p className="micro-dl-body">
            {/* 4ج (الجزء 15 «النصوص»/§0.5): الوقت عبر النواة الكنونية لا getHours بلا فترة. */}
            {tf("card.awaiting_sub", {
              الوقت: formatTimestampTime(new Date(booking.arrivalStart).toISOString()) ?? "",
            })}
          </p>
          <Button
            data-testid="o10-modify"
            onClick={() => navigate(`/v2/booking/new?project=${projectId ?? ""}&booking=${id}`)}
          >
            {t("c.modify")}
          </Button>
        </Notice>
      ) : null}
      {booking.status === "awaiting_price_approval" ? (
        <Notice tone="info" data-testid="o10-card-price">
          <p>
            {tf("card.price_wait", {
              السائق: driver.displayName ?? "",
              السعر: formatDeliveryMinor(fare, "detailed") ?? fare ?? "",
            })}
          </p>
          <Button data-testid="o10-price-approve" onClick={doApprove}>
            {t("card.price_approve")}
          </Button>{" "}
          <Button data-testid="o10-price-reject" onClick={doReject}>
            {t("card.price_reject")}
          </Button>
        </Notice>
      ) : null}
      {booking.status === "confirmed" && card === null ? (
        <Notice tone="info" data-testid="o10-card-confirmed">
          {tf("card.confirmed", {
            السائق: driver.displayName ?? "",
            اليوم: "",
            الوقت:
              booking.pickupAt !== null
                ? (formatTimestampTime(new Date(booking.pickupAt).toISOString()) ?? "")
                : "",
          })}
        </Notice>
      ) : null}
      {booking.status === "driver_declined" && card === null ? (
        <Notice tone="neutral" data-testid="o10-card-apologized">
          {tf("card.apologized", { السائق: driver.displayName ?? "", السبب: booking.apologyReason ?? "" })}
        </Notice>
      ) : null}
      {card !== null ? (
        <Notice
          tone={
            card.caseId === "c11"
              ? "info"
              : card.caseId.startsWith("c1") && card.caseId !== "c12"
                ? "neutral"
                : "info"
          }
          data-testid={`o10-card-${card.caseId}`}
        >
          <p>{tf(card.sentenceKey, card.vars)}</p>
          {card.moneyLines.map((line, index) => (
            <p key={index} className="micro-dl-body">
              {line.text}
            </p>
          ))}
          {card.explainKey !== null ? (
            <p className="micro-dl-body" data-testid={`o10-card-${card.caseId}-explain`}>
              {tf(card.explainKey, card.vars)}
            </p>
          ) : null}
          {card.buttons
            .filter(button => button !== "contact")
            .map(button => (
              <Button
                key={button}
                data-testid={`o10-btn-${button}`}
                action={button === "problem" || button === "noshow" ? "secondary" : "save"}
                onClick={() => onCardButton(button)}
              >
                {buttonLabel[button]}
              </Button>
            ))}
          {/* 3د — c13/c15: «قيّم {السائق}» ما دامت النافذة مفتوحة وبلا
              تقييم؛ وc14 يعرض سطر «قيّمت {السائق} {النجوم} من 5.». */}
          {booking.effectiveStatus === "completed" && booking.ratedStars !== null ? (
            <p className="micro-dl-body" data-testid="o10-rated-line">
              {tf("o12.rated_line", {
                السائق: driver.displayName ?? "—",
                النجوم: String(booking.ratedStars),
              })}
            </p>
          ) : null}
          {booking.effectiveStatus === "completed" &&
          booking.ratedStars === null &&
          booking.ratingWindowUntil !== null &&
          booking.ratingWindowUntil > Date.now() ? (
            <Button data-testid="o10-btn-rate" onClick={() => setSheet("rating")}>
              {tf("c13.rate_button", { السائق: driver.displayName ?? "—" })}
            </Button>
          ) : null}
        </Notice>
      ) : null}

      {/* 4أ — §2.2.6: قسم الاقتراح المفتوح (إن وُجد) — للمعروض للرد أو «بانتظار الرد». */}
      {booking.openProposal !== null ? (
        <OpenProposalSection
          proposal={booking.openProposal}
          viewerSide="owner"
          counterpartName={driver.displayName ?? "—"}
          booking={booking}
          onAnswered={reload}
        />
      ) : null}

      <section aria-label={t("o10.driver_section")} data-testid="o10-driver">
        <h2 className="micro-dl-section-title">
          {driver.kind === "driver" ? t("o10.driver_section") : t("o10.project_section")}
        </h2>
        <p className="micro-dl-body">
          {driver.displayName ?? "—"}
          {driver.driverNo !== null ? ` · ${tf("o04.driver_no", { رقم: String(driver.driverNo) })}` : ""}
          {driver.phone !== null ? (
            <>
              {" · "}
              <a href={`tel:${driver.phone}`} data-testid="o10-call">
                {t("o04.call")}
              </a>
              {" · "}
              <a href={`https://wa.me/${driver.phone}`} data-testid="o10-whatsapp">
                {t("o04.whatsapp")}
              </a>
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
        {t(statusKey(booking.effectiveStatus))} · {booking.draft.from.governorate} ←{" "}
        {booking.draft.to.governorate || booking.draft.from.governorate}
      </p>
      <p className="micro-dl-body" data-testid="o10-times">
        {/* 4ج (الجزء 15 «النصوص»/§0.5): {الموعد} و{الوقت} عبر النواة الكنونية لا toLocale المحلية. */}
        {t("o05.ready_from")} {formatLocalDateTime(new Date(booking.readyFrom).toISOString()) ?? ""}
        {booking.pickupAt !== null
          ? ` · ${tf("bk.pickup_at", { الوقت: formatTimestampTime(new Date(booking.pickupAt).toISOString()) ?? "" })}`
          : ""}
        {` · ${tf("bk.until", { الوقت: formatTimestampTime(new Date(booking.arrivalEnd).toISOString()) ?? "" })}`}
      </p>
      {fare !== null ? (
        <p className="micro-dl-body" data-testid="o10-fare">
          {deliveryMoneyText(fare, "detailed")}
        </p>
      ) : null}
      {/* 4أ — 2.2.2: «اقترح {الطرف} 5 د.» تحت الأجرة حين اقتراح سعر مفتوح. */}
      {booking.openProposal !== null && booking.openProposal.proposedFareMinor !== null ? (
        <p className="micro-dl-caption" data-testid="o10-fare-hint">
          {proposalFareHint(booking.openProposal, driver.displayName ?? "—")}
        </p>
      ) : null}
      {booking.codAmountMinor !== null ? (
        <section className="micro-dl-money" data-testid="o10-money" aria-label={t("mk.cod")}>
          <p className="micro-dl-body">
            {t("mk.cod")}: {deliveryMoneyText(booking.codAmountMinor, "detailed")}
          </p>
          {money.receivedMinor !== null ? (
            <p className="micro-dl-body" data-testid="o10-money-received">
              {t("mk.received")}: {deliveryMoneyText(money.receivedMinor, "detailed")}
              {money.recordedBy === "owner" ? ` · ${t("mk.by_owner")}` : null}
            </p>
          ) : money.notReceivedReason !== null ? (
            <p className="micro-dl-body" data-testid="o10-money-not-received">
              {tf("mk.not_received", { السبب: reasonKeyToLabel(money.notReceivedReason, "cnr") })}
            </p>
          ) : (
            <p className="micro-dl-body">{t("mk.not_recorded")}</p>
          )}
          {booking.draft.cod?.fareMode !== undefined && booking.draft.cod !== null ? (
            <p className="micro-dl-body">
              {booking.draft.cod.fareMode === "driver_deducts"
                ? t("mk.fare_mode_deduct")
                : t("mk.fare_mode_owner")}
            </p>
          ) : null}
          {money.netMinor !== null && (moneyState === "not_handed" || moneyState === "handed") ? (
            <p className="micro-dl-body" data-testid="o10-money-at-driver">
              {tf("mk.at_driver", {
                السائق: driver.displayName ?? "",
                المبلغ: deliveryMoneyText(money.netMinor, "detailed"),
              })}
            </p>
          ) : null}
          {moneyState === "not_handed" ? <p className="micro-dl-body">{t("mk.h_state_1")}</p> : null}
          {moneyState === "handed" ? (
            <>
              <p className="micro-dl-body">{t("mk.h_state_2")}</p>
              <Button data-testid="o10-btn-received_money" onClick={() => setSheet("money")}>
                {t("c.received_money")}
              </Button>
            </>
          ) : null}
          {moneyState === "awaiting_driver" ? <p className="micro-dl-body">{t("mk.h_state_wait")}</p> : null}
          {moneyState === "settled" ? <p className="micro-dl-body">{t("mk.h_state_3")}</p> : null}
        </section>
      ) : null}
      {booking.draft.notes !== null ? <p className="micro-dl-body">{booking.draft.notes}</p> : null}

      <section aria-label={t("o10.log_section")} data-testid="o10-log">
        <h2 className="micro-dl-section-title">{t("o10.log_section")}</h2>
        {/* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): سطر كل حدث من الكتالوج log.*
         * بمتغيراته (السائق/المشروع/السعر/الوقت/السبب/المبلغ) — لا رمز الخام. */}
        <ul>
          {(logExpanded || booking.events.length <= 4
            ? booking.events
            : booking.events.slice(booking.events.length - 3)
          ).map(event => (
            <li key={event.id} className="micro-dl-body">
              {bookingEventLine(event, {
                driverName: booking.driverName ?? "—",
                projectName: booking.projectName,
              })}
              {" — "}
              {formatLocalDateTime(new Date(event.createdAt).toISOString()) ?? ""}
            </li>
          ))}
        </ul>
        {booking.events.length > 4 && !logExpanded ? (
          <Button action="secondary" onClick={() => setLogExpanded(true)} data-testid="o10-log-expand">
            {tf("o10.show_all_steps", { العدد: String(booking.events.length) })}
          </Button>
        ) : null}
      </section>

      <footer className="micro-dl-actionbar" data-testid="o10-actions">
        {booking.status === "awaiting_driver" || booking.status === "confirmed" ? (
          <Button action="destructive" data-testid="o10-cancel" onClick={() => setConfirmCancel(true)}>
            {/* ق9 (أمر 26/12/2026): الزر الأول «ألغِ الطلب»/«ألغِ الحجز» —
             * الضغطة الأولى تفتح ورقة التأكيد ولا تلغي شيئاً؛ نص «نعم، ألغِ»
             * داخل التأكيد وحده (كان نص خطوة التأكيد على الزر المباشر). */}
            {booking.status === "awaiting_driver" ? t("g09.cancel_request") : t("g09.cancel_booking")}
          </Button>
        ) : null}
        {/* 4أ — G-08: «اقترح تغيير السعر أو الموعد» في مؤكد/مع السائق/تعذّر،
            ومعطّل حين يوجد اقتراح مفتوح (قسمه يظهر أعلاه). */}
        {proposalAllowed ? (
          <Button action="secondary" data-testid="o10-proposal-open" onClick={() => setSheet("proposal")}>
            {t("g08.entry")}
          </Button>
        ) : null}
        <Button action="secondary" data-testid="o10-report" onClick={() => setSheet("report")}>
          {t("g06.title")}
        </Button>
      </footer>

      {confirmCancel ? (
        <section
          className="micro-dl-sheet"
          data-testid="g09-sheet"
          aria-label={t("g09.cancel_confirm_title")}
        >
          <h2>
            {booking.status === "awaiting_driver"
              ? t("g09.cancel_request_title")
              : t("g09.cancel_booking_title")}
          </h2>
          {booking.status === "confirmed" ? (
            <>
              <h3>{t("g09.cancel_confirm_title")}</h3>
              <ReasonList
                keys={OWNER_CANCEL_REASON_KEYS}
                family="oc"
                name="g09-reason"
                selected={cancelReasonKey}
                onSelect={setCancelReasonKey}
              />
            </>
          ) : (
            <p className="micro-dl-body">
              {tf("g09.cancel_request_body", { السائق: driver.displayName ?? "" })}
            </p>
          )}
          <Button
            action="destructive"
            data-testid="g09-confirm"
            disabled={booking.status === "confirmed" && cancelReasonKey === null}
            onClick={doCancel}
          >
            {booking.status === "awaiting_driver" ? t("g09.cancel_request_yes") : t("g09.cancel_booking_yes")}
          </Button>
          <Button action="secondary" onClick={() => setConfirmCancel(false)}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "noshow" ? (
        <section className="micro-dl-sheet" data-testid="o11-noshow-sheet" aria-label={t("o11.noshow_title")}>
          <h2>{t("o11.noshow_title")}</h2>
          <p className="micro-dl-body">{t("o11.noshow_body")}</p>
          <p className="micro-dl-body">{tf("o11.noshow_result", { السائق: driver.displayName ?? "" })}</p>
          {sheetError !== null ? <Notice tone="error">{sheetError}</Notice> : null}
          <Button
            action="destructive"
            data-testid="o11-noshow-yes"
            onClick={() => void runAction(() => ownerRecordNoShow(id, projectId ?? ""))}
          >
            {t("o11.noshow_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "arrived" ? (
        <section
          className="micro-dl-sheet"
          data-testid="o11-arrived-sheet"
          aria-label={t("o11.arrived_title")}
        >
          <h2>{t("o11.arrived_title")}</h2>
          <p className="micro-dl-body">{t("o11.arrived_body")}</p>
          {booking.codAmountMinor !== null ? (
            <>
              <label className="micro-dl-field">
                <span>{t("o11.arrived_amount_q")}</span>
                <input
                  data-testid="o11-arrived-amount"
                  inputMode="decimal"
                  value={arrivedAmount}
                  onChange={e => setArrivedAmount(e.target.value.replace(/[^\d.]/g, ""))}
                />
              </label>
              <p className="micro-dl-body">
                {tf("o11.arrived_amount_hint", { السائق: driver.displayName ?? "" })}
              </p>
            </>
          ) : null}
          {sheetError !== null ? <Notice tone="error">{sheetError}</Notice> : null}
          <Button
            data-testid="o11-arrived-yes"
            onClick={() => {
              // المُدخل بالدينار — السلك وحدات صغرى (تحويل نصي لا عائمة).
              const minor =
                booking.codAmountMinor === null || arrivedAmount.length === 0
                  ? null
                  : majorInputToMinor(arrivedAmount);
              if (minor === null) return;
              void runAction(async () => {
                await ownerConfirmArrival(id, projectId ?? "", minor);
              });
            }}
          >
            {t("o11.arrived_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "notarrived" ? (
        <section
          className="micro-dl-sheet"
          data-testid="o11-notarrived-sheet"
          aria-label={t("o11.notarrived_title")}
        >
          <h2>{t("o11.notarrived_title")}</h2>
          <ReasonList
            keys={NOT_ARRIVED_REASON_KEYS}
            family="na"
            name="o11-notarrived"
            selected={sheetReasonKey}
            onSelect={setSheetReasonKey}
          />
          <p className="micro-dl-body">{t("o11.notarrived_confirm")}</p>
          {sheetError !== null ? <Notice tone="error">{sheetError}</Notice> : null}
          <Button
            data-testid="o11-notarrived-yes"
            disabled={sheetReasonKey === null}
            onClick={() =>
              void runAction(() => ownerReportNotArrived(id, projectId ?? "", sheetReasonKey ?? ""))
            }
          >
            {t("o11.notarrived_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "problem" ? (
        <section
          className="micro-dl-sheet"
          data-testid="o11-problem-sheet"
          aria-label={t("o11.problem_title")}
        >
          <h2>{t("o11.problem_title")}</h2>
          <ReasonList
            keys={PROBLEM_REASON_KEYS}
            family="pr"
            name="o11-problem"
            selected={sheetReasonKey}
            onSelect={setSheetReasonKey}
          />
          <p className="micro-dl-body">{t("o11.notarrived_confirm")}</p>
          {sheetError !== null ? <Notice tone="error">{sheetError}</Notice> : null}
          <Button
            data-testid="o11-problem-yes"
            disabled={sheetReasonKey === null}
            onClick={() =>
              void runAction(() => ownerReportProblem(id, projectId ?? "", sheetReasonKey ?? ""))
            }
          >
            {t("o11.notarrived_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "money" ? (
        <section className="micro-dl-sheet" data-testid="o11-money-sheet" aria-label={t("o11.money_title")}>
          <h2>
            {tf("o11.money_title", {
              المبلغ: money.netMinor === null ? "" : deliveryMoneyText(money.netMinor, "detailed"),
              السائق: driver.displayName ?? "",
            })}
          </h2>
          {sheetError !== null ? <Notice tone="error">{sheetError}</Notice> : null}

          <Button
            data-testid="o11-money-yes"
            onClick={() =>
              void runAction(() => ownerConfirmMoneyReceipt(projectId ?? "", [id]).then(() => undefined))
            }
          >
            {tf("o11.money_yes", {
              المجموع: money.netMinor === null ? "" : deliveryMoneyText(money.netMinor, "compact"),
            })}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}
      {sheet === "rating" ? (
        <RatingSheet
          context={{
            bookingId: id,
            bookingNo: booking.bookingNo,
            driverName: driver.displayName,
            createdAt: booking.createdAt,
            onDone: () => {
              setSheet(null);
              reload();
            },
            onClose: () => setSheet(null),
          }}
        />
      ) : null}

      {sheet === "report" ? (
        <ReportSheet
          bookingId={id}
          bookingNo={booking.bookingNo}
          side="owner"
          projectId={projectId}
          onDone={() => {
            closeSheet();
            reload();
          }}
          onClose={closeSheet}
        />
      ) : null}

      {/* 4أ — G-08: ورقة إنشاء الاقتراح (السعر والموعد، وللسائق وقت الجلب). */}
      {sheet === "proposal" ? (
        <ProposalCreateSheet
          booking={booking}
          side="owner"
          onDone={() => {
            setSheet(null);
            reload();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {/* 4أ — O-13: «للسائق نفسه أم لسائق آخر؟» ثم O-05 معبّأ إلا التواريخ. */}
      {o13Open ? (
        <section className="micro-dl-sheet" data-testid="o13-sheet" aria-label={t("c.book_again")}>
          <h2 className="micro-dl-section-title">{t("c.book_again")}</h2>
          <button
            type="button"
            className="micro-dl-task-row"
            data-testid="o13-same-driver"
            onClick={() =>
              navigate(
                `/v2/booking/new?driver=${driver.driverProfileId ?? ""}&booking=${id}&rebook=1&project=${projectId ?? ""}`,
              )
            }
          >
            <span className="micro-dl-body-strong">
              {tf("o13.same_driver", { السائق: driver.displayName ?? "—" })}
            </span>
          </button>
          <button
            type="button"
            className="micro-dl-task-row"
            data-testid="o13-other-driver"
            onClick={() => navigate("/v2/directory")}
          >
            <span className="micro-dl-body-strong">{t("o13.other")}</span>
            <span className="micro-dl-caption">{t("o13.other_sub")}</span>
          </button>
          <Button action="secondary" onClick={() => setO13Open(false)}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {rejectOpen ? (
        <section className="micro-dl-sheet" data-testid="o11-sheet" aria-label={t("o11.reject_title")}>
          <h2>{t("o11.reject_title")}</h2>
          <p className="micro-dl-body">{tf("o11.reject_body", { السائق: driver.displayName ?? "" })}</p>
          <Button action="destructive" data-testid="o11-confirm" onClick={doRejectConfirm}>
            {t("o11.reject_yes")}
          </Button>
          <Button action="secondary" onClick={() => setRejectOpen(false)}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}
    </section>
  );
}

export default BookingDetailPage;
