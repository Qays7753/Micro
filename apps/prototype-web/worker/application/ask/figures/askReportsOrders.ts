/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير الطلبات والمنتجات —
 *  order_status: آخر طلب برقمه أو بعميله — السعر والمدفوع والمتبقي.
 *  popular_low_profit (§4 «63»): من أكثر 5 منتجات مبيعاً، ما ربح وحدته
 *    المتوقع أقل من 20% من سعره؛ بلا تكلفة لا يدخل ويُذكر.
 *  unsold_products (§4 «65»): منتج فعّال أُضيف قبل أكثر من 30 يوماً ولا بند
 *    مسلَّم له في آخر 30 يوماً.
 *  products_without_cost / component_usage: الفعّالة بلا تكلفة، والفعّالة
 *    التي تستعمل مكوّناً.
 *  what_if_component (§4 «67»): التكلفة الجديدة = التكلفة − (كمية المكوّن ×
 *    سعره) + (كميته × السعر الجديد)، ثم السعر − التكلفة الجديدة. تجربة لا تُحفظ.
 *  what_if_price / suggested_price (§4 «68»): التكلفة × (1 + النسبة) بتقريب
 *    إلى أعلى 0.050. bulk_sale («بيع كمية»): الكمية × (المعروض − التكلفة)
 *    ومقارنته بالسعر المعتاد. تكلفة مجهولة: «غير معروف» بلا رقم.
 */
import type { AskGap, AskReportParams } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { localDatePlusDays } from "../../../../../../src/domain/shared/index.js";
import { mulFilsByQuantityMilli } from "../../../../../../src/domain/manage/money/index.js";
import { topProductEntries, type SaleRow } from "../../manage/readModel.js";
import { echoOf, monthRangeOf, needsInput, reportAnswer, type ReportFn, type ReportInput } from "./askReportHelpers.js";
import { nameKey, personMatches } from "./askUnits.js";

const LOW_PROFIT_CENTI = 2_000;
const TOP_SELLERS = 5;
const UNSOLD_DAYS = 30;

type Product = ReturnType<typeof productsOf>[number];
function productsOf(input: ReportInput) {
  return input.call.d.products;
}

function missingOf(input: ReportInput, names: string[]): string[] {
  const p = input.params;
  const missing: string[] = [];
  if (names.includes("productId") && p.productId === undefined) missing.push("productId");
  if (names.includes("componentName") && p.componentName === undefined) missing.push("componentName");
  if (names.includes("newPriceFils") && p.newPriceFils === undefined) missing.push("newPriceFils");
  if (names.includes("markupCenti") && p.markupCenti === undefined) missing.push("markupCenti");
  if (names.includes("quantityMilli") && p.quantityMilli === undefined) missing.push("quantityMilli");
  if (names.includes("orderNumber") && p.orderNumber === undefined && p.personName === undefined) missing.push("orderNumber");
  return missing;
}

/** المنتجات الفعّالة التي فيها المكوّن (باسمه المحفوظ أو الحر) بعد توحيد الاسم. */
function productsUsing(input: ReportInput, componentName: string): Product[] {
  const key = nameKey(componentName);
  return productsOf(input).filter(
    p => !p.archived && p.components.some(c => nameKey(c.savedName ?? c.name) === key),
  );
}

/** أعمده مقياس وحدة: السعر ناقص التكلفة، أو null بتكلفة مجهولة. */
function unitProfitOf(p: Product): number | null {
  return p.unitCostFils === null ? null : p.unitPriceFils - p.unitCostFils;
}

