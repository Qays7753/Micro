/**
 * من جزء الجملة إلى بطاقة عملية — المواصفة §2 و§3 (التسجيل).
 * الرقم بعد «بـ» أو قبل «دينار» هو المبلغ، والرقم قبل اسم المنتج كمية، و«كل وحدة بـ3» سعر وحدة.
 * كل ما خُمّن يدخل `guessed`؛ وكل ما ينقص البطاقة يدخل `missing` فتسأل عنه البطاقة.
 */
import type { AskBox, AskNamesResponse } from "../contract.js";
import type { AskDraftField, AskOperationDraft, AskOperationType } from "../conversation.js";
import { readAmounts } from "./amounts.js";
import { findCategory } from "./categories.js";
import { inGroup, MONEY, OPS } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames } from "./names.js";
import { readPeriods } from "./periods.js";
import type { Segment } from "./segments.js";

/** بالدين أو لم يُدفع بعد. */
const CREDIT = cleanedGroup("بالدين|عالدفتر|لبعدين|اجل|لسا|ما دفعت|ما دفع|ما دفعوا|ما دفعلي");
const PAID_VERB = cleanedGroup("دفعت|دفعلي|سددلي|دفعتلي|دفع|مدفوع|عربون|عرابين|مقدم");
const SCHEDULE = cleanedGroup("قسط|اقساط|موعد|مواعيد|مستحق");
const ALL_OUTSTANDING = cleanedGroup("كل|كله|كلها");
const RECORD_CASH = cleanedGroup("كاش|نقد|نقدي|درج|جيب|محفظه");
const PERSONAL = cleanedGroup("جيبي|جيبتي|جيبك|الخاص|الشخصي|خاصتي");
const WITHDRAWAL_VERB = cleanedGroup("سحبت|سحبون|لنفسي|لالي|ليا|مصروف البيت|سحوبات|بسحب|اسحب");
const EXPENSE_VERB = cleanedGroup("اعطيت|عملت|بدفع|ادفع|بصرف|اصرف|سجل");
const HOUSEHOLD = cleanedGroup("البيت|بيت|الدار|دار");

export interface DraftBuild {
  draft: AskOperationDraft;
  /** تاريخ قادم: لا يُسجَّل، ويُعرض إضافة موعد دفع. */
  future: boolean;
  /** أسماء متعددة طابقت: يحتاج سؤالاً قصيراً. */
  personOptions: string[];
  /** رقم غامض ببدائل. */
  alternatives: number[] | null;
}

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

/** نوع العملية من أفعال الجزء وأسمائه، أو النوع الموروث من الجزء السابق. */
export function detectType(
  words: readonly string[],
  inherited: AskOperationType | null,
  people: readonly string[],
): AskOperationType | null {
  if (has(words, OPS.transfer)) return "transfer";
  // «مصروف البيت» سحب شخصي لا شراء، وإن سبقه «أخذت».
  if (has(words, WITHDRAWAL_VERB) || hasPhrase(words, "مصروف", HOUSEHOLD)) return "withdrawal";
  if (has(words, OPS.deposit)) return "deposit";
  if (has(words, OPS.paidDebt)) return "pay_debt";
  if (has(words, OPS.collected)) return "collect";
  if (has(words, OPS.order)) return "order";
  if (has(words, MONEY.sold)) return "sale";
  if (has(words, MONEY.bought))
    return has(words, CREDIT) || notPaidPhrase(words) ? "credit_purchase" : "expense";
  if (has(words, MONEY.paid)) {
    if (has(words, FROM_DEBT)) return "pay_debt";
    if (has(words, SCHEDULE)) return "pay_schedule";
    // «سلمى سددت كل التي عليها»: الزبون قبل الفعل، فالعملية تحصيل لا سداد.
    if (has(words, SETTLED)) return personBeforeVerb(words, people) ? "collect" : "pay_debt";
    return "expense";
  }
  if (has(words, MONEY.spent) || has(words, EXPENSE_VERB)) return "expense";
  return inherited;
}

/** «سددت» و«سدد»: سداد، أو تحصيل إن سبقه اسم زبون. */
const SETTLED = cleanedGroup("سددت|سدد|سددها");
const FROM_DEBT = cleanedGroup("من الدين|منين الدين");

