/**
 * جمل أمر «اسأل مايكرو» النسخة الثالثة (2/1/2027) — الجزء ب: فهم مايكرو نفسه بلا ذكاء.
 * كل سطر: الجملة بخطاب أردني طبيعي، ثم خلاصة الفهم الصحيحة. البند 6 (المال الداخل):
 * «أخذت 10 من زبونة» و«أخذت من الزبونة عشرة عربون» ليستا مصروفاً؛ «استلمت عربون 10» دفعة
 * مقدمة لطلب لا تحصيل دين؛ ومع سعر الطلب يبقى السعر سعراً والعربون مدفوعاً.
 */
export const V3_MONEY_IN: readonly (readonly [string, string])[] = [
  ["أخذت 10 من زبونة", 'واثق | record | {"type":"collect","amountFils":10000,"missing":["person","box"]}'],
  [
    "أخذت من الزبونة عشرة عربون",
    'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}',
  ],
  ["استلمت عربون 10", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  ["أخذت من الزبون 10", 'واثق | record | {"type":"collect","amountFils":10000,"missing":["person","box"]}'],
  ["أخذت من عميل 10 عربون", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  ["أخذت 10 من زباين عربون", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  [
    "استلمت عربون 10 من الزبونة",
    'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}',
  ],
  ["استلمت العربون 10", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  ["أخذت عربون 10", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  [
    "أخذت 10 عربون من الزبونة",
    'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}',
  ],
  ["قبضت عربون 10", 'واثق | record | {"type":"order","paidFils":10000,"missing":["amount","date"]}'],
  [
    "اخذت من سامر عربون 50",
    'واثق | record | {"type":"order","paidFils":50000,"personName":"سامر","missing":["amount","date"]}',
  ],
  [
    "رنا اخذت كيكة ب 20 وعطتني خمسة عربون",
    'غير واثق | record | choice which_person | {"type":"sale","amountFils":20000,"paidFils":5000,"personName":"رنا","itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت لرنا كيكة ب 20 واخذت عربون 5",
    'غير واثق | record | choice which_person | {"type":"sale","amountFils":20000,"paidFils":5000,"personName":"رنا","itemName":"كيكة","missing":["box"]}',
  ],
  [
    "كيكة ب 20 وعطتني خمسة عربون",
    'واثق | record | {"type":"order","amountFils":20000,"paidFils":5000,"itemName":"كيكة","missing":["date"]}',
  ],
  [
    "رنا اخذت كيكة وعطتني خمسة عربون",
    'غير واثق | record | choice which_person | {"type":"sale","paidFils":5000,"personName":"رنا","itemName":"كيكة","missing":["amount","box"]}',
  ],
  [
    "أخذت 10 من الزبونة كاش",
    'واثق | record | {"type":"collect","amountFils":10000,"box":"cash","missing":["person"]}',
  ],
  [
    "أخذت من الزبونة 10 واخذت من سامر 5",
    'واثق | record | {"type":"collect","amountFils":10000,"missing":["person","box"]} | {"type":"collect","amountFils":5000,"personName":"سامر","missing":["box"]}',
  ],
  [
    "أخذت 10 من رنا",
    'غير واثق | record | choice which_person | {"type":"collect","amountFils":10000,"personName":"رنا","missing":["box"]}',
  ],
  ["جتني 10 من زبونة", 'واثق | record | {"type":"collect","amountFils":10000,"missing":["person","box"]}'],
];

/** ما لا يتغير بالقاعدة: السحب والشراء والبيع والسؤال تبقى كما هي، والجمل المتفق عليها سابقاً كما اتفق. */
export const V3_MONEY_IN_NEAR: readonly (readonly [string, string])[] = [
  ["أخذت من المشروع 40", 'واثق | record | {"type":"withdrawal","amountFils":40000,"missing":["box"]}'],
  ["اخذت مصروف البيت 50 من الكاش", 'واثق | record | {"type":"withdrawal","amountFils":50000,"box":"cash"}'],
  ["أخذت من الصندوق 10", 'واثق | record | {"type":"withdrawal","amountFils":10000,"missing":["box"]}'],
  [
    "اخذت بضاعة ب 100 من المورد ولسا ما دفعت",
    'واثق | record | {"type":"credit_purchase","amountFils":100000,"paidFils":0,"category":"materials_packaging","missing":["person"],"guessed":["category"]}',
  ],
  ["اخذت راتبي 300", 'واثق | record | {"type":"withdrawal","amountFils":300000,"missing":["box"]}'],
  ["اخذت قرض 1000", "واثق | question | tax_or_loan"],
  [
    "رنا الحسن اخذت كنافة ب 9 كاش",
    'واثق | record | {"type":"sale","amountFils":9000,"personName":"رنا الحسن","itemName":"الكنافة","box":"cash"}',
  ],
  [
    "سلمى اخذت علبة بقلاوة ب 20 مدفوع كاش",
    'واثق | record | {"type":"sale","amountFils":20000,"personName":"سلمى","itemName":"علبة البقلاوة","box":"cash"}',
  ],
  [
    "بعت كيكة ب 5 واخذت منه 2",
    'غير واثق | record | unread منه,2 | {"type":"sale","amountFils":5000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت ب 30 ودفعت كهربا 20 واخذت من سامر 10",
    'واثق | record | {"type":"sale","amountFils":30000,"missing":["box"]} | {"type":"expense","amountFils":20000,"category":"utilities","missing":["box"]} | {"type":"collect","amountFils":10000,"personName":"سامر","missing":["box"]}',
  ],
  [
    "قبضت 50 عربون من سامر",
    'غير واثق | record | choice collect_or_sale | {"type":"collect","amountFils":50000,"personName":"سامر","missing":["box"]}',
  ],
  [
    "سامر عطاني 50 عربون كيكة",
    'واثق | record | {"type":"order","paidFils":50000,"personName":"سامر","itemName":"كيكة","missing":["amount","date"]}',
  ],
  ["استلمت حصيلة 10", 'واثق | record | {"type":"collect","amountFils":10000,"missing":["person","box"]}'],
  [
    "سامر دفعلي 15",
    'غير واثق | record | choice collect_or_sale | {"type":"collect","amountFils":15000,"personName":"سامر","missing":["box"]}',
  ],
  [
    "بعت ابو محمد ب 50 دفعلي 30 كاش",
    'واثق | record | {"type":"sale","amountFils":50000,"paidFils":30000,"personName":"أبو محمد","box":"cash"}',
  ],
  [
    "بعت لسامر كيكة ب 15 ودفعلي 10 والباقي بعدين",
    'واثق | record | {"type":"sale","amountFils":15000,"paidFils":10000,"personName":"سامر","itemName":"كيكة","missing":["box"]}',
  ],
  [
    "اخذت كيكة ب 20 عربون 5",
    'واثق | record | {"type":"credit_purchase","amountFils":20000,"paidFils":5000,"itemName":"كيكة","missing":["category","person","box"]}',
  ],
];

/**
 * البند 7 (الأفعال ذات الصفحة): «سلّمت طلب سلمى» و«شطبت دين سلمى» و«الطلبية انلغت» تفتح صفحتها
 * ولا تُجاب كأسئلة ولا تُسجّل؛ والشخص المسمّى يُحدد معها. والمرتجع بزون أو اسم كذلك.
 */
export const V3_PAGE_ACTS: readonly (readonly [string, string])[] = [
  ["سلّمت طلب سلمى", 'واثق | page | {"personName":"سلمى"} | deliver_order'],
  ["شطبت دين سلمى", 'واثق | page | {"personName":"سلمى"} | write_off'],
  ["الطلبية انلغت", "واثق | page | cancel_order"],
  ["سلمت الطلب", "واثق | page | deliver_order"],
  ["تم تسليم الطلبية", "واثق | page | deliver_order"],
  ["شطبنا دين أبو علي", 'واثق | page | {"personName":"أبو علي"} | write_off'],
  ["تنازل سامر عن الدين", 'واثق | page | {"personName":"سامر"} | write_off'],
  ["كنسلت الطلب", "واثق | page | cancel_order"],
  ["رجّعت زبونة صينية", "واثق | page | return"],
  ["مرتجع من سلمى", 'واثق | page | {"personName":"سلمى"} | return'],
  ["رجعت صينية", "واثق | page | return"],
  ["شطب دين رنا الحسن", 'واثق | page | {"personName":"رنا الحسن"} | write_off'],
  ["سلمت طلب رنا", 'واثق | page | {"personName":"رنا"} | deliver_order'],
  ["الطلب انلغى", "واثق | page | cancel_order"],
];

/** ما لا يتغير بالقاعدة: الأسئلة عن التسليم والإلغاء أسئلة، والأفعال الخطرة ذات النص المعتمد تبقى بنصها. */
export const V3_PAGE_ACTS_NEAR: readonly (readonly [string, string])[] = [
  ["كم طلب سلمته بالوقت هذا الشهر", "واثق | question | 58 | month 2027-01-01..2027-01-31"],
  ["شو الطلبات اللي المفروض سلمتها وما سلمتها", "واثق | question | 54"],
  ["سلمت سلمى 10", "غير واثق | unknown"],
  ["هل انلغت الطلبية", "واثق | question | 59"],
  ["الغي طلب سامر", "واثق | edit | cancel_order"],
  ["خصم 5 لرنا", "واثق | edit | discount"],
  ["رجعت لرنا 5", "واثق | edit | return"],
  [
    "رجعت لابو علي 30",
    'واثق | record | {"type":"pay_debt","amountFils":30000,"personName":"أبو علي","missing":["box"]}',
  ],
  [
    "قبضت 60 من طلب رنا",
    'غير واثق | record | choice which_person | {"type":"collect","amountFils":60000,"personName":"رنا","missing":["box"]}',
  ],
  [
    "رنا رجعتلي 15 كاش",
    'غير واثق | record | choice which_person | {"type":"collect","amountFils":15000,"personName":"رنا","box":"cash"}',
  ],
  ["رجع سامر الكيكة", "واثق | edit | return"],
  ["سامر رجعلي الكيكة واعطيته 15", "واثق | edit | return"],
  [
    "بعت كيكة لسلمى",
    'واثق | record | {"type":"sale","personName":"سلمى","itemName":"كيكة","missing":["amount","box"]}',
  ],
  ["رجعت عالبيت", "غير واثق | unknown"],
  ["استلمت الطلب", "واثق | question | 26"],
  ["مرتجع", "غير واثق | unknown"],
  ["قديش المرتجعات هذا الشهر", "واثق | question | 27 | month 2027-01-01..2027-01-31"],
  ["رجعت لسلمى", "واثق | edit | return"],
  ["امسح كل البيانات", "واثق | edit | delete_data"],
  ["تراجع", "واثق | edit | undo"],
];
