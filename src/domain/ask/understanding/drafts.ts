/**
 * من جزء الجملة إلى بطاقة عملية — المواصفة §2 و§3 (التسجيل).
 * الرقم بعد «بـ» أو قبل «دينار» هو المبلغ، والرقم قبل اسم المنتج كمية، و«كل وحدة بـ3» سعر وحدة.
 * كل ما خُمّن يدخل `guessed`؛ وكل ما ينقص البطاقة يدخل `missing` فتسأل عنه البطاقة.
 */
import type { AskBox, AskNamesResponse } from "../contract.js";
import type { AskDraftField, AskOperationDraft, AskOperationType } from "../conversation.js";
import { readAmounts } from "./amounts.js";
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
import { inGroup, MONEY, OPS, TOPIC } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames, isDualOf } from "./names.js";
import { readPeriods } from "./periods.js";
import type { Segment } from "./segments.js";

/** قسط أو موعد دفع: المبلغ هو المستحق كله، فلا يُسأل عنه. */
export const SCHEDULE = cleanedGroup("قسط|اقساط|موعد|مواعيد|مستحق");
const WITHDRAWAL_VERB = cleanedGroup(
  "سحبت|سحب|سحبوا|سحبون|لنفسي|لالي|ليا|مصروف البيت|سحوبات|بسحب|اسحب|راتبي",
);
const EXPENSE_VERB = cleanedGroup("اعطيت|عملت|بدفع|ادفع|بصرف|اصرف|سجل");
const HOUSEHOLD = TOPIC.household;
/** «سددت» و«سدد»: سداد، أو تحصيل إن سبقه اسم زبون. */
const SETTLED = cleanedGroup("سددت|سدد|سددها");
const DEBT = cleanedGroup("دين|الدين");
const CUSTOMER_TOOK = cleanedGroup("اخذ|اخذت|اخد|اخدت|اشترى|اشتري|اشترت|شرى|شرت");
const GOT_PAID = cleanedGroup("قبضت|استلمت|حصلت");
const TILL = cleanedGroup("المشروع|المحل|الكاش|كاش|الدرج|الصندوق|الحساب|البنك");
const WENT_OUT = cleanedGroup("طلعت|طالعت");
const HOME = TOPIC.household;
const TOOK = cleanedGroup("اخذت|اخذ|اخدت");
const PAID_TYPES: readonly AskOperationType[] = ["sale", "order", "expense", "credit_purchase"];
const CATEGORY_TYPES: readonly AskOperationType[] = ["expense", "credit_purchase", "pay_schedule"];

export interface DraftBuild {
  draft: AskOperationDraft;
  /** كلمات الجزء: جزء بلا وصف («و 3») رقم زائد لا عملية. */
  words: readonly string[];
  /** تاريخ قادم: لا يُسجَّل، ويُعرض إضافة موعد دفع. */
  future: boolean;
  /** أسماء متعددة طابقت: يحتاج سؤالاً قصيراً. */
  personOptions: string[];
  /** رقم غامض ببدائل. */
  alternatives: number[] | null;
  /** منتجات ذُكرت غير الأول: البطاقة لمنتج واحد، فلا تُسقط بصمت. */
  otherItems: string[];
  /** «سامر دفع 5 من 12»: المبلغ الكلي (12) لخيار البيع، والمدفوع (5) مبلغ التحصيل. */
  paidTotal: number | null;
  /** «3 كيكات ب 45»: الرقم المذكور، ويُسأل: المجموع أم سعر الواحدة؟ */
  totalOrUnit: number | null;
}

/** عبارة من كلمتين متجاورتين، والأولى قد تلحقها «و» العطف. */
function hasPhrase(words: readonly string[], first: string, second: ReadonlySet<string>): boolean {
  return words.some(
    (word, index) => (word === first || word === `و${first}`) && inGroup(second, words[index + 1] ?? ""),
  );
}

/** «اخذت من سامر» و«اخذت 10 من سامر»: أخذ من شخص = مال داخل (تحصيل)، لا شراء ولا سحب ولا مصروف. */
function tookFromPerson(words: readonly string[], people: readonly string[]): boolean {
  return tookFromAfter(words, word => findNames([word], people).length > 0);
}

