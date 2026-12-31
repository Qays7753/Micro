/**
 * مساعدات عرض سوق Micro v2 (الموجة 1): صيغ العرض التي تحكمها نصوص كتالوج
 * mk.* — الوقت النسبي (0.5(7))، والعدد مع المعدود (10.6)، والسعر بالكلمات
 * لقارئ الشاشة (2.1.1). طبقة عرض صرفة: لا خدمة ولا حالة؛ النص العربي كله
 * من الباب `@/application/market/strings` (كتالوج mk.*) — لا نص حرفي هنا.
 */

import { t, tf } from "@/application/market/strings";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/**
 * الوقت النسبي للنشر (0.5(7) / الكونسبت §9): «الآن» تحت الدقيقة، ثم
 * الدقائق فالساعات بقواعد 1/2/3-10/11+، ثم «أمس»، ف«منذ يومين»
 * و«منذ {N} أيام» (3 إلى 6)، وبعد 7 أيام التاريخ dd/mm/yyyy.
 * الدالة صرفة: الآن يمر وسيطاً (now) فتبقى قابلة للاختبار بلا ساعة محيطة.
 */
export function formatRelativeTime(publishedAt: number, now: number): string {
  const elapsed = now - publishedAt;
  if (elapsed < MINUTE) return t("mk.time.now");
  if (elapsed < HOUR) {
    const minutes = Math.floor(elapsed / MINUTE);
    if (minutes === 1) return t("mk.time.minute_one");
    if (minutes === 2) return t("mk.time.minute_two");
    if (minutes >= 3 && minutes <= 10) return tf("mk.time.minutes_few", { N: minutes });
    return tf("mk.time.minute_many", { N: minutes });
  }
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR);
    if (hours === 1) return t("mk.time.hour_one");
    if (hours === 2) return t("mk.time.hour_two");
    if (hours >= 3 && hours <= 10) return tf("mk.time.hours_few", { N: hours });
    return tf("mk.time.hour_many", { N: hours });
  }
  const days = Math.floor(elapsed / DAY);
  if (days === 1) return t("mk.time.yesterday");
  if (days === 2) return t("mk.time.day_two");
  if (days >= 3 && days <= 6) return tf("mk.time.days_few", { N: days });
  return formatMarketDate(publishedAt);
}

/** التاريخ «08/12/2026» (0.5(4)) — بتوقيت الأردن حيث يمر الناشر القيم. */
export function formatMarketDate(timestamp: number): string {
  const date = new Date(timestamp);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * العدد مع المعدود «إعلان» (10.6): 0 «لا إعلانات»، 1 «إعلان واحد»،
 * 2 «إعلانان»، 3-10 «{N} إعلانات»، 11-99 «{N} إعلاناً»، 100+ «{N} إعلان».
 */
export function formatListingCount(count: number): string {
  if (count === 0) return "لا توجد إعلانات";

  if (count <= 0) return t("mk.count.listing_none");
  if (count === 1) return t("mk.count.listing_one");
  if (count === 2) return t("mk.count.listing_two");
  if (count >= 3 && count <= 10) return tf("mk.count.listing_few", { N: count });
  if (count >= 11 && count <= 99) return tf("mk.count.listing_many", { N: count });
  return tf("mk.count.listing_hundred", { N: count });
}

/**
 * زر الورقة «عرض {N} إعلاناً» (10.6): نفس القواعد بصيغة العرض —
 * للموجة 2 (أوراق الفلاتر) والمسار جاهز الآن بلا استعمال خارجها.
 */
export function formatViewListingCount(count: number): string {
  /* الموجة 2 (10.6: الزر عند الصفر «لا نتائج» — يخص الزر وحده دون سطر
   * النتائج «لا إعلانات»). */
  if (count <= 0) return t("mk.count.view_listing_none");
  if (count === 1) return t("mk.count.view_listing_one");
  if (count === 2) return t("mk.count.view_listing_two");
  if (count >= 3 && count <= 10) return tf("mk.count.view_listing_few", { N: count });
  if (count >= 11 && count <= 99) return tf("mk.count.view_listing_many", { N: count });
  return tf("mk.count.view_listing_hundred", { N: count });
}

/**
 * المبلغ بالكلمات لقارئ الشاشة (2.1.1): «12.500 د» تُقرأ «12 دينار و500
 * فلس» — بصيغة مثال المواصفة نفسه: 11 وأكثر «{N} دينار» و«{N} فلس»،
 * و3-10 «{N} دنانير» و«{N} فلوس»، و1/2 بصيغيهما. بلا فلس لا يُنطق
 * («25 دينار»)، والواو تلصق بلا مسافة قبله. المبلغ يصل نصاً بثلاث منازل
 * من الخادم (NUMERIC(14,3)).
 */
export function priceToWords(priceText: string): string {
  const parts = priceText.split(".");
  const dinars = Number(parts[0] ?? "0");
  const filsText = parts.length > 1 ? (parts[1] ?? "").padEnd(3, "0").slice(0, 3) : "000";
  const fils = Number(filsText);
  const dinarPart = countDinars(dinars);
  const filsPart = countFils(fils);
  if (dinarPart === "") return filsPart;
  if (filsPart === "") return dinarPart;
  return `${dinarPart} ${t("mk.money.and")}${filsPart}`;
}

function countDinars(count: number): string {
  if (count === 0) return "";
  if (count === 1) return t("mk.money.dinar_one");
  if (count === 2) return t("mk.money.dinar_two");
  if (count >= 3 && count <= 10) return tf("mk.money.dinar_few", { N: count });
  return tf("mk.money.dinar_rest", { N: count });
}

function countFils(count: number): string {
  if (count === 0) return "";
  if (count === 1) return t("mk.money.fils_one");
  if (count === 2) return t("mk.money.fils_two");
  if (count >= 3 && count <= 10) return tf("mk.money.fils_few", { N: count });
  return tf("mk.money.fils_rest", { N: count });
}
