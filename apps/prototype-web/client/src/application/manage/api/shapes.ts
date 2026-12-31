/* ── M5.8 (نماذج العمليات P-60…P-68) ─────────────────────────────────── */

/* ر1 (27/12/2026): اتجاه الحركة (داخل/خارج/تحويل/خسارة) قيم عقد السلك
 * الحرفية من الخادم — اتحاد النوع الواحد في الطبقة المحايدة
 * (lib/activityDirection) خارج أسطح مانج الممسوحة بحارس النص الحرفي. */
import type { ActivityDirection } from "@/lib/activityDirection";
import type { ManageStringKey } from "../strings/index.js";

/** أرقام مسودة البيع (M5.8 — P-60/P-62): كل قيمة بنص الخادم الجاهز. */
export interface SaleDraftResponse {
  lines: Array<{
    unitCostFils: number | null;
    /** نص الحقل («18.000») — null عند التكلفة المجهولة. */
    unitCostText: string | null;
  }>;
  suggestedFinalFils: number | null;
  /** نص الحقل للسعر المقترح («53.000»). */
  suggestedFinalText: string | null;
  expectedProfitFils: number | null;
  /** نص التسمية («15.000 د»). */
  expectedProfitText: string | null;
  /** M5.9 (P-71 من P-60): المتبقي بعد التحصيل المرشَّح — null عند ≤ 0. */
  remainingAfterCollectFils: number | null;
  remainingAfterCollectText: string | null;
}

/** أرقام مسودة محرر المنتج (تدقيق ما بعد التنفيذ — R-23 V1): قراءة
 * بجسم؛ Σ المكوّنات الكاملة رقمًا ونص حقل جاهزين من الخادم. */
export interface ProductDraftResponse {
  unitCostFils: number | null;
  /** نص الحقل («18.000») — null عند التكلفة المجهولة. */
  unitCostText: string | null;
  /** م3 (أمر «المكونات المحفوظة»): الأرقام الحية للصفوف المربوطة —
   * الاسم وتكلفة الواحد وتكلفة الصف بنصها الجاهز، كلها من الخادم حصراً. */
  boundRows: Array<{
    savedComponentId: string;
    name: string;
    unitCostFils: number;
    rowCostFils: number;
    /* ت1 (تصحيحات مراجعة PR 501): نص تكلفة الواحد من الخادم نفسه —
     * المعروض في الصف من جواب الخادم حصراً. */
    unitCostText: string;
    rowCostText: string;
  }>;
}

/** اقتراحات اختيار البند (M5.8 — P-61). */
export interface LineSuggestionsResponse {
  products: Array<{
    productId: string;
    name: string;
    unitLabel: string | null;
    unitPriceFils: number;
    unitPriceText: string;
    usedCount: number;
  }>;
  descriptions: Array<{ description: string; usedCount: number }>;
  exactMatch: boolean;
}

/** الأسماء السابقة (تدقيق ما بعد التنفيذ — C-05/R-14): الأحدث استخدامًا. */
export interface NameSuggestionsResponse {
  names: string[];
}

/** سياق التحصيل (M5.8 — P-63): مجاميع الأسماء والخط المقفول. */
export interface CollectContextResponse {
  names: Array<{
    name: string;
    remainingFils: number;
    remainingText: string;
    /** M5.9 (P-71): عدد خطوط الاسم المفتوحة (السؤال على خط واحد فقط). */
    linesCount: number;
  }>;
  locked: {
    lineId: string;
    name: string | null;
    remainingFils: number;
    remainingText: string;
  } | null;
  /** ت2 (أمر المالك 28/12/2026 — live-trial-round1): السطور المفتوحة بلا
   *  اسم في الاتجاه نفسه — سطر لكل دين منفصل؛ وصفه عنوان طلبه أو تاريخه. */
  unnamedLines: Array<{
    lineId: string;
    description: string;
    remainingFils: number;
    remainingText: string;
  }>;
  /** M5.9 (P-71): المتبقي بعد التحصيل المرشَّح على الخط المقفول. */
  remainingAfterFils: number | null;
  remainingAfterText: string | null;
}

