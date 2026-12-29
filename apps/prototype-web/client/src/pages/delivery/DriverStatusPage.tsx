/**
 * D-03 «حالة التقديم» (خطة التسليم 3أ — المواصفة §9/D-03): صفحة واحدة
 * تتغير بحسب الحالة — قيد المراجعة (رأس + رقم السائق + «اعرض ما أرسلت»
 * يفتح ملخص D-02.8 للقراءة)، ومرفوض (السبب داخل بئر + «صحّح وأعد
 * التقديم» يفتح D-02 معبّأ)، وموقوف (السبب + «سجلّي» للقراءة).
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { fetchDeliveryDriverState, type DriverStateView } from "@/application/delivery";

export function DriverStatusPage() {
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [view, setView] = useState<DriverStateView | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(result => {
        if (!cancelled) {
          setView(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (phase === "loading") {
    return <DeliveryLoadingState />;
  }
  if (phase === "error" || view === null) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const application = view.application;
  if (application === null || application.status === "draft") {
    return (
      <section className="micro-dl-page" data-testid="d03-status">
        <EmptyState
          title={t("d01.title")}
          action={
            <Button block onClick={() => navigate("/v2/driver/apply")}>
              {t("d01.start")}
            </Button>
          }
        />
      </section>
    );
  }

  if (application.status === "rejected") {
    return (
      <section className="micro-dl-page" data-testid="d03-status" data-state="rejected">
        <h1 className="micro-dl-page-title">{t("d03.rejected_title")}</h1>
        <blockquote className="micro-dl-well" data-testid="d03-reject-reason">
          {application.rejectedReason ?? ""}
        </blockquote>
        <Button
          block
          onClick={() => {
            const first = application.fixSteps[0] ?? 1;
            navigate(`/v2/driver/apply/${first}`);
          }}
          data-testid="d03-fix-resend"
        >
          {t("d03.fix_and_resend")}
        </Button>
      </section>
    );
  }

  if (application.status === "suspended_new") {
    return (
      <section className="micro-dl-page" data-testid="d03-status" data-state="suspended">
        <h1 className="micro-dl-page-title">{t("d03.suspended_title")}</h1>
        <blockquote className="micro-dl-well" data-testid="d03-suspend-reason">
          {application.suspendedReason ?? ""}
        </blockquote>
        <p className="micro-dl-body">{t("d03.suspended_body")}</p>
        {/* ش5 (أمر مركز إشعارات واحد 29/12/2026): زر الإشعارات يفتح المركز
          * الواحد /notifications بدل رابط التوصيل القديم. */}
        <Button action="secondary" block onClick={() => navigate("/notifications")}>
          {t("d03.my_log")}
        </Button>
      </section>
    );
  }

  if (application.status === "approved") {
    return (
      <section className="micro-dl-page" data-testid="d03-status" data-state="approved">
        <h1 className="micro-dl-page-title">{t("d04.title")}</h1>
        <p className="micro-dl-body">{tf("d03.your_no", { الرقم: application.driverNo ?? 0 })}</p>
        <Button block onClick={() => navigate("/v2/driver/profile")}>
          {t("d13.accepted")}
        </Button>
      </section>
    );
  }

  return (
    <section className="micro-dl-page" data-testid="d03-status" data-state="under_review">
      <h1 className="micro-dl-page-title">{t("d03.under_review_title")}</h1>
      <p className="micro-dl-body">{tf("d03.under_review_body", { الهاتف: view.profile.phone ?? "" })}</p>
      <Notice tone="info">{tf("d03.your_no", { الرقم: application.driverNo ?? 0 })}</Notice>
      <Button
        action="secondary"
        block
        onClick={() => navigate("/v2/driver/apply/8")}
        data-testid="d03-show-sent"
      >
        {t("d03.show_sent")}
      </Button>
    </section>
  );
}

export default DriverStatusPage;
