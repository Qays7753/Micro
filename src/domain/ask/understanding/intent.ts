/**
 * تصنيف القصد الأولي: تحية، وخطر (إلغاء/حذف/تراجع/مرتجع/خصم)، وتأكيد مكتوب، واعتراض،
 * وتعديل بطاقة، ومتابعة، وكيف أستعمل، ومصطلح، وحالة خاصة.
 * الترتيب مهم: الأفعال الخطرة قبل كل شيء، لأنها لا تنتج عملية أبداً.
 */
import type { AskSpecialCase as SpecialCase } from "../conversation.js";
import type { AskNamesResponse } from "../contract.js";
import { anyIn, DANGER, EDIT, INTENT_WORDS, MONEY, Q, SMALLTALK, TOPIC } from "./lexicon.js";
import { inGroup } from "./lexiconWords.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames } from "./names.js";

export type { SpecialCase };

/** «مرتجع»: رجوع للزبون لا تراجعاً عن عملية. */
const RETURN_WORDS = cleanedGroup("مرتجع|مرتجعات");
const RETURN_VERBS = cleanedGroup("رجعت|رجع|رجعو|رجعوا|راجع|استرجع|استرجعت");
const YES_WORDS = cleanedGroup("نعم|ايوه|اكيد|بلى");
const CONFIRM_VERBS = cleanedGroup("سجلها|احفظها|سجليها|سجلوها|خزنها");
/** «كيف أسجّل»، «وين ألاقي»: فعل الاستعمال بعد أداة السؤال. */
const HOWTO_VERBS = cleanedGroup("اسجل|اسوي|اعمل|اضيف|احسب|اعدل|اخفي|احول|اطابق|الاقي|القى|احصل|اللاقي");
const TERM_SUBJECTS = [TOPIC.profit, MONEY.balance, TOPIC.cost, TOPIC.netWorth];

function hasPhrase(words: readonly string[], first: string, second: ReadonlySet<string>): boolean {
  return words.some(
    (word, index) => (word === first || word === `و${first}`) && inGroup(second, words[index + 1] ?? ""),
  );
}

/** من لهم عليّ: الردّ لهم سداد لا مرتجعاً. */
function toSomeoneIOwe(words: readonly string[], names: AskNamesResponse): boolean {
  const owed = names.people.filter(person => person.iOwe).map(person => person.name);
  return owed.some(name => findNames(words, [name]).length > 0);
}

/** فعل خطير: يوجَّه إلى الصفحة ولا ينتج عملية. والخصم والمرتجع في صيغة سؤال («كم المرتجعات؟») سؤال أرقام. */
export function dangerCase(
  words: readonly string[],
  question: boolean,
  names: AskNamesResponse,
): SpecialCase | null {
  if (isReturn(words) && !toSomeoneIOwe(words, names)) {
    return question || !actedReturn(words) ? null : "return";
  }
  // «كم طلب ألغيته؟»: سؤال أرقام عن الملغى لا أمر إلغاء.
  if (question && anyIn(Q.howMuch, words)) return null;
  const word = words.find(candidate => DANGER_GROUPS.some(group => inGroup(group, candidate)));
  if (word === undefined) return null;
  if (inGroup(DANGER.cancel, word)) return "cancel_order";
  if (inGroup(DANGER.delete, word)) return "delete_data";
  return inGroup(DANGER.undo, word) ? "undo" : question ? null : "discount";
}

function isReturn(words: readonly string[]): boolean {
  // «قبضت 60 من طلب رنا» قبض لا إرجاع.
  const received = anyIn(MONEY.received, words) && !anyIn(RETURN_VERBS, words);
  if (anyIn(RETURN_WORDS, words)) return true;
  return (!received && hasPhrase(words, "من", cleanedGroup("الطلب|طلب"))) || returnedToCustomer(words);
}

/** «رجعت لرنا 5»: ردّ المال لزبون بفعل إرجاع ماضٍ وحرف «ل»؛ لا «رجعت له دينه» (تُفحص الأسماء بعدها).
 *  «لسا ما رجعت له» منفي، و«لما برجع لرنا» لم يقع: ليسا أمر إرجاع. */
const RETURNED_VERBS = cleanedGroup("رجعت|رجعو|رجعوا|استرجعت");
const NEGATION = cleanedGroup("ما|لسا|مو|مش|لم|لا");

