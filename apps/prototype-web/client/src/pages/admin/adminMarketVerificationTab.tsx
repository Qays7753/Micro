/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 3): تبويب التوثيق في شاشة مراجعة السوق الجديدة — القائمة
 * (الاسم والنوع ونوع الوثيقة والتاريخ) داخل قائمة + تفاصيل (D-010)،
 * والتفاصيل: بيانات المورد (الاسم والنوع والثقة والحالة والتاريخ)，
 * والوثيقة من الرابط الموقّع القصير عند الفتح لا قبله (5 دقائق — يُنشأ
 * للمدير وحده عند الطلب ولا يُخزَّن ولا يُسجل — أمر الخطوة 1)، وأزرار
 * القرار «وثّق» / «لم يُقبل» + سبب إلزامي في الرفض. idempotent 409 ←
 * «هذا العنصر لم يعد ينتظر قراراً.». 320 بلا تمرير أفقي، ولا Toast،
 * وكل نص من الكتالوج.
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import {
  fetchAdminVerification,
  fetchAdminVerificationDetail,
  postAdminVerificationDecision,
  type AdminVerificationDetail,
  type AdminVerificationRow,
} from "@/application/admin";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { formatMarketDate, vendorTypeLabel } from "@/components/market";
import { Button, Field, Notice } from "@/components/primitives";

/** تسمية نوع الوثيقة (§14.4) — من مفاتيح ورقة S-04 القائمة. */
function docTypeLabel(docType: AdminVerificationRow["docType"]): string {
  if (docType === "commercial_registry") return t("mk.vf.doc_commercial");
  if (docType === "trade_license") return t("mk.vf.doc_license");
  return t("mk.vf.doc_type");
}

/** حالة التوثيق بتسميات §14.4 من كتالوج الموجة 7. */
function verificationStateLabel(status: AdminVerificationRow["status"]): string {
  switch (status) {
    case "pending":
      return t("mk.adm.vf_state_pending");
    case "verified":
      return t("mk.adm.vf_state_verified");
    case "rejected":
      return t("mk.adm.vf_state_rejected");
    default:
      return t("mk.adm.vf_state_none");
  }
}

/** صف توثيق واحد في القائمة — الاسم والنوع ونوع الوثيقة والتاريخ. */
function VerificationRow({
  row,
  selected,
  onOpen,
}: {
  row: AdminVerificationRow;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className="admin-market-vf-row"
      data-selected={selected}
      data-testid="admin-market-vf-row"
      onClick={onOpen}
    >
      <span className="admin-market-vf-row__name">{row.displayName}</span>
      <span className="admin-market-vf-row__meta">
        {vendorTypeLabel(row.vendorType)} · {docTypeLabel(row.docType)}
      </span>
      <span className="admin-market-vf-row__date">{formatMarketDate(row.submittedAt)}</span>
    </button>
  );
}

type Phase = "loading" | "ready" | "error";

