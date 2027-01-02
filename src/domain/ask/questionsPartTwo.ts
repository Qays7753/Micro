/** الأسئلة من 47 إلى 92. القائمة كاملة في questions.ts. */
import type { AskQuestion } from "./questions.js";

export const ASK_QUESTIONS_PART_TWO: readonly AskQuestion[] = [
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
    title: "كم عدد الطلبات التي أُلغيت وقيمتها؟",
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
    title: "كم أودعت في المشروع من مالي الشخصي؟",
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