/** «أخذت 10 من زبونة»، «أخذت من الزبونة عشرة عربون» (أمر النسخة الثالثة، 6): أخذ من زبون مال داخل، لا مصروف. */
export function tookFromCustomer(words: readonly string[]): boolean {
  return tookFromAfter(words, word => inGroup(OPS.customer, word));
}

/** «أخذت عربون 10» بلا منتج: أخذ عربوناً مال داخل، لا شراء. */
function tookPrepayment(words: readonly string[], products: readonly string[]): boolean {
  return has(words, TOOK) && has(words, OPS.prepayment) && findNames(words, products).length === 0;
}

/** فعل «أخذ» ثم «من» بعده، وقد يلي الفعل رقم: الكلمة بعد «من» تحقق الشرط. */
function tookFromAfter(words: readonly string[], fromWhat: (word: string) => boolean): boolean {
  const at = words.findIndex(word => inGroup(TOOK, word));
  return (
    at >= 0 && words.some((word, index) => index > at && word === "من" && fromWhat(words[index + 1] ?? ""))
  );
}

/** «سامر دفعلي 15»، «رنا عطتني 20»: المال وصلني من شخص، فهو تحصيل. */
const PAID_ME = cleanedGroup("دفعلي|دفعتلي|سددلي|سددتلي|عطاني|عطتني|اعطاني|اعطتني|حولي|حولتلي");
/** «رجعت لابو علي 30»: ردّ المال لمن له عليّ سداد، لا مرتجعاً. */
const PAID_BACK = cleanedGroup("رجعت|رجع");
/** المال وصل من شخص بفعل قبض أو دفع: تحصيل إن كان عليه لي، وإلا بيع مسدَّد. */
const RECEIVED_FROM = new Set([...cleanedGroup("قبضت|حصلت|لميت|استلمت|دفع|دفعت|دفعوا|دفعو"), ...PAID_ME]);

const SENT_ME = cleanedGroup("بعتلي|بعتتلي|بعثلي|بعثتلي");

/** «سامر دفع 15»: الشخص قبل الفعل مباشرة وبلا «له»، فهو من دفع. */
/** «رجعت لابو علي»: ردّ لشخص له عليّ، بلا منتج («رجعت الكيكة»). */
function paidBackTo(words: readonly string[], iOwe: readonly string[], products: readonly string[]): boolean {
  if (!has(words, PAID_BACK)) return false;
  if (findNames(words, products).length > 0) return false;
  // الاسم مسبوق بـ«ل» لاصقة («لابو علي») أو بكلمة «ل/الى» قبلها.
  return iOwe.some(name =>
    findNames(words, [name]).some(hit => {
      const first = hit.indexes[0] ?? -1;
      return (
        /^ل[\p{Script=Arabic}]/u.test(words[first] ?? "") ||
        ["ل", "الى", "الي", "لى", "لل"].includes(words[first - 1] ?? "")
      );
    }),
  );
}

/** المال وصل من شخص بفعل قبض أو دفع. */
export function receivedFrom(words: readonly string[]): boolean {
  return words.some(word => RECEIVED_FROM.has(word));
}

/** «حولتلي» و«دفعلي» بالضبط (بلا صيغة «حوليت» التي يلحقها الضمير بـ«حولي»). */
function paidToMe(words: readonly string[]): boolean {
  return words.some(word => PAID_ME.has(word));
}

function personPaid(words: readonly string[], people: readonly string[]): boolean {
  return findNames(words, people).some(hit => {
    const verb = words[(hit.indexes.at(-1) ?? -1) + 1];
    // «أبو علي دفعت له 50»: أنا من دفع.
    const toThem = words.some(word => /^(ا?ل[هو]|ا?لها|ا?لهم)$/u.test(word));
    return !toThem && (verb === "دفع" || verb === "دفعت" || verb === "دفعوا" || verb === "دفعو");
  });
}

/** «سلمى سددت كل التي عليها»: الزبون قبل الفعل، فالعملية تحصيل لا سداد. */
function personBeforeVerb(words: readonly string[], people: readonly string[]): boolean {
  const verbAt = words.findIndex(word => inGroup(SETTLED, word));
  return verbAt > 0 && findNames(words.slice(0, verbAt), people).length > 0;
}

