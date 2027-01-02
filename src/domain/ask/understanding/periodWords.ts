/**
 * كلمات الفترات — المواصفة §2: الفترات المفهومة، والشهور بالصيغتين، والأيام،
 * و«آخر N يوم»، ومن–إلى، و«رمضان» فترة تقريبية.
 * كل كلمة تُنظَّف بالتنظيف نفسه، فتُطابق نص المستخدم المنظَّف.
 */
import { normalizeArabic } from "./normalize.js";
import { MONTHS_EGYPTIAN, MONTHS_LEVANTINE, WEEKDAYS, WEEKDAYS_SPOKEN } from "./vocabulary.js";

function cleaned(words: readonly string[]): ReadonlySet<string> {
  return new Set(words.map(word => normalizeArabic(word).text));
}

/** «الماضي» و«اللي فات»: اتجاه إلى الماضي. */
export const PAST_WORDS = cleaned(["الماضي", "الماضيه", "الفايت", "الفائت"]);
/** «الجاي» و«القادم»: اتجاه إلى القادم. */
export const FUTURE_WORDS = cleaned(["الجاي", "الجايه", "القادم", "القادمه", "الجديد", "الجديده"]);
/** «هذا» و«هاد» و«الحالي». */
export const THIS_WORDS = cleaned(["هذا", "هذي", "هاد", "هادا", "الحالي", "الحاليه"]);
/** «اللي فات»: كلمتان. */
export const THAT_PASSED = cleaned(["اللي", "الي"]);
export const PASSED_WORDS = cleaned(["فات", "فاتت", "فاتت"]);
/** «قبل»: «الشهر الي قبل». */
export const BEFORE_WORDS = cleaned(["قبل"]);

export const WEEK_WORDS = cleaned(["الاسبوع", "اسبوع", "هالاسبوع", "عالاسبوع", "للاسبوع"]);
export const MONTH_WORDS = cleaned(["الشهر", "شهر", "هالشهر", "شهور", "الشهور", "شهورات"]);
export const YEAR_WORDS = cleaned(["السنه", "سنه", "هالسنه"]);

export const TODAY_WORDS = cleaned(["اليوم", "النهارده", "النهرده"]);
export const YESTERDAY_WORDS = cleaned(["امس", "مبارح", "امبارح", "البارحه", "بارح", "البارح"]);
export const TOMORROW_WORDS = cleaned(["بكرا", "بكره", "غدا"]);
export const FROM_WORDS = cleaned(["من"]);
export const TO_WORDS = cleaned(["ل", "لى", "الي", "الى", "حتى", "لحد", "لغايه"]);
export const LAST_WORDS = cleaned(["اخر", "الاخر"]);
export const FIRST_WORDS = cleaned(["اول", "الاول"]);
export const REST_WORDS = cleaned(["بقيه", "باقي", "الباقي"]);
export const START_WORDS = cleaned(["البدايه", "البداية"]);
export const OPENED_WORDS = cleaned(["فتحت", "فتحنا", "بدات", "بدأت", "بلشت", "افتتحت", "باشرت"]);
/** «من وقت ما بدأت»، «من يوم ما فتحت»: وقت البداية نفسه. */
export const START_REF_WORDS = cleaned(["وقت", "يوم"]);
/** «نفس الشهر السنة الماضية»: الفترة نفسها قبل سنة. */
export const SAME_WORDS = cleaned(["نفس"]);

/** «كل شهر لحاله»: قسمة فترة إلى شهور. */
export const EACH_MONTH_WORDS = cleaned(["لحاله", "لحالها"]);

export const DAY_COUNT_WORDS = cleaned(["يوم", "ايام", "يوما", "يومين"]);
export const MONTH_COUNT_WORDS = cleaned(["شهر", "شهور", "اشهر", "شهرا", "شهرين"]);
export const YEAR_COUNT_WORDS = cleaned(["سنه", "سنوات", "سنين", "عام"]);
export const WEEK_COUNT_WORDS = cleaned(["اسبوع", "اسابيع"]);

export interface MonthName {
  /** كلمات اسم الشهر المنظَّفة. */
  tokens: string[];
  month: number;
}

function monthNames(names: readonly string[]): MonthName[] {
  return names.map((name, index) => ({ tokens: normalizeArabic(name).text.split(" "), month: index + 1 }));
}

/** الشهور بالصيغتين؛ الأسماء الأطول أولاً حتى لا يسبق «كانون» «كانون الثاني». */
export const MONTH_NAMES: readonly MonthName[] = [
  ...monthNames(MONTHS_LEVANTINE),
  ...monthNames(MONTHS_EGYPTIAN),
].sort((left, right) => right.tokens.length - left.tokens.length);

/** أيام الأسبوع وفهرسها من الأحد (0). */
export const WEEKDAY_INDEX: ReadonlyMap<string, number> = new Map(
  [...WEEKDAYS, ...WEEKDAYS_SPOKEN].map((word, index) => [normalizeArabic(word).text, index % 7] as const),
);

export const RAMADAN_WORDS = cleaned(["رمضان"]);

/** «يوم 12» و«تاريخ 12»: كلمة تقدّم رقماً بوصفه يوماً من الشهر. */
export const DAY_HEADS = cleaned(["يوم", "تاريخ"]);

/**
 * رمضان في الأردن، تقريبياً (± يوم بحسب الرؤية). للعرض مع «تأكّد منه» فقط،
 * وليس للحساب المالي. المفتاح السنة الميلادية التي يبدأ فيها الشهر.
 */
export const RAMADAN: Readonly<Record<number, { from: string; to: string }>> = {
  2025: { from: "2025-03-01", to: "2025-03-30" },
  2026: { from: "2026-02-18", to: "2026-03-19" },
  2027: { from: "2027-02-08", to: "2027-03-09" },
  2028: { from: "2028-01-28", to: "2028-02-26" },
  2029: { from: "2029-01-17", to: "2029-02-14" },
  2030: { from: "2030-01-06", to: "2030-02-04" },
};
