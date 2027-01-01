/**
 * من رسالة إلى جواب (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح2): الطريق
 * نص ← فهم (`understandMessage`) ← `splitByPeriod` ← `planQuestion` ←
 * POST /api/ask/figures ← `composeAnswer`. كل الأرقام من الخادم وكل الجمل من
 * النصوص المعتمدة؛ لا حساب مالي هنا ولا نص يُختلق.
 *
 * نقية بلا DOM: الشبكة بحقن (`postFigures`) فتُختبر بلا شبكة. الكلمات التي لا
 * يحملها جواب الخادم تُوضع من أجوبة الأرقام نفسها، وما لا قيمة له يُترك غائباً
 * فيظهر «لا أعرف جواب هذا السؤال بعد» (قرار المراجعة قبل دمج الفهم).
 *
 * ما ليس سؤال أرقام (الشرح والمصطلحات والحالات الخاصة) في `askGuidance.ts`.
 */
import {
  ASK_QUESTIONS,
  composeAnswer,
  defaultPeriod,
  composeRecording,
  composeSpecial,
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
  type AskOperationDraft,
  type AskOperationRef,
  type AskPeriod,
  type AskQuestionNeed,
  type AskReportParams,
  type AskUnderstanding,
  type ComposedLine,
} from "@micro-domain/ask/index.js";
import {
  failureOutcome,
  howToOutcome,
  outsideOutcome,
  smalltalkOutcome,
  specialOutcome,
  termOutcome,
} from "./askGuidance";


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
  /** أسئلة قريبة لسؤال لم يُفهم: يُجاب عنها برقمها لا بنصّها. */
  nearQuestions?: Array<{ id: number; title: string }>;
  /** صفحة يفتحها الزر (حالة السوق أو التوصيل). */
  page?: string;
}

/** ما ينتج عن رسالة واحدة، بالترتيب. */
export type AskOutcome =
  | { kind: "answers"; items: AskAnswerItem[]; understanding: AskUnderstanding }
  | { kind: "ask"; ask: AskAsk }
  | { kind: "line"; line: AskLine }
  /** فهم تسجيل (ح4): بطاقة عملياته عند المتحكّم، مع ما لم يُقرأ وثقة الفهم. */
  | { kind: "record"; operations: AskOperationDraft[]; unread: string[]; confident: boolean }
  /** تعديل بالكلام على عملية مفتوحة (ح4). */
  | { kind: "edit"; draft: AskOperationDraft }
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
export function nearQuestions(understanding: AskUnderstanding): NonNullable<AskLine["nearQuestions"]> {
  return understanding.questionIds
    .map(id => ({ id, title: QUESTION_OF.get(id)?.title ?? "" }))
    .filter(question => question.title.length > 0)
    .slice(0, 3);
}

function notUnderstood(understanding: AskUnderstanding): AskOutcome {
  const line = composeSpecial("لم يُفهم");
  return {
    kind: "line",
    line: {
      text: line?.text ?? "",
      buttons: line?.buttons ?? [],
      nearQuestions: nearQuestions(understanding),
    },
  };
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

/** «نعم» مكتوبة وبطاقة تنتظر التأكيد (نص الأمر ح4 حرفياً). */
const PRESS_CONFIRM_TEXT = "اضغط «تأكيد» لحفظها.";

/** تردّد في فهم تسجيل: سؤال القسم 3 المعتمد لسببه، وأزراره خيارات الفهم. */
function recordingChoiceAsk(understanding: AskUnderstanding): AskOutcome {
  const choice = understanding.choice;
  if (!choice) return notUnderstood(understanding);
  const first = understanding.operations[0];
  const name = understanding.params.personName ?? first?.personName ?? null;
  const amount = first?.amountFils ?? null;
  const line =
    choice.reason === "is_amount" && amount !== null
      ? composeRecording("رقمان غير واضحين", [{ value: amount, unit: "fils" }])
      : choice.reason === "collect_or_sale" && name
        ? composeRecording("قبض من شخص عليه دين", [name])
        : choice.reason === "debt_or_expense" && name
          ? composeRecording("دفع لشخص له دين", [name])
          : choice.reason === "account_or_credit"
            ? composeRecording("«على الحساب»")
            : choice.reason === "is_record"
              ? composeRecording("هل تسجّل")
              : composeSpecial("غير واضح");
  const pending: AskPending = { kind: "choice", choice };
  return {
    kind: "ask",
    ask: {
      text: line?.text ?? "",
      buttons: choiceLabels(pending),
      values: choice.options.map((_, index) => String(index)),
      pending,
    },
  };
}

/** يوجّه الفهم إلى طريقه. المساعد والاعتراض في بابهما (ح5). */
export async function routeUnderstanding(
  understanding: AskUnderstanding,
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  const { kind } = understanding;
  if (kind === "question" || kind === "followup") {
    return answerUnderstanding(understanding, ctx, api);
  }
  /* ---------- التسجيل (ح4): بطاقة عند المتحكّم؛ وحالاتها الخاصة وتردّدها بنصوص القسم 3. ---------- */
  if (kind === "record") {
    if (understanding.special) return specialOutcome(understanding.special, spoken, ctx, api);
    if (!understanding.confident && understanding.choice) return recordingChoiceAsk(understanding);
    return {
      kind: "record",
      operations: understanding.operations,
      unread: understanding.unread,
      confident: understanding.confident,
    };
  }
  if (kind === "edit") {
    /* «نعم» مكتوبة وبطاقة مفتوحة: نص الأمر حرفياً — لا حفظ بلا زر «تأكيد». */
    if (understanding.special === "press_confirm") return { kind: "line", line: { text: PRESS_CONFIRM_TEXT, buttons: [] } };
    if (understanding.special) return specialOutcome(understanding.special, spoken, ctx, api);
    if (understanding.operations[0]) return { kind: "edit", draft: understanding.operations[0] };
    return notUnderstood(understanding);
  }
  if (kind === "howto") return howToOutcome(spoken);
  if (understanding.kind === "term") return termOutcome(spoken, ctx, api);
  if (understanding.special) return specialOutcome(understanding.special, spoken, ctx, api);
  if (understanding.kind === "smalltalk") return smalltalkOutcome(spoken);
  if (understanding.kind === "outside") return outsideOutcome();
  return notUnderstood(understanding);
}