/** هل بيع المنتج في طلب مسلَّم داخل النافذة؟ */
function soldIn(input: ReportInput, productId: string, from: string, to: string): boolean {
  for (const row of input.call.figuresFor({ kind: "range", from, to }).salesList) {
    if (row.status === "cancelled" || row.deliveredOn === null || row.deliveredOn < from) continue;
    if ((input.call.d.s.indexes.saleLinesBySale.get(row.id) ?? []).some(l => l.product_id === productId)) return true;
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
          .sort((a, b) => b.registered_on.localeCompare(a.registered_on))[0];
  if (sale === undefined) {
    return reportAnswer(input, {
      facts: { orderNumber: null, plannedOn: null, deliveredOn: null, priceFils: null, paidFils: null, leftFils: null },
      value: null,
      status: "not_found",
    });
  }
  const row = call.figuresFor(null).salesList.find(r => r.id === sale.id);
  if (row === undefined) {
    return reportAnswer(input, {
      facts: { orderNumber: null, plannedOn: null, deliveredOn: null, priceFils: null, paidFils: null, leftFils: null },
      value: null,
      status: "not_found",
    });
  }
  const leftFils = row.deliveredOn === null ? (row.fullAmountFils ?? 0) : Math.max(row.netSaleRevenueFils - row.paid.paidFils, 0);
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
    rows: [{ key: row.id, label: row.titleText, value: { unit: "fils" as const, amount: leftFils }, on: row.deliveredOn ?? row.plannedDeliveryOn, open: { kind: "order" as const, id: row.id } }],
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
      low.push({ productId: entry.productId, name: products.find(p => p.id === entry.productId)?.name ?? entry.name, profitFils: profit });
    }
  }
  return reportAnswer(input, {
    facts: { withoutCostCount },
    value: low.length,
    unit: "count",
    itemsCount: low.length,
    rows: low.map(u => ({ key: u.productId, label: u.name, value: { unit: "fils" as const, amount: u.profitFils }, open: { kind: "product" as const, id: u.productId } })),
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
    rows: unsold.map(p => ({ key: p.id, label: p.name, value: { unit: "fils" as const, amount: p.unitPriceFils }, open: { kind: "product" as const, id: p.id } })),
    period: input.echo ?? { kind: "range", from: last30, to: today },
  });
};

export const productsWithoutCost: ReportFn = input => {
  const list = productsOf(input).filter(p => !p.archived && p.unitCostFils === null);
  return reportAnswer(input, {
    facts: { productsCount: list.length },
    value: list.length,
    unit: "count",
    itemsCount: list.length,
    rows: list.map(p => ({ key: p.id, label: p.name, value: { unit: "fils" as const, amount: p.unitPriceFils }, open: { kind: "product" as const, id: p.id } })),
  });
};

export const componentUsage: ReportFn = input => {
  const missing = missingOf(input, ["componentName"]);
  if (input.params.componentName === undefined) return needsInput(missing, input);
  const list = productsUsing(input, input.params.componentName);
  return reportAnswer(input, {
    facts: { productsCount: list.length },
    value: list.length,
    unit: "count",
    itemsCount: list.length,
    rows: list.map(p => ({ key: p.id, label: p.name, value: { unit: "fils" as const, amount: p.unitPriceFils }, open: { kind: "product" as const, id: p.id } })),
  });
};

export const whatIfComponent: ReportFn = input => {
  const p = input.params;
  if (p.componentName === undefined) return needsInput(["componentName", ...(p.newPriceFils === undefined ? ["newPriceFils"] : [])], input);
  if (p.newPriceFils === undefined) return needsInput(["newPriceFils"], input);
  const users = productsUsing(input, p.componentName);
  const product =
    p.productId === undefined ? (users.length === 1 ? users[0] : undefined) : productsOf(input).find(x => x.id === p.productId);
  if (product === undefined) {
    return p.productId === undefined && users.length !== 1 ? needsInput(["productId"], input) : reportAnswer(input, { facts: { currentCostFils: null, newCostFils: null, priceFils: null, currentProfitFils: null, newProfitFils: null }, value: null, status: "not_found" });
  }
  const key = nameKey(p.componentName);
  const rows = product.components.filter(c => nameKey(c.savedName ?? c.name) === key);
  if (product.unitCostFils === null || rows.length === 0) {
    const gap: AskGap = { kind: "products_without_cost", count: 1 };
    return reportAnswer(input, { facts: { currentCostFils: null, newCostFils: null, priceFils: null, currentProfitFils: null, newProfitFils: null }, value: null, status: "unknown", extraGaps: [gap] });
  }
  let delta = 0;
  for (const c of rows) {
    const next = c.quantityMilli === null ? p.newPriceFils : mulFilsByQuantityMilli(p.newPriceFils, c.quantityMilli);
    delta += next - c.costFils;
  }
  const newCostFils = product.unitCostFils + delta;
  const currentProfitFils = product.unitPriceFils - product.unitCostFils;
  const newProfitFils = product.unitPriceFils - newCostFils;
  return reportAnswer(input, {
    facts: { currentCostFils: product.unitCostFils, newCostFils, priceFils: product.unitPriceFils, currentProfitFils, newProfitFils },
    value: newProfitFils,
    itemsCount: rows.length,
    rows: [{ key: product.id, label: product.name, value: { unit: "fils" as const, amount: newProfitFils }, open: { kind: "product" as const, id: product.id } }],
  });
};

