/**
 * M5.8 (Manage v2 phase 5 — spec §3.5/§8, UX P-60/P-62): the sale form's
 * DRAFT figures — a READ with a body (the M5.7 reconcile-diff posture: no
 * write, no idempotency reservation). The client sends its current lines
 * (the same shape OP-SALE-CREATE takes) and receives, ready-formatted:
 *
 *  - per line: the resolved unit cost (the SAME M3.1 snapshot resolution
 *    the create planner performs — the live product's components, the
 *    line's editedComponents overriding them) — P-62's «تكلفة الوحدة».
 *  - the suggested final price (§3.5's auto-fill) as a FIELD text
 *    («53.000», jodTextFromFils — no currency suffix) and
 *  - the expected profit (§8) as a LABEL text («17.000 د»).
 *
 * Zero client math (the golden rule): every figure the form shows is built
 * here from the domain module src/domain/manage/saleDraft.ts.
 */
import type postgres from "postgres";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
import {
  freeTextLineSnapshot,
  productLineSnapshot,
  type ProductComponentForm,
} from "../../../../../src/domain/manage/products.js";
import { saleDraftFigures } from "../../../../../src/domain/manage/saleDraft.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";
/* F3 (§14.2): قيمة القاعدة R-3 من ملف الإعدادات الوحيد. */
import { MANAGE_QUANTITY_MILLI_PER_UNIT } from "../../../../../src/domain/manage/config.js";

/** One draft line as the form sends it — the OP-SALE-CREATE line shape. */
export interface SaleDraftLineInput {
  productId?: unknown;
  description?: unknown;
  quantityMilli?: unknown;
  unitPriceFils?: unknown;
  editedComponents?: unknown;
}

/** The draft read's response — every money value as ready text. */
export interface SaleDraftFiguresResponse {
  /** Per line, in order: the resolved unit cost (null = unknown). */
  lines: Array<{
    unitCostFils: number | null;
    /** Field-style text («18.000») — null when unknown. */
    unitCostText: string | null;
  }>;
  suggestedFinalFils: number | null;
  /** Field-style text of the suggested final price («53.000»). */
  suggestedFinalText: string | null;
  expectedProfitFils: number | null;
  /** Label-style text of the expected profit («17.000 د»). */
  expectedProfitText: string | null;
  /** M5.9 (P-71 من P-60): المتبقي بعد التحصيل المرشَّح في «حفظ وتم
   *  التسليم» (السعر الفعلي − التحصيل؛ طرح خادمي) — null عند ≤ 0. */
  remainingAfterCollectFils: number | null;
  remainingAfterCollectText: string | null;
}

/** One line's quantity: default MANAGE_QUANTITY_MILLI_PER_UNIT (× 1), positive
 * milli (E-QTY, R-3 — from the one config module). */
function requireQuantityMilli(value: unknown): number {
  if (value === undefined) return MANAGE_QUANTITY_MILLI_PER_UNIT;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    throw new OperationRejected("E-QTY");
  return value;
}

/** One line's optional unit price (0 is a value — §3.5). */
function optionalPriceFils(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new OperationRejected("E-AMOUNT");
  return value;
}

/** A component row of a line's editedComponents (§3.3's discard rule). */
function editedComponentsOf(value: unknown): ProductComponentForm[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new OperationRejected("E-AMOUNT");
  const forms: ProductComponentForm[] = [];
  for (const row of value) {
    if (row === null || typeof row !== "object") continue;
    const { name, costFils } = row as { name?: unknown; costFils?: unknown };
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (typeof costFils !== "number" || !Number.isSafeInteger(costFils) || costFils < 0) continue;
    if (trimmed.length === 0) continue;
    forms.push({ name: trimmed, costFils });
  }
  return forms;
}

/** The optional final-price override (> 0 when set — §3.4). */
function optionalFinalPriceFils(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    throw new OperationRejected("E-AMOUNT");
  return value;
}

/** The optional delivery-cost field (≥ 0 — it subtracts from the profit). */
function optionalDeliveryCostFils(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new OperationRejected("E-AMOUNT");
  return value;
}

/** Read the draft's figures — resolve the product snapshots, then the pure
 * domain computation, then the display texts. */
