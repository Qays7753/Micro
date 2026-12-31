/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير الأشخاص والصورة
 * الكاملة (3-CALCULATIONS §4 «70–73» و§5) —
 *  inactive_customers («72»): له طلبان مسلّمان على الأقل، ولا طلب مفتوح، ومضى
 *    على آخر طلب أكثر من 45 يوماً وأكثر من ضعف المدة المعتادة بين طلباته.
 *  repeat_customers («73»): من لهم طلبان مسلّمان أو أكثر ÷ كل الأسماء في آخر
 *    12 شهراً؛ يلزم 10 أسماء وأقل من ذلك يُعرض العدد فقط (ratioCenti null).
 *  new_customers («89»): أول طلب مسلَّم بهذا الاسم يقع في الفترة.
 *  day_agenda: طلبات اليوم ودفعاته.
 *  situation (§5 «80») بترتيبه: الرصيد لا يغطي دفعات الشهر «صعب»؛ الشهر
 *    خاسر «خسارة»؛ أمر من الأولويات «يحتاج متابعة»؛ وإلا «جيد»؛ رصيد افتتاحي
 *    ناقص: «غير معروف» ولا حكم.
 *  priorities (§5): بالترتيب وأسماء ASK_REPORT_ROW_KEYS حرفياً.
 *  data_gaps («84»): عدد أنواع النقص في البيانات.
 */
import type { AskGap } from "../../../../../../src/domain/ask/index.js";
import { periodRangeOf, type PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { localDateDayNumber, localDatePlusDays } from "../../../../../../src/domain/shared/index.js";
import { percentCentiOf } from "../../manage/readModel.js";
import { measureOutcome } from "./askMeasures.js";
import {
  lastTwelveMonths,
  reportAnswer,
  type Facts,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";
import { reconciliationDueIn } from "./askReportsState.js";
import { nameKey } from "./askUnits.js";

function measureOf(
  input: ReportInput,
  measure: string,
  range: PeriodRange | null,
  filter: Record<string, unknown> = {},
): number | null {
  return measureOutcome(measure as never, input.call, range, filter).amount;
}

function pick(names: readonly string[], all: Facts): Facts {
  return Object.fromEntries(names.map(name => [name, all[name] ?? null]));
}

function daysBetween(from: string, to: string): number {
  return (localDateDayNumber(to) ?? 0) - (localDateDayNumber(from) ?? 0);
}

interface PersonOrders {
  deliveredOn: string[];
  open: number;
}

/** طلبات كل اسم (بعد توحيد الاسم): مسلَّمة بتسليمها، والمفتوحة عددها. */
function ordersByName(input: ReportInput): Map<string, PersonOrders> {
  const byName = new Map<string, PersonOrders>();
  for (const row of input.call.figuresFor(null).salesList) {
    if (row.status === "cancelled") continue;
    const key = nameKey(row.customerName);
    if (key === null) continue;
    const entry = byName.get(key) ?? { deliveredOn: [], open: 0 };
    if (row.deliveredOn === null) entry.open += 1;
    else entry.deliveredOn.push(row.deliveredOn);
    byName.set(key, entry);
  }
  return byName;
}

const INACTIVE_DAYS = 45;
const OLD_RECEIVABLE_DAYS = 14;
const MIN_NAMES_FOR_RATIO = 10;

export const inactiveCustomers: ReportFn = input => {
  const today = input.call.today;
  const inactive: Array<[string, number]> = [];
  for (const [key, orders] of ordersByName(input)) {
    if (orders.deliveredOn.length < 2 || orders.open > 0) continue;
    const sorted = [...orders.deliveredOn].sort();
    const first = sorted[0]!;
    const last = sorted.at(-1)!;
    const since = daysBetween(last, today);
    const usualGap = daysBetween(first, last) / (sorted.length - 1);
    if (since > INACTIVE_DAYS && since > 2 * usualGap) inactive.push([key, sorted.length]);
  }
  const names = [...input.call.d.s.sales];
  return reportAnswer(input, {
    facts: { customersCount: inactive.length },
    value: inactive.length,
    unit: "count",
    itemsCount: inactive.length,
    rows: inactive
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => {
        const label = names.find(s => nameKey(s.customer_name) === key)?.customer_name ?? key;
        return {
          key,
          label,
          value: { unit: "count" as const, amount: count },
          open: { kind: "person" as const, id: key },
        };
      }),
  });
};

export const repeatCustomers: ReportFn = input => {
  const range = input.range ?? lastTwelveMonths(input.call);
  const inPeriod = new Map<string, number>();
  for (const row of input.call.figuresFor(range).salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null || row.deliveredOn < range.from) continue;
    const key = nameKey(row.customerName);
    if (key === null) continue;
    inPeriod.set(key, (inPeriod.get(key) ?? 0) + 1);
  }
  const allCount = inPeriod.size;
  const repeatCount = [...inPeriod.values()].filter(count => count >= 2).length;
  const enough = allCount >= MIN_NAMES_FOR_RATIO;
  const ratioCenti = enough ? percentCentiOf(repeatCount, allCount) : null;
  return reportAnswer(input, {
    facts: { repeatCount, allCount, ratioCenti },
    value: repeatCount,
    unit: "count",
    itemsCount: allCount,
    /* أقل من 10 أسماء: العدد فقط، والنسبة فارغة. */
    period: input.echo ?? { kind: "range", from: range.from, to: range.to },
  });
};

