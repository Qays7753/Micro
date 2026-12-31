/**
 * «اسأل مايكرو» — العقد المشترك (31/12/2026).
 *
 * أشكال الطلبات والأجوبة بين الهاتف والخادم والمساعد الذكي. أنواع وقوائم
 * مغلقة فقط: بلا حساب، وبلا قاعدة، وبلا ساعة.
 *
 * المرجع: docs/ask/spec-2026-12-31/. الملف يستورده العميل والخادم، ولا
 * يستورد شيئاً. التعديل عليه إضافة حقل اختياري فقط، ويُذكر في التقرير.
 *
 * المال بالفلس الصحيح، والكمية بالألف (milli)، والتاريخ YYYY-MM-DD بتوقيت
 * عمّان، والنسبة بالمئة ×100 (centi).
 */

/* ---------- الفترة والتصفية ---------- */

/** «اليوم» و«أمس» و«أيلول» و«من 1 إلى 10» تصل كلها بتاريخين محسوبين. */
export interface AskPeriod {
  kind: "day" | "week" | "month" | "year" | "range" | "last_days" | "since_start";
  /** فارغ في «منذ البداية» وحدها. */
  from: string | null;
  to: string;
}

export type AskBox = "cash" | "account";

export type AskOrderStatus = "delivered" | "open" | "late" | "cancelled" | "unpaid" | "low_margin";

export interface AskFilter {
  box?: AskBox;
  /** قيمة من أنواع المصروف في مايكرو (ExpenseCategory). */
  category?: string;
  personName?: string;
  productId?: string;
  componentName?: string;
  orderStatus?: AskOrderStatus;
  orderNumber?: number;
  /** المستحق الذي مضى عليه 14 يوماً أو أكثر. */
  overdueOnly?: boolean;
}

export type AskGroupBy =
  | "day"
  | "weekday"
  | "week"
  | "month"
  | "category"
  | "person"
  | "product"
  | "box"
  | "operation"
  | "order"
  | "schedule";

/** المقارنة: السابقة، أو نفسها من السنة الماضية، أو فترة محددة. */
export type AskCompare = "previous" | "same_last_year" | AskPeriod;

/* ---------- المقاييس ---------- */

export const ASK_MONEY_MEASURES = [
  "sales",
  "net_sales",
  "returns",
  "discounts",
  "expenses",
  "net_profit",
  "cash_in",
  "cash_out",
  "collected",
  "debts_paid",
  "customer_payments",
  "supplier_payments",
  "prepayments_received",
  "personal_withdrawals",
  "owner_deposits",
  "paid_personally",
  "written_off",
  "unexplained_difference",
] as const;

/** وضع اليوم: بلا فترة. */
export const ASK_POSITION_MEASURES = [
  "balance",
  "receivables",
  "payables",
  "refunds_due",
  "open_prepayments",
  "net_worth",
] as const;

export const ASK_SCHEDULE_MEASURES = ["due_payments", "overdue_payments", "fixed_monthly_payments"] as const;

export const ASK_ORDER_MEASURES = [
  "orders_count",
  "orders_value",
  "average_order_value",
  "on_time_delivery",
] as const;

export const ASK_PRODUCT_MEASURES = [
  "units_sold",
  "product_sales",
  "product_profit",
  "unit_price",
  "unit_cost",
  "unit_profit",
  "component_costs",
] as const;

export type AskMeasure =
  | (typeof ASK_MONEY_MEASURES)[number]
  | (typeof ASK_POSITION_MEASURES)[number]
  | (typeof ASK_SCHEDULE_MEASURES)[number]
  | (typeof ASK_ORDER_MEASURES)[number]
  | (typeof ASK_PRODUCT_MEASURES)[number];

export interface AskMeasureRequest {
  type: "measure";
  measure: AskMeasure;
  period?: AskPeriod;
  filter?: AskFilter;
  groupBy?: AskGroupBy;
  compare?: AskCompare;
  /** `day`: الرقم مقسوماً على أيام الفترة حتى اليوم. */
  average?: "day";
  sort?: "largest" | "smallest" | "newest" | "oldest";
  /** 1 إلى 100. الافتراضي 5 عند التقسيم. */
  limit?: number;
}

/* ---------- التقارير: ما لا يكفيه مقياس واحد ---------- */

/**
 * كل تقرير والحقائق التي يعيدها في `facts`. الاسم يحمل الوحدة:
 * Fils مال، وCount عدد، وMilli كمية، وCenti نسبة ×100، وOn تاريخ، وDays أيام.
 * الحقيقة غير المعروفة null، ولا تُحذف من الجواب.
 */
