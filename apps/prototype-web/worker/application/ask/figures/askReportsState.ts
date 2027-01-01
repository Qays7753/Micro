/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير حالة المشروع المالية —
 *  last_reconciliation: آخر مطابقة وفرقها (Σ المسجَّل − المعدود لصناديقها).
 *  negative_balance_moves: العمليات المعلَّمة (wentNegativeOperationIds —
 *    الدالة النقية نفسها التي يعرضها السجل) في الفترة.
 *  large_purchases (§3 «19»): مواد وتغليف وعدّات في الفترة وأكبر عملياتهما.
 *  break_even (§4 «20»): المصاريف الثابتة (مواعيد شهرية فعّالة بلا «مواد
 *    وتغليف») ÷ هامش السعر (Σ(السعر − التكلفة) ÷ Σالسعر من الطلبات المسلّمة
 *    في آخر 90 يوماً وبنودها كلها مسعّرة ومكلفة). لا مواعيد شهرية أو غطّت
 *    هذه الطلبات أقل من نصف المبيعات أو أقل من 28 يوماً: «غير معروف» مع سببه؛
 *    الهامش صفر أو أقل: salesNeededFils null (لا ربح في السعر).
 *  ads_and_sales: الإعلانات والمبيعات في الفترة وسابقتها (قاعدة previousRangeOf).
 *  last_operation / next_month_recorded: آخر عملية بتسجيلها، وطلبات ودفعات
 *    الشهر القادم.
 */
import type { AskGap, AskReportParams } from "../../../../../../src/domain/ask/index.js";
import { percentCentiOf } from "../../manage/readModel.js";
import {
  daysInclusive,
  periodRangeOf,
  previousRangeOf,
  reconciliationDue,
  wentNegativeOperationIds,
  type PeriodRange,
} from "../../../../../../src/domain/manage/figures/index.js";
import { localDatePlusDays, localDatePlusMonthsClamped } from "../../../../../../src/domain/shared/index.js";
import { divFils, mulFilsByQuantityMilli } from "../../../../../../src/domain/manage/money/index.js";
import { measureOutcome } from "./askMeasures.js";
import type { AskCall } from "./askCall.js";
import {
  echoOf,
  monthRangeOf,
  reportAnswer,
  type Facts,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";
import { titleOfOperation } from "./askUnits.js";

function measureOf(
  input: ReportInput,
  measure: string,
  range: PeriodRange | null,
  filter: AskReportParams & Record<string, unknown> = {},
): number | null {
  return measureOutcome(measure as never, input.call, range, filter).amount;
}

function pick(names: readonly string[], all: Facts): Facts {
  return Object.fromEntries(names.map(name => [name, all[name] ?? null]));
}

function iso(ms: number): string {
  return ms <= 0 ? "" : new Date(ms).toISOString();
}

/** العمليات المالية (بها قيد BOX ليست OP-SETUP) بلحظة تسجيلها — مدخلات R-8. */
function moneyOperationMsIn(call: AskCall): number[] {
  const ids = new Set<string>();
  for (const p of call.d.s.postings) {
    if (p.account === "BOX" && p.operation_kind !== "OP-SETUP") ids.add(p.operation_id);
  }
  return [...ids].flatMap(id => {
    const ms = Number(call.d.opById.get(id)?.created_ms);
    return Number.isNaN(ms) ? [] : [ms];
  });
}

/** هل مطابقة الرصيد مستحقة (R-8) — من بيانات النداء بلا استعلام إضافي. */
export function reconciliationDueIn(call: AskCall): boolean {
  return reconciliationDue({
    today: call.today,
    anchorDay: call.d.lastReconciliationOn ?? call.d.projectCreatedOn,
    anchorAt: iso(call.d.anchorMs),
    moneyOperationAt: moneyOperationMsIn(call).map(iso),
  });
}

/** علامات «أنزلت الصندوق تحت الصفر» معرّفاتها — الدالة النقية نفسها. */
function wentNegativeIds(call: AskCall): Set<string> {
  return wentNegativeOperationIds(
    call.d.s.boxes.map(b => ({ id: b.id, openingStatus: b.opening_status })),
    call.d.s.postings
      .filter(p => p.account === "BOX")
      .map(p => ({
        boxId: p.ref_id ?? "",
        operationId: p.operation_id,
        deltaFils: Number(p.delta_minor),
        effectiveOn: p.effective_on,
        createdAt: Number(call.d.opById.get(p.operation_id)?.created_ms ?? 0),
        active: p.is_active && p.entry_type !== "Q20",
      })),
  );
}

export const lastReconciliation: ReportFn = input => {
  const call = input.call;
  const due = reconciliationDueIn(call);
  const lastOn = call.d.lastReconciliationOn;
  const boxes = call.d.lastReconciliationBoxes;
  const differenceFils =
    lastOn === null ? null : boxes.reduce((sum, b) => sum + b.recordedFils - b.countedFils, 0);
  const extraGaps: AskGap[] = due ? [{ kind: "reconciliation_due", lastOn }] : [];
  return reportAnswer(input, {
    facts: { reconciledOn: lastOn, differenceFils },
    value: differenceFils,
    status: lastOn === null ? "no_data" : "ok",
    itemsCount: boxes.length,
    rows: boxes.map(b => ({
      key: b.kind,
      label: null,
      box: b.kind,
      value: { unit: "fils" as const, amount: b.recordedFils - b.countedFils },
    })),
    extraGaps,
  });
};

export const negativeBalanceMoves: ReportFn = input => {
  const call = input.call;
  const range = input.range ?? monthRangeOf(call);
  const marked = wentNegativeIds(call);
  const moves = call.d.operations.filter(
    op => marked.has(op.id) && op.effective_on >= range.from && op.effective_on <= range.to,
  );
  return reportAnswer(input, {
    facts: { movesCount: moves.length },
    value: moves.length,
    unit: "count",
    itemsCount: moves.length,
    rows: moves.map(op => ({
      key: op.id,
      label: titleOfOperation(call.d, op),
      value: { unit: "fils" as const, amount: Number(op.amount_minor ?? 0) },
      on: op.effective_on,
      open: { kind: "operation" as const, id: op.id },
    })),
    period: input.echo ?? echoOf(range),
  });
};

export const largePurchases: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const units = ["materials_packaging", "equipment"].flatMap(
    category => measureOutcome("expenses", input.call, range, { category }).units,
  );
  const materialsFils = measureOf(input, "expenses", range, { category: "materials_packaging" }) ?? 0;
  const equipmentFils = measureOf(input, "expenses", range, { category: "equipment" }) ?? 0;
  const sorted = [...units].sort((a, b) => b.fils - a.fils || (a.on ?? "").localeCompare(b.on ?? ""));
  return reportAnswer(input, {
    facts: { materialsFils, equipmentFils, netSalesFils: measureOf(input, "net_sales", range) },
    value: materialsFils + equipmentFils,
    itemsCount: units.length,
    rows: sorted.slice(0, 5).flatMap(u =>
      u.operationId === null
        ? []
        : [
            {
              key: u.operationId,
              label: u.title,
              value: { unit: "fils" as const, amount: u.fils },
              on: u.on,
              open: { kind: "operation" as const, id: u.operationId },
            },
          ],
    ),
    rowsTotal: units.length,
    period: input.echo ?? echoOf(range),
  });
};

