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
import type { AskFilter, AskGap, AskMeasure, AskOrderStatus } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { divFils } from "../../../../../../src/domain/manage/money/index.js";
import {
  percentCentiOf,
  topProductEntries,
  type ManageFiguresResponse,
} from "../../manage/readModel.js";
import { moneyMeasure } from "./askMoney.js";
import type { AskCall } from "./askCall.js";
import { nameKey, personMatches, saleOfId, unit, type Outcome, type Unit } from "./askUnits.js";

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
      const units = boxes.map(b => unit({ fils: b.balanceFils ?? 0, box: b.kind === "account" ? "account" : "cash" }));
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
      if (filter.personName === undefined && f.payablesPrepayments.fils > 0) {
        units.push(unit({ fils: f.payablesPrepayments.fils, lineId: "prepayments" }));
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
        units.push(unit({ fils: pre, saleId: row.id, person: row.customerName, on: row.plannedDeliveryOn, title: row.titleText }));
      }
      return out(units);
    }
    case "net_worth":
      return { unit: "fils", amount: f.netWorth.fils, units: [], itemsCount: 0, gaps: [], ...(f.flags.unknownBalance ? { status: "unknown" } : {}) };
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
      units.push(unit({ fils: Number(s.amount_minor), scheduleId: s.id, on: s.first_due_on, title: String(s.name), category: s.category }));
    }
    const gaps: AskGap[] = units.length === 0 ? [{ kind: "no_monthly_payments" }] : [];
    return { unit: "fils", amount: units.reduce((sum, u) => sum + u.fils, 0), units, itemsCount: units.length, gaps };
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
  return { unit: "fils", amount: units.reduce((sum, u) => sum + u.fils, 0), units, itemsCount: units.length, gaps: [] };
}

/* ── الطلبات ──────────────────────────────────────────────────────────── */

/** هل الطلب من الحالة المطلوبة: حالة §6 (المسلَّم يشهد بانتظار الدفع)، أو
 * «ربح متوقع منخفض» = ربحه المتوقع أقل من 20% من سعره (نسبة «كثير وربحه
 * قليل» في 3-CALCULATIONS §4). */
export function saleHasStatus(row: SaleListRow, cancelledOn: string | null, status: AskOrderStatus): boolean {
  if (status === "cancelled") return cancelledOn !== null;
  if (cancelledOn !== null) return false;
  const delivered = row.deliveredOn !== null;
  if (status === "delivered") return delivered;
  if (status === "unpaid") return row.status === "delivered_unpaid";
  if (status === "open") return !delivered && row.status === "scheduled";
  if (status === "late") return row.status === "overdue";
  if (status === "low_margin") {
    const price = row.finalPriceFils;
    return delivered && price !== null && price > 0 && row.expectedProfitFils !== null && row.expectedProfitFils * 5 < price;
  }
  return false;
}

/** تاريخ الطلب الذي تقع عليه الفترة: الإلغاء يوم إلغائه، والمفتوح موعده
 * المخطط، والمسلَّم يوم تسليمه؛ وبلا تصفية حالة: إلغاؤه أو تسليمه أو موعده. */
function orderDateOf(row: SaleListRow, cancelledOn: string | null, status: AskOrderStatus | undefined): string {
  if (status === "cancelled") return cancelledOn ?? "";
  if (status === "open" || status === "late") return row.plannedDeliveryOn;
  if (status === undefined && cancelledOn !== null) return cancelledOn;
  return row.deliveredOn ?? row.plannedDeliveryOn;
}

interface OrderUnits {
  units: Unit[];
  withoutPrice: number;
}