function personBeforeVerb(words: readonly string[], people: readonly string[]): boolean {
  const verbAt = words.findIndex(word => inGroup(SETTLED, word));
  return verbAt > 0 && findNames(words.slice(0, verbAt), people).length > 0;
}

function wordIndexOf(text: string, position: number): number {
  return text.slice(0, position).split(" ").filter(Boolean).length;
}

interface Money {
  amount: number | null;
  quantityMilli: number | null;
  unitPriceFils: number | null;
  relativePaid: number | null;
  alternatives: number[] | null;
  timeMinutes: number | null;
  timeGuessed: boolean;
}

function readMoney(segment: string, words: readonly string[], products: readonly string[]): Money {
  const mentions = readAmounts(segment, { products });
  const money = mentions.filter(
    mention => (mention.kind === "amount" || mention.kind === "unit_price") && !mention.relative,
  );
  const quantity = mentions.find(mention => mention.kind === "quantity");
  const unitPrice = mentions.find(mention => mention.kind === "unit_price");
  const afterBa = money.find(mention => words[wordIndexOf(segment, mention.start) - 1] === "ب");
  const quantityMilli = quantity?.value ?? null;
  const unitPriceFils = unitPrice?.fils ?? null;
  const computed =
    quantityMilli !== null && unitPriceFils !== null ? (quantityMilli * unitPriceFils) / 1000 : null;
  const relative = mentions.find(mention => mention.relative);
  const time = mentions.find(mention => mention.kind === "time");
  return {
    amount: computed ?? afterBa?.fils ?? money[0]?.fils ?? null,
    quantityMilli,
    unitPriceFils,
    relativePaid: relative && computed === null ? (relative.value ?? null) : null,
    alternatives: mentions.find(mention => mention.ambiguous)?.alternatives ?? null,
    timeMinutes: time?.value ?? null,
    timeGuessed: time !== undefined && !/[صم]|pm|am/i.test(time.raw),
  };
}

/** المدفوع داخل البيع: جزء من المبلغ («نصهم»)، أو رقم بعد فعل دفع، أو صفر إن كان بالدين. */
function readPaid(words: readonly string[], money: Money, segment: string): number | null {
  if (money.relativePaid !== null && money.amount !== null) return (money.amount * money.relativePaid) / 1000;
  if (has(words, PAID_VERB)) {
    const other = readAmounts(segment).find(
      mention => mention.kind === "amount" && mention.fils !== null && mention.fils !== money.amount,
    );
    if (other?.fils !== undefined && other.fils !== null) return other.fils;
  }
  if (has(words, CREDIT) || notPaidPhrase(words)) return 0;
  return null;
}

/** «ما دفعت»، «لسا ما دفعت»: لم يُدفع بعد. */
function notPaidPhrase(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      (word === "ما" || word === "وما" || word === "لسا") && inGroup(MONEY.paid, words[index + 1] ?? ""),
  );
}

function hasPhrase(words: readonly string[], first: string, second: ReadonlySet<string>): boolean {
  return words.some(
    (word, index) =>
      (word === first || (word.startsWith("و") && word.slice(1) === first)) &&
      inGroup(second, words[index + 1] ?? ""),
  );
}

function boxOf(words: readonly string[], allowPersonal: boolean): AskBox | "personal" | null {
  if (allowPersonal && has(words, PERSONAL)) return "personal";
  if (has(words, MONEY.account)) return "account";
  if (has(words, RECORD_CASH)) return "cash";
  return null;
}

/** التحويل: صندوقان مذكوران فالأول منه والثاني إليه؛ وواحد فإليه، والمنه الكاش تخميناً. */
function transferBoxes(words: readonly string[]): {
  box: AskBox | null;
  toBox: AskBox | null;
  guessed: boolean;
} {
  const boxes = words
    .filter(word => inGroup(MONEY.account, word) || inGroup(RECORD_CASH, word))
    .map(word => (inGroup(MONEY.account, word) ? "account" : "cash"));
  if (boxes.length >= 2) return { box: boxes[0] ?? null, toBox: boxes[1] ?? null, guessed: false };
  if (boxes.length === 1) return { box: "cash", toBox: boxes[0] ?? null, guessed: true };
  return { box: null, toBox: null, guessed: false };
}

