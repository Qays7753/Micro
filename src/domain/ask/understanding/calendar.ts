/**
 * حساب الفترات من تاريخ — خالص بلا كائن Date.
 * كل الحساب من نواة `src/domain/shared` (إزاحة أيام وشهور، آخر شهر، فهرس اليوم).
 * الأسبوع يبدأ الأحد، كما في شاشة الطلبات اليوم. المال والفترات بتوقيت عمّان،
 * والتاريخ هنا `YYYY-MM-DD` مدخل صريح.
 */
import {
  localDateMonthEnd,
  localDatePlusDays,
  localDatePlusMonthsClamped,
  localDateWeekdayIndex,
} from "../../shared/index.js";
import type { AskPeriod } from "../contract.js";

export interface YearMonthDay {
  year: number;
  month: number;
  day: number;
}

export function partsOf(date: string): YearMonthDay {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

export function dateOf(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shift(date: string, days: number): string {
  return localDatePlusDays(date, days) ?? date;
}

export function dayPeriod(date: string): AskPeriod {
  return { kind: "day", from: date, to: date };
}

/** أول الشهر إلى آخره. */
export function monthPeriod(year: number, month: number): AskPeriod {
  const from = dateOf(year, month, 1);
  return { kind: "month", from, to: localDateMonthEnd(from.slice(0, 7)) ?? from };
}

export function yearPeriod(year: number): AskPeriod {
  return { kind: "year", from: dateOf(year, 1, 1), to: dateOf(year, 12, 31) };
}

/** الشهر الذي فيه التاريخ. */
export function monthOf(date: string): AskPeriod {
  const { year, month } = partsOf(date);
  return monthPeriod(year, month);
}

/** الأسبوع من الأحد إلى السبت الذي فيه التاريخ. */
export function weekOf(date: string): AskPeriod {
  const from = shift(date, -(localDateWeekdayIndex(date) ?? 0));
  return { kind: "week", from, to: shift(from, 6) };
}

/** أول الشهر بعد `months` من الشهر الذي فيه التاريخ (السالب للماضي). */
export function monthShifted(date: string, months: number): AskPeriod {
  const first = shift(date, -(partsOf(date).day - 1));
  const from = localDatePlusMonthsClamped(first, months) ?? first;
  return monthPeriod(partsOf(from).year, partsOf(from).month);
}

/** أقرب يوم أسبوع ماضٍ (اليوم نفسه يدخل) أو قادم (بعد اليوم). */
export function nearestWeekday(date: string, weekday: number, direction: "past" | "future"): string {
  const today = localDateWeekdayIndex(date) ?? 0;
  const forward = (weekday - today + 7) % 7;
  if (direction === "future") return shift(date, forward === 0 ? 7 : forward);
  return shift(date, -((today - weekday + 7) % 7));
}

/** اليوم الذي قبله بأسابيع: «الأحد الماضي» حين اليوم أحد يعود الأسبوع السابق. */
export function previousWeekday(date: string, weekday: number): string {
  const today = localDateWeekdayIndex(date) ?? 0;
  const back = (today - weekday + 7) % 7;
  return shift(date, back === 0 ? -7 : -back);
}

/** آخر `count` يوماً بما فيها اليوم. */
export function lastDays(date: string, count: number): AskPeriod {
  return { kind: "last_days", from: shift(date, -(count - 1)), to: date };
}

/** منذ أول عملية مسجّلة حتى اليوم: البداية غير معروفة هنا (`from = null`). */
export function sinceStart(date: string): AskPeriod {
  return { kind: "since_start", from: null, to: date };
}

/** من اليوم إلى آخر الشهر. */
export function restOfMonth(date: string): AskPeriod {
  const month = monthOf(date);
  return { kind: "range", from: date, to: month.to };
}
