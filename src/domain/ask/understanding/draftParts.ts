/**
 * أجزاء بطاقة العملية: قراءة المبلغ والكمية والمدفوع من أرقام الجزء، والصندوق،
 * وما ينقص البطاقة قبل الحفظ.
 */
import type { AskBox } from "../contract.js";
import type { AskDraftField, AskOperationDraft, AskOperationType } from "../conversation.js";
import { readAmounts, type NumberMention } from "./amounts.js";
import { inGroup, MONEY } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
export const RECORD_CASH = cleanedGroup("كاش|نقد|نقدي|درج|جيب|محفظه");
/** «من جيبي» و«من مالي الخاص»: مصروف من المال الشخصي لا من صندوق المشروع. */
export const PERSONAL = cleanedGroup("جيبي|جيبتي|جيبك|الخاص|الشخصي|خاصتي");
/** بالدين أو لم يُدفع بعد. */
export const CREDIT = cleanedGroup("بالدين|عالدفتر|لبعدين|اجل|لسا|ما دفعت|ما دفع|ما دفعوا");
/** «دفعت 30»، «دفعلي»، «عربون»: رقم المدفوع داخل البيع. */
export const PAID_VERB = cleanedGroup("دفعت|دفعلي|سددلي|دفعتلي|دفع|مدفوع|عربون|عرابين|مقدم");
/** «كل المستحق»: المبلغ هو كل ما على الزبون. */
export const ALL_OUTSTANDING = cleanedGroup("كل|كله|كلها|كامل|كامله|كاملين");

export function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

export interface Money {
  amount: number | null;
  quantityMilli: number | null;
  unitPriceFils: number | null;
  relativePaid: number | null;
  alternatives: number[] | null;
  /** «3 كيكات ب 45»: 45 مجموع أم سعر الواحدة؟ الرقم المذكور، أو null إن كان المعنى صريحاً. */
  totalOrUnit: number | null;
  timeMinutes: number | null;
  timeGuessed: boolean;
}

const UNIT_WORDS = cleanedGroup("كل|للوحده|بالوحده|الوحده|للحبه|للقطعه");

function wordIndexOf(text: string, position: number): number {
  return text.slice(0, position).split(" ").filter(Boolean).length;
}

/** أرقام الجزء مفصولة بالدور: مبلغ، وكمية، وسعر وحدة، ونسبة مدفوع، ووقت. */
interface MentionRoles {
  money: NumberMention[];
  quantity: NumberMention | undefined;
  unitPrice: NumberMention | undefined;
  relative: NumberMention | undefined;
  time: NumberMention | undefined;
}

function rolesOf(segment: string, products: readonly string[]): MentionRoles {
  const mentions = readAmounts(segment, { products });
  return {
    money: mentions.filter(
      mention => (mention.kind === "amount" || mention.kind === "unit_price") && !mention.relative,
    ),
    quantity: mentions.find(mention => mention.kind === "quantity"),
    unitPrice: mentions.find(mention => mention.kind === "unit_price"),
    relative: mentions.find(mention => mention.relative),
    time: mentions.find(mention => mention.kind === "time"),
  };
}

/** حاصل الكمية في سعر الوحدة، أو null. */
function computedAmount(roles: MentionRoles): number | null {
  const quantityMilli = roles.quantity?.value ?? null;
  const unitPriceFils = roles.unitPrice?.fils ?? null;
  return quantityMilli !== null && unitPriceFils !== null ? (quantityMilli * unitPriceFils) / 1000 : null;
}

/** الرقم المذكور بعد «بـ» مباشرة. */
function afterBaOf(segment: string, words: readonly string[], roles: MentionRoles): number | null {
  const afterBa = roles.money.find(
    mention => words[segment.slice(0, mention.start).split(" ").filter(Boolean).length - 1] === "ب",
  );
  return afterBa?.fils ?? null;
}

/** الرقم المذكور بعد «من» وليس أول رقم: «دفع 5 من 12» فـ12 المبلغ الكلي. */
function afterMinOf(segment: string, words: readonly string[], roles: MentionRoles): number | null {
  if (!has(words, PAID_VERB)) return null;
  const afterMin = roles.money.find(
    (mention, index) =>
      index > 0 && words[segment.slice(0, mention.start).split(" ").filter(Boolean).length - 1] === "من",
  );
  return afterMin?.fils ?? null;
}

