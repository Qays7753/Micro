/**
 * بداية «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح3): القسم 8 من
 * النصوص — عنوان، وسطر مهم واحد على الأكثر يُضغط، وثلاثة أمثلة — و«كل الأسئلة».
 *
 * السطر المهم من أولوية أول ما يحتاج انتباه صاحبه (تقرير الأولويات)، وتفاصيله
 * من أرقام الخادم نفسها في نداء واحد؛ لا رقم يُحسب هنا. المشروع بلا عمليات يرى
 * نص «لا بيانات أبداً» المعتمد بدل السطر المهم. دوال نقية: الشبكة في المتحكّم.
 */
import {
  ASK_QUESTIONS,
  ASK_REPORT_ROW_KEYS,
  composeSpecial,
  defaultPeriod,
  formatDuration,
  formatDate,
  formatMoney,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskNamesResponse,
  type AskQuestionGroup,
  type AskRow,
  type AskUnderstanding,
} from "@micro-domain/ask/index.js";
import { localDateDayNumber, localDatePlusDays } from "@micro-domain/shared/index.js";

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

/**
 * طلبات السطر المهم، بنداء واحد (حدّ الخادم 6): تقرير الأولويات، وتفصيل أول
 * ما يحتاج انتباه صاحبه من مواعيد الدفع (المتأخرة، ثم التي تحلّ في 7 أيام —
 * نافذة قاعدة الخادم نفسها)، والطلبات المتأخرة، وأقدم دين لنا، والرصيد.
 */
export function startRequests(today: string): AskFigureRequest[] {
  const oldest = { groupBy: "schedule", sort: "oldest", limit: 1 } as const;
  return [
    { type: "report", report: "priorities", period: defaultPeriod("today", today) },
    { type: "measure", measure: "overdue_payments", ...oldest },
    {
      type: "measure",
      measure: "due_payments",
      period: { kind: "range", from: today, to: localDatePlusDays(today, 7) ?? today },
      ...oldest,
    },
    {
      type: "measure",
      measure: "orders_value",
      filter: { orderStatus: "late" },
      groupBy: "order",
      sort: "oldest",
      limit: 1,
    },
    { type: "measure", measure: "receivables", groupBy: "person", sort: "oldest", limit: 1 },
    { type: "measure", measure: "balance" },
  ];
}

export interface ImportantLine {
  text: string;
  /** صفحة يفتحها الضغط. */
  page: string;
}

export type StartView =
  { kind: "empty"; text: string; button: string } | { kind: "start"; important: ImportantLine | null };

/** مدة بالأيام منذ تاريخ حتى اليوم: نص عربي كما في جمل المحرّك («5 أيام»، «شهران»). */
function durationSince(day: string, today: string): string | null {
  const from = localDateDayNumber(day);
  const now = localDateDayNumber(today);
  if (from === null || now === null || now < from) return null;
  return formatDuration(now - from);
}

const moneyOf = (row: AskRow | undefined): string | null => (row ? formatMoney(row.value.amount) : null);

/** أولوية تقرير الأولويات لها سطر معتمد، بالترتيب نفسه؛ ما لا نص له يُتجاوز. */
const LINE_PAGES = {
  payment_overdue: "/manage/payment-dates",
  payment_not_covered: "/manage/payment-dates",
  order_late: "/orders",
  receivable_old: "/manage/balances?tab=to_me",
} as const;

type LinedPriority = keyof typeof LINE_PAGES;

/** السطر المهم واحد على الأكثر: أول أولوية لها سطر معتمد وصفّ تفصيل في الأجوبة. */
export function importantLine(answers: readonly AskFigureAnswer[], today: string): ImportantLine | null {
  const [priorities, overdue, due, lateOrders, oldDebts, balance] = answers;
  const present = new Set((priorities?.rows ?? []).map(row => row.key));
  const first = (ASK_REPORT_ROW_KEYS.priorities as readonly string[]).find(
    (key): key is LinedPriority => present.has(key) && key in LINE_PAGES,
  );
  if (!first) return null;
  const detail = {
    payment_overdue: overdue,
    payment_not_covered: due,
    order_late: lateOrders,
    receivable_old: oldDebts,
  }[first]?.rows[0];
  const label = detail?.label;
  if (!detail || !label) return null;
  switch (first) {
    case "payment_overdue": {
      const since = detail.on ? durationSince(detail.on, today) : null;
      const money = moneyOf(detail);
      return since && money
        ? { text: `${label} متأخرة منذ ${since}: ${money}.`, page: LINE_PAGES[first] }
        : null;
    }
    case "payment_not_covered": {
      const money = moneyOf(detail);
      const balanceMoney = balance?.value ? formatMoney(balance.value.amount) : null;
      const date = detail.on ? formatDate(detail.on) : null;
      return money && balanceMoney && date
        ? { text: `${label} ${date}: ${money}، ورصيدك ${balanceMoney}.`, page: LINE_PAGES[first] }
        : null;
    }
    case "order_late": {
      const date = detail.on ? formatDate(detail.on) : null;
      return date ? { text: `طلب ${label} تجاوز موعده، وكان ${date}.`, page: LINE_PAGES[first] } : null;
    }
    case "receivable_old": {
      const since = detail.on ? durationSince(detail.on, today) : null;
      const money = moneyOf(detail);
      return since && money ? { text: `على ${label} ${money} منذ ${since}.`, page: LINE_PAGES[first] } : null;
    }
  }
}

/** المشروع بلا عمليات: نص القسم 4 المعتمد وزرّه؛ وإلا البداية بسطرها المهم. */
export function startView(
  names: AskNamesResponse,
  answers: readonly AskFigureAnswer[],
  today: string,
): StartView {
  if (names.firstOperationOn === null) {
    const line = composeSpecial("لا بيانات أبداً");
    return { kind: "empty", text: line?.text ?? "", button: line?.buttons[0] ?? "" };
  }
  return { kind: "start", important: importantLine(answers, today) };
}

/** عنوان سؤال من القائمة برقمه: يُعرض رسالة المستخدم حين يُختار عنوانه. */
export function questionTitle(id: number): string | undefined {
  return ASK_QUESTIONS.find(question => question.id === id)?.title;
}

/** فهم سؤال مختار من «كل الأسئلة»: السؤال برقمه لا بنصّه. */
export function questionUnderstanding(id: number): AskUnderstanding {
  return {
    kind: "question",
    source: "micro",
    confident: true,
    questionIds: [id],
    period: null,
    compare: null,
    filter: {},
    params: {},
    operations: [],
    topic: null,
    choice: null,
    unread: [],
  };
}

export interface QuestionGroupView {
  group: AskQuestionGroup;
  title: string;
  items: ReadonlyArray<{ id: number; title: string }>;
}

/** الأسئلة الـ92 بأقسامها، وبحث في العنوان (بتطبيع الهمزة والتاء المربوطة والياء). */
export function groupQuestions(search: string): QuestionGroupView[] {
  const needle = normalize(search);
  const groups = new Map<AskQuestionGroup, Array<{ id: number; title: string }>>();
  for (const question of ASK_QUESTIONS) {
    if (needle && !normalize(question.title).includes(needle)) continue;
    groups.set(question.group, [
      ...(groups.get(question.group) ?? []),
      { id: question.id, title: question.title },
    ]);
  }
  return [...groups].map(([group, items]) => ({ group, title: GROUP_TITLES[group], items }));
}

function normalize(text: string): string {
  return text
    .replace(/[أإآ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي")
    .replace(/[ًٌٍَُِّْ]/gu, "")
    .trim();
}