export async function readSaleDraftFigures(
  sql: postgres.Sql,
  projectId: string,
  body: Record<string, unknown>,
): Promise<SaleDraftFiguresResponse> {
  const rawLines = body.lines;
  if (!Array.isArray(rawLines)) throw new OperationRejected("E-AMOUNT");
  // Validate + split: product lines resolve against the live products
  // (exactly one query per table, not per line).
  const productIds: string[] = [];
  const parsed = rawLines.map(line => {
    if (line === null || typeof line !== "object") throw new OperationRejected("E-AMOUNT");
    const { productId, description, quantityMilli, unitPriceFils, editedComponents } = line as {
      productId?: unknown;
      description?: unknown;
      [key: string]: unknown;
    };
    const row = {
      productId: undefined as string | undefined,
      description: undefined as string | undefined,
      quantityMilli: requireQuantityMilli(quantityMilli),
      unitPriceFils: optionalPriceFils(unitPriceFils),
      editedComponents: editedComponentsOf(editedComponents),
    };
    if (productId !== undefined && productId !== null) {
      /* A uuid-shaped id only: anything else is a malformed line (the DB
       * would reject the literal with a 500 — §11's E-AMOUNT is the truth). */
      if (typeof productId !== "string" || !/^[0-9a-f-]{36}$/i.test(productId))
        throw new OperationRejected("E-AMOUNT");
      row.productId = productId;
      productIds.push(productId);
    } else {
      if (typeof description !== "string" || description.trim().length === 0)
        throw new OperationRejected("E-AMOUNT");
      row.description = description.trim();
    }
    return row;
  });

  const products = new Map<
    string,
    { name: string; unitPriceFils: number; components: ProductComponentForm[] }
  >();
  if (productIds.length > 0) {
    const productRows = (await sql`
      SELECT id, name, unit_price_minor FROM product
      WHERE project_id = ${projectId} AND id = ANY(${productIds})`) as Array<{
      id: string;
      name: string;
      unit_price_minor: string | number;
    }>;
    const componentRows = (await sql`
      SELECT product_id, name, cost_minor FROM product_component
      WHERE project_id = ${projectId} AND product_id = ANY(${productIds})
      ORDER BY position`) as Array<{ product_id: string; name: string; cost_minor: string | number }>;
    for (const row of productRows) {
      products.set(String(row.id), {
        name: String(row.name),
        unitPriceFils: Number(row.unit_price_minor),
        components: [],
      });
    }
    for (const row of componentRows) {
      products.get(String(row.product_id))?.components.push({
        name: String(row.name),
        costFils: Number(row.cost_minor),
      });
    }
    for (const id of productIds) {
      if (!products.has(id)) throw new OperationRejected("E-AMOUNT");
    }
  }

  // Resolve every line's snapshot (the M3.1 builders) and collect the pure
  // inputs of the domain computation.
  const lineFigures: Array<{
    quantityMilli: number;
    unitPriceFils: number | null;
    unitCostFils: number | null;
  }> = [];
  for (const line of parsed) {
    if (line.productId !== undefined) {
      const product = products.get(line.productId)!;
      const snapshot = productLineSnapshot(
        { name: product.name, unitPriceFils: product.unitPriceFils },
        product.components,
        line.editedComponents,
      );
      lineFigures.push({
        quantityMilli: line.quantityMilli,
        // P-62: an explicit price overrides the product's, for this order only.
        unitPriceFils: line.unitPriceFils ?? snapshot.unitPriceFils,
        unitCostFils: snapshot.unitCostFils,
      });
      continue;
    }
    const snapshot = freeTextLineSnapshot(line.description, line.unitPriceFils ?? undefined);
    lineFigures.push({
      quantityMilli: line.quantityMilli,
      unitPriceFils: snapshot.unitPriceFils,
      unitCostFils: null,
    });
  }

  const figures = saleDraftFigures({
    lines: lineFigures,
    finalPriceFils: optionalFinalPriceFils(body.finalPriceFils),
    deliveryCostFils: optionalDeliveryCostFils(body.deliveryCostFils),
  });
  /* P-71: التحصيل المرشَّح (إن أُرسل) والمتبقي بعده — طرح خادمي. */
  const collectFils =
    body.collectFils === undefined || body.collectFils === null
      ? null
      : typeof body.collectFils === "number" && Number.isSafeInteger(body.collectFils) && body.collectFils > 0
        ? body.collectFils
        : null;
  if (body.collectFils !== undefined && body.collectFils !== null && collectFils === null) {
    throw new OperationRejected("E-AMOUNT");
  }
  const effective = optionalFinalPriceFils(body.finalPriceFils) ?? figures.suggestedFinalFils;
  const remainingAfterCollectFils =
    effective === null || collectFils === null
      ? null
      : effective - collectFils > 0
        ? effective - collectFils
        : null;
  return {
    lines: lineFigures.map(l => ({
      unitCostFils: l.unitCostFils,
      unitCostText: l.unitCostFils === null ? null : jodTextFromFils(l.unitCostFils),
    })),
    suggestedFinalFils: figures.suggestedFinalFils,
    suggestedFinalText:
      figures.suggestedFinalFils === null ? null : jodTextFromFils(figures.suggestedFinalFils),
    expectedProfitFils: figures.expectedProfitFils,
    expectedProfitText:
      figures.expectedProfitFils === null ? null : `${jodTextFromFils(figures.expectedProfitFils)} د`,
    remainingAfterCollectFils,
    remainingAfterCollectText:
      remainingAfterCollectFils === null ? null : `${jodTextFromFils(remainingAfterCollectFils)} د`,
  };
}