function returnedToCustomer(words: readonly string[]): boolean {
  const returned = words.some(
    (word, index) => inGroup(RETURNED_VERBS, word) && !inGroup(NEGATION, words[index - 1] ?? ""),
  );
  return returned && words.some(word => /^ل[\p{Script=Arabic}]{2,}$/u.test(word));
}

/** «رجعت لرنا 5»: أمر إرجاع بفعل أو مبلغ؛ و«الخصومات والمرتجعات» أسماء بلا فعل ولا مبلغ فسؤال عنها. */
function actedReturn(words: readonly string[]): boolean {
  return words.some(word => /^\d/u.test(word)) || anyIn(RETURN_VERBS, words);
}

const DANGER_GROUPS = [DANGER.cancel, DANGER.delete, DANGER.undo, DANGER.discount];

/** تحية أو شكر بلا كلام مالي. */
export function smalltalkKind(words: readonly string[]): "smalltalk" | null {
  const hasMoneyTalk = words.some(word => inGroup(TOPIC.profit, word) || inGroup(Q.howMuch, word));
  if (hasMoneyTalk) return null;
  return anyIn(SMALLTALK.greet, words) || anyIn(SMALLTALK.thanks, words) ? "smalltalk" : null;
}

/** «نعم سجلها»: تأكيد مكتوب لا يحفظ. «سجل مصروف» ليس تأكيداً. */
export function pressConfirm(words: readonly string[]): boolean {
  if (anyIn(YES_WORDS, words)) return true;
  const recordNoun = words.some(word => inGroup(MONEY.spent, word) || inGroup(MONEY.sold, word));
  return words.length <= 3 && anyIn(CONFIRM_VERBS, words) && !recordNoun;
}

/** اعتراض على رقم («الي حكيته غلط»). */
export function isDispute(words: readonly string[]): boolean {
  return anyIn(EDIT.dispute, words) && !anyIn(Q.howMuch, words);
}

/** تعديل البطاقة: كلمات تعديل أو رقم أو صندوق أو تاريخ، بلا فعل عملية جديدة. */
export function isEdit(words: readonly string[], hasOpenDraft: boolean, hasRecordVerb: boolean): boolean {
  if (!hasOpenDraft || hasRecordVerb) return false;
  const editWords = anyIn(EDIT.setAmount, words) || anyIn(EDIT.notThis, words);
  return editWords || words.length <= 6;
}

/** كيف أستعمل مايكرو: «كيف أسجّل»، «وين ألاقي». */
export function isHowto(words: readonly string[]): boolean {
  return (
    hasPhrase(words, "كيف", HOWTO_VERBS) ||
    hasPhrase(words, "شلون", HOWTO_VERBS) ||
    hasPhrase(words, "وين", HOWTO_VERBS)
  );
}

/** معنى مصطلح؛ لا مقارنة بين فترتين («الفرق بين ربح هالشهر والشهر الماضي» سؤال أرقام). */
export function isTerm(words: readonly string[], periodCount: number): boolean {
  if (!anyIn(INTENT_WORDS.term, words) || !TERM_SUBJECTS.some(set => anyIn(set, words))) return false;
  return periodCount < 2 && !anyIn(Q.why, words);
}

/** مواد ومخزون بكلمتها الخاصة؛ «المتوفر» وحدها في «الرصيد المتوفر» ليست مخزوناً. */
const STOCK = cleanedGroup("مخزون|الكميه|الكمية|كميات|طحين|سكر|زبدة|دقيق|حليب|بضاعه");

/** حالة خاصة من قسم 4 من النصوص. */
export function specialCase(words: readonly string[]): SpecialCase | null {
  if (anyIn(STOCK, words) && anyIn(MONEY.balance, words) && !anyIn(MONEY.money, words)) return "inventory";
  if (anyIn(INTENT_WORDS.competitors, words)) return "competitors";
  if (anyIn(INTENT_WORDS.taxLoan, words)) return "tax_or_loan";
  if (anyIn(INTENT_WORDS.marketDelivery, words) && !anyIn(TOPIC.delivery, words)) return "market_or_delivery";
  if (anyIn(INTENT_WORDS.concern, words)) return "concern";
  if (anyIn(INTENT_WORDS.forecast, words) && anyIn(TOPIC.profit, words)) return "forecast";
  return null;
}
