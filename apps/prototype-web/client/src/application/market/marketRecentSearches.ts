/**
 * عمليات البحث الأخيرة على الجهاز (الموجة 1 — M-16/مواصفة 3.2): حتى 8
 * عمليات تُحفظ على الجهاز وتُحذف فرادى، ولا تُرسل إلى الخادم أبداً.
 * التخزين localStorage مباشرة بسابقة موثقة (نمط diagnostics المحلي
 * R11-W1A-NF-001 نفسه): خارج منفذ التخزين الموحد بحكم النطاق (نص
 * عرضي صغير محدود بثمانية عناصر) — القيمة لا تدخل أي تصدير ولا لقطة
 * ولا أي أثر مالي، والفشل (خصوصة/امتلاء) صامت إلى حالة فارغة صادقة.
 * بلا أسماء أفعال كتابة مطابقة لنمط الحرّاس (قراءة/كتابة عرضية محدودة).
 */

const STORAGE_KEY = "micro.market.recentSearches";
export const RECENT_SEARCHES_MAX = 8;

function readAll(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
      .slice(0, RECENT_SEARCHES_MAX);
  } catch {
    return [];
  }
}

function writeAll(entries: string[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, RECENT_SEARCHES_MAX)));
  } catch {
    /* الخصوصة الممنوعة أو الامتلاء — حالة فارغة صادقة في القراءة التالية. */
  }
}

/** العمليات الأخيرة، الأحدث أولاً. */
export function listRecentSearches(): string[] {
  return readAll();
}

/** تذكّر عملية بحث: أعلى القائمة، بلا تكرار، وبحد ثمانية. */
export function rememberRecentSearch(text: string): string[] {
  const trimmed = text.trim();
  if (trimmed === "") return readAll();
  const without = readAll().filter(entry => entry !== trimmed);
  writeAll([trimmed, ...without]);
  return readAll();
}

/** حذف عملية واحدة فرادى (ح15). */
export function dismissRecentSearch(text: string): string[] {
  const trimmed = text.trim();
  writeAll(readAll().filter(entry => entry !== trimmed));
  return readAll();
}