/** الفعل «دفعت»: سداد دين، أو دفع موعد، أو تحصيل إن سبقه زبون، أو مصروف. */
function paidType(words: readonly string[], people: readonly string[]): AskOperationType | null {
  if (!has(words, MONEY.paid)) return null;
  if (has(words, SETTLED) && personBeforeVerb(words, people)) return "collect";
  if (has(words, DEBT)) return "pay_debt";
  if (has(words, SCHEDULE)) return "pay_schedule";
  // «سددت فاتورة المي 18»: نوع مصروف بلا شخص، فهو مصروف.
  if (has(words, SETTLED) && findCategory(words) && findNames(words, people).length === 0) return "expense";
  if (has(words, SETTLED)) return "pay_debt";
  return "expense";
}

/** «مصروف البيت» سحب شخصي لا شراء، وإن سبقه «أخذت». */
function isWithdrawal(words: readonly string[]): boolean {
  if (has(words, WITHDRAWAL_VERB) || hasPhrase(words, "مصروف", HOUSEHOLD)) return true;
  // «أخذت من المشروع 40»، «طلعت 30 من الكاش للبيت»: المال خرج من الصندوق لصاحبه.
  const fromBox = words.some((word, index) => word === "من" && inGroup(TILL, words[index + 1] ?? ""));
  return fromBox && (has(words, TOOK) || (has(words, WENT_OUT) && has(words, HOME)));
}

/** «اشتريت طحين بالدين»: شراء بالدين؛ وإلا مصروف. */
function boughtType(words: readonly string[]): AskOperationType {
  return has(words, CREDIT) || has(words, DEBT) ? "credit_purchase" : "expense";
}

/** «صرفت»، «اعطيت»، «سجل»: مصروف؛ وإلا النوع الموروث من الجزء السابق. */
function expenseOrInherited(
  words: readonly string[],
  inherited: AskOperationType | null,
): AskOperationType | null {
  return has(words, MONEY.spent) || has(words, EXPENSE_VERB) ? "expense" : inherited;
}

/** «سامر اخذ كيكة»، «اخذ سامر كيكة»: «اخذ» المجرّدة فعل أخذ الزبون المنتج فبيع؛
 *  وبلا منتج («اخذ 10»، «سامر اخذ 10») غامضة فلا تكون فعل عملية ولا يُخمَّن نوعها. */
export function tookItem(words: readonly string[], products: readonly string[]): boolean {
  return words.some(
    (word, index) => word === "اخذ" && findNames(words.slice(index + 1), products).length > 0,
  );
}

/** «رنا اخذت كنافة ب 9»: الزبون هو من أخذ، فهو بيع لا شراء. */
function personTook(words: readonly string[], people: readonly string[]): boolean {
  return findNames(words, people).some(hit => CUSTOMER_TOOK.has(words[(hit.indexes.at(-1) ?? -1) + 1] ?? ""));
}

/** «حوّلي 50 من الكاش للحساب»: «حوالي» و«حولي» بعد التنظيم أمر تحويل، ولا يُفهم كذلك إلا بمصدر
 *  وهدف معلومين؛ وبلا صندوقين («حوالي 10 دنانير مصاريف»، «حوالي 50»، «حولي 50») ظرف تقريب أو غموض لا فعل. */
export function transferImperative(words: readonly string[]): boolean {
  if (!words.some(word => word === "حوالي" || word === "حولي")) return false;
  const { box, toBox, guessed } = transferBoxes(words);
  return box !== null && toBox !== null && !guessed && box !== toBox;
}

/** فعل تحويل في الكلمات: صيغة ماضية، أو الأمر «حوّلي» بمصدره وهدفه. */
function hasTransfer(words: readonly string[]): boolean {
  return has(words, OPS.transfer) || transferImperative(words);
}

/** «حولت 50 لسامر»: دفعة لشخص أو مورد، لا تحويل بين صندوقين. */
function paidToSomeone(words: readonly string[], people: readonly string[]): boolean {
  return hasTransfer(words) && (has(words, OPS.supplier) || findNames(words, people).length > 0);
}

/** «رنا بدها كيكة الخميس ب 40»: طلب جديد. */
const WANTS = cleanedGroup("بدها|بده|بدو|بدهم|طلبت");
export function wantsItem(words: readonly string[]): boolean {
  return words.some(word => WANTS.has(word));
}

