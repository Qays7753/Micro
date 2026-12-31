/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير الطلبات —
 *  order_status: آخر طلب برقمه أو بعميله — السعر والمدفوع والمتبقي (المتبقي
 *    قبل التسليم = كامل المبلغ، وبعده = صافي إيراده − المدفوع، لا يقل عن صفر).
 *  popular_low_profit (§4 «63»): من أكثر 5 منتجات مبيعاً، ما ربح وحدته
 *    المتوقع أقل من 20% من سعره؛ بلا تكلفة لا يدخل ويُذكر.
 *  unsold_products (§4 «65»): منتج فعّال أُضيف قبل أكثر من 30 يوماً ولا بند
 *    مسلَّم له في آخر 30 يوماً.
 */
import type { AskReportParams } from "../../../../../../src/domain/ask/index.js";
import { localDatePlusDays } from "../../../../../../src/domain/shared/index.js";
import { topProductEntries, type SaleRow } from "../../manage/readModel.js";
import {
  echoOf,
  monthRangeOf,
  needsInput,
  productsOf,
  reportAnswer,
  unitProfitOf,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";
import { personMatches } from "./askUnits.js";

const LOW_PROFIT_CENTI = 2_000;
const TOP_SELLERS = 5;
const UNSOLD_DAYS = 30;

/** هل بيع المنتج في طلب مسلَّم داخل النافذة؟ */
function soldIn(input: ReportInput, productId: string, from: string, to: string): boolean {
  for (const row of input.call.figuresFor({ kind: "range", from, to }).salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null || row.deliveredOn < from) continue;
    if ((input.call.d.s.indexes.saleLinesBySale.get(row.id) ?? []).some(l => l.product_id === productId))
      return true;
  }
  return false;
}

export const orderStatus: ReportFn = input => {
  const call = input.call;
  const p = input.params;
  if (p.orderNumber === undefined && p.personName === undefined) return needsInput(["orderNumber"], input);
  const sale: SaleRow | undefined =
    p.orderNumber !== undefined
      ? call.d.s.sales.find(s => s.order_no !== null && Number(s.order_no) === p.orderNumber)
      : call.d.s.sales
          .filter(s => personMatches(p as AskReportParams, s.customer_name))
          /* الملغى آخراً: من له طلب قائم وطلب ملغى يُسأل عن القائم. */
          .sort(
            (a, b) =>
              Number(a.cancelled_on !== null) - Number(b.cancelled_on !== null) ||
              b.registered_on.localeCompare(a.registered_on),
          )[0];
  if (sale === undefined) {
    return reportAnswer(input, {
      facts: {
        orderNumber: null,
        plannedOn: null,
        deliveredOn: null,
        priceFils: null,
        paidFils: null,
        leftFils: null,
      },
      value: null,
      status: "not_found",
    });
  }
  const row = call.figuresFor(null).salesList.find(r => r.id === sale.id);
  if (row === undefined) {
    return reportAnswer(input, {
      facts: {
        orderNumber: null,
        plannedOn: null,
        deliveredOn: null,
        priceFils: null,
        paidFils: null,
        leftFils: null,
      },
      value: null,
      status: "not_found",
    });
  }
  /* بلا سعر: المتبقي غير معروف (null) لا صفر؛ والملغى لا يبقى عليه شيء. */
  const leftFils =
    row.status === "cancelled"
      ? 0
      : row.deliveredOn === null
        ? row.fullAmountFils
        : Math.max(row.netSaleRevenueFils - row.paid.paidFils, 0);
  return reportAnswer(input, {
    facts: {
      orderNumber: row.orderNo,
      plannedOn: row.plannedDeliveryOn,
      deliveredOn: row.deliveredOn,
      priceFils: row.finalPriceFils,
      paidFils: row.paid.paidFils,
      leftFils,
    },
    value: leftFils,
    itemsCount: 1,
    rows: [
      {
        key: row.id,
        label: row.titleText,
        value: { unit: "fils" as const, amount: leftFils ?? 0 },
        on: row.deliveredOn ?? row.plannedDeliveryOn,
        open: { kind: "order" as const, id: row.id },
      },
    ],
  });
};

export const popularLowProfit: ReportFn = input => {
  const range = input.range ?? monthRangeOf(input.call);
  const products = productsOf(input);
  const top = topProductEntries(input.call.d.s, range)
    .sort((a, b) => b.valueFils - a.valueFils || a.productId.localeCompare(b.productId))
    .slice(0, TOP_SELLERS);
  const low: Array<{ productId: string; name: string; profitFils: number }> = [];
  let withoutCostCount = 0;
  for (const entry of top) {
    const product = products.find(x => x.id === entry.productId);
    const profit = product === undefined ? null : unitProfitOf(product);
    if (product === undefined || profit === null) {
      /* بلا تكلفة لا يدخل ويُذكر. */
      withoutCostCount += 1;
      continue;
    }
    if (product.unitPriceFils > 0 && profit * 10_000 < product.unitPriceFils * LOW_PROFIT_CENTI) {
      low.push({
        productId: entry.productId,
        name: products.find(p => p.id === entry.productId)?.name ?? entry.name,
        profitFils: profit,
      });
    }
  }
  return reportAnswer(input, {
    facts: { withoutCostCount },
    value: low.length,
    unit: "count",
    itemsCount: low.length,
    rows: low.map(u => ({
      key: u.productId,
      label: u.name,
      value: { unit: "fils" as const, amount: u.profitFils },
      open: { kind: "product" as const, id: u.productId },
    })),
    period: input.echo ?? echoOf(range),
  });
};

export const unsoldProducts: ReportFn = input => {
  const today = input.call.today;
  const last30 = localDatePlusDays(today, -(UNSOLD_DAYS - 1)) ?? today;
  const cutoff = localDatePlusDays(today, -UNSOLD_DAYS) ?? today;
  const unsold = productsOf(input).filter(
    p => !p.archived && p.createdOn < cutoff && !soldIn(input, p.id, last30, today),
  );
  return reportAnswer(input, {
    facts: { productsCount: unsold.length },
    value: unsold.length,
    unit: "count",
    itemsCount: unsold.length,
    rows: unsold.map(p => ({
      key: p.id,
      label: p.name,
      value: { unit: "fils" as const, amount: p.unitPriceFils },
      open: { kind: "product" as const, id: p.id },
    })),
    period: input.echo ?? { kind: "range", from: last30, to: today },
  });
};
