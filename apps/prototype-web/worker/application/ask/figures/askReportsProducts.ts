/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): تقارير المنتجات والتجارب —
 *  products_without_cost / component_usage: الفعّالة بلا تكلفة، والفعّالة
 *    التي تستعمل مكوّناً (باسمه المحفوظ أو الحر بعد توحيد الاسم).
 *  what_if_component (§4 «67»): التكلفة الجديدة = التكلفة − (كمية المكوّن ×
 *    سعره) + (كميته × السعر الجديد)، ثم السعر − التكلفة الجديدة. تجربة لا تُحفظ.
 *  what_if_price / suggested_price (§4 «68»): السعر الجديد − التكلفة، والتكلفة
 *    × (1 + النسبة) بتقريب إلى أعلى 0.050.
 *  bulk_sale («بيع كمية»): الكمية × (المعروض − التكلفة) ومقارنته بالسعر
 *    المعتاد. تكلفة مجهولة: «غير معروف» بلا رقم.
 */
import type { AskGap } from "../../../../../../src/domain/ask/index.js";
import { mulFilsByQuantityMilli } from "../../../../../../src/domain/manage/money/index.js";
import {
  missingOf,
  needsInput,
  productsOf,
  productsUsing,
  reportAnswer,
  type ReportFn,
  type ReportInput,
} from "./askReportHelpers.js";
import { nameKey } from "./askUnits.js";

export const productsWithoutCost: ReportFn = input => {
  const list = productsOf(input).filter(p => !p.archived && p.unitCostFils === null);
  return reportAnswer(input, {
    facts: { productsCount: list.length },
    value: list.length,
    unit: "count",
    itemsCount: list.length,
    rows: list.map(p => ({
      key: p.id,
      label: p.name,
      value: { unit: "fils" as const, amount: p.unitPriceFils },
      open: { kind: "product" as const, id: p.id },
    })),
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
    rows: list.map(p => ({
      key: p.id,
      label: p.name,
      value: { unit: "fils" as const, amount: p.unitPriceFils },
      open: { kind: "product" as const, id: p.id },
    })),
  });
};

export const whatIfComponent: ReportFn = input => {
  const p = input.params;
  if (p.componentName === undefined)
    return needsInput(["componentName", ...(p.newPriceFils === undefined ? ["newPriceFils"] : [])], input);
  if (p.newPriceFils === undefined) return needsInput(["newPriceFils"], input);
  const users = productsUsing(input, p.componentName);
  const product =
    p.productId === undefined
      ? users.length === 1
        ? users[0]
        : undefined
      : productsOf(input).find(x => x.id === p.productId);
  if (product === undefined) {
    return p.productId === undefined && users.length !== 1
      ? needsInput(["productId"], input)
      : reportAnswer(input, {
          facts: {
            currentCostFils: null,
            newCostFils: null,
            priceFils: null,
            currentProfitFils: null,
            newProfitFils: null,
          },
          value: null,
          status: "not_found",
        });
  }
  const key = nameKey(p.componentName);
  const rows = product.components.filter(c => nameKey(c.savedName ?? c.name) === key);
  if (product.unitCostFils === null || rows.length === 0) {
    const gap: AskGap = { kind: "products_without_cost", count: 1 };
    return reportAnswer(input, {
      facts: {
        currentCostFils: null,
        newCostFils: null,
        priceFils: null,
        currentProfitFils: null,
        newProfitFils: null,
      },
      value: null,
      status: "unknown",
      extraGaps: [gap],
    });
  }
  let delta = 0;
  for (const c of rows) {
    const next =
      c.quantityMilli === null ? p.newPriceFils : mulFilsByQuantityMilli(p.newPriceFils, c.quantityMilli);
    delta += next - c.costFils;
  }
  const newCostFils = product.unitCostFils + delta;
  const currentProfitFils = product.unitPriceFils - product.unitCostFils;
  const newProfitFils = product.unitPriceFils - newCostFils;
  return reportAnswer(input, {
    facts: {
      currentCostFils: product.unitCostFils,
      newCostFils,
      priceFils: product.unitPriceFils,
      currentProfitFils,
      newProfitFils,
    },
    value: newProfitFils,
    itemsCount: rows.length,
    rows: [
      {
        key: product.id,
        label: product.name,
        value: { unit: "fils" as const, amount: newProfitFils },
        open: { kind: "product" as const, id: product.id },
      },
    ],
  });
};

