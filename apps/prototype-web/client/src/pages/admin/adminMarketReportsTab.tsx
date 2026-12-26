/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 3): تبويب البلاغات في شاشة مراجعة السوق الجديدة — القائمة
 * (السبب بتسميات 8.1 والإعلان والتاريخ) داخل قائمة + تفاصيل (D-010)،
 * والتفاصيل: الإعلان والتفاصيل المكتوبة والمبلّغ معرّفاً بحسابه (رابط
 * صفحة الشخص في الإدارة لا الاسم المعروض)، وأزرار القرار «اتُّخذ إجراء»
 * / «لم نجد مخالفة» (18.1 حرفياً) بملاحظة اختيارية، وزر «أوقف الإعلان»
 * + سبب إلزامي — فعل مستقل ينادي نقطة الإيقاف نفسها (MK-28: البلاغ
 * وحده لا يغيّر الإعلان). idempotent 409 ← «هذا العنصر لم يعد ينتظر
 * قراراً.». 320 بلا تمرير أفقي، ولا Toast، وكل نص من الكتالوج.
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/application/network";
import { t, tf } from "@/application/market/strings";
import {
  fetchAdminReportDetail,
  fetchAdminReports,
  postAdminListingSuspend,
  postAdminReportDecision,
  type AdminReportDetail,
  type AdminReportRow,
} from "@/application/admin";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { formatMarketDate } from "@/components/market";
import { Button, Field, Notice } from "@/components/primitives";
import type { MkStringKey } from "@/application/market";

/** تسمية سبب البلاغ (8.1) — من مفاتيح M-14 القائمة نفسها. */
function reportReasonKey(reason: string): MkStringKey {
  switch (reason) {
    case "misleading":
      return "mk.m14.reason_misleading";
    case "out_of_scope":
      return "mk.m14.reason_out_of_scope";
    case "spam":
      return "mk.m14.reason_spam";
    case "phone_dead":
      return "mk.m14.reason_phone_dead";
    case "fraud":
      return "mk.m14.reason_fraud";
    default:
      return "mk.m14.reason_other";
  }
}

/** صف بلاغ واحد في القائمة — السبب والإعلان والتاريخ. */
function ReportRow({
  row,
  selected,
  onOpen,
}: {
  row: AdminReportRow;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className="admin-market-report-row"
      data-selected={selected}
      data-testid="admin-market-report-row"
      onClick={onOpen}
    >
      <span className="admin-market-report-row__reason">{t(reportReasonKey(row.reason))}</span>
      <span className="admin-market-report-row__listing">
        {row.listingTitle} · {row.listingNo}
      </span>
      <span className="admin-market-report-row__date">{formatMarketDate(row.createdAt)}</span>
      {row.status !== "open" ? (
        <span className="admin-market-report-row__state" data-testid="admin-market-report-state">
          {row.status === "action_taken"
            ? t("mk.adm.report_decided_action")
            : t("mk.adm.report_decided_none")}
        </span>
      ) : null}
    </button>
  );
}

type Phase = "loading" | "ready" | "error";

