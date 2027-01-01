/**
 * بداية «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح3): القسم 8 من
 * النصوص — عنوان، وسطر مهم واحد على الأكثر يُضغط، وثلاثة أمثلة — و«كل الأسئلة».
 *
 * السطر المهم من أولوية أول ما يحتاج انتباه صاحبه (تقرير الأولويات)، وتفاصيله
 * من أرقام الخادم نفسها؛ لا رقم يُحسب هنا. المشروع بلا عمليات يرى نص «لا بيانات
 * أبداً» المعتمد بدل البداية. دوال نقية: الشبكة في المتحكّم.
 */
import {
  ASK_QUESTIONS,
  defaultPeriod,
  localDateDayNumber as _unused,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskNamesResponse,
  type AskQuestionGroup,
  type AskRow,
} from "@micro-domain/ask/index.js";
import { formatDate, formatMoney } from "@micro-domain/ask/index.js";
import { displayDate } from "./askQuestion";

/** القسم 8 حرفياً. */
export const START_TITLE = "كيف أساعدك اليوم؟";
export const EXAMPLE_FIGURE = "كم صافي الربح هذا الشهر؟";
export const EXAMPLE_RECORD = "سجّل مصروفاً";
export const EXAMPLE_ADVICE = "كيف أزيد ربحي؟";
export const ALL_QUESTIONS = "كل الأسئلة";

/** أقسام الأسئلة الـ92 بأسمائها للعرض (لا نص معتمد لها — أسئلة للمالك). */
export const GROUP_TITLES: Readonly<Record<AskQuestionGroup, string>> = {
  balance: "الرصيد",
  profit: "الربح",
  sales: "المبيعات",
  expenses: "المصاريف",
  receivables: "المستحقات لك",
  payables: "ما عليك",
  orders: "الطلبات",
  products: "المنتجات",
  people: "الزبائن والموردون",
  owner: "مال المالك",
  overview: "نظرة عامة",
};

/** الطلبات التي تحمل تفاصيل السطر المهم (نداء واحد مع الأولويات). */
export const START_REQUESTS: readonly AskFigureRequest[] = [
  { type: "report", report: "priorities" },
  { type: "measure", measure: "overdue_payments", groupBy: "schedule", sort: "oldest" },
  { type: "measure", measure: "due_payments", groupBy: "schedule", sort: "oldest" },
  { type: "measure", measure: "orders_value", filter: { orderStatus: "late" } },
  { type: "measure", measure: "receivables", groupBy: "person", sort: "oldest" },
  { type: "measure", measure: "balance" },
];

export interface ImportantLine {
  text: string;
  /** صفحة يفتحها الضغط. */
  page: string;
}

export type StartView =
  | { kind: "empty" }
  | { kind: "start"; important: ImportantLine | null };

/** مدة بالأيام منذ تاريخ حتى اليوم: نص عربي كما في جمل المحرّك («3 أيام»، «شهران»). */
function durationSince(day: string, today: string): string | null {
  const from = localDateDayNumber(day);
  const now = localDateDayNumber(today);
  if (from === null || now === null || now < from) return null;
  return formatDuration(now - from);
}

const row = (answer: AskFigureAnswer | undefined): AskRow | undefined => answer?.rows[0];

/** السطر المهم واحد على الأكثر: أول أولوية لها تفصيل في الأجوبة. */
export function importantLine(answers: readonly AskFigureAnswer[], today: string): ImportantLine | null {
  const [priorities, overdue, due, lateOrders, oldDebts, balance] = answers;
  const first = priorities?.rows[0]?.key ?? null;
  const amount = (value: AskRow | undefined) => (value ? formatMoney(value.value.amount) : null);
  switch (first) {
    case "payment_overdue": {
      const detail = row(overdue);
      const since = detail?.on ? durationSince(detail.on, today) : null;
      if (!detail?.label || !since || amount(detail) === null) return null;
      return {
        text: `${detail.label} متأخرة منذ ${since}: ${amount(detail)}.`,
        page: "/manage/payment-dates",
      };
    }
    case "payment_not_covered": {
      const detail = row(due);
      const money = amount(detail);
      const balanceText = balance?.value ? formatMoney(balance.value.amount) : null;
      if (!detail?.label || !detail.on || money === null || balanceText === null) return null;
      return {
        text: `${detail.label} ${formatDate(detail.on)}: ${money}، ورصيدك ${balanceText}.`,
        page: "/manage/payment-dates",
      };
    }
    case "order_late": {
      const detail = row(lateOrders);
      if (!detail?.label || !detail.on) return null;
      return { text: `طلب ${detail.label} تجاوز موعده، وكان ${formatDate(detail.on)}.`, page: "/manage/tracker" };
    }
    case "receivable_old": {
      const detail = row(oldDebts);
      const since = detail?.on ? durationSince(detail.on, today) : null;
      const money = amount(detail);
      if (!detail?.label || !since || money === null) return null;
      return { text: `على ${detail.label} ${money} منذ ${since}.`, page: "/manage/balances?tab=to_me" };
    }
    default:
      return null;
  }
}

export function startView(names: AskNamesResponse, answers: readonly AskFigureAnswer[], today: string): StartView {
  if (names.firstOperationOn === null) return { kind: "empty" };
  return { kind: "start", important: importantLine(answers, today) };
}

/** الأسئلة الـ92 مرتبة بأقسامها، مع بحث في العنوان (بلا/مع تطبيع بسيط للهمزة والتاء المربوطة). */
export function groupQuestions(search: string): Array<{ group: AskQuestionGroup; title: string; items: typeof ASK_QUESTIONS }> {
  const needle = normalize(search);
  const groups = new Map<AskQuestionGroup, typeof ASK_QUESTIONS>();
  for (const question of ASK_QUESTIONS) {
    if (needle && !normalize(question.title).includes(needle)) continue;
    const list = groups.get(question.group) ?? [];
    groups.set(question.group, [...list, question]);
  }
  return [...groups.entries()].map(([group, items]) => ({ group, title: GROUP_TITLES[group], items }));
}

function normalize(text: string): string {
  return text
    .replace(/[أإآ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي")
    .replace(/[ًٌٍَُِّْ]/gu, "")
    .trim();
}

/** فترة هذا الأسبوع من نواة التاريخ (لمواعيد الدفع القادمة في السطر المهم). */
export function thisWeek(today: string) {
  return defaultPeriod("this_week", today);
}

export { displayDate };
