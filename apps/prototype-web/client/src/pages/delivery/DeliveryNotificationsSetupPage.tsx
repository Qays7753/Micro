/**
 * G-05 — فعّل الإشعارات وجرّبها (خطة التسليم 2أ بند 6، المواصفة §6/G-05):
 * لا يبدأ السائق العمل بلا إشعارات تعمل — الخطوة 1 تطلب إذن المتصفح وتسجل
 * اشتراك هذا الجهاز إن وُجد (نمط قسم التنبيهات نفسه)، والخطوة 2 ترسل
 * إشعار التجربة ثم تسأل «هل وصلك الإشعار؟» بعد 5 ثوانٍ.
 *
 * حالات صادقة بلا ادعاء (0.7): Web Push أفضل جهد — إشعار التجربة يُسجَّل
 * في صندوق G-03 دائمًا حتى لو لم يُرسل Push أصلاً؛ حالة الإرسال تُعرض
 * كما هي (skipped_not_configured تعني أن المزود غير مهيأ بعد — خطوة
 * إعداد خارج المستودع)، و«نعم، وصل» يذهب إلى الطلبات (D-05 يُبنى في 3أ —
 * الرابط يُكمل حينها)، و«لا، لم يصل» يعرض الخطوات بحسب الهاتف.
 *
 * iPhone: الخطوات المرقمة الثلاث تُعرض على iOS حين التطبيق ليس مضافًا
 * إلى الشاشة الرئيسية (PWA) — Web Push على iPhone يتطلب ذلك (خطة §3.4).
 */
import { useEffect, useMemo, useState } from "react";
import { ApiError, registerPushSubscription } from "@/application/network";
import { sendDeliveryTestNotification } from "@/application/delivery";
import { t } from "@/application/delivery/strings";
import { Button, Notice } from "@/components/primitives";

type Step = "enable" | "denied" | "trial" | "sent";
type DeviceKind = "ios-pwa-missing" | "android" | "desktop";

interface BrowserPushSubscription {
  endpoint: string;
  toJSON?: () => { endpoint?: string; keys?: Record<string, string> };
}

function detectDevice(): DeviceKind {
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const standalone =
    typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches;
  if (isIos && !standalone) return "ios-pwa-missing";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function DeliveryNotificationsSetupPage() {
  const [step, setStep] = useState<Step>("enable");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [device] = useState<DeviceKind>(detectDevice);

  useEffect(() => {
    const notification = (globalThis as { Notification?: typeof Notification }).Notification;
    if (notification !== undefined && notification.permission === "granted") {
      setStep("trial");
    }
  }, []);

  async function enable(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const notification = (globalThis as { Notification?: typeof Notification }).Notification;
      if (notification === undefined) {
        setError(t("g05.denied.body"));
        return;
      }
      const permission = await notification.requestPermission();
      if (permission !== "granted") {
        setStep("denied");
        return;
      }
      // اشتراك حقيقي يُسجَّل عند وجوده — لا اختراع اشتراك (نمط G09 نفسه).
      const serviceWorker = (globalThis as { serviceWorker?: ServiceWorkerContainer }).serviceWorker;
      const registration = (await serviceWorker?.getRegistration?.()) ?? undefined;
      const existing = (await registration?.pushManager?.getSubscription?.()) as
        BrowserPushSubscription | undefined;
      if (existing !== undefined && typeof existing.endpoint === "string") {
        const json = existing.toJSON?.();
        await registerPushSubscription({
          endpoint: existing.endpoint,
          keys: json?.keys ?? {},
        });
      }
      setStep("trial");
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t("g05.denied.body"));
    } finally {
      setBusy(false);
    }
  }

  async function sendTrial(): Promise<void> {
    setBusy(true);
    setError(null);
    setPushNote(null);
    try {
      const result = await sendDeliveryTestNotification();
      // الحالة الصادقة: الإرسال خارج التطبيق أفضل جهد — الصندوق هو الحكم.
      if (result.pushStatus === "skipped_not_configured") {
        setPushNote(t("g05.step2.title"));
      }
      setStep("sent");
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t("v2.error.title"));
    } finally {
      setBusy(false);
    }
  }

  const iosSteps = useMemo(() => [t("g05.ios.1"), t("g05.ios.2"), t("g05.ios.3")], []);

  return (
    <div className="micro-notification-setup" data-testid="notification-setup">
      {step === "enable" || step === "denied" ? (
        <>
          <h1>{t("g05.step1.title")}</h1>
          <p>{t("g05.step1.body")}</p>
          {device === "ios-pwa-missing" ? (
            <ol className="micro-ios-steps" data-testid="ios-steps">
              {iosSteps.map(text => (
                <li key={text}>{text}</li>
              ))}
            </ol>
          ) : null}
          {step === "denied" ? (
            <Notice tone="error" role="alert">
              {t("g05.denied.body")}
            </Notice>
          ) : null}
          <Button onClick={() => void enable()} loading={busy} data-testid="notification-enable">
            {t("g05.step1.action")}
          </Button>
          <Button action="ghost" onClick={() => setStep("trial")}>
            {t("g05.step1.later")}
          </Button>
        </>
      ) : step === "trial" ? (
        <>
          <h1>{t("g05.step2.title")}</h1>
          <Button onClick={() => void sendTrial()} loading={busy} data-testid="notification-send-trial">
            {t("g05.step2.action")}
          </Button>
        </>
      ) : (
        <>
          <h1>{t("g05.step2.title")}</h1>
          {pushNote !== null ? <p>{pushNote}</p> : null}
          <p>{t("g05.step2.question")}</p>
          <div className="micro-setup-answers">
            <Button action="commit" data-testid="trial-arrived">
              {t("g05.step2.yes")}
            </Button>
            <Button action="outline" data-testid="trial-missed">
              {t("g05.step2.no")}
            </Button>
          </div>
          <Button action="ghost" onClick={() => void sendTrial()} data-testid="trial-retry">
            {t("g05.step2.retry")}
          </Button>
        </>
      )}
      {error !== null ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}

export default DeliveryNotificationsSetupPage;
