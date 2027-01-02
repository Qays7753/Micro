/**
 * قارئ الفترات والتواريخ — المواصفة docs/ask/spec-2026-12-31/2-UNDERSTANDING.md §2.
 *
 * كل الفترات المفهومة: اليوم، أمس، هذا الأسبوع، الأسبوع الماضي، هذا الشهر،
 * الشهر الماضي، اسم شهر، رقم شهر، هذه السنة، السنة الماضية، آخر 7 أو 30 يوماً،
 * من تاريخ إلى تاريخ، منذ البداية؛ وبالعامية: هالشهر، الشهر الجاي، بكرا، مبارح.
 * اليوم بلا تاريخ: أقرب ماضٍ في التسجيل، وأقرب قادم في الطلب (`dayMode`).
 * «رمضان» فترة تقريبية تُعلن تاريخيها؛ والسنة غير معروفة إن لم تُذكر.
 *
 * الكود نقي: `today` مدخل، والحساب من `src/domain/shared` وحده.
 */
import { localDatePlusDays } from "../../shared/index.js";
import type { AskPeriod } from "../contract.js";
import { normalizeArabic, tokenizeArabic, type Token } from "./normalize.js";
import {
  dayPeriod,
  lastDays,
  monthOf,
  monthShifted,
  restOfMonth,
  sinceStart,
  weekOf,
  yearPeriod,
} from "./calendar.js";
import { matchDate, ramadanAt } from "./periodDates.js";
import {
  DAY_COUNT_WORDS,
  EACH_MONTH_WORDS,
  FIRST_WORDS,
  FROM_WORDS,
  LAST_WORDS,
  MONTH_COUNT_WORDS,
  MONTH_WORDS,
  OPENED_WORDS,
  RAMADAN_WORDS,
  REST_WORDS,
  START_WORDS,
  THIS_WORDS,
  TODAY_WORDS,
  TOMORROW_WORDS,
  WEEK_COUNT_WORDS,
  WEEK_WORDS,
  YEAR_COUNT_WORDS,
  YEAR_WORDS,
  YESTERDAY_WORDS,
  START_REF_WORDS,
  SAME_WORDS,
} from "./periodWords.js";
import {
  at,
  directionAt,
  match,
  numberAt,
  yearAt,
  word,
  type Direction,
  type Match,
  type Scanner,
} from "./periodScan.js";

export interface PeriodReading {
  period: AskPeriod;
  /** الفترة كما كتبها المستخدم. */
  raw: string;
  /** الموضع في النص الأصلي `[start, end)`. */
  start: number;
  end: number;
  /** الفترة تقريبية (رمضان): تُعرض مع «تأكّد منه». */
  approximate: boolean;
  /** السنة لم تُذكر ولم يحددها اتجاه: `confident = false`. */
  yearKnown: boolean;
  /** «نفس الشهر السنة الماضية»: فترة للمقارنة بالجواب السابق، لا فترة سؤال. */
  sameLastYear: boolean;
}

export interface ReadPeriodsOptions {
  /** يوم بلا تاريخ: أقرب ماضٍ في التسجيل، وأقرب قادم في الطلب. */
  dayMode?: "past" | "future";
}

/* ---------- كلمات بسيطة وعبارات ثابتة ---------- */

/** «اليوم»، و«أمس»/«مبارح»، و«بكرا»/«غداً». */
function matchSimple(s: Scanner, i: number): Match | null {
  if (at(s, i, TODAY_WORDS)) return match(i, i + 1, dayPeriod(s.today));
  if (at(s, i, YESTERDAY_WORDS)) return match(i, i + 1, dayPeriod(shiftDays(s.today, -1)));
  if (at(s, i, TOMORROW_WORDS)) return match(i, i + 1, dayPeriod(shiftDays(s.today, 1)));
  return null;
}

function shiftDays(date: string, days: number): string {
  return localDatePlusDays(date, days) ?? date;
}

/** «منذ البداية»، و«من يوم ما فتحت»، و«من أول يوم». */
function matchSince(s: Scanner, i: number): Match | null {
  if (word(s, i) === "منذ") return sinceOpened(s, i);
  if (!at(s, i, FROM_WORDS)) return null;
  return at(s, i + 1, START_WORDS) ? match(i, i + 2, sinceStart(s.today)) : fromOpened(s, i);
}

/** «منذ البداية» و«منذ فتحت». */
function sinceOpened(s: Scanner, i: number): Match | null {
  const follows = at(s, i + 1, START_WORDS) || at(s, i + 1, OPENED_WORDS);
  return follows ? match(i, i + 2, sinceStart(s.today)) : null;
}

