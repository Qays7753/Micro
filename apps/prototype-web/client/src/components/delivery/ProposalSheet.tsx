/**
 * G-08 «اقترح تغيير السعر أو الموعد» (خطة التسليم 4أ — المواصفة §6/G-08
 * و§2.2.6): ورقة الإنشاء للطرفين (السعر والموعد بمربّعين، وللسائق وقت
 * الجلب إن لم يستلم الغرض، ونسخة أجرة الإرجاع قرار 19 من السائق وحده بعد
 * «أرجعت الغرض» داخل 48 ساعة من الإغلاق)، وقسم الاقتراح المفتوح والرد
 * («وافق» يطبّق فورًا وتُحسب المهل من جديد، و«ارفض» يبقي الاتفاق الأول
 * بتأكيد)، وفقًا لمفاتيح نوتيفي/كتالوج dl.* الحرفية.
 *
 * §0.1 (قرار المالك): المنطق الآن بأبسط شكل يؤدي الوظيفة — حقول
 * datetime-local بدل رقائق الأوقات الكاملة، وبلا حركات خروج القسم.
 */
import { useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { deliveryMoneyText, formatDeliveryMinor } from "@/components/delivery/Money";
import { majorInputToMinor } from "./ExecutionSheetsShared";
import { useSheetDialog } from "./sheetDialogA11y";
import { formatLocalDateTime, formatTimestampTime } from "@/presentation/formatters";
import {
  answerProposal,
  createProposal,
  type DeliveryV2BookingDetail as BookingDetail,
  type DeliveryV2OpenProposal as OpenProposal,
} from "@/application/delivery";

/* ─── نص «التغيير» بحسب نوع الاقتراح (§12.2/12.3: اقترح {الطرف} تغيير…) ── */

function changeKeyOf(kind: OpenProposal["kind"]): DeliveryStringKey {
  switch (kind) {
    case "price":
      return "g08.price";
    case "schedule":
      return "g08.schedule";
    case "price_schedule":
      return "g08.both";
    default:
      return "prop.change_return";
  }
}

/* ─── ورقة الإنشاء (G-08): مربّعا السعر والموعد + أجرة الإرجاع ───────── */

interface CreateSheetProps {
  booking: BookingDetail;
  side: "owner" | "driver";
  /** قرار 19: نسخة أجرة الإرجاع (حقل واحد معبّأ بالأجرة الحالية). */
  returnFare?: boolean;
  onDone: () => void;
  onClose: () => void;
}

export function ProposalCreateSheet({
  booking,
  side,
  returnFare = false,
  onDone,
  onClose,
}: CreateSheetProps) {
  const fare = booking.agreedFareMinor ?? booking.offeredFareMinor;
  const [priceOn, setPriceOn] = useState(returnFare);
  const [scheduleOn, setScheduleOn] = useState(false);
  const [price, setPrice] = useState(() =>
    returnFare ? (formatDeliveryMinor(fare, "compact") ?? "" ?? "") : "",
  );
  const [date, setDate] = useState("");
  const [arrivalFrom, setArrivalFrom] = useState("");
  const [arrivalTo, setArrivalTo] = useState("");
  const [pickupAt, setPickupAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setError(null);
    const input: {
      fareMinor?: string;
      arrivalStart?: number;
      arrivalEnd?: number;
      pickupAt?: number;
      returnFare?: boolean;
    } = {};
    if (priceOn) {
      const minor = majorInputToMinor(price);
      if (minor === null || Number(minor) <= 0) {
        setError(t("g08.price_same_error"));
        return;
      }
      if (fare !== null && Number(minor) === Number(fare)) {
        setError(t("g08.price_same_error"));
        return;
      }
      input.fareMinor = minor;
    }
    if (scheduleOn) {
      if (date.length === 0 || arrivalFrom.length === 0 || arrivalTo.length === 0) {
        setError(t("v2.error.title"));
        return;
      }
      input.arrivalStart = new Date(`${date}T${arrivalFrom}`).getTime();
      input.arrivalEnd = new Date(`${date}T${arrivalTo}`).getTime();
      if (!(input.arrivalEnd > input.arrivalStart)) {
        setError(t("v2.error.title"));
        return;
      }
      if (pickupAt.length > 0) {
        input.pickupAt = new Date(`${date}T${pickupAt}`).getTime();
      }
    }
    if (returnFare) input.returnFare = true;
    if (input.fareMinor === undefined && input.arrivalStart === undefined) {
      setError(t("g08.price_same_error"));
      return;
    }
    setBusy(true);
    try {
      await createProposal(booking.bookingId, input);
      onDone();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setBusy(false);
    }
  };

  /* 6.7 (SYS-50): عقد حوار الورقة — role/aria-modal مصرحان هنا والحارس
   * يصنفهما؛ الخطاف يملك التركيز الأولي وEsc (يغلق) وعودة التركيز. */
  const dialog = useSheetDialog(() => onClose());

  return (
    <section
      className="micro-dl-sheet"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      ref={dialog.focusRef}
      onKeyDown={dialog.onKeyDown}
      data-testid={returnFare ? "g08-return-sheet" : "g08-sheet"}
      aria-label={returnFare ? t("g08.return_title") : t("g08.title")}
    >
      <h2 className="micro-dl-section-title">{returnFare ? t("g08.return_title") : t("g08.title")}</h2>
      {returnFare ? (
        <>
          <label className="micro-dl-field">
            <span>{t("g08.return_field")}</span>
            <input
              data-testid="g08-return-fare"
              inputMode="decimal"
              value={price}
              onChange={event => setPrice(event.target.value.replace(/[^\d.]/g, ""))}
            />
          </label>
          <p className="micro-dl-caption">
            {tf("g08.return_hint", { المشروع: booking.counterpart.projectName ?? "" })}
          </p>
        </>
      ) : (
        <>
          <label className="micro-dl-field" data-testid="g08-price-toggle">
            <input type="checkbox" checked={priceOn} onChange={event => setPriceOn(event.target.checked)} />
            <span>{t("g08.price")}</span>
          </label>
          {priceOn ? (
            <>
              <p className="micro-dl-body">
                {tf("g08.price_current", { السعر: formatDeliveryMinor(fare, "compact") ?? "—" })}
              </p>
              <label className="micro-dl-field">
                <span>{t("g08.price_new")}</span>
                <input
                  data-testid="g08-new-price"
                  inputMode="decimal"
                  value={price}
                  onChange={event => setPrice(event.target.value.replace(/[^\d.]/g, ""))}
                />
              </label>
            </>
          ) : null}
          <label className="micro-dl-field" data-testid="g08-schedule-toggle">
            <input
              type="checkbox"
              checked={scheduleOn}
              onChange={event => setScheduleOn(event.target.checked)}
            />
            <span>{t("g08.schedule")}</span>
          </label>
          {scheduleOn ? (
            <>
              <p className="micro-dl-body" data-testid="g08-current-schedule">
                {/* 4ج (الجزء 15 «النصوص»/§0.5): نافذة الوصول عبر النواة الكنونية لا toLocale المحلية. */}
                {t("o05.arrival_window")}:{" "}
                {formatLocalDateTime(new Date(booking.arrivalStart).toISOString()) ?? ""} —{" "}
                {formatTimestampTime(new Date(booking.arrivalEnd).toISOString()) ?? ""}
              </p>
              <label className="micro-dl-field">
                <span>{t("o05.delivery_date")}</span>
                <input
                  type="date"
                  data-testid="g08-date"
                  value={date}
                  onChange={event => setDate(event.target.value)}
                />
              </label>
              <label className="micro-dl-field">
                <span>{t("o05.arrival_window")}</span>
                <input
                  type="time"
                  data-testid="g08-arrival-from"
                  value={arrivalFrom}
                  onChange={event => setArrivalFrom(event.target.value)}
                />
                <input
                  type="time"
                  data-testid="g08-arrival-to"
                  value={arrivalTo}
                  onChange={event => setArrivalTo(event.target.value)}
                />
              </label>
              {side === "driver" && booking.execution.pickupRecordedAt === null ? (
                <label className="micro-dl-field">
                  <span>{t("d06.pickup_time")}</span>
                  <input
                    type="time"
                    data-testid="g08-pickup"
                    value={pickupAt}
                    onChange={event => setPickupAt(event.target.value)}
                  />
                </label>
              ) : null}
            </>
          ) : null}
          <p className="micro-dl-caption">
            {tf("g08.hint_reject", {
              الطرف: booking.counterpart.displayName ?? booking.counterpart.projectName ?? "",
            })}
          </p>
          {priceOn ? <p className="micro-dl-caption">{t("g08.hint_money")}</p> : null}
        </>
      )}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button block loading={busy} data-testid="g08-send" onClick={() => void send()}>
        {t("g08.send")}
      </Button>
      <Button action="secondary" onClick={onClose}>
        {t("o11.back")}
      </Button>
    </section>
  );
}

/* ─── قسم الاقتراح المفتوح (§2.2.6) والرد من الطرف المقابل ────────────── */

interface SectionProps {
  proposal: OpenProposal;
  viewerSide: "owner" | "driver";
  /** اسم الطرف المقابل للجملة («اقترح {الطرف} تغيير…»). */
  counterpartName: string;
  booking: BookingDetail;
  onAnswered: () => void;
}

export function OpenProposalSection({
  proposal,
  viewerSide,
  counterpartName,
  booking,
  onAnswered,
}: SectionProps) {
  const [confirmReject, setConfirmReject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answering = proposal.fromSide !== viewerSide;
  const change = t(changeKeyOf(proposal.kind));
  const fare = booking.agreedFareMinor ?? booking.offeredFareMinor;

  const answer = async (decision: "accept" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      await answerProposal(booking.bookingId, decision);
      setConfirmReject(false);
      onAnswered();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setBusy(false);
    }
  };

  /* 6.7 (SYS-50): عقد حوار القسم — Esc يطرح تأكيد الرفض الداخلي إن كان
   * مفتوحًا (لا إجابة ضمنية أبدًا)؛ التركيز الأولي وعودة التركيز للخطاف. */
  const dialog = useSheetDialog(() => {
    if (confirmReject) setConfirmReject(false);
  });

  return (
    <section
      className="micro-dl-well"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      ref={dialog.focusRef}
      onKeyDown={dialog.onKeyDown}
      data-testid="prop-open"
      aria-label={t("g08.title")}
    >
      <p className="micro-dl-body-strong" data-testid="prop-sentence">
        {tf("prop.sentence", { الطرف: counterpartName, التغيير: change })}
      </p>
      {proposal.proposedFareMinor !== null ? (
        <dl className="micro-dl-kv" data-testid="prop-rows">
          <div>
            <dt>{t("prop.current")}</dt>
            <dd>{deliveryMoneyText(fare ?? "0", "compact")}</dd>
          </div>
          <div>
            <dt>{t("prop.proposed")}</dt>
            <dd>{deliveryMoneyText(proposal.proposedFareMinor, "compact")}</dd>
          </div>
        </dl>
      ) : null}
      {proposal.proposedArrivalStart !== null && proposal.proposedArrivalEnd !== null ? (
        <dl className="micro-dl-kv" data-testid="prop-schedule-rows">
          <div>
            <dt>{t("prop.current")}</dt>
            <dd>
              {/* 4ج (الجزء 15 «النصوص»/§0.5): النافذة الحالية عبر النواة الكنونية لا toLocale المحلية. */}
              {formatLocalDateTime(new Date(booking.arrivalStart).toISOString()) ?? ""} —{" "}
              {formatTimestampTime(new Date(booking.arrivalEnd).toISOString()) ?? ""}
            </dd>
          </div>
          <div>
            <dt>{t("prop.proposed")}</dt>
            <dd>
              {/* 4ج (الجزء 15 «النصوص»/§0.5): النافذة المقترحة عبر النواة الكنونية لا toLocale المحلية. */}
              {formatLocalDateTime(new Date(proposal.proposedArrivalStart).toISOString()) ?? ""} —{" "}
              {formatTimestampTime(new Date(proposal.proposedArrivalEnd).toISOString()) ?? ""}
            </dd>
          </div>
        </dl>
      ) : null}
      {proposal.proposedPickupAt !== null ? (
        <p className="micro-dl-body" data-testid="prop-pickup">
          {/* 4ج (الجزء 15 «النصوص»/§0.5): وقت الجلب عبر النواة الكنونية لا toLocale المحلية. */}
          {t("d06.pickup_time")}:{" "}
          {formatTimestampTime(new Date(proposal.proposedPickupAt).toISOString()) ?? ""}
        </p>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {answering ? (
        confirmReject ? (
          <section
            className="micro-dl-sheet"
            data-testid="prop-reject-confirm"
            aria-label={t("prop.reject_title")}
          >
            <p className="micro-dl-body">{t("prop.reject_body")}</p>
            {error !== null ? <Notice tone="error">{error}</Notice> : null}
            <Button
              action="destructive"
              loading={busy}
              data-testid="prop-reject-yes"
              onClick={() => void answer("reject")}
            >
              {t("prop.reject_title")}
            </Button>
            <Button action="secondary" onClick={() => setConfirmReject(false)}>
              {t("o11.back")}
            </Button>
          </section>
        ) : (
          <div className="micro-dl-actions-row" data-testid="prop-answer">
            <Button loading={busy} data-testid="prop-accept" onClick={() => void answer("accept")}>
              {t("prop.accept")}
            </Button>
            <Button action="secondary" data-testid="prop-reject" onClick={() => setConfirmReject(true)}>
              {t("prop.reject")}
            </Button>
          </div>
        )
      ) : (
        <p className="micro-dl-caption" data-testid="prop-waiting">
          {proposal.proposedFareMinor !== null && fare !== null
            ? tf("prop.you_price", {
                الجديد: deliveryMoneyText(proposal.proposedFareMinor, "compact"),
                الحالي: deliveryMoneyText(fare, "compact"),
              })
            : tf("prop.you_change", { التغيير: change })}
          {" · "}
          {t("prop.waiting")}
        </p>
      )}
    </section>
  );
}

/** سطر الكتلة (2.2.2): «اقترح {الطرف} 5 د.» تحت الأجرة حين ثمن مفتوح. */
export function proposalFareHint(proposal: OpenProposal, counterpartName: string): string | null {
  if (proposal.proposedFareMinor === null) return null;
  return tf("prop.fare_hint", {
    الطرف: counterpartName,
    المبلغ: formatDeliveryMinor(proposal.proposedFareMinor, "compact") ?? "",
  });
}
