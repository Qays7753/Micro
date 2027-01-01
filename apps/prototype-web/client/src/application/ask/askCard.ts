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
import { localDatePlusDays } from "@micro-domain/shared/index.js";
import type { AskQuestionContext } from "./askQuestion";
import { BOX_NAMES, EXPENSE_CATEGORY_KEYS } from "./askTexts";

export type CardPhase = "asking" | "review" | "saving" | "saved" | "partial" | "failed";

/** سؤال البطاقة الحالي: عملية البطاقة (بترتيبها) وحقلها ونصّه المعتمد وأزراره. */
export interface CardQuestion {
  operation: number;
  /** `unit`: سؤال «للمجموع أم لكل وحدة؟» لمبلغ بيع غامض. */
  field: AskDraftField | "unit";
  text: string;
  buttons: string[];
}

/** ملاحظة من فحص ما قبل الحفظ: نصّها المعتمد وأزرارها، وعملية البطاقة التي تخصّها. */
export interface CardNotice {
  key: "duplicate" | "negative_box" | "over_outstanding" | "new_name" | "no_open_payment" | "past_schedule";
  operation: number;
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
}

/** صف في عرض البطاقة: حقل بقيمته، و«تأكّد منه» إن كان مستنتجاً. */
export interface CardRow {
  field: AskDraftField | "type" | "remaining";
  /** اسم الحقل للعرض — أسماء الأمر نفسه (النوع والمبلغ والمدفوع والباقي والاسم والصندوق والتاريخ). */
  label: string;
  value: string;
  guessed: boolean;
}

const ROW_LABELS: Readonly<Record<CardRow["field"], string>> = {
  type: "النوع",
  amount: "المبلغ",
  paid: "المدفوع",
  remaining: "الباقي",
  person: "الاسم",
  box: "الصندوق",
  to_box: "إلى الصندوق",
  date: "التاريخ",
  category: "نوع المصروف",
  item: "المنتج",
  quantity: "الكمية",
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
const EXPENSE_NOT_PAID = "لم أدفع بعد";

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
): AskCard {
  return {
    id,
    operations: operations.map(draft => ({ ...draft })),
    checks: operations.map(() => null),
    unread: [...unread],
    notConfident: !confident,
    reviewed: false,
    phase: "asking",
    unitAnswered: operations.map(() => false),
    accepted: { second: false, newName: false },
    failure: null,
    partial: null,
  };
}

/** عنوان البطاقة: «راجعها قبل الحفظ:» أو «هذه N عمليات. راجعها قبل الحفظ:» — نص القسم 3. */
export function cardTitle(card: AskCard): string {
  const count = card.operations.length;
  return composeRecording(count > 1 ? "عدة عمليات" : "عنوان البطاقة", count > 1 ? [count] : [])?.text ?? "";
}

/** كل صفوف عملية واحدة: ما سيُحفظ كاملاً، و«تأكّد منه» لكل حقل في `guessed`. */
export function cardRows(draft: AskOperationDraft, ctx: AskQuestionContext): CardRow[] {
  const rows: CardRow[] = [{ field: "type", label: ROW_LABELS.type, value: TYPE_NAMES[draft.type], guessed: false }];
  const add = (field: CardRow["field"], value: string | null): void => {
    if (value !== null) {
      rows.push({ field, label: ROW_LABELS[field], value, guessed: draft.guessed.includes(field as AskDraftField) });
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
  add("box", draft.box === null ? null : draft.box === "personal" ? "من مالي الخاص" : (BOX_NAMES[draft.box] ?? draft.box));
  add("to_box", draft.toBox === null ? null : (BOX_NAMES[draft.toBox] ?? draft.toBox));
  add("date", draft.effectiveOn);
  add("time", draft.timeMinutes === null ? null : `${Math.floor(draft.timeMinutes / 60)}:${String(draft.timeMinutes % 60).padStart(2, "0")}`);
  return rows;
}

/** الباقي بعد المدفوع، حيث للاثنين معنى. */
export function remainingFils(draft: AskOperationDraft): number | null {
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
      if (label === "من عليهم مستحقات") return names.people.filter(person => person.owesMe).map(person => person.name);
      if (label === "من لهم مستحقات") return names.people.filter(person => person.iOwe).map(person => person.name);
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
    return line ? { operation, field, text: line.text, buttons: questionButtons(line.buttons, draft, field, ctx) } : null;
  }
  const operation = card.operations.findIndex((draft, index) => !card.unitAnswered[index] && saleAmountAmbiguous(draft));
  if (operation < 0) return null;
  const line = composeRecording("للمجموع أم للوحدة", [{ value: card.operations[operation]!.amountFils, unit: "fils" }]);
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
    if (["transfer", "collect", "pay_debt", "withdrawal", "deposit", "pay_schedule"].includes(draft.type)) return true;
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
    field => !removed.includes(field) && ((field === "person" || field === "box") ? requires(next, field) : true),
  );
  const needed = (Object.keys(filled) as AskDraftField[]).filter(
    field => !filled[field] && !kept.includes(field) && requires(next, field),
  );
  return [...kept, ...needed];
}