/** سياق التسليم (M5.9 — P-70): أرقام نافذة «تم التسليم» الخادمية. */
export interface DeliverContextResponse {
  collectFullFils: number | null;
  collectFullText: string | null;
  prepaymentsFils: number;
  prepaymentsText: string;
  defaultActualOn: string;
  latestPrepaymentOn: string | null;
  remainingAfterFils: number | null;
  remainingAfterText: string | null;
}

/** فترة §8 (C-06): أسبوع/شهر/سنة/منذ البداية. */
export type ManagePeriod = "week" | "month" | "year" | "since_start";

/**
 * M5.7 (قسمة السطح من reads.ts — كل ملف أسطح مانج تحت شريط المراجعة 400):
 * أشكال استجابات قراءات مانج-في₂ — الأنواع وحدها؛ الدوال في reads.ts
 * وكل الواردات القائمة تعمل عبر إعادة تصديرها هناك.
 */

/** رقم مالي من الخادم: الفلس الخام + النصان الجاهزان (T54/R-20/R-22). */
export interface Figure {
  fils: number;
  /** صيغة التقرير: ٣ منازل دائمًا («75.000 د»). */
  text: string;
  /** صيغة اللوحة و«مشروعي الآن»: صحيح بلا كسور («75 د»). */
  textDashboard: string;
}

/** رقم غير معروف (صندوق فعّال بافتتاح مجهول — §8): يُعرض بمفتاح
 *  l.unknown_balance من الكتالوج، لا بقيمة جزئية أبدًا. */
export interface UnknownFigure {
  fils: null;
  labelKey: "l.unknown_balance";
}

