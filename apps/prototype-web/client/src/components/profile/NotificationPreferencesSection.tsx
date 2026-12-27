/**
 * د5 (أمر phase3-general — 27/12/2026): تفضيلات إشعارات الهاتف — بجانب
 * قسم تسجيل الجهاز (PushNotificationsSection). الأنواع الأربعة تُخزَّن
 * خادمياً؛ المعروض اليوم ما يُرسل إلى الهاتف فعلاً: السوق وحدها (الطلبات
 * والمالية بلا إشعار هاتف بعد، والتوصيل داخل التطبيق — لا مفتاح لنوع لا
 * يُرسل شيئاً بعد). التفضيل للحساب لا للجهاز (نفسه على جهاز ثانٍ)، وصندوق
 * التطبيق يسجّل دائماً بلا مساس.
 */
import { useEffect, useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t } from "@/application/profile/strings";
import {
  fetchNotificationPreferences,
  saveNotificationPreference,
  type NotificationPreference,
} from "@/application/network";

export function NotificationPreferencesSection() {
  const [preferences, setPreferences] = useState<NotificationPreference[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void fetchNotificationPreferences()
      .then(setPreferences)
      .catch(() => setPreferences(null));
  }, []);

  const market = preferences?.find(p => p.category === "market") ?? null;

  async function toggle(next: boolean) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await saveNotificationPreference("market", next);
      setPreferences(
        (preferences ?? []).map(p => (p.category === "market" ? { ...p, pushEnabled: next } : p)),
      );
      setNotice(
        next
          ? "إشعارات السوق إلى الهاتف مفعّلة."
          : "إطفاء السوق: لا يصل إشعار سوق إلى هاتفك، ويبقى ظاهراً في صندوق التنبيهات.",
      );
    } catch (apiError) {
      const message =
        apiError instanceof Error && /driver_delivery_push_required|إشعارات التوصيل/.test(apiError.message)
          ? apiError.message
          : "تعذّر حفظ التفضيل الآن — تحقق من اتصالك وأعد المحاولة.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="micro-profile-account"
      aria-label={t("pf.notification_prefs.title")}
      data-testid="notification-preferences"
    >
      <h2>{t("pf.notification_prefs.title")}</h2>
      <p className="micro-profile-future-note">{t("pf.notification_prefs.note")}</p>
      {market !== null ? (
        <div className="micro-profile-photo" data-testid="notification-preference-market">
          <span>إشعارات السوق إلى الهاتف</span>
          <div className="micro-form-actions">
            <Button
              action={market.pushEnabled ? "secondary" : "create"}
              disabled={busy}
              onClick={() => void toggle(!market.pushEnabled)}
            >
              {market.pushEnabled
                ? t("pf.notification_prefs.market_off")
                : t("pf.notification_prefs.market_on")}
            </Button>
          </div>
        </div>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {notice !== null ? (
        <p className="micro-save-note" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
