/**
 * من جزء الجملة إلى بطاقة عملية — المواصفة §2 و§3 (التسجيل).
 * الرقم بعد «بـ» أو قبل «دينار» هو المبلغ، والرقم قبل اسم المنتج كمية، و«كل وحدة بـ3» سعر وحدة.
 * كل ما خُمّن يدخل `guessed`؛ وكل ما ينقص البطاقة يدخل `missing` فتسأل عنه البطاقة.
 */
import type { AskBox, AskNamesResponse } from "../contract.js";
import type { AskDraftField, AskOperationDraft, AskOperationType } from "../conversation.js";
import { findCategory } from "./categories.js";
import {
  ALL_OUTSTANDING,
  boxOf,
  CREDIT,
  has,
  missingFields,
  readMoney,
  readPaid,
  transferBoxes,
  type Money,
} from "./draftParts.js";
import { inGroup, MONEY, OPS } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames } from "./names.js";
import { readPeriods } from "./periods.js";
import type { Segment } from "./segments.js";

/** قسط أو موعد دفع: المبلغ هو المستحق كله، فلا يُسأل عنه. */
export const SCHEDULE = cleanedGroup("قسط|اقساط|موعد|مواعيد|مستحق");
const WITHDRAWAL_VERB = cleanedGroup("سحبت|سحب|سحبوا|سحبون|لنفسي|لالي|ليا|مصروف البيت|سحوبات|بسحب|اسحب");
const EXPENSE_VERB = cleanedGroup("اعطيت|عملت|بدفع|ادفع|بصرف|اصرف|سجل");
const HOUSEHOLD = cleanedGroup("البيت|بيت|الدار|دار");
/** «سددت» و«سدد»: سداد، أو تحصيل إن سبقه اسم زبون. */
const SETTLED = cleanedGroup("سددت|سدد|سددها");
const DEBT = cleanedGroup("دين|الدين");
const TOOK = cleanedGroup("اخذت|اخذ|اخدت");
const PAID_TYPES: readonly AskOperationType[] = ["sale", "order", "expense", "credit_purchase"];
const CATEGORY_TYPES: readonly AskOperationType[] = ["expense", "credit_purchase", "pay_schedule"];

export interface DraftBuild {
  draft: AskOperationDraft;
  /** تاريخ قادم: لا يُسجَّل، ويُعرض إضافة موعد دفع. */
  future: boolean;
  /** أسماء متعددة طابقت: يحتاج سؤالاً قصيراً. */
  personOptions: string[];
  /** رقم غامض ببدائل. */
  alternatives: number[] | null;
}

/** عبارة من كلمتين متجاورتين، والأولى قد تلحقها «و» العطف. */
function hasPhrase(words: readonly string[], first: string, second: ReadonlySet<string>): boolean {
  return words.some(
    (word, index) => (word === first || word === `و${first}`) && inGroup(second, words[index + 1] ?? ""),
  );
}

/** فهرس الفعل من مجموعة يليه حرف معين («اخذت من»). */
function verbFollowedBy(words: readonly string[], verbs: ReadonlySet<string>, follower: string): number {
  return words.findIndex((word, index) => inGroup(verbs, word) && words[index + 1] === follower);
}

/** «اخذت من سامر»: أخذ من شخص = تحصيل، لا شراء ولا سحب. */
function tookFromPerson(words: readonly string[], people: readonly string[]): boolean {
  const at = verbFollowedBy(words, TOOK, "من");
  return at >= 0 && findNames(words.slice(at + 2), people).length > 0;
}

/** «سلمى سددت كل التي عليها»: الزبون قبل الفعل، فالعملية تحصيل لا سداد. */
function personBeforeVerb(words: readonly string[], people: readonly string[]): boolean {
  const verbAt = words.findIndex(word => inGroup(SETTLED, word));
  return verbAt > 0 && findNames(words.slice(0, verbAt), people).length > 0;
}

/** الفعل «دفعت»: سداد دين، أو دفع موعد، أو تحصيل إن سبقه زبون، أو مصروف. */
function paidType(words: readonly string[], people: readonly string[]): AskOperationType | null {
  if (!has(words, MONEY.paid)) return null;
  if (has(words, DEBT)) return "pay_debt";
  if (has(words, SCHEDULE)) return "pay_schedule";
  if (has(words, SETTLED)) return personBeforeVerb(words, people) ? "collect" : "pay_debt";
  return "expense";
}