/** استجابة موديول القراءة الواحد — الشكل الحرفي من readModel.ts (M2.11+). */
export interface ManageFiguresResponse {
  period: { kind: ManagePeriod; from: string; to: string; label: string; labelText: string };
  boxes: Array<{
    id: string;
    kind: string;
    status: string;
    openingStatus: string;
    balanceFils: number | null;
    balanceLabelKey?: "l.unknown_balance";
    text?: string;
    textDashboard?: string;
  }>;
  totalBalance: Figure | UnknownFigure;
  receivables: Figure;
  payables: Figure;
  payablesPrepayments: Figure;
  whatYouHave: Figure | UnknownFigure;
  whatYouOwe: Figure;
  whatYouOweBreakdown: Array<{ kind: string; fils: number; text: string }>;
  sales: Figure;
  returnsAndDiscounts: Figure;
  netSales: Figure;
  netProfit: Figure;
  expenses: Figure;
  equipment: Figure;
  personalWithdrawals: Figure;
  ownerDeposits: Figure;
  /** §8 النسبة لكل 10 دنانير — شكل الدومين الحرفي من موديول القراءة: نسبة
   *  بنصها، أو خسارة (S-LOSS بدل الجملة)، أو مخفية (صافي مبيعات ≤ 0). */
  perTenRatio:
    | { kind: "ratio"; tenths: number; text: string }
    | { kind: "loss"; labelKey: "S-LOSS" }
    | { kind: "hidden"; labelKey: "c.withdrawals_only" };
  biggestExpense: { category: string; fils: number; text: string } | null;
  expensesByCategory: Array<{ category: string; fils: number; text: string }>;
  materialsAlert: boolean;
  unexplained: { fils: number; shown: boolean; text: string };
  netWorth: Figure | UnknownFigure;
  /** مصادر صافي القيمة (§8 — P-33): كل مصدر بفلسه الخام ونصه الجاهز
   *  (٣ منازل — تقرير). الافتتاح والمجموع null مع رصيد مجهول (§8.2)،
   *  وباقي المصادر معروفة لأن قيودها كلها محسوبة. */
  netWorthSources: {
    openingFils: number | null;
    openingText: string | null;
    ownerDepositsFils: number;
    ownerDepositsText: string;
    ownerWithdrawalsFils: number;
    ownerWithdrawalsText: string;
    netProfitSinceStartFils: number;
    netProfitSinceStartText: string;
    unexplainedFils: number;
    unexplainedText: string;
    totalFils: number | null;
    totalText: string | null;
  };
  overdueReceivables: Array<{
    lineId: string;
    counterpartyName: string | null;
    outstandingFils: number;
    originOn: string;
    text: string;
  }>;
  balanceLines: Array<{
    id: string;
    direction: string;
    kind: string;
    counterpartyName: string | null;
    originOn: string;
    outstandingFils: number;
    overdue: boolean;
    text: string;
    /** M5.8 (P-63): الطلب الذي فتح الخط — قفل «تحصيل على الصف». */
    saleId: string | null;
  }>;
  salesList: Array<{
    id: string;
    /** نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب القصير. */
    orderNo: number | null;
    /** نق1 (أمر manage-batch-a): الوقت والمدة بالدقائق (null بلا قيمة). */
    plannedTimeMinutes: number | null;
    plannedDurationMinutes: number | null;
    status: string;
    customerName: string | null;
    title: string | null;
    titleText: string;
    registeredOn: string;
    plannedDeliveryOn: string;
    deliveredOn: string | null;
    tracked: boolean;
    hiddenFromTracker: boolean;
    finalPriceFils: number | null;
    prepaymentFils: number;
    netSaleRevenueFils: number;
    expectedProfitFils: number | null;
    fullAmountFils: number | null;
    paid: { paidFils: number; ofFils: number | null };
  }>;
  openSales: Array<{
    id: string;
    status: string;
    customerName: string | null;
    title: string | null;
    titleText: string;
    plannedDeliveryOn: string;
    tracked: boolean;
    hiddenFromTracker: boolean;
    finalPriceFils: number | null;
    prepaymentFils: number;
    fullAmountFils: number | null;
  }>;
  topSellers: Array<{
    productId: string;
    name: string;
    valueFils: number;
    quantityText: string;
    unitLabel: string | null;
  }>;
  topProfit: Array<{ productId: string; name: string; profitFils: number; perUnitText: string }>;
  bars: Array<{ label: string; from: string; to: string; netProfitFils: number; incomplete: boolean }>;
  flags: { newUser: boolean; incompletePeriod: boolean; unknownBalance: boolean };
  /** M5.8 (C-02/C-03): «آخر صندوق استُخدم» — افتراضي حقل الصندوق في النماذج. */
  lastBoxKind: "cash" | "account" | null;
  /* ── أرقام اللوحة الجديدة (أمر المالك 27/12/2026 — ق5 ور3 إلى ر8): في
   * الخادم والأنواع فقط — لا بطاقات، فشاشاتها من مكتبة الواجهة. ── */
  /** ق5: مبيعات اليوم وأمس — بتعريف salesFils نفسه. */
  todaySalesFils: number;
  yesterdaySalesFils: number;
  /** ر5: مبيعات آخر 7 أيام (آخرها اليوم) والسبعة التي قبلها. */
  salesLast7Days: SalesDayFils[];
  salesPrevious7Days: SalesDayFils[];
  /** ر3: مقارنة بالفترة الماضية — null لـ«منذ البداية» ولمشروع بدأ بعد
   *  أول الفترة الماضية؛ النسبة فارغة حين السابق صفر أو سالب. */
  periodComparison: {
    netProfit: ComparedFigure;
    /** الدخل = صافي المبيعات. */
    income: ComparedFigure;
    /** الخرج = المصاريف. */
    expenses: ComparedFigure;
    sales: ComparedFigure;
    expensesByCategory: Array<{ category: string } & ComparedFigure>;
  } | null;
  /** ش1/ش2 (أمر المالك 31/12/2026 — سبب تغيّر الربح): جمل الشرح من الخادم
   *  بمفاتيحها ومعاملاتها الجاهزة (النتيجة، السبب الأكبر، العامل المعاكس)
   *  أو null؛ وعدد أيام الفترة السابقة التي قورنت. اختياريان: استجابة
   *  أقدم بلا الحقلين لا تكسر الصفحة (بلا قسم). */
  profitExplanation?: Array<{ key: ManageStringKey; params: Record<string, string> }> | null;
  profitExplanationDays?: number | null;
  /** ر4: الربح المتراكم يوماً بيوم — آخر نقطة تساوي صافي الربح المعروض. */
  cumulativeProfit: {
    current: CumulativeProfitPoint[];
    previous: CumulativeProfitPoint[] | null;
  };
  /** ر6: المصروف اليومي ومعدل الطلب (بلا طلبات: المعدل فارغ). */
  dailyFigures: {
    expense: { totalFils: number; days: number; perDayFils: number };
    orderAverage: { totalFils: number; count: number; averageFils: number | null };
  };
  /** ر7: عدد الطلبات لكل حالة قائمة — لكل المشروع بشرط ظهور التقويم. */
  standingOrders: {
    scheduled: number;
    overdue: number;
    deliveredUnpaid: number;
    completed: number;
  };
  /** ر8: أربع نسب مع بسطها ومقامها — المقام صفر: النسبة فارغة. */
  orderRatios: {
    delivery: CountRatio;
    onTime: CountRatio;
    payment: FilsRatio;
    collection: FilsRatio;
  };
}

