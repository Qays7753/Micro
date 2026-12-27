/**
 * إذن الإشعارات بعد الإضافة (سوق Micro — الموجة 8 الخطوة 5، أمر
 * docs/market/orders/wave-8.md «ما أُجّل» §19.1/G-05): في أول فتح لتطبيق
 * السوق الجديد (display-mode: standalone) بعد أن يضيفه المورد إلى شاشته
 * الرئيسية (زر «أُضيف» في S-10 — الحالة المسجلة install_invite_state
 * على الخادم)، يُطلب إذن إشعارات المتصفح مرة واحدة، بنمط G-05 في
 * التوصيل نفسه (دوال باب الشبكة القائمة: fetchPushConfig و
 * subscribeDeviceForPush وregisterPushSubscription — لا بنية جديدة ولا
 * تكرار للمكوّن).
 *
 * - «رفض» لا يُعاد سؤاله: الحالة denied المتصفحية الدائمة تسده (القرار
 *   يقرأ Notification.permission ولا يسأل إلا في default).
 * - لا إرسال إشعارات هاتف في هذه الموجة — طلب الإذن وتخزين اشتراكه فقط
 *   في البنية القائمة (webPush/VAPID): إن كان المزود مهيأ يُنشأ الاشتراك
 *   بمفتاح التطبيق ويُسجل؛ وإلا تبقى حالة «الإذن فقط، لا اشتراك» الصادقة
 *   (وثّقت في تقرير الموجة 8).
 * - لا كتابة تخزين متصفح هنا (حراس التشخيص): «مرة واحدة» داخل الجلسة
 *   بعلم وحدة، والإغلاق بلا جواب يبقي default المتصفحية فقد يُسأل في
 *   جلسة قادمة — الأبد المضمون هو المنع بعد الرفض/granted فقط.
 */

import { fetchPushConfig, registerPushSubscription, subscribeDeviceForPush } from "@/application/network";

/** الحالة التي يقرر عليها السؤال — نقية للاختبار. */
export interface InstallNotificationDecision {
  installState: "shown" | "not_now" | "added" | null;
  permission: NotificationPermission | "unavailable";
}

/** هل يُطلب الإذن الآن؟ — نقي: بعد «أُضيف» وقبل أي جواب متصفحي. */
export function shouldAskInstallNotificationPermission(decision: InstallNotificationDecision): boolean {
  return decision.installState === "added" && decision.permission === "default";
}

/** علم الجلسة — مرة واحدة لكل تحميل تطبيق. */
let askedInThisSession = false;

/** إعادة ضبط علم الجلسة — للاختبار وحده. */
export function resetInstallNotificationAskForTest(): void {
  askedInThisSession = false;
}

/** إذن المتصفح الحالي — أو unavailable إن لا Notification أصلاً. */
export function currentNotificationPermission(): NotificationPermission | "unavailable" {
  const notification = (globalThis as { Notification?: typeof Notification }).Notification;
  return notification === undefined ? "unavailable" : notification.permission;
}

/**
 * طلب الإذن مرة واحدة في الجلسة (بنمط G-05 في التوصيل نفسه): بعد المنح
 * يُنشأ الاشتراك بمفتاح VAPID العام ويُسجل إن كان المزود مهيأ — وإلا
 * «الإذن فقط، لا اشتراك».
 */
export async function askInstallNotificationPermissionOnce(): Promise<"asked" | "already-asked" | "skipped"> {
  if (askedInThisSession) return "already-asked";
  const notification = (globalThis as { Notification?: typeof Notification }).Notification;
  if (notification === undefined || notification.permission !== "default") return "skipped";
  askedInThisSession = true;
  const permission = await notification.requestPermission();
  if (permission !== "granted") return "asked";
  /* تخزين الاشتراك في البنية القائمة وحدها (G-05 نفسه): لا مهيأ = لا
   * اشتراك، والإشعار داخل التطبيق هو الأساس — لا اختراع اشتراك. */
  const config = await fetchPushConfig();
  if (config.configured && config.publicKey !== null) {
    const subscription = await subscribeDeviceForPush(config.publicKey);
    if (subscription !== null) await registerPushSubscription(subscription);
  }
  return "asked";
}
