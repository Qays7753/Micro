/**
 * بطاقة التسجيل في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح4).
 *
 * دوال نقية حول بطاقة عملية واحدة أو أكثر من `AskOperationDraft`: ما سيُحفظ
 * (صف لكل حقل، و«تأكّد منه» بجانب كل ما استنتجه مايكرو)، وسؤال واحد في كل
 * مرة لما ينقص بسؤال القسم 3 المعتمد (`askForField`) وأزراره، وإجابته بأزرار
 * المعتمدة أو بكتابة، وملاحظات فحص ما قبل الحفظ (`draft-check`) بنصوصها
 * المعتمدة (`composeRecording`)، وشروط تفعيل «تأكيد». لا شبكة ولا حفظ هنا:
 * المتحكّم ينسّق، والتخطيط والتنفيذ في بيت `recording`.
 */
import {
  askForField,
  composeRecording,
  formatMoney,
  readAmounts,
  type AskDraftCheck,
  type AskDraftField,
  type AskOperationDraft,
  type AskOperationType,
} from "@micro-domain/ask/index.js";
import { fieldLabelAr, localDatePlusDays, roundHalfUp } from "@micro-domain/shared/index.js";
import type { AskQuestionContext } from "./askQuestion";
import { BOX_NAMES, EXPENSE_CATEGORY_KEYS } from "./askTexts";
import { amountOf, boxOf, categoryOf, quantityOf, timeOf, typedAnswer } from "./askCardAnswers";

type CardPhase = "asking" | "review" | "saving" | "saved" | "partial" | "failed";

/** سؤال البطاقة الحالي: عملية البطاقة (بترتيبها) وحقلها ونصّه المعتمد وأزراره. */
export interface CardQuestion {
  operation: number;
  /** `unit`: سؤال «للمجموع أم لكل وحدة؟» لمبلغ بيع غامض. */
  field: AskDraftField | "unit";
  text: string;
  buttons: string[];
}

export interface AskCard {
  /** مفتاح ثابت للبطاقة: منه مفاتيح طلبات الحفظ، فلا تتكرر عملية عند إعادة المحاولة. */
  id: string;
  operations: AskOperationDraft[];
  /** فحص الخادم لكل عملية بالترتيب؛ null لما لم يُفحص بعد (أو عُدّل بعده). */
  checks: Array<AskDraftCheck | null>;
  /** كلمات لم يقرأها الفهم: تُعرض، و«تأكيد» لا يعمل قبل «نعم» على «هل تسجّل هذه العملية؟». */
  unread: string[];
  /** ما استنتجه المساعد خارج حقول البطاقة (ح5): يظهر بجانبه «تأكّد منه» مثل الحقول المستنتَجة. */
  guessedOther: string[];
  /** الفهم غير واثق: يطلب المراجعة الصريحة كالكلمات غير المقروءة. */
  notConfident: boolean;
  reviewed: boolean;
  phase: CardPhase;
  /** أجاب عن سؤال «للمجموع أم لكل وحدة» لكل عملية. */
  unitAnswered: boolean[];
  /** ما قبله المستخدم من ملاحظات الفحص. */
  accepted: { second: boolean; newName: boolean };
  /** نص العطل بعد محاولة حفظ فاشلة بلا أي كتابة (انقطاع أو خطأ)، أو بعد تعذّر فحصها. */
  failure: string | null;
  /** بعد حفظ جزء من العمليات: المحفوظ والباقي لنص «حُفظ جزء». */
  partial: { saved: number; remaining: number } | null;
  /** موعد دفع مفتوح بنوع المصروف نفسه (أمر 1/1/2027، البند 5): يُعرض خياراً غير محدد، ولا يُربط إلا باختيار الصاحب. */
  occurrence: ExpenseOccurrence | null;
  /** اختار الصاحب ربط المصروف بالموعد المقترح. */
  linkOccurrence: boolean;
  /** أجاب عن خيار الموعد (ربط أو متابعة دون ربط) فلا يُسأل ثانية. */
  occurrenceAnswered: boolean;
}

