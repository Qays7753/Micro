p = "src/domain/ask/understanding/questionRules.ts"
s = open(p, encoding="utf-8").read()
failed = []
def rep(old, new):
    global s
    if old in s:
        s = s.replace(old, new, 1)
    else:
        failed.append(old[:70])
def after(line, text):
    rep(line, line + "\n" + text)

after('  { id: 6, all: [Q.where, union(TOPIC.categories, MONEY.money, GONE)] },',
'''  // «وين صار المصاري اللي جت»: المال الذي ذهب مكانه، لا مصدره.
  { id: 6, all: [Q.where, MONEY.money, cleanedGroup("صار|صارت")], none: [TOPIC.sources] },''')
rep('  { id: 20, all: [union(TOPIC.sell, MONEY.sold), union(TOPIC.loss, Q.enough)], none: [MONTH_MARK] },',
    '  { id: 20, all: [union(TOPIC.sell, MONEY.sold), union(TOPIC.loss, Q.enough)], none: [MONTH_MARK, cleanedGroup("__percent__")] },')
rep('  { id: 30, all: [union(Q.moreLess, TOPIC.categories), MONEY.spent], none: [TOPIC.increased] },',
    '  // «شو مصاريف التنقل» سؤال عن نوع واحد (س33)؛ س30 يطلب صيغة «أكثر».\n  { id: 30, all: [Q.moreLess, union(TOPIC.categories, MONEY.spent)], none: [TOPIC.increased] },')
after('  { id: 36, all: [union(MONEY.paid, TOPIC.fromMyPocket, OPS.deposit), MONEY.personal] },',
'''  // «كم من مالي الخاص دخل مصاريف المشروع»: من المال الخاص إلى مصروف، لا من المصروف الشخصي من المشروع (س75).
  {
    id: 36,
    all: [
      union(MONEY.paid, MONEY.received, MONEY.spent, TOPIC.fromMyPocket, OPS.deposit),
      MONEY.personal,
      union(MONEY.spent, TOPIC.categories),
    ],
    none: [cleanedGroup("__from_project__")],
  }''')
rep('  { id: 41, all: [WHO, TOPIC.overdue], none: [PAYMENT_WORDS] },',
    '  { id: 41, all: [WHO, TOPIC.overdue], none: [PAYMENT_WORDS, cleanedGroup("__not_ordered__")] },')
rep('  { id: 41, all: [WHO, NOT_PAID_MARK, union(TOPIC.onTime, TOPIC.overdue)], none: [TOPIC.collectFirst, PAYMENT_WORDS] },',
    '  { id: 41, all: [WHO, NOT_PAID_MARK, union(TOPIC.onTime, TOPIC.overdue)], none: [TOPIC.collectFirst, PAYMENT_WORDS, cleanedGroup("__not_ordered__")] },')
rep('  { id: 41, all: [WHO, TOPIC.overdue, OPS.customer], none: [PAYMENT_WORDS] },',
    '  { id: 41, all: [WHO, TOPIC.overdue, OPS.customer], none: [PAYMENT_WORDS, cleanedGroup("__not_ordered__")] },')
rep('  { id: 47, all: [NOT_PAID_MARK, union(TOPIC.schedule, MONEY.paid)], none: [Q.who, OPS.customer] },',
    '  { id: 47, all: [NOT_PAID_MARK, union(TOPIC.schedule, MONEY.paid)], none: [Q.who, OPS.customer, TOPIC.profit] },')
after('  { id: 50, all: [MONEY.paid, DIENS], none: [TOPIC.writtenOff] },',
    '  // «المسددات»: اسم المسدد وحده.\n  { id: 50, all: [cleanedGroup("مسددات")], none: [TOPIC.writtenOff] },')
rep('  { id: 53, all: [OPS.order, cleanedGroup("__not_yet__")], none: [TOPIC.value] },',
    '  { id: 53, all: [OPS.order, cleanedGroup("__not_yet__")], none: [TOPIC.value, MONEY.paid, PAYMENT_WORDS] },')
after('  { id: 57, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS), TOPIC.value] },',
'''  // «قديش الطلبات المستقبلية»: قيمة القادم بصيغة «كم».
  { id: 57, all: [OPS.order, union(TOPIC.upcoming, TOMORROW_WORDS), Q.howMuch], none: [TOPIC.value, MONEY.paid] },
  // «شو اللي مسجل عالاسبوع الجاي»: المسجل للقادم طلبات، والدفعات لها قاعدة أخص (س91).
  {
    id: 53,
    all: [union(OPS.order, cleanedGroup("مسجل|مسجله|مسجلة")), union(NEXT, WEEK_MARK, TOPIC.upcoming)],
    none: [PAYMENT_WORDS, MONEY.paid, TOPIC.value, Q.howMuch, OPS.customer],
  }''')
