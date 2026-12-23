/**
 * D-04 «مرحباً بك» (خطة التسليم 3أ — المواصفة §9/D-04): أول فتح بعد
 * القبول — الرقم Metric، وقائمة مهام تُحدَّد وحدها عند الإنجاز: تفعيل
 * الإشعارات وجرّبها (إلزامية قبل المتابعة — تفتح G-05)، و«شارك ملفك»
 * (قائمة المشاركة في الهاتف)، و«أضف خطاً ثابتاً» (إن لم يكن لديه —
 * يفتح D-15). ثم «اذهب إلى الطلبات».
 *
 * المشاركة (13.3) — 6.2 من أمر ما قبل الإطلاق (SYS-91): مشاركة الجهاز
 * لرابط الملف العام ‎/d/{الرقم} مع نسخ احتياطي (shareDriverProfile)؛ الإنجاز
 * فقط بعد نجاح مؤكد (shared/copied)، وAbortError إلغاء لا إنجاز.
 */
import { useCallback, useEffect, useState } from "react";
import { LoadingState } from "@/components/primitives";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { shareDriverProfile } from "@/application/delivery";
import { fetchDeliveryDriverState, type DriverStateView } from "@/application/delivery";

/** زيارة G-05 في هذه الجلسة (بالتفعيل أو بـ«لاحقاً») تُنجز المهمة. */
let notificationsVisited = false;

export function DriverWelcomePage() {
  const [routePath, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [view, setView] = useState<DriverStateView | null>(null);
  const [notificationsDone, setNotificationsDone] = useState(false);
  const [shareDone, setShareDone] = useState(false);
  const [routeDone, setRouteDone] = useState(false);

  useEffect(() => {
    // العودة من G-05 (بالتفعيل أو بـ«لاحقاً») تُنجز مهمة الإشعارات —
    // الزر يظل معطلًا حتىها (المواصفة: إلزامية قبل المتابعة).
    if (routePath === "/v2/driver/welcome" && notificationsVisited) {
      setNotificationsDone(true);
    }
  }, [routePath]);

  /* 6.6 (SYS-47): إعادة القراءة المشتركة — بلا location.reload(): زر
   * «أعد المحاولة» يعيد القراءة وحده فتبقى الحالة في الذاكرة كما هي. */
  const load = useCallback(() => {
    setPhase("loading");
    fetchDeliveryDriverState()
      .then(result => {
        setView(result);
        setRouteDone(result.routes.length > 0);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markNotificationsVisited = () => {
    notificationsVisited = true;
    navigate("/v2/notifications/setup");
  };

  /* 6.6 (SYS-46): مكوّن التحميل الواحد — role=status ونص ظاهر (كان null). */
  if (phase === "loading") return <LoadingState label={t("v2.loading")} data-testid="v2-welcome-loading" />;
  if (
    phase === "error" ||
    view === null ||
    view.application === null ||
    view.application.status !== "approved"
  ) {
    return (
      <EmptyState
        title={t("v2.error.title")}
        action={<Button onClick={load}>{t("v2.error.action")}</Button>}
      />
    );
  }

  const driverNo = view.application.driverNo ?? 0;
  const canContinue = notificationsDone;

  const tasks = [
    {
      key: "notifications",
      label: t("d04.task_notifications"),
      done: notificationsDone,
      action: markNotificationsVisited,
    },
    {
      key: "share",
      label: t("d04.task_share"),
      done: shareDone,
      /* 6.2 (SYS-91): الإنجاز بعد نجاح مؤكد فقط — مشاركة الجهاز أو النسخ
       * الاحتياطي للرابط العام؛ الإلغاء (AbortError) والفشل لا ينجزان. */
      action: () => {
        void shareDriverProfile({ driverNo, title: t("profile.share_sheet_title") }).then(outcome => {
          if (outcome === "shared" || outcome === "copied") setShareDone(true);
        });
      },
    },
    { key: "route", label: t("d04.task_route"), done: routeDone, action: () => navigate("/v2/driver/route") },
  ];

  return (
    <section className="micro-dl-page" data-testid="d04-welcome">
      <h1 className="micro-dl-page-title">{t("d04.title")}</h1>
      <p className="micro-dl-metric" data-testid="d04-driver-no">
        {String(driverNo)}
      </p>
      <ul className="micro-dl-plain-list">
        {tasks.map(task => (
          <li
            key={task.key}
            className="micro-dl-task"
            data-done={task.done ? "true" : "false"}
            data-testid={`d04-task-${task.key}`}
          >
            <input type="checkbox" checked={task.done} readOnly aria-label={task.label} />
            <button type="button" className="micro-dl-link" onClick={task.action} disabled={task.done}>
              {task.label}
            </button>
          </li>
        ))}
      </ul>
      <Button
        block
        disabled={!canContinue}
        onClick={() => navigate("/v2/driver/profile")}
        data-testid="d04-go"
      >
        {tf("d04.go", {})}
      </Button>
    </section>
  );
}

export default DriverWelcomePage;