/** دفعة مفتوحة مقترحة لنموذج المصروف (القراءة نفسها في `fetchExpenseOccurrenceSuggestion`). */
export interface ExpenseOccurrence {
  scheduleId: string;
  name: string;
  dueOn: string;
  amountText: string;
}

/** صف في عرض البطاقة: حقل بقيمته، و«تأكّد منه» إن كان مستنتجاً. */
export interface CardRow {
  field: AskDraftField | "type" | "remaining";
  /** اسم الحقل للعرض — أسماء الأمر نفسه (النوع والمبلغ والمدفوع والباقي والاسم والصندوق والتاريخ)؛
   * والمبلغ والاسم والكمية من مفردات النواة (`fieldLabelAr`) فلا تُكرَّر نصاً (OD-LABEL). */
  label: string;
  value: string;
  guessed: boolean;
}

export const ROW_LABELS: Readonly<Record<CardRow["field"], string>> = {
  type: "النوع",
  amount: fieldLabelAr("amountMinor"),
  paid: "المدفوع",
  remaining: "الباقي",
  person: fieldLabelAr("name"),
  box: "الصندوق",
  to_box: "إلى الصندوق",
  date: "التاريخ",
  category: "نوع المصروف",
  item: "المنتج",
  quantity: fieldLabelAr("quantity"),
  time: "الساعة",
};

/** اسم نوع العملية — كلمات القسم 3 والأمر (مصروف، بيع، تحصيل، سداد…)؛ ليست نصاً معتمداً. */
const TYPE_NAMES: Readonly<Record<AskOperationType, string>> = {
  expense: "مصروف",
  credit_purchase: "شراء بالدين",
  sale: "بيع",
  order: "طلب",
  collect: "تحصيل",
  pay_debt: "سداد",
  pay_schedule: "دفع موعد",
  withdrawal: "سحب شخصي",
  deposit: "إيداع",
  transfer: "تحويل",
};

/** زرا «لم يُدفع» في القسم 3: أحدهما للبيع والآخر للمصروف، وقيمتهما واحدة (لا مدفوع). */
const NOT_PAID = new Set(["لم أدفع بعد", "لم يُدفع بعد"]);

const money = (fils: number | null): string | null => (fils === null ? null : formatMoney(fils));

/** المدفوع الذي تأخذه خطة الحفظ: ما ذُكر، وإلا فالمبلغ كله إن عُرف الصندوق، وإلا فلا شيء. */
function effectivePaid(draft: AskOperationDraft): number {
  if (draft.paidFils !== null) return draft.paidFils;
  return draft.box === null ? 0 : (draft.amountFils ?? 0);
}

export function newCard(
  id: string,
  operations: readonly AskOperationDraft[],
  unread: readonly string[],
  confident: boolean,
  guessedOther: readonly string[] = [],
): AskCard {
  return {
    id,
    operations: operations.map(draft => ({ ...draft })),
    checks: operations.map(() => null),
    unread: [...unread],
    guessedOther: [...guessedOther],
    notConfident: !confident,
    reviewed: false,
    phase: "asking",
    /* فهم واثق بمبلغ: حُسم قبل البطاقة أهو للمجموع أم للوحدة، فلا يُسأل مرة ثانية. */
    unitAnswered: operations.map(draft => confident && draft.amountFils !== null),
    accepted: { second: false, newName: false },
    failure: null,
    partial: null,
    occurrence: null,
    linkOccurrence: false,
    occurrenceAnswered: false,
  };
}

/** عنوان البطاقة: «راجعها قبل الحفظ:» أو «هذه N عمليات. راجعها قبل الحفظ:» — نص القسم 3. */
export function cardTitle(card: AskCard): string {
  const count = card.operations.length;
  return composeRecording(count > 1 ? "عدة عمليات" : "عنوان البطاقة", count > 1 ? [count] : [])?.text ?? "";
}