const NEEDS_BOX: readonly AskOperationType[] = [
  "expense",
  "collect",
  "pay_debt",
  "pay_schedule",
  "withdrawal",
  "deposit",
];

/** ما ينقص البطاقة قبل الحفظ؛ تسأل عنه البطاقة. */
function missingFields(
  type: AskOperationType,
  draft: AskOperationDraft,
  allOutstanding: boolean,
): AskDraftField[] {
  const missing = new Set<AskDraftField>();
  if (draft.amountFils === null && !(type === "collect" && allOutstanding) && type !== "pay_schedule")
    missing.add("amount");
  if ((type === "expense" || type === "credit_purchase") && draft.category === null) missing.add("category");
  if (type === "order" && draft.effectiveOn === null) missing.add("date");
  if ((type === "collect" || type === "pay_debt" || type === "credit_purchase") && draft.personName === null)
    missing.add("person");
  if (type === "sale" && draft.personName === null && draft.paidFils === 0) missing.add("person");
  const moneyArrives = draft.paidFils === null || draft.paidFils > 0;
  if (type === "sale" && draft.box === null && moneyArrives) missing.add("box");
  if (NEEDS_BOX.includes(type) && draft.box === null) missing.add("box");
  if (type === "credit_purchase" && draft.box === null && (draft.paidFils ?? 0) > 0) missing.add("box");
  if (type === "transfer") {
    if (draft.box === null) missing.add("box");
    if (draft.toBox === null) missing.add("to_box");
  }
  return [...missing];
}

function guessedFields(category: boolean, time: boolean, box: boolean): AskDraftField[] {
  const fields: AskDraftField[] = [];
  if (category) fields.push("category");
  if (time) fields.push("time");
  if (box) fields.push("box");
  return fields;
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
  const segmentText = words.join(" ");
  const detected = detectType(
    words,
    inherited,
    names.people.map(person => person.name),
  );
  if (!detected) return null;
  const money = readMoney(segmentText, words, products);
  const dayMode = detected === "order" ? "future" : "past";
  const day = readPeriods(segmentText, today, { dayMode }).find(reading => reading.period.kind === "day");
  const future = detected !== "order" && day !== undefined && (day.period.from ?? "") > today;
  const persons = [
    ...new Set(
      findNames(
        words,
        names.people.map(person => person.name),
      ).map(hit => hit.name),
    ),
  ];
  const schedules = findNames(
    words,
    names.schedules.map(schedule => schedule.name),
  );
  const productHits = findNames(
    words,
    names.products.map(product => product.name),
  );
  const category = findCategory(words);
  const allOutstanding = detected === "collect" && has(words, ALL_OUTSTANDING);
  const paidTypes: readonly AskOperationType[] = ["sale", "order", "expense", "credit_purchase"];
  const paidFils = paidTypes.includes(detected) ? readPaid(words, money, segmentText) : null;
  const unpaid = paidFils !== null && money.amount !== null && paidFils < money.amount;
  const type: AskOperationType = detected === "expense" && unpaid ? "credit_purchase" : detected;
  const transfer = transferBoxes(words);
  const draft: AskOperationDraft = {
    type,
    amountFils: allOutstanding ? null : money.amount,
    unitPriceFils: money.unitPriceFils,
    quantityMilli: money.quantityMilli,
    paidFils,
    category: category?.category ?? null,
    personName: persons[0] ?? schedules[0]?.name ?? null,
    itemName: productHits[0]?.name ?? null,
    box: type === "transfer" ? transfer.box : boxOf(words, type === "expense" || type === "credit_purchase"),
    toBox: type === "transfer" ? transfer.toBox : null,
    effectiveOn: future ? null : (day?.period.from ?? null),
    timeMinutes: money.timeMinutes,
    missing: [],
    guessed: guessedFields(category?.guessed === true, money.timeGuessed, transfer.guessed),
  };
  draft.missing = missingFields(type, draft, allOutstanding);
  return { draft, future, personOptions: persons, alternatives: money.alternatives };
}