/** ق5/ر5: مبيعات يوم واحد بالفلس. */
interface SalesDayFils {
  date: string;
  fils: number;
}

/** ر3: رقم مقارن — الحالي والسابق ونسبة التغير بالمئة ×100. */
interface ComparedFigure {
  currentFils: number;
  previousFils: number;
  changePercentCenti: number | null;
}

/** ر4: نقطة تراكمية — التاريخ وصافي الربح المتراكم حتى نهايته. */
interface CumulativeProfitPoint {
  date: string;
  netProfitFils: number;
}

/** ر8: نسبة بعددها — بسط ومقام ونسبة بالمئة ×100. */
interface CountRatio {
  numerator: number;
  denominator: number;
  ratioPercentCenti: number | null;
}

/** ر8: نسبة مالية — كالعددية لكن بالفلس. */
interface FilsRatio {
  numeratorFils: number;
  denominatorFils: number;
  ratioPercentCenti: number | null;
}

/** حالة المشروع (M5.2 — P-10/P-11): الاسم + الانقطاع المفتوح بأيامه. */
export interface ProjectStateResponse {
  projectId: string;
  name: string;
  openAbsence: {
    startedOn: string;
    endedOn: string;
    /** الأيام منذ آخر تسجيل — محسوبة في الخادم (نص العرض عند العميل). */
    daysSinceLastRecord: number;
  } | null;
}

/** سجل المطابقة (M4.5): صفوف §3.10 + علامة R-8 المستحقة. */
export interface ReconciliationLogResponse {
  due: boolean;
  reconciliations: Array<{
    id: string;
    performedOn: string;
    context: string;
    boxes: Array<{ boxId: string; kind: string; recordedFils: number; countedFils: number }>;
  }>;
}

/** صف C-09 (M5.2): حقول عرض الطلب + أرقام §8.2 الخام ونصا «المدفوع…»
 *  الجاهزان من الخادم بالصيغتين (F5 — قرار المالك AQ-1 على R-20). */
export interface SaleRow {
  id: string;
  status: string;
  customerName: string | null;
  /** ق2 (27/12/2026): العنوان الجاهز للعرض من الخادم — حقل واحد لا
   *  تركيب في الواجهة (العنوان أو «الكمية × أول منتج + عدد الباقي»). */
  title: string | null;
  titleText: string;
  firstLineDescription: string;
  /** ش2 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): رقم الطلب القصير
   *  (نق12) وأوصاف كل بنوده بترتيبها — للبحث المحلي في «طلباتي» بلا طلب. */
  orderNo: number | null;
  lineDescriptions: string[];
  plannedDeliveryOn: string;
  deliveredOn: string | null;
  tracked: boolean;
  hiddenFromTracker: boolean;
  paidFils: number;
  ofFils: number | null;
  /** F5: نصا المؤشر بصيغة التقرير (٣ منازل) — للقوائم خارج «مشروعي الآن». */
  paidTextReport: string;
  ofTextReport: string | null;
  /** F5: نصا المؤشر بصيغة اللوحة (مدوّرة) — لسطح «مشروعي الآن» وحده. */
  paidTextDashboard: string;
  ofTextDashboard: string | null;
  fullAmountFils: number | null;
}