/** كل صفوف عملية واحدة: ما سيُحفظ كاملاً، و«تأكّد منه» لكل حقل في `guessed`. */
export function cardRows(draft: AskOperationDraft, ctx: AskQuestionContext): CardRow[] {
  const rows: CardRow[] = [
    { field: "type", label: ROW_LABELS.type, value: TYPE_NAMES[draft.type], guessed: false },
  ];
  const add = (field: CardRow["field"], value: string | null): void => {
    if (value !== null) {
      rows.push({
        field,
        label: ROW_LABELS[field],
        value,
        guessed: draft.guessed.includes(field as AskDraftField),
      });
    }
  };
  add("item", draft.itemName);
  add("quantity", draft.quantityMilli === null ? null : String(draft.quantityMilli / 1000));
  add("amount", money(draft.amountFils));
  add("paid", money(draft.paidFils));
  const remaining = remainingFils(draft);
  add("remaining", remaining === null ? null : money(remaining));
  add("category", draft.category === null ? null : (ctx.labels[draft.category] ?? draft.category));
  add("person", draft.personName);
  add(
    "box",
    draft.box === null
      ? null
      : draft.box === "personal"
        ? "من مالي الخاص"
        : (BOX_NAMES[draft.box] ?? draft.box),
  );
  add("to_box", draft.toBox === null ? null : (BOX_NAMES[draft.toBox] ?? draft.toBox));
  add("date", draft.effectiveOn);
  /* الساعة من الدقائق بقسمة صحيحة (بلا تقريب): 630 ← «10:30». */
  const clock = (minutes: number): string =>
    `${(minutes - (minutes % 60)) / 60}:${String(minutes % 60).padStart(2, "0")}`;
  add("time", draft.timeMinutes === null ? null : clock(draft.timeMinutes));
  return rows;
}

/** الباقي بعد المدفوع، حيث للاثنين معنى. */
function remainingFils(draft: AskOperationDraft): number | null {
  return draft.amountFils !== null && draft.paidFils !== null ? draft.amountFils - draft.paidFils : null;
}

/** مبلغ البيع غامض: كمية أكثر من واحد بلا سعر للوحدة — «للمجموع أم لكل وحدة؟». */
function saleAmountAmbiguous(draft: AskOperationDraft): boolean {
  return (
    draft.type === "sale" &&
    draft.amountFils !== null &&
    draft.unitPriceFils === null &&
    draft.quantityMilli !== null &&
    draft.quantityMilli > 1000
  );
}

/** أزرار السؤال المعتمدة بعد تسمية أسماء المشروع مكان أسماء المجموعات. */
function questionButtons(
  buttons: readonly string[],
  draft: AskOperationDraft,
  field: AskDraftField,
  ctx: AskQuestionContext,
): string[] {
  const { names, labels } = ctx;
  if (field === "person") {
    return buttons.flatMap(label => {
      /* [من عليهم مستحقات] و[من لهم مستحقات] و[مواعيد الدفع]: أسماء المشروع نفسها. */
      if (label === "من عليهم مستحقات")
        return names.people.filter(person => person.owesMe).map(person => person.name);
      if (label === "من لهم مستحقات")
        return names.people.filter(person => person.iOwe).map(person => person.name);
      if (label === "مواعيد الدفع") return names.schedules.map(schedule => schedule.name);
      return [label];
    });
  }
  /* «أكثر الأنواع استعمالاً» و«نوع آخر»: أنواع المصروف المعروفة بأسمائها (لا عدّ استخدام هنا). */
  if (field === "category") {
    return EXPENSE_CATEGORY_KEYS.flatMap(key => (labels[key] ? [labels[key]] : []));
  }
  /* «تاريخ آخر» يُكتب تاريخه في الخانة. */
  return buttons.filter(label => label !== "تاريخ آخر");
}

