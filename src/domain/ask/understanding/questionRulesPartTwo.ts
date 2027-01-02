import { cleanedGroup } from "./lexiconWords.js";
import { INTENT_WORDS, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import { MONTH_WORDS, WEEK_WORDS } from "./periodWords.js";
import {
  union,
  ANY_SPENT,
  ANY_SOLD,
  AMOUNT_WORD,
  NEXT,
  DIENS,
  EVERY,
  MONTH_MARK,
  IOWE,
  NOT_PAID_MARK,
  SCHEDULE_ONLY,
  WHO_ASK,
  WHO,
  SETTLED,
  PAYMENT_WORDS,
  WEEK_MARK,
} from "./ruleWords.js";
import type { QuestionRule } from "./questionRules.js";

/** «أطالبه بالفلوس»، «لازم أطالبه»: طلب المال ممن عليه لي (أمر النسخة الثالثة، ب9). */
const DEMAND = cleanedGroup("اطالب|طالب|يطالب|اطالبهم|يطالبني|يطالبوني|طالبهم");

/** قواعد الأسئلة، من الأخص إلى الأعم داخل كل مجموعة. */
export const RULES_TWO: readonly QuestionRule[] = [
  /* المصاريف */
  // «أكبر خمس مصاريف»، «أكبر 3 مصاريف»: العدد أي عدد.
  { id: 35, all: [Q.moreLess, MONEY.spent, cleanedGroup("__any_amount__")] },
  // «شو مصاريف التنقل» سؤال عن نوع واحد (س33)؛ س30 يطلب صيغة «أكثر».
  { id: 30, all: [Q.moreLess, union(TOPIC.categories, MONEY.spent)], none: [TOPIC.increased] },
  { id: 31, all: [TOPIC.increased, MONEY.spent] },
  // «شو المصاريف اللي صارت اكتر»: زيادة مع صيغة «أكثر»، أو مع أنواع المصاريف.
  { id: 31, all: [TOPIC.increased, MONEY.spent, Q.moreLess] },
  { id: 31, all: [TOPIC.increased, union(MONEY.spent, TOPIC.categories)] },
  // «ليش المصاريف أعلى من الشهر الماضي»: سبب الزيادة بصيغة «أعلى» وحدها بلا فعل زيادة.
  { id: 31, all: [Q.why, union(MONEY.spent, TOPIC.categories), Q.moreLess] },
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
  // «كم من مالي الخاص دخل مصاريف المشروع»: من المال الخاص إلى مصروف، لا من المصروف الشخصي من المشروع (س75).
  {
    id: 36,
    all: [
      union(MONEY.paid, MONEY.received, MONEY.spent, TOPIC.fromMyPocket, OPS.deposit),
      MONEY.personal,
      union(MONEY.spent, TOPIC.categories),
    ],
    none: [cleanedGroup("__from_project__")],
  },
  {
    id: 77,
    all: [union(OPS.deposit, TOPIC.fromMyPocket, MONEY.received), union(MONEY.personal, Q.howMuch)],
    none: [OPS.customer, OPS.collected, cleanedGroup("ديون|حصيله|دخلي"), NEXT, TOPIC.upcoming],
  },
  // «ايمتى لازم ادفع الايجار»: سؤال عن الموعد، لا عن المصروف.
  {
    id: 49,
    all: [Q.when, cleanedGroup("لازم|يلزم|موعد|بدفع|ادفع|ندفع|بندفع"), cleanedGroup("__category__")],
  },
  { id: 33, all: [ANY_SPENT, cleanedGroup("__category__")], none: [Q.when] },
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

  /* «كم إجمالي ما لي؟» (العنوان المعتمد بكلمة المرجع «لك»): الإجمالي مع «ما لي»
   * بلا كلمة ديون — يُفهم برقمه وحده. */
  {
    id: 38,
    all: [Q.howMuch, cleanedGroup("اجمالي|جميع"), cleanedGroup("لي|مالي")],
    none: [cleanedGroup("__i_owe__"), MONEY.balance, OPS.collected],
  },
  /* المستحقات لِ */
  { id: 44, all: [TOPIC.writtenOff, DIENS] },
  // «المبالغ اللي شطبتها كم؟»: الشطب بلا كلمة «ديون».
  { id: 44, all: [TOPIC.writtenOff, union(DIENS, Q.howMuch, Q.what, MONEY.money)] },
  { id: 42, all: [TOPIC.remained, cleanedGroup("__person__")] },
  // «قديش ضايل على رنا»: المتبقي على شخص مسمّى، لا المستحق عليّ.
  { id: 42, all: [TOPIC.remained, cleanedGroup("__person__"), IOWE] },
  // «قديش على سلمى»، «رنا العبادي عليها كم»: المتبقي على شخص مسمّى.
  {
    id: 42,
    all: [cleanedGroup("__person_owed__"), union(Q.howMuch, Q.what)],
    none: [cleanedGroup("__i_owe__")],
  },
  // «قديش دين رنا؟»: الدين على شخص مسمّى.
  {
    id: 42,
    all: [cleanedGroup("__person__"), MONEY.credit, union(Q.howMuch, Q.what)],
    none: [cleanedGroup("__i_owe__")],
  },
  // «سامر كم عليه»: المتبقي على الشخص لا إجمالي المستحقات.
  { id: 42, all: [cleanedGroup("__person__"), cleanedGroup("عليه|عليها|عليهم"), Q.howMuch] },
  { id: 40, all: [WHO, TOPIC.collectFirst] },
  // «مين لازم أطالبه بالفلوس؟» (أمر النسخة الثالثة، ب9): من أطالبه بمالي، والأولوية لمن أبدأ به.
  { id: 40, all: [WHO, DEMAND, Q.enough], none: [cleanedGroup("__i_owe__")] },
  { id: 39, all: [WHO, DEMAND], none: [cleanedGroup("__i_owe__")] },
  // «المستحق اللي لازم أبدأ فيه»: من أبدأ به، بلا «مين».
  { id: 40, all: [TOPIC.dueToMe, TOPIC.collectFirst], none: [Q.who] },
  { id: 41, all: [WHO, TOPIC.overdue], none: [PAYMENT_WORDS, cleanedGroup("__not_ordered__")] },
  // «مين ما دفع بوقته؟»: من تأخر، بلا كلمة «متأخر».
  {
    id: 41,
    all: [WHO, NOT_PAID_MARK, union(TOPIC.onTime, TOPIC.overdue)],
    none: [TOPIC.collectFirst, PAYMENT_WORDS, cleanedGroup("__not_ordered__")],
  },
  { id: 41, all: [WHO, TOPIC.overdue, OPS.customer], none: [PAYMENT_WORDS, cleanedGroup("__not_ordered__")] },
  // «المتأخرين بالدفع»: الأشخاص المتأخرون، لا الدفعات المتأخرة.
  {
    id: 41,
    all: [TOPIC.overdue, union(MONEY.paid, cleanedGroup("بالدفع|الدفع"))],
    none: [PAYMENT_WORDS, cleanedGroup("اشي|شي|مبلغ| شي")],
  },
  {
    id: 39,
    all: [WHO, union(TOPIC.dueToMe, TOPIC.notPaidYet)],
    none: [
      TOPIC.collectFirst,
      TOPIC.overdue,
      TOPIC.onTime,
      OPS.collected,
      MONEY.received,
      TOPIC.stoppedBuying,
      cleanedGroup("__i_owe__"),
    ],
  },
  // «الزبائن اللي ما دفعوا»: من لم يدفع بعد.
  { id: 39, all: [union(WHO, OPS.customer), union(NOT_PAID_MARK, TOPIC.notPaidYet)], none: [TOPIC.onTime] },
  // «كم ديوني؟»: يحتمل ما لي وما عليّ، فيُسأل أيّهما (`ASK_PAIRS`).
  ...[38, 45].map(id => ({
    id,
    all: [cleanedGroup("ديون|ديوني"), Q.howMuch],
    none: [
      OPS.collected,
      MONEY.paid,
      Q.who,
      TOPIC.writtenOff,
      TOPIC.overdue,
      IOWE,
      TOPIC.dueToMe,
      cleanedGroup("__person__"),
    ],
  })),
  {
    id: 43,
    all: [union(OPS.collected, cleanedGroup("حصيله|الحصيلات|المحصله")), union(Q.howMuch, Q.what, MONTH_MARK)],
    // «لمني» (حصّلت لي) ليست «لمن»؛ سؤال «من» بلا «لمن» يحجب.
    none: [MONEY.paid, WHO_ASK, cleanedGroup("__i_owe__")],
  },
  {
    id: 38,
    all: [union(TOPIC.dueToMe, TOPIC.outsideMe), union(AMOUNT_WORD, Q.what)],
    none: [
      Q.who,
      cleanedGroup("__person__"),
      MONEY.spent,
      TOPIC.collectFirst,
      OPS.collected,
      MONEY.received,
      TOPIC.overdue,
      TOPIC.remained,
      TOPIC.attention,
      cleanedGroup("مني"),
      cleanedGroup("__i_owe__"),
      cleanedGroup("__owe_customer__"),
      TOPIC.refund,
      TOPIC.products,
      cleanedGroup("__product__"),
      TOPIC.repeated,
      TOPIC.stoppedBuying,
      TOPIC.newCustomers,
      SCHEDULE_ONLY,
    ],
  },

  /* الالتزامات عليّ */
  { id: 51, all: [TOPIC.refund, union(MONEY.money, Q.who)] },
  // «هل بدي أرجع مصاري لزبون؟»: الرد مع الزبون.
  {
    id: 51,
    all: [
      union(TOPIC.refund, cleanedGroup("__owe_customer__")),
      union(MONEY.money, OPS.customer, OPS.prepayment),
    ],
  },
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
  {
    id: 47,
    all: [NOT_PAID_MARK, union(TOPIC.schedule, MONEY.paid)],
    none: [Q.who, OPS.customer, TOPIC.profit],
  },
  { id: 46, all: [TOPIC.schedule, WEEK_WORDS], none: [TOPIC.overdue, TOPIC.fixedMonthly] },
  { id: 46, all: [union(TOPIC.schedule, MONEY.paid), WEEK_MARK], none: [TOPIC.overdue, TOPIC.fixedMonthly] },
  // «شو الدفعات المستحقة هذا الأسبوع؟»: المستحق مع الأسبوع.
  { id: 46, all: [union(TOPIC.schedule, MONEY.spent, MONEY.paid), WEEK_MARK, union(TOPIC.dueToMe, Q.what)] },
  { id: 91, all: [union(TOPIC.schedule, IOWE, cleanedGroup("علي")), NEXT] },
  // «شو اللي رح ادفعه الشهر الجاي»: الدفع مع القادم، بلا «كم» (سؤال المبلغ المصروف).
  { id: 91, all: [MONEY.paid, NEXT], none: [Q.howMuch, Q.when] },
  // «أي مصاريف مسجلة للشهر القادم؟»: المصروف المستحق قادماً.
  { id: 91, all: [MONEY.spent, NEXT, TOPIC.schedule] },
  // «شو الدفعات اللي مسجلة عالشهر الجاي»: الدفعات أو المصروف المسجل للقادم.
  {
    id: 91,
    all: [
      union(PAYMENT_WORDS, TOPIC.schedule, MONEY.paid, MONEY.spent),
      cleanedGroup("مسجل|مسجله|مسجلة"),
      NEXT,
    ],
    none: [cleanedGroup("__i_owe__")],
  },
  { id: 50, all: [MONEY.paid, DIENS], none: [TOPIC.writtenOff] },
  // «المسددات»: اسم المسدد وحده.
  { id: 50, all: [cleanedGroup("مسددات")], none: [TOPIC.writtenOff] },
  // «كم سددت هذا الشهر؟»: المسدد بلا كلمة «ديون».
  {
    id: 50,
    all: [SETTLED, union(MONTH_MARK, Q.howMuch, Q.what)],
    none: [TOPIC.writtenOff, TOPIC.remained, TOPIC.collectFirst],
  },
  // «كم سددت لأبو علي»: المسدد لشخص له عليّ سداد (س50)، لا المتبقي على زبون (س42).
  { id: 50, all: [SETTLED, cleanedGroup("__person_to__")], none: [TOPIC.writtenOff] },
  // «كم المستحق علي؟»: ما عليّ، ولو ذُكرت كلمة «مستحق».
  {
    id: 45,
    all: [cleanedGroup("__i_owe__"), union(Q.who, Q.howMuch, Q.what)],
    none: [INTENT_WORDS.taxLoan, cleanedGroup("دفعت|دفعنا")],
  },
  // «مين علي مصاري؟»: من له عليّ مستحق (سؤال «من» قبل «علي»).
  { id: 39, all: [Q.who, cleanedGroup("علي")], none: [cleanedGroup("__i_owe__")] },
  // «المستحقات عندي كم؟»: المستحقات مع الرصيد بلا صيغة «كم».
  {
    id: 38,
    all: [union(TOPIC.dueToMe, TOPIC.outsideMe), MONEY.balance],
    none: [cleanedGroup("__i_owe__"), TOPIC.refund],
  },
  // «قديش المبلغ اللي على الزباين»: الزبون مع كلمة مبلغ؛ و«كم زبون» عدداً لا مبلغاً فلا يُجاب بسؤال المبلغ.
  {
    id: 38,
    all: [OPS.customer, MONEY.money],
    none: [Q.who, cleanedGroup("__person__"), MONEY.spent, TOPIC.collectFirst],
  },
  // «المبالغ اللي لسا ما جاتني»: المستحق بمعنى ما لم يصلني بعد.
  {
    id: 38,
    all: [union(TOPIC.notPaidYet, NOT_PAID_MARK), union(Q.howMuch, Q.what, MONEY.money, MONEY.received)],
    none: [cleanedGroup("__i_owe__")],
  },
  // «شو اللي علي كل شهر بثبات؟»: ما عليّ شهرياً.
  { id: 49, all: [cleanedGroup("علي"), EVERY, MONTH_WORDS] },
  {
    id: 45,
    all: [IOWE, union(Q.who, Q.howMuch)],
    none: [
      cleanedGroup("دفعت|دفعنا"),
      TOPIC.schedule,
      TOPIC.overdue,
      TOPIC.covers,
      TOPIC.fixedMonthly,
      TOPIC.writtenOff,
      cleanedGroup("__owe_customer__"),
    ],
  },

  /* المنتجات */
  {
    id: 66,
    all: [TOPIC.component, TOPIC.cost, Q.moreLess],
  },
  {
    id: 66,
    all: [
      union(TOPIC.expensive, Q.moreLess),
      union(TOPIC.component, cleanedGroup("__component__")),
      cleanedGroup("__product__"),
    ],
  },
  // «في كيكة شو أكبر تكلفة؟»: التكلفة مع المنتج.
  {
    id: 66,
    all: [
      union(TOPIC.expensive, Q.moreLess, TOPIC.cost),
      union(TOPIC.component, cleanedGroup("__component__")),
      cleanedGroup("__product__"),
    ],
  },
];