/** تقويم «الطلبات» (أمر المنطق 22/12 — الجزء 2، مواصفة التقويم ج2):
 *  جواب GET /api/manage-v2/orders-calendar?from=…&to=… — لكل يوم في المدى
 *  العدد والنقطة وقائمته من البيانات نفسها، وoverdueTotal كل متأخرة في
 *  المشروع (لا اليوم ولا المدى). */
export interface OrdersCalendarResponse {
  from: string;
  to: string;
  overdueTotal: number;
  days: Array<{
    date: string;
    count: number;
    hasOverdue: boolean;
    orders: Array<{
      id: string;
      orderNo: number | null;
      /** نق1 (أمر manage-batch-a 28/12/2026): الوقت بالدقائق من منتصف
       *  الليل والمدة بالدقائق — null بلا قيمة. */
      time: number | null;
      durationMinutes: number | null;
      customerName: string | null;
      title: string | null;
      titleText: string;
      firstLineDescription: string;
      status: string;
    }>;
  }>;
}

/** موعد دفع (أمر المنطق 22/12 — الجزء 3، مواصفة المنطق §2.3): بيانات
 *  عادية تُعدَّل (R-17) — لا عملية ولا قيد (PS-2). */
export interface PaymentSchedule {
  scheduleId: string;
  name: string;
  amountFils: number;
  firstDueOn: string;
  repeat: "none" | "monthly";
  category: string;
  stoppedOn: string | null;
}

/** سطر «مواعيد الدفع» (§2.2): موعد أو دين مؤرَّخ — المجموعة تُحسب من
 *  التاريخ ولا تُخزَّن (§2.4). */
export interface PaymentDatesRow {
  source: "schedule" | "debt";
  name: string;
  dueOn: string;
  amountFils: number;
  amountText: string;
  bucket: "overdue" | "this_week" | "later_this_month" | "next_month";
  scheduleId?: string;
  repeat?: "none" | "monthly";
  category?: string;
  lineId?: string;
  kind?: string;
}

/** رأس صفحة المواعيد (§2.5): الرصيد و«عليك حتى» و«يبقى بعدها» — يُحسب
 *  في وحدة القراءة لا في الواجهة؛ صندوق مجهول يخفي الرصيد والباقي (L10). */
export interface PaymentDatesHeader {
  today: string;
  monthEnd: string;
  monthEndText: string;
  balanceFils: number | null;
  balanceText: string | null;
  dueUntilMonthEndFils: number;
  dueUntilMonthEndText: string;
  remainsAfterFils: number | null;
  remainsAfterText: string | null;
  negative: boolean;
  unknownBalance: boolean;
}

/** جواب GET /api/manage-v2/payment-dates. */
export interface PaymentDatesResponse {
  header: PaymentDatesHeader;
  rows: PaymentDatesRow[];
  /** §2.6: الموعد الشهري الذي فاتت منه عدة دفعات — سؤال واحد مجمّع. */
  overdueScheduleGroups: Array<{
    scheduleId: string;
    name: string;
    category: string;
    missedCount: number;
    missed: Array<{ dueOn: string; amountFils: number; amountText: string }>;
  }>;
  /** §2.7 «يحتاجك»: دفعات الموعد المفتوحة قبل موعدها بثلاثة أيام فأقل —
   *  والتي فات موعدها وبقيت مفتوحة تبقى؛ حتى تُدفع أو تُتخطى. */
  needsYou: PaymentDatesRow[];
  /** أمر «مواعيد الدفع» 30/12/2026 (د2): يوجد موعد نشط — يميّز «دفعت كل
   *  مواعيد هذا الشهر» عن «لا مواعيد دفع» (الحقل الواحد المسموح). */
  hasSchedules: boolean;
}