export const ASK_REPORT_FACTS = {
  remaining_after_payments: ["balanceFils", "dueFils", "remainingFils"],
  profit_vs_balance: ["netProfitFils", "balanceChangeFils", "openingBalanceFils"],
  last_reconciliation: ["reconciledOn", "differenceFils"],
  negative_balance_moves: ["movesCount"],
  profit_reason: ["currentFils", "previousFils", "changeFils"],
  kept_of_ten: ["keptFils"],
  large_purchases: ["materialsFils", "equipmentFils", "netSalesFils"],
  break_even: ["fixedCostsFils", "marginCenti", "salesNeededFils", "salesSoFarFils"],
  ads_and_sales: ["adsFils", "previousAdsFils", "salesFils", "previousSalesFils"],
  day_agenda: ["ordersCount", "ordersFils", "paymentsCount", "paymentsFils"],
  order_status: ["orderNumber", "plannedOn", "deliveredOn", "priceFils", "paidFils", "leftFils"],
  popular_low_profit: ["withoutCostCount"],
  unsold_products: ["productsCount"],
  products_without_cost: ["productsCount"],
  component_usage: ["productsCount"],
  what_if_component: ["currentCostFils", "newCostFils", "priceFils", "currentProfitFils", "newProfitFils"],
  what_if_price: ["currentPriceFils", "newPriceFils", "costFils", "currentProfitFils", "newProfitFils"],
  suggested_price: ["costFils", "markupCenti", "priceFils"],
  inactive_customers: ["customersCount"],
  repeat_customers: ["repeatCount", "allCount", "ratioCenti"],
  new_customers: ["customersCount"],
  withdrawals_vs_profit: ["withdrawalsFils", "netProfitFils", "differenceFils"],
  net_worth_sources: ["netWorthFils"],
  situation: ["balanceFils", "dueFils", "receivablesFils", "payablesFils", "netProfitFils"],
  priorities: ["itemsCount"],
  period_summary: ["netSalesFils", "expensesFils", "netProfitFils", "deliveredCount", "balanceFils"],
  data_gaps: ["gapsCount"],
  last_operation: ["effectiveOn", "recordedAt", "amountFils"],
  bulk_sale: [
    "quantityMilli",
    "offeredPriceFils",
    "usualPriceFils",
    "unitCostFils",
    "profitFils",
    "usualProfitFils",
  ],
  big_purchase: ["amountFils", "balanceFils", "dueFils", "remainingFils"],
  recurring_cost: ["amountFils", "averageProfitFils", "remainingFils"],
  next_month_recorded: ["ordersFils", "paymentsFils"],
} as const satisfies Record<string, readonly string[]>;

export type AskReportName = keyof typeof ASK_REPORT_FACTS;

/** مفاتيح أسطر التقارير التي لا يكون مفتاحها نوع مصروف أو معرّفاً. */
export const ASK_REPORT_ROW_KEYS = {
  /** أجزاء الفرق بين الربح وتغيّر الرصيد. القيمة بإشارة أثرها على الرصيد. */
  profit_vs_balance: [
    "receivables",
    "payables",
    "prepayments",
    "owner_deposits",
    "personal_withdrawals",
    "unexplained_difference",
    "opening_balance",
  ],
  /** بترتيب الأهمية. */
  priorities: [
    "payment_overdue",
    "payment_not_covered",
    "order_late",
    "order_today",
    "receivable_old",
    "refund_due",
    "reconciliation_due",
    "products_without_cost",
  ],
  net_worth_sources: [
    "opening",
    "owner_deposits",
    "personal_withdrawals",
    "net_profit",
    "unexplained_difference",
  ],
} as const;

/** مدخلات التقارير. كل تقرير يقرأ ما يخصه، والناقص يعيد `needs_input`. */
export interface AskReportParams {
  personName?: string;
  orderNumber?: number;
  productId?: string;
  componentName?: string;
  /** السعر الجديد للمكوّن أو المنتج، أو السعر المعروض في بيع الكمية. */
  newPriceFils?: number;
  /** مبلغ شراء كبير أو مصروف متكرر. */
  amountFils?: number;
  quantityMilli?: number;
  /** نسبة الربح فوق التكلفة: 30% = 3000. */
  markupCenti?: number;
}

export interface AskReportRequest {
  type: "report";
  report: AskReportName;
  period?: AskPeriod;
  params?: AskReportParams;
}

export type AskFigureRequest = AskMeasureRequest | AskReportRequest;

/* ---------- جواب الأرقام ---------- */

export type AskUnit = "fils" | "count" | "milli" | "centi";

export interface AskValue {
  unit: AskUnit;
  amount: number;
}

