/**
 * من رسالة إلى جواب (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح2): الطريق
 * نص ← فهم (`understandMessage`) ← `splitByPeriod` ← `planQuestion` ←
 * POST /api/ask/figures ← `composeAnswer`. كل الأرقام من الخادم وكل الجمل من
 * النصوص المعتمدة؛ لا حساب مالي هنا ولا نص يُختلق.
 *
 * نقية بلا DOM: الشبكة بحقن (`postFigures`) فتُختبر بلا شبكة. الكلمات التي لا
 * يحملها جواب الخادم تُوضع من أجوبة الأرقام نفسها، وما لا قيمة له يُترك غائباً
 * فيظهر «لا أعرف جواب هذا السؤال بعد» (قرار المراجعة قبل دمج الفهم).
 */
import {
  ASK_QUESTIONS,
  composeAnswer,
  defaultPeriod,
  composeSpecial,
  composeTerm,
  formatDate,
  howToUse,
  periodLabel,
  planQuestion,
  readAmounts,
  splitByPeriod,
  type AskChoice,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskFilter,
  type AskLastAnswer,
  type AskNamesResponse,
  type AskOperationRef,
  type AskPeriod,
  type AskQuestionNeed,
  type AskReportParams,
  type AskSpecialCase,
  type AskUnderstanding,
  type ComposedLine,
  type HowToKey,
  type TermKey,
} from "@micro-domain/ask/index.js";
import { isOfflineError, isSignedOutError } from "./askApi";

/** سياق الأسئلة: أسماء المشروع، واليوم، وآخر جواب للمتابعة، وأسماء المفاتيح بالعربية. */
export interface AskQuestionContext {
  names: AskNamesResponse;
  today: string;
  lastAnswer: AskLastAnswer | null;
  /** أسماء بالعربية لمفاتيح الخادم: أنواع المصروف والصناديق. */
  labels: Readonly<Record<string, string>>;
}

export interface AskFiguresPort {
  postFigures(requests: AskFigureRequest[]): Promise<{ answers: AskFigureAnswer[] }>;
}

/** جواب سؤال واحد من القائمة. */
export interface AskAnswerItem {
  questionId: number;
  period: AskPeriod | null;
  /** اسم الفترة كما يُعرض، والسابقة عند المقارنة. */
  periodText: string | null;
  previousText: string | null;
  text: string;
  state: string | null;
  /** التنبيهات المرافقة: جمل «ما ينقص البيانات» من القسم 2. */
  notes: ComposedLine[];
  buttons: string[];
  operations: AskOperationRef[];
  operationsTotal: number;
  /** سؤال وضع اليوم ذُكر معه فترة: جوب عن اليوم فقط. */
  todayOnly: boolean;
}

/** سؤال قصير ينتظر جواباً بأزرار أو بقيمة مكتوبة. */
export interface AskAsk {
  text: string;
  /** ما يظهر على الأزرار. */
  buttons: string[];
  /** ما ترجعه الأزرار بالترتيب نفسه (معرّف المنتج مثلاً، لا اسمه). */
  values: string[];
  pending: AskPending;
}

export type AskPending =
  | { kind: "missing"; need: AskQuestionNeed; understanding: AskUnderstanding }
  | { kind: "choice"; choice: AskChoice };

/** سطر من مايكرو بلا رقم: نص معتمد وأزراره وخطواته إن كانت. */
export interface AskLine {
  text: string;
  buttons: string[];
  steps?: string[];
  /** أسئلة قريبة لسؤال لم يُفهم. */
  questionTitles?: string[];
  /** صفحة يفتحها الزر (حالة السوق أو التوصيل). */
  page?: string;
}

/** ما ينتج عن رسالة واحدة، بالترتيب. */
export type AskOutcome =
  | { kind: "answers"; items: AskAnswerItem[]; understanding: AskUnderstanding }
  | { kind: "ask"; ask: AskAsk }
  | { kind: "line"; line: AskLine }
  | { kind: "offline" }
  | { kind: "failed" }
  | { kind: "signed-out" };

const QUESTION_OF = new Map(ASK_QUESTIONS.map(question => [question.id, question]));