export const whatIfPrice: ReportFn = input => {
  if (input.params.productId === undefined || input.params.newPriceFils === undefined) {
    return needsInput(missingOf(input, ["productId", "newPriceFils"]), input);
  }
  const product = productsOf(input).find(x => x.id === input.params.productId);
  if (product === undefined) {
    return reportAnswer(input, { facts: { currentPriceFils: null, newPriceFils: null, costFils: null, currentProfitFils: null, newProfitFils: null }, value: null, status: "not_found" });
  }
  const cost = product.unitCostFils;
  if (cost === null) {
    return reportAnswer(input, {
      facts: { currentPriceFils: product.unitPriceFils, newPriceFils: input.params.newPriceFils, costFils: null, currentProfitFils: null, newProfitFils: null },
      value: null,
      status: "unknown",
      extraGaps: [{ kind: "products_without_cost", count: 1 }],
    });
  }
  const newProfitFils = input.params.newPriceFils - cost;
  return reportAnswer(input, {
    facts: { currentPriceFils: product.unitPriceFils, newPriceFils: input.params.newPriceFils, costFils: cost, currentProfitFils: product.unitPriceFils - cost, newProfitFils },
    value: newProfitFils,
    itemsCount: 1,
  });
};

/** التقريب إلى أعلى 0.050 (50 فلساً) بالأعداد الصحيحة — لا عشرة. */
export function ceilToFifty(numerator: number, denominator: number): number {
  return Math.ceil(numerator / denominator / 50) * 50;
}

export const suggestedPrice: ReportFn = input => {
  if (input.params.productId === undefined || input.params.markupCenti === undefined) {
    return needsInput(missingOf(input, ["productId", "markupCenti"]), input);
  }
  const product = productsOf(input).find(x => x.id === input.params.productId);
  const costFils = product?.unitCostFils ?? null;
  if (product === undefined) {
    return reportAnswer(input, { facts: { costFils: null, markupCenti: null, priceFils: null }, value: null, status: "not_found" });
  }
  if (costFils === null) {
    return reportAnswer(input, { facts: { costFils: null, markupCenti: input.params.markupCenti, priceFils: null }, value: null, status: "unknown", extraGaps: [{ kind: "products_without_cost", count: 1 }] });
  }
  /* السعر = التكلفة × (1 + النسبة)، أعلى 0.050. */
  const priceFils = ceilToFifty(costFils * (10_000 + input.params.markupCenti), 10_000);
  return reportAnswer(input, { facts: { costFils, markupCenti: input.params.markupCenti, priceFils }, value: priceFils, itemsCount: 1 });
};

export const bulkSale: ReportFn = input => {
  const missing = missingOf(input, ["productId", "quantityMilli", "newPriceFils"]);
  if (missing.length > 0) return needsInput(missing, input);
  const product = productsOf(input).find(x => x.id === input.params.productId);
  if (product === undefined || product.unitCostFils === null) {
    return reportAnswer(input, {
      facts: { quantityMilli: input.params.quantityMilli, offeredPriceFils: input.params.newPriceFils, usualPriceFils: product?.unitPriceFils ?? null, unitCostFils: null, profitFils: null, usualProfitFils: null },
      value: null,
      status: product === undefined ? "not_found" : "unknown",
      extraGaps: product === undefined ? [] : [{ kind: "products_without_cost", count: 1 }],
    });
  }
  const quantity = input.params.quantityMilli!;
  const profitFils = mulFilsByQuantityMilli(input.params.newPriceFils! - product.unitCostFils, quantity);
  const usualProfitFils = mulFilsByQuantityMilli(product.unitPriceFils - product.unitCostFils, quantity);
  return reportAnswer(input, {
    facts: { quantityMilli: quantity, offeredPriceFils: input.params.newPriceFils, usualPriceFils: product.unitPriceFils, unitCostFils: product.unitCostFils, profitFils, usualProfitFils },
    value: profitFils,
    itemsCount: 1,
  });
};

