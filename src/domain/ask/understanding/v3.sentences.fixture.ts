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

/**
 * البند 8 (الأرقام): «تسعتعش» وعائلتها، و«الثلاثين» بـ«ال»، و«إلا ربع»، والمثنى «صينيتين».
 * الحساب اليدوي (بالدينار ثم بالفلس، دينار = 1000 فلس):
 * - تسعتعش = 19 د = 19000 فلس.
 * - الثلاثين = 30 د = 30000 فلس.
 * - خمسين إلا ربع = 50 − 0.25 = 49.750 د = 49750 فلس؛ وعشرين إلا ربع = 20 − 0.25 = 19.750 د = 19750 فلس.
 * - ليرتين إلا ربع = 2 د (الليرة = الدينار) − 0.25 = 1.750 د = 1750 فلس.
 * - صينيتين ب 30: الكمية 2 (2000 بالألف)، وسعر الواحدة 30 د؛ المجموع 60 د أو 30 د فيُسأل.
 * - بستى = 6 د = 6000 فلس؛ دينارين = نيرتين = 2 د = 2000 فلس؛ ثمانية وتسعين = 98 د = 98000 فلس.
 */
export const V3_NUMBERS: readonly (readonly [string, string])[] = [
  [
    "بعت كيكة بتسعتعش",
    'واثق | record | {"type":"sale","amountFils":19000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت كيكة بتسعطعش",
    'واثق | record | {"type":"sale","amountFils":19000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت كيكة بتسعتاش",
    'واثق | record | {"type":"sale","amountFils":19000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت كيكة بتسعة عشر",
    'واثق | record | {"type":"sale","amountFils":19000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "دفعت الثلاثين كهربا",
    'واثق | record | {"type":"expense","amountFils":30000,"category":"utilities","missing":["box"]}',
  ],
  [
    "دفعت ثلاثين كهربا",
    'واثق | record | {"type":"expense","amountFils":30000,"category":"utilities","missing":["box"]}',
  ],
  ["بعت بثلاثين", 'واثق | record | {"type":"sale","amountFils":30000,"missing":["box"]}'],
  [
    "صرفت خمسين إلا ربع غاز",
    'واثق | record | {"type":"expense","amountFils":49750,"category":"gas","missing":["box"]}',
  ],
  [
    "صرفت 50 إلا ربع غاز",
    'واثق | record | {"type":"expense","amountFils":49750,"category":"gas","missing":["box"]}',
  ],
  [
    "بعت كيكة بليرتين إلا ربع",
    'واثق | record | {"type":"sale","amountFils":1750,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت كيكة ب 2 إلا ربع",
    'واثق | record | {"type":"sale","amountFils":1750,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت صينيتين ب 30",
    'غير واثق | record | choice is_amount | {"type":"sale","amountFils":60000,"unitPriceFils":30000,"quantityMilli":2000,"missing":["box"]}',
  ],
  [
    "بعت كيكتين ب 30",
    'واثق | record | {"type":"sale","amountFils":30000,"quantityMilli":2000,"itemName":"كيكة","missing":["box"]}',
  ],
  ["بعت بستى", 'واثق | record | {"type":"sale","amountFils":6000,"missing":["box"]}'],
  [
    "بعت كيكة بدينارين",
    'واثق | record | {"type":"sale","amountFils":2000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "بعت كيكة بنيرتين",
    'واثق | record | {"type":"sale","amountFils":2000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "شحنت بثمانية وتسعين",
    'واثق | record | {"type":"expense","amountFils":98000,"missing":["category","box"]}',
  ],
  [
    "بعت كيكة بعشرين إلا ربع",
    'واثق | record | {"type":"sale","amountFils":19750,"itemName":"كيكة","missing":["box"]}',
  ],
];