/** PS-11: «موعداً مفتوحاً مقترحاً» — دفعة مفتوحة بالتصنيف نفسه خلال
 *  10 أيام؛ خيار غير محدد في النموذج ولا إغلاق تلقائي. */
export interface ExpenseOccurrenceSuggestion {
  occurrence: {
    scheduleId: string;
    name: string;
    dueOn: string;
    amountFils: number;
    amountText: string;
  } | null;
}

/** «راجع فلوسك» (أمر 29/12/2026 — ر1): القراءة الواحدة التي تجمع ما هو
 *  مفتوح — بطاقة طلب فات موعده، وبطاقات الدفعات الفائتة (مفردة أو
 *  مجموعة أو دين مؤرَّخ فات)، والديون المفتوحة بعد انقطاع فقط؛ المبالغ
 *  ونصوصها من الخادم (R-23: لا حساب في الواجهة). */
export type ReviewMoneyPaymentCard =
  | {
      kind: "single";
      scheduleId: string;
      name: string;
      category: string;
      dueOn: string;
      amountFils: number;
      amountText: string;
    }
  | {
      kind: "group";
      scheduleId: string;
      name: string;
      category: string;
      missedCount: number;
      missed: Array<{ dueOn: string; amountFils: number; amountText: string }>;
      totalFils: number;
      totalText: string;
    }
  | {
      kind: "dated_debt";
      lineId: string;
      name: string;
      debtKind: string;
      dueOn: string;
      amountFils: number;
      amountText: string;
    };

export interface ReviewMoneyResponse {
  today: string;
  /** هوية المشروع — مفتاح تخزين جلسة إجابات هذه المراجعة (ر4). */
  projectId: string;
  /** آخر مطابقة محفوظة (ISO) — رأس «آخر مراجعة {التاريخ}»؛ null قبل أولها. */
  lastReviewOn: string | null;
  openAbsence: { startedOn: string; endedOn: string; daysSinceLastRecord: number } | null;
  overdueOrders: {
    shown: boolean;
    count: number;
    orders: Array<{
      saleId: string;
      customerName: string | null;
      titleText: string;
      firstLineDescription: string;
      plannedDeliveryOn: string;
      paidTextReport: string;
      ofTextReport: string | null;
      paidTextDashboard: string;
      ofTextDashboard: string | null;
    }>;
  };
  overduePayments: {
    shown: boolean;
    count: number;
    cards: ReviewMoneyPaymentCard[];
  };
  openDebts: {
    shown: boolean;
    count: number;
    debts: Array<{
      lineId: string;
      direction: "to_me" | "by_me";
      kind: string;
      counterpartyName: string | null;
      originOn: string;
      outstandingFils: number;
      outstandingText: string;
    }>;
  };
  /** الخطوة الأخيرة دائماً: العدّ صفحة /manage/reconcile القائمة؛
   *  الصناديق الفعالة لاختيار الصندوق في الإجابات وC-02 لآخر صندوق. */
  countCash: {
    shown: true;
    boxes: Array<{ kind: "cash" | "account" }>;
    lastBoxKind: "cash" | "account" | null;
  };
}