/** تفاصيل البلاغ وقراره — القراران + الملاحظة + إيقاف الإعلان المستقل. */
function AdminReportDecision({ reportId, onDecided }: { reportId: number; onDecided: () => void }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [detail, setDetail] = useState<AdminReportDetail | null>(null);
  const [note, setNote] = useState("");
  const [suspendReason, setSuspendReason] = useState("");
  const [noteApplied, setNoteApplied] = useState(false);
  const [suspendError, setSuspendError] = useState(false);
  const [busy, setBusy] = useState<"action" | "none" | "suspend" | null>(null);
  const [done, setDone] = useState<"action" | "none" | "suspend" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminReportDetail(reportId)
      .then(result => {
        setDetail(result);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, [reportId]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (result: "action_taken" | "no_violation") => {
    setBusy(result === "action_taken" ? "action" : "none");
    setFailed(null);
    try {
      await postAdminReportDecision(reportId, {
        result,
        note: note.trim() === "" ? undefined : note.trim(),
      });
      setDone(result === "action_taken" ? "action" : "none");
      setNoteApplied(true);
      onDecided();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        setFailed(t("mk.adm.stale"));
        onDecided();
      } else {
        setFailed(t("mk.adm.error"));
      }
    } finally {
      setBusy(null);
    }
  };

  const suspend = async () => {
    const trimmed = suspendReason.trim();
    if (trimmed === "") {
      setSuspendError(true);
      return;
    }
    setBusy("suspend");
    setFailed(null);
    try {
      await postAdminListingSuspend(detail?.listingId ?? "", trimmed);
      setDone("suspend");
      onDecided();
    } catch (cause) {
      setFailed(cause instanceof ApiError && cause.status === 409 ? t("mk.adm.stale") : t("mk.adm.error"));
    } finally {
      setBusy(null);
    }
  };

  if (phase === "loading") {
    return (
      <p className="micro-route-loading" role="status">
        {t("mk.adm.loading")}
      </p>
    );
  }
  if (phase === "error" || detail === null) {
    return (
      <div className="admin-market-error">
        <Notice tone="error">{t("mk.adm.error")}</Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("mk.adm.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="admin-market-report" data-testid="admin-market-report-decision">
      <p className="admin-market-report__title">{t("mk.adm.report_subject")}</p>
      <p className="admin-market-report__listing">
        {detail.listingTitle} · {detail.listingNo}{" "}
        {/* سوق-23: رابط يفتح إعلان البلاغ. */}
        <a
          className="admin-market-report__open-listing"
          href={`/market/listing/${encodeURIComponent(detail.listingId)}`}
          data-testid="admin-market-report-open-listing"
        >
          {t("mk.adm.open_listing")}
        </a>
      </p>
      <p className="admin-market-report__reason">{t(reportReasonKey(detail.reason))}</p>
      {detail.details !== null ? (
        <div className="admin-market-report__details">
          <p className="admin-market-report__label">{t("mk.adm.report_details")}</p>
          <p className="admin-market-report__text">{detail.details}</p>
        </div>
      ) : null}
      <p className="admin-market-report__reporter">
        <span className="admin-market-report__label">{t("mk.adm.reporter")}</span>{" "}
        {detail.reporterIdentityId !== null ? (
          <a
            href={`/admin/people/${encodeURIComponent(detail.reporterIdentityId)}`}
            data-testid="admin-market-reporter-link"
          >
            {detail.reporterName}
          </a>
        ) : (
          /* سوق-20 (أمر market-part1): البلاغ الآلي بلا مبلّغ — «بلاغ تلقائي:
           * {التفاصيل}» مكان الاسم والرابط. */
          <span data-testid="admin-market-reporter-auto">
            {tf("mk.adm.report_auto_line", { النص: detail.details ?? t("mk.adm.report_auto") })}
          </span>
        )}
      </p>
      {failed !== null ? (
        <Notice tone="error" data-testid="admin-market-report-error">
          {failed}
        </Notice>
      ) : null}
      <div className="admin-market-actions" data-testid="admin-market-report-actions">
        <Button
          action="commit"
          disabled={busy !== null || done !== null}
          onClick={() => void decide("action_taken")}
          data-testid="admin-market-report-action"
        >
          {done === "action" ? t("mk.adm.done") : t("mk.adm.report_action")}
        </Button>
        <Button
          action="secondary"
          disabled={busy !== null || done !== null}
          onClick={() => void decide("no_violation")}
          data-testid="admin-market-report-none"
        >
          {done === "none" ? t("mk.adm.done") : t("mk.adm.report_no_violation")}
        </Button>
      </div>
      {!noteApplied && done === null ? (
        <Field
          label={t("mk.adm.report_note")}
          controlId="admin-market-report-note"
          className="admin-market-note"
        >
          <textarea
            id="admin-market-report-note"
            className="admin-market-note__input"
            rows={2}
            value={note}
            onChange={event => setNote(event.target.value)}
            data-testid="admin-market-report-note-input"
          />
        </Field>
      ) : null}
      <div className="admin-market-suspend-block" data-testid="admin-market-report-suspend">
        <p className="admin-market-hint">{t("mk.adm.report_suspend_hint")}</p>
        <Field
          label={t("mk.adm.reason_label")}
          error={suspendError ? t("mk.adm.reason_required") : undefined}
          controlId="admin-market-report-suspend-reason"
          className="admin-market-reason"
        >
          <textarea
            id="admin-market-report-suspend-reason"
            className="admin-market-reason__input"
            rows={2}
            value={suspendReason}
            onChange={event => {
              setSuspendReason(event.target.value);
              setSuspendError(false);
            }}
            data-testid="admin-market-report-suspend-reason-input"
          />
        </Field>
        <Button
          action="secondary"
          disabled={busy !== null || done !== null}
          onClick={() => void suspend()}
          data-testid="admin-market-report-suspend-button"
        >
          {done === "suspend" ? t("mk.adm.done") : t("mk.adm.suspend")}
        </Button>
      </div>
    </div>
  );
}

/** تبويب البلاغات — القائمة أولاً (المفتوحة) داخل تخطيط D-010. */
export function AdminMarketReportsTab() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [rows, setRows] = useState<AdminReportRow[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminReports()
      .then(result => {
        setRows(result.items);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  return (
    <div className="admin-market-reports" data-testid="admin-market-reports">
      <AdminQueueLayout
        testIdPrefix="admin-market-reports"
        onDecisionMade={() => setReloadKey(key => key + 1)}
        details={(reportKey, onDecided) => (
          <AdminReportDecision reportId={Number(reportKey)} onDecided={onDecided} />
        )}
        list={({ selectedId, open }) => (
          <div className="admin-market-list">
            {phase === "loading" ? (
              <p className="micro-route-loading" role="status">
                {t("mk.adm.loading")}
              </p>
            ) : null}
            {phase === "error" ? (
              <div className="admin-market-error">
                <Notice tone="error">{t("mk.adm.error")}</Notice>
                <Button action="secondary" onClick={() => void load()}>
                  {t("mk.adm.retry")}
                </Button>
              </div>
            ) : null}
            {phase === "ready" && rows.length === 0 ? (
              <p className="admin-market-empty" data-testid="admin-market-reports-empty">
                {t("mk.adm.empty")}
              </p>
            ) : null}
            {phase === "ready"
              ? rows.map(row => (
                  <ReportRow
                    key={row.id}
                    row={row}
                    selected={selectedId === String(row.id)}
                    onOpen={() => open(String(row.id))}
                  />
                ))
              : null}
          </div>
        )}
      />
    </div>
  );
}
