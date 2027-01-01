/**
 * المقارنة بين فترتين: «هل مبيعاتي أحسن من الشهر الماضي»، «ربح شهر 11 وشهر 12»، «قارنها بشهر 9».
 * الفترة التي يُقارَن بها ليست فترة السؤال؛ وإن خُلطتا خرج رقم صحيح لسؤال آخر.
 */
import type { AskCompare, AskPeriod } from "../contract.js";
import type { AskUnderstanding } from "../conversation.js";
import { ASK_QUESTIONS } from "../questions.js";
import { dayPeriod, monthOf, monthShifted, weekOf, yearPeriod } from "./calendar.js";
import type { PeriodReading } from "./periods.js";

/** أسئلة يقارن نصها المعتمد فترة بفترة. */
const COMPARING = new Set(
  ASK_QUESTIONS.filter(question =>
    question.requests.some(request => request.type === "measure" && request.compare !== undefined),
  ).map(question => question.id),
);
/** سؤال الرقم الواحد وتوأمه المقارن: المبيعات (85 ← 23) والربح (11 ← 12). */
const TWIN = new Map([
  [85, 23],
  [11, 12],
]);

export interface Comparison {
  questionIds: number[];
  period: AskPeriod | null;
  compare: AskCompare | null;
}

/** الفترة الجارية من نوع الفترة المذكورة: شهر ← هذا الشهر. */
function currentLike(period: AskPeriod, today: string): AskPeriod {
  if (period.kind === "day") return dayPeriod(today);
  if (period.kind === "week") return weekOf(today);
  return period.kind === "year" ? yearPeriod(Number(today.slice(0, 4))) : monthOf(today);
}

/** الشهر الماضي مع هذا الشهر: «السابقة» تقارن الأيام نفسها من الشهرين. */
function compareValue(period: AskPeriod, today: string): AskCompare {
  return period.kind === "month" && period.from === monthShifted(today, -1).from ? "previous" : period;
}

/** أسئلة تقارن، أو null إن كان في القائمة سؤال لا نص مقارنة له. */
export function comparingIds(ids: readonly number[]): number[] | null {
  const mapped = ids.map(id => (COMPARING.has(id) ? id : (TWIN.get(id) ?? null)));
  return mapped.every(id => id !== null) ? mapped.filter(id => id !== null) : null;
}

/** المقارنة في سؤال واحد، أو null إن لم تكن مقارنة. */
export function comparisonOf(
  text: string,
  readings: readonly PeriodReading[],
  ids: readonly number[],
  today: string,
): Comparison | null {
  const questionIds = ids.length > 0 ? comparingIds(ids) : null;
  const [first, second] = readings;
  const than = thanPeriod(text, readings, ids, today);
  if (than) return than;
  if (!questionIds || !first || readings.length > 2) return null;
  if (second) {
    if (first.period.kind !== second.period.kind) return null;
    const [older, newer] =
      first.period.to <= second.period.to ? [first.period, second.period] : [second.period, first.period];
    return {
      questionIds,
      period: newer,
      compare: older.to < (newer.from ?? "") ? olderValue(older, newer) : older,
    };
  }
  return null;
}

/** «أحسن من الشهر الماضي»، «أكثر من شهر 9»: المذكورة هي المقارَن بها، والسؤال عن الفترة الجارية. */
function thanPeriod(
  text: string,
  readings: readonly PeriodReading[],
  ids: readonly number[],
  today: string,
): Comparison | null {
  const [only] = readings;
  if (!only || readings.length > 1 || only.period.to >= today) return null;
  const against =
    /(?:^|\s)(?:عن|من|مع)\s*$/u.test(text.slice(0, only.start)) || /^(?:عن|من|مع)\s/u.test(only.raw);
  // «ربحي أكثر من شهر 9» تطابق «أعلى شهر ربحاً» (15)، وهي مقارنة ربح (12).
  const profitMonth = only.period.kind === "month";
  const questionIds = comparingIds(ids.map(id => (id === 15 && profitMonth ? 12 : id)));
  const compares = ids.some(id => COMPARING.has(id) || (id === 15 && profitMonth));
  if (!against || !questionIds || !compares) return null;
  return {
    questionIds,
    period: currentLike(only.period, today),
    compare: compareValue(only.period, today),
  };
}

/** شهر والذي قبله مباشرة: «السابقة»؛ وإلا الفترة نفسها. */
function olderValue(older: AskPeriod, newer: AskPeriod): AskCompare {
  const before = newer.kind === "month" && newer.from ? monthShifted(newer.from, -1).from : null;
  return older.kind === "month" && older.from === before ? "previous" : older;
}

/**
 * «مبيعات آخر 3 شهور كل شهر لحاله»: فهم لكل فترة، يُخطط ويُصاغ كل واحد وحده.
 * المقارنة بين فترتين جواب واحد، فلا تُقسم.
 */
export function splitByPeriod(understanding: AskUnderstanding): AskUnderstanding[] {
  const { periods, ...single } = understanding;
  if (!periods || periods.length < 2 || understanding.compare !== null) return [understanding];
  return periods.map(period => ({ ...single, period }));
}