/** أول سؤال ناقص: العملية الأولى التي فيها نقص وحقلها الأول؛ ثم سؤال مبلغ البيع الغامض. */
export function nextQuestion(card: AskCard, ctx: AskQuestionContext): CardQuestion | null {
  for (const [operation, draft] of card.operations.entries()) {
    const field = draft.missing[0];
    if (!field) continue;
    /* التحويل سؤاله واحد لصندوقيه معاً: «من أي صندوق إلى أي صندوق؟». */
    if (draft.type === "transfer" && (field === "box" || field === "to_box")) {
      const line = composeRecording("تحويل");
      return line ? { operation, field: "box", text: line.text, buttons: line.buttons } : null;
    }
    const line = askForField(field, draft.type);
    return line
      ? { operation, field, text: line.text, buttons: questionButtons(line.buttons, draft, field, ctx) }
      : null;
  }
  const operation = card.operations.findIndex(
    (draft, index) => !card.unitAnswered[index] && saleAmountAmbiguous(draft),
  );
  if (operation < 0) return null;
  const line = composeRecording("للمجموع أم للوحدة", [
    { value: card.operations[operation]!.amountFils, unit: "fils" },
  ]);
  return line ? { operation, field: "unit", text: line.text, buttons: line.buttons } : null;
}

/**
 * هل يلزم هذا الحقل لهذه العملية بعد آخر إجابة؟ يُستعمل لما يظهر من نقص جديد
 * بعد إجابة (لا لإعادة ترتيب ناقص الفهم): الباقي دين يطلب اسماً حين يُعرف أن
 * المدفوع أقل من المبلغ؛ والمال المحصَّل أو المدفوع يطلب صندوقه.
 */
function requires(draft: AskOperationDraft, field: AskDraftField): boolean {
  const amount = draft.amountFils ?? 0;
  const paid = draft.paidFils;
  if (field === "person") {
    if (draft.type === "sale" || draft.type === "expense" || draft.type === "credit_purchase") {
      return paid !== null && paid < amount;
    }
    return draft.type === "collect" || draft.type === "pay_debt" || draft.type === "pay_schedule";
  }
  if (field === "box") {
    if (["transfer", "collect", "pay_debt", "withdrawal", "deposit", "pay_schedule"].includes(draft.type))
      return true;
    /* بيع أو طلب أو مصروف: الصندوق يلزم لما دُفع منه، وللمصروف دائماً ما لم يكن كله بالدين. */
    if (draft.type === "credit_purchase") return paid !== null && paid > 0;
    return paid === null || paid > 0;
  }
  return false;
}

/** الناقص بعد تعديل حقل: ما بقي من قبل، وما يلزم الآن وليس مملوءاً. */
function missingAfter(next: AskOperationDraft, removed: readonly AskDraftField[]): AskDraftField[] {
  const filled: Partial<Record<AskDraftField, boolean>> = {
    amount: next.amountFils !== null,
    paid: next.paidFils !== null,
    quantity: next.quantityMilli !== null,
    time: next.timeMinutes !== null,
    item: next.itemName !== null,
    person: next.personName !== null,
    category: next.category !== null,
    box: next.box !== null,
    to_box: next.toBox !== null,
    date: next.effectiveOn !== null,
  };
  /* ما ينزل من الناقص: الحقل الذي عُبّئ، وما لم يعد يلزم (كاسم الباقي بعد أن صُرّف المبلغ كله). */
  const kept = next.missing.filter(
    field =>
      !removed.includes(field) && (field === "person" || field === "box" ? requires(next, field) : true),
  );
  const needed = (Object.keys(filled) as AskDraftField[]).filter(
    field => !filled[field] && !kept.includes(field) && requires(next, field),
  );
  return [...kept, ...needed];
}

