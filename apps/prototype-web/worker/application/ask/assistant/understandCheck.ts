/**
 * فحص الفهم (أمر «اسأل مايكرو» 2/1/2027، البند أ3): جواب النموذج بيانات غير
 * موثوق، ومايكرو يفحصه قبل أن يراه أحد. النموذج لا يحسب ولا يقرر ما هو تخمين؛
 * كل حساب هنا بفلس صحيح، وكل ما لا أصل له في كلام المستخدم أو في سطور
 * `CONTEXT` يبقى مع «تأكّد منه» (`guessed`) و`confident = false`.
 *  - النوع `page` يفتح صفحته ولا يسجّل شيئاً؛ والحقول الغائبة تبقى غائبة لا null.
 *  - المبلغ = المدفوع + الباقي حين لم يُذكر؛ والمدفوع = المبلغ × نسبة `paid_share`.
 *  - الصندوق أو التاريخ الذي لا أصل له في الرسالة يُعلَّم «تأكّد منه».
 *  - رسالة فيها عملية وسؤال تُحفظ عمليتها وأرقام سؤالها معاً.
 * دالة خالصة: لا قاعدة ولا شبكة، وتُختبر بمزوّد يخترع ما يشاء.
 */
import {
  ASK_PAGES,
  ASK_TOPICS,
  type AskDraftField,
  type AskOperationDraft,
  type AskOperationType,
  type AskPage,
  type AskUnderstanding,
} from "../../../../../../src/domain/ask/conversation.js";
import type { AskCompare, AskPeriod } from "../../../../../../src/domain/ask/contract.js";
import { ASK_QUESTIONS } from "../../../../../../src/domain/ask/questions.js";
import { EXPENSE_CATEGORIES } from "../../../../../../src/domain/manage/ledger/accounts.js";
import { addFils, mulFilsByQuantityMilli } from "../../../../../../src/domain/manage/money/fils.js";
import { parseDateOnly } from "../../../clock.ts";
import { readAmounts } from "../../../../../../src/domain/ask/understanding/amounts.js";
import { readPeriods } from "../../../../../../src/domain/ask/understanding/periods.js";
import {
  has,
  missingFields,
  PERSONAL,
  RECORD_CASH,
} from "../../../../../../src/domain/ask/understanding/draftParts.js";
import { MONEY } from "../../../../../../src/domain/ask/understanding/lexicon.js";
import { wordsOf } from "../../../../../../src/domain/ask/understanding/parts.js";
import { recordVerbIn } from "../../../../../../src/domain/ask/understanding/recordPath.js";
import { decimalToFils } from "./amounts.ts";
import { contextDayDates, contextRanges, type UnderstandContextInput } from "./context.ts";
import {
  ASK_INTENT_KINDS,
  ASK_OPERATION_BOXES,
  ASK_OPERATIONS_MAX,
  ASK_OPERATION_TYPES,
  ASK_PAID_SHARES,
  ASK_QUESTION_IDS_MAX,
  ASK_TEXT_FIELD_MAX,
  ASK_TO_BOXES,
  type AskPaidShare,
} from "./schemas.ts";
import type { NameTokenizer } from "./privacy.ts";

export interface UnderstandCheckContext {
  /** نص المستخدم بعد التنظيف (بلا هاتف ولا بريد ولا رابط، والأسماء رموز). */
  cleanText: string;
  /** الرسالتان السابقتان بعد التنظيف — أصل للأرقام التي قالها المستخدم قبله. */
  cleanRecent: string[];
  /** طلب الفهم الذي بُني عليه الطلب: اليوم والمسودات والسؤال السابق وسؤال المساعد. */
  input: UnderstandContextInput;
  names: NameTokenizer;
}

const QUESTION_IDS = new Set(ASK_QUESTIONS.map(question => question.id));
const TO_BOXES = new Set<string>(ASK_TO_BOXES);
const OPERATION_BOXES = new Set<string>(ASK_OPERATION_BOXES);
const CATEGORIES = new Set<string>(EXPENSE_CATEGORIES);
const PAGES = new Set<string>(ASK_PAGES);
const TOPICS = new Set<string>(ASK_TOPICS);

/** نسبة المدفوع من المبلغ: بسط ومقام صحيحان، فالحساب بفلس صحيح بلا كسور. */
const SHARE_FRACTIONS: Record<AskPaidShare, readonly [number, number]> = {
  none: [0, 1],
  quarter: [1, 4],
  third: [1, 3],
  half: [1, 2],
  two_thirds: [2, 3],
  three_quarters: [3, 4],
  all: [1, 1],
};

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isoDateOrNull(value: unknown): string | null {
  const text = stringOrNull(value);
  return text !== null && parseDateOnly(text) !== null ? text : null;
}