/** الكلمات التي لا يحملها جواب الخادم، من أجوبة الأرقام نفسها؛ ما لا قيمة له يُترك. */
function wordsFor(questionId: number, answers: readonly AskFigureAnswer[], ctx: AskQuestionContext) {
  const first = answers[0];
  const row = first?.rows[0];
  const words: Record<string, string | number> = {};
  const text = (value: unknown): string | null =>
    typeof value === "string" && value.length > 0 ? value : null;
  const fils = (value: unknown): number | null => (typeof value === "number" ? value : null);
  switch (questionId) {
    case 17:
      /* «منذ أول عملية مسجّلة في {تاريخ}». */
      if (ctx.names.firstOperationOn) words.firstOn = ctx.names.firstOperationOn;
      break;
    case 18:
      /* «بين {تاريخ} و{تاريخ}»: أول صف هو اليوم، وطرف الفترة الآخر. */
      if (first?.period?.to) words.rangeTo = first.period.to;
      break;
    case 52:
      if (text(row?.label)) words.firstTime = "";
      break;
    case 56:
    case 88:
      if (row?.label) words.person = row.label;
      break;
    case 61:
      if (row) words.product = row.label ?? ctx.labels[row.key] ?? row.key;
      if (row && row.value.unit === "fils") words.sales = row.value.amount;
      break;
    case 64:
      if (row?.label) words.product = row.label;
      if (fils(first?.facts.unitPriceFils) !== null) words.price = first!.facts.unitPriceFils as number;
      if (fils(first?.facts.unitCostFils) !== null) words.cost = first!.facts.unitCostFils as number;
      break;
    case 66:
      if (row?.label) words.component = row.label;
      break;
    case 92: {
      const operation = first?.operations[0];
      if (operation?.title) words.description = operation.title;
      /* الوقت يقبل «HH:MM» فقط (حد معلن في تقرير الفهم). */
      const recordedAt = text(first?.facts.recordedAt);
      if (recordedAt && /^\d{2}:\d{2}$/u.test(recordedAt.slice(11, 16)))
        words.time = recordedAt.slice(11, 16);
      break;
    }
  }
  return words;
}

/** يجيب عن سؤال واحد: جملته المعتمدة بطلباته من الجواب الكلي، وعملياته. */
function composeOne(
  questionId: number,
  answers: readonly AskFigureAnswer[],
  understanding: AskUnderstanding,
  ctx: AskQuestionContext,
): AskAnswerItem {
  const question = QUESTION_OF.get(questionId);
  const period = answers[0]?.period ?? null;
  const previous = answers[0]?.compare?.period ?? null;
  /* «هذا الشهر» تحلّ محلّه فترة المستخدم إن ذكر واحدة (قواعد 1-TEXTS.md)، لا فترة الخادم الافتراضية. */
  const periodText = period ? periodLabel(period) : null;
  const previousText = previous ? periodLabel(previous) : null;
  /* …وفقط لفترة أخرى غير شهر اليوم («هذا الشهر» يبقى كما هو إن كان هو المقصود). */
  const stated = understanding.period;
  const thisMonth = defaultPeriod("this_month", ctx.today);
  const otherMonth = stated !== null && !(stated.from === thisMonth.from && stated.to === thisMonth.to);
  const sentencePeriod = otherMonth ? periodLabel(stated) : null;
  const sentencePrevious = otherMonth && previous ? periodLabel(previous) : null;
  const composed = question
    ? composeAnswer(question, answers, {
        labels: ctx.labels,
        words: {
          /* مفاتيح فارغة تحذف الكلمات من الجملة؛ تُمرَّر فقط حين تكون لفترة أخرى. */
          ...(sentencePeriod ? { periodLabel: sentencePeriod } : {}),
          ...(sentencePrevious ? { previousLabel: sentencePrevious } : {}),
          ...wordsFor(questionId, answers, ctx),
        },
        ...(understanding.filter.category ? { filter: { category: understanding.filter.category } } : {}),
        today: ctx.today,
      })
    : null;
  return {
    questionId,
    period,
    periodText,
    previousText,
    text: composed?.text ?? "",
    state: composed?.state ?? null,
    notes: composed?.notes ?? [],
    buttons: composed?.buttons ?? [],
    operations: answers.flatMap(answer => answer.operations),
    operationsTotal: answers.reduce((total, answer) => total + answer.operationsTotal, 0),
    todayOnly: false,
  };
}