/** ما لا يتغير بالقاعدة: الأرقام المكتوبة والمعروفة كما هي، والسؤال عن الكمية سؤال. */
export const V3_NUMBERS_NEAR: readonly (readonly [string, string])[] = [
  [
    "بعت كيكة بخمسة وعشرين",
    'واثق | record | {"type":"sale","amountFils":25000,"itemName":"كيكة","missing":["box"]}',
  ],
  [
    "صرفت خمسين غاز",
    'واثق | record | {"type":"expense","amountFils":50000,"category":"gas","missing":["box"]}',
  ],
  [
    "دفعت 20 دينار كهربا",
    'واثق | record | {"type":"expense","amountFils":20000,"category":"utilities","missing":["box"]}',
  ],
  [
    "بعت 3 كيكات ب 45",
    'غير واثق | record | choice is_amount | {"type":"sale","amountFils":135000,"unitPriceFils":45000,"quantityMilli":3000,"itemName":"كيكة","missing":["box"]}',
  ],
  ["الاثنين بتسعتعش", "غير واثق | unknown"],
  ["كم كيكة بعتت مبارح", 'واثق | question | 87 | day 2027-01-14..2027-01-14 | {"productId":"p-cake"}'],
];

/**
 * البند 9: «كم طلب تأخر علي» الطلبات المتأخرة (س54) لا ما عليّ؛ و«مين لازم أطالبه بالفلوس؟»
 * ممن عليه لي (س40، ومثله بلا «لازم» س39) لا مبيعات التعادل؛ و«حطيت من جيبتي 100 بالصندوق»
 * إيداع مبلغه 100 د = 100000 فلس ويُسأل كاش أم حساب (الصندوق عامة، كما اتفق لجملة 144).
 */
export const V3_LATE_DEMAND_DEPOSIT: readonly (readonly [string, string])[] = [
  ["كم طلب تأخر علي", "واثق | question | 54"],
  ["مين لازم أطالبه بالفلوس؟", "واثق | question | 40"],
  ["مين أطالبه بالفلوس؟", "واثق | question | 39"],
  ["مين أطالبه", "واثق | question | 39"],
  ["حطيت من جيبتي 100 بالصندوق", 'واثق | record | {"type":"deposit","amountFils":100000,"missing":["box"]}'],
  ["حطيت من جيبي 50 بالصندوق", 'واثق | record | {"type":"deposit","amountFils":50000,"missing":["box"]}'],
  ["كم طلب متأخر عندي", "واثق | question | 54"],
  ["شو الطلبات المتأخرة", "واثق | question | 54"],
  ["كم طلب تأخر علي هالشهر", "واثق | question | 54 | month 2027-01-01..2027-01-31"],
  ["مين لازم أطالبه؟", "واثق | question | 40"],
  ["مين أول واحد أطالبه", "غير واثق | question | 40 | unread أطالبه,1"],
  ["من أطالبه بالفلوس", "واثق | question | 39"],
];

/** ما لا يتغير بالقاعدة: ما عليّ سؤاله الخاص، والتعادل والمتأخرون بالدفع والسحب كما هي. */
export const V3_LATE_DEMAND_DEPOSIT_NEAR: readonly (readonly [string, string])[] = [
  ["ودعت من جيبي 20 بالصندوق", "غير واثق | unknown | unread ودعت"],
  ["من عليه مستحقات لي", "واثق | question | 39"],
  ["مين عليه لي", "واثق | question | 39"],
  ["كم المستحق علي", "واثق | question | 45"],
  ["مين علي مصاري", "واثق | question | 39"],
  ["كم مبيعات لازم أعمل لتغطي المصاريف", "واثق | question | 20"],
  ["مين بدفع متأخر", "واثق | question | 41"],
  ["حطيت 50 بالصندوق", 'واثق | record | {"type":"deposit","amountFils":50000,"missing":["box"]}'],
  ["أخذت من الصندوق 10", 'واثق | record | {"type":"withdrawal","amountFils":10000,"missing":["box"]}'],
  ["كم طلب سلمته بالوقت هذا الشهر", "واثق | question | 58 | month 2027-01-01..2027-01-31"],
  ["شو الطلبات اللي المفروض سلمتها وما سلمتها", "واثق | question | 54"],
  ["كم علي ولمين", "واثق | question | 45"],
];