export const newCustomers: ReportFn = input => {
  const range = input.range ?? periodRangeOf("month", input.call.today);
  const firstDelivered = new Map<string, string>();
  for (const row of input.call.figuresFor({ kind: "since_start", from: "0001-01-01", to: input.call.today })
    .salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null) continue;
    const key = nameKey(row.customerName);
    if (key === null) continue;
    const known = firstDelivered.get(key);
    if (known === undefined || row.deliveredOn < known) firstDelivered.set(key, row.deliveredOn);
  }
  const fresh = [...firstDelivered.entries()].filter(([, on]) => on >= range.from && on <= range.to);
  return reportAnswer(input, {
    facts: { customersCount: fresh.length },
    value: fresh.length,
    unit: "count",
    itemsCount: fresh.length,
    rows: fresh.map(([key, on]) => ({
      key,
      label: [...input.call.d.s.sales].find(s => nameKey(s.customer_name) === key)?.customer_name ?? key,
      value: { unit: "count" as const, amount: 1 },
      on,
      open: { kind: "person" as const, id: key },
    })),
    period: input.echo ?? { kind: "range", from: range.from, to: range.to },
  });
};

export const dayAgenda: ReportFn = input => {
  const range = input.range ?? { kind: "range", from: input.call.today, to: input.call.today };
  const orders = input.call
    .figuresFor(null)
    .salesList.filter(
      r =>
        r.status !== "cancelled" &&
        r.deliveredOn === null &&
        r.plannedDeliveryOn >= range.from &&
        r.plannedDeliveryOn <= range.to,
    );
  const payments = input.call.paymentDates.rows.filter(r => r.dueOn >= range.from && r.dueOn <= range.to);
  const ordersFils = orders.reduce((sum, r) => sum + (r.finalPriceFils ?? 0), 0);
  const paymentsFils = payments.reduce((sum, r) => sum + r.amountFils, 0);
  return reportAnswer(input, {
    facts: { ordersCount: orders.length, ordersFils, paymentsCount: payments.length, paymentsFils },
    value: ordersFils,
    itemsCount: orders.length + payments.length,
    rows: [
      ...orders.map(r => ({
        key: r.id,
        label: r.titleText,
        value: { unit: "fils" as const, amount: r.finalPriceFils ?? 0 },
        on: r.plannedDeliveryOn,
        open: { kind: "order" as const, id: r.id },
      })),
      ...payments.map(r => ({
        key: r.scheduleId ?? r.lineId ?? "due",
        label: r.name.length > 0 ? r.name : null,
        value: { unit: "fils" as const, amount: r.amountFils },
        on: r.dueOn,
      })),
    ],
    period: input.echo ?? { kind: "range", from: range.from, to: range.to },
  });
};

