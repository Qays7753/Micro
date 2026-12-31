/**
 * معجم الفهم (2): كلمات الأسئلة الـ92 وموضوعاتها — ربح، مبيعات، مصاريف، مستحقات،
 * التزامات، طلبات، منتجات، زبائن، مالك، وضع. وفيها أسماء أنواع المصروف.
 */
import { cleanedGroup } from "./lexiconWords.js";

/** الربح والخسارة والرصيد. */
export const TOPIC = {
  profit: cleanedGroup("ربح|ربحان|طلعلي|كسبت|ربحي|ارباح|مربح|يربح|بربح|بربحني|ربحت|اربح|اخسر|اكسب"),
  loss: cleanedGroup("خسران|خسرت|بالناقص|خساره|بخسر|خسر|خسائر|اخسر"),
  negative: cleanedGroup("سالب|بالسالب|تحت الصفر|بالناقص"),
  reconcile: cleanedGroup("مطابقه|مطابقة|عديت|عد|عددت|عديتها|طابقت|مطابق"),
  difference: cleanedGroup("فرق|ناقص|زياده|فائض|نقص"),
  moves: cleanedGroup("حركات|حركه|عمليات|عملية"),
  keptOfTen: cleanedGroup("بطلعلي|يبقي|يبقى|يضل|بضل|يضللي|بضللي"),
  impact: cleanedGroup("اثر|اثرت|التاثير|تاثير|مؤثر"),
  breakeven: cleanedGroup("تعادل|تغطي|تغطيه"),
  byDay: cleanedGroup("يوم|يومي|يوميا|نهار|نهاري|يوميات"),
  bigPurchase: cleanedGroup("مشتريات|جهاز|عدات|معدات|فرن|خلاط|اجهزه|الات|ماكينه"),

  /** المبيعات والطلبات. */
  sells: cleanedGroup("نباع|بيتبع|مبيع|بيبيع|ببيع|بتباع|تتباع|بيروح|مبيعات"),
  unit: cleanedGroup("وحد|وحده|وحدات|علبه|علب|قطعه|دانه|حبه|كيلو|غرام|صندوق|كرتونه|عبوه|كيس|غلاف"),
  delivered: cleanedGroup("سلمت|تسليم|سلم|مسلم|سلمنا|استلم|استلام"),
  notDelivered: cleanedGroup("بانتظار التسليم"),
  // الجذر المجرد «رجع» لا يدخل: «رجعلي» زبون عاد، و«رجعت» أنا رجعت.
  returned: cleanedGroup("مرتجع|مرتجعات|رجعت|رجعو|رجعوا|رجعها|رجعهم|رجعتها|رجعتهم|راجع"),
  cancelled: cleanedGroup("الغي|الغاء|ملغي|ملغاه|الغيت|كانسل|انلغي|انلغت|انلغوا"),
  lowMargin: cleanedGroup("منخفض|قليل|بخسرني"),
  overdue: cleanedGroup("متاخر|متأخر|تاخر|مطول|طال|تعديت|فات|ورا"),
  onTime: cleanedGroup("نسبه|بالموعد|بوقتها|موعد"),
  upcoming: cleanedGroup("قادم|قادمه|جاي|جايه|جايا|جايين|القادمه|الجايا|جاين"),
  late: cleanedGroup("متاخر|متاخره|ورا"),
  agenda: cleanedGroup("شغل|جدول|اعمال|مشاغل"),
  value: cleanedGroup("قيمه|قيمة|قيمتها|قيمتهم|قيم|تساوي|بسوي|بسوى|بكم"),
  average: cleanedGroup("متوسط|معدل|متوسطه|بكم"),

  /** المصاريف. */
  categories: cleanedGroup("انواع|نوع|تصنيف|بند|بنود"),
  increased: cleanedGroup("زاد|زادت|ارتفع|ارتفعت|زيد|زيادة"),
  delivery: cleanedGroup("توصيل|توصيلات|اوصل|اوصلت|ديليفري"),
  fromMyPocket: cleanedGroup("حاطط|دخلت من|دفعت للمشروع|وضعت"),
  ads: cleanedGroup("اعلان|اعلانات|فيسبوك|انستا|انستغرام|تمويل|ترويج|ممول"),
  result: cleanedGroup("نتيجه|نتيجة|نتايج|جاب|جابت|استفدت|فاد|استفاد|فعاليه"),

  /** المستحقات عليّ ولِ. */
  dueToMe: cleanedGroup("مستحقات|مستحق|مستحقه|عليه|عليهم|عليها|ذمم"),
  outsideMe: cleanedGroup("برا|خارج"),
  collectFirst: cleanedGroup("ابدا|ابدأ|نبدأ|بالاول|الاول|اول|من الاول|البدايه|من مين"),
  remained: cleanedGroup("ضايل|متبقي|باقي|بقي|المتبقي|ضل"),
  writtenOff: cleanedGroup("شطب|شطبته|مشطوب|شطبت|راح"),
  refund: cleanedGroup("ارجع|رد|استرجاع|يرد"),
  iOwe: cleanedGroup("عليا|علي|عليهم|مديون|مديونيه|مطلوب"),
  notPaidYet: cleanedGroup("لسا|بانتظار الدفع|ما دفع|ما دفعوا"),
  fixedMonthly: cleanedGroup("ثابت|ثابته|كل شهر|شهري|شهرية|دائم"),
  covers: cleanedGroup("يكفي|بكفي|كفايه|تغطي|بغطي|يكفوا|بكفوا|كافي|بكفين"),
  schedule: cleanedGroup("دفعه|دفعات|قسط|اقساط|موعد|مواعيد|بدفع"),

  /** المنتجات والمكوّنات. */
  products: cleanedGroup("منتج|منتجات|منتوج|منتوجات|اشي|اصناف|صنف|سلع|بضاعه"),
  expensive: cleanedGroup("اغلى|غالي|غاليه"),
  component: cleanedGroup(
    "مكون|مكونات|مكوّن|يدخل|داخل|بيدخل|استخدم|بستعمل|يستخدم|بستخدم|تستخدم|يستعمل|بستعمل",
  ),
  cost: cleanedGroup("تكلفه|تكلفتها|تكلفت|كلفت|كلفتها|تكاليف|كلفة|كلف|كلفني"),
  price: cleanedGroup("سعر|اسعار|بسعر|سعره"),
  sell: cleanedGroup("ابيع|نبع|البيع|نبيع|تبيع|بيعه"),

  /** الزبائن والمورد والمالك. */
  supplierTopic: cleanedGroup("مورد|موردين|موردي|موردك"),
  newCustomers: cleanedGroup("جديد|جديد|جدد|جداد"),
  repeated: cleanedGroup("كرر|كرروا|رجعلي|رجعولي|رجعوا|رجعو|رجعوها|رجعولي"),
  stoppedBuying: cleanedGroup("بطلوا|توقفوا|بطل|توقف"),
  netWorth: cleanedGroup("بسوى|بسوى|قيمة المشروع|قيمه المشروع|صافي"),
  sources: cleanedGroup("مصادر|مصدر|من وين|اجت|جا"),

  /** الوضع العام. */
  situation: cleanedGroup("وضع|وضعي|الوضع|احوالي|الحال|اموري|الامور|شلون"),
  priority: cleanedGroup("اهم|الاهم|اولويه|اولويات|اعمل|اسوي|ابدأ|ابدا"),
  attention: cleanedGroup("انتبه|انتباه|تنبيه|تنبيهات|انتبهله|راقب|متابعه|يتطلب|تتطلب"),
  summary: cleanedGroup("لخص|ملخص|لخصلي|تلخيص|خلاصه|خلاصة"),
  dataGaps: cleanedGroup("ناقصني|بيانات|مكتمله|ناقصه|ناقصة|نسيت|نواقص"),
  lastOperation: cleanedGroup("سجلت|سجلته|سجلتها|سجله|سجل|اخر"),
} as const;