/** تفاصيل الطلب (M5.3 — P-21): الطلب وبنوده وتوصيله وسجله المالي. */
export interface SaleDetailsResponse {
  sale: {
    id: string;
    /** نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب القصير
     *  (null للقديم بلا رقم — لا يظهر). */
    orderNo: number | null;
    /** نق1 (أمر manage-batch-a): الوقت والمدة بالدقائق (null بلا قيمة). */
    plannedTimeMinutes: number | null;
    plannedDurationMinutes: number | null;
    status: string;
    customerName: string | null;
    /** ق2 (27/12/2026): العنوان الجاهز للعرض من الخادم والقيمة المخزنة للتحرير. */
    title: string | null;
    titleText: string;
    registeredOn: string;
    plannedDeliveryOn: string;
    deliveredOn: string | null;
    finalPriceFils: number | null;
    finalPriceText: string | null;
    tracked: boolean;
    hiddenFromTracker: boolean;
    note: string | null;
    prepaymentFils: number;
    expectedProfitFils: number | null;
    netSaleRevenueFils: number;
    fullAmountFils: number | null;
    paidFils: number;
    paidOfFils: number | null;
    customerRefundDueFils: number | null;
    customerRefundDueText: string | null;
    /** P-21 §4: «آخر تعديل» — بتاريخ عمّان من الخادم؛ null إذا لم يُعدّل قط. */
    lastEditOn: string | null;
    /** M5.8 (P-68 «المبلغ كاملاً»): السعر − الدفعات المقدمة (server-side). */
    prepaymentFullFils: number | null;
    prepaymentFullText: string | null;
    /** و3 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): الباقي على
     *  الزبون من الخادم — قبل التسليم السعر ناقص الدفعات المقدمة، وبعده
     *  المتبقي في خط دين الطلب المفتوح؛ null بلا سعر أو بلا باقي أو مع مبلغ
     *  راجع للزبون أو لطلب ملغى. */
    remainingFils: number | null;
    remainingText: string | null;
  };
  /** P-21 «الحالات»: صفوف السجل تعرض الصندوق مع صندوقين فقط (C-10). */
  boxesCount: number;
  lines: Array<{
    id: string;
    productId: string | null;
    description: string;
    quantityMilli: number;
    unitPriceFils: number | null;
    unitLabel: string | null;
    /** M5.8 (P-62): التكلفة اللقطة — null لمجهولة. */
    unitCostFils: number | null;
    /** M5.8 (P-62): مكونات البند (اللقطة إن عدّلت، وإلا مكونات المنتج). */
    components: Array<{ name: string; costFils: number }>;
  }>;
  deliveryCosts: Array<{
    operationId: string;
    amountFils: number;
    amountText: string;
    source: string;
    effectiveOn: string;
  }>;
  history: Array<{
    operationId: string;
    kind: string;
    effectiveOn: string;
    amountFils: number | null;
    amountText: string | null;
    status: string;
    corrected: boolean;
    boxKind: string | null;
    category: string | null;
  }>;
}

/** منتج (M5.3 — P-22/P-23): السطر والسعر والتكلفة §3.3 ومكوّناته
 *  (P-23 معبّاة — الحفظ بلا مكوّنات يمسحها جملة، عقد الخادم). */
export interface ProductItem {
  productId: string;
  name: string;
  unitLabel: string | null;
  unitPriceFils: number;
  unitCostFils: number | null;
  archived: boolean;
  /* م3 (أمر «المكونات المحفوظة»): costFils تبقى تكلفة الصف كاملة، والصف
   * المربوط يحمل معرّف المكوّن والعدد وتكلفة الواحد. */
  components: Array<{
    name: string;
    costFils: number;
    savedComponentId: string | null;
    quantityMilli: number | null;
    unitCostFils: number | null;
  }>;
}

/** عنصر مكوّن محفوظ (أمر «المكونات المحفوظة» 31/12/2026 — م2): شكل
 * استجابة الخادم حرفياً — كل رقم من الخادم (D-5)، وusageCount عدد
 * المنتجات التي تستعمله، وupdatedAt لرسالة «تغيّر من جهاز آخر» (م4). */
export interface SavedComponentItem {
  savedComponentId: string;
  name: string;
  unitLabel: string | null;
  costFils: number;
  archived: boolean;
  usageCount: number;
  updatedAt: string;
}

/** صف حركة C-10 (M5.4 — P-30 §10): آخر 5 حركات بنصوص الخادم. */
export interface ActivityRow {
  operationId: string;
  kind: string;
  effectiveOn: string;
  name: string | null;
  amountText: string | null;
  /** ر1 (27/12/2026): المبلغ رقماً بالفلس — عدد صحيح يساوي amountText. */
  amountFils: number | null;
  /** ر1: اتجاه الحركة — داخل/خارج/تحويل/خسارة أو فارغ (بلا أثر صندوق). */
  direction: ActivityDirection;
  /** ر2 (27/12/2026): صحّيح — هذه الحركة أنزلت صندوقها تحت الصفر. */
  wentNegative: boolean;
  deliveryCostText: string | null;
  boxKind: string | null;
  corrected: boolean;
  cancelled: boolean;
  saleId: string | null;
  saleStatus: string | null;
  /** تسمية ج-١ الشرطية (اتجاه السابق/مصدر الإيداع/نوع السحب) من payload. */
  variant: string | null;
  /** تصنيف المصروف (§10.2 — تسمية صف المصروف). */
  category: string | null;
}