interface WordsContext {
  words: readonly string[];
  people: readonly string[];
  /** من لهم عليّ مستحق: الردّ لهم سداد. */
  iOwe: readonly string[];
  products: readonly string[];
  inherited: AskOperationType | null;
}

type Detect = (context: WordsContext) => AskOperationType | null;
const when =
  (condition: (words: readonly string[]) => boolean, type: AskOperationType): Detect =>
  context =>
    condition(context.words) ? type : null;

/** ترتيب الفحص مهم: الفعل الأخص قبل الأعم. */
const DETECTORS: readonly Detect[] = [
  context => (paidBackTo(context.words, context.iOwe, context.products) ? "pay_debt" : null),
  // «سلمى حولتلي 12»: المال وصلني من سلمى، فليس دفعاً له.
  context => (paidToSomeone(context.words, context.people) && !paidToMe(context.words) ? "expense" : null),
  // «بعت مبارح ب 40 حولوها كليك»: التحويل هنا كيف دُفع البيع، لا عملية تحويل.
  // «سلمى حولتلي 12»: المال وصلني فلا تحويل؛ و«حوّلي 50 من الكاش للحساب» أمر تحويل بمصدره وهدفه.
  when(
    words =>
      transferImperative(words) ||
      (has(words, OPS.transfer) && !has(words, MONEY.sold) && !has(words, MONEY.bought) && !paidToMe(words)),
    "transfer",
  ),
  context => (tookFromPerson(context.words, context.people) ? "collect" : null),
  context => (tookFromCustomer(context.words) ? "collect" : null),
  when(isWithdrawal, "withdrawal"),
  when(words => has(words, OPS.deposit), "deposit"),
  when(words => has(words, OPS.paidDebt), "pay_debt"),
  // «قبضت 60 من طلب رنا»: تحصيل، و«طلب» وصف له.
  when(words => has(words, GOT_PAID), "collect"),
  when(words => has(words, OPS.order) || wantsItem(words), "order"),
  // «رنا بعتتلي 20 كليك»: أرسلت لي، لا بيع.
  when(words => has(words, SENT_ME), "collect"),
  // «دخل مبيعات» بيع؛ و«قبضت من رنا» تحصيل.
  when(words => has(words, MONEY.sold), "sale"),
  when(words => has(words, OPS.collected) || has(words, MONEY.received), "collect"),
  when(words => has(words, PAID_ME), "collect"),
  context => (personPaid(context.words, context.people) ? "collect" : null),
  context => (personTook(context.words, context.people) ? "sale" : null),
  context => (tookItem(context.words, context.products) ? "sale" : null),
  context => (tookPrepayment(context.words, context.products) ? "collect" : null),
  context => (has(context.words, MONEY.bought) ? boughtType(context.words) : null),
  context => paidType(context.words, context.people),
  context => expenseOrInherited(context.words, context.inherited),
];

/** نوع العملية من أفعال الجزء وأسمائه، أو النوع الموروث من الجزء السابق. */
export function detectType(
  words: readonly string[],
  inherited: AskOperationType | null,
  people: readonly string[],
  iOwe: readonly string[] = [],
  products: readonly string[] = [],
): AskOperationType | null {
  const context = { words, people, iOwe, products, inherited };
  return DETECTORS.map(detect => detect(context)).find(type => type !== null) ?? null;
}

/** «رنا» حين في المشروع «رنا الحسن» أيضاً: الاسمان يحتملان، فيُسأل أيهما (أمر 1/1/2027، 3أ). */
export function withPrefixTwins(persons: readonly string[], people: readonly string[]): string[] {
  const twins = persons.flatMap(person =>
    people.filter(other => other !== person && other.startsWith(`${person} `)),
  );
  return [...new Set([...persons, ...twins])];
}

function namesOf(
  words: readonly string[],
  names: AskNamesResponse,
): { persons: string[]; schedule: string | null } {
  const people = names.people.map(person => person.name);
  const persons = withPrefixTwins([...new Set(findNames(words, people).map(hit => hit.name))], people);
  const schedule = findNames(
    words,
    names.schedules.map(item => item.name),
  )[0];
  return { persons, schedule: schedule?.name ?? null };
}

