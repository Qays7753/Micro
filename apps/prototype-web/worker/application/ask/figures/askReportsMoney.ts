/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير المال والرصيد —
 * المعادلات من 3-CALCULATIONS §4–5 فوق أرقام المقاييس نفسها (measureOutcome)
 * وقيود اللقطة، فلا صيغة ثانية للمبيعات ولا للربح.
 *
 *  remaining_after_payments / big_purchase («شراء كبير»): الرصيد − كل ما هو
 *    مفتوح ويستحق حتى آخر الفترة ومعه ما فات موعده (قاعدة «يبقى بعدها» §2.5)
 *    − المبلغ. صندوق مجهول: balanceFils وremainingFils null (لا رقم جزئي).
 *  profit_vs_balance (§4 «5»): تغيّر الرصيد = صافي الربح − Δالمستحقات لك +
 *    Δما عليك + Δالدفعات المقدمة + إيداع المالك − السحب + الفرق غير المفسَّر
 *    + الافتتاح المُدخل في الفترة. الصفوف بإشارة أثرها على الرصيد، والتي
 *    أنقصته أولاً الأكبر أولاً؛ مجموع الصفوف مع الربح = التغيّر بالفلس.
 *  recurring_cost («مصروف متكرر»): متوسط ربح آخر 3 أشهر كاملة − المبلغ؛
 *    بأقل من 3 أشهر كاملة: غير معروف (no_data_in_period).
 *  profit_reason / kept_of_ten / withdrawals_vs_profit / net_worth_sources /
 *  period_summary: من أرقام اللوحة (periodComparison، perTenRatio، المصادر).
 */
