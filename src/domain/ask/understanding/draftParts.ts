/**
 * أجزاء بطاقة العملية: قراءة المبلغ والكمية والمدفوع من أرقام الجزء، والصندوق،
 * وما ينقص البطاقة قبل الحفظ.
 */
import type { AskBox } from "../contract.js";
import type { AskDraftField, AskOperationDraft, AskOperationType } from "../conversation.js";
import { readAmounts } from "./amounts.js";
import { inGroup, MONEY } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
export const RECORD_CASH = cleanedGroup("كاش|نقد|نقدي|درج|جيب|محفظه");
const PERSONAL = cleanedGroup("جيبي|جيبتي|جيبك|الخاص|الشخصي|خاصتي");
/** بالدين أو لم يُدفع بعد. */
export const CREDIT = cleanedGroup("بالدين|عالدفتر|لبعدين|اجل|لسا|ما دفعت|ما دفع|ما دفعوا");
/** «دفعت 30»، «دفعلي»، «عربون»: رقم المدفوع داخل البيع. */
export const PAID_VERB = cleanedGroup("دفعت|دفعلي|سددلي|دفعتلي|دفع|مدفوع|عربون|عرابين|مقدم");
/** «كل المستحق»: المبلغ هو كل ما على الزبون. */
export const ALL_OUTSTANDING = cleanedGroup("كل|كله|كلها");

export function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

export interface Money {
  amount: number | null;
  quantityMilli: number | null;
  unitPriceFils: number | null;
  relativePaid: number | null;
  alternatives: number[] | null;
  timeMinutes: number | null;
  timeGuessed: boolean;
}

function wordIndexOf(text: string, position: number): number {
  return text.slice(0, position).split(" ").filter(Boolean).length;
}

export function readMoney(segment: string, words: readonly string[], products: readonly string[]): Money {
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

/** «ما دفعت»، «لسا ما دفعت»: لم يُدفع بعد. */
export function notPaidPhrase(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      (word === "ما" || word === "وما" || word === "لسا") && inGroup(MONEY.paid, words[index + 1] ?? ""),
  );
}

/** المدفوع داخل البيع: جزء من المبلغ («نصهم»)، أو رقم بعد فعل دفع، أو صفر إن كان بالدين. */
export function readPaid(words: readonly string[], money: Money, segment: string): number | null {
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

export function boxOf(words: readonly string[], allowPersonal: boolean): AskBox | "personal" | null {
  if (allowPersonal && has(words, PERSONAL)) return "personal";
  if (has(words, MONEY.account)) return "account";
  if (has(words, RECORD_CASH)) return "cash";
  return null;
}

/** التحويل: صندوقان مذكوران فالأول منه والثاني إليه؛ وواحد فإليه، والمنه الكاش تخميناً. */
export function transferBoxes(words: readonly string[]): {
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
const NEEDS_PERSON: readonly AskOperationType[] = ["collect", "pay_debt", "credit_purchase"];

/** ما ينقص البطاقة قبل الحفظ؛ تسأل عنه البطاقة. */
export function missingFields(
  type: AskOperationType,
  draft: AskOperationDraft,
  allOutstanding: boolean,
): AskDraftField[] {
  const missing = new Set<AskDraftField>();
  const unpaidPurchase = type === "credit_purchase" && (draft.paidFils ?? 0) > 0;
  if (draft.amountFils === null && !(type === "collect" && allOutstanding) && type !== "pay_schedule")
    missing.add("amount");
  if ((type === "expense" || type === "credit_purchase") && draft.category === null) missing.add("category");
  if (type === "order" && draft.effectiveOn === null) missing.add("date");
  if (NEEDS_PERSON.includes(type) && draft.personName === null) missing.add("person");
  const moneyArrives = draft.paidFils === null || draft.paidFils > 0;
  const creditSale = type === "sale" && draft.personName === null && draft.paidFils === 0;
  const cashSale = type === "sale" && draft.box === null && moneyArrives;
  const needsBox = NEEDS_BOX.includes(type) || unpaidPurchase;
  if (creditSale) missing.add("person");
  if (cashSale || (needsBox && draft.box === null)) missing.add("box");
  if (type === "transfer") {
    if (draft.box === null) missing.add("box");
    if (draft.toBox === null) missing.add("to_box");
  }
  return [...missing];
}
