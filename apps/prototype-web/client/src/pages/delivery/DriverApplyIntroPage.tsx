/**
 * D-01 «قدّم كسائق» (خطة التسليم 3أ — المواصفة §9/D-01): يشرح ما يلزم
 * قبل البدء (الوثائق والصورة والسيارة) ثم يبدأ. مع مسودة قائمة يصبح
 * «أكمل تقديمك» مع الخطوة التي وصلها ورقم السائق.
 *
 * الحالات العامة 0.7: التحميل بلا وميض قصير، والخطأ بحالة إعادة محاولة
 * (القراءة واحدة للدولة — نفس نمط صفحات 2أ).
 */
import { useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { fetchDeliveryDriverState } from "@/application/delivery";

const STEP_TITLES = [
  "d02.s1.title",
  "d02.s2.title",
  "d02.s3.title",
  "d02.s4.title",
  "d02.s5.title",
  "d02.s6.title",
  "d02.s7.title",
  "d02.s8.title",
] as const;

function stepTitleKey(step: number): (typeof STEP_TITLES)[number] {
  return STEP_TITLES[step - 1] ?? "d02.s1.title";
}

export function DriverApplyIntroPage() {
  const [, navigate] = useLocation();
  const [state, setState] = useState<"loading" | "error" | "ready" | "resumed">("loading");
  const [reached, setReached] = useState(0);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(view => {
        if (cancelled) return;
        if (view.application === null) {
          setState("ready");
        } else if (view.application.status === "draft") {
          setReached(view.application.reachedStep || 1);
          setState("resumed");
        } else if (view.application.status === "rejected") {
          // مرفوض: D-03 يعرض السبب وزر «صحّح وأعد التقديم» — لا الدخول المباشر.
          setStatus(view.application.status);
          setState("ready");
        } else {
          // قيد المراجعة/موقوف/مقبول: D-03/D-04 هي وجهته.
          setStatus(view.application.status);
          setState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (state === "loading") {
    return <DeliveryLoadingState />;
  }
  if (state === "error") {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const underReview =
    status === "submitted" ||
    status === "under_review" ||
    status === "suspended_new" ||
    status === "approved";
  const items = [
    t("d01.item_photo"),
    t("d01.item_id"),
    t("d01.item_license"),
    t("d01.item_vehicle_license"),
    t("d01.item_plate"),
  ];

  return (
    <section className="micro-dl-page" data-testid="d01-apply-intro" aria-labelledby="d01-title">
      <h1 id="d01-title" className="micro-dl-page-title">
        {state === "resumed" ? t("d01.resume_title") : t("d01.title")}
      </h1>
      {state === "resumed" ? (
        <p className="micro-dl-body" data-testid="d01-resume-step">
          {tf("d01.resume_step", { N: reached, الخطوة: t(stepTitleKey(reached)) })}
        </p>
      ) : (
        <div className="micro-dl-stack">
          <p className="micro-dl-body">{t("d01.line1")}</p>
          <p className="micro-dl-body">{t("d01.line2")}</p>
          <p className="micro-dl-body">{t("d01.line3")}</p>
        </div>
      )}
      {state === "resumed" ? null : (
        <div className="micro-dl-stack">
          <h2 className="micro-dl-section-title">{t("d01.prepare")}</h2>
          <ul className="micro-dl-plain-list">
            {items.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="micro-dl-caption">{t("d01.time")}</p>
      {underReview ? (
        <Button block onClick={() => navigate("/v2/driver/status")} data-testid="d01-go-status">
          {t("d03.under_review_title")}
        </Button>
      ) : (
        <Button
          block
          onClick={() =>
            navigate(state === "resumed" ? `/v2/driver/apply/${reached || 1}` : "/v2/driver/apply/1")
          }
          data-testid="d01-start"
        >
          {state === "resumed" ? t("d01.resume") : t("d01.start")}
        </Button>
      )}
    </section>
  );
}

export default DriverApplyIntroPage;