/** يضع قيمة في حقل عملية، وينزعها من الناقص، ويضيف ما يصير ناقصاً بعدها. */
export function setField(
  card: AskCard,
  operation: number,
  field: AskDraftField | "unit",
  value: string,
  ctx: AskQuestionContext,
): AskCard {
  const draft = card.operations[operation];
  if (!draft) return card;
  if (field === "unit") {
    const quantityMilli = draft.quantityMilli ?? 1000;
    const perUnit = value === "لكل وحدة";
    /* سعر الوحدة = المجموع ÷ الكمية، والمجموع = سعر الوحدة × الكمية — بتقريب النواة (D-02). */
    const next: AskOperationDraft = {
      ...draft,
      unitPriceFils: perUnit ? draft.amountFils : roundHalfUp((draft.amountFils ?? 0) * 1000, quantityMilli),
      amountFils: perUnit ? roundHalfUp((draft.amountFils ?? 0) * quantityMilli, 1000) : draft.amountFils,
    };
    return { ...card, operations: card.operations.map((item, index) => (index === operation ? next : item)) };
  }
  const next: AskOperationDraft = { ...draft };
  switch (field) {
    case "amount":
      next.amountFils = amountOf(value);
      /* سعر الوحدة القديم لا يطابق المبلغ الجديد: يُسأل عنه من جديد. */
      next.unitPriceFils = null;
      break;
    case "paid":
      next.paidFils = amountOf(value);
      break;
    case "quantity":
      next.quantityMilli = quantityOf(value);
      next.unitPriceFils = null;
      break;
    case "time":
      next.timeMinutes = timeOf(value);
      break;
    case "item":
      next.itemName = value;
      break;
    case "person":
      next.personName = value;
      break;
    case "category":
      next.category = categoryOf(value, ctx.labels);
      break;
    case "box":
      if (NOT_PAID.has(value)) next.paidFils = 0;
      else next.box = boxOf(value);
      break;
    case "to_box": {
      /* الصندوق الهدف صندوقاً حقيقياً فقط («من مال الخاص» ليس هدفاً للتحويل). */
      const target = boxOf(value);
      next.toBox = target !== null && target !== "personal" ? target : null;
      break;
    }
    case "date":
      next.effectiveOn = value;
      break;
  }
  /* مصروف لم يُدفع منه شيء هو شراء بالدين: بلا صندوق، وباسم من له الباقي. */
  if ((field === "box" || field === "paid") && next.paidFils === 0 && next.type === "expense")
    next.type = "credit_purchase";
  next.missing = missingAfter(next, [field]);
  const operations = card.operations.map((item, index) => (index === operation ? next : item));
  /* عُدّلت العملية: فحصها السابق لا يصلح. */
  return {
    ...card,
    operations,
    unitAnswered: card.unitAnswered.map((answered, index) =>
      index === operation && (field === "amount" || field === "quantity") ? false : answered,
    ),
    /* قبول التكرار أو الاسم الجديد كان لما قبل التعديل. */
    accepted: { second: false, newName: field === "person" ? false : card.accepted.newName },
    checks: card.checks.map((check, index) => (index === operation ? null : check)),
  };
}

/** قيمة زر التاريخ إلى تاريخ YYYY-MM-DD من نواة التاريخ (لا حساب تاريخ هنا). */
function dateOfLabel(label: string, today: string): string | null {
  if (label === "اليوم") return today;
  if (label === "أمس") return localDatePlusDays(today, -1);
  if (label === "غداً") return localDatePlusDays(today, 1);
  return null;
}

/** زر سؤال البطاقة: قيمته إلى حقل سؤاله (والتحويل زرّاه يملآن الصندوقين). */
export function answerQuestion(
  card: AskCard,
  question: CardQuestion,
  label: string,
  ctx: AskQuestionContext,
): AskCard {
  const draft = card.operations[question.operation];
  if (!draft) return card;
  if (question.field === "box" && draft.type === "transfer") {
    const [from, to] = label === "من الحساب إلى الكاش" ? ["الحساب", "الكاش"] : ["الكاش", "الحساب"];
    return setField(
      setField(card, question.operation, "to_box", to, ctx),
      question.operation,
      "box",
      from,
      ctx,
    );
  }
  if (question.field === "date") {
    const date = dateOfLabel(label, ctx.today);
    return date === null ? card : setField(card, question.operation, "date", date, ctx);
  }
  return setField(card, question.operation, question.field, label, ctx);
}

/** «نعم» على «هل تسجّل هذه العملية؟»: راجعها المستخدم. */
export function markReviewed(card: AskCard): AskCard {
  return { ...card, reviewed: true };
}

/** «هل تسجّل هذه العملية؟» بأزرارها حين يلزم مراجعة صريحة. */
export function reviewQuestion(): { text: string; buttons: string[] } | null {
  const line = composeRecording("هل تسجّل");
  return line ? { text: line.text, buttons: line.buttons } : null;
}
