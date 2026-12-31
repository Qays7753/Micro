/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): مقاييس الوضع (6) والمواعيد
 * (3) والطلبات (4) والمنتجات (7) — كلها من أرقام اللوحة نفسها
 * (figuresOfSnapshot وpaymentDatesOf) وصفوف اللقطة، فتساوي شاشاتها بالفلس.
 *
 * وضع اليوم بلا فترة: الرصيد (غير معروف مع صندوق مجهول الافتتاح — لا رقم
 * جزئي)، المستحقات لك، ما عليك مع الدفعات المقدمة، الردود للزبائن، الدفعات
 * المقدمة لطلبات لم تُسلَّم، صافي القيمة. مقاييس الوضع تسرد صفوفها (السطور
 * والصناديق) ولا عمليات لها (operations فارغة).
 */
import type {
  AskFilter,
  AskGap,
  AskMeasure,
  AskOrderStatus,
} from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { percentCentiOf, topProductEntries, type ManageFiguresResponse } from "../../manage/readModel.js";
import { moneyMeasure } from "./askMoney.js";
import type { AskCall } from "./askCall.js";
import { personMatches, saleOfId, unit, type Outcome, type Unit } from "./askUnits.js";
import { orderMeasure, productMeasure } from "./askOrders.js";

export type MeasureKind = "money" | "position" | "schedule" | "order" | "product";

export const MEASURE_KIND: Record<AskMeasure, MeasureKind> = {
  sales: "money",
  net_sales: "money",
  returns: "money",
  discounts: "money",
  expenses: "money",
  net_profit: "money",
  cash_in: "money",
  cash_out: "money",
  collected: "money",
  debts_paid: "money",
  customer_payments: "money",
  supplier_payments: "money",
  prepayments_received: "money",
  personal_withdrawals: "money",
  owner_deposits: "money",
  paid_personally: "money",
  written_off: "money",
  unexplained_difference: "money",
  balance: "position",
  receivables: "position",
  payables: "position",
  refunds_due: "position",
  open_prepayments: "position",
  net_worth: "position",
  due_payments: "schedule",
  overdue_payments: "schedule",
  fixed_monthly_payments: "schedule",
  orders_count: "order",
  orders_value: "order",
  average_order_value: "order",
  on_time_delivery: "order",
  units_sold: "product",
  product_sales: "product",
  product_profit: "product",
  unit_price: "product",
  unit_cost: "product",
  unit_profit: "product",
  component_costs: "product",
};

type SaleListRow = ManageFiguresResponse["salesList"][number];
type BalanceLine = ManageFiguresResponse["balanceLines"][number];

function inRange(on: string, range: PeriodRange | null): boolean {
  return range !== null && on >= range.from && on <= range.to;
}

/** «منذ البداية» كنطاق كامل — لمقاييس منتج بلا فترة. */
function wholeHistory(call: AskCall): PeriodRange {
  return { kind: "since_start", from: "0001-01-01", to: call.today };
}

/* ── وضع اليوم ────────────────────────────────────────────────────────── */

function lineUnit(call: AskCall, line: BalanceLine): Unit {
  const sale = saleOfId(call.d, line.saleId);
  return unit({
    fils: line.outstandingFils,
    person: line.counterpartyName,
    on: line.originOn,
    lineId: line.id,
    saleId: line.saleId,
    title: line.counterpartyName ?? sale?.title ?? null,
  });
}

