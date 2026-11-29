/**
 * Post-execution audit (R-23 violation V1 — ProductEditorPage): the
 * product form's live «تكلفة الوحدة» figure as a READ with a body (the
 * M5.8 sale-diff posture: no write, no idempotency reservation).
 *
 * The binding owner correction (IMPACT.md §279: «حساب كل أرقام §8/§8.2
 * على السيرفر، لأن R-23 تجعل السيرفر المصدر الوحيد») forbids the client
 * from summing component costs — the P-23 editor previously summed parsed
 * fils locally. This read receives the editor's current component rows
 * (name + parsed-costFils-or-null, parsing-only on the client) and answers
 * the §8.2 unit cost exactly as the SAVE will record it: the Σ of COMPLETE
 * rows (trimmed name + safe integer fils ≥ 0), null («غير معروفة») when
 * none — the same incomplete-row contract the save applies (P-23's
 * «الصف الناقص يُشال عند الحفظ»), through M3.1's pure
 * `productUnitCostFils`, never a second implementation.
 */
import { productUnitCostFils } from "../../../../../src/domain/manage/products.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";

/** One editor component row as the form sends it (cost parsing is the
 * client's parse-only step; the SERVER decides which rows count). */
export interface ProductDraftComponentInput {
  name?: unknown;
  costFils?: unknown;
}

/** The draft read's response — the money value as ready field text. */
export interface ProductDraftResponse {
  /** Σ complete rows, or null when none (unknown — never 0 by default). */
  unitCostFils: number | null;
  /** Field-style text («18.000») — null when unknown. */
  unitCostText: string | null;
}

/** A row enters the Σ only when its trimmed name is non-empty and its
 * cost is a safe integer ≥ 0 — exactly the rows the save persists. */
function completeComponentFils(component: ProductDraftComponentInput): number | null {
  if (component === null || typeof component !== "object") return null;
  const name = component.name;
  const costFils = component.costFils;
  if (typeof name !== "string" || name.trim().length === 0) return null;
  if (typeof costFils !== "number" || !Number.isSafeInteger(costFils) || costFils < 0)
    return null;
  return costFils;
}

/** Read the P-23 draft's live unit cost. Pure: no DB, no state — the
 * body is the whole query (the sale-diff posture). */
export function readProductDraft(body: unknown): ProductDraftResponse {
  const components: unknown =
    typeof body === "object" && body !== null && "components" in body
      ? (body as { components: unknown }).components
      : undefined;
  const rows = Array.isArray(components) ? components : [];
  const complete = rows
    .map(row => completeComponentFils(row as ProductDraftComponentInput))
    .filter((fils): fils is number => fils !== null)
    .map(costFils => ({ name: "x", costFils }));
  const unitCostFils = productUnitCostFils(complete);
  return {
    unitCostFils,
    unitCostText: unitCostFils === null ? null : jodTextFromFils(unitCostFils),
  };
}
