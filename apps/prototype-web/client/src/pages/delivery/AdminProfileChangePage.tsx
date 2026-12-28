/**
 * A-04 «مراجعة تعديل ملف» (خطة التسليم 3أ — المواصفة §10/A-04): «قبل»
 * و«بعد» متجاوران لكل حقل تغيّر، ورابط «اعرض سجل السائق» (A-06)، و
 * «اقبل التعديل» (القيم الجديدة تُطبَّق فورًا) أو «ارفض» بسبب إلزامي
 * يصل إلى السائق.
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useParams } from "wouter";
import { ApiError } from "@/application/network";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import {
  acceptDeliveryProfileChange,
  fetchDeliveryProfileChange,
  rejectDeliveryProfileChange,
  type AdminChangeDetail,
} from "@/application/delivery";

const FIELD_LABELS: Record<string, () => string> = {
  displayName: () => t("d13.name"),
  phone: () => t("d13.phone"),
  photoMediaId: () => t("d02.s1.photo_label"),
  vehicleType: () => t("d13.vehicle_type"),
  plateNo: () => t("d13.plate"),
  evidence: () => t("a03.documents_section"),
};

export function AdminProfileChangePage({
  id: idProp,
  embedded = false,
  onDecided,
  onStale,
}: {
  /** وضع التضمين (أ.3/الخطوة 4): المعرّف كخاصية من «بانتظارك» بدل المسار. */
  id?: string;
  embedded?: boolean;
  /** بعد قرار: تُحدّث قائمة «بانتظارك» (وعلى الهاتف يعود إليها). */
  onDecided?: () => void;
  /** قرار على عنصر لم يعد ينتظر (409): رسالة الصدق وتحديث القائمة (أ.5). */
  onStale?: () => void;
} = {}) {
  const params = useParams<{ id?: string }>();
  const changeId = idProp ?? params.id ?? "";
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [detail, setDetail] = useState<AdminChangeDetail | null>(null);
  const [rejectSheet, setRejectSheet] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryProfileChange(changeId)
      .then(result => {
        if (!cancelled) {
          setDetail(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [changeId]);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error" || detail === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await acceptDeliveryProfileChange(changeId, []);
      /* لوحة الإدارة (أ.3/الخطوة 4): الوضع المضمّن لا ينتقل خارج الشاشة. */
      if (embedded) onDecided?.();
      else navigate("/admin/delivery/requests?filter=edits");
    } catch (cause) {
      if (embedded && cause instanceof ApiError && cause.status === 409) onStale?.();
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (reason.trim().length < 3) {
      setError(t("verr.generic"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rejectDeliveryProfileChange(changeId, reason.trim());
      if (embedded) onDecided?.();
      else navigate("/admin/delivery/requests?filter=edits");
    } catch (cause) {
      if (embedded && cause instanceof ApiError && cause.status === 409) onStale?.();
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a04-change">
      <h1 className="micro-dl-page-title">{detail.displayName ?? ""}</h1>
      <p className="micro-dl-caption">{tf("adm.driver_no", { الرقم: detail.driverNo ?? 0 })}</p>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {Object.entries(detail.fields).map(([field, values]) => (
        <div key={field} className="micro-dl-diff" data-testid={`a04-field-${field}`}>
          <span className="micro-dl-body-strong">{(FIELD_LABELS[field] ?? (() => field))()}</span>
          <span className="micro-dl-caption">
            {t("a04.before")}: {String(values.before ?? "—")}
          </span>
          <span className="micro-dl-body">
            {t("a04.after")}: {String(values.after ?? "—")}
          </span>
        </div>
      ))}
      <button
        type="button"
        className="micro-dl-link"
        onClick={() => navigate(`/admin/delivery/drivers/${detail.driverProfileId}`)}
        data-testid="a04-driver-log"
      >
        {t("a04.driver_log")}
      </button>
      <div className="micro-dl-actionbar">
        <Button action="secondary" block onClick={() => setRejectSheet(true)} data-testid="a04-reject-open">
          {t("a04.reject")}
        </Button>
        <Button block loading={busy} onClick={() => void accept()} data-testid="a04-accept">
          {t("a04.accept")}
        </Button>
      </div>

      {rejectSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a04-reject-sheet">
          <h2 className="micro-dl-section-title">{t("a03.reject_title")}</h2>
          <label className="micro-dl-field">
            <textarea
              value={reason}
              onChange={event => setReason(event.target.value)}
              maxLength={300}
              data-testid="a04-reject-reason"
            />
            <span className="micro-dl-caption">{t("a03.reject_reason_hint")}</span>
          </label>
          <Button
            action="destructive"
            block
            loading={busy}
            onClick={() => void reject()}
            data-testid="a04-reject-send"
          >
            {t("a04.reject")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default AdminProfileChangePage;