/** يملأ الناقص في الفهم ويكمل: الاسم والمنتج في المدخلات، والنوع في التصفية. */
export function fillNeed(
  understanding: AskUnderstanding,
  need: AskQuestionNeed,
  value: string,
): AskUnderstanding {
  const params: AskReportParams = { ...understanding.params };
  const filter: AskFilter = { ...understanding.filter };
  switch (need) {
    case "category":
      filter.category = value;
      break;
    case "personOrOrder":
      if (/^\d+$/u.test(value)) params.orderNumber = Number(value);
      else params.personName = value;
      break;
    case "personName":
      params.personName = value;
      break;
    case "productId":
      params.productId = value;
      break;
    case "componentName":
      params.componentName = value;
      break;
    case "newPriceFils":
    case "markupCenti":
      params[need] = Number(value);
      break;
  }
  return { ...understanding, params, filter };
}

/** سؤال الناقص بأزرار ما يعرفه المشروع. النصوص ليست في 1-TEXTS.md (أسئلة للمالك). */
function askFor(need: AskQuestionNeed, ctx: AskQuestionContext): Omit<AskAsk, "pending"> {
  const { names, labels } = ctx;
  switch (need) {
    case "category": {
      const keys = Object.keys(labels);
      return { text: "أي نوع مصروف؟", buttons: keys.map(key => labels[key] ?? key), values: keys };
    }
    case "personName":
      return {
        text: "ممن؟",
        buttons: names.people.map(person => person.name),
        values: names.people.map(person => person.name),
      };
    case "personOrOrder":
      return {
        text: "لمن، أو أي طلب؟",
        buttons: names.people.map(person => person.name),
        values: names.people.map(person => person.name),
      };
    case "productId":
      return {
        text: "أي منتج؟",
        buttons: names.products.map(product => product.name),
        values: names.products.map(product => product.id),
      };
    case "componentName":
      return { text: "أي مكوّن؟", buttons: [...names.components], values: [...names.components] };
    case "newPriceFils":
      return { text: "كم السعر الجديد؟", buttons: [], values: [] };
    case "markupCenti":
      return { text: "ما نسبة الربح؟", buttons: [], values: [] };
  }
}

/** القيمة المكتوبة لسؤال ينقصه مبلغ أو نسبة: أول مبلغ واضح، أو النسبة المئوية. */
export function readNeedValue(need: AskQuestionNeed, text: string, names: AskNamesResponse): string | null {
  if (need !== "newPriceFils" && need !== "markupCenti") return null;
  const mentions = readAmounts(text, { products: names.products.map(product => product.name) });
  if (need === "markupCenti") {
    const percent = mentions.find(mention => mention.kind === "percent" && mention.value !== null);
    return percent?.value != null ? String(percent.value) : null;
  }
  const amount = mentions.find(mention => mention.fils !== null && !mention.ambiguous);
  return amount?.fils != null ? String(amount.fils) : null;
}

/** فهم الخيار المضغوط في `choice`؛ null إن خرج عن الخيارات. */
export function choiceUnderstanding(
  pending: Extract<AskPending, { kind: "choice" }>,
  index: number,
): AskUnderstanding | null {
  return pending.choice.options[index]?.understanding ?? null;
}

/** عنوان كل خيار في `choice`: الاسم أو المنتج أو السؤال الذي يحمله. */
export function choiceLabels(pending: Extract<AskPending, { kind: "choice" }>): string[] {
  return pending.choice.options.map(option => {
    const { understanding } = option;
    return (
      option.understanding.params.personName ??
      understanding.params.productId ??
      understanding.questionIds.map(id => QUESTION_OF.get(id)?.title ?? "").find(title => title.length > 0) ??
      ""
    );
  });
}

/** أسئلة قريبة لسؤال لم يُفهم: عناوين أرقامه المفهومة إن وُجدت. */
export function nearQuestions(understanding: AskUnderstanding): string[] {
  return understanding.questionIds
    .map(id => QUESTION_OF.get(id)?.title ?? "")
    .filter(title => title.length > 0)
    .slice(0, 3);
}

