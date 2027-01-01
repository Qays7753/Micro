import { cleanedGroup } from "./lexiconWords.js";
import { DANGER, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import { TODAY_WORDS } from "./periodWords.js";
import { union, A_LOT, STAGNANT, PROJECT, INTENT_HOWTO, MONTH_MARK, NET, WEEK_MARK } from "./ruleWords.js";
import type { QuestionRule } from "./questionRules.js";

/** قواعد الأسئلة، من الأخص إلى الأعم داخل كل مجموعة. */
export const RULES_THREE: readonly QuestionRule[] = [
  // «في كيكة شو اكبر تكلفة؟»: أكبر تكلفة في المنتج بلا ذكر مكوّن.
  {
    id: 66,
    all: [union(TOPIC.expensive, Q.moreLess), TOPIC.cost, cleanedGroup("__product__")],
    none: [cleanedGroup("__percent__"), cleanedGroup("__i_owe__")],
  },
  { id: 67, all: [TOPIC.profit, cleanedGroup("__component__"), cleanedGroup("__amount_ba__")] },
  // «كم يصبح الربح إذا ارتفع سعر الطحين؟»: بلا سعر بعد، فيُسأل عن السعر الجديد.
  {
    id: 67,
    all: [
      TOPIC.profit,
      TOPIC.price,
      union(TOPIC.component, cleanedGroup("__component__")),
      cleanedGroup("لو|اذا"),
    ],
  },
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
  {
    id: 64,
    all: [TOPIC.profit, cleanedGroup("__product__")],
    none: [cleanedGroup("__percent__"), cleanedGroup("__component__")],
  },
  // «بنزل سعر الكيكة لدينارين بربح؟»: السعر الجديد مع المنتج والربح.
  {
    id: 64,
    all: [
      TOPIC.profit,
      cleanedGroup("__product__"),
      union(TOPIC.price, TOPIC.average, cleanedGroup("__amount_ba__")),
    ],
    none: [cleanedGroup("__percent__"), cleanedGroup("__component__")],
  },
  { id: 90, all: [cleanedGroup("__component__"), TOPIC.component] },
  { id: 90, all: [cleanedGroup("__component__"), TOPIC.products] },
  // «شو المنتجات التي فيها طحين؟»: المكوّن مع المنتجات أو صيغة السؤال.
  {
    id: 90,
    all: [cleanedGroup("__component__"), union(TOPIC.component, TOPIC.products), union(Q.what, Q.which)],
  },
  { id: 69, all: [TOPIC.products, TOPIC.cost] },
  { id: 65, all: [TOPIC.products, STAGNANT], none: [Q.what] },
  // «اي منتجات ما انباعت من شهر؟»، «شو ما بيتباع؟»: بيع منفي.
  { id: 65, all: [union(TOPIC.products, cleanedGroup("__product__"), Q.what), cleanedGroup("__not_sold__")] },
  { id: 65, all: [TOPIC.products, STAGNANT, Q.what] },
  // «الأكثر مبيعاً والأقل ربحاً»: صيغتا مقارنة في جملة واحدة.
  { id: 63, all: [union(TOPIC.products, TOPIC.sells), TOPIC.profit, cleanedGroup("__two_more_less__")] },
  // «شو المنتجات اللي مبيعاتها كتير وربحها ناقص»: كثير البيع مع الربح القليل، أو مع ربح منفي.
  {
    id: 63,
    all: [
      union(TOPIC.products, TOPIC.sells, MONEY.sold),
      A_LOT,
      union(TOPIC.lowMargin, TOPIC.loss, TOPIC.difference),
    ],
  },
  {
    id: 63,
    all: [
      union(TOPIC.sells, MONEY.sold),
      A_LOT,
      union(cleanedGroup("__not_profit__"), cleanedGroup("__not_out__")),
    ],
  },
  { id: 62, all: [TOPIC.products, TOPIC.profit, Q.moreLess], none: [cleanedGroup("__two_more_less__")] },
  // «أي حاجات ربحها عالي؟»: الأكثر ربحاً بلا كلمة «منتج».
  { id: 62, all: [union(Q.which, Q.what), TOPIC.profit, Q.moreLess], none: [MONTH_MARK, Q.compare, Q.or] },
  { id: 62, all: [cleanedGroup("__product__"), TOPIC.profit, Q.moreLess] },
  // «أي منتجات بتتباع كتير؟» (س61) بلا ذكر ربح؛ وس63 مع الربح القليل أو المنفي.
  {
    id: 61,
    all: [union(Q.which, Q.what), union(TOPIC.sells, TOPIC.products), A_LOT],
    none: [
      TOPIC.lowMargin,
      TOPIC.profit,
      TOPIC.loss,
      cleanedGroup("__not_profit__"),
      cleanedGroup("__not_out__"),
    ],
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
  // «قديش طلعت الكنافة»: مبيعات المنتج بفعل الاتجاه أو بصيغة «كم» وحدها.
  {
    id: 87,
    all: [cleanedGroup("__product__"), union(Q.upDown, Q.howMuch)],
    none: [
      cleanedGroup("__percent__"),
      cleanedGroup("بقي|باقي|ضل|ضايل|بضل"),
      TOPIC.profit,
      TOPIC.cost,
      TOPIC.price,
      cleanedGroup("__component__"),
    ],
  },

  /* الزبائن والمورد */
  { id: 74, all: [TOPIC.supplierTopic, union(Q.moreLess, MONEY.paid)], none: [OPS.customer] },
  // «مين أكتر واحد باخد منه»: الأخذ ممن يُعطى بضمير المتكلم («منه») سؤال المورد.
  { id: 74, all: [cleanedGroup("__from_supplier__"), Q.moreLess, Q.who], none: [OPS.customer] },
  // «أكثر مورد مصاريف»: المورد مع المصروف.
  { id: 74, all: [TOPIC.supplierTopic, union(Q.moreLess, MONEY.paid), union(MONEY.spent, MONEY.money)] },
  { id: 88, all: [Q.what, MONEY.bought, cleanedGroup("__person__")] },
  // «شو اشتريات سامر؟»: المشتريات مع الاسم.
  { id: 88, all: [Q.what, union(MONEY.bought, TOPIC.bigPurchase), cleanedGroup("__person__")] },
  {
    id: 71,
    all: [union(Q.who, OPS.customer, cleanedGroup("واحد")), MONEY.paid, Q.moreLess],
    none: [TOPIC.supplierTopic, TOPIC.refund],
  },
  { id: 72, all: [OPS.customer, TOPIC.stoppedBuying], none: [TOPIC.repeated] },
  // «الزبائن اللي ما طلبوا من زمان»: طلب منفي.
  { id: 72, all: [OPS.customer, cleanedGroup("__not_ordered__")] },
  // «مين قطعني؟»: من توقف بلا كلمة «زبائن».
  { id: 72, all: [Q.who, TOPIC.stoppedBuying] },
  // «كم زبون؟» عدداً بلا معنى التكرار لا يُجاب بسؤال العائدين.
  { id: 73, all: [OPS.customer, TOPIC.repeated] },
  // «كم زبون طلب أكتر من مرة؟»: التكرار مع الطلبات.
  { id: 73, all: [OPS.customer, OPS.order, Q.moreLess, cleanedGroup("مره|مرة|مرات")] },
  // «كم زبون رجع اشترى؟»: العودة مع الشراء.
  { id: 73, all: [OPS.customer, MONEY.bought, Q.howMuch], none: [Q.who, Q.moreLess] },
  // «كم زبون رجعلي»، «قديش زباين رجعوا يطلبوا»: عودة الزبون نفسه، لا عودة المال (س43).
  {
    id: 73,
    all: [OPS.customer, cleanedGroup("رجع|رجعوا|رجعلي|رجعولي|رجعو|راجع"), union(Q.howMuch, Q.who, Q.what)],
    // «رجعت للزباين» إرجاع مال (س27)، و«ما رجع يطلب» توقف (س72).
    none: [
      cleanedGroup("للزباين|للزبائن|للزبون|للزبونه|للعميل|للعملاء"),
      DANGER.discount,
      MONEY.money,
      cleanedGroup("__not_returned__"),
    ],
  },
  { id: 89, all: [OPS.customer, TOPIC.newCustomers] },
  // «كم زبون جديد هذا الشهر؟»: الجديد مع «كم» أو الشهر.
  { id: 89, all: [OPS.customer, TOPIC.newCustomers, union(Q.howMuch, Q.what, MONTH_MARK)] },
  { id: 89, all: [OPS.customer, union(Q.howMuch, Q.what), MONTH_MARK], none: [TOPIC.repeated] },
  // «كم واحد اشترى مني اول مرة هالشهر»: الزبون الجديد بلا كلمة «زبون».
  {
    id: 89,
    all: [
      union(MONEY.bought, OPS.customer, cleanedGroup("واحد|حدا")),
      cleanedGroup("اول|جديد|مره|مرة|مرات"),
      union(MONTH_MARK, Q.howMuch, Q.what),
    ],
    none: [TOPIC.repeated, cleanedGroup("__person__")],
  },
  { id: 70, all: [OPS.customer, Q.moreLess], none: [Q.howMuch] },
  // «من الزبائن مين بيشتري أكثر؟»: الشراء مع الزبون وصيغة «أكثر».
  // «أكبر طلب كان لمين» أعلى طلب (س28) بسؤال «لِمين»؛ وترتيب الزبائن سؤاله «مين».
  {
    id: 70,
    all: [union(OPS.customer, Q.who), union(MONEY.bought, OPS.order), Q.moreLess],
    none: [cleanedGroup("لمين|لمن|لحدي|لحدى|لحدا")],
  },
  // «اي زبون بياخد مني كتير»: كثرة الشراء بلا صيغة مقارنة.
  { id: 70, all: [OPS.customer, MONEY.bought, A_LOT], none: [Q.howMuch] },

  /* المالك والوضع */
  { id: 79, all: [TOPIC.sources, union(TOPIC.netWorth, PROJECT)] },
  // «مصادر صافي القيمة»: الصافي بلا كلمة «مشروع».
  { id: 79, all: [TOPIC.sources, NET] },
  {
    id: 79,
    all: [union(PROJECT, NET, MONEY.money), TOPIC.sources, union(Q.howMuch, Q.what, MONEY.balance, Q.where)],
    none: [cleanedGroup("صار|صارت")],
  },
  // «فلوس المشروع من وين جات؟»: المصدر بمعنى من أين جاء المال.
  {
    id: 79,
    all: [union(PROJECT, NET, MONEY.money), TOPIC.sources, union(Q.howMuch, Q.what, MONEY.balance, Q.where)],
    none: [cleanedGroup("صار|صارت")],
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
  // «آخر شي سجلته»: «شي» أداة سؤال هنا.
  {
    id: 92,
    all: [TOPIC.lastOperation, union(Q.what, cleanedGroup("شي|اشي"))],
    none: [Q.howMuch, cleanedGroup("__not_recorded__"), TOPIC.dataGaps, TOPIC.difference, TOPIC.loss],
  },
  { id: 92, all: [TOPIC.lastOperation, Q.where] },
  // «آخر عملية كانت ايمتى»: وقت آخر عملية.
  {
    id: 92,
    all: [TOPIC.lastOperation, Q.when],
    // «متى آخر مرة دفع سامر»: سؤال عن دفع شخص، لا عن آخر عملية سُجّلت.
    none: [Q.howMuch, TOPIC.reconcile, cleanedGroup("__person__"), OPS.customer, MONEY.paid, MONEY.received],
  },
  // «اخر تسجيل عندي»، «اخر عملية بالسجل»، «آخر حركة بالحساب»: الآخر مع الرصيد أو السجل أو الحساب.
  {
    id: 92,
    all: [
      TOPIC.lastOperation,
      union(MONEY.balance, MONEY.account, cleanedGroup("سجل|السجل|حساب|الحساب|عملت|عملتها|عملته")),
    ],
    none: [Q.howMuch, cleanedGroup("__not_recorded__"), TOPIC.loss],
  },
  { id: 84, all: [TOPIC.dataGaps] },
  // «شو اللي ناقص من تسجيل»: الناقص في التسجيل نقص بيانات، لا آخر عملية.
  {
    id: 84,
    all: [
      union(TOPIC.dataGaps, cleanedGroup("ناقص|نواقص")),
      union(TOPIC.lastOperation, cleanedGroup("تسجيل|بيانات|البيانات")),
    ],
  },
  // «هل في شي ما سجلته؟»: نفي قبل التسجيل.
  { id: 84, all: [cleanedGroup("__not_recorded__"), union(Q.what, cleanedGroup("شي|اشي"))] },
  { id: 83, all: [TOPIC.summary] },
  { id: 83, all: [TOPIC.summary, WEEK_MARK, Q.what] },
  { id: 82, all: [TOPIC.attention] },
  { id: 81, all: [TOPIC.priority, union(Q.what, INTENT_HOWTO)], none: [WEEK_MARK] },
  // «أهم إجراء اليوم»: الأولوية مع اليوم بلا «ماذا».
  { id: 81, all: [TOPIC.priority, TODAY_WORDS] },
  // «شو المطلوب مني اليوم»: المطلوب بمعنى الأهم.
  {
    id: 81,
    all: [union(TOPIC.priority, cleanedGroup("المطلوب|الواجب|المفروض")), union(TODAY_WORDS, Q.what)],
    none: [cleanedGroup("__i_owe__"), OPS.customer],
  },
  { id: 80, all: [TOPIC.situation], none: [TOPIC.attention, WEEK_MARK] },
  // «شو وضع الأسبوع؟»: ملخص الأسبوع.
  { id: 83, all: [WEEK_MARK, Q.what, TOPIC.situation] },
];
