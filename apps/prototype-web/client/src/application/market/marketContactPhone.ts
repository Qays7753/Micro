/**
 * الرقم المحفوظ على الجهاز للإعلان (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2/الخطوة 4؛ قرار MK-17): بعد أول
 * ضغطة تواصل يظهر الرقم نصاً تحت الأزرار كلما فُتح الإعلان، ويُحفظ على
 * الجهاز — فالضغطات التالية فورية، وسطر الرقم يظهر بلا طلب جديد، وفي
 * الانقطاع يبقى «اتصل» و«واتساب» فعّالين بشرط الرقم المحفوظ (0.7).
 * localStorage مباشرة بسابقة موثقة بنمط سجل عمليات البحث الأخيرة نفسه
 * (الموجة 1 — R11-W1A-NF-001)؛ لا يُصدَّر أبداً ولا يُفحص إلا بهذا
 * الإعلان؛ قيم واحدة أو فارغ فقط.
 */

const STORAGE_KEY = "micro.market.listing-phone.v1";

export function readListingPhone(listingId: string): string | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    const value = parsed[listingId];
    return typeof value === "string" && value !== "" ? value : null;
  } catch {
    return null;
  }
}

export function writeListingPhone(
  listingId: string,
  channel: "call" | "whatsapp",
  phone: string,
): void {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}";
    const parsed = JSON.parse(raw) as Record<string, string>;
    /* سوق-27 (أمر market-part1): الرقم لكل قناة — رقم واتساب غير رقم
     * الاتصال — مع آخر رقم تحت مفتاح الإعلان لسطر العرض تحت الزرين. */
    parsed[`${listingId}:${channel}`] = phone;
    parsed[listingId] = phone;
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    /* التخزين ممتلئ أو معطل — الضغطة التالية تطلب الرقم من الخادم مجدداً. */
  }
}
