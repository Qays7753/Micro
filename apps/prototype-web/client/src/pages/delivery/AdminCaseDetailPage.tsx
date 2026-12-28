/**
 * A-09 «حجز لدى الإدارة» (خطة التسليم 3ج — المواصفة §10/A-09 + ر-أ3/ر-أ4):
 * «ما حدث» بحسب نوع الحالة، والطرفان باتصالهما و«{N} إشارات من {M} حجزاً»،
 * وكتلة المال، وورقة «أغلق الحجز» (النتيجة و«على من يُحتسب؟» — إداري
 * حصرًا — وملاحظة إلزامية تصل الطرفين)، وقرار اعتراض «لم يحضر»
 * (ثبّت/ألغِ بقرار 18)، و«أغلق البلاغ» الداخلية، و«نبّه» A-16.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams } from "wouter";
import { DeliveryErrorState, DeliveryLoadingState } from "@/components/delivery/PageStates";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { formatLocalDateTime } from "@/presentation/formatters";
import {
  adminCloseBooking,
  adminCloseCase,
  adminNoShowDecision,
  adminNotify,
  adminRatingDecision,
  fetchAdminCase,
  type DeliveryV2AdminCaseDetailView as AdminCaseDetail,
} from "@/application/delivery";
import { reasonKeyToLabel } from "@/components/delivery/ExecutionSheetsShared";

type Sheet =
  "close" | "close_report" | "decision" | "rating_decision" | "notify_driver" | "notify_project" | null;

export function AdminCaseDetailPage({
  caseId: caseIdProp,
  embedded = false,
  onDecided,
}: {
  /** وضع التضمين (أ.3/الخطوة 4): المعرّف كخاصية من «بانتظارك» بدل المسار. */
  caseId?: string;
  embedded?: boolean;
  /** بعد قرار: تُحدّث قائمة «بانتظارك» (وعلى الهاتف يعود إليها). */
  onDecided?: () => void;
} = {}) {
  const params = useParams<{ caseId?: string }>();
  const caseId = caseIdProp ?? params.caseId ?? "";
  const [detail, setDetail] = useState<AdminCaseDetail | null>(null);
  /* إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026): التحميل ليس خطأ —
   * حالات منفصلة loading/ready/error، وفشل التحديث لا يمسح البيانات الظاهرة. */
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [resultKind, setResultKind] = useState<"completed" | "not_completed">("completed");
  const [countedOn, setCountedOn] = useState<"driver" | "project" | "none">("none");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notifyText, setNotifyText] = useState("");
  /* 4أ — A-10: قرار اعتراض التقييم (إزالة من المعدّل أو إبقاء). */
  const [ratingDecision, setRatingDecision] = useState<"remove" | "keep">("remove");

  const reload = useCallback(() => {
    fetchAdminCase(caseId)
      .then(result => {
        setDetail(result);
        setPhase("ready");
      })
      /* الفشل لا يمسح الحالة الظاهرة — detail يبقى كما هو. */
      .catch(() => setPhase("error"));
  }, [caseId]);
  useEffect(reload, [reload]);

  /* الفشل بلا بيانات — حالة الخطأ القائمة وإعادتها تعيد الطلب نفسه. */
  if (detail === null && phase === "error") {
    return <DeliveryErrorState onRetry={() => void reload()} testId="a09-error" />;
  }
  if (detail === null) {
    return <DeliveryLoadingState testId="a09-loading" />;
  }

  const { caseRow, booking, owner, driver } = detail;
  const closeSheet = () => {
    setSheet(null);
    setNote("");
    setNotifyText("");
    setError(null);
  };

  const whatHappened = (): string => {
    if (caseRow.kind === "problem") {
      return tf("a09.what_problem", { السبب: reasonKeyToLabel(caseRow.reason ?? "", "pr") });
    }
    if (caseRow.kind === "not_arrived") {
      return tf("a09.what_not_arrived", { السبب: reasonKeyToLabel(caseRow.reason ?? "", "na") });
    }
    if (caseRow.kind === "stuck") {
      return caseRow.reason === null ? t("a09.what_stuck") : t("a09.what_stuck_failed");
    }
    if (caseRow.kind === "no_show_objection") {
      return tf("a09.what_objection", { رقم: String(caseRow.bookingNo) });
    }
    /* 4أ — A-10: اعتراض التقييم — «اعتراض على تقييم، الحجز {رقم}.» */
    if (caseRow.kind === "rating_objection") {
      return tf("a10.rating_title", { رقم: String(caseRow.bookingNo) });
    }
    return tf("a09.what_report", {
      الطرف: caseRow.reporterSide === "driver" ? t("a09.driver") : t("a09.owner"),
      السبب: reasonKeyToLabel(caseRow.reason ?? "", caseRow.reporterSide === "driver" ? "rep_d" : "rep_o"),
      الملاحظة: caseRow.note ?? "",
    });
  };

  const runAction = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
      closeSheet();
      reload();
      /* لوحة الإدارة (أ.4): بعد أي قرار تتحدث قائمة «بانتظارك». */
      if (embedded) onDecided?.();
    } catch {
      setError(t("v2.error.title"));
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a09-detail">
      {/* فشل تحديث بعد فعل والحالة الظاهرة باقية — خطأ أعلاه مع إعادة المحاولة. */}
      {phase === "error" ? (
        <Notice tone="error" role="alert" data-testid="a09-reload-error">
          {t("v2.error.title")}{" "}
          <Button action="outline" onClick={() => void reload()}>
            {t("v2.error.action")}
          </Button>
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{tf("a09.title", { رقم: String(caseRow.bookingNo) })}</h1>
      <Notice tone="info" data-testid="a09-what">
        <p>{whatHappened()}</p>
        {/* 4أ — A-10: التقييم المعترض وسببه قبل القرار. */}
        {detail.ratingObjection !== null ? (
          <p className="micro-dl-body" data-testid="a10-rating">
            {tf("a10.stars_line", { النجوم: String(detail.ratingObjection.stars) })}
            {detail.ratingObjection.reasonKey !== null
              ? ` · ${reasonKeyToLabel(detail.ratingObjection.reasonKey, "rr")}`
              : ""}
          </p>
        ) : null}
        {caseRow.resolvedAt !== null ? (
          <p className="micro-dl-body">
            {/* 4ج (الجزء 15 «النصوص»/§0.5): الموعد عبر النواة الكنونية لا toLocale المحلية. */}
            {caseRow.resolutionNote ?? ""} ·{" "}
            {formatLocalDateTime(new Date(caseRow.resolvedAt).toISOString()) ?? ""}
          </p>
        ) : null}
      </Notice>
      <section aria-label={t("a09.owner")} data-testid="a09-owner">
        <h2 className="micro-dl-section-title">{t("a09.owner")}</h2>
        <p className="micro-dl-body">
          {owner.name ?? "—"}
          {owner.phone !== null ? ` · ${owner.phone}` : ""}
        </p>
      </section>
      <section aria-label={t("a09.driver")} data-testid="a09-driver">
        <h2 className="micro-dl-section-title">{t("a09.driver")}</h2>
        <p className="micro-dl-body">
          {driver.name ?? "—"}
          {driver.driverNo !== null ? ` · ${tf("o04.driver_no", { رقم: String(driver.driverNo) })}` : ""}
          {driver.phone !== null ? ` · ${driver.phone}` : ""}
        </p>
        <p className="micro-dl-body" data-testid="a09-flags">
          {tf("a09.flags_line", { إشارات: String(driver.flags30d), حجوزات: String(driver.bookings30d) })}
        </p>
      </section>
      {booking.codAmountMinor !== null ? (
        <section className="micro-dl-money" data-testid="a09-money">
          <p className="micro-dl-body">
            {t("mk.cod")}: {deliveryMoneyText(booking.codAmountMinor, "detailed")}
            {booking.netMinor !== null
              ? ` · ${t("m15.net")}: ${deliveryMoneyText(booking.netMinor, "detailed")}`
              : ""}
            {booking.codHandedAt !== null ? ` · ${t("a09.cod_handed")}` : ""}
            {booking.codConfirmedAt !== null ? ` · ${t("a09.cod_confirmed")}` : ""}
          </p>
        </section>
      ) : null}
      {booking.adminNote !== null ? (
        <p className="micro-dl-body" data-testid="a09-admin-note">
          {tf("c15.reason_admin", { الملاحظة: booking.adminNote })}
        </p>
      ) : null}
      <footer className="micro-dl-actionbar" data-testid="a09-actions">
        {caseRow.kind === "report" ? (
          <Button data-testid="a09-close-report-open" onClick={() => setSheet("close_report")}>
            {t("a09.close_report")}
          </Button>
        ) : null}
        {caseRow.kind === "no_show_objection" && caseRow.resolvedAt === null ? (
          <Button data-testid="a09-decision-open" onClick={() => setSheet("decision")}>
            {t("a09.decision_uphold")}
          </Button>
        ) : null}
        {/* 4أ — A-10: قرار اعتراض التقييم (أزل من المعدّل/أبقِ). */}
        {caseRow.kind === "rating_objection" && caseRow.resolvedAt === null ? (
          <Button data-testid="a10-decision-open" onClick={() => setSheet("rating_decision")}>
            {t("a09.decision_save")}
          </Button>
        ) : null}
        {booking.status !== "completed" && booking.status !== "not_completed" ? (
          <Button data-testid="a09-close-booking-open" onClick={() => setSheet("close")}>
            {t("a09.close_booking")}
          </Button>
        ) : null}
        <Button action="secondary" data-testid="a09-notify-driver" onClick={() => setSheet("notify_driver")}>
          {t("a15.notify")}
        </Button>
        <Button
          action="secondary"
          data-testid="a09-notify-project"
          onClick={() => setSheet("notify_project")}
        >
          {t("a15.notify")}
        </Button>
      </footer>

      {sheet === "close" ? (
        <section className="micro-dl-sheet" data-testid="a09-close-sheet" aria-label={t("a09.close_booking")}>
          <h2>{t("a09.close_booking")}</h2>
          <label className="micro-dl-field">
            <span>{t("a09.close_result")}</span>
            <select
              data-testid="a09-close-result"
              value={resultKind}
              onChange={e =>
                setResultKind(e.target.value === "not_completed" ? "not_completed" : "completed")
              }
            >
              <option value="completed">{t("a09.close_result_completed")}</option>
              <option value="not_completed">{t("a09.close_result_not_completed")}</option>
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("a09.close_counted")}</span>
            <select
              data-testid="a09-close-counted"
              value={countedOn}
              onChange={e =>
                setCountedOn(
                  e.target.value === "driver" ? "driver" : e.target.value === "project" ? "project" : "none",
                )
              }
            >
              <option value="driver">{t("a09.close_counted_driver")}</option>
              <option value="project">{t("a09.close_counted_project")}</option>
              <option value="none">{t("a09.close_counted_none")}</option>
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("a09.close_note")}</span>
            <textarea
              data-testid="a09-close-note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          <p className="micro-dl-body">{t("a09.close_hint")}</p>
          <p className="micro-dl-body" data-testid="a09-close-confirm-title">
            {tf("a09.close_confirm_title", {
              النتيجة:
                resultKind === "completed"
                  ? t("a09.close_result_completed")
                  : t("a09.close_result_not_completed"),
              على:
                countedOn === "driver"
                  ? t("a09.close_counted_driver")
                  : countedOn === "project"
                    ? t("a09.close_counted_project")
                    : t("a09.close_counted_none"),
            })}
          </p>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a09-close-yes"
            disabled={note.trim().length < 3}
            onClick={() =>
              void runAction(() =>
                adminCloseBooking(booking.id, {
                  result: resultKind,
                  countedOn,
                  note: note.trim(),
                }),
              )
            }
          >
            {t("a09.close_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "close_report" ? (
        <section
          className="micro-dl-sheet"
          data-testid="a09-close-report-sheet"
          aria-label={t("a09.close_report")}
        >
          <h2>{t("a09.close_report")}</h2>
          <label className="micro-dl-field">
            <span>{t("a09.report_note")}</span>
            <textarea
              data-testid="a09-report-note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a09-close-report-yes"
            disabled={note.trim().length < 3}
            onClick={() => void runAction(() => adminCloseCase(caseId, note.trim()))}
          >
            {t("a09.close_yes")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "decision" ? (
        <section
          className="micro-dl-sheet"
          data-testid="a09-decision-sheet"
          aria-label={t("a09.decision_uphold")}
        >
          <h2>{t("a09.decision_uphold")}</h2>
          <label className="micro-dl-field">
            <span>{t("a09.close_note")}</span>
            <textarea
              data-testid="a09-decision-note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a09-decision-uphold"
            disabled={note.trim().length < 3}
            onClick={() => void runAction(() => adminNoShowDecision(caseId, "uphold", note.trim()))}
          >
            {t("a09.decision_uphold")}
          </Button>
          <Button
            action="secondary"
            data-testid="a09-decision-cancel"
            disabled={note.trim().length < 3}
            onClick={() => void runAction(() => adminNoShowDecision(caseId, "cancel", note.trim()))}
          >
            {t("a09.decision_cancel")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {/* 4أ — A-10: «أزل التقييم من المعدّل» / «أبقِ التقييم» + ملاحظة إلزامية. */}
      {sheet === "rating_decision" ? (
        <section
          className="micro-dl-sheet"
          data-testid="a10-decision-sheet"
          aria-label={t("a09.decision_save")}
        >
          <h2>{tf("a10.rating_title", { رقم: String(caseRow.bookingNo) })}</h2>
          {detail.ratingObjection !== null ? (
            <p className="micro-dl-body" data-testid="a10-rating-line">
              {tf("a10.stars_line", { النجوم: String(detail.ratingObjection.stars) })}
            </p>
          ) : null}
          <label className="micro-dl-field">
            <span>{t("a09.close_result")}</span>
            <select
              data-testid="a10-decision-select"
              value={ratingDecision}
              onChange={e => setRatingDecision(e.target.value === "keep" ? "keep" : "remove")}
            >
              <option value="remove">{t("a10.remove")}</option>
              <option value="keep">{t("a10.keep")}</option>
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("a09.close_note")}</span>
            <textarea
              data-testid="a10-decision-note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a10-decision-save"
            disabled={note.trim().length < 3}
            onClick={() =>
              void runAction(() =>
                adminRatingDecision(caseId, ratingDecision, note.trim()).then(() => undefined),
              )
            }
          >
            {t("a09.decision_save")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}

      {sheet === "notify_driver" || sheet === "notify_project" ? (
        <section className="micro-dl-sheet" data-testid="a16-sheet" aria-label={t("a15.notify")}>
          <h2>
            {tf("a16.title", {
              الاسم: sheet === "notify_driver" ? (driver.name ?? "—") : (owner.name ?? "—"),
            })}
          </h2>
          <label className="micro-dl-field">
            <span>{t("a16.text")}</span>
            <textarea
              data-testid="a16-text"
              rows={3}
              maxLength={300}
              value={notifyText}
              onChange={e => setNotifyText(e.target.value)}
            />
          </label>
          <p className="micro-dl-body">{tf("a16.preview", { النص: notifyText })}</p>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <Button
            data-testid="a16-send"
            disabled={notifyText.trim().length < 3}
            onClick={() =>
              void runAction(() =>
                adminNotify(
                  sheet === "notify_driver" ? "driver" : "project",
                  sheet === "notify_driver" ? driver.profileId : booking.projectId,
                  notifyText.trim(),
                ),
              )
            }
          >
            {t("a16.send")}
          </Button>
          <Button action="secondary" onClick={closeSheet}>
            {t("o11.back")}
          </Button>
        </section>
      ) : null}
    </section>
  );
}

export default AdminCaseDetailPage;
