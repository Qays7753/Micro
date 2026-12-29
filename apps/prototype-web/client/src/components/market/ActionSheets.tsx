/**
 * ورقتا البلاغ والوصول (سوق Micro — الموجة 3، أمر docs/market/orders/
 * wave-3.md الخطوة 2): ReportSheet (M-14 — الأسباب الستة المغلقة 8.1
 * وتفاصيل إلزامية لـ«سبب آخر» بخطأ الحقل، وزر «أرسل البلاغ») و
 * ReachabilitySheet (M-15 — «نعم»/«لا» و«لا» تُكشف أسبابها الأربعة
 * 8.2 وزر «أرسل») — على MarketSheet والنصوص من كتالوج mk.* وحدها.
 */

import { useState } from "react";
import { t } from "@/application/market/strings";
import { ApiError } from "@/application/network";
import { MarketSheet } from "./MarketSheet";

/* ─── ReportSheet: البلاغ (M-14 — الأسباب 8.1 وتفاصيل إلزامية لغيرها) ─── */

export const REPORT_REASON_KEYS = [
  "misleading",
  "out_of_scope",
  "spam",
  "phone_dead",
  "fraud",
  "other",
] as const;
export type ReportReasonId = (typeof REPORT_REASON_KEYS)[number];

export interface ReportSheetProps {
  open: boolean;
  onDismiss: () => void;
  /** سطر التعريف تحت العنوان: «الإعلان {الرقم} · {العنوان}». */
  listingCaption: string;
  onSubmit: (reason: ReportReasonId, details: string | null) => Promise<void>;
}

export function ReportSheet({ open, onDismiss, listingCaption, onSubmit }: ReportSheetProps) {
  const [reason, setReason] = useState<ReportReasonId | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);
  /* سوق-10 (المرحلة 1-ب): فشل الإرسال يُعلن والورقة تبقى — كان الرفض
   * يضيع صامتاً (try/finally بلا catch). */
  const [failed, setFailed] = useState(false);
  /* ص9 (أمر 29/12/2026): النجاح يُعلن داخل الورقة («وصل بلاغك.»)، وتكرار
   * 409 يعرض «أبلغت عن هذا الإعلان.» لا «حاول مرة أخرى» — البقية كما هي.
   * تصحيح ص9 (أمر المالك بعد تقرير 30/12): الاثنتان رسالتان عاديتان
   * (role=status) بصنف market-contact__status — لا صنف الخطأ الأحمر
   * market-report__error؛ الأحمر للأخطاء وحدها (خطأ التفاصيل وفشل
   * الإرسال role=alert). */
  const [submitted, setSubmitted] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const detailsRequired = reason === "other";
  async function submit() {
    if (reason === null) return;
    if (detailsRequired && details.trim() === "") {
      setError(true);
      return;
    }
    setSending(true);
    setFailed(false);
    setDuplicate(false);
    try {
      await onSubmit(reason, details.trim() === "" ? null : details.trim());
      setSubmitted(true);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.status === 409 &&
        (cause.details as { reason?: string } | undefined)?.reason === "already_reported"
      ) {
        setDuplicate(true);
      } else {
        setFailed(true);
      }
    } finally {
      setSending(false);
    }
  }
  return (
    <MarketSheet title={t("mk.m14.title")} open={open} onDismiss={onDismiss} testId="market-report-sheet">
      <p className="market-sheet__caption" data-testid="market-report-caption">
        {listingCaption}
      </p>
      <ul className="market-sheet-actions" role="radiogroup" aria-label={t("mk.m14.title")}>
        {REPORT_REASON_KEYS.map(id => (
          <li key={id}>
            <button
              type="button"
              role="radio"
              aria-checked={reason === id}
              className={
                reason === id ? "market-sheet-action market-sheet-action--selected" : "market-sheet-action"
              }
              onClick={() => {
                setReason(id);
                setError(false);
              }}
              data-testid={`market-report-reason-${id}`}
            >
              {t(`mk.m14.reason_${id}`)}
            </button>
          </li>
        ))}
      </ul>
      <label className="market-report__details">
        <span>
          {t("mk.m14.details_label")}{" "}
          <span className="market-report__optional">
            {detailsRequired ? null : t("mk.m14.details_optional")}
          </span>
        </span>
        <textarea
          className="market-report__textarea"
          rows={3}
          value={details}
          onChange={event => {
            setDetails(event.target.value);
            setError(false);
          }}
          data-testid="market-report-details"
        />
        {error ? <span className="market-report__error">{t("mk.m14.details_error")}</span> : null}
      </label>
      {submitted ? (
        <p className="market-contact__status" role="status" data-testid="market-report-submitted">
          {t("mk.m14.submitted")}
        </p>
      ) : null}
      {duplicate ? (
        <p className="market-contact__status" role="status" data-testid="market-report-duplicate">
          {t("mk.d.reported_line")}
        </p>
      ) : null}
      {failed ? (
        /* سوق-10: فشل الإرسال يُعلن داخل الورقة — role=alert. */
        <p className="market-report__error" role="alert" data-testid="market-report-submit-error">
          {t("mk.m14.submit_failed")}
        </p>
      ) : null}
      <button
        type="button"
        className="market-sheet-action--primary"
        disabled={reason === null || sending || submitted}
        onClick={() => void submit()}
        data-testid="market-report-submit"
      >
        {t("mk.m14.submit")}
      </button>
    </MarketSheet>
  );
}

