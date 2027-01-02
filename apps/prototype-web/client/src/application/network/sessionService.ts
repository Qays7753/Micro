/**
 * EX-D18 — خدمة جلسة الشبكة: دخول Google عبر هوية Micro، قراءة الجلسة
 * والقدرات (كلها محسوبة خادميًا — لا دور من العميل أبدًا)، والخروج.
 *
 * عقد الخصوصية: لا يُخزن أي رمز في العميل — الكوكي HttpOnly يحمله المتصفح
 * فقط؛ هذه الخدمة تقرأ الحالة وتوجه المتصفح لمسار الدخول الخادمي.
 */

import { ApiError, apiFetch } from "./apiClient";
import { inAppBrowserUserAgent, openInBrowserLinkFor, showOpenInBrowserNotice } from "./inAppBrowser.ts";

/** عضوية Workspace كما يحسبها الخادم (EX-D19) — عرض فقط، لا فرض صلاحيات من العميل. */
export interface NetworkWorkspace {
  id: string;
  displayName: string;
  role: string;
  capabilities: { market: boolean; delivery: boolean };
}

/** المفاتيح العامة من مركز التحكم (أمر 2/1/2027 — البند 3): تصل داخل رد
 * الجلسة للزائر والمسجل معاً. القرار للخادم؛ هنا عرض فقط. */
export interface NetworkSwitches {
  market: { enabled: boolean; message: string };
  delivery: { mode: "closed" | "testers" | "everyone"; enabled: boolean; message: string };
  ask: { enabled: boolean; message: string };
  signup: { enabled: boolean; message: string };
  maintenance: { enabled: boolean; message: string };
  /** رسالة المستخدمين النشطة الآن، أو null إن لا رسالة. */
  announcement: { text: string; startAt: number | null; endAt: number | null } | null;
}

export interface NetworkSession {
  authenticated: boolean;
  /** غائبه = خادم أقدم أو تعذرّت قراءته؛ كل قسم يبقى يعمل كما هو. */
  switches?: NetworkSwitches;
  identity?: { email: string; displayName: string };
  isAdmin?: boolean;
  /** M-06 (أمر 27/12/2026): المشروع الواحد — المشروع المشترك للحساب بدل
   * workspaces في الواجهة. null = لا مشروع بعد؛ غياب الحقل = تعذرت
   * قراءته خادمياً (rolesUnavailable يضم "project"). */
  project?: { id: string; name: string; manageReady: boolean } | null;
  workspaces?: NetworkWorkspace[];
  /** M-03 (المرحلة 1 — أمر 25/12/2026): قراءة الدور تعذّرت خادمياً — الحقل
   * المقابل غائب من الرد (غيابه هنا يعني «غير معروف»، وnull في الحقل نفسه
   * تعني «لا دور») — تُعرض «غير متاح الآن» بلا زر إضافة دور. */
  rolesUnavailable?: ("vendor" | "driver" | "workspaces" | "project")[];
  vendor?: { status: string; supplierProfileId: string } | null;
  driver?: {
    status: string;
    eligibleForNewWork: boolean;
    acceptingNew: boolean;
    evidenceValid: boolean;
    vehicleApproved: boolean;
  } | null;
}

/* أمر حدود الخطة المجانية (البند 5): طلبا الجلسة المتزامنان يندمجان في
 * واحد. عند الإقلاع يسأل الجلسةَ اثنان في اللحظة نفسها (مزوّد الجلسة
 * وحارس وضع القطع) فكانا يوقظان القاعدة مرتين بلا جديد. الدمج هنا ليس
 * تخزينًا مؤقتًا: يعيش فقط ما دام الطلب الأول في الطريق، وحين يجيب
 * الخادم يُنسى تمامًا — كل سؤال لاحق يسأل الخادم من جديد. الطلب بإشارة
 * إلغاء يبقى مستقلًا كما هو. */
let sessionInFlight: Promise<NetworkSession> | null = null;

export function fetchSession(signal?: AbortSignal): Promise<NetworkSession> {
  if (signal !== undefined) return apiFetch<NetworkSession>("/api/auth/session", { signal });
  if (sessionInFlight !== null) return sessionInFlight;
  const request = apiFetch<NetworkSession>("/api/auth/session", { signal: undefined }).finally(() => {
    sessionInFlight = null;
  });
  sessionInFlight = request;
  return request;
}