import type { AskFigureAnswer, AskGap, AskReportParams } from "../../../../../../src/domain/ask/index.js";
import { periodRangeOf, type PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { localDateMonthEnd, localDatePlusMonthsClamped } from "../../../../../../src/domain/shared/index.js";
import { divFils } from "../../../../../../src/domain/manage/money/index.js";
import { measureOutcome } from "./askMeasures.js";
import {
  echoOf,
  monthRangeOf,
  needsInput,
  reportAnswer,
  type Facts,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";

/** رقم مقياس في فترة (null إن كان مجهولاً) — التعريف الواحد. */
function measureOf(
  input: ReportInput,
  measure: string,
  range: PeriodRange | null,
  filter: AskReportParams & Record<string, unknown> = {},
): number | null {
  return measureOutcome(measure as never, input.call, range, filter).amount;
}

/** Σ حساب في الفترة (كل القيود؛ المرايا تتلاشى) — لتغيّر المستحقات. */
function accountChange(input: ReportInput, account: string, range: PeriodRange): number {
  let total = 0;
  for (const p of input.call.d.s.postings) {
    if (p.account === account && p.effective_on >= range.from && p.effective_on <= range.to)
      total += Number(p.delta_minor);
  }
  return total;
}

/** الدفعات المفتوحة حتى آخر الفترة (ومعه ما فات موعده)، أو داخلها إن انتهت. */
function openDues(input: ReportInput, range: PeriodRange) {
  const today = input.call.today;
  return input.call.paymentDates.rows
    .filter(r => (range.to >= today ? r.dueOn <= range.to : r.dueOn >= range.from && r.dueOn <= range.to))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.name.localeCompare(b.name));
}

function pick(names: readonly string[], all: Facts): Facts {
  return Object.fromEntries(names.map(name => [name, all[name] ?? null]));
}

function afterPayments(input: ReportInput): AskFigureAnswer {
  const range = input.range ?? monthRangeOf(input.call);
  const dues = openDues(input, range);
  const dueFils = dues.reduce((sum, r) => sum + r.amountFils, 0);
  const balanceFils = measureOf(input, "balance", null);
  const amountFils = input.params.amountFils ?? 0;
  const remainingFils = balanceFils === null ? null : balanceFils - dueFils - amountFils;
  return reportAnswer(input, {
    facts: pick(input.factNames, { amountFils, balanceFils, dueFils, remainingFils }),
    value: remainingFils,
    status: balanceFils === null ? "unknown" : "ok",
    itemsCount: dues.length,
    rows: dues.map(r => ({
      key: r.scheduleId ?? r.lineId ?? "due",
      label: r.name.length > 0 ? r.name : null,
      value: { unit: "fils" as const, amount: r.amountFils },
      on: r.dueOn,
    })),
    period: input.echo ?? echoOf(range),
  });
}

export const remainingAfterPayments: ReportFn = afterPayments;

export const bigPurchase: ReportFn = input =>
  input.params.amountFils === undefined ? needsInput(["amountFils"], input) : afterPayments(input);

export const recurringCost: ReportFn = input => {
  if (input.params.amountFils === undefined) return needsInput(["amountFils"], input);
  const call = input.call;
  const current = monthRangeOf(call);
  const firstOfWindow = localDatePlusMonthsClamped(current.from, -3);
  /* أقل من 3 أشهر كاملة مسجلة — لا متوسط (يُذكر أول يوم مسجل). */
  const previousMonth = localDatePlusMonthsClamped(current.from, -1) ?? current.from;
  const windowEnd = periodRangeOf("month", previousMonth).to;
  if (firstOfWindow === null || call.d.s.firstDate > firstOfWindow) {
    const gap: AskGap = { kind: "no_data_in_period", firstOn: call.d.s.firstDate };
    return reportAnswer(input, {
      facts: { amountFils: input.params.amountFils, averageProfitFils: null, remainingFils: null },
      value: null,
      status: "unknown",
      extraGaps: [gap],
      period: input.echo ?? echoOf({ kind: "range", from: firstOfWindow ?? current.from, to: windowEnd }),
    });
  }
  let total = 0;
  for (let back = 3; back >= 1; back -= 1) {
    const from = localDatePlusMonthsClamped(current.from, -back) ?? current.from;
    const to = periodRangeOf("month", from).to;
    total += measureOf(input, "net_profit", { kind: "range", from, to }) ?? 0;
  }
  const averageProfitFils = divFils(total, 3);
  const remainingFils = averageProfitFils - input.params.amountFils;
  return reportAnswer(input, {
    facts: { amountFils: input.params.amountFils, averageProfitFils, remainingFils },
    value: remainingFils,
    itemsCount: 3,
    period: input.echo ?? echoOf({ kind: "range", from: firstOfWindow, to: windowEnd }),
  });
};

export const profitVsBalance: ReportFn = input => {
  const call = input.call;
  const range = input.range ?? monthRangeOf(call);
  const netProfitFils = measureOf(input, "net_profit", range) ?? 0;
  let balanceChangeFils = 0;
  let openingAdded = 0;
  let boxBefore: number | null = call.figuresFor(null).flags.unknownBalance ? null : 0;
  for (const p of call.d.s.postings) {
    const delta = Number(p.delta_minor);
    if (p.account === "OPEN" && p.effective_on >= range.from && p.effective_on <= range.to)
      openingAdded += delta;
    if (p.account !== "BOX") continue;
    if (p.effective_on < range.from) {
      if (boxBefore !== null) boxBefore += delta;
    } else if (p.effective_on <= range.to) {
      balanceChangeFils += delta;
    }
  }
  const parts: Array<[string, number]> = [
    ["receivables", -accountChange(input, "AR", range)],
    ["payables", accountChange(input, "AP", range)],
    ["prepayments", accountChange(input, "PRE", range)],
    ["owner_deposits", measureOf(input, "owner_deposits", range) ?? 0],
    ["personal_withdrawals", -(measureOf(input, "personal_withdrawals", range) ?? 0)],
    ["unexplained_difference", measureOf(input, "unexplained_difference", range) ?? 0],
    ["opening_balance", openingAdded],
  ];
  /* الأجزاء التي أنقصت الرصيد أولاً (الأكبر أولاً)، ثم التي زادته. */
  const rank = (amount: number) => (amount < 0 ? 0 : 1);
  const shown = parts
    .filter(([, amount]) => amount !== 0)
    .sort((a, b) => rank(a[1]) - rank(b[1]) || Math.abs(b[1]) - Math.abs(a[1]));
  return reportAnswer(input, {
    facts: { netProfitFils, balanceChangeFils, openingBalanceFils: boxBefore },
    value: balanceChangeFils,
    itemsCount: shown.length,
    rows: shown.map(([key, amount]) => ({ key, label: null, value: { unit: "fils" as const, amount } })),
    period: input.echo ?? echoOf(range),
  });
};

export const profitReason: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const comparison = input.call.figuresFor(range).periodComparison;
  if (comparison === null) {
    const gap: AskGap = { kind: "no_data_in_period", firstOn: input.call.d.s.firstDate };
    return reportAnswer(input, {
      facts: { currentFils: measureOf(input, "net_profit", range), previousFils: null, changeFils: null },
      value: null,
      status: "unknown",
      extraGaps: [gap],
      period: input.echo ?? echoOf(range),
    });
  }
  const { currentFils, previousFils } = comparison.netProfit;
  return reportAnswer(input, {
    facts: { currentFils, previousFils, changeFils: currentFils - previousFils },
    value: currentFils - previousFils,
    itemsCount: 2,
    period: input.echo ?? echoOf(range),
  });
};