rep('    none: [NOT_DELIVERED_MARK],\n  },', '    none: [NOT_DELIVERED_MARK, cleanedGroup("__not_yet__")],\n  },')
rep('  { id: 62, all: [TOPIC.products, TOPIC.profit, Q.moreLess] },',
    '  { id: 62, all: [TOPIC.products, TOPIC.profit, Q.moreLess], none: [cleanedGroup("__two_more_less__")] },')
rep('    none: [TOPIC.lowMargin, TOPIC.profit, cleanedGroup("__not_profit__"), cleanedGroup("__not_out__")],',
    '    none: [TOPIC.lowMargin, TOPIC.profit, TOPIC.loss, cleanedGroup("__not_profit__"), cleanedGroup("__not_out__")],')
after('  { id: 90, all: [cleanedGroup("__component__"), TOPIC.component] },',
    '  { id: 90, all: [cleanedGroup("__component__"), TOPIC.products] },')
after('  { id: 79, all: [TOPIC.sources, NET] },',
    '  { id: 79, all: [union(PROJECT, NET, MONEY.money), TOPIC.sources, union(Q.howMuch, Q.what, MONEY.balance, Q.where)], none: [cleanedGroup("صار|صارت")] },')
after('  { id: 92, all: [TOPIC.lastOperation, Q.where] },',
'''  // «اخر تسجيل عندي»، «اخر عملية بالسجل»، «آخر حركة بالحساب»: الآخر مع الرصيد أو السجل أو الحساب.
  {
    id: 92,
    all: [TOPIC.lastOperation, union(MONEY.balance, MONEY.account, cleanedGroup("سجل|السجل|حساب|الحساب"))],
    none: [Q.howMuch, cleanedGroup("__not_recorded__")],
  }''')
rep('  { id: 92, all: [TOPIC.lastOperation, Q.what], none: [Q.howMuch, cleanedGroup("__not_recorded__")] },',
    '  // «آخر شي سجلته»: «شي» أداة سؤال هنا.\n  { id: 92, all: [TOPIC.lastOperation, union(Q.what, cleanedGroup("شي|اشي"))], none: [Q.howMuch, cleanedGroup("__not_recorded__"), TOPIC.dataGaps, TOPIC.difference] },')
after('  { id: 84, all: [TOPIC.dataGaps] },',
'''  // «شو اللي ناقص من تسجيل»: الناقص في التسجيل نقص بيانات، لا آخر عملية.
  { id: 84, all: [union(TOPIC.dataGaps, cleanedGroup("ناقص|نواقص")), union(TOPIC.lastOperation, cleanedGroup("تسجيل|بيانات|البيانات"))] },''')
after('  { id: 81, all: [TOPIC.priority, TODAY_WORDS] },',
    '  // «شو المطلوب مني اليوم»: المطلوب بمعنى الأهم.\n  { id: 81, all: [union(TOPIC.priority, cleanedGroup("المطلوب|الواجب|المفروض")), union(TODAY_WORDS, Q.what)], none: [cleanedGroup("__i_owe__"), OPS.customer] },')
after('  { id: 89, all: [OPS.customer, union(Q.howMuch, Q.what), MONTH_MARK], none: [TOPIC.repeated] },',
'''  // «كم واحد اشترى مني اول مرة هالشهر»: الزبون الجديد بلا كلمة «زبون».
  {
    id: 89,
    all: [union(MONEY.bought, OPS.customer, cleanedGroup("واحد|حدا")), cleanedGroup("اول|جديد|مره|مرة|مرات"), union(MONTH_MARK, Q.howMuch, Q.what)],
    none: [TOPIC.repeated],
  }''')
after('  { id: 70, all: [union(OPS.customer, Q.who), union(MONEY.bought, OPS.order), Q.moreLess] },',
    '  // «اي زبون بياخد مني كتير»: كثرة الشراء بلا صيغة مقارنة.\n  { id: 70, all: [OPS.customer, MONEY.bought, A_LOT], none: [Q.howMuch] },')
after('  { id: 87, all: [union(MONEY.sold, TOPIC.sells), cleanedGroup("__product__")] },',
'''  // «قديش طلعت الكنافة»: مبيعات المنتج بفعل الاتجاه أو بصيغة «كم» وحدها.
  {
    id: 87,
    all: [cleanedGroup("__product__"), union(Q.upDown, Q.howMuch)],
    none: [cleanedGroup("__percent__"), TOPIC.profit, TOPIC.cost, TOPIC.price, cleanedGroup("__component__")],
  }''')
after('  { id: 91, all: [MONEY.spent, NEXT, TOPIC.schedule] },',
'''  // «شو الدفعات اللي مسجلة عالشهر الجاي»: الدفعات أو المصروف المسجل للقادم.
  {
    id: 91,
    all: [union(PAYMENT_WORDS, TOPIC.schedule, MONEY.paid, MONEY.spent), cleanedGroup("مسجل|مسجله|مسجلة"), NEXT],
    none: [cleanedGroup("__i_owe__")],
  }''')
open(p, "w", encoding="utf-8").write(s)
print("FAILED:", failed)