/* ---------- القيم ---------- */

function amountOf(text: string): number | null {
  const mention = readAmounts(text).findLast(item => item.kind === "amount" && item.fils !== null && !item.ambiguous);
  if (mention?.fils != null) return mention.fils;
  return /^\d+(?:[.,]\d+)?$/u.test(text.trim()) ? Math.round(Number(text.trim().replace(",", ".")) * 1000) : null;
}

function quantityOf(text: string): number | null {
  const mention = readAmounts(text).findLast(item => item.kind === "quantity" && item.value !== null);
  if (mention?.value != null) return mention.value;
  return /^\d+(?:[.,]\d+)?$/u.test(text.trim()) ? Math.round(Number(text.trim().replace(",", ".")) * 1000) : null;
}

/** الساعة من رقم الساعة («3»، «الساعة 3»، «15») — لا حساب تاريخ. */
function timeOf(text: string): number | null {
  const hour = /\d+/u.exec(text)?.[0];
  if (!hour) return null;
  const value = Number(hour);
  return value <= 23 ? value * 60 : null;
}

function categoryOf(text: string, labels: Readonly<Record<string, string>>): string | null {
  return EXPENSE_CATEGORY_KEYS.find(key => labels[key] === text.trim()) ?? null;
}

function boxOf(label: string): AskOperationDraft["box"] | null {
  if (label === BOX_NAMES.cash || /كاش/u.test(label)) return "cash";
  if (label === BOX_NAMES.account || /حساب/u.test(label)) return "account";
  if (label === "من مالي الخاص" || /مالي الخاص/u.test(label)) return "personal";
  return null;
}

/** قيمة نص مكتوب لسؤال البطاقة: ما يقرؤه المحرّك من مبلغ وكمية وساعة، وما يطابق من أسماء؛
 * null إن لم يصلح جواباً فيُعامل نصاً جديداً. التواريخ المكتوبة يفهمها المحرّك (طريق التعديل). */
export function typedAnswer(question: CardQuestion, text: string, ctx: AskQuestionContext): string | null {
  const said = text.trim();
  if (said.length === 0) return null;
  switch (question.field) {
    case "amount":
    case "paid": {
      const fils = amountOf(said);
      return fils === null ? null : String(fils);
    }
    case "quantity": {
      const quantity = quantityOf(said);
      return quantity === null ? null : String(quantity);
    }
    case "time": {
      const minutes = timeOf(said);
      return minutes === null ? null : String(minutes);
    }
    case "item":
      return ctx.names.products.find(product => said.includes(product.name))?.name ?? said;
    case "person":
      return ctx.names.people.find(person => said.includes(person.name))?.name ?? said;
    case "category":
      return categoryOf(said, ctx.labels);
    case "box":
    case "to_box": {
      if (/ما (دفعت|دفع|أدفع)|لم أدفع|باقي دين|عالآجل|بالدين/u.test(said)) return EXPENSE_NOT_PAID;
      return boxOf(said) === null ? null : said;
    }
    default:
      return null;
  }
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
    const quantity = (draft.quantityMilli ?? 1000) / 1000;
    const perUnit = value === "لكل وحدة";
    const next: AskOperationDraft = {
      ...draft,
      unitPriceFils: perUnit ? draft.amountFils : Math.round((draft.amountFils ?? 0) / quantity),
      amountFils: perUnit && draft.amountFils !== null ? Math.round(draft.amountFils * quantity) : draft.amountFils,
    };
    return { ...card, operations: card.operations.map((item, index) => (index === operation ? next : item)) };
  }
  const next: AskOperationDraft = { ...draft };
  switch (field) {
    case "amount":
      next.amountFils = amountOf(value);
      break;
    case "paid":
      next.paidFils = amountOf(value);
      break;
    case "quantity":
      next.quantityMilli = quantityOf(value);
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
    case "to_box":
      next.toBox = boxOf(value);
      break;
    case "date":
      next.effectiveOn = value;
      break;
  }
  /* مصروف لم يُدفع منه شيء هو شراء بالدين: بلا صندوق، وباسم من له الباقي. */
  if ((field === "box" || field === "paid") && next.paidFils === 0 && next.type === "expense") next.type = "credit_purchase";
  next.missing = missingAfter(next, [field]);
  const operations = card.operations.map((item, index) => (index === operation ? next : item));
  /* عُدّلت العملية: فحصها السابق لا يصلح. */
  return { ...card, operations, checks: card.checks.map((check, index) => (index === operation ? null : check)) };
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
    return setField(setField(card, question.operation, "to_box", to, ctx), question.operation, "box", from, ctx);
  }
  if (question.field === "date") {
    const date = dateOfLabel(label, ctx.today);
    return date === null ? card : setField(card, question.operation, "date", date, ctx);
  }
  return setField(card, question.operation, question.field, label, ctx);
}

