p = "src/domain/ask/understanding/questionRules.ts"
s = open(p, encoding="utf-8").read()
failed = []
def after(line, text):
    rep(line, line + "\n" + text)
def rep(old, new):
    global s
    if old in s:
        s = s.replace(old, new, 1)
    else:
        failed.append(old[:70])
rep('''    all: [union(OPS.collected, cleanedGroup("ديون|حصيله|الحصيلات|المحصله")), union(Q.howMuch, Q.what, MONTH_MARK)],
    none: [MONEY.paid, OPS.customer, cleanedGroup("__i_owe__")],''',
'''    all: [union(OPS.collected, cleanedGroup("ديون|حصيله|الحصيلات|المحصله")), union(Q.howMuch, Q.what, MONTH_MARK)],
    none: [MONEY.paid, Q.who, cleanedGroup("__i_owe__")],''')
rep('''    none: [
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
    ],''','''    none: [
      Q.who,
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
    ],''')
rep("const WHO = ", '''/** كلمات الجدولة التي ليست مستحقاً لي: «المستحق» في المجموعتين، فلا يحجب سؤال المستحقات. */
const SCHEDULE_ONLY = new Set([...TOPIC.schedule].filter(word => !TOPIC.dueToMe.has(word)));
const WHO = ''')
after('  { id: 63, all: [union(TOPIC.products, TOPIC.sells), TOPIC.profit, cleanedGroup("__two_more_less__")] },', '''  // «شو المنتجات اللي مبيعاتها كتير وربحها ناقص»: كثير البيع مع الربح القليل، أو مع ربح منفي.
  { id: 63, all: [union(TOPIC.products, TOPIC.sells, MONEY.sold), A_LOT, union(TOPIC.lowMargin, TOPIC.loss, TOPIC.difference)] },
  { id: 63, all: [union(TOPIC.sells, MONEY.sold), A_LOT, union(cleanedGroup("__not_profit__"), cleanedGroup("__not_out__"))] },''')
after('  { id: 66, all: [union(TOPIC.expensive, Q.moreLess, TOPIC.cost), union(TOPIC.component, cleanedGroup("__component__")), cleanedGroup("__product__")] },',
'''  // «في كيكة شو اكبر تكلفة؟»: أكبر تكلفة في المنتج بلا ذكر مكوّن.
  { id: 66, all: [union(TOPIC.expensive, Q.moreLess), TOPIC.cost, cleanedGroup("__product__")], none: [cleanedGroup("__percent__"), cleanedGroup("__i_owe__")] },''')
open(p, "w", encoding="utf-8").write(s)
print("FAILED:", failed)