/** كلمة النوع هي الاسم كله: «كهرباء» مورداً ونوعَ مصروف. */
function namesOnly(word: string, name: string): boolean {
  return findNames([word], [name]).length > 0;
}

/** الصندوق: التحويل له صندوقان، والنوع المصروفي يقبل «من مالي الخاص». */
function boxFor(type: AskOperationType, words: readonly string[], transfer: { box: AskBox | null }) {
  if (type === "transfer") return transfer.box;
  // «حطيت 200 من جيبي بالصندوق»: الصندوق عامة، فيُسأل كاش أم حساب (المواصفة، جملة 144).
  return boxOf(words, CATEGORY_TYPES.includes(type), type !== "deposit", type !== "deposit");
}

function guessedFields(category: boolean, time: boolean, box: boolean, date: boolean): AskDraftField[] {
  const fields: AskDraftField[] = [];
  if (category) fields.push("category");
  if (time) fields.push("time");
  if (box) fields.push("box");
  if (date) fields.push("date");
  return fields;
}

/** تاريخ الجزء: في الطلب الجديد أقرب يوم قادم، وفي غيره أقرب يوم مضى.
 *  والتاريخ المستنتج («يوم 20» قالها في 15 من الشهر فأُخذ من الشهر الماضي) يُعلَّم ليُتأكد منه. */
function dayOf(
  segmentText: string,
  type: AskOperationType,
  today: string,
): { from: string | null; known: boolean } {
  const dayMode = type === "order" ? "future" : "past";
  const reading = readPeriods(segmentText, today, { dayMode }).find(item => item.period.kind === "day");
  return { from: reading?.period.from ?? null, known: reading?.yearKnown !== false };
}

