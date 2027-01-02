import { cleanedGroup } from "./lexiconWords.js";
import { DANGER, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import { MONTH_WORDS, TODAY_WORDS, TOMORROW_WORDS, WEEK_WORDS, YESTERDAY_WORDS } from "./periodWords.js";
import {
  union,
  BOXES,
  GONE,
  ANY_SOLD,
  AMOUNT_WORD,
  WHEN_OR_LAST,
  INVOICE,
  NEXT,
  OUTFLOW,
  NEGATIVE,
  EVERY,
  MONTH_MARK,
  NET,
  NOT_PAID_MARK,
  PAST_MONTH,
  NOT_DELIVERED_MARK,
  PAYMENT_WORDS,
  WEEK_MARK,
} from "./ruleWords.js";
import type { QuestionRule } from "./questionRules.js";

/** «كم شهر خسرت»: عدد الشهور أو أيّها. */
const MONTHS_MANY = cleanedGroup("شهور|اشهر");

/** قواعد الأسئلة، من الأخص إلى الأعم داخل كل مجموعة. */
export const RULES_ONE: readonly QuestionRule[] = [
  /* الرصيد */
  { id: 10, all: [NEGATIVE, union(BOXES, MONEY.balance, TOPIC.moves)] },
  {
    id: 9,
    all: [TOPIC.difference, BOXES],
    none: [WHEN_OR_LAST, cleanedGroup("بالناقص"), cleanedGroup("بقي|بعد")],
  },
  // «الصندوق مطابق ولا لا»: مطابقة الصندوق نفسها.
  { id: 9, all: [BOXES, TOPIC.reconcile], none: [WHEN_OR_LAST] },
  { id: 8, all: [WHEN_OR_LAST, TOPIC.reconcile] },
  { id: 3, all: [TOPIC.remained, MONEY.paid] },
  // «بعد دفعات هذا الشهر كم يبقى»: ما يتبقى بعد دفعات الشهر؛ «الالتزامات الثابتة كل شهر» سؤال الدفعات الثابتة (س49).
  {
    id: 3,
    all: [union(TOPIC.schedule, MONEY.paid), MONTH_MARK, union(TOPIC.remained, MONEY.balance)],
    none: [TOPIC.covers, TOPIC.fixedMonthly],
  },
  // «دفعات الشهر الجاي» ليست مقبوضاً ومدفوعاً هذا الشهر.
  {
    id: 4,
    all: [MONEY.received, union(MONEY.spent, MONEY.paid, Q.upDown, OUTFLOW)],
    none: [NOT_PAID_MARK, MONEY.personal, NEXT],
  },
  { id: 4, all: [MONEY.received, OUTFLOW, MONTH_MARK], none: [NEXT] },
  { id: 5, all: [Q.why, TOPIC.profit, MONEY.balance] },
  { id: 5, all: [union(Q.why, Q.what), TOPIC.profit, union(MONEY.balance, MONEY.money, BOXES)] },
  { id: 6, all: [Q.where, union(TOPIC.categories, MONEY.money, GONE)] },
  // «وين صار المصاري اللي جت»: المال الذي ذهب مكانه، لا مصدره.
  { id: 6, all: [Q.where, MONEY.money, cleanedGroup("صار|صارت")] },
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
  {
    id: 1,
    all: [union(MONEY.balance, Q.now)],
    none: [
      BOXES,
      MONEY.paid,
      TOPIC.difference,
      cleanedGroup("__product__"),
      // «أكتر يوم عندي دخل» ترتيب أيام، و«نقطة التعادل عندي بكم» تعادل: ليست رصيداً.
      Q.moreLess,
      TOPIC.byDay,
      TOPIC.breakeven,
    ],
  },
  { id: 48, all: [TOPIC.covers, TOPIC.schedule] },
  // «هل الرصيد يغطي دفعات هذا الشهر؟»: التغطية مع الشهر أو الرصيد.
  { id: 48, all: [TOPIC.covers, union(TOPIC.schedule, MONEY.paid), union(MONTH_MARK, MONEY.balance)] },
  // «رصيدي بيكفي لآخر الشهر»: التغطية مع الرصيد والشهر.
  { id: 48, all: [TOPIC.covers, MONEY.balance, MONTH_MARK] },

  /* الربح */
  {
    id: 14,
    all: [TOPIC.keptOfTen, AMOUNT_WORD, EVERY],
    none: [TOPIC.byDay, TOPIC.average, cleanedGroup("__product__")],
  },
  // «كم يتبقى من كل 10 دنانير مبيعات؟»: الباقي من كل مبلغ.
  {
    id: 14,
    all: [TOPIC.remained, AMOUNT_WORD, EVERY, cleanedGroup("__any_amount__")],
    none: [TOPIC.byDay, TOPIC.average, cleanedGroup("__product__")],
  },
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
  // «نقطة التعادل عندي بكم»، «بكم أطلع من الخسارة»: التعادل مع صيغة «كم».
  { id: 20, all: [union(TOPIC.breakeven, TOPIC.loss), Q.howMuch], none: [TOPIC.profit, OPS.customer] },
  // «قديش المبيعات عشان أطلع من الخسارة»: حد التعادل.
  {
    id: 20,
    all: [union(TOPIC.sell, MONEY.sold), union(TOPIC.loss, Q.enough)],
    none: [MONTH_MARK, cleanedGroup("__percent__")],
  },
  { id: 15, all: [Q.moreLess, MONTH_WORDS], none: [ANY_SOLD, MONEY.spent] },
  // «أفضل شهر ربحاً»: الشهر الأعلى ربحاً لا مقارنة ربح.
  {
    id: 15,
    all: [Q.moreLess, MONTH_WORDS, TOPIC.profit],
    none: [Q.compare, Q.or, cleanedGroup("__two_periods__"), PAST_MONTH, OPS.withdrawal],
  },
  { id: 16, all: [union(TOPIC.loss, TOPIC.negative), MONTH_WORDS] },
  // «كم خسرت الشهر الماضي؟»: رقم فترة بعينها لا بحثاً عن شهر خاسر.
  {
    id: 11,
    all: [TOPIC.loss, Q.howMuch, cleanedGroup("__day__|__week__|__month__|__year__|__range__")],
    none: [Q.when, Q.which, MONTHS_MANY],
  },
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
    none: [
      Q.moreLess,
      Q.upDown,
      Q.why,
      TOPIC.byDay,
      Q.compare,
      TOPIC.average,
      cleanedGroup("__two_periods__"),
    ],
  },

  /* المبيعات والطلبات */
  { id: 21, all: [ANY_SOLD, TODAY_WORDS, YESTERDAY_WORDS] },
  {
    id: 22,
    all: [ANY_SOLD, WEEK_WORDS],
    // «مبيعات الأسبوع الماضي» و«آخر أسبوع» فترة للسؤال العام (س85)، لا «هذا الأسبوع».
    none: [
      Q.compare,
      Q.or,
      TODAY_WORDS,
      YESTERDAY_WORDS,
      cleanedGroup("__product__"),
      PAST_MONTH,
      cleanedGroup("اخر|الاخر"),
    ],
  },
  { id: 24, all: [TOPIC.byDay, union(ANY_SOLD, MONEY.received), Q.moreLess] },
  // «متى بيعي أكتر؟»: اليوم بذكر «متى».
  { id: 24, all: [union(TOPIC.byDay, Q.when), ANY_SOLD, Q.moreLess] },
  { id: 86, all: [TOPIC.average, ANY_SOLD, TOPIC.byDay] },
  // «كم بيبيع المشروع كل يوم؟»: اليوم مع «كل» أو «كم» بلا كلمة «متوسط».
  {
    id: 86,
    all: [ANY_SOLD, TOPIC.byDay, union(EVERY, Q.howMuch)],
    none: [WEEK_MARK, cleanedGroup("__day__"), cleanedGroup("__not_sold__")],
  },
  // «قديش بعرف أبيع باليوم عادة؟»: «عادة» عادةً لا يوماً محدداً، فالمعدل اليومي.
  {
    id: 86,
    all: [ANY_SOLD, TOPIC.byDay, cleanedGroup("عادة|بشكل عام|غالبا")],
    none: [WEEK_MARK, cleanedGroup("__not_sold__")],
  },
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
  // «الخصومات والمرتجعات»: النوعان معاً سؤال عنها، بلا صيغة سؤال.
  { id: 27, all: [TOPIC.returned, DANGER.discount], none: [OPS.collected] },
  { id: 28, all: [Q.moreLess, OPS.order] },
  // «أكبر طلب كان لمين»: أعلى طلب وسؤال الشخص، لا ترتيب الزبائن.
  { id: 28, all: [Q.moreLess, OPS.order, Q.who], none: [OPS.customer, MONEY.bought] },
  { id: 57, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS), TOPIC.value] },
  // «قديش الطلبات المستقبلية»: قيمة القادم بصيغة «كم».
  {
    id: 57,
    all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS), Q.howMuch],
    none: [TOPIC.value, MONEY.paid],
  },
  // «شو اللي مسجل عالاسبوع الجاي»: المسجل للقادم طلبات، والدفعات لها قاعدة أخص (س91).
  {
    id: 53,
    all: [union(OPS.order, cleanedGroup("مسجل|مسجله|مسجلة")), union(NEXT, WEEK_MARK, TOPIC.upcoming)],
    none: [PAYMENT_WORDS, MONEY.paid, TOPIC.value, Q.howMuch, OPS.customer],
  },
  { id: 53, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS)], none: [TOPIC.value, Q.howMuch] },
  // «الطلبات اللي لسا ما جه وقتها»: القادم بذكر «لسا ما جه».
  { id: 53, all: [OPS.order, cleanedGroup("__not_yet__")], none: [TOPIC.value, MONEY.paid, PAYMENT_WORDS] },
  { id: 54, all: [OPS.order, TOPIC.late] },
  // «الطلبات اللي تأخر تسليمها»، «ما سلمته بوقته»: تأخر التسليم.
  { id: 54, all: [OPS.order, union(TOPIC.overdue, TOPIC.late), TOPIC.delivered] },
  { id: 54, all: [OPS.order, cleanedGroup("__not_delivered__"), union(TOPIC.onTime, TOPIC.overdue)] },
  // «الطلبات اللي المفروض سلمتها وما سلمتها»: ما كان يجب تسليمه ولم يُسلَّم متأخر.
  {
    id: 54,
    all: [OPS.order, cleanedGroup("__not_delivered__"), cleanedGroup("المفروض|لازم|كان|كانت|بدي|بدو|كانوا")],
    none: [TOPIC.upcoming, TOPIC.value, Q.howMuch],
  },
  // «الطلبات اللي مستنية الفلوس»: التسليم بانتظار المال.
  {
    id: 55,
    all: [
      union(OPS.order, TOPIC.delivered),
      cleanedGroup("مستنيه|مستني|منتظره|منتظر"),
      union(MONEY.money, MONEY.paid),
      union(OPS.order, OPS.customer, Q.who, Q.what),
    ],
    none: [NOT_DELIVERED_MARK, cleanedGroup("__not_yet__")],
  },
  {
    id: 55,
    all: [
      union(OPS.order, TOPIC.delivered, cleanedGroup("استلم")),
      union(TOPIC.notPaidYet, cleanedGroup("__not_paid__")),
      union(OPS.order, OPS.customer, Q.who, Q.what),
    ],
    none: [NOT_DELIVERED_MARK, cleanedGroup("__not_yet__")],
  },
  {
    id: 58,
    // «الزبائن اللي ما طلبوا من زمان»: توقف الطلب لا الالتزام بالوقت (س72).
    all: [union(TOPIC.onTime, TOPIC.overdue), union(OPS.customer, TOPIC.delivered)],
    none: [cleanedGroup("__not_delivered__"), cleanedGroup("__not_ordered__")],
  },
  // «كم نسبة الطلبات اللي سلمتها بوقتها؟»: الموعد مع الطلبات.
  { id: 58, all: [TOPIC.onTime, OPS.order, union(TOPIC.delivered, Q.howMuch)] },
  { id: 59, all: [OPS.order, TOPIC.cancelled] },
  // «الملغاة كم؟»: الملغى بلا كلمة «طلب».
  { id: 59, all: [TOPIC.cancelled, union(Q.howMuch, Q.what, TOPIC.value)], none: [OPS.customer] },
  { id: 60, all: [OPS.order, TOPIC.lowMargin] },
  // «الطلبات اللي ما بتربح كتير»: ربح منفي.
  { id: 60, all: [OPS.order, cleanedGroup("__not_profit__")] },
  // «شو عندي اليوم»: طلبات اليوم ودفعاته، لا الرصيد.
  {
    id: 52,
    all: [Q.what, cleanedGroup("عندي"), TODAY_WORDS],
    none: [Q.howMuch, MONEY.money, BOXES, ANY_SOLD],
  },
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
  // «هل مبيعاتي أحسن من الشهر الماضي»: اتجاه المبيعات، لا ترتيب المنتجات.
  {
    id: 23,
    all: [ANY_SOLD, Q.moreLess, PAST_MONTH, MONTH_WORDS],
    none: [TOPIC.products, TOPIC.byDay, TOPIC.profit, Q.which, Q.who, cleanedGroup("__product__")],
  },
  // «كم دخلي هالشهر»: المبيعات.
  { id: 85, all: [cleanedGroup("دخلي|ايراداتي|ايرادات|الايرادات|ايرادي"), union(Q.howMuch, Q.what)] },
  {
    id: 85,
    all: [ANY_SOLD],
    none: [Q.compare, Q.or, TOPIC.average, TOPIC.products, TOPIC.unit, Q.moreLess, Q.upDown],
  },
];
