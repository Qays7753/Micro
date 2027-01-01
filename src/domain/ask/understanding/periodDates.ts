/**
 * التواريخ المفردة في الفترات: الشهر باسمه أو رقمه، واليوم باسم يوم الأسبوع،
 * والتاريخ الكامل، و«25 ديسمبر»، ومن–إلى، و«رمضان» الفترة التقريبية.
 * الشهر بلا سنة: أقرب شهر مضى في السؤال، والاتجاه المذكور يغيّره.
 */
import { isValidLocalDate } from "../../shared/index.js";
import type { AskPeriod } from "../contract.js";
import {
  dateOf,
  dayPeriod,
  monthPeriod,
  nearestWeekday,
  partsOf,
  previousWeekday,
  yearPeriod,
} from "./calendar.js";
import { currencyOf } from "./currencies.js";
import {
  DAY_HEADS,
  FIRST_WORDS,
  FROM_WORDS,
  MONTH_NAMES,
  MONTH_WORDS,
  RAMADAN,
  RAMADAN_WORDS,
  TO_WORDS,
  WEEKDAY_INDEX,
} from "./periodWords.js";
import {
  at,
  directionAt,
  is,
  match,
  numberAt,
  type Direction,
  type Match,
  type Scanner,
  type MatchSpan,
  word,
  yearAt,
} from "./periodScan.js";

const MIN_MONTH = 1;
const MAX_MONTH = 12;
const MIN_DAY = 1;
const MAX_DAY = 31;

interface MonthMatch {
  month: number;
  next: number;
}

/** اسم شهر بكلماته: «كانون الثاني» كلمتان، و«ايلول» واحدة. */
function monthNameAt(s: Scanner, index: number): MonthMatch | null {
  for (const name of MONTH_NAMES) {
    const tokens = name.tokens;
    // «بأذار» و«كانون الثاني» و«لتشرين الثاني»: بادئة لاصقة على أول كلمة من اسم الشهر.
    if (
      tokens.every((token, offset) =>
        offset === 0 ? is(new Set([token]), word(s, index)) : word(s, index + offset) === token,
      )
    ) {
      return { month: name.month, next: index + tokens.length };
    }
  }
  return null;
}

/** «شهر 9» و«شهر 11». */
function monthNumberAt(s: Scanner, index: number): MonthMatch | null {
  if (!at(s, index, MONTH_WORDS)) return null;
  const month = numberAt(s, index + 1);
  if (month === null || month < MIN_MONTH || month > MAX_MONTH) return null;
  return { month, next: index + 2 };
}

/** سنة الشهر من الاتجاه والسنة المذكورة. */
function monthYear(month: number, direction: Direction, today: string, explicit: number | null): number {
  const { year: thisYear, month: thisMonth } = partsOf(today);
  if (explicit !== null) return explicit;
  if (direction === "future") return month > thisMonth ? thisYear : thisYear + 1;
  if (direction === "past") return month < thisMonth ? thisYear : thisYear - 1;
  return month <= thisMonth ? thisYear : thisYear - 1;
}

function matchMonth(s: Scanner, i: number, found: MonthMatch | null): Match | null {
  if (!found) return null;
  const dir = directionAt(s, found.next);
  const explicit = yearAt(s, dir.next);
  const year = monthYear(found.month, dir.direction, s.today, explicit);
  const next = explicit === null ? dir.next : dir.next + 1;
  return match(i, next, monthPeriod(year, found.month));
}

/** يوم باسم يوم الأسبوع: أقرب ماضٍ أو قادم حسب النمط، والاتجاه المذكور يغلبه. */
function matchWeekday(s: Scanner, i: number): Match | null {
  const text = word(s, i);
  if (text === null) return null;
  const weekday =
    WEEKDAY_INDEX.get(text) ?? (text.startsWith("ال") ? WEEKDAY_INDEX.get(text.slice(2)) : undefined);
  if (weekday === undefined) return null;
  const dir = directionAt(s, i + 1);
  const date =
    dir.direction === "future"
      ? nearestWeekday(s.today, weekday, "future")
      : dir.direction === "past"
        ? previousWeekday(s.today, weekday)
        : nearestWeekday(s.today, weekday, s.dayMode);
  return match(i, dir.next, dayPeriod(date));
}

interface DateToken {
  year: number | null;
  month: number;
  day: number;
}

function parseDateToken(text: string): DateToken | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  if (slash)
    return { year: slash[3] ? Number(slash[3]) : null, month: Number(slash[2]), day: Number(slash[1]) };
  return null;
}

/** يوم وشهر بلا سنة: أقرب ماضٍ منهما. */
function nearestPastYear(month: number, day: number, today: string): number {
  const { year, month: thisMonth, day: thisDay } = partsOf(today);
  const passed = month < thisMonth || (month === thisMonth && day <= thisDay);
  return passed ? year : year - 1;
}