/** «مصروف البيت» سحب شخصي لا شراء، وإن سبقه «أخذت». */
function isWithdrawal(words: readonly string[]): boolean {
  return has(words, WITHDRAWAL_VERB) || hasPhrase(words, "مصروف", HOUSEHOLD);
}

/** «اشتريت طحين بالدين»: شراء بالدين؛ وإلا مصروف. */
function boughtType(words: readonly string[]): AskOperationType {
  return has(words, CREDIT) ? "credit_purchase" : "expense";
}

/** «صرفت»، «اعطيت»، «سجل»: مصروف؛ وإلا النوع الموروث من الجزء السابق. */
function expenseOrInherited(
  words: readonly string[],
  inherited: AskOperationType | null,
): AskOperationType | null {
  return has(words, MONEY.spent) || has(words, EXPENSE_VERB) ? "expense" : inherited;
}

interface WordsContext {
  words: readonly string[];
  people: readonly string[];
  inherited: AskOperationType | null;
}

type Detect = (context: WordsContext) => AskOperationType | null;
const when =
  (condition: (words: readonly string[]) => boolean, type: AskOperationType): Detect =>
  context =>
    condition(context.words) ? type : null;

/** ترتيب الفحص مهم: الفعل الأخص قبل الأعم. */
const DETECTORS: readonly Detect[] = [
  when(words => has(words, OPS.transfer), "transfer"),
  context => (tookFromPerson(context.words, context.people) ? "collect" : null),
  when(isWithdrawal, "withdrawal"),
  when(words => has(words, OPS.deposit), "deposit"),
  when(words => has(words, OPS.paidDebt), "pay_debt"),
  when(words => has(words, OPS.order), "order"),
  // «دخل مبيعات» بيع؛ و«قبضت من رنا» تحصيل.
  when(words => has(words, MONEY.sold), "sale"),
  when(words => has(words, OPS.collected) || has(words, MONEY.received), "collect"),
  context => (has(context.words, MONEY.bought) ? boughtType(context.words) : null),
  context => paidType(context.words, context.people),
  context => expenseOrInherited(context.words, context.inherited),
];

/** نوع العملية من أفعال الجزء وأسمائه، أو النوع الموروث من الجزء السابق. */
export function detectType(
  words: readonly string[],
  inherited: AskOperationType | null,
  people: readonly string[],
): AskOperationType | null {
  const context = { words, people, inherited };
  return DETECTORS.map(detect => detect(context)).find(type => type !== null) ?? null;
}

function namesOf(
  words: readonly string[],
  names: AskNamesResponse,
): { persons: string[]; schedule: string | null } {
  const persons = [
    ...new Set(
      findNames(
        words,
        names.people.map(person => person.name),
      ).map(hit => hit.name),
    ),
  ];
  const schedule = findNames(
    words,
    names.schedules.map(item => item.name),
  )[0];
  return { persons, schedule: schedule?.name ?? null };
}

/** الصندوق: التحويل له صندوقان، والنوع المصروفي يقبل «من مالي الخاص». */
function boxFor(type: AskOperationType, words: readonly string[], transfer: { box: AskBox | null }) {
  return type === "transfer" ? transfer.box : boxOf(words, CATEGORY_TYPES.includes(type));
}

function guessedFields(category: boolean, time: boolean, box: boolean): AskDraftField[] {
  const fields: AskDraftField[] = [];
  if (category) fields.push("category");
  if (time) fields.push("time");
  if (box) fields.push("box");
  return fields;
}

/** تاريخ الجزء: في الطلب الجديد أقرب يوم قادم، وفي غيره أقرب يوم مضى. */
function dayOf(segmentText: string, type: AskOperationType, today: string): string | null {
  const dayMode = type === "order" ? "future" : "past";
  const reading = readPeriods(segmentText, today, { dayMode }).find(item => item.period.kind === "day");
  return reading?.period.from ?? null;
}

