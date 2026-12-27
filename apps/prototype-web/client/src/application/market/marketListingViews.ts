/**
 * علامة مشاهدات الإعلان في الجلسة (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 3): POST /view يُستدعى مرة واحدة
 * فقط لكل جلسة عميل لكل إعلان («مرة لكل جلسة عميل» — الخطوة 1)؛ علامة
 * «1» على الجهاز في sessionStorage عند أول تسجيل ثم تُقرأ في كل فتح لاحق
 * داخل الجلسة. sessionStorage مباشرة بنمط الرقم المحفوظ نفسه
 * (marketContactPhone.ts — MK-17، تسجيل R11-W1A-NF-001): قيمة وحيدة،
 * بلا تصدير للبيان أبداً، وبلا أي وصول تخزين آخر؛ انتهاء الجلسة يمحو
 * العلامة فيُعاد العد في الجلسة التالية.
 */

const VIEW_KEY_PREFIX = "mk-view-";

export function hasViewedThisSession(listingId: string): boolean {
  try {
    return globalThis.sessionStorage?.getItem(VIEW_KEY_PREFIX + listingId) !== null;
  } catch {
    return false;
  }
}

export function markViewedThisSession(listingId: string): void {
  try {
    globalThis.sessionStorage?.setItem(VIEW_KEY_PREFIX + listingId, "1");
  } catch {
    /* التخزين معطل — المشاهدة تُعاد عند الفتح التالي في الجلسة نفسها. */
  }
}