/** جلسة جهاز واحدة كما يحسبها الخادم — بيانات وصفية فقط، لا رمز أبدًا.
 * أمر ما قبل الإطلاق 4.6 (SYS-82): وصف الجهاز المختصر «متصفح · نظام» من
 * الخادم (بلا IP ولا UA خام) أو null للجلسات الأقدم من هذه الدفقة. */
export interface DeviceSession {
  id: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
  device: string | null;
}

/**
 * W1 (قرار المالك النهائي أ-7 / EX-D24 — G06): جلسات الأجهزة النشطة
 * للحساب — الدخول من أكثر من جهاز مسموح والصفحة تعرضها كلها.
 */
export async function fetchDeviceSessions(signal?: AbortSignal): Promise<DeviceSession[]> {
  const body = await apiFetch<{ sessions?: DeviceSession[] }>("/api/auth/sessions", { signal });
  /* W1 تحصين (Post-Group 6، 2026-11-21): استجابة غير متوقعة/مشوهة (وكيل عكسي،
   * صفحة خطأ تُفسَّر JSON…) لا يجوز أن تصل إلى العرض فتنهار صفحة الحساب كلها
   * (TypeError على undefined.sessions كان يفكك شجرة React بأكملها). الفشل
   * الصادق: حقل sessions غير المصفوفة يُرمى ApiError فيُظهر القسم حالته
   * الصادقة «تعذر القراءة + إعادة المحاولة» بدل الانهيار — لا نجاح كاذب. */
  if (!Array.isArray(body?.sessions)) {
    throw new ApiError(502, {
      code: "malformed_sessions_response",
      message: "تعذر قراءة جلسات الأجهزة الآن — أعد المحاولة.",
    });
  }
  return body.sessions;
}

/**
 * إعدادات Web Push العامة (المفتاح العام فقط — لا سر): يحتاجها المتصفح
 * ليُنشئ اشتراكًا بمفتاح التطبيق.
 */
export interface PushConfig {
  configured: boolean;
  publicKey: string | null;
}

/** قراءة إعدادات Web Push العامة (بلا جلسة؛ المفتاح العام ليس سرًا). */
export async function fetchPushConfig(signal?: AbortSignal): Promise<PushConfig> {
  return apiFetch<PushConfig>("/api/auth/push-config", { signal });
}

/** base64url → bytes (مفتاح التطبيق في PushManager.subscribe). */
export function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

/**
 * إنشاء اشتراك هذا الجهاز فعليًا بمفتاح VAPID العام (أو إعادة استخدام
 * الاشتراك القائم) — ثم يُسجَّل الخادم. يعيد null حين لا يدعم المتصفح
 * PushManager أو لم يُمنح الإذن بعد؛ لا يُخترع اشتراك.
 */
export async function subscribeDeviceForPush(publicKey: string): Promise<{
  endpoint: string;
  keys: Record<string, unknown>;
} | null> {
  const serviceWorker = (globalThis as { serviceWorker?: ServiceWorkerContainer }).serviceWorker;
  const registration = (await serviceWorker?.getRegistration?.()) ?? undefined;
  const pushManager = registration?.pushManager;
  if (pushManager === undefined) return null;
  const existing = (await pushManager.getSubscription?.()) as
    { endpoint: string; toJSON?: () => { endpoint?: string; keys?: Record<string, unknown> } } | undefined;
  if (existing !== undefined && typeof existing.endpoint === "string") {
    const json = existing.toJSON?.();
    return { endpoint: existing.endpoint, keys: json?.keys ?? {} };
  }
  const subscription = (await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBytes(publicKey),
  })) as { endpoint: string; toJSON?: () => { endpoint?: string; keys?: Record<string, unknown> } };
  const json = subscription.toJSON?.();
  return { endpoint: subscription.endpoint, keys: json?.keys ?? {} };
}

/**
 * أمر ما قبل الإطلاق 4.6 (SYS-22): سحب جلسة جهاز واحد — جلسات الحساب
 * نفسه فقط خادميًا؛ سحب الجلسة الحالية يخلي الكوكي فيجب إعادة قراءة
 * حالة الجلسة (غير مسجل).
 */
