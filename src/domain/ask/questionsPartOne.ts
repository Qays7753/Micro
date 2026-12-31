/** الأسئلة من 1 إلى 46. القائمة كاملة في questions.ts. */
import type { AskQuestion } from "./questions.js";

export const ASK_QUESTIONS_PART_ONE: readonly AskQuestion[] = [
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
];