/** «من يوم ما فتحت»، «من وقت ما بدأت»، «من أول ما فتحت»، «من أول يوم». */
function fromOpened(s: Scanner, i: number): Match | null {
  const since = sinceStart(s.today);
  const refOrFirst = at(s, i + 1, START_REF_WORDS) || at(s, i + 1, FIRST_WORDS);
  if (refOrFirst && word(s, i + 2) === "ما" && at(s, i + 3, OPENED_WORDS)) return match(i, i + 4, since);
  const firstDays = at(s, i + 1, FIRST_WORDS) && at(s, i + 2, DAY_COUNT_WORDS);
  return firstDays ? match(i, i + 3, since) : null;
}

/* ---------- هذا الشهر، الشهر الماضي، الشهر الجاي ---------- */

function unitPeriod(s: Scanner, unit: ReadonlySet<string>, direction: Direction | null): AskPeriod | null {
  const today = s.today;
  if (unit === WEEK_WORDS) {
    return weekOf(
      direction === "past" ? shiftDays(today, -7) : direction === "future" ? shiftDays(today, 7) : today,
    );
  }
  if (unit === MONTH_WORDS)
    return monthShifted(today, direction === "past" ? -1 : direction === "future" ? 1 : 0);
  if (unit === YEAR_WORDS)
    return yearPeriod(partsYear(today) + (direction === "past" ? -1 : direction === "future" ? 1 : 0));
  return null;
}

/** «سنة 2026»: الوحدة متبوعة بسنة مكتوبة فتكون هي الفترة. */
function explicitYear(s: Scanner, first: number): AskPeriod | null {
  const year = yearAt(s, first + 1);
  return year === null ? null : yearPeriod(year);
}

function partsYear(date: string): number {
  return Number(date.slice(0, 4));
}

/** «هذا الشهر» و«الشهر هاد» و«هالشهر» و«الشهر الماضي» و«الشهر اللي فات» و«الشهر الجاي». */
/** الحالات الخاصة قبل اتجاه الوحدة: «سنة 2026» سنة برقمها، و«شهر رمضان» فترة رمضان. null = القراءة العادية. */
function unitSpecial(s: Scanner, first: number, unit: ReadonlySet<string>, thisFirst: boolean): Match | null {
  if (!thisFirst && unit === YEAR_WORDS) {
    const explicit = explicitYear(s, first);
    if (explicit) return match(first, first + 2, explicit);
  }
  if (!thisFirst && at(s, first + 1, RAMADAN_WORDS)) return ramadanAt(s, first + 1);
  return null;
}

/** «شهر 9» شهر برقمه، لا «هذا الشهر»؛ وبأل («ايجار الشهر 150») الرقم مبلغ لا شهر. */
function bareMonthNumber(s: Scanner, first: number, unit: ReadonlySet<string>, thisFirst: boolean): boolean {
  const bare = unit === MONTH_WORDS && !thisFirst && !(word(s, first) ?? "").startsWith("ال");
  return bare && numberAt(s, first + 1) !== null;
}

function matchUnit(s: Scanner, i: number): Match | null {
  const thisFirst = at(s, i, THIS_WORDS);
  const first = thisFirst ? i + 1 : i;
  const unit = [WEEK_WORDS, MONTH_WORDS, YEAR_WORDS].find(words => at(s, first, words));
  // «كل شهر» و«كل يوم» تكرار لا فترة.
  if (!unit || word(s, i - 1) === "كل") return null;
  if (bareMonthNumber(s, first, unit, thisFirst)) return null;
  const special = unitSpecial(s, first, unit, thisFirst);
  if (special) return special;
  const dir = directionAt(s, first + 1);
  const thisAfter = dir.direction === null && at(s, first + 1, THIS_WORDS);
  const next = thisAfter ? first + 2 : dir.next;
  const period = unitPeriod(s, unit, dir.direction);
  return period ? match(i, next, period) : null;
}

/** «من أول الشهر» = هذا الشهر، و«من أول السنة» = هذه السنة. */
function matchFromFirst(s: Scanner, i: number): Match | null {
  if (!at(s, i, FROM_WORDS) || !at(s, i + 1, FIRST_WORDS)) return null;
  const unit = [MONTH_WORDS, YEAR_WORDS].find(words => at(s, i + 2, words));
  if (!unit) return null;
  // «من أول واحد» ليس فترة: الوحدة شهر أو سنة فقط.
  return match(i, i + 3, unitPeriod(s, unit, null) ?? monthOf(s.today));
}

/** «أول امبارح»، «أول أمس»: أول أمس هو اليوم الذي قبل أمس. */
function matchFirstAgo(s: Scanner, i: number): Match | null {
  if (!at(s, i, FIRST_WORDS) || !at(s, i + 1, YESTERDAY_WORDS)) return null;
  return match(i, i + 2, dayPeriod(shiftDays(s.today, -2)));
}