export async function revokeDeviceSession(sessionId: string): Promise<{ current: boolean }> {
  return apiFetch<{ ok: boolean; current: boolean }>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

/** حدث واحد من السجل الأمني الشخصي (أمر ما قبل الإطلاق 4.6 — SYS-23):
 * نوع مشتق ووقت ووصف الجهاز المختصر إن وُجد — حقول آمنة فقط من الخادم. */
export interface SecurityLogEvent {
  kind: "signin" | "signout" | "new_device" | "deleted";
  at: number;
  device: string | null;
}

/** قراءة السجل الأمني الشخصي (أحدث 50 حدثًا). */
export async function fetchSecurityLog(signal?: AbortSignal): Promise<SecurityLogEvent[]> {
  const body = await apiFetch<{ events?: SecurityLogEvent[] }>("/api/auth/security-log", { signal });
  if (!Array.isArray(body?.events)) {
    throw new ApiError(502, {
      code: "malformed_security_log_response",
      message: "تعذر قراءة سجل الأمان الآن — أعد المحاولة.",
    });
  }
  return body.events;
}

/**
 * أمر دفعة السيرفر 30/12/2026 — س2: «أخرج الأجهزة الأخرى كلها» — إبطال
 * خادمي لكل جلسات الحساب **إلا الحالية** (الهاتف الحالي يبقى داخلاً)،
 * وحذف اشتراكات الإشعارات إلا عنوان هذا الهاتف إن وُجد فيُرسل مع الطلب.
 * بلا عنوان (أو تعذّر قراءته) تُحذف الاشتراكات كلها ثم يُعيد هذا الهاتف
 * تسجيل اشتراكه إن كان الإشعار مفعّلاً (محاولة أفضل جهد — لا يُدّعى وصول).
 */
export async function signOutOtherDevices(): Promise<number> {
  /* عنوان اشتراك هذا الهاتف — يُقرأ قبل النداء ليبقاه الخادم. */
  const subscription = await currentDevicePushSubscription();
  const pushEndpoint = subscription?.endpoint ?? null;
  const body = await apiFetch<{ ok: boolean; revoked: number }>("/api/auth/signout-others", {
    method: "POST",
    body: JSON.stringify(pushEndpoint === null ? {} : { pushEndpoint }),
  });
  /* بلا عنوان مُرسل: الخادم حذف الاشتراكات كلها — يُعاد تسجيل اشتراك هذا
   * الهاتف إن كان الإشعار مفعّلاً (المتصفح احتفظ باشتراكه المحلي). */
  if (pushEndpoint === null && subscription !== null) {
    await registerPushSubscription({
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    }).catch(() => undefined);
  }
  return body.revoked;
}

/**
 * «تسجيل الخروج من كل الأجهزة» — إبطال خادمي لكل جلسات الحساب بما فيها
 * الحالية؛ بعد النجاح يعاد تحميل حالة الجلسة (غير مسجل).
 */
export async function signOutAllDevices(): Promise<number> {
  const body = await apiFetch<{ ok: boolean; revoked: number }>("/api/auth/signout-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
  /* المرحلة 1 (خ1): الخادم حذف كل اشتراكات الحساب مع إبطال كل الجلسات —
   * وهذا الجهاز يلغي اشتراك متصفحه محلياً أيضاً بلا فشل ظاهر. */
  const subscription = await currentDevicePushSubscription();
  if (subscription !== null) {
    await subscription.unsubscribe().catch(() => undefined);
  }
  return body.revoked;
}

/**
 * Wave 3 (G09 د-6 — القرار النهائي): تسجيل اشتراك هذا الجهاز في تنبيهات
 * Web Push أفضل الجهد — إرسال محاولة لا ضمان وصول؛ يسجَّل الاشتراك بعد
 * منح إذن المتصفح، ولا يُدّعى وصول أبدًا.
 */
export async function registerPushSubscription(subscription: {
  endpoint: string;
  keys: Record<string, unknown>;
}): Promise<void> {
  await apiFetch("/api/auth/push-subscriptions", {
    method: "POST",
    body: JSON.stringify(subscription),
  });
}

/** إلغاء اشتراك هذا الجهاز في تنبيهات Push (G09 — مسار صادق). */
export async function removePushSubscription(endpoint: string): Promise<void> {
  await apiFetch(`/api/auth/push-subscriptions?endpoint=${encodeURIComponent(endpoint)}`, {
    method: "DELETE",
  });
}

/**
 * W1 (قرار المالك النهائي أ-3/أ-4 / EX-D24 — G01): إنشاء المشروع الواحد
 * بضغطة صريحة — مشروع واحد لكل حساب وصاحب واحد لكل مشروع؛ إنشاء ثانٍ
 * يرفضه الخادم (409) ولا يُنشأ شيء تلقائيًا عند أي فعل عمل.
 */
export async function createWorkspace(displayName: string): Promise<NetworkWorkspace> {
  const body = await apiFetch<{ workspace: NetworkWorkspace }>("/api/workspaces", {
    method: "POST",
    body: JSON.stringify({ displayName }),
  });
  return body.workspace;
}

/**
 * بدء الدخول: توجيه المتصفح (لا fetch — الكوكي والمعالجة عند الخادم) إلى
 * مسار الدخول مع وجهة رجوع داخلية آمنة يتحقق منها الخادم.
 * د1 (أمر 27/12/2026): متصفحات التطبيقات الداخلية (واتساب، إنستغرام،
 * فيسبوك — FBAN/FBAV/Instagram/WhatsApp في وكيل المستخدم) لا تُنقل إلى
 * Google؛ تظهر حالة «افتح في المتصفح» مع نسخ رابط الصفحة الحالية (أصل
 * الموقع والمسار فقط). الكشف عند ضغط الدخول حصرًا — فتح أي صفحة بلا ضغط
 * لا يُظهر شيئًا، والمتصفحات العادية كما هي اليوم.
 */
export function startGoogleSignIn(returnTo: string): void {
  if (inAppBrowserUserAgent(navigator.userAgent)) {
    showOpenInBrowserNotice(openInBrowserLinkFor(window.location));
    return;
  }
  const safeReturn = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  window.location.assign(`/api/auth/google/start?returnTo=${encodeURIComponent(safeReturn)}`);
}

/**
 * المرحلة 1 (خ1 — أمر المالك 25/12/2026): اشتراك هذا الجهاز كما يراه
 * المتصفح — أو null عند غيابه أو فشل القراءة (فشل القراءة لا يمنع الخروج
 * أبداً: الطلب يُرسل بلا endpoint والخادم يحذف ما يعرفه وحده).
 */
async function currentDevicePushSubscription(): Promise<{
  endpoint: string;
  keys: Record<string, unknown>;
  unsubscribe: () => Promise<boolean>;
} | null> {
  const serviceWorker = (globalThis as { serviceWorker?: ServiceWorkerContainer }).serviceWorker;
  try {
    const registration = (await serviceWorker?.getRegistration?.()) ?? undefined;
    const subscription = (await registration?.pushManager?.getSubscription?.()) as
      | {
          endpoint?: unknown;
          unsubscribe?: () => Promise<boolean>;
          toJSON?: () => { keys?: Record<string, unknown> };
        }
      | undefined;
    if (
      subscription === undefined ||
      typeof subscription.endpoint !== "string" ||
      typeof subscription.unsubscribe !== "function"
    ) {
      return null;
    }
    return {
      endpoint: subscription.endpoint,
      keys: subscription.toJSON?.().keys ?? {},
      unsubscribe: subscription.unsubscribe.bind(subscription),
    };
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  /* المرحلة 1 (خ1): اشتراكات الحساب كانت تبقى على الهاتف بعد الخروج —
   * الخادم يحذف اشتراك هذا الحساب وهذا الجهاز في عملية الخروج نفسها قبل
   * إبطال الجلسة (بعدها يُرفض الطلب)، لذلك يُقرأ الاشتراك ويُرسل الـendpoint
   * مع الطلب؛ وقراءة المتصفح الفاشلة لا تمنع الخروج (طلب بلا endpoint). */
  const subscription = await currentDevicePushSubscription();
  await apiFetch<{ ok: boolean }>("/api/auth/signout", {
    method: "POST",
    body: JSON.stringify(subscription === null ? {} : { endpoint: subscription.endpoint }),
  });
  /* بعد نجاح الخروج: إلغاء اشتراك المتصفح محلياً — بلا فشل ظاهر إن تعذر. */
  if (subscription !== null) {
    await subscription.unsubscribe().catch(() => undefined);
  }
}
