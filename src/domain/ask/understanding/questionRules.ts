/**
 * قواعد الأسئلة الـ92 — كل سؤال بمجموعات كلمات لازم أن تطابق كلها.
 * القاعدة الأكثر مجموعات هي الأخص؛ و«none» تستبعد القاعدة إن ظهرت إحدى كلماتها.
 * الكلمات من المعجم، وأسماء المنتجات والأشخاص تُمرَّر من أسماء المشروع.
 */
import { cleanedGroup } from "./lexiconWords.js";
import { DANGER, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import { MONTH_WORDS, TODAY_WORDS, TOMORROW_WORDS, WEEK_WORDS, YESTERDAY_WORDS } from "./periodWords.js";

export interface QuestionRule {
  id: number;
  /** مجموعات لازم تُطابق كلها كلمة في النص. */
  all: ReadonlySet<string>[];
  /** إن ظهرت كلمة من إحداها استُبعدت القاعدة. */
  none?: ReadonlySet<string>[];
}

function union(...sets: ReadonlySet<string>[]): ReadonlySet<string> {
  return new Set(sets.flatMap(set => [...set]));
}

const BOXES = union(MONEY.cash, MONEY.account);
/** «وين راحو المصاري»: المصاري ذهبت. */
const GONE = cleanedGroup("راحو|راحوا|راحت|راح|ذهب|ذاهب|روحو|يروح");
const ANY_SPENT = union(MONEY.spent, MONEY.paid);
const ANY_SOLD = union(MONEY.sold, TOPIC.sells);
const AMOUNT_WORD = union(Q.howMuch, MONEY.money);
const WHEN_OR_LAST = union(Q.when, cleanedGroup("اخر|مرة"));
const INVOICE = union(OPS.order, cleanedGroup("فاتوره|فواتير"));
const A_LOT = cleanedGroup("كثير|كثيره|كتير|كثيرا");
const STAGNANT = cleanedGroup("واقفه|واقف|ما بتباع|ما بيعت|بدون مبيعات|واقفين|تحركت|تتحرك|تحرك|نستها|نسيها");
const PROJECT = cleanedGroup("المشروع|مشروعي|مشروع");
const NEXT = cleanedGroup("الجاي|القادم|القادمه|الجايا|بعد");
const INTENT_HOWTO = cleanedGroup("كيف|شلون");
const DIENS = union(MONEY.credit, cleanedGroup("ديون"));
/** خرج من الصندوق: «كم جا وكم راح». */
const OUTFLOW = cleanedGroup("راح|راحت|خرج|خرجت|طلع|طلعت|طالع|خارج|الخارجه");
/** سالب أو فارغ: «خلص الرصيد»، «الرصيد صفر». */
const NEGATIVE = union(TOPIC.negative, cleanedGroup("خلص|خلصت|خلصني|فاضي|صفر"));
/** «من كل 10 دنانير»: نصيب كل وحدة. */
const EVERY = cleanedGroup("كل");
/** الأسبوع أو الشهر المذكوران في السؤال. */
const MONTH_MARK = cleanedGroup("__month__");
const IOWE = union(TOPIC.iOwe, cleanedGroup("__i_owe__"));
const NET = cleanedGroup("صافي");
const NOT_PAID_MARK = cleanedGroup("__not_paid__");
/** «أفضل من الشهر الماضي»: مقارنة لا أفضل شهر. */
const PAST_MONTH = cleanedGroup("الماضي|الماضيه|فات|قبل");
const NOT_DELIVERED_MARK = cleanedGroup("__not_delivered__");
const WHO = union(Q.who, Q.which, cleanedGroup("__from_who__"));
/** السداد والتسديد والمسددات: ما دُفع من الديون. */
const SETTLED = union(
  OPS.paidDebt,
  cleanedGroup("مسدد|المسدد|المسددات|سداد|تسديد|سدد|سددت|سدت|سدتها|سدتهم"),
);
/** كلمات الدفعات التي تجعل «المتأخر» عن الدفعات لا عن الأشخاص. */
const PAYMENT_WORDS = cleanedGroup("دفعات|دفعه|قسط|اقساط|مدفوعات|دفعة");
const WEEK_MARK = cleanedGroup("__week__");

export const QUESTION_RULES: readonly QuestionRule[] = [
  /* الرصيد */
  { id: 10, all: [NEGATIVE, union(BOXES, MONEY.balance, TOPIC.moves)] },
  { id: 9, all: [TOPIC.difference, BOXES], none: [WHEN_OR_LAST, cleanedGroup("بالناقص")] },
  // «الصندوق مطابق ولا لا»: مطابقة الصندوق نفسها.
  { id: 9, all: [BOXES, TOPIC.reconcile], none: [WHEN_OR_LAST] },
  { id: 8, all: [WHEN_OR_LAST, TOPIC.reconcile] },
  { id: 3, all: [TOPIC.remained, MONEY.paid] },
  // «بعد دفعات هذا الشهر كم يبقى»: ما يتبقى بعد دفعات الشهر.
  {
    id: 3,
    all: [union(TOPIC.schedule, MONEY.paid), MONTH_MARK, union(TOPIC.remained, MONEY.balance)],
    none: [TOPIC.covers],
  },
  { id: 4, all: [MONEY.received, union(MONEY.spent, MONEY.paid, Q.upDown, OUTFLOW)], none: [NOT_PAID_MARK, MONEY.personal] },
  { id: 4, all: [MONEY.received, OUTFLOW, MONTH_MARK] },
  { id: 5, all: [Q.why, TOPIC.profit, MONEY.balance] },
  { id: 5, all: [union(Q.why, Q.what), TOPIC.profit, union(MONEY.balance, MONEY.money, BOXES)] },
  { id: 6, all: [Q.where, union(TOPIC.categories, MONEY.money, GONE)] },
  {
    id: 6,
    all: [
      union(Q.where, cleanedGroup("__on_what__")),
      union(MONEY.spent, GONE),
      union(MONEY.received, MONEY.money, TOPIC.categories),
    ],
  },
  { id: 7, all: [OPS.prepayment] },
  // «عرابين لطلبات لسا ما سلمتها»: الدفعات لطلبات لم تُسلَّم.
  { id: 7, all: [OPS.prepayment, union(cleanedGroup("__not_delivered__"), OPS.order)] },
  {
    id: 2,
    all: [BOXES],
    none: [TOPIC.difference, TOPIC.moves, MONEY.personal, Q.why, TOPIC.negative, MONEY.paid, TOPIC.reconcile],
  },
  { id: 1, all: [union(MONEY.balance, Q.now)], none: [BOXES, MONEY.paid, TOPIC.difference] },
  { id: 48, all: [TOPIC.covers, TOPIC.schedule] },
  // «هل الرصيد يغطي دفعات هذا الشهر؟»: التغطية مع الشهر أو الرصيد.
  { id: 48, all: [TOPIC.covers, union(TOPIC.schedule, MONEY.paid), union(MONTH_MARK, MONEY.balance)] },

  /* الربح */
  { id: 14, all: [TOPIC.keptOfTen, AMOUNT_WORD, EVERY], none: [TOPIC.byDay, TOPIC.average, cleanedGroup("__product__")] },
  // «من كل 100 دينار قديش ربح صافي»: نصيب كل وحدة بلا فعل «يبقى».
  {
    id: 14,
    all: [EVERY, AMOUNT_WORD, union(TOPIC.profit, NET)],
    none: [TOPIC.byDay, TOPIC.average, cleanedGroup("__product__")],
  },
  {
    id: 12,
    all: [TOPIC.profit, union(Q.moreLess, Q.upDown, Q.compare)],
    none: [
      Q.why,
      TOPIC.byDay,
      cleanedGroup("__not_out__"),
      cleanedGroup("__not_profit__"),
      cleanedGroup("__component__"),
      OPS.withdrawal,
      cleanedGroup("__percent__"),
    ],
  },
  { id: 13, all: [Q.why, TOPIC.profit] },
  // «شو الفرق بين ربح هالشهر والشهر الماضي»: مقارنة بين فترتين.
  { id: 12, all: [TOPIC.profit, cleanedGroup("__two_periods__")] },
  { id: 17, all: [TOPIC.profit, cleanedGroup("__since__")] },
  { id: 18, all: [TOPIC.profit, TOPIC.byDay], none: [cleanedGroup("__since__")] },
  { id: 18, all: [TOPIC.profit, TOPIC.byDay, AMOUNT_WORD], none: [cleanedGroup("__since__")] },
  { id: 19, all: [TOPIC.impact, TOPIC.profit] },
  // «المصاريف الكبيرة خلت الربح ينزل»: أثر بلا كلمة «أثر».
  { id: 19, all: [TOPIC.impact, TOPIC.profit, union(MONEY.spent, TOPIC.bigPurchase)] },
  {
    id: 20,
    all: [union(Q.enough, TOPIC.breakeven), union(TOPIC.sell, MONEY.sold, MONEY.spent, MONEY.money)],
    none: [TOPIC.refund, OPS.customer, cleanedGroup("__percent__")],
  },
  // «قديش المبيعات عشان أطلع من الخسارة»: حد التعادل.
  { id: 20, all: [union(TOPIC.sell, MONEY.sold), union(TOPIC.loss, Q.enough)], none: [MONTH_MARK] },
  { id: 15, all: [Q.moreLess, MONTH_WORDS], none: [ANY_SOLD, MONEY.spent] },
  // «أفضل شهر ربحاً»: الشهر الأعلى ربحاً لا مقارنة ربح.
  {
    id: 15,
    all: [Q.moreLess, MONTH_WORDS, TOPIC.profit],
    none: [Q.compare, Q.or, cleanedGroup("__two_periods__"), PAST_MONTH, OPS.withdrawal],
  },
  { id: 16, all: [union(TOPIC.loss, TOPIC.negative), MONTH_WORDS] },
  // «متى كانت الخسارة؟»: الشهر بلا ذكره.
  { id: 16, all: [union(TOPIC.loss, TOPIC.negative), union(Q.when, Q.which)] },
  { id: 76, all: [OPS.withdrawal, Q.moreLess, TOPIC.profit] },
  // «هل السحوبات فاتت الربح؟»: تجاوز بلا كلمة «أكثر».
  {
    id: 76,
    all: [OPS.withdrawal, TOPIC.profit, union(Q.compare, Q.what, cleanedGroup("فاتت|تجاوزت|فوق"))],
    none: [MONTH_MARK],
  },
  {
    id: 11,
    all: [TOPIC.profit],
    none: [Q.moreLess, Q.upDown, Q.why, TOPIC.byDay, Q.compare, cleanedGroup("__two_periods__")],
  },

  /* المبيعات والطلبات */
  { id: 21, all: [ANY_SOLD, TODAY_WORDS, YESTERDAY_WORDS] },
  { id: 22, all: [ANY_SOLD, WEEK_WORDS], none: [Q.compare, Q.or, TODAY_WORDS, YESTERDAY_WORDS, cleanedGroup("__product__")] },
  { id: 24, all: [TOPIC.byDay, ANY_SOLD, Q.moreLess] },
  // «متى بيعي أكتر؟»: اليوم بذكر «متى».
  { id: 24, all: [union(TOPIC.byDay, Q.when), ANY_SOLD, Q.moreLess] },
  { id: 86, all: [TOPIC.average, ANY_SOLD, TOPIC.byDay] },
  // «كم بيبيع المشروع كل يوم؟»: اليوم مع «كل» أو «كم» بلا كلمة «متوسط».
  { id: 86, all: [ANY_SOLD, TOPIC.byDay, union(EVERY, Q.howMuch)], none: [WEEK_MARK, cleanedGroup("__day__")] },
  { id: 25, all: [TOPIC.average, INVOICE] },
  // «كم بيدفع الزبون بالمتوسط؟»: المتوسط مع الزبون أو الدفع.
  { id: 25, all: [TOPIC.average, union(OPS.customer, MONEY.paid)], none: [TOPIC.supplierTopic] },
  // «كم تسليم صار؟»: التسليم بلا كلمة «طلب».
  { id: 26, all: [TOPIC.delivered, union(Q.howMuch, Q.what)], none: [NOT_DELIVERED_MARK, TOPIC.onTime] },
  {
    id: 26,
    all: [OPS.order, TOPIC.delivered],
    none: [
      TOPIC.cancelled,
      TOPIC.late,
      TOPIC.upcoming,
      TOPIC.overdue,
      TOPIC.onTime,
      cleanedGroup("__not_delivered__"),
    ],
  },
  // «كم الخصومات؟»: الخصومات مع المرتجعات سؤال أرقام لا أمر خصم.
  { id: 27, all: [union(TOPIC.returned, DANGER.discount), union(Q.howMuch, Q.what)], none: [OPS.collected] },
  { id: 28, all: [Q.moreLess, OPS.order] },
  { id: 57, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS), TOPIC.value] },
  { id: 53, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS)], none: [TOPIC.value, Q.howMuch] },
  // «الطلبات اللي لسا ما جه وقتها»: القادم بذكر «لسا ما جه».
  { id: 53, all: [OPS.order, cleanedGroup("__not_yet__")], none: [TOPIC.value] },
  { id: 54, all: [OPS.order, TOPIC.late] },
  // «الطلبات اللي تأخر تسليمها»، «ما سلمته بوقته»: تأخر التسليم.
  { id: 54, all: [OPS.order, union(TOPIC.overdue, TOPIC.late), TOPIC.delivered] },
  { id: 54, all: [OPS.order, cleanedGroup("__not_delivered__"), union(TOPIC.onTime, TOPIC.overdue)] },
  {
    id: 55,
    all: [
      union(OPS.order, TOPIC.delivered, cleanedGroup("استلم")),
      union(TOPIC.notPaidYet, cleanedGroup("__not_paid__")),
      union(OPS.order, OPS.customer, Q.who, Q.what),
    ],
    none: [NOT_DELIVERED_MARK],
  },
  {
    id: 58,
    all: [union(TOPIC.onTime, TOPIC.overdue), union(OPS.customer, TOPIC.delivered)],
    none: [cleanedGroup("__not_delivered__")],
  },
  // «كم نسبة الطلبات اللي سلمتها بوقتها؟»: الموعد مع الطلبات.
  { id: 58, all: [TOPIC.onTime, OPS.order, union(TOPIC.delivered, Q.howMuch)] },
  { id: 59, all: [OPS.order, TOPIC.cancelled] },
  // «الملغاة كم؟»: الملغى بلا كلمة «طلب».
  { id: 59, all: [TOPIC.cancelled, union(Q.howMuch, Q.what, TOPIC.value)], none: [OPS.customer] },
  { id: 60, all: [OPS.order, TOPIC.lowMargin] },
  // «الطلبات اللي ما بتربح كتير»: ربح منفي.
  { id: 60, all: [OPS.order, cleanedGroup("__not_profit__")] },
  {
    id: 52,
    all: [union(OPS.order, TOPIC.agenda), TODAY_WORDS],
    none: [TOPIC.delivered, TOPIC.late, TOPIC.cancelled],
  },
  { id: 56, all: [OPS.order, union(cleanedGroup("__person__"), cleanedGroup("__order_number__"))] },
  // «طلب أبو محمد وين وصل؟»: حالة الطلب مع الاسم وفعل الوصول.
  {
    id: 56,
    all: [
      OPS.order,
      union(cleanedGroup("__person__"), cleanedGroup("__order_number__")),
      union(Q.where, Q.what, TOPIC.delivered),
    ],
  },
  {
    id: 23,
    // «أكثر أشي بينبع» (س61) سؤال منتجات؛ والاتجاه (س23) أفعاله: نزل، زاد، طلع.
    all: [ANY_SOLD, Q.upDown],
    none: [
      TODAY_WORDS,
      YESTERDAY_WORDS,
      WEEK_WORDS,
      TOPIC.byDay,
      TOPIC.products,
      Q.enough,
      cleanedGroup("__not_out__"),
    ],
  },
  {
    id: 85,
    all: [ANY_SOLD],
    none: [
      Q.compare,
      Q.or,
      TOPIC.average,
      TOPIC.products,
      TOPIC.unit,
      Q.moreLess,
      Q.upDown,
    ],
  },

  /* المصاريف */
  { id: 35, all: [Q.moreLess, MONEY.spent, cleanedGroup("5|خمس|خمسه")] },
  { id: 30, all: [union(Q.moreLess, TOPIC.categories), MONEY.spent], none: [TOPIC.increased] },
  { id: 31, all: [TOPIC.increased, MONEY.spent] },
  // «شو المصاريف اللي صارت اكتر»: زيادة مع صيغة «أكثر»، أو مع أنواع المصاريف.
  { id: 31, all: [TOPIC.increased, MONEY.spent, Q.moreLess] },
  { id: 31, all: [TOPIC.increased, union(MONEY.spent, TOPIC.categories)] },
  { id: 32, all: [TOPIC.average, MONEY.spent, TOPIC.byDay] },
  // «كم صرفي باليوم؟»: المصروف اليومي بلا كلمة «متوسط».
  { id: 32, all: [MONEY.spent, TOPIC.byDay, union(Q.howMuch, Q.what)], none: [MONTH_MARK] },
  { id: 34, all: [TOPIC.delivery, union(MONEY.spent, TOPIC.cost, Q.howMuch)] },
  { id: 34, all: [TOPIC.delivery, union(MONEY.spent, TOPIC.cost, Q.howMuch), union(OPS.order, Q.howMuch)] },
  { id: 37, all: [TOPIC.ads, union(TOPIC.result, ANY_SOLD)] },
  // «هل ارتفعت المبيعات بعد الإعلانات؟»: الإعلانات مع المبيعات والاتجاه.
  { id: 37, all: [TOPIC.ads, ANY_SOLD, union(Q.upDown, Q.moreLess)] },
  { id: 36, all: [union(TOPIC.fromMyPocket, OPS.deposit), MONEY.personal] },
  // «كم دفعت للمشروع من مالي الخاص؟»: الدفع من المال الخاص.
  { id: 36, all: [union(MONEY.paid, TOPIC.fromMyPocket, OPS.deposit), MONEY.personal] },
  {
    id: 77,
    all: [union(OPS.deposit, TOPIC.fromMyPocket, MONEY.received), union(MONEY.personal, Q.howMuch)],
    none: [OPS.customer, OPS.collected, cleanedGroup("ديون|حصيله")],
  },
  { id: 33, all: [ANY_SPENT, cleanedGroup("__category__")] },
  // «قديش الإيجار الشهر الماضي؟»: النوع بلا فعل دفع.
  {
    id: 33,
    all: [union(Q.howMuch, Q.what), cleanedGroup("__category__")],
    none: [TOPIC.average, OPS.order, TOPIC.price, TOPIC.cost, TOPIC.delivery, cleanedGroup("__component__")],
  },
  {
    id: 29,
    all: [MONEY.spent],
    none: [
      TOPIC.categories,
      Q.moreLess,
      TOPIC.average,
      TOPIC.increased,
      TOPIC.delivery,
      TOPIC.ads,
      MONEY.personal,
      TOPIC.unit,
    ],
  },

  /* المستحقات لِ */
  { id: 44, all: [TOPIC.writtenOff, DIENS] },
  // «المبالغ اللي شطبتها كم؟»: الشطب بلا كلمة «ديون».
  { id: 44, all: [TOPIC.writtenOff, union(DIENS, Q.howMuch, Q.what, MONEY.money)] },
  { id: 42, all: [TOPIC.remained, cleanedGroup("__person__")] },
  // «قديش ضايل على رنا»: المتبقي على شخص مسمّى، لا المستحق عليّ.
  { id: 42, all: [TOPIC.remained, cleanedGroup("__person__"), IOWE] },
  // «قديش على سلمى»، «رنا العبادي عليها كم»: المتبقي على شخص مسمّى.
  { id: 42, all: [cleanedGroup("__person_owed__"), union(Q.howMuch, Q.what)], none: [cleanedGroup("__i_owe__")] },
  // «قديش دين رنا؟»: الدين على شخص مسمّى.
  { id: 42, all: [cleanedGroup("__person__"), MONEY.credit, Q.howMuch], none: [cleanedGroup("__i_owe__")] },
  { id: 40, all: [WHO, TOPIC.collectFirst] },
  // «المستحق اللي لازم أبدأ فيه»: من أبدأ به، بلا «مين».
  { id: 40, all: [TOPIC.dueToMe, TOPIC.collectFirst], none: [Q.who] },
  { id: 41, all: [WHO, TOPIC.overdue], none: [PAYMENT_WORDS] },
  // «مين ما دفع بوقته؟»: من تأخر، بلا كلمة «متأخر».
  { id: 41, all: [WHO, NOT_PAID_MARK, union(TOPIC.onTime, TOPIC.overdue)], none: [TOPIC.collectFirst, PAYMENT_WORDS] },
  { id: 41, all: [WHO, TOPIC.overdue, OPS.customer], none: [PAYMENT_WORDS] },
  // «المتأخرين بالدفع»: الأشخاص المتأخرون، لا الدفعات المتأخرة.
  {
    id: 41,
    all: [TOPIC.overdue, union(MONEY.paid, cleanedGroup("بالدفع|الدفع"))],
    none: [PAYMENT_WORDS, cleanedGroup("اشي|شي|مبلغ| شي")],
  },
  {
    id: 39,
    all: [WHO, union(TOPIC.dueToMe, TOPIC.notPaidYet)],
    none: [TOPIC.collectFirst, TOPIC.overdue, TOPIC.onTime, OPS.collected, MONEY.received, TOPIC.stoppedBuying],
  },
  // «الزبائن اللي ما دفعوا»: من لم يدفع بعد.
  { id: 39, all: [union(WHO, OPS.customer), union(NOT_PAID_MARK, TOPIC.notPaidYet)], none: [TOPIC.onTime] },
  {
    id: 43,
    all: [union(OPS.collected, cleanedGroup("ديون|حصيله|الحصيلات|المحصله")), union(Q.howMuch, Q.what, MONTH_MARK)],
    none: [MONEY.paid, OPS.customer, cleanedGroup("__i_owe__")],
  },
  {
    id: 38,
    all: [union(TOPIC.dueToMe, TOPIC.outsideMe, OPS.customer), union(AMOUNT_WORD, Q.what)],
    none: [
      Q.who,
      TOPIC.collectFirst,
      TOPIC.overdue,
      TOPIC.remained,
      cleanedGroup("__i_owe__"),
      cleanedGroup("__owe_customer__"),
      TOPIC.refund,
      TOPIC.products,
      cleanedGroup("__product__"),
      TOPIC.repeated,
      TOPIC.stoppedBuying,
      TOPIC.newCustomers,
      TOPIC.schedule,
    ],
  },

  /* الالتزامات عليّ */
  { id: 51, all: [TOPIC.refund, union(MONEY.money, Q.who)] },
  // «هل بدي أرجع مصاري لزبون؟»: الرد مع الزبون.
  { id: 51, all: [union(TOPIC.refund, OPS.prepayment, cleanedGroup("__owe_customer__")), union(MONEY.money, OPS.customer, OPS.prepayment)] },
  // «في زبون دفع زيادة»: دفع أكثر من حقه، مستحق الرد.
  {
    id: 51,
    all: [union(MONEY.paid, OPS.prepayment), union(TOPIC.difference, cleanedGroup("حقه|حقهم|حقها"))],
    none: [TOPIC.profit, MONTH_MARK],
  },
  { id: 49, all: [TOPIC.fixedMonthly, union(TOPIC.schedule, MONEY.spent, MONEY.paid, MONEY.money)] },
  // «اللي بدفعه كل شهر كم؟»: «كل شهر» صيغتان لا كلمة واحدة.
  { id: 49, all: [EVERY, MONTH_WORDS, union(MONEY.paid, MONEY.spent, TOPIC.schedule)] },
  { id: 47, all: [TOPIC.overdue, union(TOPIC.schedule, ANY_SPENT)] },
  // «هل في دفعات ما دفعتها بوقتها؟»: المتأخر بلا كلمة «متأخر».
  { id: 47, all: [NOT_PAID_MARK, union(TOPIC.schedule, MONEY.paid)], none: [Q.who, OPS.customer] },
  { id: 46, all: [TOPIC.schedule, WEEK_WORDS], none: [TOPIC.overdue, TOPIC.fixedMonthly] },
  { id: 46, all: [union(TOPIC.schedule, MONEY.paid), WEEK_MARK], none: [TOPIC.overdue, TOPIC.fixedMonthly] },
  // «شو الدفعات المستحقة هذا الأسبوع؟»: المستحق مع الأسبوع.
  { id: 46, all: [union(TOPIC.schedule, MONEY.spent, MONEY.paid), WEEK_MARK, union(TOPIC.dueToMe, Q.what)] },
  { id: 91, all: [union(TOPIC.schedule, IOWE, cleanedGroup("علي")), NEXT] },
  // «أي مصاريف مسجلة للشهر القادم؟»: المصروف المستحق قادماً.
  { id: 91, all: [MONEY.spent, NEXT, TOPIC.schedule] },
  { id: 50, all: [MONEY.paid, DIENS], none: [TOPIC.writtenOff] },
  // «كم سددت هذا الشهر؟»: المسدد بلا كلمة «ديون».
  { id: 50, all: [SETTLED, union(MONTH_MARK, Q.howMuch, Q.what)], none: [TOPIC.writtenOff, TOPIC.remained, TOPIC.collectFirst] },
  // «كم المستحق علي؟»: ما عليّ، ولو ذُكرت كلمة «مستحق».
  { id: 45, all: [cleanedGroup("__i_owe__"), union(Q.who, Q.howMuch, Q.what)] },
  // «مين علي مصاري؟»: من له عليّ مستحق (سؤال «من» قبل «علي»).
  { id: 39, all: [Q.who, cleanedGroup("علي")], none: [cleanedGroup("__i_owe__")] },
  // «المستحقات عندي كم؟»: المستحقات مع الرصيد بلا صيغة «كم».
  { id: 38, all: [union(TOPIC.dueToMe, TOPIC.outsideMe), MONEY.balance], none: [cleanedGroup("__i_owe__"), TOPIC.refund] },
  // «المبالغ اللي لسا ما جاتني»: المستحق بمعنى ما لم يصلني بعد.
  { id: 38, all: [union(TOPIC.notPaidYet, NOT_PAID_MARK), union(Q.howMuch, Q.what, MONEY.money, MONEY.received)], none: [cleanedGroup("__i_owe__")] },
  // «شو اللي علي كل شهر بثبات؟»: ما عليّ شهرياً.
  { id: 49, all: [cleanedGroup("علي"), EVERY, MONTH_WORDS] },
  {
    id: 45,
    all: [IOWE, union(Q.who, Q.howMuch)],
    none: [TOPIC.schedule, TOPIC.overdue, TOPIC.covers, TOPIC.fixedMonthly, TOPIC.writtenOff, cleanedGroup("__owe_customer__")],
  },

  /* المنتجات */
  { id: 66, all: [union(TOPIC.expensive, Q.moreLess), union(TOPIC.component, cleanedGroup("__component__")), cleanedGroup("__product__")] },
  // «في كيكة شو أكبر تكلفة؟»: التكلفة مع المنتج.
  { id: 66, all: [union(TOPIC.expensive, Q.moreLess, TOPIC.cost), union(TOPIC.component, cleanedGroup("__component__")), cleanedGroup("__product__")] },
  { id: 67, all: [TOPIC.profit, cleanedGroup("__component__"), cleanedGroup("__amount_ba__")] },
  // «لو صار كيلو الطحين بدينارين»: السعر الجديد أي مبلغ مع المكوّن والربح و«لو».
  {
    id: 67,
    all: [
      TOPIC.profit,
      cleanedGroup("__component__"),
      union(cleanedGroup("__any_amount__"), cleanedGroup("__amount_ba__")),
      union(Q.what, Q.howMuch, cleanedGroup("لو|اذا")),
    ],
  },
  { id: 68, all: [union(TOPIC.sell, TOPIC.price, TOPIC.average), cleanedGroup("__percent__")] },
  { id: 64, all: [TOPIC.profit, cleanedGroup("__product__")], none: [cleanedGroup("__percent__"), cleanedGroup("__component__")] },
  // «بنزل سعر الكيكة لدينارين بربح؟»: السعر الجديد مع المنتج والربح.
  {
    id: 64,
    all: [TOPIC.profit, cleanedGroup("__product__"), union(TOPIC.price, TOPIC.average, cleanedGroup("__amount_ba__"))],
    none: [cleanedGroup("__percent__"), cleanedGroup("__component__")],
  },
  { id: 90, all: [cleanedGroup("__component__"), TOPIC.component] },
  // «شو المنتجات التي فيها طحين؟»: المكوّن مع المنتجات أو صيغة السؤال.
  { id: 90, all: [cleanedGroup("__component__"), union(TOPIC.component, TOPIC.products), union(Q.what, Q.which)] },
  { id: 69, all: [TOPIC.products, TOPIC.cost] },
  { id: 65, all: [TOPIC.products, STAGNANT], none: [Q.what] },
  // «اي منتجات ما انباعت من شهر؟»، «شو ما بيتباع؟»: بيع منفي.
  { id: 65, all: [union(TOPIC.products, cleanedGroup("__product__"), Q.what), cleanedGroup("__not_sold__")] },
  { id: 65, all: [TOPIC.products, STAGNANT, Q.what] },
  // «الأكثر مبيعاً والأقل ربحاً»: صيغتا مقارنة في جملة واحدة.
  { id: 63, all: [union(TOPIC.products, TOPIC.sells), TOPIC.profit, cleanedGroup("__two_more_less__")] },
  { id: 62, all: [TOPIC.products, TOPIC.profit, Q.moreLess] },
  // «أي حاجات ربحها عالي؟»: الأكثر ربحاً بلا كلمة «منتج».
  { id: 62, all: [union(Q.which, Q.what), TOPIC.profit, Q.moreLess], none: [MONTH_MARK, Q.compare, Q.or] },
  { id: 62, all: [cleanedGroup("__product__"), TOPIC.profit, Q.moreLess] },
  // «أي منتجات بتتباع كتير؟» (س61) بلا ذكر ربح؛ وس63 مع الربح القليل أو المنفي.
  {
    id: 61,
    all: [union(Q.which, Q.what), union(TOPIC.sells, TOPIC.products), A_LOT],
    none: [TOPIC.lowMargin, TOPIC.profit, cleanedGroup("__not_profit__"), cleanedGroup("__not_out__")],
  },
  {
    id: 63,
    all: [
      union(TOPIC.sells, TOPIC.products),
      A_LOT,
      union(TOPIC.lowMargin, cleanedGroup("__not_profit__"), cleanedGroup("__not_out__")),
    ],
  },
  // «شو ببيع كثير وما بطلع منه اشي»: «بطلع» ليست اتجاهاً.
  { id: 63, all: [Q.what, union(TOPIC.sells, TOPIC.products), A_LOT] },
  { id: 61, all: [Q.moreLess, union(TOPIC.sells, TOPIC.products)], none: [TOPIC.profit] },
  { id: 87, all: [union(MONEY.sold, TOPIC.sells), cleanedGroup("__product__")] },

  /* الزبائن والمورد */
  { id: 74, all: [TOPIC.supplierTopic, union(Q.moreLess, MONEY.paid)], none: [OPS.customer] },
  // «أكثر مورد مصاريف»: المورد مع المصروف.
  { id: 74, all: [TOPIC.supplierTopic, union(Q.moreLess, MONEY.paid), union(MONEY.spent, MONEY.money)] },
  { id: 88, all: [Q.what, MONEY.bought, cleanedGroup("__person__")] },
  // «شو اشتريات سامر؟»: المشتريات مع الاسم.
  { id: 88, all: [Q.what, union(MONEY.bought, TOPIC.bigPurchase), cleanedGroup("__person__")] },
  { id: 71, all: [union(Q.who, OPS.customer, cleanedGroup("واحد")), MONEY.paid, Q.moreLess], none: [TOPIC.supplierTopic, TOPIC.refund] },
  { id: 72, all: [OPS.customer, TOPIC.stoppedBuying], none: [TOPIC.repeated] },
  // «الزبائن اللي ما طلبوا من زمان»: طلب منفي.
  { id: 72, all: [OPS.customer, cleanedGroup("__not_ordered__")] },
  // «مين قطعني؟»: من توقف بلا كلمة «زبائن».
  { id: 72, all: [Q.who, TOPIC.stoppedBuying] },
  { id: 73, all: [OPS.customer, union(TOPIC.repeated, Q.howMuch)] },
  // «كم زبون طلب أكتر من مرة؟»: التكرار مع الطلبات.
  { id: 73, all: [OPS.customer, OPS.order, Q.moreLess, cleanedGroup("مره|مرة|مرات")] },
  // «كم زبون رجع اشترى؟»: العودة مع الشراء.
  { id: 73, all: [OPS.customer, MONEY.bought, Q.howMuch], none: [Q.who, Q.moreLess] },
  { id: 89, all: [OPS.customer, TOPIC.newCustomers] },
  // «كم زبون جديد هذا الشهر؟»: الجديد مع «كم» أو الشهر.
  { id: 89, all: [OPS.customer, TOPIC.newCustomers, union(Q.howMuch, Q.what, MONTH_MARK)] },
  { id: 89, all: [OPS.customer, union(Q.howMuch, Q.what), MONTH_MARK], none: [TOPIC.repeated] },
  { id: 70, all: [OPS.customer, Q.moreLess], none: [Q.howMuch] },
  // «من الزبائن مين بيشتري أكثر؟»: الشراء مع الزبون وصيغة «أكثر».
  { id: 70, all: [union(OPS.customer, Q.who), union(MONEY.bought, OPS.order), Q.moreLess] },

  /* المالك والوضع */
  { id: 79, all: [TOPIC.sources, union(TOPIC.netWorth, PROJECT)] },
  // «مصادر صافي القيمة»: الصافي بلا كلمة «مشروع».
  { id: 79, all: [TOPIC.sources, NET] },
  // «فلوس المشروع من وين جات؟»: المصدر بمعنى من أين جاء المال.
  {
    id: 79,
    all: [
      union(PROJECT, NET, MONEY.money),
      TOPIC.sources,
      union(Q.howMuch, Q.what, MONEY.balance, Q.where),
    ],
  },
  { id: 78, all: [TOPIC.netWorth, union(PROJECT, Q.howMuch)] },
  // «رصيدي الصافي كم؟»: الصافي مع «كم» بلا كلمة «مشروع».
  { id: 78, all: [NET, union(Q.howMuch, Q.what)], none: [TOPIC.profit, MONTH_MARK] },
  // «قيمة المشروع كم؟»: القيمة ملاصقة للمشروع.
  { id: 78, all: [cleanedGroup("__project_value__"), union(Q.howMuch, Q.what)] },
  // «شو صافي قيمة المشروع»: الصافي هنا قيمة المشروع لا الربح.
  { id: 78, all: [NET, union(PROJECT, TOPIC.netWorth)] },
  { id: 75, all: [OPS.withdrawal], none: [TOPIC.profit, Q.moreLess] },
  // «كم مصاريفي الشخصية من المشروع؟»: السحب بمعنى المصروف الشخصي.
  { id: 75, all: [MONEY.spent, MONEY.personal], none: [TOPIC.profit, Q.moreLess] },
  { id: 92, all: [TOPIC.lastOperation, Q.what], none: [Q.howMuch, cleanedGroup("__not_recorded__")] },
  { id: 92, all: [TOPIC.lastOperation, Q.where] },
  { id: 84, all: [TOPIC.dataGaps] },
  // «هل في شي ما سجلته؟»: نفي قبل التسجيل.
  { id: 84, all: [cleanedGroup("__not_recorded__"), union(Q.what, cleanedGroup("شي|اشي"))] },
  { id: 83, all: [TOPIC.summary] },
  { id: 83, all: [TOPIC.summary, WEEK_MARK, Q.what] },
  { id: 82, all: [TOPIC.attention] },
  { id: 81, all: [TOPIC.priority, union(Q.what, INTENT_HOWTO)], none: [WEEK_MARK] },
  // «أهم إجراء اليوم»: الأولوية مع اليوم بلا «ماذا».
  { id: 81, all: [TOPIC.priority, TODAY_WORDS] },
  { id: 80, all: [TOPIC.situation], none: [TOPIC.attention, WEEK_MARK] },
  // «شو وضع الأسبوع؟»: ملخص الأسبوع.
  { id: 83, all: [WEEK_MARK, Q.what, TOPIC.situation] },
];