export const breakEven: ReportFn = input => {
  const call = input.call;
  const names = input.factNames;
  const window: PeriodRange = {
    kind: "range",
    from: localDatePlusDays(call.today, -89) ?? call.today,
    to: call.today,
  };
  const recordedFrom = call.d.s.firstDate > window.from ? call.d.s.firstDate : window.from;
  const fixedFils = call.d.paymentDates.schedules
    .filter(
      s =>
        s.repeat === "monthly" &&
        (s.stopped_on === null || s.stopped_on > call.today) &&
        s.category !== "materials_packaging",
    )
    .reduce((sum, s) => sum + Number(s.amount_minor), 0);
  const salesSoFarFils = measureOf(input, "net_sales", input.range ?? monthRangeOf(call));
  const base = { fixedCostsFils: fixedFils, salesSoFarFils };
  /* هامش السعر من الطلبات المسلَّمة في النافذة: سعر الطلب سعره النهائي (بعد
   * التصحيح)، وتكلفته لقطة بنوده. الطلب بلا سعر أو ببند بلا تكلفة لا يدخل
   * الهامش ويُعدّ سبباً. */
  let pricedTotal = 0;
  let costTotal = 0;
  let costedPrice = 0;
  let uncostedOrders = 0;
  let unpricedOrders = 0;
  let firstDeliveredOn: string | null = null;
  for (const row of call.figuresFor(null).salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null) continue;
    if (firstDeliveredOn === null || row.deliveredOn < firstDeliveredOn) firstDeliveredOn = row.deliveredOn;
  }
  for (const row of call.figuresFor(window).salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null || row.deliveredOn < window.from) continue;
    const priced = row.finalPriceFils;
    if (priced === null) {
      unpricedOrders += 1;
      continue;
    }
    pricedTotal += priced;
    const lines = call.d.s.indexes.saleLinesBySale.get(row.id) ?? [];
    if (lines.length === 0 || lines.some(l => l.unit_cost_minor === null)) {
      uncostedOrders += 1;
      continue;
    }
    costedPrice += priced;
    costTotal += lines.reduce(
      (sum, l) => sum + mulFilsByQuantityMilli(l.unit_cost_minor ?? 0, l.quantity_milli),
      0,
    );
  }
  const marginCenti = percentCentiOf(costedPrice - costTotal, costedPrice);
  const unknownWith = (gap: AskGap, more: AskGap[] = []): ReturnType<ReportFn> =>
    reportAnswer(input, {
      facts: pick(names, { ...base, marginCenti, salesNeededFils: null }),
      value: null,
      status: "unknown",
      extraGaps: [gap, ...more],
      period: input.echo,
    });
  if (fixedFils === 0) return unknownWith({ kind: "no_monthly_payments" });
  if (daysInclusive(recordedFrom, call.today) < 28) {
    return unknownWith({ kind: "too_few_days", days: daysInclusive(recordedFrom, call.today) });
  }
  /* لا طلب مسلَّم مسعَّر في النافذة: لا هامش أصلاً (يُذكر أول تسليم). */
  if (pricedTotal <= 0) return unknownWith({ kind: "no_data_in_period", firstOn: firstDeliveredOn });
  /* غطّت الطلبات المكلفة أقل من نصف المبيعات: الناقص سببه (منتجات بلا تكلفة). */
  if (costedPrice * 2 < pricedTotal) {
    return unknownWith(
      { kind: "products_without_cost", count: uncostedOrders },
      unpricedOrders > 0 ? [{ kind: "orders_without_price", count: unpricedOrders }] : [],
    );
  }
  if (marginCenti === null || marginCenti <= 0) {
    /* لا ربح في السعر: الحقائق معروفة والمبيعات اللازمة لا تُحسب. */
    return reportAnswer(input, {
      facts: { ...base, marginCenti, salesNeededFils: null },
      value: null,
      status: "ok",
      period: input.echo,
    });
  }
  const salesNeededFils = divFils(fixedFils * 10_000, marginCenti);
  return reportAnswer(input, {
    facts: { ...base, marginCenti, salesNeededFils },
    value: salesNeededFils,
    period: input.echo,
  });
};

