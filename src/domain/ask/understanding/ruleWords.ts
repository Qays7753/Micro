/**
 * كلمات مشتركة بين قواعد الأسئلة: اتحادات وتسميات للمجموعات، حتى تبقى القاعدة سطراً مقروءاً.
 */
import { cleanedGroup } from "./lexiconWords.js";
import { DANGER, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import { MONTH_WORDS, TODAY_WORDS, TOMORROW_WORDS, WEEK_WORDS, YESTERDAY_WORDS } from "./periodWords.js";

export function union(...sets: ReadonlySet<string>[]): ReadonlySet<string> {
  return new Set(sets.flatMap(set => [...set]));
}

export const BOXES = union(MONEY.cash, MONEY.account);
/** «وين راحو المصاري»: المصاري ذهبت. */
export const GONE = cleanedGroup("راحو|راحوا|راحت|راح|ذهب|ذاهب|روحو|يروح");
export const ANY_SPENT = union(MONEY.spent, MONEY.paid);
export const ANY_SOLD = union(MONEY.sold, TOPIC.sells);
export const AMOUNT_WORD = union(Q.howMuch, MONEY.money);
export const WHEN_OR_LAST = union(Q.when, cleanedGroup("اخر|مرة"));
export const INVOICE = union(OPS.order, cleanedGroup("فاتوره|فواتير"));
export const A_LOT = cleanedGroup("كثير|كثيره|كتير|كثيرا");
export const STAGNANT = cleanedGroup(
  "واقفه|واقف|ما بتباع|ما بيعت|بدون مبيعات|واقفين|تحركت|تتحرك|تحرك|نستها|نسيها",
);
export const PROJECT = cleanedGroup("المشروع|مشروعي|مشروع");
export const NEXT = cleanedGroup("الجاي|القادم|القادمه|الجايا|بعد");
export const INTENT_HOWTO = cleanedGroup("كيف|شلون");
export const DIENS = union(MONEY.credit, cleanedGroup("ديون"));
/** خرج من الصندوق: «كم جا وكم راح». */
export const OUTFLOW = cleanedGroup("راح|راحت|خرج|خرجت|طلع|طلعت|طالع|خارج|الخارجه");
/** سالب أو فارغ: «خلص الرصيد»، «الرصيد صفر». */
export const NEGATIVE = union(TOPIC.negative, cleanedGroup("خلص|خلصت|خلصني|فاضي|صفر"));
/** «من كل 10 دنانير»: نصيب كل وحدة. */
export const EVERY = cleanedGroup("كل");
/** الأسبوع أو الشهر المذكوران في السؤال. */
export const MONTH_MARK = cleanedGroup("__month__");
export const IOWE = union(TOPIC.iOwe, cleanedGroup("__i_owe__"));
export const NET = cleanedGroup("صافي");
export const NOT_PAID_MARK = cleanedGroup("__not_paid__");
/** «أفضل من الشهر الماضي»: مقارنة لا أفضل شهر. */
export const PAST_MONTH = cleanedGroup("الماضي|الماضيه|فات|قبل");
export const NOT_DELIVERED_MARK = cleanedGroup("__not_delivered__");
/** كلمات الجدولة التي ليست مستحقاً لي: «المستحق» في المجموعتين، فلا يحجب سؤال المستحقات. */
export const SCHEDULE_ONLY = new Set([...TOPIC.schedule].filter(word => !TOPIC.dueToMe.has(word)));
/** أدوات «مين» بلا «لمن»: «كم لمني» سؤال مبلغ لا سؤال شخص. */
export const WHO_ASK = new Set([...Q.who].filter(word => word !== "لمن"));
export const WHO = union(Q.who, Q.which, cleanedGroup("__from_who__"));
/** السداد والتسديد والمسددات: ما دُفع من الديون. */
export const SETTLED = union(
  OPS.paidDebt,
  cleanedGroup("مسدد|المسدد|المسددات|سداد|تسديد|سدد|سددت|سدت|سدتها|سدتهم"),
);
/** كلمات الدفعات التي تجعل «المتأخر» عن الدفعات لا عن الأشخاص. */
export const PAYMENT_WORDS = cleanedGroup("دفعات|دفعه|قسط|اقساط|مدفوعات|دفعة");
export const WEEK_MARK = cleanedGroup("__week__");