function notUnderstood(understanding: AskUnderstanding): AskOutcome {
  const line = composeSpecial("لم يُفهم");
  return {
    kind: "line",
    line: {
      text: line?.text ?? "",
      buttons: line?.buttons ?? [],
      questionTitles: nearQuestions(understanding),
    },
  };
}

export function failureOutcome(error: unknown): AskOutcome {
  if (isOfflineError(error)) return { kind: "offline" };
  if (isSignedOutError(error)) return { kind: "signed-out" };
  return { kind: "failed" };
}

/** يجيب عن فهم واثق بسؤال أو متابعة. وحدات الجواب بالترتيب: سؤالان في رسالة
 * جوابان (الفهم يسأل «أي سؤال تريد؟» والأمر يوجب الجوابين)، وعدة فترات بلا
 * مقارنة جواب لكل فترة (`splitByPeriod`)، وسؤال وضع اليوم معه فترة يُجاب عن
 * اليوم فقط (`unsupported`). طلبات الوحدات كلها في نداء واحد للأرقام. */
export async function answerUnderstanding(
  understanding: AskUnderstanding,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  if (!understanding.confident) {
    if (understanding.choice) {
      const line = composeSpecial("غير واضح");
      return {
        kind: "ask",
        ask: {
          text: line?.text ?? "",
          buttons: choiceLabels({ kind: "choice", choice: understanding.choice }),
          values: understanding.choice.options.map((_, index) => String(index)),
          pending: { kind: "choice", choice: understanding.choice },
        },
      };
    }
    return notUnderstood(understanding);
  }
  const both = understanding.choice?.reason === "which_question" && understanding.questionIds.length > 1;
  const parts = both
    ? understanding.questionIds.map(id => ({ ...understanding, choice: null, questionIds: [id] }))
    : splitByPeriod(understanding).map(part => ({ ...part, choice: null }));
  const units: { part: AskUnderstanding; plan: ReturnType<typeof planQuestion>; todayOnly: boolean }[] = [];
  for (const part of parts) {
    const plan = planQuestion(part, ctx.today);
    if (plan.unsupported) {
      units.push({
        part: { ...part, period: null },
        plan: planQuestion({ ...part, period: null }, ctx.today),
        todayOnly: true,
      });
    } else {
      units.push({ part, plan, todayOnly: false });
    }
  }
  const missing = units.find(unit => unit.plan.missing.length > 0);
  if (missing) {
    const need = missing.plan.missing[0] as AskQuestionNeed;
    return {
      kind: "ask",
      ask: { ...askFor(need, ctx), pending: { kind: "missing", need, understanding: missing.part } },
    };
  }
  const requests = units.flatMap(unit => unit.plan.requests);
  if (requests.length === 0) return notUnderstood(understanding);
  let answers: AskFigureAnswer[];
  try {
    answers = (await api.postFigures(requests)).answers;
  } catch (error) {
    return failureOutcome(error);
  }
  const items: AskAnswerItem[] = [];
  let at = 0;
  for (const { part, plan, todayOnly } of units) {
    for (const questionId of part.questionIds) {
      const count = QUESTION_OF.get(questionId)?.requests.length ?? 0;
      const item = composeOne(questionId, answers.slice(at, at + count), part, ctx);
      at += count;
      items.push(todayOnly ? { ...item, todayOnly: true } : item);
    }
  }
  return { kind: "answers", items, understanding };
}

/* ---- كيف أستعمل مايكرو (القسم 9) ---- */

const HOW_TO: ReadonlyArray<readonly [RegExp, HowToKey]> = [
  [/مرتجع/u, "كيف أسجّل مرتجعاً؟"],
  [/مصروف/u, "كيف أسجّل مصروفاً؟"],
  [/بالدين|على الحساب|آجل/u, "كيف أسجّل بيعاً بالدين؟"],
  [/موعد|مواعيد/u, "كيف أضيف موعد دفع؟"],
  [/مطابق/u, "كيف أطابق الرصيد؟"],
  [/تكلفة/u, "كيف أحسب تكلفة منتج؟"],
  [/عدل/u, "كيف أعدّل عملية؟"],
  [/أخفي|اخفي|إخفاء/u, "كيف أخفي المبالغ؟"],
  [/تحويل|صندوق/u, "كيف أحوّل بين الصناديق؟"],
  [/بيع/u, "كيف أسجّل بيعاً؟"],
];