function dayMatch(s: Scanner, first: number, next: number, parts: DateToken): Match | null {
  const year = parts.year ?? nearestPastYear(parts.month, parts.day, s.today);
  const date = dateOf(year, parts.month, parts.day);
  if (!isValidLocalDate(date)) return null;
  // «20/1» قالها في 15/1: هذا اليوم لم يأت بعد في هذه السنة، فقد يعني السنة الماضية أو غلطاً؛ لا يُخمَّن.
  const futureThisYear =
    parts.year === null && dateOf(partsOf(s.today).year, parts.month, parts.day) > s.today;
  return match(first, next, dayPeriod(date), { yearKnown: !futureThisYear });
}

/** «25/12» و«2027-01-10» و«25/12/2026». */
function matchDateToken(s: Scanner, i: number): Match | null {
  const text = word(s, i);
  const parts = text === null ? null : parseDateToken(text);
  return parts ? dayMatch(s, i, i + 1, parts) : null;
}

/** «25 ديسمبر» و«25 كانون الأول 2026». */
function matchDayMonth(s: Scanner, i: number): Match | null {
  const day = numberAt(s, i);
  if (day === null) return null;
  const found = monthNameAt(s, i + 1);
  if (!found) return null;
  const explicit = yearAt(s, found.next);
  const next = explicit === null ? found.next : found.next + 1;
  return dayMatch(s, i, next, { year: explicit, month: found.month, day });
}

/* ---------- من تاريخ إلى تاريخ ---------- */

interface RangeEnd {
  year: number | null;
  month: number;
  /** الشهر مذكور مع اليوم، لا مأخوذ من الشهر الجاري. */
  monthNamed: boolean;
  day: number;
  next: number;
}

/** طرف مدى: رقم يوم في هذا الشهر، أو تاريخ كامل، أو «25 ديسمبر». */
function rangeEndAt(s: Scanner, i: number): RangeEnd | null {
  const text = word(s, i);
  const date = text === null ? null : parseDateToken(text);
  if (date) return { year: date.year, month: date.month, monthNamed: true, day: date.day, next: i + 1 };
  const day = numberAt(s, i);
  if (day === null) return null;
  const found = monthNameAt(s, i + 1);
  if (found) return { year: null, month: found.month, monthNamed: true, day, next: found.next };
  return { year: null, month: partsOf(s.today).month, monthNamed: false, day, next: i + 1 };
}

/** بلا سنة: أقرب مرة مضى فيها المدى كله؛ فإن كان آخره بعد اليوم فالسنة الماضية. */
function rangeYear(from: RangeEnd, to: RangeEnd, today: string): number {
  const { year: thisYear } = partsOf(today);
  const year = to.year ?? from.year ?? thisYear;
  if (to.year !== null || from.year !== null) return year;
  return dateOf(year, to.month, to.day) <= today ? year : year - 1;
}

function rangePeriod(from: RangeEnd, to: RangeEnd, today: string): AskPeriod | null {
  // «من 1 ل 10 تشرين الثاني»: أول الطرفين بلا شهر يأخذ شهر الثاني.
  const first =
    from.monthNamed || to.monthNamed ? (from.monthNamed ? from : { ...from, month: to.month }) : from;
  const year = rangeYear(first, to, today);
  const end = dateOf(year, to.month, to.day);
  // «من 25/12 الى 5/1» بلا سنة: أوله في السنة التي قبلها.
  const crosses = first.year === null && dateOf(year, first.month, first.day) > end;
  const start = dateOf(crosses ? year - 1 : year, first.month, first.day);
  if (!isValidLocalDate(start) || !isValidLocalDate(end) || start > end) return null;
  return { kind: "range", from: start, to: end };
}

/** «من 1 ل 10» و«من 5/1 الى 10/1» و«من 25 ديسمبر الى 31 ديسمبر» و«من أول 3 أيام». */
function matchRange(s: Scanner, i: number): Match | null {
  const between = word(s, i) === "بين";
  if (!between && !at(s, i, FROM_WORDS)) return null;
  if (!between && at(s, i + 1, FIRST_WORDS)) return matchFirstDays(s, i);
  const from = rangeEndAt(s, i + 1);
  if (!from || !rangeJoined(s, from.next, between)) return null;
  const to = rangeEndAt(s, from.next + 1);
  const period = to && rangePeriod(from, to, s.today);
  if (!period || !to) return null;
  // «من 1 ل 15 الشهر»: كلمة «الشهر» بعده توضيح للمدى لا فترة ثانية.
  const clarified = at(s, to.next, MONTH_WORDS) && !at(s, to.next + 1, TO_WORDS);
  return match(i, clarified ? to.next + 1 : to.next, period);
}

/** «بين 1/12 و 15/12»: الطرفان بعد «بين» تصلهما الواو، وبعد «من» تصلهما «إلى». */
function rangeJoined(s: Scanner, i: number, between: boolean): boolean {
  return between ? word(s, i) === "و" : at(s, i, TO_WORDS);
}

/** «من أول 3 أيام»: من أول الشهر الجاري إلى اليوم الثالث. */
function matchFirstDays(s: Scanner, i: number): Match | null {
  const count = numberAt(s, i + 2);
  if (count === null) return null;
  const month = partsOf(s.today).month;
  const period = rangePeriod(
    { year: null, month, monthNamed: false, day: 1, next: 0 },
    { year: null, month, monthNamed: false, day: count, next: 0 },
    s.today,
  );
  return period ? match(i, i + 4, period) : null;
}