export const whatIfPrice: ReportFn = input => {
  if (input.params.productId === undefined || input.params.newPriceFils === undefined) {
    return needsInput(missingOf(input, ["productId", "newPriceFils"]), input);
  }
  const product = productsOf(input).find(x => x.id === input.params.productId);
  if (product === undefined) {
    return reportAnswer(input, {
      facts: {
        currentPriceFils: null,
        newPriceFils: null,
        costFils: null,
        currentProfitFils: null,
        newProfitFils: null,
      },
      value: null,
      status: "not_found",
    });
  }
  const cost = product.unitCostFils;
  if (cost === null) {
    return reportAnswer(input, {
      facts: {
        currentPriceFils: product.unitPriceFils,
        newPriceFils: input.params.newPriceFils,
        costFils: null,
        currentProfitFils: null,
        newProfitFils: null,
      },
      value: null,
      status: "unknown",
      extraGaps: [{ kind: "products_without_cost", count: 1 }],
    });
  }
  const newProfitFils = input.params.newPriceFils - cost;
  return reportAnswer(input, {
    facts: {
      currentPriceFils: product.unitPriceFils,
      newPriceFils: input.params.newPriceFils,
      costFils: cost,
      currentProfitFils: product.unitPriceFils - cost,
      newProfitFils,
    },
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
    return reportAnswer(input, {
      facts: { costFils: null, markupCenti: null, priceFils: null },
      value: null,
      status: "not_found",
    });
  }
  if (costFils === null) {
    return reportAnswer(input, {
      facts: { costFils: null, markupCenti: input.params.markupCenti, priceFils: null },
      value: null,
      status: "unknown",
      extraGaps: [{ kind: "products_without_cost", count: 1 }],
    });
  }
  /* السعر = التكلفة × (1 + النسبة)، أعلى 0.050. */
  const priceFils = ceilToFifty(costFils * (10_000 + input.params.markupCenti), 10_000);
  return reportAnswer(input, {
    facts: { costFils, markupCenti: input.params.markupCenti, priceFils },
    value: priceFils,
    itemsCount: 1,
  });
};

export const bulkSale: ReportFn = input => {
  const missing = missingOf(input, ["productId", "quantityMilli", "newPriceFils"]);
  if (missing.length > 0) return needsInput(missing, input);
  const product = productsOf(input).find(x => x.id === input.params.productId);
  if (product === undefined || product.unitCostFils === null) {
    return reportAnswer(input, {
      facts: {
        quantityMilli: input.params.quantityMilli,
        offeredPriceFils: input.params.newPriceFils,
        usualPriceFils: product?.unitPriceFils ?? null,
        unitCostFils: null,
        profitFils: null,
        usualProfitFils: null,
      },
      value: null,
      status: product === undefined ? "not_found" : "unknown",
      extraGaps: product === undefined ? [] : [{ kind: "products_without_cost", count: 1 }],
    });
  }
  const quantity = input.params.quantityMilli!;
  const profitFils = mulFilsByQuantityMilli(input.params.newPriceFils! - product.unitCostFils, quantity);
  const usualProfitFils = mulFilsByQuantityMilli(product.unitPriceFils - product.unitCostFils, quantity);
  return reportAnswer(input, {
    facts: {
      quantityMilli: quantity,
      offeredPriceFils: input.params.newPriceFils,
      usualPriceFils: product.unitPriceFils,
      unitCostFils: product.unitCostFils,
      profitFils,
      usualProfitFils,
    },
    value: profitFils,
    itemsCount: 1,
  });
};