/** «نفس الشهر السنة الماضية»، «نفس الأسبوع السنة الماضي»: الفترة نفسها قبل سنة. */
function matchSameLastYear(s: Scanner, i: number): Match | null {
  if (!at(s, i, SAME_WORDS)) return null;
  const unit = [MONTH_WORDS, WEEK_WORDS].find(words => at(s, i + 1, words));
  if (!unit || !at(s, i + 2, YEAR_WORDS)) return null;
  const dir = directionAt(s, i + 3);
  if (dir.direction !== "past") return null;
  const shifted = shiftDays(s.today, -364);
  const period = unit === MONTH_WORDS ? monthShifted(s.today, -12) : weekOf(shifted);
  return match(i, dir.next, period, { sameLastYear: true });
}

/** «بقية الشهر»: من اليوم إلى آخر الشهر. */
function matchRest(s: Scanner, i: number): Match | null {
  if (!at(s, i, REST_WORDS) || !at(s, i + 1, MONTH_WORDS)) return null;
  return match(i, i + 2, restOfMonth(s.today));
}

/* ---------- آخر N يوم أو شهر ---------- */

function matchLastMonths(s: Scanner, unitIndex: number, months: number): Match {
  // «آخر 3 شهور» مدى واحد من ثلاثة أشهر كاملة؛ و«كل شهر لحاله» ثلاث كلمات تُستهلك معه وتفصل الشهور.
  const tail = s.tokens.slice(unitIndex + 1, unitIndex + 5).some(token => EACH_MONTH_WORDS.has(token.text));
  if (!tail && months > 1) {
    const from = monthShifted(s.today, -months).from;
    return match(unitIndex, unitIndex + 1, { kind: "range", from, to: monthShifted(s.today, -1).to });
  }
  return {
    next: unitIndex + 1 + (tail ? 3 : 0),
    spans: monthSpans(s, months),
  };
}

/** «آخر 3 شهور كل شهر لحاله»: ثلاثة أشهر، كل واحد فترة. */
function monthSpans(s: Scanner, count: number): Match["spans"] {
  return Array.from({ length: count }, (_, offset) => ({
    period: monthShifted(s.today, offset - count),
  }));
}

/** «آخر أسبوع»، «آخر 3 أسابيع»، «آخر سنة»: عدد الأيام بوحدة الأسابيع أو السنوات. */
function lastWeeksOrYears(s: Scanner, i: number, unitIndex: number, count: number | null): Match | null {
  if (at(s, unitIndex, WEEK_COUNT_WORDS)) return match(i, unitIndex + 1, lastDays(s.today, 7 * (count ?? 1)));
  if (at(s, unitIndex, YEAR_COUNT_WORDS))
    return match(i, unitIndex + 1, lastDays(s.today, 365 * (count ?? 1)));
  return null;
}

function matchLast(s: Scanner, i: number): Match | null {
  if (!at(s, i, LAST_WORDS)) return null;
  const count = numberAt(s, i + 1);
  const unitIndex = count === null ? i + 1 : i + 2;
  if (count !== null && at(s, unitIndex, DAY_COUNT_WORDS))
    return match(i, unitIndex + 1, lastDays(s.today, count));
  // «آخر الشهر» (بأل) آخر هذا الشهر لا شهر مضى؛ «آخر شهر» و«آخر 3 شهور» بلا أل.
  if (word(s, unitIndex) !== null && MONTH_COUNT_WORDS.has(word(s, unitIndex) ?? "")) {
    return matchLastMonths(s, unitIndex, count ?? 1);
  }
  return lastWeeksOrYears(s, i, unitIndex, count);
}

/* ---------- المسح ---------- */

const MATCHERS = [
  matchSince,
  matchFromFirst,
  matchSameLastYear,
  matchRest,
  matchUnit,
  matchLast,
  matchFirstAgo,
  matchSimple,
];

function matchAt(s: Scanner, i: number): Match | null {
  for (const matcher of MATCHERS) {
    const found = matcher(s, i);
    if (found) return found;
  }
  return matchDate(s, i);
}

/** كل فترة في النص بتاريخيها من `today`، بترتيب ظهورها. */
export function readPeriods(text: string, today: string, options: ReadPeriodsOptions = {}): PeriodReading[] {
  const { text: cleaned, origins } = normalizeArabic(text);
  const s: Scanner = { tokens: tokenizeArabic(cleaned), today, dayMode: options.dayMode ?? "past" };
  const readings: PeriodReading[] = [];
  let i = 0;
  while (i < s.tokens.length) {
    const found = matchAt(s, i);
    const token = s.tokens[i];
    if (!found || !token) {
      i += 1;
      continue;
    }
    const last = s.tokens[found.next - 1];
    const start = origins[token.start] ?? 0;
    const end = last ? (origins[last.end - 1] ?? 0) + 1 : start;
    for (const span of found.spans) {
      readings.push({
        period: span.period,
        raw: text.slice(start, end),
        start,
        end,
        approximate: span.approximate === true,
        yearKnown: span.yearKnown !== false,
        sameLastYear: span.sameLastYear === true,
      });
    }
    i = found.next;
  }
  return readings;
}
