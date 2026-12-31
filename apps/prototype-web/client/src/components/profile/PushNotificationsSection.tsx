/**
 * Post-Group 6 Wave 3 (قرار المالك النهائي د-6 2026-11-21 — G09): قسم
 * «التنبيهات» داخل ملف الحساب — Web Push أفضل جهد: محاولة إرسال لا ضمان
 * وصول أبدًا. يطلب إذن المتصفح ويسجّل اشتراك هذا الجهاز على الخادم، ويعرض
 * شرح الآيفون (إضافة التطبيق للشاشة الرئيسية)، وحالات الرفض/عدم التوفر
 * صادقة بلا ادعاء. لا SMS أبدًا (قرار المالك أ-5).
 */
import { BellRing } from "lucide-react";
import { useState } from "react";
import {
  ApiError,
  fetchPushConfig,
  registerPushSubscription,
  subscribeDeviceForPush,
} from "@/application/network";
import { Button, Notice } from "@/components/primitives";

type PermissionState = "unknown" | "denied" | "unavailable" | "permission-granted" | "registered";

export function PushNotificationsSection() {
  const [state, setState] = useState<PermissionState>("unknown");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enable(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const notification = (globalThis as { Notification?: typeof Notification }).Notification;
      if (notification === undefined) {
        setState("unavailable");
        return;
      }
      const permission = await notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "unavailable");
        return;
      }
      // المفتاح العام من الخادم (المهمة 4): إن لم يكن VAPID مهيأ بعد تبقى
      // الحالة الصادقة «منح الإذن» والإشعار داخل التطبيق هو الأساس. وإن
      // كان مهيأ فيُنشأ اشتراك فعلي بمفتاح التطبيق ثم يُسجَّل خادميًا — لا
      // اختراع اشتراك أبدًا.
      const config = await fetchPushConfig();
      if (!config.configured || config.publicKey === null) {
        setState("permission-granted");
        return;
      }
      const subscription = await subscribeDeviceForPush(config.publicKey);
      if (subscription === null) {
        setState("permission-granted");
        return;
      }
      await registerPushSubscription(subscription);
      setState("registered");
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "تعذر تسجيل التنبيهات على هذا الجهاز — أعد المحاولة.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="micro-profile-section" data-testid="push-notifications-section">
      <h3>
        <BellRing aria-hidden="true" /> التنبيهات
      </h3>
      <p>
        قد يتأخر وصول إشعارات الهاتف أو يتعذّر أحياناً. تجد جميع التنبيهات دائماً داخل التطبيق. لا نرسل رسائل
        SMS.
      </p>
      {state === "permission-granted" ? (
        <Notice tone="info" data-testid="push-permission-granted">
          تم السماح بالإشعارات على هذا الجهاز، لكن إرسالها إلى الهاتف غير متاح حالياً. ستجد التنبيهات داخل
          التطبيق.
        </Notice>
      ) : null}
      {state === "registered" ? (
        <Notice tone="info" data-testid="push-registered">
          إشعارات هذا الجهاز مفعّلة. وتبقى جميع التنبيهات محفوظة داخل التطبيق.
        </Notice>
      ) : null}
      {state === "denied" ? (
        <Notice tone="error" data-testid="push-denied">
          الإشعارات غير مسموحة في المتصفح. يمكنك السماح بها من إعدادات الموقع. وستجد التنبيهات داخل التطبيق.
        </Notice>
      ) : null}
      {state === "unavailable" ? (
        <Notice tone="neutral" data-testid="push-unavailable">
          هذا المتصفح لا يدعم الإشعارات. ستجد التنبيهات داخل التطبيق.
        </Notice>
      ) : null}
      <Notice tone="neutral">
        على iPhone، أضف التطبيق إلى الشاشة الرئيسية من زر المشاركة في Safari لتصلك الإشعارات.
      </Notice>
      {state !== "registered" ? (
        <Button action="secondary" loading={busy} onClick={() => void enable()}>
          فعّل تنبيهات هذا الجهاز
        </Button>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}
