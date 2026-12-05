/**
 * خدمة ديليفري v2 (خطة التسليم الجزء 2أ): باب API واحد لكل ما تستهلكه
 * أسطح ديليفري v2 من الواجهة — حالة المفتاح والإعدادات، والمشروعات
 * الموحدة، وصندوق الإشعارات (قراءة/تعليم مقروء)، وإشعار التجربة (G-05).
 *
 * عقد الاستخدام (نمط باب الشبكة نفسه): لا كتابة في أي تخزين محلي؛ كل
 * القراءات والكتابات تمر بالخادم حصرًا عبر apiFetch؛ الأخطاء تعاد ApiError
 * موحدًا بلا استثناءات خام؛ مفتاح الميزة `delivery_v2` مغلق حتى 4ج —
 * الخادم يفشل مغلقًا (503) على مسارات الأعمال، والواجهة تعرض الحالة
 * الصادقة ولا تدّعي تفعيلًا.
 */
import { ApiError, apiFetch, newIdempotencyKey } from "../network";

export interface DeliveryV2Settings {
  evidenceExpiryWarnDays: number;
  maxFareMinor: number;
  notifyNoReplyHours: number;
  notificationsRetentionDays: number;
}

export interface DeliveryV2State {
  enabled: boolean;
  settings: DeliveryV2Settings;
}

export interface DeliveryV2Project {
  id: string;
  name: string;
  ordinal: number;
  manageEnabled: boolean;
  createdAt: number;
}

export interface DeliveryNotification {
  id: number;
  type: string;
  targetPath: string;
  payload: Record<string, unknown> | null;
  readAt: number | null;
  createdAt: number;
}

/** حالة المفتاح والإعدادات — قراءة صادقة تعمل والمفتاح مغلق. */
export async function fetchDeliveryV2State(signal?: AbortSignal): Promise<DeliveryV2State> {
  return apiFetch<DeliveryV2State>("/api/delivery-v2/state", { signal });
}

/** مشروعات المتصل الموحدة (0 حتى 2). */
export async function fetchDeliveryV2Projects(signal?: AbortSignal): Promise<DeliveryV2Project[]> {
  const body = await apiFetch<{ projects: DeliveryV2Project[] }>("/api/delivery-v2/projects", {
    signal,
  });
  return body.projects;
}

/** إنشاء المشروع التالي للمتصل (الخادم يرفض الثالث). */
export async function createDeliveryV2Project(name: string): Promise<DeliveryV2Project> {
  const body = await apiFetch<{ project: DeliveryV2Project }>(
    "/api/delivery-v2/projects",
    { method: "POST", body: JSON.stringify({ name }) },
    { idempotencyKey: newIdempotencyKey() },
  );
  return body.project;
}

/** صندوق إشعارات المتصل (محدود بالخادم). */
export async function fetchDeliveryNotifications(signal?: AbortSignal): Promise<DeliveryNotification[]> {
  const body = await apiFetch<{ notifications: DeliveryNotification[] }>("/api/notifications", {
    signal,
  });
  return body.notifications;
}

/** تعليم إشعارات مقروءة (ids محدودة). */
export async function markDeliveryNotificationsRead(ids: number[]): Promise<void> {
  await apiFetch(
    "/api/notifications/read",
    { method: "POST", body: JSON.stringify({ ids }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** نتيجة إشعار التجربة (G-05): الحالة الصادقة لمحاولة Push. */
export interface TestNotificationResult {
  pushStatus: "skipped_not_configured" | "no_subscription" | "sent";
}

/** إرسال إشعار التجربة إلى المتصل نفسه (G-05). */
export async function sendDeliveryTestNotification(): Promise<TestNotificationResult> {
  const body = await apiFetch<{ push: { status: TestNotificationResult["pushStatus"] } }>(
    "/api/delivery-v2/notifications/test",
    { method: "POST", body: JSON.stringify({}) },
    { idempotencyKey: newIdempotencyKey() },
  );
  return { pushStatus: body.push.status };
}

/** ما زال الخادم يرفض بابه؟ (رسالة إعادة المحاولة الصادقة). */
export function isDeliveryV2Closed(error: unknown): boolean {
  return error instanceof ApiError && error.code === "delivery_v2_disabled";
}
