/**
 * د5 (أمر phase3-general — 27/12/2026): خدمة تفضيلات إشعارات الهاتف.
 * الأنواع الأربعة تُخزَّن خادمياً؛ الواجهة تعرض منها اليوم ما يُرسل إلى
 * الهاتف فعلاً (السوق حصراً — لا مفتاح لنوع لا يُرسل شيئاً بعد).
 */
import { apiFetch } from "./apiClient";

export type PreferenceCategory = "orders" | "finance" | "delivery" | "market";

export interface NotificationPreference {
  category: PreferenceCategory;
  pushEnabled: boolean;
}

export async function fetchNotificationPreferences(): Promise<NotificationPreference[]> {
  const body = await apiFetch<{ preferences: NotificationPreference[] }>(
    "/api/notification-preferences",
  );
  return body.preferences;
}

export async function saveNotificationPreference(
  category: PreferenceCategory,
  pushEnabled: boolean,
): Promise<void> {
  await apiFetch("/api/notification-preferences", {
    method: "POST",
    body: JSON.stringify({ category, pushEnabled }),
  });
}
