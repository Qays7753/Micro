/**
 * A-07 «إيقاف سائق» (خطة التسليم 3أ — المواصفة §10/A-07): صفحة فحص قبل
 * الإيقاف — «الغرض معه» (تستمر ويصل أصحابها إشعار)، و«مبالغ لديه»،
 * و«ستُلغى» ({N} حجوزات مؤكدة لم يستلم غرضها و{M} طلبات لم يُرد
 * عليها — يصل أصحابها إشعار ومعه «احجز الطلب نفسه»؛ الإلغاء لا
 * يُحتسب على أحد)، والسبب الإلزامي الذي يصل إلى السائق، ثم «أوقف
 * السائق» بخطوة تأكيد ثانية.
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { fetchSuspendImpact, suspendDeliveryDriver, type SuspendImpactDto } from "@/application/delivery";

export function AdminSuspendDriverPage() {
  const params = useParams<{ id?: string }>();
  const driverProfileId = params.id ?? "";
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [impact, setImpact] = useState<SuspendImpactDto | null>(null);
  const [driverName, setDriverName] = useState("");
  const [reason, setReason] = useState("");
  const [confirmSheet, setConfirmSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [impactResult, logResult] = await Promise.all([
          fetchSuspendImpact(driverProfileId),
          import("@/application/delivery").then(module => module.fetchDeliveryDriverLog(driverProfileId)),
        ]);
        if (cancelled) return;
        setImpact(impactResult);
        setDriverName(logResult.displayName);
        setPhase("ready");
      } catch {
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [driverProfileId]);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error" || impact === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const suspend = async () => {
    setBusy(true);
    setError(null);
    try {
      await suspendDeliveryDriver(driverProfileId, reason.trim());
      navigate(`/admin/delivery/drivers/${driverProfileId}`);
    } catch {
      setError(t("verr.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-page" data-testid="a07-suspend">
      <h1 className="micro-dl-page-title">{tf("a07.title", { الاسم: driverName })}</h1>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {impact.withDriverBookings > 0 ? (
        <section className="micro-dl-section">
          <h2 className="micro-dl-section-title">
            {t("a07.with_him")} ({impact.withDriverBookings})
          </h2>
          <p className="micro-dl-body">{t("a07.continue_body")}</p>
        </section>
      ) : null}
      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("a07.money_section")}</h2>
        <p className="micro-dl-body">{t("a06.no_money")}</p>
      </section>
      <section className="micro-dl-section">
        <h2 className="micro-dl-section-title">{t("a07.will_cancel")}</h2>
        <p className="micro-dl-body">
          {impact.confirmedToCancel} + {impact.awaitingToCancel}
        </p>
        <p className="micro-dl-caption">{t("a07.will_cancel_body")}</p>
      </section>
      <label className="micro-dl-field">
        <span>{t("a07.reason")}</span>
        <textarea
          value={reason}
          onChange={event => setReason(event.target.value)}
          maxLength={300}
          data-testid="a07-reason"
        />
      </label>
      <Button
        action="destructive"
        block
        disabled={reason.trim().length < 3}
        onClick={() => setConfirmSheet(true)}
        data-testid="a07-open-confirm"
      >
        {t("a07.button")}
      </Button>

      {confirmSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="a07-confirm-sheet">
          <p className="micro-dl-body">
            {tf("a07.confirm", { الاسم: driverName, N: impact.confirmedToCancel + impact.awaitingToCancel })}
          </p>
          <Button
            action="destructive"
            block
            loading={busy}
            onClick={() => void suspend()}
            data-testid="a07-confirm"
          >
            {t("a07.confirm_button")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default AdminSuspendDriverPage;
