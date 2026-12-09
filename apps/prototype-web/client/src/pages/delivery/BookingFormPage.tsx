/**
 * O-05 «نموذج الحجز» (خطة التسليم 3ب — المواصفة §8/O-05): ورقة كاملة
 * بأقسامها الستة (نوع الطلب، المسار، المواعيد، الحمولة، المبلغ عند
 * التسليم، ملاحظات) وسطر السائق وشريط السعر المتوقع من الخادم، وسلوك
 * «راجع الطلب»: الأخطاء تحت حقولها، والناقص يفتح O-06، وأول حجز يفتح
 * G-02، ثم ورقة O-07 والإرسال idempotent بمعرّف المسودة (G-07).
 * §0.1: المنطق الآن والشكل لاحقاً — أبسط شكل يؤدي الوظيفة.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { formatLocalDateTime } from "@/presentation/formatters";
import {
  analyzeBookingDraft,
  DELIVERY_GOVERNORATES,
  fetchBooking,
  fetchBookingContext,
  modifyBookingRequest,
  recordBookingConsent,
  saveBookingProfile,
  sendBookingRequest,
  type DeliveryV2BookingDraftInput as BookingDraftInput,
  type DeliveryV2DraftAnalysis as DraftAnalysis,
} from "@/application/delivery";

/* 4ج (الجزء 15 «النصوص»، 09/12/2026): قائمة المحافظات المغلقة لم تعد
 * تُكرر هنا — تُستورد من موضع إعلانها الوحيد DELIVERY_GOVERNORATES
 * (deliveryDriverV2Service — مرآة JORDAN_GOVERNORATES الخادمية، ملحق
 * م.2) كما يشترط حارس النص الحرفي. */
const GOVS: readonly string[] = DELIVERY_GOVERNORATES;
const HOUR = 60 * 60 * 1000;

function point(governorate: string, area: string, description: string) {
  return { governorate, area, description };
}

