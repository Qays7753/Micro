/**
 * تصنيف القصد الأولي: تحية، وخطر (إلغاء/حذف/تراجع/مرتجع/خصم)، وتأكيد مكتوب، واعتراض،
 * وتعديل بطاقة، ومتابعة، وكيف أستعمل، ومصطلح، واستشارة، وحالة خاصة، وخارج الموضوع.
 * الترتيب مهم: الأفعال الخطرة قبل كل شيء، لأنها لا تنتج عملية أبداً.
 */
import { anyIn, DANGER, EDIT, INTENT_WORDS, MONEY, Q, SMALLTALK, TOPIC } from "./lexicon.js";
import { inGroup } from "./lexiconWords.js";
import { cleanedGroup } from "./lexiconWords.js";

import type { AskSpecialCase as SpecialCase } from "../conversation.js";

export type { SpecialCase };

const RETURN_TO_CUSTOMER = cleanedGroup("من الطلب|للزبون|لرنا|لابو|للعميل|مرتجع|رجعت");
const HOWTO_TOPICS = cleanedGroup("مرتجع|سجل|الحركات|المصاريف القديمه|كيف|شلون");
const EDIT_AMOUNT_ONLY = cleanedGroup("خليها|خليه|خلي|حطها|حطه|بدلها|غيرها|عدلها|صححها|اجعلها");
const FOLLOWUP_START = cleanedGroup("و|طيب|وبعد|وكمان|وبقي|وما");

/** فعل خطير: يوجَّه إلى الصفحة ولا ينتج عملية. */
export function dangerCase(words: readonly string[]): SpecialCase | null {
  const first = words.findIndex(
    word =>
      inGroup(DANGER.cancel, word) ||
      inGroup(DANGER.delete, word) ||
      inGroup(DANGER.undo, word) ||
      inGroup(DANGER.discount, word) ||
      inGroup(RETURN_TO_CUSTOMER, word),
  );
  if (first < 0) return null;
  const word = words[first] ?? "";
  if (inGroup(DANGER.cancel, word)) return "cancel_order";
  if (inGroup(DANGER.delete, word)) return anyIn(DANGER.everything, words) ? "delete_data" : "undo";
  if (inGroup(DANGER.undo, word)) return "undo";
  if (inGroup(DANGER.discount, word)) return "discount";
  return "return";
}

/** تحية أو شكر بلا كلام مالي. */
export function smalltalkKind(words: readonly string[]): "smalltalk" | null {
  const hasMoneyTalk = words.some(word => inGroup(TOPIC.profit, word) || inGroup(Q.howMuch, word));
  if (hasMoneyTalk) return null;
  if (anyIn(SMALLTALK.greet, words)) return "smalltalk";
  if (anyIn(SMALLTALK.thanks, words)) return "smalltalk";
  return null;
}

/** «نعم سجلها»: تأكيد مكتوب لا يحفظ. */
export function pressConfirm(words: readonly string[]): boolean {
  return anyIn(EDIT.pressConfirm, words) && !anyIn(TOPIC.priority, words);
}

/** اعتراض على رقم («الي حكيته غلط») حين لا توجد بطاقة مفتوحة. */
export function isDispute(words: readonly string[]): boolean {
  return anyIn(EDIT.dispute, words) && !anyIn(EDIT.notThis, words.slice(0, 1));
}

/** تعديل البطاقة: كلمات تعديل أو رقم أو صندوق أو تاريخ، بلا فعل عملية جديدة. */
export function isEdit(words: readonly string[], hasOpenDraft: boolean, hasRecordVerb: boolean): boolean {
  if (!hasOpenDraft || hasRecordVerb) return false;
  const editWords = anyIn(EDIT_AMOUNT_ONLY, words) || anyIn(EDIT.notThis, words);
  const bare = words.length <= 6;
  return editWords || bare;
}

/** متابعة: تبدأ بواو العطف أو «طيب»، وفيها فترة أو صندوق أو اسم أو «كمان» أو «قارن». */
export function isFollowup(words: readonly string[], hasLastAnswer: boolean): boolean {
  if (!hasLastAnswer || words.length === 0) return false;
  const first = words[0] ?? "";
  const startsWithWaw = first === "و" || first.startsWith("و") || inGroup(FOLLOWUP_START, first);
  const trailing = cleanedGroup("كمان|بعد|بقي|قارن|قارنها|كمان مين|هو|هي|و");
  return startsWithWaw || anyIn(trailing, words.slice(0, 2));
}

/** كيف أستعمل مايكرو. */
export function isHowto(words: readonly string[]): boolean {
  return anyIn(INTENT_WORDS.howto, words) && !anyIn(Q.howMuch, words);
}

/** معنى مصطلح. */
export function isTerm(words: readonly string[]): boolean {
  return (
    anyIn(INTENT_WORDS.term, words) &&
    (anyIn(TOPIC.profit, words) || anyIn(MONEY.balance, words) || anyIn(TOPIC.cost, words))
  );
}

/** حالة خاصة من قسم 4 من النصوص. */
export function specialCase(words: readonly string[]): SpecialCase | null {
  if (anyIn(INTENT_WORDS.inventory, words) && !anyIn(Q.what, words)) return "inventory";
  if (anyIn(INTENT_WORDS.competitors, words)) return "competitors";
  if (anyIn(INTENT_WORDS.taxLoan, words)) return "tax_or_loan";
  if (anyIn(INTENT_WORDS.marketDelivery, words) && !anyIn(TOPIC.delivery, words)) return "market_or_delivery";
  if (anyIn(INTENT_WORDS.concern, words)) return "concern";
  if (anyIn(INTENT_WORDS.forecast, words) && anyIn(TOPIC.profit, words)) return "forecast";
  return null;
}
