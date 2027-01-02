/**
 * سطور `CONTEXT` لطلب الفهم (أمر «اسأل مايكرو» 2/1/2027، البند أ2): ما يكتبه
 * مايكرو قبل كتلة البيانات، محسوباً بتوقيت عمّان من «اليوم» الذي مرّره المسار
 * (`ammanDateString`). النموذج ينسخ منه التواريخ ولا يحسبها.
 *
 *  - الأيام: اليوم (أمس/غداً)، وستة أيام ماضية، وسبعة قادمة.
 *  - الأسابيع (سبت–جمعة)، والأشهر، والسنين: الحالي والسابق.
 *  - أربعة أسطر عند الحاجة فقط: شهر ذكره المستخدم وقرأه مايكرو، والسؤال السابق،
 *    والمسودات المفتوحة، وسؤال المساعد.
 * دالة خالصة: نفسها تبني طلباً حقيقياً ومثالاً تعليمياً.
 */
import type {
  AskAdvisorQuestion,
  AskOperationDraft,
  AskPeriod,
  AskPreviousQuestion,
} from "../../../../../../src/domain/ask/conversation.js";
import { localDateMonthEnd, localDatePlusDays, localDatePlusMonthsClamped } from "../../../../../../src/domain/shared/index.js";
import { localDateWeekdayIndex } from "../../../../../../src/domain/shared/numeric.js";

/** أسماء الشهور كما تُكتب في سطر الشهر المذكور (بهمزاتها). */
export const AMMAN_MONTH_NAMES: readonly string[] = [
  "كانون الثاني",
  "شباط",
  "آذار",
  "نيسان",
  "أيار",
  "حزيران",
  "تموز",
  "آب",
  "أيلول",
  "تشرين أول",
  "تشرين ثاني",
  "كانون الأول",
];

