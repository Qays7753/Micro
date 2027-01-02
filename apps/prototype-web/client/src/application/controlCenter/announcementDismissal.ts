/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2، البند 4): علامة إغلاق رسالة
 * المستخدمين على هذا الجهاز. الرسالة «تظهر مرة واحدة… ولا تعود على الجهاز
 * نفسه إلا إذا تغيّر نصها» — فالعلامة هي النص المُغلق نفسه: إن طابق النص
 * الحالي فالرسالة مغلقة، وإن تغيّر النص (أو حُذفت ثم عادت بنص آخر) ظهرت.
 *
 * تخزين الجهاز الوحيد هنا مفتاح صغير في localStorage عبر خدمة Application
 * (النمط نفسه لعلامة آخر حساب داخل في application/session) — الصفحات لا
 * تلمس التخزين مباشرة. أفضل جهد: إن تعذّر التخزين تُعرض الرسالة ولا يُفقد شيء.
 */
const ANNOUNCEMENT_DISMISSED_KEY = "micro.announcement.dismissed";

/** هل أغلق المستخدم هذا النص على هذا الجهاز؟ */
export function isAnnouncementDismissed(text: string): boolean {
  try {
    return globalThis.localStorage?.getItem(ANNOUNCEMENT_DISMISSED_KEY) === text;
  } catch {
    return false;
  }
}

/** يغلق النص الحالي على هذا الجهاز. */
export function dismissAnnouncement(text: string): void {
  try {
    globalThis.localStorage?.setItem(ANNOUNCEMENT_DISMISSED_KEY, text);
  } catch {
    /* تعذّر التسجيل — تظهر الرسالة في المرة القادمة؛ لا فشل ظاهر. */
  }
}