export function BookingFormPage() {
  const [, navigate] = useLocation();
  const query = new URLSearchParams(window.location.search);
  const driverProfileId = query.get("driver") ?? "";
  const projectId = query.get("project") ?? "";
  /* وضع التعديل (المواصفة ص1: «عدّل الطلب» — O-05 بوضع التعديل): الحجز
   * القائم يُعبّئ النموذج والإرسال يصبح تعديلاً قبل الرد عبر الخادم. */
  const modifyBookingId = query.get("booking") ?? "";
  /* 4أ — O-13 «للسائق نفسه»: تعبئة من الحجز القائم والإرسال طلب جديد
   * (معبّأ إلا التواريخ — المواصفة §8/O-13). */
  const isRebook = query.get("rebook") === "1" && modifyBookingId.length > 0;
  const isModify = modifyBookingId.length > 0 && !isRebook;
  /* 4أ — O-14: تعبئة من طلب مانج — الاسم والعنوان فقط بلا أي مبلغ (0.6). */
  const saleParam = query.get("sale") ?? "";
  const saleName = query.get("name") ?? "";
  const saleAddress = query.get("address") ?? "";
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [missing, setMissing] = useState<string[]>([]);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consented, setConsented] = useState(false);
  const [analysis, setAnalysis] = useState<DraftAnalysis | null>(null);
  const [draftId] = useState(() => `dft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [needType, setNeedType] = useState<BookingDraftInput["needType"]>("deliver_to_customer");
  const [from, setFrom] = useState(point("", "", ""));
  const [to, setTo] = useState(point("", "", ""));
  const [personName, setPersonName] = useState("");
  const [personPhone, setPersonPhone] = useState("");
  const [readyFrom, setReadyFrom] = useState(() => Math.ceil(Date.now() / HOUR) * HOUR);
  const [arrivalStart, setArrivalStart] = useState(0);
  const [arrivalEnd, setArrivalEnd] = useState(0);
  const [loadClass, setLoadClass] = useState("");
  const [pieceCount, setPieceCount] = useState(1);
  const [codOn, setCodOn] = useState(false);
  const [codAmount, setCodAmount] = useState("");
  const [codFareMode, setCodFareMode] = useState<"owner_pays" | "driver_deducts">("owner_pays");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    if (modifyBookingId.length > 0) {
      /* وضع التعديل/إعادة الحجز (المواصفة ص1 وO-13): التعبئة من الحجز
       * القائم — السياق موجود أصلًا فلا O-06/G-02. */
      fetchBooking(modifyBookingId)
        .then(({ booking }) => {
          setNeedType(
            booking.needType === "full_day" || booking.needType === "fetch_ready_goods"
              ? booking.needType
              : "deliver_to_customer",
          );
          setFrom(booking.draft.from);
          setTo(booking.draft.to);
          if (booking.draft.contactPerson !== null) {
            setPersonName(booking.draft.contactPerson.name);
            setPersonPhone(booking.draft.contactPerson.phone);
          }
          setReadyFrom(booking.readyFrom);
          setArrivalStart(booking.arrivalStart);
          setArrivalEnd(booking.arrivalEnd);
          if (booking.draft.load !== null) {
            setLoadClass(booking.draft.load.loadClass ?? "");
            setPieceCount(booking.draft.load.pieceCount ?? 1);
          }
          if (booking.draft.cod !== null) {
            setCodOn(true);
            setCodAmount(booking.draft.cod.amountMinor);
            setCodFareMode(booking.draft.cod.fareMode === "driver_deducts" ? "driver_deducts" : "owner_pays");
          }
          setNotes(booking.draft.notes ?? "");
          setAnalysis({
            missingInfo: [],
            firstBooking: false,
            consentRecorded: true,
            expectedFareMinor: booking.agreedFareMinor ?? booking.offeredFareMinor,
            fareSource: null,
          });
        })
        .catch(() => setPhase("error"));
      return;
    }
    fetchBookingContext(driverProfileId, projectId)
      .then(context => {
        setMissing(context.profile.ownerDisplayName === null ? ["owner_name"] : []);
        setConsented(context.profile.bookingConsentAt !== null);
        if (context.profile.location !== null) {
          setFrom(context.profile.location);
        }
        /* 4أ — O-14: «توصيل لعميل» معبّأ بالمستلم والعنوان من طلب مانج
         * (الاسم والعنوان فقط — بلا أي مبلغ). */
        if (saleParam.length > 0) {
          setNeedType("deliver_to_customer");
          setTo(point("", "", saleAddress));
          setPersonName(saleName);
        }
      })
      .catch(() => setPhase("error"));
  }, [isModify, modifyBookingId, driverProfileId, projectId, saleParam, saleName, saleAddress]);

  const draft: BookingDraftInput = useMemo(
    () => ({
      needType,
      from,
      to,
      contactPerson: needType === "full_day" ? null : { name: personName, phone: personPhone },
      readyFrom,
      arrivalStart,
      arrivalEnd,
      load:
        needType === "full_day"
          ? null
          : { loadClass: loadClass || null, weightBand: null, pieceCount, description: null },
      cod:
        needType === "deliver_to_customer" && codOn
          ? { amountMinor: codAmount, fareMode: codFareMode }
          : null,
      notes: notes || null,
    }),
    [
      needType,
      from,
      to,
      personName,
      personPhone,
      readyFrom,
      arrivalStart,
      arrivalEnd,
      loadClass,
      pieceCount,
      codOn,
      codAmount,
      codFareMode,
      notes,
    ],
  );

  const fareLine = (): string => {
    if (needType === "full_day") return t("o05.fare_full_day");
    if (from.governorate === "" || to.governorate === "") return t("o05.fare_pick_govs");
    if (analysis === null) return t("o05.fare_pick_govs");
    return analysis.expectedFareMinor === null
      ? t("o05.fare_driver_sets")
      : deliveryMoneyText(analysis.expectedFareMinor, "detailed");
  };

  const review = useCallback(() => {
    /* فحص الحقول أولاً (المواصفة O-05: «راجع الطلب» يعرض الأخطاء تحت
     * حقولها ولا يتقدم): أي خطأ محلي يوقف المراجعة حتى يُصحّح. */
    const errs: string[] = [];
    if (needType !== "full_day") {
      if (personName.trim().length < 2) errs.push("o05.person_name_error");
      if (!/^\d{9,15}$/.test(personPhone)) errs.push("o05.person_phone_error");
    }
    if (arrivalEnd <= 0 || arrivalEnd <= arrivalStart) errs.push("g09.reason");
    if (readyFrom >= arrivalEnd) errs.push("g09.reason");
    if (needType === "full_day" && from.governorate === "") errs.push("o05.area_error");
    if (needType !== "full_day" && (from.governorate === "" || to.governorate === ""))
      errs.push("o05.area_error");
    setErrors(errs);
    if (errs.length > 0) return;
    if (isModify) {
      /* وضع التعديل: لا تحليل جديد — الخادم يتحقق عند التعديل نفسه. */
      setPhase("ready");
      return;
    }
    analyzeBookingDraft({ projectId, driverProfileId, draft })
      .then(body => {
        setAnalysis(body.analysis);
        if (body.analysis.missingInfo.length > 0) {
          setMissing(body.analysis.missingInfo);
        } else if (body.analysis.firstBooking && !body.analysis.consentRecorded && !consented) {
          setConsentOpen(true);
        } else {
          setPhase("ready");
        }
      })
      .catch(() => setPhase("error"));
  }, [
    needType,
    personName,
    personPhone,
    arrivalStart,
    arrivalEnd,
    readyFrom,
    from,
    to,
    projectId,
    driverProfileId,
    draft,
    consented,
  ]);

  const saveMissing = () => {
    const input: {
      projectId: string;
      ownerDisplayName?: string;
      ownerPhone?: string;
      location?: { governorate: string; area: string; description: string };
    } = { projectId };
    if (missing.includes("owner_name")) input.ownerDisplayName = personName;
    if (missing.includes("owner_phone")) input.ownerPhone = personPhone;
    if (missing.includes("project_location")) input.location = from;
    void saveBookingProfile(input).then(review);
  };

  const agreeConsent = () => {
    void recordBookingConsent(projectId, t("d02.s8.responsibility")).then(() => {
      setConsented(true);
      setConsentOpen(false);
      setPhase("ready");
    });
  };

  const send = () => {
    setSending(true);
    setSendError(null);
    if (isModify) {
      void modifyBookingRequest({ projectId, bookingId: modifyBookingId, draft })
        .then(() => {
          navigate(`/v2/bookings/${modifyBookingId}`);
        })
        .catch(() => {
          setSendError(t("o07.send_failed"));
          setSending(false);
        });
      return;
    }
    sendBookingRequest({ projectId, driverProfileId, draftId, draft })
      .then(result => {
        navigate(`/v2/bookings/${result.bookingId}`);
      })
      .catch(err => {
        setSendError(t("o07.send_failed"));
        setSending(false);
      });
  };

  if (phase === "loading") {
    return (
      <section className="micro-dl-page" data-testid="o05-form">
        <h1 className="micro-dl-page-title">{isModify ? t("o05.title_edit") : t("o05.title")}</h1>
        {/* 4أ — سياق التعبئة (O-05 بنود 3): من طلب مانج، ومن الحجز نفسه. */}
        {saleParam.length > 0 ? (
          <p className="micro-dl-body" data-testid="o05-banner-from-manage">
            {tf("o05.banner_from_manage", { رقم: saleParam })}
          </p>
        ) : null}
        {isRebook ? (
          <p className="micro-dl-body" data-testid="o05-banner-rebook">
            {tf("o05.banner_rebook", { رقم: modifyBookingId })}
          </p>
        ) : null}
        <section aria-label={t("o05.s1")}>
          <h2 className="micro-dl-section-title">{t("o05.s1")}</h2>
          <div className="micro-dl-chips" role="radiogroup">
            {(["deliver_to_customer", "fetch_ready_goods", "full_day"] as const).map(value => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={needType === value}
                data-testid={`o05-need-${value}`}
                onClick={() => setNeedType(value)}
              >
                {t(
                  `o05.need_${value === "deliver_to_customer" ? "deliver" : value === "fetch_ready_goods" ? "fetch" : "full_day"}`,
                )}
              </button>
            ))}
          </div>
          <p className="micro-dl-body">
            {t(
              needType === "deliver_to_customer"
                ? "o05.need_deliver_sub"
                : needType === "fetch_ready_goods"
                  ? "o05.need_fetch_sub"
                  : "o05.need_full_day_sub",
            )}
          </p>
        </section>
        <section aria-label={t("o05.s2")}>
          <h2 className="micro-dl-section-title">{t("o05.s2")}</h2>
          <label className="micro-dl-field">
            <span>{t("o05.governorate")}</span>
            <select
              data-testid="o05-from-gov"
              value={from.governorate}
              onChange={e => setFrom({ ...from, governorate: e.target.value })}
            >
              <option value="">—</option>
              {GOVS.map(gov => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("o05.area")}</span>
            <input
              data-testid="o05-from-area"
              value={from.area}
              onChange={e => setFrom({ ...from, area: e.target.value })}
            />
          </label>
          <label className="micro-dl-field">
            <span>{t("o05.description")}</span>
            <input
              data-testid="o05-from-desc"
              value={from.description}
              onChange={e => setFrom({ ...from, description: e.target.value })}
            />
          </label>
          {needType !== "full_day" ? (
            <>
              <label className="micro-dl-field">
                <span>{t("o05.to")}</span>
                <select
                  data-testid="o05-to-gov"
                  value={to.governorate}
                  onChange={e => setTo({ ...to, governorate: e.target.value })}
                >
                  <option value="">—</option>
                  {GOVS.map(gov => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>
              </label>
              <label className="micro-dl-field">
                <span>{t("o05.area")}</span>
                <input
                  data-testid="o05-to-area"
                  value={to.area}
                  onChange={e => setTo({ ...to, area: e.target.value })}
                />
              </label>
              <label className="micro-dl-field">
                <span>{t("o05.person_name")}</span>
                <input
                  data-testid="o05-person-name"
                  value={personName}
                  onChange={e => setPersonName(e.target.value)}
                />
              </label>
              <label className="micro-dl-field">
                <span>{t("o05.person_phone")}</span>
                <input
                  data-testid="o05-person-phone"
                  inputMode="tel"
                  value={personPhone}
                  onChange={e => setPersonPhone(e.target.value)}
                />
              </label>
            </>
          ) : null}
        </section>
        <section aria-label={t("o05.s3")}>
          <h2 className="micro-dl-section-title">{t("o05.s3")}</h2>
          <label className="micro-dl-field">
            <span>{t("o05.ready_from")}</span>
            <input
              type="datetime-local"
              data-testid="o05-ready"
              onChange={e => setReadyFrom(new Date(e.target.value).getTime() || Date.now())}
            />
          </label>
          <label className="micro-dl-field">
            <span>{t("o05.arrival_window")}</span>
            <select
              data-testid="o05-arrival"
              defaultValue=""
              onChange={e => {
                const now = Date.now();
                const start = new Date(e.target.value).getTime();
                if (!Number.isNaN(start) && e.target.value !== "") {
                  setArrivalStart(start);
                  setArrivalEnd(start + 3 * HOUR);
                } else {
                  setArrivalStart(now);
                  setArrivalEnd(now + 3 * HOUR);
                }
              }}
            >
              <option value="">{t("o05.arrival_any")}</option>
              <option value={new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 16)}>
                {t("o05.arrival_morning")}
              </option>
              <option value={new Date(Date.now() + 12 * HOUR).toISOString().slice(0, 16)}>
                {t("o05.arrival_noon")}
              </option>
              <option value={new Date(Date.now() + 15 * HOUR).toISOString().slice(0, 16)}>
                {t("o05.arrival_afternoon")}
              </option>
              <option value={new Date(Date.now() + 18 * HOUR).toISOString().slice(0, 16)}>
                {t("o05.arrival_evening")}
              </option>
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("o05.ends_at")}</span>
            <input
              type="datetime-local"
              data-testid="o05-arrival-end"
              onChange={e => setArrivalEnd(new Date(e.target.value).getTime() || arrivalStart + 3 * HOUR)}
            />
          </label>
        </section>
        {needType !== "full_day" ? (
          <section aria-label={t("o05.s4")}>
            <h2 className="micro-dl-section-title">{t("o05.s4")}</h2>
            <label className="micro-dl-field">
              <span>{t("o05.load_class")}</span>
              <input
                data-testid="o05-load-class"
                value={loadClass}
                onChange={e => setLoadClass(e.target.value)}
              />
            </label>
            <label className="micro-dl-field">
              <span>{t("o05.pieces")}</span>
              <input
                type="number"
                min={1}
                data-testid="o05-pieces"
                value={pieceCount}
                onChange={e => setPieceCount(Number(e.target.value) || 1)}
              />
            </label>
          </section>
        ) : null}
        {needType === "deliver_to_customer" ? (
          <section aria-label={t("o05.s5")}>
            <h2 className="micro-dl-section-title">{t("o05.s5")}</h2>
            <label className="micro-dl-field">
              <input
                type="checkbox"
                data-testid="o05-cod"
                checked={codOn}
                onChange={e => setCodOn(e.target.checked)}
              />
              <span>{t("o05.cod_checkbox")}</span>
            </label>
            {codOn ? (
              <>
                <label className="micro-dl-field">
                  <span>{t("o05.cod_amount")}</span>
                  <input
                    data-testid="o05-cod-amount"
                    value={codAmount}
                    onChange={e => setCodAmount(e.target.value)}
                  />
                </label>
                <label className="micro-dl-field">
                  <input
                    type="radio"
                    name="cod-fare"
                    checked={codFareMode === "owner_pays"}
                    onChange={() => setCodFareMode("owner_pays")}
                  />
                  <span>{t("o05.cod_fare_owner")}</span>
                </label>
                <label className="micro-dl-field">
                  <input
                    type="radio"
                    name="cod-fare"
                    checked={codFareMode === "driver_deducts"}
                    onChange={() => setCodFareMode("driver_deducts")}
                  />
                  <span>{t("o05.cod_fare_deduct")}</span>
                </label>
                <p className="micro-dl-body">{t("o05.cod_rule")}</p>
              </>
            ) : null}
          </section>
        ) : null}
        <section aria-label={t("o05.s6")}>
          <h2 className="micro-dl-section-title">{t("o05.s6")}</h2>
          <textarea
            data-testid="o05-notes"
            maxLength={300}
            placeholder={t("o05.notes_hint")}
            value={notes}
            onChange={e => setNotes(e.target.value)}
          />
        </section>
        {errors.length > 0 ? (
          <Notice tone="error" data-testid="o05-errors">
            {errors.map(key => (
              <p key={key}>{t(key as DeliveryStringKey)}</p>
            ))}
          </Notice>
        ) : null}
        <footer className="micro-dl-actionbar" data-testid="o05-actionbar">
          <span>{fareLine()}</span>
          <Button data-testid="o05-review" onClick={review}>
            {t("o05.review")}
          </Button>
        </footer>
        {missing.length > 0 ? (
          <section className="micro-dl-sheet" data-testid="o06-sheet" aria-label={t("o06.title")}>
            <h2>{t("o06.title")}</h2>
            <p className="micro-dl-body">{t("o06.body")}</p>
            {missing.includes("owner_name") ? (
              <label className="micro-dl-field">
                <span>{t("o06.name")}</span>
                <input
                  data-testid="o06-name"
                  value={personName}
                  onChange={e => setPersonName(e.target.value)}
                />
              </label>
            ) : null}
            {missing.includes("owner_phone") ? (
              <label className="micro-dl-field">
                <span>{t("o06.phone")}</span>
                <input
                  data-testid="o06-phone"
                  inputMode="tel"
                  value={personPhone}
                  onChange={e => setPersonPhone(e.target.value)}
                />
              </label>
            ) : null}
            <Button block data-testid="o06-save" onClick={saveMissing}>
              {t("o06.save_continue")}
            </Button>
          </section>
        ) : null}
        {consentOpen ? (
          <section className="micro-dl-sheet" data-testid="g02-sheet" aria-label={t("g02.title")}>
            <h2>{t("g02.title")}</h2>
            <p className="micro-dl-body">{t("d02.s8.responsibility")}</p>
            <Button block data-testid="g02-agree" onClick={agreeConsent}>
              {t("g02.agree")}
            </Button>
            <button type="button" data-testid="g02-later" onClick={() => setConsentOpen(false)}>
              {t("g02.later")}
            </button>
          </section>
        ) : null}
      </section>
    );
  }

  // O-07 «راجع الطلب» + الإرسال idempotent.
  return (
    <section className="micro-dl-page" data-testid="o07-review">
      <h1 className="micro-dl-page-title">{t("o07.title")}</h1>
      <p className="micro-dl-body" data-testid="o07-summary">
        {/* 4ج (الجزء 15 «النصوص»/§0.5): الموعد عبر النواة الكنونية لا toLocale المحلية. */}
        {from.governorate} ← {to.governorate || from.governorate} · {t("o05.ready_from")}{" "}
        {formatLocalDateTime(new Date(readyFrom).toISOString()) ?? ""}
      </p>
      <section className="micro-dl-well" data-testid="o07-fare">
        {analysis?.expectedFareMinor !== null && analysis !== null ? (
          <>
            <p>
              {t("o05.fare_expected")} {deliveryMoneyText(analysis.expectedFareMinor, "detailed")}
            </p>
            <p className="micro-dl-body">{t("o07.fare_fixed_note")}</p>
          </>
        ) : (
          <p className="micro-dl-body">{t("o07.fare_driver_note")}</p>
        )}
      </section>
      {sendError !== null ? <Notice tone="error">{sendError}</Notice> : null}
      <footer className="micro-dl-actionbar">
        <Button data-testid="o07-send" disabled={sending} onClick={send}>
          {isModify ? t("log.btn.save_edit") : t("o07.send")}
        </Button>
      </footer>
    </section>
  );
}

export default BookingFormPage;