/** اسم الشهر الذي يبدأ فيه تاريخ `YYYY-MM-DD`، أو null. */
export function ammanMonthName(monthStart: string): string | null {
  if (!/^\d{4}-\d{2}-01$/.test(monthStart)) return null;
  const month = Number(monthStart.slice(5, 7));
  return AMMAN_MONTH_NAMES[month - 1] ?? null;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** اليوم بأسبوعه: `Sat 2027-01-09`، أو null لتاريخ غير صالح. */
export function contextDay(date: string): string | null {
  const index = localDateWeekdayIndex(date);
  return index === null ? null : `${WEEKDAY_SHORT[index]} ${date}`;
}

const shift = (date: string, days: number): string => localDatePlusDays(date, days) ?? date;

/** فترة من تاريخين: `from..to`، والنهاية آخر يوم في الشهر أو السنة. */
function rangeText(from: string, to: string): string {
  return `${from}..${to}`;
}

export interface UnderstandContextInput {
  /** اليوم بتوقيت عمّان `YYYY-MM-DD`. */
  today: string;
  /** شهر ذكره المستخدم وقرأه مايكرو: اسمه وأوله وآخره. */
  namedMonth: { name: string; from: string; to: string } | null;
  /** السؤال السابق الذي أجاب عنه مايكرو. */
  previousQuestion: AskPreviousQuestion | null;
  /** المسودات المفتوحة، مرقّمة 1..N بالترتيب. */
  drafts: readonly AskOperationDraft[];
  /** سؤال المساعد الأخير. */
  advisor: AskAdvisorQuestion | null;
  /** الرسالة السابقة للمستخدم (منظّفة)، أو null. */
  recent: string | null;
}

/** نص الفترة في سطر السؤال السابق: `2027-01-01..2027-01-31`، أو «بلا فترة». */
export function previousQuestionPeriodText(period: AskPeriod | null): string {
  if (period === null) return "بلا فترة";
  const from = period.from ?? period.to;
  return rangeText(from, period.to);
}

/** سطر مسودة مفتوحة: `draft 1: sale, amount 9` بالحقول المعبأة فقط، والمبالغ بالدينار. */
export function draftLine(no: number, draft: AskOperationDraft): string {
  const parts: string[] = [draft.type];
  const dinars = (fils: number): string => (fils % 1000 === 0 ? String(fils / 1000) : (fils / 1000).toString());
  if (draft.amountFils !== null) parts.push(`amount ${dinars(draft.amountFils)}`);
  if (draft.unitPriceFils !== null) parts.push(`unit_price ${dinars(draft.unitPriceFils)}`);
  if (draft.quantityMilli !== null) parts.push(`quantity ${draft.quantityMilli / 1000}`);
  if (draft.paidFils !== null) parts.push(`paid ${dinars(draft.paidFils)}`);
  if (draft.category !== null) parts.push(`category ${draft.category}`);
  if (draft.personName !== null) parts.push(`person ${draft.personName}`);
  if (draft.itemName !== null) parts.push(`item ${draft.itemName}`);
  if (draft.box !== null) parts.push(`box ${draft.box}`);
  if (draft.toBox !== null) parts.push(`to_box ${draft.toBox}`);
  if (draft.effectiveOn !== null) parts.push(`date ${draft.effectiveOn}`);
  return `draft ${no}: ${parts.join(", ")}`;
}

/** سطر سؤال المساعد: `advisor asked (big_purchase): كم القسط الشهري؟` */
export function advisorLine(advisor: AskAdvisorQuestion | null): string | null {
  if (advisor === null) return null;
  const question = advisor.question.replace(/[【】\n\r]/g, " ").trim().slice(0, 200);
  return `advisor asked (${advisor.topic}): ${question}`;
}

/**
 * أسطر `CONTEXT` كاملة، أولها الكلمة نفسها. الحساب على تاريخ «اليوم» المحلي
 * وحده (لا لحظة ولا منصة زمنية)، فالنتيجة واحدة لكل يوم بتوقيت عمّان.
 */
export function understandContextLines(input: UnderstandContextInput): string[] {
  const today = input.today;
  const yesterday = shift(today, -1);
  const tomorrow = shift(today, 1);
  const todayDay = contextDay(today);
  const lastDays: string[] = [];
  for (let offset = -6; offset <= -1; offset += 1) {
    const day = contextDay(shift(today, offset));
    if (day !== null) lastDays.push(day);
  }
  const nextDays: string[] = [];
  for (let offset = 1; offset <= 7; offset += 1) {
    const day = contextDay(shift(today, offset));
    if (day !== null) nextDays.push(day);
  }
  /* الأسبوع في مايكرو من السبت إلى الجمعة: إزاحة اليوم عن السبت. */
  const weekdayIndex = localDateWeekdayIndex(today) ?? 0;
  const sinceSaturday = (weekdayIndex + 1) % 7;
  const weekStart = shift(today, -sinceSaturday);
  const lastWeekStart = shift(weekStart, -7);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = localDateMonthEnd(today.slice(0, 7)) ?? today;
  const lastMonthStart = localDatePlusMonthsClamped(monthStart, -1) ?? monthStart;
  const lastMonthEnd = localDateMonthEnd(lastMonthStart.slice(0, 7)) ?? monthStart;
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const yearEnd = `${today.slice(0, 4)}-12-31`;
  const lastYearStart = `${Number(today.slice(0, 4)) - 1}-01-01`;
  const lastYearEnd = `${Number(today.slice(0, 4)) - 1}-12-31`;
  const lines = [
    "CONTEXT",
    `today ${todayDay}; yesterday ${yesterday}; tomorrow ${tomorrow}`,
    `last days: ${lastDays.join(", ")}`,
    `next days: ${nextDays.join(", ")}`,
    `this week ${rangeText(weekStart, shift(weekStart, 6))}; last week ${rangeText(lastWeekStart, shift(lastWeekStart, 6))}`,
    `this month ${rangeText(monthStart, monthEnd)}; last month ${rangeText(lastMonthStart, lastMonthEnd)}`,
    `this year ${rangeText(yearStart, yearEnd)}; last year ${rangeText(lastYearStart, lastYearEnd)}`,
  ];
  if (input.namedMonth !== null) lines.push(`${input.namedMonth.name} ${rangeText(input.namedMonth.from, input.namedMonth.to)}`);
  if (input.previousQuestion !== null)
    lines.push(`previous question: ${input.previousQuestion.id}, ${previousQuestionPeriodText(input.previousQuestion.period)}`);
  input.drafts.forEach((draft, index) => lines.push(draftLine(index + 1, draft)));
  const advisor = advisorLine(input.advisor);
  if (advisor !== null) lines.push(advisor);
  return lines;
}