/** شكل البطاقة للعرض: كل ما تحتاجه المكوّنات محسوباً هنا، بلا منطق في المكوّن. */
export interface AskCardView {
  title: string;
  /** صفوف كل عملية، وملاحظات فحصها بترقيمها في قائمة ملاحظات البطاقة (لأحداث الأزرار). */
  operations: Array<{ rows: CardRow[]; notices: Array<CardNotice & { index: number }> }>;
  unread: string[];
  /** «هل تسجّل هذه العملية؟» حين يلزم مراجعة صريحة ولم تتم. */
  review: { text: string; buttons: string[] } | null;
  question: CardQuestion | null;
  confirmEnabled: boolean;
  /** «حُفظ جزء» بعد حفظ بعض العمليات. */
  partial: string | null;
  /** خيارات حقول التعديل من البطاقة: أنواع المصروف بأسمائها والصناديق بكلماتها المعتمدة. */
  editOptions: { categories: string[]; boxes: string[] };
}

export function cardView(card: AskCard, ctx: AskQuestionContext): AskCardView {
  const notices = checkNotices(card, ctx);
  const needed = card.unread.length > 0 || card.notConfident;
  return {
    title: cardTitle(card),
    operations: card.operations.map((draft, operation) => ({
      rows: cardRows(draft, ctx),
      notices: notices.flatMap((notice, index) => (notice.operation === operation ? [{ ...notice, index }] : [])),
    })),
    unread: card.unread,
    review: needed && !card.reviewed ? reviewQuestion() : null,
    question: nextQuestion(card, ctx),
    confirmEnabled: canConfirm(card, ctx),
    partial: card.partial === null ? null : composeRecording("حُفظ جزء", [card.partial.saved, card.partial.remaining])?.text ?? null,
    editOptions: {
      categories: EXPENSE_CATEGORY_KEYS.flatMap(key => (ctx.labels[key] ? [ctx.labels[key]] : [])),
      boxes: [BOX_NAMES.cash, BOX_NAMES.account, "من مالي الخاص"],
    },
  };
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

/** وقت عمّان «HH:MM» من لحظة — لقالب «تكرار» ({وقت})؛ لا ساعة جهاز ولا حساب تاريخ. */
export function ammanClock(instant: string): string | null {
  const parsed = new Date(instant);
  if (Number.isNaN(parsed.valueOf())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(parsed);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find(item => item.type === type)?.value ?? "";
  return part("hour") && part("minute") ? `${part("hour")}:${part("minute")}` : null;
}

/* ---------- فحص ما قبل الحفظ ---------- */

/** ملاحظات الفحص بنصوص القسم 3 المعتمدة؛ لكل عملية ما ينطبق عليها. */
export function checkNotices(card: AskCard, ctx: AskQuestionContext): CardNotice[] {
  const notices: CardNotice[] = [];
  card.operations.forEach((draft, operation) => {
    const check = card.checks[operation];
    if (!check) return;
    const add = (key: CardNotice["key"], line: { text: string; buttons: string[] } | null): void => {
      if (line) notices.push({ key, operation, text: line.text, buttons: line.buttons });
    };
    if (check.duplicateOf && !card.accepted.second) {
      add("duplicate", composeRecording("تكرار", [ammanClock(check.duplicateOf.recordedAt) ?? ""]));
    }
    if (typeof check.boxAfterFils === "number" && check.boxAfterFils < 0) {
      const box = draft.box === null ? "" : draft.box === "personal" ? "من مالي الخاص" : (BOX_NAMES[draft.box] ?? draft.box);
      add("negative_box", composeRecording("الصندوق يصير سالباً", [box, { value: -check.boxAfterFils, unit: "fils" }]));
    }
    if (typeof check.outstandingFils === "number" && (draft.amountFils ?? 0) > check.outstandingFils) {
      add(
        "over_outstanding",
        composeRecording("أكبر من المستحق", [
          { value: check.outstandingFils, unit: "fils" },
          { value: draft.amountFils, unit: "fils" },
        ]),
      );
    }
    if (check.personKnown === false && !card.accepted.newName) {
      add("new_name", composeRecording("اسم غير موجود", [draft.personName ?? ""]));
    }
    if (draft.type === "pay_schedule" && !check.dueSchedule) {
      add("no_open_payment", composeRecording("لا دفعة مفتوحة", [draft.personName ?? ""]));
    }
    if (draft.type === "pay_schedule" && check.dueSchedule && draft.effectiveOn !== null && draft.effectiveOn !== ctx.today) {
      add("past_schedule", composeRecording("دفع موعد بتاريخ سابق"));
    }
  });
  return notices;
}

/** هل يمكن الضغط على «تأكيد»؟ لا سؤال ناقص، ومراجعة صريحة حيث تلزم، ولا ملاحظة تنتظر جواباً. */
export function canConfirm(card: AskCard, ctx: AskQuestionContext): boolean {
  if (card.phase !== "review") return false;
  /* بلا فحص الخادم لا حفظ: التكرار والموعد المطابق لا يُعرفان بدونه. */
  if (card.checks.some(check => check === null)) return false;
  if (nextQuestion(card, ctx) !== null) return false;
  if ((card.unread.length > 0 || card.notConfident) && !card.reviewed) return false;
  return checkNotices(card, ctx).every(notice => notice.key === "negative_box" || notice.key === "over_outstanding");
}

/** أثر زر ملاحظة فحص على البطاقة: قبول التكرار أو الاسم الجديد، أو جدولة الدفع اليوم، أو إلغاء، أو صفحة. */
export function noticeAction(
  card: AskCard,
  notice: CardNotice,
  label: string,
  ctx: AskQuestionContext,
): { card: AskCard; cancel: boolean; page: string | null } {
  const keep = (patch: Partial<AskCard>) => ({ card: { ...card, ...patch }, cancel: false, page: null });
  if (label === "لا، ألغِها" || label === "إلغاء") return { card, cancel: true, page: null };
  if (label === "افتح المواعيد") return { card, cancel: false, page: "/manage/payment-dates" };
  if (notice.key === "duplicate" && label === "سجّل عملية ثانية") {
    return keep({ accepted: { ...card.accepted, second: true } });
  }
  if (notice.key === "new_name" && label === "نعم، جديد") return keep({ accepted: { ...card.accepted, newName: true } });
  if (notice.key === "past_schedule" && label === "سجّله اليوم") {
    return keep({ operations: card.operations.map((draft, index) => (index === notice.operation ? { ...draft, effectiveOn: ctx.today } : draft)) });
  }
  if (notice.key === "new_name" && label === "اختر من القائمة") {
    /* يختار اسماً من القائمة: يسأل سؤال الشخص من جديد بأسماء المشروع. */
    const operations = card.operations.map((draft, index) =>
      index === notice.operation
        ? { ...draft, personName: null, missing: draft.missing.includes("person") ? draft.missing : [...draft.missing, "person"] }
        : draft,
    );
    return keep({ operations, phase: "asking" });
  }
  return { card, cancel: false, page: null };
}