/* ---------- رمضان ---------- */

function ramadanYears(today: string): { past: number | null; future: number | null } {
  const years = Object.keys(RAMADAN)
    .map(Number)
    .sort((left, right) => left - right);
  const past = years.filter(year => (RAMADAN[year]?.to ?? "") < today).at(-1) ?? null;
  const future = years.find(year => (RAMADAN[year]?.from ?? "") > today) ?? null;
  return { past, future };
}

/** «رمضان الماضي» و«رمضان» و«رمضان 2027»: تاريخان تقريبيان، والسنة معروفة فقط إن حُدّدت. */
function matchRamadan(s: Scanner, i: number): Match | null {
  if (!is(RAMADAN_WORDS, word(s, i))) return null;
  return ramadanAt(s, i);
}

/** «رمضان» بعد «شهر»: «شهر رمضان» و«بشهر رمضان» فترة رمضان نفسها، وتُستهلك «شهر» معها. */
export function ramadanAt(s: Scanner, i: number): Match | null {
  const dir = directionAt(s, i + 1);
  const explicit = yearAt(s, dir.next);
  const next = explicit === null ? dir.next : dir.next + 1;
  const { past, future } = ramadanYears(s.today);
  const year =
    explicit ?? (dir.direction === "future" ? future : dir.direction === "past" ? past : (future ?? past));
  const dates = year === null ? undefined : RAMADAN[year];
  if (!dates) return null;
  const span: MatchSpan = {
    period: { kind: "range", ...dates },
    approximate: true,
    yearKnown: dir.direction !== null || explicit !== null,
  };
  return { next, spans: [span] };
}

/** «مبيعات 2026»: سنة وحدها. «ب 2026» و«2026 دينار» مبلغ. */
function matchBareYear(s: Scanner, i: number): Match | null {
  const year = yearAt(s, i);
  const next = word(s, i + 1);
  if (year === null || word(s, i - 1) === "ب" || (next !== null && currencyOf(next) !== null)) return null;
  return match(i, i + 1, yearPeriod(year));
}

/** اليوم الذي يعنيه «يوم N»: رقم اليوم في الشهر الجاري إن كان قد مضى (أو سيأتي في الطلب)،
 *  وإلا في الشهر المجاور؛ ويعود `inThisMonth` لتُعلم النتيجة هل الشهر مذكور أم مستنتج. */
function bareDayDate(
  today: string,
  day: number,
  dayMode: "past" | "future",
): { date: string; inThisMonth: boolean } | null {
  const { year, month, day: todayDay } = partsOf(today);
  const inThisMonth = dayMode === "future" ? day >= todayDay : day <= todayDay;
  const shifted = month + (inThisMonth ? 0 : dayMode === "future" ? 1 : -1);
  // الشهر المجاور: 13 يصير 1 من السنة التالية، و0 يصير 12 من السنة الماضية.
  const wrappedYear = shifted > MAX_MONTH ? year + 1 : shifted < MIN_MONTH ? year - 1 : year;
  const wrappedMonth = shifted > MAX_MONTH ? MIN_MONTH : shifted < MIN_MONTH ? MAX_MONTH : shifted;
  const date = dateOf(wrappedYear, wrappedMonth, day);
  return isValidLocalDate(date) ? { date, inThisMonth } : null;
}

/** «يوم 12» و«تاريخ 12»: رقم يوم بلا شهر — أقرب ماضٍ في التسجيل وأقرب قادم في الطلب.
 *  الشهر غير مذكور: إن كان الرقم في الشهر الجاري قبل اليوم (أو بعده في الطلب) فالشهر معلوم،
 *  وإلا فالشهر مُستنتج («تأكّد منه»). «يوم 12 دينار» مبلغ لا تاريخ. */
function matchBareDay(s: Scanner, i: number): Match | null {
  if (!at(s, i, DAY_HEADS)) return null;
  const day = numberAt(s, i + 1);
  const after = word(s, i + 2);
  if (day === null || day < MIN_DAY || day > MAX_DAY) return null;
  if (after !== null && currencyOf(after) !== null) return null;
  const resolved = bareDayDate(s.today, day, s.dayMode);
  return resolved ? match(i, i + 2, dayPeriod(resolved.date), { yearKnown: resolved.inThisMonth }) : null;
}

/** التواريخ المفردة، مرتبة من الأخص إلى الأعم. */
export function matchDate(s: Scanner, i: number): Match | null {
  return (
    matchRange(s, i) ??
    matchRamadan(s, i) ??
    matchDayMonth(s, i) ??
    matchDateToken(s, i) ??
    matchMonth(s, i, monthNameAt(s, i)) ??
    matchMonth(s, i, monthNumberAt(s, i)) ??
    matchBareDay(s, i) ??
    matchWeekday(s, i) ??
    matchBareYear(s, i)
  );
}
