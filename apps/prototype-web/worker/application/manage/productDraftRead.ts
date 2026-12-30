/**
 * Post-execution audit (R-23 violation V1 — ProductEditorPage): the
 * product form's live «تكلفة الوحدة» figure as a READ with a body (the
 * M5.8 sale-diff posture: no write, no idempotency reservation).
 *
 * The binding owner correction (IMPACT.md §279: «حساب كل أرقام §8/§8.2 على
 * السيرفر، لأن R-23 تجعل السيرفر المصدر الوحيد») forbids the client from
 * summing component costs — the P-23 editor previously summed parsed fils
 * locally. This read receives the editor's current component rows (name +
 * parsed-costFils-or-null, parsing-only on the client) and answers the §8.2
 * unit cost exactly as the SAVE will record it: the Σ of COMPLETE rows
 * (trimmed name + safe integer fils ≥ 0), null («غير معروفة») when none —
 * the same incomplete-row contract the save applies (P-23's «الصف الناقص
 * يُشال عند الحفظ»), through M3.1's pure `productUnitCostFils`, never a
 * second implementation.
 *
 * أمر «المكونات المحفوظة» (31/12/2026 — م3): الصف المربوط يُرسل بمعرّف
 * المكوّن والعدد بالألف — والتكلفة تُقرأ هنا من المكوّن نفسه من قاعدة
 * المشروع (bداً في الواجهة: «تكلفة الصف وتكلفة الوحدة من قراءة
 * product-draft في الخادم»). الجواب يحمل لكل صف مربوط: الاسم وتكلفة
 * الواحد وتكلفة الصف (نصها الجاهز) — والوحدة = Σ (صفوف حرة + صفوف
 * مربوطة) بنفس معادلة الحفظ. معرّف مكوّن مجهول أو من مشروع آخر يُهمل
 * من الجواب (لا يُربَط ولا يُقرأ).
 */
import type postgres from "postgres";
import { productUnitCostFils } from "../../../../../src/domain/manage/products.js";
import { mulFilsByQuantityMilli } from "../../../../../src/domain/manage/money/index.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";

/** One editor component row as the form sends it (cost parsing is the
 * client's parse-only step; the SERVER decides which rows count). م3: صف
 * مربوط يرسل معرّف المكوّن والعدد بالألف — بلا أي مبلغ يُثق به. */
export interface ProductDraftComponentInput {
  name?: unknown;
  costFils?: unknown;
  savedComponentId?: unknown;
  quantityMilli?: unknown;
}

/** One BOUND row's live figures — every number from the saved component
 * itself (the server is the source; the client renders texts only). */
export interface ProductDraftBoundRow {
  savedComponentId: string;
  name: string;
  unitCostFils: number;
  rowCostFils: number;
  /** Field-style text («0.750») — ready for the row display. */
  rowCostText: string;
}

/** The draft read's response — the money value as ready field text. */
export interface ProductDraftResponse {
  /** Σ complete rows, or null when none (unknown — never 0 by default). */
  unitCostFils: number | null;
  /** Field-style text («18.000») — null when unknown. */
  unitCostText: string | null;
  /** م3: أرقام الصفوف المربوطة فقط (مطابقة بمعرّف المكوّن عند العرض). */
  boundRows: ProductDraftBoundRow[];
}

/** A row enters the Σ only when its trimmed name is non-empty and its
 * cost is a safe integer ≥ 0 — exactly the rows the save persists. */
function completeComponentFils(component: ProductDraftComponentInput): number | null {
  if (component === null || typeof component !== "object") return null;
  const name = component.name;
  const costFils = component.costFils;
  if (typeof name !== "string" || name.trim().length === 0) return null;
  if (typeof costFils !== "number" || !Number.isSafeInteger(costFils) || costFils < 0) return null;
  return costFils;
}

/** م3: الصف المربوط الكامل — معرّف نصي وعدد صحيح آمن > 0. */
function boundRowOf(
  component: ProductDraftComponentInput,
): { savedComponentId: string; quantityMilli: number } | null {
  if (component === null || typeof component !== "object") return null;
  const { savedComponentId, quantityMilli } = component;
  if (typeof savedComponentId !== "string" || savedComponentId.length === 0) return null;
  if (typeof quantityMilli !== "number" || !Number.isSafeInteger(quantityMilli) || quantityMilli <= 0) {
    return null;
  }
  return { savedComponentId, quantityMilli };
}

/** Read the P-23 draft's live unit cost — free rows pure as before, bound
 * rows through the project's own saved components (م3: the SERVER reads the
 * component's cost; a foreign/unknown id is skipped honestly, contributing
 * nothing). */
export async function readProductDraft(
  sql: postgres.Sql,
  projectId: string,
  body: unknown,
): Promise<ProductDraftResponse> {
  const bodyComponents: unknown =
    typeof body === "object" && body !== null && "components" in body
      ? (body as { components: unknown }).components
      : undefined;
  const rows = Array.isArray(bodyComponents) ? (bodyComponents as ProductDraftComponentInput[]) : [];
  const complete = rows
    .map(row => completeComponentFils(row))
    .filter((fils): fils is number => fils !== null)
    .map(costFils => ({ name: "x", costFils }));
  const boundInputs = rows
    .map(row => boundRowOf(row))
    .filter((row): row is { savedComponentId: string; quantityMilli: number } => row !== null);
  /* الصفوف المربوطة: دمج المكرر (جمع الأعداد) ثم قراءة المكوّنات من
   * المشروع نفسه — تكلفة الواحد منها وحدها (لا مبلغ من العميل). */
  const merged = new Map<string, number>();
  for (const row of boundInputs) {
    merged.set(row.savedComponentId, (merged.get(row.savedComponentId) ?? 0) + row.quantityMilli);
  }
  const ids = [...merged.keys()];
  const savedComponents = ids.length
    ? ((await sql`
        SELECT id, name, cost_minor FROM saved_component
        WHERE project_id = ${projectId} AND id IN ${sql(ids)}`) as Array<{
        id: string;
        name: string;
        cost_minor: string | number;
      }>)
    : [];
  const componentOf = new Map(savedComponents.map(c => [String(c.id), c]));
  const boundRows: ProductDraftBoundRow[] = [];
  for (const id of ids) {
    const component = componentOf.get(id);
    if (component === undefined) continue; /* مجهول أو من مشروع آخر — يُهمل */
    const unitCostFils = Number(component.cost_minor);
    const quantityMilli = merged.get(id)!;
    const rowCostFils = mulFilsByQuantityMilli(unitCostFils, quantityMilli);
    boundRows.push({
      savedComponentId: id,
      name: String(component.name),
      unitCostFils,
      rowCostFils,
      rowCostText: jodTextFromFils(rowCostFils),
    });
    complete.push({ name: "x", costFils: rowCostFils });
  }
  const unitCostFils = productUnitCostFils(complete);
  return {
    unitCostFils,
    unitCostText: unitCostFils === null ? null : jodTextFromFils(unitCostFils),
    boundRows,
  };
}
