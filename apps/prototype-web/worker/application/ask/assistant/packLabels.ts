/**
 * تسميات حزمة الشرح (مراجعة PR #509، 01/01/2027): كل مقياس وتقرير وحقيقة
 * ومفتاح صف باسمه العربي، فلا يصل النموذج مفتاح داخلي ولا معرّف عملية.
 * عرض فقط، لا قاعدة ولا حساب.
 */
import type {
  AskFigureAnswer,
  AskFigureRequest,
  AskGroupBy,
  AskMeasure,
  AskPeriod,
  AskReportName,
  AskRow,
  AskValue,
} from "../../../../../../src/domain/ask/contract.js";
import { jodTextFromFils } from "../../../../../../src/domain/manage/money/fils.js";
import type { PackFigure } from "./explainPack.ts";

const MEASURE_LABELS: Record<AskMeasure, string> = {
  sales: "المبيعات",
  net_sales: "صافي المبيعات",
  returns: "المرتجعات",
  discounts: "الخصومات",
  expenses: "المصاريف",
  net_profit: "صافي الربح",
  cash_in: "المبالغ الداخلة",
  cash_out: "المبالغ الخارجة",
  collected: "المبالغ المحصّلة",
  debts_paid: "الديون المسدّدة",
  customer_payments: "دفعات الزبائن",
  supplier_payments: "دفعات الموردين",
  prepayments_received: "الدفعات المقدمة المستلمة",
  personal_withdrawals: "السحوبات الشخصية",
  owner_deposits: "إيداعات المالك",
  paid_personally: "المدفوع من المال الخاص",
  written_off: "ديون لن تُحصَّل",
  unexplained_difference: "فرق غير مفسّر",
  balance: "الرصيد",
  receivables: "المستحق للمشروع",
  payables: "المستحق على المشروع",
  refunds_due: "مبالغ يجب ردّها للزبائن",
  open_prepayments: "دفعات مقدمة لطلبات لم تُسلَّم",
  net_worth: "صافي قيمة المشروع",
  due_payments: "الدفعات المستحقة",
  overdue_payments: "الدفعات المتأخرة",
  fixed_monthly_payments: "الدفعات الشهرية الثابتة",
  orders_count: "عدد الطلبات",
  orders_value: "قيمة الطلبات",
  average_order_value: "متوسط الطلب",
  on_time_delivery: "نسبة التسليم في الموعد",
  units_sold: "الكمية المبيعة",
  product_sales: "مبيعات المنتج",
  product_profit: "ربح المنتج",
  unit_price: "سعر الوحدة",
  unit_cost: "تكلفة الوحدة",
  unit_profit: "ربح الوحدة",
  component_costs: "تكلفة المكوّنات",
};

const REPORT_LABELS: Record<AskReportName, string> = {
  remaining_after_payments: "المتبقي بعد دفعات الشهر",
  profit_vs_balance: "الربح وتغيّر الرصيد",
  last_reconciliation: "آخر مطابقة",
  negative_balance_moves: "عمليات جعلت الرصيد سالباً",
  profit_reason: "تغيّر الربح",
  kept_of_ten: "ما يبقى من المبيعات ربحاً",
  large_purchases: "المشتريات الكبيرة",
  break_even: "تغطية التكاليف",
  ads_and_sales: "الإعلانات والمبيعات",
  day_agenda: "مواعيد اليوم",
  order_status: "حالة الطلب",
  popular_low_profit: "منتجات مبيعها كثير وربحها قليل",
  unsold_products: "منتجات لم تُبع",
  products_without_cost: "منتجات بلا تكلفة",
  component_usage: "منتجات تستعمل المكوّن",
  what_if_component: "أثر تغيّر سعر المكوّن",
  what_if_price: "أثر تغيّر السعر",
  suggested_price: "السعر المقترح",
  inactive_customers: "الزبائن الذين توقفوا",
  repeat_customers: "الزبائن الذين كرّروا الشراء",
  new_customers: "الزبائن الجدد",
  withdrawals_vs_profit: "السحوبات والربح",
  net_worth_sources: "مصادر قيمة المشروع",
  situation: "وضع المشروع",
  priorities: "الأولويات",
  period_summary: "ملخص الفترة",
  data_gaps: "نقص البيانات",
  last_operation: "آخر عملية",
  bulk_sale: "بيع الكمية",
  big_purchase: "الشراء الكبير",
  recurring_cost: "التكلفة الشهرية الجديدة",
  next_month_recorded: "المسجّل للشهر القادم",
};

