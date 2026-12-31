/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تحقق الطلب — كل حقل بنوعه
 * من العقد، ولا حقل مجهول ولا تصفية لا تُطبَّق بصمت (تصفية مُهملة = رقم
 * خاطئ). ما لا معنى له (تقسيم لا يناسب المقياس، مقارنة بلا فترة) يرمي
 * bad_request واضحاً برقم الطلب وسببه.
 */
import type {
  AskFigureRequest,
  AskFilter,
  AskGroupBy,
  AskMeasure,
  AskMeasureRequest,
  AskPeriod,
  AskReportRequest,
} from "../../../../../../src/domain/ask/index.js";
import { MEASURE_KIND } from "./askMeasures.js";
import { badRequest } from "./askPeriods.js";

export const GROUP_BYS: readonly AskGroupBy[] = [
  "day",
  "weekday",
  "week",
  "month",
  "category",
  "person",
  "product",
  "box",
  "operation",
  "order",
  "schedule",
];
/** الترتيب كما في العقد (حقل sort). */
export type AskSort = NonNullable<AskMeasureRequest["sort"]>;
const SORTS: readonly AskSort[] = ["largest", "smallest", "newest", "oldest"];
export const PERIOD_KINDS: readonly AskPeriod["kind"][] = [
  "day",
  "week",
  "month",
  "year",
  "range",
  "last_days",
  "since_start",
];
const ORDER_STATUSES: readonly string[] = ["delivered", "open", "late", "cancelled", "unpaid", "low_margin"];

/** مقاييس تسرد صفوفها بلا تقسيم (الوضع والمواعيد والمكونات). */
export const LIST_MEASURES: ReadonlySet<AskMeasure> = new Set([
  "balance",
  "receivables",
  "payables",
  "refunds_due",
  "open_prepayments",
  "due_payments",
  "overdue_payments",
  "fixed_monthly_payments",
  "component_costs",
]);

/** مقاييس لا شخص لها: تصفية الاسم عليها لا معنى لها. */
const NO_PERSON_MEASURES: ReadonlySet<AskMeasure> = new Set([
  "net_worth",
  "balance",
  "due_payments",
  "overdue_payments",
  "fixed_monthly_payments",
  "unit_price",
  "unit_cost",
  "unit_profit",
]);