/** الزر الذي يفتح صفحة الشرح: نصّه المعتمد ومساره في مايكرو. */
export const HOW_TO_PAGES: Readonly<Record<string, string>> = {
  "افتح البيع": "/manage/op/sale",
  "افتح المصروف": "/manage/op/expense",
  "افتح الطلبات": "/manage/tracker",
  "افتح المواعيد": "/manage/payment-dates",
  "افتح المطابقة": "/manage/reconcile",
  "افتح المنتجات": "/manage/products",
  "افتح السجل": "/manage/activity",
  "افتح التحويل": "/manage/op/transfer",
};

function howToOutcome(spoken: string): AskOutcome {
  const key = HOW_TO.find(([pattern]) => pattern.test(spoken))?.[1] ?? "كيف أسجّل بيعاً؟";
  const entry = howToUse(key);
  return {
    kind: "line",
    line: { text: entry.key, buttons: entry.button ? [entry.button] : [], steps: [...entry.steps] },
  };
}

/* ---- معاني المصطلحات (القسم 10): المثال من أرقام هذا الشهر ---- */

const TERMS: ReadonlyArray<readonly [RegExp, TermKey]> = [
  [/صافي قيمة/u, "صافي قيمة المشروع"],
  [/صافي المبيعات/u, "صافي المبيعات"],
  [/صافي الربح/u, "صافي الربح"],
  [/الفرق بين/u, "الفرق بين الربح والرصيد"],
  [/المطابق/u, "المطابقة"],
  [/المستحقات/u, "المستحقات لك"],
  [/الالتزامات/u, "الالتزامات"],
  [/الدفعات الثابتة|المصاريف الثابتة/u, "المصاريف الثابتة"],
  [/الدفعة المقدمة|دفعات مقدمة/u, "الدفعة المقدمة"],
  [/التكلفة/u, "التكلفة"],
  [/الربح المتوقع/u, "الربح المتوقع"],
  [/نقطة التعادل/u, "نقطة التعادل"],
  [/السحب/u, "السحب الشخصي"],
  [/الشطب/u, "الشطب"],
  [/الرصيد/u, "الرصيد"],
];

/** قياسات مثال كل مصطلح بترتيب مواضعه (هذا الشهر إلا ما هو بلا فترة). */
const TERM_MEASURES: Readonly<Record<string, readonly string[]>> = {
  "صافي الربح": ["sales", "expenses", "net_profit"],
  الرصيد: ["balance"],
  "المستحقات لك": ["receivables"],
  الالتزامات: ["payables"],
  "المصاريف الثابتة": ["fixed_monthly_payments"],
  "السحب الشخصي": ["personal_withdrawals"],
  "صافي قيمة المشروع": ["net_worth"],
};

/** فترة الشهر الحالي من نواة التاريخ (حارس ملكية حساب التاريخ: لا حساب تاريخ هنا). */
function monthPeriod(today: string): AskPeriod {
  return defaultPeriod("this_month", today);
}

async function termOutcome(
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  const key = TERMS.find(([pattern]) => pattern.test(spoken))?.[1];
  const measures = key ? TERM_MEASURES[key] : undefined;
  if (!key || !measures) {
    /* مصطلح بلا قياس مباشر: التعريف وحده (المثال يحتاج أرقاماً لا يحملها قياس واحد). */
    const term = composeTerm(key ?? "الرصيد", []);
    return { kind: "line", line: { text: term.definition, buttons: [] } };
  }
  const period = monthPeriod(ctx.today);
  let answers: AskFigureAnswer[];
  try {
    answers = (
      await api.postFigures(
        measures.map(measure => ({ type: "measure", measure, period }) as AskFigureRequest),
      )
    ).answers;
  } catch (error) {
    return failureOutcome(error);
  }
  const term = composeTerm(
    key,
    answers.map(answer => ({ value: answer.value?.amount ?? null, unit: answer.value?.unit ?? "fils" })),
  );
  return {
    kind: "line",
    line: {
      text: [term.definition, term.example?.text ?? ""].filter(Boolean).join(" "),
      buttons: term.example?.buttons ?? [],
    },
  };
}

