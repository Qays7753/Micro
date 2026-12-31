/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): موزّع التقارير — كل تقرير في
 * ASK_REPORT_FACTS (32) بدالته، بأسماء حقائقه حرفياً ومفاتيح صفوفه من
 * ASK_REPORT_ROW_KEYS. الفترة الافتراضية: الشهر الحالي (معلن) إلا تقارير
 * الوضع التي لا فترة لها، و«كرّر الشراء» آخر 12 شهراً. شرط ناقص يعيد
 * «غير معروف» مع سببه في gaps، لا رقماً تقريبياً.
 */
import type {
  AskFigureAnswer,
  AskPeriod,
  AskReportName,
  AskReportRequest,
} from "../../../../../../src/domain/ask/index.js";
import { ASK_REPORT_FACTS } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { commonGaps } from "./askGaps.js";
import { askPeriodEcho, askRangeOf, badRequest } from "./askPeriods.js";
import {
  lastTwelveMonths,
  monthRangeOf,
  reportAnswer,
  validateParams,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";
import type { AskCall } from "./askCall.js";
import {
  keptOfTen,
  netWorthSources,
  periodSummary,
  profitReason,
  profitVsBalance,
  recurringCost,
  remainingAfterPayments,
  bigPurchase,
  withdrawalsVsProfit,
} from "./askReportsMoney.js";
import {
  adsAndSales,
  breakEven,
  largePurchases,
  lastOperation,
  lastReconciliation,
  negativeBalanceMoves,
  nextMonthRecorded,
} from "./askReportsState.js";
import { orderStatus, popularLowProfit, unsoldProducts } from "./askReportsOrders.js";
import {
  bulkSale,
  componentUsage,
  productsWithoutCost,
  suggestedPrice,
  whatIfComponent,
  whatIfPrice,
} from "./askReportsProducts.js";
import {
  dataGaps,
  dayAgenda,
  inactiveCustomers,
  newCustomers,
  priorities,
  repeatCustomers,
  situation,
} from "./askReportsPeople.js";

interface ReportSpec {
  fn: ReportFn;
  /** الفترة الافتراضية للتقرير: الشهر الحالي، اليوم، آخر 12 شهراً، أو لا
   * فترة له (وضع اليوم). */
  period: "month" | "day" | "twelve_months" | "none";
}

const REPORTS: Record<AskReportName, ReportSpec> = {
  remaining_after_payments: { fn: remainingAfterPayments, period: "month" },
  profit_vs_balance: { fn: profitVsBalance, period: "month" },
  last_reconciliation: { fn: lastReconciliation, period: "none" },
  negative_balance_moves: { fn: negativeBalanceMoves, period: "month" },
  profit_reason: { fn: profitReason, period: "month" },
  kept_of_ten: { fn: keptOfTen, period: "month" },
  large_purchases: { fn: largePurchases, period: "month" },
  break_even: { fn: breakEven, period: "month" },
  ads_and_sales: { fn: adsAndSales, period: "month" },
  day_agenda: { fn: dayAgenda, period: "day" },
  order_status: { fn: orderStatus, period: "none" },
  popular_low_profit: { fn: popularLowProfit, period: "month" },
  unsold_products: { fn: unsoldProducts, period: "none" },
  products_without_cost: { fn: productsWithoutCost, period: "none" },
  component_usage: { fn: componentUsage, period: "none" },
  what_if_component: { fn: whatIfComponent, period: "none" },
  what_if_price: { fn: whatIfPrice, period: "none" },
  suggested_price: { fn: suggestedPrice, period: "none" },
  inactive_customers: { fn: inactiveCustomers, period: "none" },
  repeat_customers: { fn: repeatCustomers, period: "twelve_months" },
  new_customers: { fn: newCustomers, period: "month" },
  withdrawals_vs_profit: { fn: withdrawalsVsProfit, period: "month" },
  net_worth_sources: { fn: netWorthSources, period: "none" },
  situation: { fn: situation, period: "month" },
  priorities: { fn: priorities, period: "none" },
  period_summary: { fn: periodSummary, period: "month" },
  data_gaps: { fn: dataGaps, period: "none" },
  last_operation: { fn: lastOperation, period: "none" },
  bulk_sale: { fn: bulkSale, period: "none" },
  big_purchase: { fn: bigPurchase, period: "month" },
  recurring_cost: { fn: recurringCost, period: "none" },
  next_month_recorded: { fn: nextMonthRecorded, period: "none" },
};

/** أسماء التقارير المعلنة في العقد — حارس أن الجدول كامل بلا زيادة. */
export function reportNamesMatchContract(): boolean {
  const declared = Object.keys(ASK_REPORT_FACTS).sort();
  const built = Object.keys(REPORTS).sort();
  return declared.length === built.length && declared.every((name, i) => name === built[i]);
}

/** جواب طلب تقرير واحد (طلب متحقق الشكل). */
export function answerReport(call: AskCall, index: number, request: AskReportRequest): AskFigureAnswer {
  const name = request.report;
  if (typeof name !== "string" || !(name in ASK_REPORT_FACTS))
    badRequest(index, "unknown_report", { report: name });
  const spec = REPORTS[name as AskReportName];
  const params = validateParams(request.params, index);
  const given = askRangeOf(request.period, call.today, index);
  const hasPeriod = spec.period !== "none";
  const day = { kind: "range" as const, from: call.today, to: call.today };
  const defaultRange =
    spec.period === "twelve_months"
      ? lastTwelveMonths(call)
      : spec.period === "month"
        ? monthRangeOf(call)
        : spec.period === "day"
          ? day
          : null;
  const range = hasPeriod ? (given ?? defaultRange) : given;
  let echo: AskPeriod | null = askPeriodEcho(request.period);
  if (echo === null && range !== null) {
    echo = {
      kind: spec.period === "month" ? "month" : spec.period === "day" ? "day" : "range",
      from: range.from,
      to: range.to,
    };
  }
  const gaps = commonGaps(call, hasPeriod ? range : null, hasPeriod && range !== null);
  /* الفترة كلها قبل أول يوم مسجَّل: لا بيانات فيها — لا أصفاراً. */
  if (hasPeriod && range !== null && range.to < call.d.s.firstDate) {
    return reportAnswer(
      { call, index, range, params, echo, factNames: ASK_REPORT_FACTS[name as AskReportName], gaps },
      {
        facts: Object.fromEntries(ASK_REPORT_FACTS[name as AskReportName].map(f => [f, null])),
        value: null,
        status: "no_data",
        extraGaps: [{ kind: "no_data_in_period", firstOn: call.d.s.firstDate }],
        period: echo,
      },
    );
  }
  const input: ReportInput = {
    call,
    index,
    range,
    params,
    echo,
    factNames: ASK_REPORT_FACTS[name as AskReportName],
    gaps,
  };
  return spec.fn(input);
}