/** وحدات الطلبات: واحدة لكل طلب مطابق (عددها 1 وقيمته سعره النهائي). */
function orderUnits(
  call: AskCall,
  range: PeriodRange | null,
  filter: AskFilter,
  byRegistration: boolean,
): OrderUnits {
  const f = call.figuresFor(null);
  const units: Unit[] = [];
  let withoutPrice = 0;
  for (const row of f.salesList) {
    const cancelledOn = saleOfId(call.d, row.id)?.cancelled_on ?? null;
    if (filter.orderStatus !== undefined && !saleHasStatus(row, cancelledOn, filter.orderStatus)) continue;
    if (filter.orderNumber !== undefined && row.orderNo !== filter.orderNumber) continue;
    if (!personMatches(filter, row.customerName)) continue;
    if (filter.productId !== undefined && !(call.d.s.indexes.saleLinesBySale.get(row.id) ?? []).some(l => l.product_id === filter.productId)) continue;
    const on = byRegistration ? row.registeredOn : orderDateOf(row, cancelledOn, filter.orderStatus);
    if (range !== null && !inRange(on, range)) continue;
    if (row.finalPriceFils === null) withoutPrice += 1;
    units.push(unit({ count: 1, fils: row.finalPriceFils ?? 0, saleId: row.id, person: row.customerName, on, title: row.titleText }));
  }
  return { units, withoutPrice };
}

function orderMeasure(measure: AskMeasure, call: AskCall, range: PeriodRange | null, filter: AskFilter): Outcome {
  if (measure === "orders_count" || measure === "orders_value") {
    const by = measure === "orders_count" ? "count" : "fils";
    const { units, withoutPrice } = orderUnits(call, range, filter, false);
    const amount = units.reduce((sum, u) => sum + (by === "count" ? u.count : u.fils), 0);
    return { unit: by, amount, units, itemsCount: units.length, gaps: withoutPrice > 0 ? [{ kind: "orders_without_price", count: withoutPrice }] : [] };
  }
  /* ر6: معدل قيمة الطلب — الطلبات غير الملغاة ذات سعر المسجلة في الفترة ÷
   * عددها (تقريب نصف أعلى). بلا تصفية: رقم الشاشة نفسه. */
  if (measure === "average_order_value") {
    const figure = call.figuresFor(range).dailyFigures.orderAverage;
    if (Object.keys(filter).length === 0) {
      return { unit: "fils", amount: figure.averageFils, units: [], itemsCount: figure.count, gaps: [] };
    }
    const { units, withoutPrice } = orderUnits(call, range, { ...filter, orderStatus: undefined }, true);
    const priced = units.filter(u => u.fils > 0);
    const total = priced.reduce((s, u) => s + u.fils, 0);
    return {
      unit: "fils",
      amount: priced.length === 0 ? null : divFils(total, priced.length),
      units: priced,
      itemsCount: priced.length,
      gaps: withoutPrice > 0 ? [{ kind: "orders_without_price", count: withoutPrice }] : [],
    };
  }
  /* ر8: نسبة التسليم في الموعد = المسلَّم في موعده أو قبله ÷ المسلَّم في الفترة. */
  if (measure === "on_time_delivery") {
    const figure = call.figuresFor(range).orderRatios.onTime;
    if (Object.keys(filter).length === 0) {
      return { unit: "centi", amount: figure.ratioPercentCenti, units: [], itemsCount: figure.denominator, gaps: [], ...(figure.denominator === 0 ? { status: "no_data" as const } : {}) };
    }
    const delivered = orderUnits(call, range, { ...filter, orderStatus: "delivered" }, false).units;
    const onTime = delivered.filter(u => {
      const row = call.figuresFor(null).salesList.find(r => r.id === u.saleId);
      return row !== undefined && row.deliveredOn !== null && row.deliveredOn <= row.plannedDeliveryOn;
    }).length;
    return { unit: "centi", amount: percentCentiOf(onTime, delivered.length), units: [], itemsCount: delivered.length, gaps: [], ...(delivered.length === 0 ? { status: "no_data" as const } : {}) };
  }
  throw new Error(`orderMeasure: مقياس مجهول «${measure}».`);
}

/* ── المنتجات ─────────────────────────────────────────────────────────── */