/** المدفوع داخل البيع والطلب والشراء؛ والشراء الذي بقي بعضه دين. */
function paidOf(
  type: AskOperationType,
  words: readonly string[],
  money: Money,
  segmentText: string,
): number | null {
  return PAID_TYPES.includes(type) ? readPaid(words, money, segmentText, type === "credit_purchase") : null;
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

/** «رنا الحسن عطتني 20» و«اخذت من مازن 20» ممن ليس عليه لي شيء: المال بيع مسدَّد، لا تحصيلاً. */
function owesNobodyOf(
  detected: AskOperationType,
  persons: readonly string[],
  words: readonly string[],
  names: AskNamesResponse,
  people: readonly string[],
): boolean {
  if (persons.length === 0 || detected !== "collect") return false;
  if (!receivedFrom(words) && !tookFromPerson(words, people)) return false;
  if (has(words, cleanedGroup("حصيله|تحصيل|لميت|حصلت|لمنيت|المحصل"))) return false;
  return persons.every(name => names.people.find(person => person.name === name)?.owesMe !== true);
}

/** «رنا اخذت كيكة عربون 10»: رقم واحد مع «عربون» ومنتج = طلب بمدفوع، والمبلغ الكلي غير مذكور. */
function isDepositOrder(
  detected: AskOperationType,
  words: readonly string[],
  money: Money,
  paidSale: number | null,
  itemName: string | null,
): boolean {
  return (
    ["collect", "sale", "order"].includes(detected) &&
    has(words, OPS.prepayment) &&
    money.amount !== null &&
    paidSale === null &&
    itemName !== null
  );
}

/** «سامر دفع 5 من 12»: المال الذي وصل 5، والمبلغ الكلي 12؛ التحصيل يأخذ المدفوع. */
function paidNowOf(
  effective: AskOperationType,
  words: readonly string[],
  money: Money,
  segmentText: string,
): number | null {
  if (effective !== "collect" || !has(words, MONEY.paid) || money.amount === null) return null;
  return (
    readAmounts(segmentText).find(
      mention => mention.kind === "amount" && mention.fils !== null && mention.fils !== money.amount,
    )?.fils ?? null
  );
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
  otherItems: string[];
  category: string | null;
  categoryGuessed: boolean;
  allOutstanding: boolean;
  /** «دفع 5 من 12»: المدفوع الآن (5) في التحصيل؛ والمبلغ الكلي في `money`. */
  paidNow: number | null;
  paidFils: number | null;
  transfer: { box: AskBox | null; toBox: AskBox | null; guessed: boolean };
  /** «يوم 20» بلا شهر والرقم بعد يوم اليوم: الشهر مُستنتج فالتاريخ «تأكّد منه». */
  dateGuessed: boolean;
}

/** المنتج الأول للبطاقة، وما ذُكر غيره، و«كيكتين» مثنى كميته في الكلمة نفسها. */
function itemsOf(words: readonly string[], names: AskNamesResponse) {
  const hits = findNames(
    words,
    names.products.map(item => item.name),
  );
  const product = hits[0];
  if (!product) return { itemName: null, otherItems: [], dual: false };
  return {
    itemName: product.name,
    otherItems: [...new Set(hits.map(hit => hit.name))].filter(name => name !== product.name),
    dual: isDualOf(words[product.indexes[0] ?? -1] ?? "", product.name),
  };
}

/** «بالصندوق» و«عالصندوق»: مكان الإيداع، لا كمية صناديق. */
const INTO_BOX = cleanedGroup("بالصندوق|عالصندوق|للصندوق|فالصندوق|وبالصندوق|صندوق");

/** «حطيت من جيبتي 100 بالصندوق»: في الإيداع الرقم قبل «بالصندوق» مبلغ لا كمية (أمر النسخة الثالثة). */
function depositAmountFromBox(verbType: AskOperationType, words: readonly string[], money: Money): void {
  if (
    verbType !== "deposit" ||
    money.amount !== null ||
    money.quantityMilli === null ||
    !has(words, INTO_BOX)
  )
    return;
  money.amount = money.quantityMilli;
  money.quantityMilli = null;
}

/** «دفعت الايجار كاش» بلا مبلغ، وله موعد بهذا الاسم: المبلغ مبلغ الموعد (دفع موعد لا مصروف). */
function detectedType(
  verbType: AskOperationType,
  schedule: string | null,
  money: Money,
  words: readonly string[],
): AskOperationType {
  const dueByName = schedule !== null && money.amount === null && has(words, MONEY.paid);
  return verbType === "expense" && dueByName ? "pay_schedule" : verbType;
}

/** «صرفت 10 كهرباء» وفي المشروع مورد اسمه «كهرباء»: نوع المصروف لا اسم المورد. */
function personsOf(
  named: { persons: string[] },
  detected: AskOperationType,
  category: ReturnType<typeof findCategory>,
  words: readonly string[],
): string[] {
  return named.persons.filter(
    name => detected !== "expense" || !category || !namesOnly(words[category.index] ?? "", name),
  );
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
  const iOwe = names.people.filter(person => person.iOwe).map(person => person.name);
  const verbType = detectType(
    words,
    inherited,
    people,
    iOwe,
    names.products.map(item => item.name),
  );
  if (!verbType) return null;
  const segmentText = words.join(" ");
  const money = readMoney(segmentText, words, products);
  depositAmountFromBox(verbType, words, money);
  const category = findCategory(words);
  const named = namesOf(words, names);
  const schedule = named.schedule;
  const detected = detectedType(verbType, schedule, money, words);
  const persons = personsOf(named, detected, category, words);
  const owesNobody = owesNobodyOf(detected, persons, words, names, people);
  const { itemName, otherItems, dual } = itemsOf(words, names);
  if (dual && money.quantityMilli === null) money.quantityMilli = 2000;
  const reading = readingOf({ detected, owesNobody, words, money, segmentText, itemName });
  const { paidSale, orderDeposit, effective, type, paidInFull } = reading;
  // «سامر دفع 5 من 12»: المال الذي وصل 5، والمبلغ الكلي 12؛ التحصيل يأخذ المدفوع.
  const paidNow = paidNowOf(effective, words, money, segmentText);
  return {
    type,
    detected: effective,
    day: dayOf(segmentText, detected, today).from,
    dateGuessed: !dayOf(segmentText, detected, today).known,
    persons,
    schedule,
    words,
    itemName,
    otherItems,
    category: category?.category ?? null,
    categoryGuessed: category?.guessed === true,
    allOutstanding: (detected === "collect" || detected === "pay_debt") && has(words, ALL_OUTSTANDING),
    // الطلب بالعربون: المبلغ الكلي مجهول فيسأل عنه؛ والمدفوع هو العربون.
    money: orderDeposit ? { ...money, amount: null } : money,
    paidNow,
    paidFils: paidInFull ? money.amount : paidSale,
    transfer: transferBoxes(words),
  };
}

interface ReadingInput {
  detected: AskOperationType;
  owesNobody: boolean;
  words: readonly string[];
  money: Money;
  segmentText: string;
  itemName: string | null;
}

/** كيف قُرئ الجزء: المال بيع مسدَّد (ممن ليس عليه لي) أو طلب بعربون أو النوع المكتشف. */
function readingOf(input: ReadingInput): {
  paidSale: number | null;
  orderDeposit: boolean;
  effective: AskOperationType;
  type: AskOperationType;
  paidInFull: boolean;
} {
  const { detected, owesNobody, words, money, segmentText, itemName } = input;
  // «سامر عطاني 50 عربون كيكة»: العربون مدفوع لطلب جديد لا تحصيل دين؛ والمبلغ الكلي غير مذكور.
  // «قبضت 50 عربون من سامر» بلا منتج: تحصيل أم طلب؟ يُسأل (collect_or_sale) ولا يُخمَّن.
  const paidSale = owesNobody ? money.amount : paidOf(detected, words, money, segmentText);
  const depositOrder = isDepositOrder(detected, words, money, paidSale, itemName);
  // «كيكة ب 20 وعطتني خمسة عربون»: مع السعر، العربون هو المدفوع والسعر هو المبلغ؛ لا يُؤخذ السعر عربوناً.
  const prepayment = depositOrder ? prepaymentOf(words, money, segmentText) : null;
  const orderDeposit = depositOrder && prepayment === null;
  const order = orderDeposit || prepayment !== null;
  const effective = owesNobody ? "sale" : order ? "order" : detected;
  const type = owesNobody ? "sale" : order ? "order" : finalType(detected, words, money, segmentText);
  return {
    paidSale: prepayment ?? paidSale,
    orderDeposit,
    effective,
    type,
    paidInFull: owesNobody || orderDeposit,
  };
}

/** رقم آخر غير السعر مع «عربون»: هو العربون المدفوع من السعر. */
function prepaymentOf(words: readonly string[], money: Money, segmentText: string): number | null {
  if (!has(words, OPS.prepayment) || money.amount === null) return null;
  return (
    readAmounts(segmentText).find(
      mention => mention.kind === "amount" && mention.fils !== null && mention.fils !== money.amount,
    )?.fils ?? null
  );
}

/** «بدي ادفع 50»، «لازم اشتري»: نية لم تقع بعد. «بدي اسجل مصروف» أمر تسجيل. */
const INTENTS = new Set(["بدي", "بدنا", "لازم", "رح", "راح", "ناوي", "ناويه"]);
const INTENDED = new Set(
  ["ادفع", "اشتري", "اصرف", "احول", "اسحب", "اودع", "احط", "اعطي", "اسدد", "اجيب", "اشحن"].flatMap(verb => [
    verb,
    `ن${verb.slice(1)}`,
  ]),
);
function intendsToPay(words: readonly string[]): boolean {
  return words.some((word, index) => INTENTS.has(word) && INTENDED.has(words[index + 1] ?? ""));
}

/** التاريخ القادم لا يُسجَّل: يصير موعد دفع، فتُخلى بطاقته من التاريخ. */
function isFuture(context: Context, today: string): boolean {
  if (context.detected === "order") return false;
  return (context.day !== null && context.day > today) || intendsToPay(context.words);
}

function draftOf(context: Context, today: string): AskOperationDraft {
  const { type, money, transfer } = context;
  const future = isFuture(context, today);
  const draft: AskOperationDraft = {
    type,
    amountFils: context.allOutstanding
      ? null
      : type === "collect"
        ? (context.paidNow ?? money.amount)
        : money.amount,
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
    guessed: guessedFields(
      context.categoryGuessed,
      money.timeGuessed,
      type === "transfer" && transfer.guessed,
      context.dateGuessed,
    ),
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
    words: segment.words,
    future: isFuture(context, today),
    personOptions: context.persons,
    alternatives: context.money.alternatives,
    totalOrUnit: context.money.totalOrUnit,
    otherItems: context.otherItems,
    paidTotal: context.money.amount,
  };
}