/** صف مجمّع R-28 (M5.6 — P-41): أجزاؤه ومبلغه حسب القاعدة. */
export interface ActivityCompoundRow {
  compound: true;
  groupId: string;
  labelKey: "op.sale" | "op.deliver";
  effectiveOn: string;
  name: string | null;
  amountText: string | null;
  /** ر1: المبلغ رقماً والاتجاه — في المجمّعة وأجزائها معاً. */
  amountFils: number | null;
  direction: ActivityDirection;
  /** ر2: العلامة على المجموعة — أي عضو منها أنزل صندوقه تحت الصفر. */
  wentNegative: boolean;
  saleId: string;
  saleStatus: string | null;
  corrected: boolean;
  cancelled: boolean;
  members: Array<{
    operationId: string;
    kind: string;
    amountText: string | null;
    amountFils: number | null;
    direction: ActivityDirection;
    wentNegative: boolean;
    corrected: boolean;
    cancelled: boolean;
  }>;
}

/** فلاتر السجل (P-41): بحث بالاسم + مجموعة ج-١ + الفترة. */
export interface ActivityLogFilters {
  search?: string;
  type?:
    | "all"
    | "rep.opening"
    | "op.sale"
    | "op.collect"
    | "op.pay"
    | "op.expense"
    | "op.deposit"
    | "op.withdraw"
    | "op.transfer"
    | "op.reconcile";
  period?: ManagePeriod;
}

/** نسخة الحركة (M5.6 — P-42/P-43). */
export interface OperationVersion {
  operationId: string;
  kind: string;
  effectiveOn: string;
  amountText: string | null;
  deliveryCostText: string | null;
  boxKind: string | null;
  personalMoney: boolean;
  name: string | null;
  category: string | null;
  note: string | null;
  saleId: string | null;
  saleStatus: string | null;
  corrected: boolean;
  cancelled: boolean;
  variant: string | null;
  /** ر2 (27/12/2026): صحّيح — هذه الحركة أنزلت صندوقها تحت الصفر. */
  wentNegative: boolean;
  /** P-43 «ووقت تسجيلها» (تدقيق M9): dd/mm/yyyy HH:MM بتوقيت عمّان. */
  createdAtText: string;
  /** #37 (المرحلة 2-أ): مدخلات العملية الأصلية كما حُفظت في الحمولة —
   * نماذج التعديل تتعبّى منها وحدها (لا من أعمدة العرض ولا lastBoxKind). */
  inputs: Record<string, unknown> | null;
}

/** خط رصيد وحركاته (M5.6 — P-45). */
export interface BalanceLineDetails {
  line: {
    id: string;
    direction: string;
    kind: string;
    counterpartyName: string | null;
    originOn: string;
    outstandingFils: number;
    outstandingText: string;
    overdue: boolean;
    saleId: string | null;
    /** د5 (أمر «مواعيد الدفع» 30/12/2026): تاريخ استحقاق خط «عليك» —
     *  تعيينه وتغييره وإزالته عبر setBalanceLineDueOn. */
    dueOn: string | null;
  };
  movements: ActivityRow[];
}

/** فرق مطابقة صندوق (M5.7 — P-50). */
export interface ReconcileBoxDiff {
  boxId: string;
  kind: "cash" | "account";
  recordedFils: number | null;
  recordedText: string | null;
  countedFils: number;
  countedText: string;
  deltaFils: number;
  deltaText: string;
}

/** استجابة فروق المطابقة (M5.7 — P-50/P-51). */
export interface ReconcileDiffResponse {
  boxes: ReconcileBoxDiff[];
  allZero: boolean;
  transferProposal: { fromBox: string; toBox: string; amountFils: number; amountText: string } | null;
}