const orNull = <T>(value: T | null | undefined): T | null => value ?? null;

/** الوقت: رقمه، وهل خُمّن صباحاً أو مساءً لعدم ذكر «ص» أو «م». */
function timeOf(time: NumberMention | undefined): Pick<Money, "timeMinutes" | "timeGuessed"> {
  if (time === undefined) return { timeMinutes: null, timeGuessed: false };
  return { timeMinutes: orNull(time.value), timeGuessed: !/[صم]|pm|am/i.test(time.raw) };
}

/** «نصهم»: نسبة المدفوع من المبلغ، ما لم يكن المبلغ حاصل كمية في سعر. */
function relativePaidOf(roles: MentionRoles, computed: number | null): number | null {
  return roles.relative && computed === null ? orNull(roles.relative.value) : null;
}

/** الكمية والسعر والبدائل: أرقام الجزء كما هي، أو null. */
function figuresOf(
  segment: string,
  products: readonly string[],
  roles: MentionRoles,
  computed: number | null,
) {
  const ambiguous = readAmounts(segment, { products }).find(mention => mention.ambiguous);
  return {
    quantityMilli: orNull(roles.quantity?.value),
    unitPriceFils: orNull(roles.unitPrice?.fils),
    relativePaid: relativePaidOf(roles, computed),
    alternatives: orNull(ambiguous?.alternatives),
  };
}