/** قائمة الأولويات (§5): أسماء الصفوف حرفياً وبهذا الترتيب. */
export function prioritiesOf(input: ReportInput): Array<[string, number]> {
  const call = input.call;
  const today = call.today;
  const figures = call.figuresFor(null);
  const known = !figures.flags.unknownBalance;
  const balance = known ? ((figures.totalBalance as { fils: number | null }).fils ?? 0) : 0;
  const within7 = call.paymentDates.rows.filter(r => r.dueOn <= (localDatePlusDays(today, 7) ?? today));
  const within7Fils = within7.reduce((sum, r) => sum + r.amountFils, 0);
  /* «مستحق عمره 14 يوماً أو أكثر»: لسطر لنا قائم، من تاريخ أصله. */
  const old = figures.balanceLines.filter(
    l =>
      l.direction === "to_me" &&
      l.outstandingFils > 0 &&
      daysBetween(l.originOn, today) >= OLD_RECEIVABLE_DAYS,
  ).length;
  const items: Array<[string, number]> = [
    ["payment_overdue", call.paymentDates.rows.filter(r => r.dueOn < today).length],
    ["payment_not_covered", known && within7Fils > balance ? within7.length : 0],
    ["order_late", figures.salesList.filter(r => r.status === "overdue").length],
    [
      "order_today",
      figures.salesList.filter(r => r.status === "scheduled" && r.plannedDeliveryOn === today).length,
    ],
    ["receivable_old", old],
    [
      "refund_due",
      figures.balanceLines.filter(
        l => l.direction === "by_me" && l.kind === "customer_refund" && l.outstandingFils > 0,
      ).length,
    ],
    ["reconciliation_due", reconciliationDueIn(call) ? 1 : 0],
    ["products_without_cost", call.d.products.filter(p => !p.archived && p.unitCostFils === null).length],
  ];
  return items.filter(([, count]) => count > 0);
}

export const situation: ReportFn = input => {
  const call = input.call;
  const range = input.range ?? periodRangeOf("month", call.today);
  const figures = call.figuresFor(null);
  const monthEnd = periodRangeOf("month", call.today).to;
  const dueFils = call.paymentDates.rows
    .filter(r => r.dueOn <= monthEnd)
    .reduce((sum, r) => sum + r.amountFils, 0);
  const netProfitFils = measureOf(input, "net_profit", range) ?? 0;
  const balanceFils = measureOf(input, "balance", null);
  const unknown = balanceFils === null;
  let verdict: "good" | "attention" | "loss" | "hard" | "unknown" = "unknown";
  if (!unknown) {
    verdict =
      balanceFils < dueFils
        ? "hard"
        : netProfitFils < 0
          ? "loss"
          : prioritiesOf(input).length > 0
            ? "attention"
            : "good";
  }
  return reportAnswer(input, {
    facts: {
      balanceFils,
      dueFils,
      receivablesFils: figures.receivables.fils,
      payablesFils: figures.payables.fils,
      netProfitFils,
    },
    value: balanceFils,
    status: unknown ? "unknown" : "ok",
    verdict,
    period: input.echo ?? { kind: "range", from: range.from, to: range.to },
  });
};

export const priorities: ReportFn = input => {
  const items = prioritiesOf(input);
  return reportAnswer(input, {
    facts: { itemsCount: items.length },
    value: items.length,
    unit: "count",
    itemsCount: items.length,
    rows: items.map(([key, count]) => ({
      key,
      label: null,
      value: { unit: "count" as const, amount: count },
    })),
  });
};

/** أنواع النقص في بيانات المشروع («84») — عددها في gapsCount. */
export function dataGapItems(input: ReportInput): Array<[string, number]> {
  const call = input.call;
  const items: Array<[string, number]> = [];
  if (call.figuresFor(null).flags.unknownBalance) items.push(["opening_balance_unknown", 1]);
  const absenceDays = call.d.s.absences
    .filter(a => a.complete !== true)
    .reduce((sum, a) => sum + daysBetween(a.startedOn, a.endedOn) + 1, 0);
  if (absenceDays > 0) items.push(["absence", absenceDays]);
  if (reconciliationDueIn(call)) items.push(["reconciliation_due", 1]);
  const withoutCost = call.d.products.filter(p => !p.archived && p.unitCostFils === null).length;
  if (withoutCost > 0) items.push(["products_without_cost", withoutCost]);
  const monthly = call.d.paymentDates.schedules.some(
    s => s.repeat === "monthly" && (s.stopped_on === null || s.stopped_on > call.today),
  );
  if (!monthly) items.push(["no_monthly_payments", 1]);
  return items;
}

export const dataGaps: ReportFn = input => {
  const items = dataGapItems(input);
  return reportAnswer(input, {
    facts: { gapsCount: items.length },
    value: items.length,
    unit: "count",
    itemsCount: items.length,
    rows: items.map(([key, count]) => ({
      key,
      label: null,
      value: { unit: "count" as const, amount: count },
    })),
  });
};