export const adsAndSales: ReportFn = input => {
  const call = input.call;
  const range = input.range ?? monthRangeOf(call);
  /* سابقة تبدأ قبل أول بيانات المشروع: لا مقارنة (null) لا أصفار. */
  const candidate = previousRangeOf(range, call.today);
  const previous = candidate !== null && candidate.from >= call.d.s.firstDate ? candidate : null;
  const expenses = (r: PeriodRange | null) => measureOf(input, "expenses", r, { category: "ads" });
  const sales = (r: PeriodRange | null) => measureOf(input, "sales", r);
  return reportAnswer(input, {
    facts: {
      adsFils: expenses(range) ?? 0,
      previousAdsFils: previous === null ? null : expenses(previous),
      salesFils: sales(range) ?? 0,
      previousSalesFils: previous === null ? null : sales(previous),
    },
    value: expenses(range) ?? 0,
    itemsCount: 2,
    period: input.echo ?? echoOf(range),
  });
};

export const lastOperation: ReportFn = input => {
  const call = input.call;
  const last = call.d.operations.at(-1);
  if (last === undefined)
    return reportAnswer(input, {
      facts: { effectiveOn: null, recordedAt: null, amountFils: null },
      value: null,
      status: "no_data",
    });
  const amountFils = last.amount_minor === null ? null : Number(last.amount_minor);
  return reportAnswer(input, {
    facts: { effectiveOn: last.effective_on, recordedAt: iso(Number(last.created_ms)), amountFils },
    value: amountFils,
    itemsCount: 1,
    rows: [
      {
        key: last.id,
        label: titleOfOperation(call.d, last),
        value: { unit: "fils" as const, amount: amountFils ?? 0 },
        on: last.effective_on,
        open: { kind: "operation" as const, id: last.id },
      },
    ],
  });
};

export const nextMonthRecorded: ReportFn = input => {
  /* فترة معلنة تُحترم؛ وإلا الشهر القادم (بعد الشهر الحالي). */
  const current = monthRangeOf(input.call);
  const from = localDatePlusMonthsClamped(current.from, 1) ?? current.from;
  const next: PeriodRange = input.range ?? { kind: "range", from, to: periodRangeOf("month", from).to };
  const ordersFils = measureOf(input, "orders_value", next, { orderStatus: "open" }) ?? 0;
  const paymentsFils = measureOf(input, "due_payments", next) ?? 0;
  return reportAnswer(input, {
    facts: { ordersFils, paymentsFils },
    value: ordersFils + paymentsFils,
    itemsCount: 2,
    period: input.echo ?? echoOf(next),
  });
};