function timeMinutesOrNull(value: unknown): number | null {
  const text = stringOrNull(value);
  if (text === null) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** كل مبلغ وكمية في كلام المستخدم (بالأرقام أو بالكلمات)، بقارئ فهم الكلام نفسه.
 * الرقم الغامض ورقم الطلب والتاريخ والوقت ليست أصلاً لمبلغ. */
function originsIn(texts: readonly string[]): Set<number> {
  const found = new Set<number>();
  for (const mention of texts.flatMap(text => readAmounts(text))) {
    if (mention.fils !== null && !mention.ambiguous) found.add(mention.fils);
    if (mention.kind === "quantity" && mention.value !== null) found.add(mention.value);
  }
  return found;
}

/** عدد من النموذج: نصاً → فلس (أو كمية بالملي)، ومعه هل له أصل في النص. */
function numberOrNull(value: unknown, origins: Set<number>): { milli: number | null; hasOrigin: boolean } {
  const text = typeof value === "number" ? String(value) : stringOrNull(value);
  const milli = text === null ? null : decimalToFils(text);
  if (milli === null || !Number.isSafeInteger(milli) || milli < 0) return { milli: null, hasOrigin: false };
  return { milli, hasOrigin: origins.has(milli) };
}

/** المدفوع من نسبته: المبلغ × البسط ÷ المقام، مقرَّباً مرة واحدة إلى فلس صحيح.
 * مثال: 110 دنانير (11000 فلس) ونصها → 11000 × 1 ÷ 2 = 5500 فلس؛ والثلث → 3667 فلس. */
export function paidFromShare(amountFils: number, share: AskPaidShare): number {
  const [numerator, denominator] = SHARE_FRACTIONS[share];
  return Math.floor((amountFils * numerator + denominator / 2) / denominator);
}

/** الاسم: رمز «شخص N» يُعاد إلى اسمه، أو نص يطابق مسجلاً؛ ما عدّه يُسقط. */
function personOrNull(value: unknown, names: NameTokenizer): string | null {
  const text = stringOrNull(value);
  if (text === null) return null;
  const restored = names.restore(text);
  return names.names.some(name => name === restored) ? restored : null;
}

const emptyDraft = (type: AskOperationType): AskOperationDraft => ({
  type,
  amountFils: null,
  unitPriceFils: null,
  quantityMilli: null,
  paidFils: null,
  category: null,
  personName: null,
  itemName: null,
  box: null,
  toBox: null,
  effectiveOn: null,
  timeMinutes: null,
  missing: [],
  guessed: [],
});

/** كلمة صندوق في كلام المستخدم تطابق الصندوق الذي أعاده النموذج؟ */
function boxOriginated(box: string, words: readonly string[]): boolean {
  if (box === "personal") return has(words, PERSONAL);
  if (box === "account") return has(words, MONEY.account);
  return has(words, RECORD_CASH);
}

/** تواريخ لها أصل: أيام `CONTEXT`، وتاريخ مكتوب في النص، ويوم قرأه مايكرو من كلام المستخدم. */
function dateOrigins(context: UnderstandCheckContext): Set<string> {
  const dates = contextDayDates(context.input.today);
  for (const match of context.cleanText.matchAll(/\d{4}-\d{2}-\d{2}/g)) dates.add(match[0]);
  for (const dayMode of ["past", "future"] as const) {
    for (const reading of readPeriods(context.cleanText, context.input.today, { dayMode })) {
      if (reading.period.from !== null) dates.add(reading.period.from);
    }
  }
  return dates;
}

/** فترات لها أصل: سطور `CONTEXT`، وفترة قرأها مايكرو من كلام المستخدم. */
function periodOrigins(context: UnderstandCheckContext): Set<string> {
  const ranges = new Set<string>(contextRanges(context.input));
  for (const reading of readPeriods(context.cleanText, context.input.today)) {
    const { period } = reading;
    if (period.from !== null) ranges.add(`${period.from}..${period.to}`);
  }
  return ranges;
}

/** أنواع الرسالة التي تحمل أرقام أسئلة أو عمليات. */
const QUESTION_KINDS: ReadonlySet<string> = new Set(["question", "record", "followup"]);
const OPERATION_KINDS: ReadonlySet<string> = new Set(["record", "edit"]);

/**
 * فحص جواب الفهم وبناء `AskUnderstanding`. ما فشل في الفحص لا يُمرّ بثقة:
 * يُسقط أو يُعلَّم تخميناً، و`confident` تصير false.
 */
export function checkUnderstanding(json: unknown, context: UnderstandCheckContext): AskUnderstanding {
  const record =
    typeof json === "object" && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {};
  const origins = originsIn([context.cleanText, ...context.cleanRecent]);
  const words = wordsOf(context.cleanText);
  const unread: string[] = [];
  let confident = record.confidence === "high";
  const guessedOther = new Set<string>();
  const fail = (): void => {
    confident = false;
  };

  const rawKind = stringOrNull(record.kind);
  let kind: AskUnderstanding["kind"] =
    rawKind !== null && (ASK_INTENT_KINDS as readonly string[]).includes(rawKind)
      ? (rawKind as AskUnderstanding["kind"])
      : "unknown";
  if (kind === "unknown" && rawKind !== "unknown") fail();

  const rawQuestionIds = Array.isArray(record.question_ids) ? record.question_ids : [];
  const questionIds = rawQuestionIds
    .filter((id): id is number => typeof id === "number" && Number.isInteger(id) && QUESTION_IDS.has(id))
    .slice(0, ASK_QUESTION_IDS_MAX);
  if (rawQuestionIds.length !== questionIds.length) fail();
  if (!QUESTION_KINDS.has(kind)) questionIds.length = 0;

  /* الفترة: تاريخان صحيحان مرتّبان، ولها أصل في سطور CONTEXT أو في كلام المستخدم. */
  let period: AskPeriod | null = null;
  if (typeof record.period === "object" && record.period !== null && !Array.isArray(record.period)) {
    const raw = record.period as Record<string, unknown>;
    const from = isoDateOrNull(raw.from);
    const to = isoDateOrNull(raw.to);
    if (from !== null && to !== null && from <= to) {
      period = { kind: "range", from, to };
      if (!periodOrigins(context).has(`${from}..${to}`)) {
        guessedOther.add("period");
        fail();
      }
    } else if (stringOrNull(raw.from) !== null || stringOrNull(raw.to) !== null) {
      fail();
    }
  }

  const compareRaw = stringOrNull(record.compare_to);
  const compare: AskCompare | null =
    compareRaw === "previous" || compareRaw === "same_last_year" ? compareRaw : null;
  if (compareRaw !== null && compare === null) fail();

  const person = personOrNull(record.person, context.names);
  const rawPerson = stringOrNull(record.person);
  if (rawPerson !== null && person === null) {
    unread.push(rawPerson);
    fail();
  }
  /* اسم المنتج يُطابق على الهاتف بمنتجات المشروع: بلا مطابقة لا يُجاب عن كل المنتجات بصمت. */
  const product = stringOrNull(record.product);
  if (product !== null) {
    unread.push(product);
    fail();
  }
  const component = stringOrNull(record.component);

  const categoryRaw = stringOrNull(record.category);
  const category = categoryRaw !== null && CATEGORIES.has(categoryRaw) ? categoryRaw : undefined;
  if (categoryRaw !== null && category === undefined) fail();

  const boxRaw = stringOrNull(record.box);
  const box = boxRaw === "cash" || boxRaw === "account" ? boxRaw : undefined;
  if (boxRaw !== null && box === undefined) fail();

  const orderNumber =
    typeof record.order_no === "number" && Number.isInteger(record.order_no) && record.order_no > 0
      ? record.order_no
      : undefined;
  const rawTopic = stringOrNull(record.topic);
  const topic = rawTopic !== null && TOPICS.has(rawTopic) ? rawTopic : null;
  if (rawTopic !== null && topic === null) fail();

  const { previousQuestion, advisor, drafts } = context.input;
  /* النوع page: صفحة من القائمة، ولا عملية معه. */
  const rawPage = stringOrNull(record.page);
  let page: AskPage | null = null;
  if (kind === "page") {
    if (rawPage !== null && PAGES.has(rawPage)) page = rawPage as AskPage;
    else {
      kind = "unknown";
      fail();
    }
  }
  /* النوع followup: تتمة للسؤال السابق، فلا معنى له بدونه؛ وأرقامه منه. */
  if (kind === "followup") {
    if (previousQuestion === null) {
      kind = "unknown";
      fail();
    } else {
      const inherited = questionIds.filter(id => id === previousQuestion.id);
      if (inherited.length === 0) fail();
      questionIds.length = 0;
      questionIds.push(...(inherited.length > 0 ? inherited : [previousQuestion.id]));
      if (period === null && previousQuestion.period !== null) period = previousQuestion.period;
    }
  }
  /* جواب سؤال المساعد (النسخة الثالثة، ج11): مع سؤال مفتوح لا تكون الرسالة تسجيلاً إلا بفعل
   * تسجيل يقرؤه قارئ مايكرو نفسه؛ وإلا فهو جواب لا عملية («حوالي ستين»، «بالكاش»). */
  if (advisor !== null && OPERATION_KINDS.has(kind) && !recordVerbIn(words, [])) {
    kind = "unknown";
    fail();
  }
  /* موضوع الاستشارة: من النموذج، وإلا من سطر سؤال المساعد، وإلا عام. */
  const finalTopic = topic ?? (kind === "advice" ? (advisor?.topic ?? "general") : null);

  /* العمليات للتسجيل والتعديل وحدهما: مع نوع آخر تُسقط كلها (النوع page يفتح صفحته ولا يسجّل). */
  const rawOperations =
    Array.isArray(record.operations) && OPERATION_KINDS.has(kind) ? record.operations : [];
  if (Array.isArray(record.operations) && record.operations.length > 0 && !OPERATION_KINDS.has(kind)) fail();
  if (rawOperations.length > ASK_OPERATIONS_MAX) fail();
  const operations: AskOperationDraft[] = [];
  const dates = dateOrigins(context);
  for (const rawOperation of rawOperations.slice(0, ASK_OPERATIONS_MAX)) {
    const operation =
      typeof rawOperation === "object" && rawOperation !== null && !Array.isArray(rawOperation)
        ? (rawOperation as Record<string, unknown>)
        : null;
    const type = stringOrNull(operation?.type);
    if (operation === null || type === null || !(ASK_OPERATION_TYPES as readonly string[]).includes(type)) {
      fail();
      continue;
    }
    let draft: AskOperationDraft;
    if (kind === "edit") {
      /* تعديل مسودة مفتوحة: رقمها من الطلب، ونوعها منها، ثم الحقول المصححة فقط. */
      const draftNo =
        typeof operation.draft_no === "number" && Number.isInteger(operation.draft_no)
          ? operation.draft_no
          : null;
      const open = draftNo === null ? undefined : drafts[draftNo - 1];
      if (open === undefined || open.type !== type) {
        fail();
        continue;
      }
      draft = { ...open, draftNo: draftNo ?? 0, missing: [], guessed: [...open.guessed] };
    } else {
      draft = emptyDraft(type as AskOperationType);
    }
    const amount = numberOrNull(operation.amount, origins);
    /* مبلغ صفر ليس عملية: يُترك ناقصاً فيُسأل عنه. */
    draft.amountFils = amount.milli === 0 ? null : amount.milli;
    if (draft.amountFils !== null && !amount.hasOrigin) draft.guessed.push("amount");
    const paid = numberOrNull(operation.paid, origins);
    draft.paidFils = paid.milli;
    if (paid.milli !== null && !paid.hasOrigin) draft.guessed.push("paid");
    /* المبلغ من المدفوع والباقي حين لم يُذكر: 7.5 + 2 = 9.5 دينار = 9500 فلس. */
    const remaining = numberOrNull(operation.remaining, origins);
    if (draft.amountFils === null && paid.milli !== null && remaining.milli !== null) {
      draft.amountFils = addFils(paid.milli, remaining.milli);
    }
    if (remaining.milli !== null && !remaining.hasOrigin) draft.guessed.push("amount");
    /* المدفوع من نسبته: المبلغ × البسط ÷ المقام، بفلس صحيح (11000 ونصها = 5500). */
    const shareRaw = stringOrNull(operation.paid_share);
    const share =
      shareRaw !== null && (ASK_PAID_SHARES as readonly string[]).includes(shareRaw)
        ? (shareRaw as AskPaidShare)
        : null;
    if (shareRaw !== null && share === null) draft.guessed.push("paid");
    if (share === "none") {
      if (draft.paidFils === null) draft.paidFils = 0;
      else if (draft.paidFils !== 0) draft.guessed.push("paid");
    } else if (share !== null && draft.amountFils !== null) {
      const fromShare = paidFromShare(draft.amountFils, share);
      if (draft.paidFils === null) draft.paidFils = fromShare;
      else if (draft.paidFils !== fromShare) draft.guessed.push("paid");
    }
    /* المبلغ من سعر الوحدة والكمية حين لم يُذكر: 6 دنانير × 2 = 12000 فلس. */
    const unitPrice = numberOrNull(operation.unit_price, origins);
    draft.unitPriceFils = unitPrice.milli === 0 ? null : unitPrice.milli;
    if (draft.unitPriceFils !== null && !unitPrice.hasOrigin) draft.guessed.push("amount");
    const quantity = numberOrNull(operation.quantity, origins);
    draft.quantityMilli = quantity.milli === 0 ? null : quantity.milli;
    if (draft.quantityMilli !== null && !quantity.hasOrigin) draft.guessed.push("quantity");
    if (draft.amountFils === null && draft.unitPriceFils !== null && draft.quantityMilli !== null) {
      draft.amountFils = mulFilsByQuantityMilli(draft.unitPriceFils, draft.quantityMilli);
    }
    /* المدفوع والباقي معاً لا يطابقان المبلغ المذكور: كلاهما يُعلَّم. */
    if (
      draft.amountFils !== null &&
      draft.paidFils !== null &&
      remaining.milli !== null &&
      addFils(draft.paidFils, remaining.milli) !== draft.amountFils
    ) {
      draft.guessed.push("amount", "paid");
    }
    if (draft.paidFils !== null && draft.amountFils !== null && draft.paidFils > draft.amountFils)
      draft.guessed.push("paid");
    const operationCategory = stringOrNull(operation.category);
    if (operationCategory !== null && CATEGORIES.has(operationCategory)) draft.category = operationCategory;
    else if (operationCategory !== null) draft.guessed.push("category");
    const operationPerson = personOrNull(operation.person, context.names);
    if (operationPerson !== null) draft.personName = operationPerson;
    else if (stringOrNull(operation.person) !== null) draft.guessed.push("person");
    const item = stringOrNull(operation.item);
    draft.itemName = item === null ? null : Array.from(item).slice(0, ASK_TEXT_FIELD_MAX).join("");
    const operationBox = stringOrNull(operation.box);
    if (operationBox !== null && OPERATION_BOXES.has(operationBox)) {
      draft.box = operationBox as AskOperationDraft["box"];
      /* الصندوق بلا كلمة صندوق في كلام المستخدم: «تأكّد منه». */
      if (!boxOriginated(operationBox, words)) draft.guessed.push("box");
    } else if (operationBox !== null) draft.guessed.push("box");
    const toBox = stringOrNull(operation.to_box);
    if (toBox !== null && TO_BOXES.has(toBox)) {
      draft.toBox = toBox as AskOperationDraft["toBox"];
      if (!boxOriginated(toBox, words)) draft.guessed.push("to_box");
    } else if (toBox !== null) draft.guessed.push("to_box");
    const date = isoDateOrNull(operation.date);
    if (date !== null) {
      /* موعد الطلب يكون قادماً؛ وغيره تسجيل لما حدث، فالتاريخ القادم لا يُقبل ويُسأل عنه. */
      if (draft.type !== "order" && date > context.input.today) draft.guessed.push("date");
      else {
        draft.effectiveOn = date;
        /* التاريخ بلا أصل في كلام المستخدم ولا في سطور CONTEXT: «تأكّد منه». */
        if (!dates.has(date)) draft.guessed.push("date");
      }
    } else if (stringOrNull(operation.date) !== null) draft.guessed.push("date");
    draft.timeMinutes = timeMinutesOrNull(operation.time);
    if (draft.timeMinutes === null && stringOrNull(operation.time) !== null) draft.guessed.push("time");
    if (draft.guessed.length > 0) fail();
    draft.guessed = [...new Set<AskDraftField>(draft.guessed)];
    /* شروط النقص نفسها التي يطبقها فهم مايكرو: شكل واحد للبطاقة من المصدرين. */
    draft.missing = missingFields(draft.type, draft, false);
    operations.push(draft);
  }
  /* سؤال بلا رقم سؤال، أو تسجيل أو تعديل بلا عملية: لا شيء يُعرض بثقة. */
  if (kind === "question" && questionIds.length === 0) fail();
  if (OPERATION_KINDS.has(kind) && operations.length === 0) fail();

  return {
    kind,
    source: "assistant",
    confident,
    questionIds,
    period,
    compare,
    filter: {
      ...(person === null ? {} : { personName: person }),
      ...(category === undefined ? {} : { category }),
      ...(box === undefined ? {} : { box }),
      ...(orderNumber === undefined ? {} : { orderNumber }),
    },
    params: component === null ? {} : { componentName: component },
    operations,
    topic: finalTopic as AskUnderstanding["topic"],
    choice: null,
    unread,
    ...(guessedOther.size === 0 ? {} : { guessedOther: [...guessedOther] }),
    page,
  };
}
