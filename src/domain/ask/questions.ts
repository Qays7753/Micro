/**
 * الأسئلة الـ92 والأرقام التي يحتاجها كل سؤال (31/12/2026).
 *
 * المصدر الوحيد لربط السؤال بطلباته: الهاتف يرسلها إلى
 * POST /api/ask/figures، والمساعد الذكي يختار رقم السؤال من القائمة نفسها.
 * النصوص في docs/ask/spec-2026-12-31/1-TEXTS.md.
 *
 * `period` هنا الافتراضية؛ فترة ذكرها المستخدم تحل محلها. و`needs` يملؤها
 * الفهم في `filter` أو `params` قبل الإرسال.
 */
import type { AskFilter, AskGroupBy, AskMeasure, AskMeasureRequest, AskReportName } from "./contract.js";

export type AskDefaultPeriod =
  | "today"
  | "this_week"
  | "this_month"
  | "rest_of_month"
  | "next_month"
  | "last_30_days"
  | "last_90_days"
  | "last_12_months"
  | "since_start";

export type AskQuestionNeed =
  | "category"
  | "personName"
  | "personOrOrder"
  | "productId"
  | "componentName"
  | "newPriceFils"
  | "markupCenti";

export type AskQuestionGroup =
  | "balance"
  | "profit"
  | "sales"
  | "expenses"
  | "receivables"
  | "payables"
  | "orders"
  | "products"
  | "people"
  | "owner"
  | "overview";

export type AskQuestionRequest =
  | {
      type: "measure";
      measure: AskMeasure;
      period?: AskDefaultPeriod;
      filter?: AskFilter;
      groupBy?: AskGroupBy;
      compare?: "previous";
      average?: "day";
      sort?: AskMeasureRequest["sort"];
      limit?: number;
    }
  | { type: "report"; report: AskReportName; period?: AskDefaultPeriod };

export interface AskQuestion {
  id: number;
  group: AskQuestionGroup;
  title: string;
  needs?: readonly AskQuestionNeed[];
  requests: readonly AskQuestionRequest[];
}

