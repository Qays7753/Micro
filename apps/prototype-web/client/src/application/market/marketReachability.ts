/**
 * علامة «هل وصلت للمورد؟» لكل إعلان في اليوم (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 4/M-15): الورقة تظهر مرة واحدة لكل
 * إعلان في اليوم — تُعلَّم عند ظهورها (الإغلاق بلا إجابة مسموح ولا تعيد
 * الورقة قبل الغد) — ومفتاح اليوم يمرره المستهلك (todayInAmman من بيت
 * الوقت؛ اليوم بعمان لا بيئة الجهاز). localStorage مباشرة بنمط الرقم
 * المحفوظ نفسه (marketContactPhone.ts — R11-W1A-NF-001): قيم «1» وحيدة
 * لكل مفتاح، بلا تصدير للبيان أبداً، وبلا أي وصول آخر.
 */

const STORAGE_KEY = "micro.market.reachability-asked.v1";

export function hasAskedReachabilityToday(listingId: string, dayKey: string): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return false;
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed[`${listingId}:${dayKey}`] === "1";
  } catch {
    return false;
  }
}

export function markAskedReachabilityToday(listingId: string, dayKey: string): void {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}";
    const parsed = JSON.parse(raw) as Record<string, string>;
    parsed[`${listingId}:${dayKey}`] = "1";
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    /* التخزين ممتلئ أو معطل — الورقة قد تظهر مجدداً في اليوم نفسه. */
  }
}
