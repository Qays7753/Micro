/**
 * «شاهدتها مؤخراً» على الجهاز (سوق-47 — أمر باقي السوق 27/12/2026؛
 * المواصفة M-01 البند 6 والكونسبت §13): حتى 10 معرفات إعلانات تُحفظ على
 * الجهاز عند فتح شاشة المواصفة M-09 — الأحدث أولاً، وإعادة فتح إعلان تنقله
 * إلى المقدمة بلا تكرار، والحادي عشر يُخرج الأقدم. لا تُرسل إلى الخادم
 * إلا بطلب عرضها (معامل ids)، والتخزين localStorage مباشرة بنمط
 * marketRecentSearches نفسه (R11-W1A-NF-001) — الفشل صامت إلى حالة فارغة.
 */

const STORAGE_KEY = "micro.market.recentlyViewed";
export const RECENTLY_VIEWED_MAX = 10;

function readAll(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
      .slice(0, RECENTLY_VIEWED_MAX);
  } catch {
    return [];
  }
}

function writeAll(entries: string[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, RECENTLY_VIEWED_MAX)));
  } catch {
    /* التخزين معطل — القسم يغادر بهدوء */
  }
}

/** المعرفات بترتيب المشاهدة — الأحدث أولاً. */
export function listRecentlyViewed(): string[] {
  return readAll();
}

/** فتح إعلان: إلى المقدمة بلا تكرار، والحادي عشر يُخرج الأقدم. */
export function rememberViewedListing(id: string): void {
  if (id.trim() === "") return;
  writeAll([id, ...readAll().filter(entry => entry !== id)]);
}