function productMeasure(measure: AskMeasure, call: AskCall, range: PeriodRange | null, filter: AskFilter): Outcome {
  const single = measure === "unit_price" || measure === "unit_cost" || measure === "unit_profit" || measure === "component_costs";
  if (!single) {
    /* أعلى مبيعاً/ربحاً: توزيع صافي إيراد كل طلب مسلَّم على منتجاته — الدالة
     * نفسها التي تعرضها الشاشة، مع تصفية عميل إن طُلبت. */
    const entries = topProductEntries(call.d.s, range ?? wholeHistory(call), sale => personMatches(filter, sale.customer_name));
    const picked = entries.filter(e => filter.productId === undefined || e.productId === filter.productId);
    const nameOf = (productId: string) => call.d.products.find(p => p.id === productId)?.name ?? null;
    if (measure === "units_sold") {
      const units = picked.map(e => unit({ productId: e.productId, title: nameOf(e.productId) ?? e.name, milli: e.quantityMilli }));
      return { unit: "milli", amount: units.reduce((s, u) => s + u.milli, 0), units, itemsCount: units.length, gaps: [] };
    }
    if (measure === "product_profit") {
      /* بلا تكلفة معلومة لا يدخل «الأعلى ربحاً» (كما في الشاشة) ويُذكر. */
      const eligible = picked.filter(e => e.costKnown && e.profitEligible);
      const unknownCost = picked.length - eligible.length;
      const units = eligible.map(e => unit({ productId: e.productId, title: nameOf(e.productId) ?? e.name, fils: e.profitFils }));
      return { unit: "fils", amount: units.reduce((s, u) => s + u.fils, 0), units, itemsCount: units.length, gaps: unknownCost > 0 ? [{ kind: "products_without_cost", count: unknownCost }] : [] };
    }
    const units = picked.map(e => unit({ productId: e.productId, title: nameOf(e.productId) ?? e.name, fils: e.valueFils }));
    return { unit: "fils", amount: units.reduce((s, u) => s + u.fils, 0), units, itemsCount: units.length, gaps: [] };
  }
  /* مقاييس منتج واحد: السعر والتكلفة والربح ومكوناته. */
  if (filter.productId === undefined) {
    return { unit: "fils", amount: null, units: [], itemsCount: 0, gaps: [], status: "needs_input", missing: ["productId"] };
  }
  const product = call.d.products.find(p => p.id === filter.productId);
  if (product === undefined) return { unit: "fils", amount: null, units: [], itemsCount: 0, gaps: [], status: "not_found" };
  if (measure === "unit_price") return { unit: "fils", amount: product.unitPriceFils, units: [], itemsCount: 1, gaps: [] };
  if (measure === "component_costs") {
    const units = product.components
      .filter(c => filter.componentName === undefined || nameKey(c.savedName ?? c.name) === nameKey(filter.componentName))
      .map(c => unit({ fils: c.costFils, title: c.savedName ?? c.name }));
    return { unit: "fils", amount: units.reduce((s, u) => s + u.fils, 0), units, itemsCount: units.length, gaps: [] };
  }
  const unknownCost = product.unitCostFils === null;
  const gaps: AskGap[] = unknownCost ? [{ kind: "products_without_cost", count: 1 }] : [];
  const amount = unknownCost ? null : measure === "unit_cost" ? product.unitCostFils : product.unitPriceFils - product.unitCostFils;
  return { unit: "fils", amount, units: [], itemsCount: 1, gaps, ...(unknownCost ? { status: "unknown" as const } : {}) };
}

export function measureOutcome(measure: AskMeasure, call: AskCall, range: PeriodRange | null, filter: AskFilter): Outcome {
  const kind = MEASURE_KIND[measure];
  if (kind === "money") return moneyMeasure(measure, call, range, filter);
  if (kind === "position") return positionMeasure(measure, call, filter);
  if (kind === "schedule") return scheduleMeasure(measure, call, range);
  if (kind === "order") return orderMeasure(measure, call, range, filter);
  return productMeasure(measure, call, range, filter);
}