/** حقائق التقارير العددية (أسماء ASK_REPORT_FACTS). */
const FACT_LABELS: Record<string, string> = {
  balanceFils: "الرصيد",
  dueFils: "الدفعات المستحقة",
  remainingFils: "المتبقي",
  netProfitFils: "صافي الربح",
  balanceChangeFils: "تغيّر الرصيد",
  openingBalanceFils: "الرصيد في أول الفترة",
  differenceFils: "الفرق",
  movesCount: "عدد العمليات",
  currentFils: "الفترة الحالية",
  previousFils: "الفترة السابقة",
  changeFils: "مقدار التغيّر",
  keptFils: "المتبقي",
  materialsFils: "المواد",
  equipmentFils: "المعدات",
  netSalesFils: "صافي المبيعات",
  fixedCostsFils: "التكاليف الثابتة",
  marginCenti: "نسبة الربح من المبيعات",
  salesNeededFils: "المبيعات اللازمة للتغطية",
  salesSoFarFils: "المبيعات حتى الآن",
  adsFils: "الإعلانات",
  previousAdsFils: "الإعلانات في الفترة السابقة",
  salesFils: "المبيعات",
  previousSalesFils: "المبيعات في الفترة السابقة",
  ordersCount: "عدد الطلبات",
  ordersFils: "قيمة الطلبات",
  paymentsCount: "عدد الدفعات",
  paymentsFils: "قيمة الدفعات",
  priceFils: "السعر",
  paidFils: "المدفوع",
  leftFils: "المتبقي",
  withoutCostCount: "منتجات بلا تكلفة",
  productsCount: "عدد المنتجات",
  currentCostFils: "التكلفة الحالية",
  newCostFils: "التكلفة الجديدة",
  currentProfitFils: "ربح الوحدة الحالي",
  newProfitFils: "ربح الوحدة الجديد",
  currentPriceFils: "السعر الحالي",
  newPriceFils: "السعر الجديد",
  costFils: "التكلفة",
  markupCenti: "نسبة الزيادة على التكلفة",
  customersCount: "عدد الزبائن",
  repeatCount: "من كرّروا الشراء",
  allCount: "كل الزبائن",
  ratioCenti: "النسبة",
  withdrawalsFils: "السحوبات",
  netWorthFils: "صافي القيمة",
  receivablesFils: "المستحق للمشروع",
  payablesFils: "المستحق على المشروع",
  itemsCount: "عدد البنود",
  expensesFils: "المصاريف",
  deliveredCount: "الطلبات المسلَّمة",
  gapsCount: "عدد النواقص",
  amountFils: "المبلغ",
  quantityMilli: "الكمية",
  offeredPriceFils: "السعر المعروض",
  usualPriceFils: "السعر المعتاد",
  unitCostFils: "تكلفة الوحدة",
  profitFils: "الربح بالسعر المعروض",
  usualProfitFils: "الربح بالسعر المعتاد",
  averageProfitFils: "متوسط الربح الشهري",
};

const GROUP_LABELS: Record<AskGroupBy, string> = {
  day: "اليوم",
  weekday: "يوم الأسبوع",
  week: "الأسبوع",
  month: "الشهر",
  category: "نوع المصروف",
  person: "الاسم",
  product: "المنتج",
  box: "الصندوق",
  operation: "العملية",
  order: "الطلب",
  schedule: "الموعد",
};

/** مفاتيح الصفوف الثابتة: أنواع المصروف، والصندوقان، وأيام الأسبوع، وصفوف التقارير. */
const ROW_KEY_LABELS: Record<string, string> = {
  materials_packaging: "مواد وتغليف",
  utilities: "كهرباء ومياه",
  gas: "غاز",
  rent: "إيجار",
  wages: "رواتب وأجور",
  subscriptions: "اشتراكات",
  transport: "تنقّل",
  ads: "إعلانات",
  tools: "أدوات",
  equipment: "معدات",
  sale_delivery: "توصيل طلب",
  other: "أخرى",
  cash: "الكاش",
  account: "الحساب",
  sun: "الأحد",
  mon: "الاثنين",
  tue: "الثلاثاء",
  wed: "الأربعاء",
  thu: "الخميس",
  fri: "الجمعة",
  sat: "السبت",
  receivables: "المستحق للمشروع",
  payables: "المستحق على المشروع",
  prepayments: "دفعات مقدمة",
  owner_deposits: "إيداعات المالك",
  personal_withdrawals: "السحوبات الشخصية",
  unexplained_difference: "فرق غير مفسّر",
  opening_balance: "الرصيد الافتتاحي",
  opening: "الرصيد الافتتاحي",
  net_profit: "صافي الربح",
  payment_overdue: "دفعة متأخرة",
  payment_not_covered: "دفعة لا يغطيها الرصيد",
  order_late: "طلب متأخر",
  order_today: "طلب موعده اليوم",
  receivable_old: "مستحق قديم",
  refund_due: "مبلغ يجب ردّه",
  reconciliation_due: "المطابقة مستحقة",
  products_without_cost: "منتجات بلا تكلفة",
};