/* ─── ReachabilitySheet: هل وصلت للمورد؟ (M-15 — أسباب 8.2) ─── */

export const REACHABILITY_REASON_KEYS = ["no_answer", "wrong_number", "unavailable", "other"] as const;
export type ReachabilityReasonId = (typeof REACHABILITY_REASON_KEYS)[number];

export interface ReachabilitySheetProps {
  open: boolean;
  onDismiss: () => void;
  /** عنوان الإعلان تحت عنوان الورقة. */
  listingTitle: string;
  onSubmit: (answer: "yes" | "no", reason: ReachabilityReasonId | null) => Promise<void>;
}

export function ReachabilitySheet({ open, onDismiss, listingTitle, onSubmit }: ReachabilitySheetProps) {
  const [stage, setStage] = useState<"choice" | "reasons">("choice");
  const [reason, setReason] = useState<ReachabilityReasonId | null>(null);
  const [sending, setSending] = useState(false);
  /* سوق-10 (المرحلة 1-ب): فشل الإرسال يُعلن والورقة تبقى. */
  const [failed, setFailed] = useState(false);
  async function answer(value: "yes" | "no") {
    if (value === "yes") {
      setSending(true);
      setFailed(false);
      try {
        await onSubmit("yes", null);
      } catch {
        setFailed(true);
      } finally {
        setSending(false);
      }
      return;
    }
    setStage("reasons");
  }
  async function submitNo() {
    if (reason === null) return;
    setSending(true);
    setFailed(false);
    try {
      await onSubmit("no", reason);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }
  return (
    <MarketSheet
      title={t("mk.m15.title")}
      open={open}
      onDismiss={onDismiss}
      testId="market-reachability-sheet"
    >
      <p className="market-sheet__caption" data-testid="market-reachability-caption">
        {listingTitle}
      </p>
      {stage === "choice" ? (
        <>
          {failed ? (
            /* سوق-10: فشل الإرسال يُعلن داخل الورقة — role=alert. */
            <p className="market-report__error" role="alert" data-testid="market-reachability-submit-error">
              {t("mk.m15.submit_failed")}
            </p>
          ) : null}
          <div className="market-reachability__pair">
            <button
              type="button"
              className="market-sheet-action"
              disabled={sending}
              onClick={() => void answer("yes")}
              data-testid="market-reachability-yes"
            >
              {t("mk.m15.yes")}
            </button>
            <button
              type="button"
              className="market-sheet-action"
              onClick={() => void answer("no")}
              data-testid="market-reachability-no"
            >
              {t("mk.m15.no")}
            </button>
          </div>
        </>
      ) : (
        <div className="market-reachability__reasons">
          <p className="market-reachability__question">{t("mk.m15.what_happened")}</p>
          <ul className="market-sheet-actions" role="radiogroup" aria-label={t("mk.m15.what_happened")}>
            {REACHABILITY_REASON_KEYS.map(id => (
              <li key={id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={reason === id}
                  className={
                    reason === id
                      ? "market-sheet-action market-sheet-action--selected"
                      : "market-sheet-action"
                  }
                  onClick={() => setReason(id)}
                  data-testid={`market-reachability-reason-${id}`}
                >
                  {t(`mk.m15.reason_${id}`)}
                </button>
              </li>
            ))}
          </ul>
          {failed ? (
            /* سوق-10: فشل الإرسال يُعلن داخل الورقة — role=alert. */
            <p className="market-report__error" role="alert" data-testid="market-reachability-submit-error">
              {t("mk.m15.submit_failed")}
            </p>
          ) : null}
          <button
            type="button"
            className="market-sheet-action--primary"
            disabled={reason === null || sending}
            onClick={() => void submitNo()}
            data-testid="market-reachability-submit"
          >
            {t("mk.m15.submit")}
          </button>
        </div>
      )}
    </MarketSheet>
  );
}