/** ما ينقص البيانات. يظهر مع الجواب، ولا يُسكت عنه. */
export type AskGap =
  | { kind: "opening_balance_unknown" }
  | { kind: "absence"; from: string; to: string }
  | { kind: "products_without_cost"; count: number }
  | { kind: "reconciliation_due"; lastOn: string | null }
  | { kind: "no_monthly_payments" }
  | { kind: "no_data_in_period"; firstOn: string | null }
  | { kind: "unnamed_operations"; count: number }
  | { kind: "orders_without_price"; count: number }
  | { kind: "too_few_days"; days: number };

export interface AskRow {
  /** معرّف ثابت داخل الجواب: نوع المصروف، أو الاسم، أو معرّف المنتج… */
  key: string;
  /** الاسم كما سجّله المستخدم. فارغ حين يكون `key` قيمة من قائمة مايكرو. */
  label: string | null;
  value: AskValue;
  previous?: AskValue | null;
  on?: string | null;
  count?: number;
  box?: AskBox;
  /** ما يفتحه الضغط على السطر. */
  open?: { kind: "operation" | "order" | "product" | "person" | "schedule"; id: string };
}

/** عملية دخلت في الرقم. مجموع العمليات يساوي الرقم، بالإشارة. */
export interface AskOperationRef {
  operationId: string;
  kind: string;
  effectiveOn: string;
  title: string | null;
  personName: string | null;
  signedFils: number;
}

export interface AskFigureAnswer {
  status: "ok" | "no_data" | "unknown" | "needs_input" | "not_found";
  /** مع `needs_input`: أسماء المدخلات الناقصة. */
  missing?: string[];
  period: AskPeriod | null;
  value: AskValue | null;
  /** عدد ما دخل في الرقم: الطلبات، أو الأسماء، أو الدفعات. */
  itemsCount?: number;
  compare?: { period: AskPeriod; value: AskValue; changeCenti: number | null } | null;
  rows: AskRow[];
  /** عدد الأسطر كلها قبل الحد. */
  rowsTotal: number;
  /** أحدث 50 عملية دخلت في الرقم، والعدد الكامل بجانبها. */
  operations: AskOperationRef[];
  operationsTotal: number;
  /** حقائق التقرير بأسماء ASK_REPORT_FACTS. فارغ في المقياس. */
  facts: Record<string, number | string | null>;
  /** الحالة المختصرة لتقرير الوضع. */
  verdict?: "good" | "attention" | "loss" | "hard" | "unknown";
  gaps: AskGap[];
}

/** POST /api/ask/figures — من طلب إلى 6 طلبات، والأجوبة بالترتيب نفسه. */
export interface AskFiguresBody {
  workspaceId?: string;
  requests: AskFigureRequest[];
}

export interface AskFiguresResponse {
  today: string;
  answers: AskFigureAnswer[];
}

/** GET /api/ask/names — الأسماء التي يحتاجها فهم الكلام على الهاتف. */
export interface AskNamesResponse {
  people: Array<{ name: string; owesMe: boolean; iOwe: boolean }>;
  products: Array<{ id: string; name: string }>;
  components: string[];
  schedules: Array<{ id: string; name: string }>;
  boxes: AskBox[];
  firstOperationOn: string | null;
}

/* ---------- الفهم ---------- */

export type AskIntentKind =
  | "question"
  | "record"
  | "edit"
  | "followup"
  | "howto"
  | "term"
  | "advice"
  | "dispute"
  | "smalltalk"
  | "outside"
  | "unknown";

/** موضوع الشرح أو الاستشارة. يحدد حزمة الأرقام. */
export const ASK_TOPICS = [
  "number_change",
  "grow_profit",
  "cut_expenses",
  "big_purchase",
  "recurring_cost",
  "bulk_or_price",
  "stop_product",
  "give_credit",
  "collect_debts",
  "weak_sales",
  "general",
] as const;

export type AskTopic = (typeof ASK_TOPICS)[number];

export type AskOperationType =
  | "expense"
  | "credit_purchase"
  | "sale"
  | "order"
  | "collect"
  | "pay_debt"
  | "pay_schedule"
  | "withdrawal"
  | "deposit"
  | "transfer";

export type AskDraftField =
  "amount" | "category" | "person" | "item" | "quantity" | "box" | "to_box" | "date" | "time" | "paid";

/** عملية جاهزة للمراجعة. لا تُحفظ إلا من زر «تأكيد». */
export interface AskOperationDraft {
  type: AskOperationType;
  amountFils: number | null;
  unitPriceFils: number | null;
  quantityMilli: number | null;
  /** المدفوع من المبلغ. الباقي دين. */
  paidFils: number | null;
  category: string | null;
  personName: string | null;
  itemName: string | null;
  /** personal تعني «من مالي الخاص». */
  box: AskBox | "personal" | null;
  toBox: AskBox | null;
  effectiveOn: string | null;
  timeMinutes: number | null;
  missing: AskDraftField[];
  /** ما استنتجه مايكرو أو المساعد. يظهر معه «تأكّد منه». */
  guessed: AskDraftField[];
}