function positionMeasure(measure: AskMeasure, call: AskCall, filter: AskFilter): Outcome {
  const f = call.figuresFor(null);
  const lines = f.balanceLines.filter(l => personMatches(filter, l.counterpartyName));
  const out = (units: Unit[], extra: Partial<Outcome> = {}): Outcome => ({
    unit: "fils",
    amount: units.reduce((s, u) => s + u.fils, 0),
    units,
    itemsCount: units.length,
    gaps: [],
    ...extra,
  });
  switch (measure) {
    case "balance": {
      const boxes = f.boxes.filter(b => filter.box === undefined || b.kind === filter.box);
      const unknown = boxes.some(b => b.balanceFils === null);
      const units = boxes.map(b =>
        unit({ fils: b.balanceFils ?? 0, box: b.kind === "account" ? "account" : "cash" }),
      );
      return out(units, unknown ? { amount: null, status: "unknown" } : {});
    }
    case "receivables":
      return out(
        lines
          .filter(l => l.direction === "to_me" && l.outstandingFils > 0 && (!filter.overdueOnly || l.overdue))
          .map(l => lineUnit(call, l)),
      );
    case "payables": {
      const units = lines
        .filter(l => l.direction === "by_me" && l.outstandingFils > 0)
        .map(l => lineUnit(call, l));
      /* الدفعات المقدمة دين على مشروع بلا شخص — سطر وحده مفتاحه prepayments. */
      const prepaymentsFils = f.payablesPrepayments.fils ?? 0;
      if (filter.personName === undefined && prepaymentsFils > 0) {
        units.push(unit({ fils: prepaymentsFils, lineId: "prepayments" }));
      }
      return out(units);
    }
    case "refunds_due":
      return out(
        lines
          .filter(l => l.direction === "by_me" && l.kind === "customer_refund" && l.outstandingFils > 0)
          .map(l => lineUnit(call, l)),
      );
    case "open_prepayments": {
      const units: Unit[] = [];
      for (const row of f.salesList) {
        const pre = call.d.s.indexes.accountRefSum.get(`PRE|${row.id}`) ?? 0;
        if (pre <= 0 || !personMatches(filter, row.customerName)) continue;
        units.push(
          unit({
            fils: pre,
            saleId: row.id,
            person: row.customerName,
            on: row.plannedDeliveryOn,
            title: row.titleText,
          }),
        );
      }
      return out(units);
    }
    case "net_worth":
      return {
        unit: "fils",
        amount: f.netWorth.fils,
        units: [],
        itemsCount: 0,
        gaps: [],
        ...(f.flags.unknownBalance ? { status: "unknown" } : {}),
      };
  }
  throw new Error(`positionMeasure: مقياس مجهول «${measure}».`);
}

/* ── المواعيد ─────────────────────────────────────────────────────────── */

function scheduleMeasure(measure: AskMeasure, call: AskCall, range: PeriodRange | null): Outcome {
  if (measure === "fixed_monthly_payments") {
    const units: Unit[] = [];
    for (const s of call.d.paymentDates.schedules) {
      const active = s.stopped_on === null || s.stopped_on > call.today;
      if (s.repeat !== "monthly" || !active) continue;
      units.push(
        unit({
          fils: Number(s.amount_minor),
          scheduleId: s.id,
          on: s.first_due_on,
          title: String(s.name),
          category: s.category,
        }),
      );
    }
    const gaps: AskGap[] = units.length === 0 ? [{ kind: "no_monthly_payments" }] : [];
    return {
      unit: "fils",
      amount: units.reduce((sum, u) => sum + u.fils, 0),
      units,
      itemsCount: units.length,
      gaps,
    };
  }
  const units = call.paymentDates.rows
    .filter(row => (measure === "overdue_payments" ? row.dueOn < call.today : inRange(row.dueOn, range)))
    .map(row =>
      unit({
        fils: row.amountFils,
        scheduleId: row.scheduleId ?? null,
        lineId: row.lineId ?? null,
        person: row.name.length > 0 ? row.name : null,
        on: row.dueOn,
        title: row.name.length > 0 ? row.name : null,
        category: row.category ?? null,
      }),
    );
  return {
    unit: "fils",
    amount: units.reduce((sum, u) => sum + u.fils, 0),
    units,
    itemsCount: units.length,
    gaps: [],
  };
}

export function measureOutcome(
  measure: AskMeasure,
  call: AskCall,
  range: PeriodRange | null,
  filter: AskFilter,
): Outcome {
  const kind = MEASURE_KIND[measure];
  if (kind === "money") return moneyMeasure(measure, call, range, filter);
  if (kind === "position") return positionMeasure(measure, call, filter);
  if (kind === "schedule") return scheduleMeasure(measure, call, range);
  if (kind === "order") return orderMeasure(measure, call, range, filter);
  return productMeasure(measure, call, range, filter);
}