/** قراءة النقود: المبلغ ثم الكمية والسعر والمدفوع النسبي والوقت. */
export function readMoney(segment: string, words: readonly string[], products: readonly string[]): Money {
  const roles = rolesOf(segment, products);
  const computed = computedAmount(roles);
  const amount =
    computed ??
    afterBaOf(segment, words, roles) ??
    afterMinOf(segment, words, roles) ??
    orNull(roles.money[0]?.fils);
  const several = (roles.quantity?.value ?? 0) > 1000;
  const unclear = computed !== null && several && !has(words, UNIT_WORDS);
  return {
    amount,
    ...figuresOf(segment, products, roles, computed),
    totalOrUnit: unclear ? orNull(roles.unitPrice?.fils) : null,
    ...timeOf(roles.time),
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
export function readPaid(
  words: readonly string[],
  money: Money,
  segment: string,
  onCredit: boolean,
): number | null {
  if (money.relativePaid !== null && money.amount !== null) return (money.amount * money.relativePaid) / 1000;
  if (has(words, PAID_VERB)) {
    const other = readAmounts(segment).find(
      mention => mention.kind === "amount" && mention.fils !== null && mention.fils !== money.amount,
    );
    if (other?.fils !== undefined && other.fils !== null) return other.fils;
  }
  if (onCredit || has(words, CREDIT) || notPaidPhrase(words)) return 0;
  return null;
}

/** «الصندوق» في الإيداع والتحويل هو الصندوق عامة (كاش أم حساب؟)، لا الكاش وحده. */
const GENERIC_BOX = cleanedGroup("الصندوق|صندوق");

export function boxOf(
  words: readonly string[],
  allowPersonal: boolean,
  genericBoxCounts = true,
  afterFromCounts = true,
): AskBox | "personal" | null {
  if (allowPersonal && has(words, PERSONAL)) return "personal";
  if (has(words, MONEY.account)) return "account";
  // «الصندوق» كلمة عامة في الإيداع؛ و«من جيبي» مصدر لا صندوق هدف.
  const cashWords = words.filter(
    (word, index) =>
      (genericBoxCounts || !inGroup(GENERIC_BOX, word)) && (afterFromCounts || words[index - 1] !== "من"),
  );
  if (has(cashWords, RECORD_CASH)) return "cash";
  return null;
}

/** صندوق في الكلمات: هل هو المصدر (بعد «من») أم الهدف (بعد «ل» أو مسبوق بـ«لل» اللاصقة). */
interface BoxMention {
  box: AskBox;
  from: boolean;
  to: boolean;
}

const TO_WORD = cleanedGroup("ل|الي|لى|الى|لل|علي|على");

function boxMentions(words: readonly string[]): BoxMention[] {
  const boxOf = (word: string): AskBox | null =>
    inGroup(MONEY.account, word) ? "account" : inGroup(RECORD_CASH, word) ? "cash" : null;
  return words.flatMap((word, index) => {
    const box = boxOf(word);
    return box === null
      ? []
      : [
          {
            box,
            from: words[index - 1] === "من",
            // «للكاش» و«للحساب»: «لل» اللاصقة هدف مثل «ل الكاش».
            to: inGroup(TO_WORD, words[index - 1] ?? "") || word.startsWith("لل"),
          },
        ];
  });
}

/** مصدر وهدف من صندوقين أو أكثر: المصدر المكتوب بـ«من» وإلا الأول؛ والهدف المكتوب بـ«ل» إن خالف
 *  المصدر («للكاش حولت 10 من الحساب»)، وإلا الصندوق الآخر، وإلا يُسأل عنه («من الحساب للحساب»). */
function transferPair(mentions: readonly BoxMention[]): { box: AskBox | null; toBox: AskBox | null } {
  const source = mentions.find(mention => mention.from)?.box ?? mentions[0]?.box ?? null;
  const written = mentions.find(mention => mention.to && mention.box !== source)?.box ?? null;
  const other = mentions.find(mention => mention.box !== source)?.box ?? null;
  return { box: source, toBox: written ?? other };
}

/** التحويل: صندوق مسبوق بـ«من» فهو المصدر، ومسبوق بـ«ل» فهو الهدف؛ وصندوقان بلا حرفين فالأول منه والثاني إليه. */
export function transferBoxes(words: readonly string[]): {
  box: AskBox | null;
  toBox: AskBox | null;
  guessed: boolean;
} {
  const mentions = boxMentions(words);
  if (mentions.length >= 2) return { ...transferPair(mentions), guessed: false };
  const only = mentions[0];
  // «حولت من الحساب 50»: المصدر معروف والهدف يُسأل؛ «نزلت عالحساب 80»: الهدف معروف والمصدر الكاش تخميناً.
  if (only?.from) return { box: only.box, toBox: null, guessed: false };
  if (only) return { box: "cash", toBox: only.box, guessed: true };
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

type Shortage = [boolean, AskDraftField];
const is = (type: AskOperationType, ...types: readonly AskOperationType[]): boolean => types.includes(type);

/** شروط نقص البطاقة قبل الحفظ؛ تسأل عنه البطاقة. */
export function missingFields(
  type: AskOperationType,
  draft: AskOperationDraft,
  allOutstanding: boolean,
): AskDraftField[] {
  const rules: Shortage[] = [
    [noAmount(type, draft, allOutstanding), "amount"],
    [noCategory(type, draft), "category"],
    [is(type, "order") && draft.effectiveOn === null, "date"],
    [is(type, ...NEEDS_PERSON) && draft.personName === null, "person"],
    [creditSale(type, draft), "person"],
    [cashSale(type, draft), "box"],
    [noBox(type, draft), "box"],
    [is(type, "transfer") && draft.toBox === null, "to_box"],
  ];
  return rules.filter(([short]) => short).map(([, field]) => field);
}

function noAmount(type: AskOperationType, draft: AskOperationDraft, allOutstanding: boolean): boolean {
  const wholeDue = (is(type, "collect", "pay_debt") && allOutstanding) || type === "pay_schedule";
  return draft.amountFils === null && !wholeDue;
}

function noCategory(type: AskOperationType, draft: AskOperationDraft): boolean {
  return is(type, "expense", "credit_purchase") && draft.category === null;
}

/** بيع بالدين بلا اسم: على من الباقي؟ */
function creditSale(type: AskOperationType, draft: AskOperationDraft): boolean {
  return type === "sale" && draft.personName === null && draft.paidFils === 0;
}

/** بيع وصل ماله: أين وضعت المبلغ؟ */
function cashSale(type: AskOperationType, draft: AskOperationDraft): boolean {
  const moneyArrives = draft.paidFils === null || draft.paidFils > 0;
  return type === "sale" && draft.box === null && moneyArrives;
}

function noBox(type: AskOperationType, draft: AskOperationDraft): boolean {
  const unpaidPurchase = is(type, "credit_purchase") && (draft.paidFils ?? 0) > 0;
  return (is(type, ...NEEDS_BOX) || unpaidPurchase || is(type, "transfer")) && draft.box === null;
}