/** التقسيمات المسموحة لكل مقياس — ما لا يناسبه bad_request. */
export function groupingAllowed(measure: AskMeasure, groupBy: AskGroupBy): boolean {
  const kind = MEASURE_KIND[measure];
  const time = groupBy === "day" || groupBy === "weekday" || groupBy === "week" || groupBy === "month";
  /* المعدل والنسبة لا يُجمعان في دلاء، فلا يُقسَّمان بالزمن. */
  if (time) {
    return kind === "money" || ["orders_count", "orders_value", "due_payments"].includes(measure);
  }
  if (groupBy === "person") {
    return (
      kind === "money" || ["receivables", "payables", "refunds_due", "open_prepayments"].includes(measure)
    );
  }
  if (groupBy === "category")
    return measure === "expenses" || measure === "cash_out" || measure === "paid_personally";
  if (groupBy === "box") return measure === "balance" || measure === "cash_in" || measure === "cash_out";
  if (groupBy === "operation") return kind === "money";
  /* صفوف المنتج صافي إيراده: ليست ربحاً صافياً ولا مرتجعاً (product_profit
   * هو ربح المنتج). */
  if (groupBy === "product") {
    return ["sales", "net_sales", "units_sold", "product_sales", "product_profit"].includes(measure);
  }
  if (groupBy === "order")
    return measure === "orders_count" || measure === "orders_value" || measure === "open_prepayments";
  if (groupBy === "schedule") return kind === "schedule";
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validatePeriod(period: unknown, index: number, field: string): void {
  if (!isRecord(period) || !PERIOD_KINDS.includes(period.kind as AskPeriod["kind"]))
    badRequest(index, "invalid_period", { field });
  if (typeof period.to !== "string") badRequest(index, "invalid_period", { field });
  if (period.from !== null && typeof period.from !== "string") badRequest(index, "invalid_period", { field });
}

const FILTER_TYPES: Record<string, "string" | "number" | "boolean"> = {
  box: "string",
  category: "string",
  personName: "string",
  productId: "string",
  componentName: "string",
  orderStatus: "string",
  orderNumber: "number",
  overdueOnly: "boolean",
};

/** تحقق طلب مقياس: الأنواع والتعدادات وقواعد الملاءمة. */
export function validateMeasureRequest(request: AskMeasureRequest, index: number): void {
  const measure = request.measure;
  const kind = MEASURE_KIND[measure];
  const filter: AskFilter = request.filter ?? {};
  if (request.groupBy !== undefined) {
    if (!GROUP_BYS.includes(request.groupBy)) badRequest(index, "unknown_group_by");
    if (!groupingAllowed(measure, request.groupBy))
      badRequest(index, "group_by_not_for_measure", { measure, groupBy: request.groupBy });
  }
  if (request.sort !== undefined && !SORTS.includes(request.sort)) badRequest(index, "unknown_sort");
  if (request.average !== undefined && request.average !== "day") badRequest(index, "unknown_average");
  if (
    request.limit !== undefined &&
    (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > 100)
  ) {
    badRequest(index, "limit_out_of_range");
  }
  if (request.limit !== undefined && request.groupBy === undefined && !LIST_MEASURES.has(measure)) {
    badRequest(index, "limit_needs_grouping");
  }
  if (request.period !== undefined) validatePeriod(request.period, index, "period");
  if (
    request.compare !== undefined &&
    request.compare !== "previous" &&
    request.compare !== "same_last_year"
  ) {
    validatePeriod(request.compare, index, "compare");
  }
  if (kind === "position" && request.period !== undefined) badRequest(index, "position_has_no_period");
  if (request.compare !== undefined && (kind === "position" || measure === "fixed_monthly_payments"))
    badRequest(index, "compare_needs_period");
  if (
    request.average !== undefined &&
    (kind === "position" || measure === "on_time_delivery" || measure === "fixed_monthly_payments")
  ) {
    badRequest(index, "average_not_for_measure", { measure });
  }
  if (filter.overdueOnly !== undefined && measure !== "receivables")
    badRequest(index, "overdue_only_for_receivables");
  if ((filter.orderStatus !== undefined || filter.orderNumber !== undefined) && kind !== "order")
    badRequest(index, "order_filters_only_for_orders");
  if (filter.orderStatus !== undefined && !ORDER_STATUSES.includes(filter.orderStatus))
    badRequest(index, "unknown_order_status");
  if (filter.componentName !== undefined && measure !== "component_costs")
    badRequest(index, "component_only_for_component_costs");
  if (filter.category !== undefined && !["expenses", "cash_out", "paid_personally"].includes(measure))
    badRequest(index, "category_not_for_measure");
  if (filter.box !== undefined && filter.box !== "cash" && filter.box !== "account")
    badRequest(index, "unknown_box");
  if (filter.box !== undefined && !["balance", "cash_in", "cash_out"].includes(measure))
    badRequest(index, "box_not_for_measure");
  if (filter.productId !== undefined && kind !== "product" && kind !== "order")
    badRequest(index, "product_not_for_measure");
  if (filter.personName !== undefined && NO_PERSON_MEASURES.has(measure))
    badRequest(index, "person_not_for_measure");
}

/** تحقق طلب واحد من العقد (مقياس أو تقرير) والحقول المجهولة مرفوضة. */
export function validateRequest(request: unknown, index: number): AskFigureRequest {
  if (!isRecord(request)) badRequest(index, "request_not_object");
  const allowed = new Set([
    "type",
    "measure",
    "report",
    "period",
    "filter",
    "groupBy",
    "compare",
    "average",
    "sort",
    "limit",
    "params",
  ]);
  for (const key of Object.keys(request))
    if (!allowed.has(key)) badRequest(index, "unknown_field", { field: key });
  if (request.type === "report") {
    if (typeof request.report !== "string") badRequest(index, "report_name_missing");
    if (request.params !== undefined && !isRecord(request.params)) badRequest(index, "params_not_object");
    const report = request as unknown as AskReportRequest;
    if (report.period !== undefined) validatePeriod(report.period, index, "period");
    return report;
  }
  if (request.type !== "measure") badRequest(index, "unknown_type");
  if (typeof request.measure !== "string" || !(request.measure in MEASURE_KIND))
    badRequest(index, "unknown_measure");
  if (request.filter !== undefined) {
    if (!isRecord(request.filter)) badRequest(index, "filter_not_object");
    for (const [key, value] of Object.entries(request.filter)) {
      const type = FILTER_TYPES[key];
      if (type === undefined) badRequest(index, "unknown_filter_field", { field: key });
      if (typeof value !== type) badRequest(index, "filter_field_type", { field: key });
    }
  }
  const measure = request as unknown as AskMeasureRequest;
  validateMeasureRequest(measure, index);
  return measure;
}