const DATE_KEY = /^\d{4}-\d{2}(?:-\d{2})?$/;

/** الفترة بتاريخيها، حتى لا يخلط النموذج بين رقمين لفترتين. */
export function periodText(period: AskPeriod | null | undefined): string {
  if (period === null || period === undefined) return "";
  if (period.kind === "since_start" || period.from === null) return " منذ البداية";
  return period.from === period.to ? ` يوم ${period.to}` : ` من ${period.from} إلى ${period.to}`;
}

/** تسمية طلب الرقم بالعربي، بلا فترته. */
export function figureLabelOf(request: AskFigureRequest): string {
  if (request.type === "report") return REPORT_LABELS[request.report] ?? "تقرير";
  const parts = [MEASURE_LABELS[request.measure] ?? "رقم"];
  if (request.average === "day") parts.push("بمتوسط اليوم");
  if (request.groupBy !== undefined) parts.push(`حسب ${GROUP_LABELS[request.groupBy]}`);
  if (request.filter?.category !== undefined)
    parts.push(`(${ROW_KEY_LABELS[request.filter.category] ?? "نوع محدد"})`);
  if (request.filter?.box !== undefined) parts.push(`(${ROW_KEY_LABELS[request.filter.box] ?? "صندوق"})`);
  if (request.filter?.personName !== undefined) parts.push(`لـ«${request.filter.personName}»`);
  return parts.join(" ");
}

export function factLabelOf(name: string): string | null {
  return FACT_LABELS[name] ?? null;
}

/** اسم الصف: تسميته، أو اسم مفتاحه المعروف، أو تاريخه. المعرّفات لا تُرسل. */
export function rowLabelOf(row: Pick<AskRow, "key" | "label" | "category">): string {
  if (row.label !== null && row.label.trim().length > 0) return row.label;
  const known = ROW_KEY_LABELS[row.category ?? row.key];
  if (known !== undefined) return known;
  return DATE_KEY.test(row.key) ? row.key : "بلا اسم";
}

/** الفجوة كما يقرؤها النموذج. */
export function gapText(gap: AskFigureAnswer["gaps"][number]): string {
  switch (gap.kind) {
    case "opening_balance_unknown":
      return "الرصيد الافتتاحي غير معروف";
    case "absence":
      return `غياب من ${gap.from} إلى ${gap.to}`;
    case "products_without_cost":
      return `${gap.count} منتجات بلا تكلفة`;
    case "reconciliation_due":
      return gap.lastOn === null ? "لم تُجرَ أي مطابقة" : `المطابقة مستحقة (آخرها ${gap.lastOn})`;
    case "no_monthly_payments":
      return "لا دفعات شهرية مسجّلة";
    case "no_data_in_period":
      return gap.firstOn === null ? "لا بيانات في الفترة" : `لا بيانات قبل ${gap.firstOn}`;
    case "unnamed_operations":
      return `${gap.count} عمليات بلا اسم`;
    case "orders_without_price":
      return `${gap.count} طلبات بلا سعر`;
    case "too_few_days":
      return `أيام قليلة (${gap.days})`;
  }
}

/** نص الرقم كما يُعرض: المال بالدينار، والعدد، والكمية، والنسبة. */
export function formatAskValue(value: AskValue): string {
  if (value.unit === "fils") return `${jodTextFromFils(value.amount)} د`;
  if (value.unit === "count") return new Intl.NumberFormat("en-US").format(value.amount);
  if (value.unit === "milli") return (value.amount / 1000).toFixed(3);
  const percent = value.amount / 100;
  return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(1)}%`;
}

/** وحدة الحقيقة من نهاية اسمها. */
export const FACT_UNITS: ReadonlyArray<[RegExp, AskValue["unit"]]> = [
  [/Fils$/, "fils"],
  [/Count$/, "count"],
  [/Milli$/, "milli"],
  [/Centi$/, "centi"],
];

export const DIRECTION_TEXT: Record<NonNullable<PackFigure["direction"]>, string> = {
  up: "ارتفع",
  down: "انخفض",
  flat: "لم يتغير",
};