export const keptOfTen: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const ratio = input.call.figuresFor(range).perTenRatio;
  /* من كل 10 دنانير: الأعشار × 100 فلس؛ خسارة أو بلا مبيعات: لا رقم (كما في الشاشة). */
  const keptFils = ratio.kind === "ratio" ? ratio.tenths * 100 : null;
  return reportAnswer(input, {
    facts: { keptFils },
    value: keptFils,
    status: keptFils === null ? "no_data" : "ok",
    itemsCount: keptFils === null ? 0 : 1,
    period: input.echo ?? echoOf(range),
  });
};

export const withdrawalsVsProfit: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const withdrawalsFils = measureOf(input, "personal_withdrawals", range) ?? 0;
  const netProfitFils = measureOf(input, "net_profit", range) ?? 0;
  return reportAnswer(input, {
    facts: { withdrawalsFils, netProfitFils, differenceFils: netProfitFils - withdrawalsFils },
    value: netProfitFils - withdrawalsFils,
    itemsCount: 2,
    period: input.echo ?? echoOf(range),
  });
};

export const netWorthSources: ReportFn = input => {
  const sources = input.call.figuresFor(null).netWorthSources;
  const rows: Array<[string, number | null]> = [
    ["opening", sources.openingFils],
    ["owner_deposits", sources.ownerDepositsFils],
    ["personal_withdrawals", -sources.ownerWithdrawalsFils],
    ["net_profit", sources.netProfitSinceStartFils],
    ["unexplained_difference", sources.unexplainedFils],
  ];
  return reportAnswer(input, {
    facts: { netWorthFils: sources.totalFils },
    value: sources.totalFils,
    status: sources.totalFils === null ? "unknown" : "ok",
    itemsCount: rows.length,
    rows: rows.flatMap(([key, amount]) =>
      amount === null || amount === 0 ? [] : [{ key, label: null, value: { unit: "fils" as const, amount } }],
    ),
    period: null,
  });
};

export const periodSummary: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const netSalesFils = measureOf(input, "net_sales", range) ?? 0;
  const expensesFils = measureOf(input, "expenses", range) ?? 0;
  const deliveredCount = measureOf(input, "orders_count", range, { orderStatus: "delivered" }) ?? 0;
  return reportAnswer(input, {
    facts: {
      netSalesFils,
      expensesFils,
      netProfitFils: netSalesFils - expensesFils,
      deliveredCount,
      balanceFils: measureOf(input, "balance", null),
    },
    value: netSalesFils - expensesFils,
    itemsCount: deliveredCount,
    period: input.echo ?? echoOf(range),
  });
};