/** تفاصيل توثيق المورد وقراره — الوثيقة تُجلب عند الفتح فقط. */
function AdminVerificationDecision({ vendorId, onDecided }: { vendorId: string; onDecided: () => void }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [detail, setDetail] = useState<AdminVerificationDetail | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [busy, setBusy] = useState<"verify" | "reject" | null>(null);
  const [done, setDone] = useState<"verify" | "reject" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminVerificationDetail(vendorId)
      .then(result => {
        setDetail(result);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, [vendorId]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (decision: "verify" | "reject") => {
    const trimmed = reason.trim();
    if (decision === "reject" && trimmed === "") {
      setReasonError(true);
      return;
    }
    setBusy(decision);
    setFailed(null);
    try {
      await postAdminVerificationDecision(vendorId, {
        decision,
        reason: decision === "reject" ? trimmed : undefined,
      });
      setDone(decision);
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
    <div className="admin-market-vf" data-testid="admin-market-vf-decision">
      <p className="admin-market-vf__title">{t("mk.adm.vf_subject")}</p>
      <dl className="admin-market-vendor__list">
        <div>
          <dt>{t("mk.adm.vendor_name")}</dt>
          <dd>{detail.displayName}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_type")}</dt>
          <dd>{vendorTypeLabel(detail.vendorType)}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_trust")}</dt>
          <dd>{detail.trustLevel === "trusted" ? t("mk.adm.trust_trusted") : t("mk.adm.trust_new")}</dd>
        </div>
        <div>
          <dt>{t("mk.adm.vendor_verification")}</dt>
          <dd data-testid="admin-market-vf-state">{verificationStateLabel(detail.status)}</dd>
        </div>
        <div>
          <dt>{t("mk.vf.doc_type")}</dt>
          <dd>{docTypeLabel(detail.docType)}</dd>
        </div>
      </dl>
      {detail.documentUrl !== null ? (
        <div className="admin-market-vf__doc" data-testid="admin-market-vf-doc">
          <p className="admin-market-vf__doc-label">{t("mk.adm.vf_doc")}</p>
          {/* الوثيقة من الرابط الموقّع القصير تُجلب عند الفتح وحده (5 دقائق،
           * بلا تخزين وبلا سجل — أمر الخطوة 1 حرفياً). */}
          <img
            src={detail.documentUrl}
            alt={t("mk.vf.photo")}
            className="admin-market-vf__doc-image"
            data-testid="admin-market-vf-doc-image"
          />
        </div>
      ) : (
        <p className="admin-market-empty" data-testid="admin-market-vf-doc-missing">
          {t("mk.adm.empty")}
        </p>
      )}
      {failed !== null ? (
        <Notice tone="error" data-testid="admin-market-vf-error">
          {failed}
        </Notice>
      ) : null}
      <div className="admin-market-actions" data-testid="admin-market-vf-actions">
        <Button
          action="commit"
          disabled={busy !== null || done !== null}
          onClick={() => void decide("verify")}
          data-testid="admin-market-vf-verify"
        >
          {done === "verify" ? t("mk.adm.done") : t("mk.adm.vf_verify")}
        </Button>
        <Button
          action="secondary"
          disabled={busy !== null || done !== null}
          onClick={() => void decide("reject")}
          data-testid="admin-market-vf-reject"
        >
          {done === "reject" ? t("mk.adm.done") : t("mk.adm.vf_reject")}
        </Button>
      </div>
      <Field
        label={t("mk.adm.reason_label")}
        error={reasonError ? t("mk.adm.reason_required") : undefined}
        controlId="admin-market-vf-reason"
        className="admin-market-reason"
      >
        <textarea
          id="admin-market-vf-reason"
          className="admin-market-reason__input"
          rows={2}
          value={reason}
          onChange={event => {
            setReason(event.target.value);
            setReasonError(false);
          }}
          data-testid="admin-market-vf-reason-input"
        />
      </Field>
    </div>
  );
}

/** تبويب التوثيق — القائمة قيد المراجعة أولاً داخل تخطيط D-010. */
export function AdminMarketVerificationTab() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [rows, setRows] = useState<AdminVerificationRow[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminVerification()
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
    <div className="admin-market-vf-list" data-testid="admin-market-verification">
      <AdminQueueLayout
        testIdPrefix="admin-market-vf"
        onDecisionMade={() => setReloadKey(key => key + 1)}
        details={(vendorId, onDecided) => (
          <AdminVerificationDecision vendorId={vendorId} onDecided={onDecided} />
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
              <p className="admin-market-empty" data-testid="admin-market-vf-empty">
                {t("mk.adm.empty")}
              </p>
            ) : null}
            {phase === "ready"
              ? rows.map(row => (
                  <VerificationRow
                    key={row.vendorId}
                    row={row}
                    selected={selectedId === row.vendorId}
                    onOpen={() => open(row.vendorId)}
                  />
                ))
              : null}
          </div>
        )}
      />
    </div>
  );
}
