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
} from "./draftParts.js";
import { inGroup, MONEY, OPS } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames } from "./names.js";
import { readPeriods } from "./periods.js";
import type { Segment } from "./segments.js";

/** قسط أو موعد دفع: المبلغ هو المستحق كله، فلا يُسأل عنه. */
export const SCHEDULE = cleanedGroup("قسط|اقساط|موعد|مواعيد|مستحق");
const WITHDRAWAL_VERB = cleanedGroup("سحبت|سحبون|لنفسي|لالي|ليا|مصروف البيت|سحوبات|بسحب|اسحب");
const EXPENSE_VERB = cleanedGroup("اعطيت|عملت|بدفع|ادفع|بصرف|اصرف|سجل");
const HOUSEHOLD = cleanedGroup("البيت|بيت|الدار|دار");
/** «سددت» و«سدد»: سداد، أو تحصيل إن سبقه اسم زبون. */
const SETTLED = cleanedGroup("سددت|سدد|سددها");
const DEBT = cleanedGroup("دين|الدين");
const TOOK = cleanedGroup("اخذت|اخذ|اخدت");
const PAID_TYPES: readonly AskOperationType[] = ["sale", "order", "expense", "credit_purchase"];
const CATEGORY_TYPES: readonly AskOperationType[] = ["expense", "credit_purchase"];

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

/** نوع العملية من أفعال الجزء وأسمائه، أو النوع الموروث من الجزء السابق. */
export function detectType(
  words: readonly string[],
  inherited: AskOperationType | null,
  people: readonly string[],
): AskOperationType | null {
  if (has(words, OPS.transfer)) return "transfer";
  if (tookFromPerson(words, people)) return "collect";
  // «مصروف البيت» سحب شخصي لا شراء، وإن سبقه «أخذت».
  if (has(words, WITHDRAWAL_VERB) || hasPhrase(words, "مصروف", HOUSEHOLD)) return "withdrawal";
  if (has(words, OPS.deposit)) return "deposit";
  if (has(words, OPS.paidDebt)) return "pay_debt";
  if (has(words, OPS.collected)) return "collect";
  if (has(words, OPS.order)) return "order";
  if (has(words, MONEY.sold)) return "sale";
  if (has(words, MONEY.bought)) return has(words, CREDIT) ? "credit_purchase" : "expense";
  const paid = paidType(words, people);
  if (paid) return paid;
  return has(words, MONEY.spent) || has(words, EXPENSE_VERB) ? "expense" : inherited;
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
function boxFor(
  type: AskOperationType,
  words: readonly string[],
  transfer: { box: AskBox | null },
): AskBox | "personal" | null {
  if (type === "transfer") return transfer.box;
  return boxOf(words, CATEGORY_TYPES.includes(type));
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
  return (
    readPeriods(segmentText, today, { dayMode }).find(reading => reading.period.kind === "day")?.period
      .from ?? null
  );
}

/** بطاقة واحدة من جزء واحد، أو null إن لم يكن الجزء عملية. */
export function buildDraft(
  segment: Segment,
  today: string,
  names: AskNamesResponse,
  inherited: AskOperationType | null,
  products: readonly string[],
): DraftBuild | null {
  const words = segment.words;
  const people = names.people.map(person => person.name);
  const detected = detectType(words, inherited, people);
  if (!detected) return null;
  const segmentText = words.join(" ");
  const money = readMoney(segmentText, words, products);
  const day = dayOf(segmentText, detected, today);
  const future = detected !== "order" && day !== null && day > today;
  const { persons, schedule } = namesOf(words, names);
  const productHits = findNames(
    words,
    names.products.map(product => product.name),
  );
  const category = findCategory(words);
  const allOutstanding = detected === "collect" && has(words, ALL_OUTSTANDING);
  const paidFils = PAID_TYPES.includes(detected) ? readPaid(words, money, segmentText) : null;
  const unpaid = paidFils !== null && money.amount !== null && paidFils < money.amount;
  const type: AskOperationType = detected === "expense" && unpaid ? "credit_purchase" : detected;
  const transfer = transferBoxes(words);
  const draft: AskOperationDraft = {
    type,
    amountFils: allOutstanding ? null : money.amount,
    unitPriceFils: money.unitPriceFils,
    quantityMilli: money.quantityMilli,
    paidFils,
    category: CATEGORY_TYPES.includes(type) ? (category?.category ?? null) : null,
    personName: persons[0] ?? (type === "pay_schedule" ? schedule : null),
    itemName: productHits[0]?.name ?? null,
    box: boxFor(type, words, transfer),
    toBox: type === "transfer" ? transfer.toBox : null,
    effectiveOn: future ? null : day,
    timeMinutes: money.timeMinutes,
    missing: [],
    guessed: guessedFields(category?.guessed === true, money.timeGuessed, transfer.guessed),
  };
  draft.missing = missingFields(type, draft, allOutstanding);
  return { draft, future, personOptions: persons, alternatives: money.alternatives };
}