export const ASK_QUESTIONS: readonly AskQuestion[] = [
  {
    id: 1,
    group: "balance",
    title: "كم الرصيد المتوفر الآن؟",
    requests: [{ type: "measure", measure: "balance", groupBy: "box" }],
  },
  {
    id: 2,
    group: "balance",
    title: "كم الرصيد في الكاش وفي الحساب؟",
    requests: [{ type: "measure", measure: "balance", groupBy: "box" }],
  },
  {
    id: 3,
    group: "balance",
    title: "كم يتبقى بعد دفعات هذا الشهر؟",
    requests: [{ type: "report", report: "remaining_after_payments", period: "rest_of_month" }],
  },
  {
    id: 4,
    group: "balance",
    title: "كم المقبوض والمدفوع هذا الشهر؟",
    requests: [
      { type: "measure", measure: "cash_in", period: "this_month" },
      { type: "measure", measure: "cash_out", period: "this_month" },
    ],
  },
  {
    id: 5,
    group: "balance",
    title: "لماذا يوجد ربح والرصيد منخفض؟",
    requests: [{ type: "report", report: "profit_vs_balance", period: "this_month" }],
  },
  {
    id: 6,
    group: "balance",
    title: "أين صُرفت المبالغ المقبوضة؟",
    requests: [{ type: "measure", measure: "cash_out", period: "this_month", groupBy: "category" }],
  },
  {
    id: 7,
    group: "balance",
    title: "كم الدفعات المقدمة لطلبات لم تُسلَّم؟",
    requests: [{ type: "measure", measure: "open_prepayments", groupBy: "order" }],
  },
  {
    id: 8,
    group: "balance",
    title: "متى كانت آخر مطابقة للرصيد؟",
    requests: [{ type: "report", report: "last_reconciliation" }],
  },
  {
    id: 9,
    group: "balance",
    title: "هل يوجد فرق في الصندوق؟",
    requests: [{ type: "report", report: "last_reconciliation" }],
  },
  {
    id: 10,
    group: "balance",
    title: "ما الحركات التي جعلت الرصيد سالباً؟",
    requests: [{ type: "report", report: "negative_balance_moves", period: "this_month" }],
  },
  {
    id: 11,
    group: "profit",
    title: "كم صافي الربح هذا الشهر؟",
    requests: [{ type: "measure", measure: "net_profit", period: "this_month" }],
  },
  {
    id: 12,
    group: "profit",
    title: "هل ارتفع الربح عن الشهر الماضي؟",
    requests: [{ type: "measure", measure: "net_profit", period: "this_month", compare: "previous" }],
  },
  {
    id: 13,
    group: "profit",
    title: "ما سبب تغيّر الربح؟",
    requests: [{ type: "report", report: "profit_reason", period: "this_month" }],
  },
  {
    id: 14,
    group: "profit",
    title: "كم يتبقى من كل 10 دنانير مبيعات؟",
    requests: [{ type: "report", report: "kept_of_ten", period: "this_month" }],
  },
  {
    id: 15,
    group: "profit",
    title: "ما أعلى شهر ربحاً؟",
    requests: [
      { type: "measure", measure: "net_profit", period: "last_12_months", groupBy: "month", sort: "largest" },
    ],
  },
  {
    id: 16,
    group: "profit",
    title: "في أي شهر سُجّلت خسارة؟",
    requests: [
      {
        type: "measure",
        measure: "net_profit",
        period: "last_12_months",
        groupBy: "month",
        sort: "smallest",
        limit: 12,
      },
    ],
  },
  {
    id: 17,
    group: "profit",
    title: "كم صافي الربح منذ البداية؟",
    requests: [{ type: "measure", measure: "net_profit", period: "since_start" }],
  },
  {
    id: 18,
    group: "profit",
    title: "كيف تغيّر الربح يومياً؟",
    requests: [{ type: "measure", measure: "net_profit", period: "this_month", groupBy: "day", limit: 31 }],
  },
  {
    id: 19,
    group: "profit",
    title: "هل أثّرت مشتريات كبيرة في ربح هذا الشهر؟",
    requests: [{ type: "report", report: "large_purchases", period: "this_month" }],
  },
  {
    id: 20,
    group: "profit",
    title: "كم المبيعات اللازمة لتغطية المصاريف؟",
    requests: [{ type: "report", report: "break_even", period: "this_month" }],
  },
  {
    id: 21,
    group: "sales",
    title: "كم مبيعات اليوم مقارنة بأمس؟",
    requests: [{ type: "measure", measure: "sales", period: "today", compare: "previous" }],
  },
  {
    id: 22,
    group: "sales",
    title: "كم مبيعات هذا الأسبوع؟",
    requests: [{ type: "measure", measure: "sales", period: "this_week", compare: "previous" }],
  },
  {
    id: 23,
    group: "sales",
    title: "هل المبيعات في ارتفاع أم انخفاض؟",
    requests: [{ type: "measure", measure: "sales", period: "this_month", compare: "previous" }],
  },
  {
    id: 24,
    group: "sales",
    title: "ما أكثر أيام الأسبوع مبيعاً؟",
    requests: [
      {
        type: "measure",
        measure: "sales",
        period: "last_90_days",
        groupBy: "weekday",
        average: "day",
        sort: "largest",
        limit: 7,
      },
    ],
  },
  {
    id: 25,
    group: "sales",
    title: "كم متوسط قيمة الطلب؟",
    requests: [{ type: "measure", measure: "average_order_value", period: "this_month" }],
  },
  {
    id: 26,
    group: "sales",
    title: "كم طلباً سُلّم هذا الشهر؟",
    requests: [
      {
        type: "measure",
        measure: "orders_count",
        period: "this_month",
        filter: { orderStatus: "delivered" },
      },
    ],
  },
  {
    id: 27,
    group: "sales",
    title: "كم المرتجعات والخصومات؟",
    requests: [
      { type: "measure", measure: "returns", period: "this_month" },
      { type: "measure", measure: "discounts", period: "this_month" },
    ],
  },
  {
    id: 28,
    group: "sales",
    title: "ما أعلى الطلبات قيمة؟",
    requests: [
      {
        type: "measure",
        measure: "orders_value",
        period: "this_month",
        filter: { orderStatus: "delivered" },
        groupBy: "order",
        sort: "largest",
      },
    ],
  },
  {
    id: 29,
    group: "expenses",
    title: "كم مصاريف هذا الشهر؟",
    requests: [{ type: "measure", measure: "expenses", period: "this_month" }],
  },
  {
    id: 30,
    group: "expenses",
    title: "ما أكبر أنواع المصاريف؟",
    requests: [
      { type: "measure", measure: "expenses", period: "this_month", groupBy: "category", sort: "largest" },
    ],
  },
  {
    id: 31,
    group: "expenses",
    title: "ما المصاريف التي ارتفعت؟",
    requests: [
      {
        type: "measure",
        measure: "expenses",
        period: "this_month",
        groupBy: "category",
        compare: "previous",
        limit: 12,
      },
    ],
  },
  {
    id: 32,
    group: "expenses",
    title: "كم متوسط المصاريف اليومية؟",
    requests: [{ type: "measure", measure: "expenses", period: "this_month", average: "day" }],
  },
  {
    id: 33,
    group: "expenses",
    title: "كم المصروف على [نوع]؟",
    needs: ["category"],
    requests: [{ type: "measure", measure: "expenses", period: "this_month" }],
  },
  {
    id: 34,
    group: "expenses",
    title: "كم تكلفة توصيل الطلبات؟",
    requests: [
      { type: "measure", measure: "expenses", period: "this_month", filter: { category: "sale_delivery" } },
    ],
  },
  {
    id: 35,
    group: "expenses",
    title: "ما أكبر 5 مصاريف؟",
    requests: [
      {
        type: "measure",
        measure: "expenses",
        period: "this_month",
        groupBy: "operation",
        sort: "largest",
        limit: 5,
      },
    ],
  },
  {
    id: 36,
    group: "expenses",
    title: "كم دفعت للمشروع من مالي الخاص؟",
    requests: [{ type: "measure", measure: "paid_personally", period: "this_month" }],
  },
  {
    id: 37,
    group: "expenses",
    title: "هل ارتفعت المبيعات مع الإعلانات؟",
    requests: [{ type: "report", report: "ads_and_sales", period: "this_month" }],
  },
  {
    id: 38,
    group: "receivables",
    title: "كم إجمالي المستحقات لي؟",
    requests: [{ type: "measure", measure: "receivables" }],
  },
  {
    id: 39,
    group: "receivables",
    title: "من عليه مستحقات لي؟",
    requests: [{ type: "measure", measure: "receivables", groupBy: "person", sort: "largest" }],
  },
  {
    id: 40,
    group: "receivables",
    title: "ممن أبدأ التحصيل؟",
    requests: [{ type: "measure", measure: "receivables", groupBy: "person", sort: "oldest" }],
  },
  {
    id: 41,
    group: "receivables",
    title: "من تأخر في السداد لي؟",
    requests: [
      {
        type: "measure",
        measure: "receivables",
        filter: { overdueOnly: true },
        groupBy: "person",
        sort: "oldest",
      },
    ],
  },
  {
    id: 42,
    group: "receivables",
    title: "كم المتبقي على [اسم]؟",
    needs: ["personName"],
    requests: [{ type: "measure", measure: "receivables" }],
  },
  {
    id: 43,
    group: "receivables",
    title: "كم المبالغ المحصَّلة هذا الشهر؟",
    requests: [{ type: "measure", measure: "collected", period: "this_month" }],
  },
  {
    id: 44,
    group: "receivables",
    title: "كم الديون المشطوبة؟",
    requests: [{ type: "measure", measure: "written_off", period: "since_start", groupBy: "person" }],
  },
  {
    id: 45,
    group: "payables",
    title: "كم المستحق عليّ، ولمن؟",
    requests: [{ type: "measure", measure: "payables", groupBy: "person", sort: "largest" }],
  },
  {
    id: 46,
    group: "payables",
    title: "ما الدفعات المستحقة هذا الأسبوع؟",
    requests: [
      { type: "measure", measure: "due_payments", period: "this_week", groupBy: "schedule", sort: "oldest" },
    ],
  },
  {
    id: 47,
    group: "payables",
    title: "هل توجد دفعات متأخرة؟",
    requests: [{ type: "measure", measure: "overdue_payments", groupBy: "schedule", sort: "oldest" }],
  },
  {
    id: 48,
    group: "payables",
    title: "هل يغطي الرصيد دفعات هذا الشهر؟",
    requests: [{ type: "report", report: "remaining_after_payments", period: "rest_of_month" }],
  },
  {
    id: 49,
    group: "payables",
    title: "ما الدفعات الشهرية الثابتة؟",
    requests: [
      { type: "measure", measure: "fixed_monthly_payments", groupBy: "schedule", sort: "largest", limit: 20 },
    ],
  },
  {
    id: 50,
    group: "payables",
    title: "كم المبالغ المسددة هذا الشهر؟",
    requests: [{ type: "measure", measure: "debts_paid", period: "this_month" }],
  },
  {
    id: 51,
    group: "payables",
    title: "هل يوجد مبلغ مستحق الرد لزبون؟",
    requests: [{ type: "measure", measure: "refunds_due", groupBy: "person" }],
  },
  {
    id: 52,
    group: "orders",
    title: "ما طلبات اليوم ودفعاته؟",
    requests: [{ type: "report", report: "day_agenda", period: "today" }],
  },
  {
    id: 53,
    group: "orders",
    title: "ما الطلبات القادمة هذا الأسبوع؟",
    requests: [
      {
        type: "measure",
        measure: "orders_count",
        period: "this_week",
        filter: { orderStatus: "open" },
        groupBy: "order",
        sort: "oldest",
        limit: 20,
      },
    ],
  },
  {
    id: 54,
    group: "orders",
    title: "ما الطلبات المتأخرة؟",
    requests: [
      {
        type: "measure",
        measure: "orders_value",
        filter: { orderStatus: "late" },
        groupBy: "order",
        sort: "oldest",
      },
    ],
  },
  {
    id: 55,
    group: "orders",
    title: "ما الطلبات المسلّمة بانتظار الدفع؟",
    requests: [
      {
        type: "measure",
        measure: "orders_value",
        filter: { orderStatus: "unpaid" },
        groupBy: "order",
        sort: "oldest",
      },
    ],
  },
  {
    id: 56,
    group: "orders",
    title: "ما حالة طلب [اسم أو رقم]؟",
    needs: ["personOrOrder"],
    requests: [{ type: "report", report: "order_status" }],
  },
  {
    id: 57,
    group: "orders",
    title: "كم قيمة الطلبات القادمة؟",
    requests: [{ type: "measure", measure: "orders_value", filter: { orderStatus: "open" } }],
  },
  {
    id: 58,
    group: "orders",
    title: "ما نسبة التسليم في الموعد؟",
    requests: [{ type: "measure", measure: "on_time_delivery", period: "this_month" }],
  },
  {
    id: 59,
    group: "orders",
    title: "كم عدد الطلبات الملغاة وقيمتها؟",
    requests: [
      {
        type: "measure",
        measure: "orders_count",
        period: "this_month",
        filter: { orderStatus: "cancelled" },
      },
      {
        type: "measure",
        measure: "orders_value",
        period: "this_month",
        filter: { orderStatus: "cancelled" },
      },
    ],
  },
  {
    id: 60,
    group: "orders",
    title: "هل توجد طلبات بربح متوقع منخفض؟",
    requests: [
      { type: "measure", measure: "orders_count", filter: { orderStatus: "low_margin" }, groupBy: "order" },
    ],
  },
  {
    id: 61,
    group: "products",
    title: "ما المنتجات الأكثر مبيعاً؟",
    requests: [
      { type: "measure", measure: "units_sold", period: "this_month", groupBy: "product", sort: "largest" },
    ],
  },
  {
    id: 62,
    group: "products",
    title: "ما المنتجات الأكثر ربحاً؟",
    requests: [
      {
        type: "measure",
        measure: "product_profit",
        period: "this_month",
        groupBy: "product",
        sort: "largest",
      },
    ],
  },
  {
    id: 63,
    group: "products",
    title: "ما المنتجات الأكثر مبيعاً والأقل ربحاً؟",
    requests: [{ type: "report", report: "popular_low_profit", period: "this_month" }],
  },
  {
    id: 64,
    group: "products",
    title: "كم ربح الوحدة من [منتج]؟",
    needs: ["productId"],
    requests: [{ type: "measure", measure: "unit_profit" }],
  },
  {
    id: 65,
    group: "products",
    title: "ما المنتجات التي لم تُبع منذ شهر؟",
    requests: [{ type: "report", report: "unsold_products", period: "last_30_days" }],
  },
  {
    id: 66,
    group: "products",
    title: "ما أعلى مكوّن تكلفة في هذا المنتج؟",
    needs: ["productId"],
    requests: [{ type: "measure", measure: "component_costs", sort: "largest" }],
  },
  {
    id: 67,
    group: "products",
    title: "كم يصبح الربح إذا ارتفع سعر مكوّن؟",
    needs: ["componentName", "newPriceFils"],
    requests: [{ type: "report", report: "what_if_component" }],
  },
  {
    id: 68,
    group: "products",
    title: "ما السعر المناسب لربح 30%؟",
    needs: ["productId", "markupCenti"],
    requests: [{ type: "report", report: "suggested_price" }],
  },
  {
    id: 69,
    group: "products",
    title: "ما المنتجات التي لم تُحدَّد تكلفتها؟",
    requests: [{ type: "report", report: "products_without_cost" }],
  },
  {
    id: 70,
    group: "people",
    title: "من أكثر الزبائن شراءً؟",
    requests: [
      { type: "measure", measure: "net_sales", period: "since_start", groupBy: "person", sort: "largest" },
    ],
  },
  {
    id: 71,
    group: "people",
    title: "من أكثر الزبائن دفعاً هذا الشهر؟",
    requests: [
      {
        type: "measure",
        measure: "customer_payments",
        period: "this_month",
        groupBy: "person",
        sort: "largest",
      },
    ],
  },
  {
    id: 72,
    group: "people",
    title: "من الزبائن الذين توقفوا عن الطلب؟",
    requests: [{ type: "report", report: "inactive_customers" }],
  },
  {
    id: 73,
    group: "people",
    title: "كم زبوناً كرّر الشراء؟",
    requests: [{ type: "report", report: "repeat_customers", period: "last_12_months" }],
  },
  {
    id: 74,
    group: "people",
    title: "من أكثر الموردين الذين أدفع لهم؟",
    requests: [
      {
        type: "measure",
        measure: "supplier_payments",
        period: "this_month",
        groupBy: "person",
        sort: "largest",
      },
    ],
  },
  {
    id: 75,
    group: "owner",
    title: "كم السحوبات الشخصية هذا الشهر؟",
    requests: [{ type: "measure", measure: "personal_withdrawals", period: "this_month" }],
  },
  {
    id: 76,
    group: "owner",
    title: "هل تجاوزت السحوبات الشخصية الربح؟",
    requests: [{ type: "report", report: "withdrawals_vs_profit", period: "this_month" }],
  },
  {
    id: 77,
    group: "owner",
    title: "كم أودعت في المشروع من مالي الخاص؟",
    requests: [{ type: "measure", measure: "owner_deposits", period: "since_start" }],
  },
  {
    id: 78,
    group: "owner",
    title: "كم صافي قيمة المشروع؟",
    requests: [{ type: "measure", measure: "net_worth" }],
  },
  {
    id: 79,
    group: "owner",
    title: "ما مصادر صافي قيمة المشروع؟",
    requests: [{ type: "report", report: "net_worth_sources" }],
  },
  {
    id: 80,
    group: "overview",
    title: "ما الوضع المالي للمشروع؟",
    requests: [{ type: "report", report: "situation", period: "this_month" }],
  },
  {
    id: 81,
    group: "overview",
    title: "ما أهم إجراء اليوم؟",
    requests: [{ type: "report", report: "priorities", period: "today" }],
  },
  {
    id: 82,
    group: "overview",
    title: "ما الأمور التي تتطلب انتباهي؟",
    requests: [{ type: "report", report: "priorities", period: "today" }],
  },
  {
    id: 83,
    group: "overview",
    title: "ملخص هذا الأسبوع",
    requests: [{ type: "report", report: "period_summary", period: "this_week" }],
  },
  {
    id: 84,
    group: "overview",
    title: "هل بيانات المشروع مكتملة؟",
    requests: [{ type: "report", report: "data_gaps" }],
  },
  {
    id: 85,
    group: "sales",
    title: "كم مبيعات هذا الشهر؟",
    requests: [{ type: "measure", measure: "sales", period: "this_month" }],
  },
  {
    id: 86,
    group: "sales",
    title: "كم متوسط المبيعات اليومية؟",
    requests: [{ type: "measure", measure: "sales", period: "this_month", average: "day" }],
  },
  {
    id: 87,
    group: "products",
    title: "كم بعت من [منتج] هذا الشهر؟",
    needs: ["productId"],
    requests: [
      { type: "measure", measure: "units_sold", period: "this_month" },
      { type: "measure", measure: "product_sales", period: "this_month" },
    ],
  },
  {
    id: 88,
    group: "people",
    title: "ماذا اشترى [اسم]؟",
    needs: ["personName"],
    requests: [
      { type: "measure", measure: "net_sales", period: "since_start", groupBy: "product", sort: "largest" },
    ],
  },
  {
    id: 89,
    group: "people",
    title: "كم زبوناً جديداً هذا الشهر؟",
    requests: [{ type: "report", report: "new_customers", period: "this_month" }],
  },
  {
    id: 90,
    group: "products",
    title: "ما المنتجات التي تستخدم [مكوّن]؟",
    needs: ["componentName"],
    requests: [{ type: "report", report: "component_usage" }],
  },
  {
    id: 91,
    group: "payables",
    title: "ما الدفعات المسجّلة للشهر القادم؟",
    requests: [
      {
        type: "measure",
        measure: "due_payments",
        period: "next_month",
        groupBy: "schedule",
        sort: "oldest",
        limit: 20,
      },
    ],
  },
  {
    id: 92,
    group: "overview",
    title: "ما آخر عملية سجّلتها؟",
    requests: [{ type: "report", report: "last_operation" }],
  },
];