/** سؤال قصير قبل الجواب، حين تحتمل الرسالة معنيين. */
export interface AskChoice {
  reason:
    | "which_question"
    | "which_person"
    | "which_product"
    | "collect_or_sale"
    | "debt_or_expense"
    | "account_or_credit"
    | "is_amount"
    | "is_record";
  options: Array<{ label: string; understanding: AskUnderstanding }>;
}

/** POST /api/ask/draft-check — ما تحتاجه البطاقة قبل «تأكيد». قراءة فقط. */
export interface AskDraftCheckBody {
  workspaceId?: string;
  operations: AskOperationDraft[];
}

export interface AskDraftCheck {
  /** النوع والمبلغ والاسم والتاريخ نفسها، سُجّلت في آخر 24 ساعة. */
  duplicateOf: { operationId: string; recordedAt: string } | null;
  /** رصيد الصندوق بعد هذه العملية وما قبلها في القائمة. */
  boxAfterFils: number | null;
  /** المتبقي على الاسم في التحصيل، أو له في السداد. */
  outstandingFils: number | null;
  personKnown: boolean | null;
  /** الموعد المستحق المطابق في `pay_schedule`. */
  dueSchedule: { scheduleId: string; dueOn: string; amountFils: number } | null;
}

export interface AskDraftCheckResponse {
  today: string;
  checks: AskDraftCheck[];
}

/** نتيجة الفهم، من مايكرو أو من المساعد الذكي. الشكل نفسه للاثنين. */
export interface AskUnderstanding {
  kind: AskIntentKind;
  source: "micro" | "assistant";
  confident: boolean;
  /** أرقام الأسئلة من ASK_QUESTIONS. */
  questionIds: number[];
  period: AskPeriod | null;
  compare: AskCompare | null;
  filter: AskFilter;
  params: AskReportParams;
  operations: AskOperationDraft[];
  topic: AskTopic | null;
  choice: AskChoice | null;
  /** كلمات مهمة لم تُفهم. وجودها يعني confident = false. */
  unread: string[];
}

/* ---------- المساعد الذكي ---------- */

/** نسخة نص الإذن الحالية. أقل منها يعني طلب الموافقة من جديد. */
export const ASK_CONSENT_VERSION = 1;

export const ASK_TEXT_MAX_CHARS = 500;
export const ASK_MEMORY_LINE_MAX_CHARS = 200;
export const ASK_MEMORY_MAX_LINES = 50;

export type AskUnavailableReason =
  "off" | "consent_needed" | "daily_limit" | "capacity" | "timeout" | "failed";

/** GET /api/ask/assistant */
export interface AskAssistantStatus {
  enabled: boolean;
  voiceEnabled: boolean;
  consent: "granted" | "never" | "outdated" | "revoked";
  adviceUsed: number;
  adviceLimit: number;
}

/** POST /api/ask/understand */
export interface AskUnderstandBody {
  workspaceId?: string;
  text: string;
  /** آخر رسالتين من المستخدم، الأقدم أولاً. */
  recent: string[];
}

export type AskUnderstandResponse =
  { status: "ok"; understanding: AskUnderstanding } | { status: "unavailable"; reason: AskUnavailableReason };

/** POST /api/ask/explain */
export interface AskExplainBody {
  workspaceId?: string;
  mode: "explain" | "consult";
  text: string;
  recent: string[];
  topic: AskTopic;
  period?: AskPeriod;
  filter?: AskFilter;
  params?: AskReportParams;
  /** الأرقام المعروضة التي يسأل عنها «لماذا؟». */
  requests?: AskFigureRequest[];
  /** بصمة آخر جواب للسؤال نفسه على هذا الهاتف. */
  previousPackHash?: string;
}

export type AskExplainResponse =
  | {
      status: "ok";
      /** النص بعد وضع الأرقام والأسماء. */
      answer: string;
      packHash: string;
      ask: string | null;
      askOptions: string[];
      remember: string | null;
      adviceUsed: number;
      adviceLimit: number;
    }
  /** الأرقام لم تتغير: يُعرض الجواب المحفوظ على الهاتف، بلا طلب جديد. */
  | { status: "same"; packHash: string }
  | { status: "outside" }
  | { status: "unavailable"; reason: AskUnavailableReason };

/** GET /api/ask/memory، وPOST يضيف سطراً، وDELETE يحذفه. */
export interface AskMemoryLine {
  id: string;
  text: string;
  createdAt: string;
}