/** المدفوع داخل البيع والطلب والشراء؛ والشراء الذي بقي بعضه دين. */
function paidOf(
  type: AskOperationType,
  words: readonly string[],
  money: Money,
  segmentText: string,
): number | null {
  return PAID_TYPES.includes(type) ? readPaid(words, money, segmentText) : null;
}

function finalType(
  detected: AskOperationType,
  words: readonly string[],
  money: Money,
  segmentText: string,
): AskOperationType {
  const paidFils = paidOf(detected, words, money, segmentText);
  const unpaid = paidFils !== null && money.amount !== null && paidFils < money.amount;
  return detected === "expense" && unpaid ? "credit_purchase" : detected;
}

/** الاسم: الزبون أو المورد؛ ودفع الموعد باسم الموعد. */
function personNameOf(
  type: AskOperationType,
  persons: readonly string[],
  schedule: string | null,
): string | null {
  if (persons[0]) return persons[0];
  return type === "pay_schedule" ? schedule : null;
}

/** سياق الجزء: الأرقام والتاريخ والأسماء والنوع والصندوق. */
interface Context {
  type: AskOperationType;
  detected: AskOperationType;
  money: Money;
  day: string | null;
  persons: string[];
  schedule: string | null;
  words: readonly string[];
  itemName: string | null;
  category: string | null;
  categoryGuessed: boolean;
  allOutstanding: boolean;
  paidFils: number | null;
  transfer: { box: AskBox | null; toBox: AskBox | null; guessed: boolean };
}

function contextOf(
  segment: Segment,
  today: string,
  names: AskNamesResponse,
  inherited: AskOperationType | null,
  products: readonly string[],
): Context | null {
  const words = segment.words;
  const people = names.people.map(person => person.name);
  const detected = detectType(words, inherited, people);
  if (!detected) return null;
  const segmentText = words.join(" ");
  const money = readMoney(segmentText, words, products);
  const { persons, schedule } = namesOf(words, names);
  const category = findCategory(words);
  return {
    type: finalType(detected, words, money, segmentText),
    detected,
    money,
    day: dayOf(segmentText, detected, today),
    persons,
    schedule,
    words,
    itemName:
      findNames(
        words,
        names.products.map(product => product.name),
      )[0]?.name ?? null,
    category: category?.category ?? null,
    categoryGuessed: category?.guessed === true,
    allOutstanding: detected === "collect" && has(words, ALL_OUTSTANDING),
    paidFils: paidOf(detected, words, money, segmentText),
    transfer: transferBoxes(words),
  };
}

/** التاريخ القادم لا يُسجَّل: يصير موعد دفع، فتُخلى بطاقته من التاريخ. */
function isFuture(context: Context, today: string): boolean {
  return context.detected !== "order" && context.day !== null && context.day > today;
}

function draftOf(context: Context, today: string): AskOperationDraft {
  const { type, money, transfer } = context;
  const future = isFuture(context, today);
  const draft: AskOperationDraft = {
    type,
    amountFils: context.allOutstanding ? null : money.amount,
    unitPriceFils: money.unitPriceFils,
    quantityMilli: money.quantityMilli,
    paidFils: context.paidFils,
    category: CATEGORY_TYPES.includes(type) ? context.category : null,
    personName: personNameOf(type, context.persons, context.schedule),
    itemName: context.itemName,
    box: boxFor(type, context.words, transfer),
    toBox: type === "transfer" ? transfer.toBox : null,
    effectiveOn: future ? null : context.day,
    timeMinutes: money.timeMinutes,
    missing: [],
    guessed: guessedFields(context.categoryGuessed, money.timeGuessed, transfer.guessed),
  };
  return { ...draft, missing: missingFields(type, draft, context.allOutstanding) };
}

/** بطاقة واحدة من جزء واحد، أو null إن لم يكن الجزء عملية. */
export function buildDraft(
  segment: Segment,
  today: string,
  names: AskNamesResponse,
  inherited: AskOperationType | null,
  products: readonly string[],
): DraftBuild | null {
  const context = contextOf(segment, today, names, inherited, products);
  if (!context) return null;
  return {
    draft: draftOf(context, today),
    future: isFuture(context, today),
    personOptions: context.persons,
    alternatives: context.money.alternatives,
  };
}