/** أنواع المصروف في مايكرو بكلمات العامية — المواصفة §3 وجمل الاختبار. */
export const CATEGORIES: ReadonlyArray<{ category: string; words: ReadonlySet<string> }> = [
  { category: "utilities", words: cleanedGroup("كهربا|كهرباء|مي|ماء|مياه|فاتوره|فواتير") },
  { category: "materials_packaging", words: cleanedGroup("طحين|سكر|زبدة|كرتون|علب|اكياس|بضاعه|مواد") },
  { category: "transport", words: cleanedGroup("بنزين|مواصلات|تكسي|سولار|وقود") },
  { category: "wages", words: cleanedGroup("راتب|رواتب|عامل|عامل|موظف|اجره|يوميه|يومية") },
  { category: "subscriptions", words: cleanedGroup("اشتراك|اشتراكات|نت|انترنت|تطبيق") },
  { category: "ads", words: cleanedGroup("اعلان|اعلانات|فيسبوك|انستا|تمويل|ترويج") },
  { category: "gas", words: cleanedGroup("غاز") },
  { category: "rent", words: cleanedGroup("ايجار|ايجارات") },
  { category: "equipment", words: cleanedGroup("خلاط|فرن|معدات|جهاز|اجهزه|الات|ماكينه") },
  { category: "tools", words: cleanedGroup("عدة|عده|ادوات|أدوات") },
];