/* ---- الحالات الخاصة (القسم 4) ---- */

/** الحالات التي يحمل نصّها رقماً من أجوبة الأرقام. */
async function specialOutcome(
  special: AskSpecialCase,
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  /* القيمة الغائبة تُمرَّر خاماً بلا قيمة، فيختار المحرّك «لا جواب» بدل اختلاق رقم. */
  const MISSING = { value: null, unit: "text" as const };
  const line = (key: Parameters<typeof composeSpecial>[0], values: (string | number | null)[] = []) => {
    const composed = composeSpecial(
      key,
      values.map(value => (value === null ? MISSING : value)),
    );
    return { kind: "line" as const, line: { text: composed?.text ?? "", buttons: composed?.buttons ?? [] } };
  };
  switch (special) {
    case "concern": {
      let answer: AskFigureAnswer | undefined;
      try {
        answer = (
          await api.postFigures([{ type: "measure", measure: "net_profit", period: monthPeriod(ctx.today) }])
        ).answers[0];
      } catch (error) {
        return failureOutcome(error);
      }
      const profit = answer?.value?.amount;
      return typeof profit === "number"
        ? line(profit < 0 ? "قلق وفيه خسارة" : "قلق وفيه ربح", profit < 0 ? [Math.abs(profit), ""] : [profit])
        : line("لا جواب بعد");
    }
    case "forecast": {
      let answer: AskFigureAnswer | undefined;
      try {
        answer = (await api.postFigures([{ type: "report", report: "next_month_recorded" }])).answers[0];
      } catch (error) {
        return failureOutcome(error);
      }
      return line("توقع", [answer?.facts.ordersFils ?? null, answer?.facts.paymentsFils ?? null]);
    }
    case "market_or_delivery": {
      const page = /توصيل|سائق|حجز/u.test(spoken) ? "التوصيل" : "السوق";
      const composed = composeSpecial("السوق أو التوصيل", [page]);
      return {
        kind: "line",
        line: {
          text: composed?.text ?? "",
          buttons: composed?.buttons ?? [],
          page: page === "التوصيل" ? "/v2/bookings" : "/market",
        },
      };
    }
    case "inventory":
      return line("المخزون");
    case "competitors":
      return line("أسعار المنافسين");
    default:
      /* قرض أو ضريبة ومتى يدفع فلان: يحتاجان رقماً لا يحمله جواب اليوم. */
      return line("لا جواب بعد");
  }
}

/** يوجّه الفهم إلى طريقه. التسجيل والتعديل والمساعد والاعتراض في بابهم (ح4، ح5). */
export async function routeUnderstanding(
  understanding: AskUnderstanding,
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  if (understanding.kind === "question" || understanding.kind === "followup") {
    return answerUnderstanding(understanding, ctx, api);
  }
  if (understanding.kind === "howto") return howToOutcome(spoken);
  if (understanding.kind === "term") return termOutcome(spoken, ctx, api);
  if (understanding.special) return specialOutcome(understanding.special, spoken, ctx, api);
  if (understanding.kind === "smalltalk") {
    const thanked = /شكر|يسلمو|متلك/u.test(spoken);
    const composed = composeSpecial(thanked ? "شكر" : "تحية");
    return { kind: "line", line: { text: composed?.text ?? "", buttons: [] } };
  }
  if (understanding.kind === "outside") {
    const example = QUESTION_OF.get(85)?.title ?? "";
    const composed = composeSpecial("خارج الموضوع", [example]);
    return { kind: "line", line: { text: composed?.text ?? "", buttons: composed?.buttons ?? [] } };
  }
  return notUnderstood(understanding);
}

/** تاريخ للعرض بالصيغة اليومية (كما في جمل المحرّك). */
export function displayDate(value: string | null | undefined): string | null {
  return value ? (formatDate(value) ?? value) : null;
}
