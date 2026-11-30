/**
 * M5.8 (Manage v2 phase 5 — spec §3.3/R-14, UX P-61 «اختييار بند»): the
 * line-picker's suggestions — a READ-ONLY query route (no body, the
 * figures route's posture, R-24: the signed-in caller's own project).
 *
 * What the picker shows, in order:
 *  1. the ACTIVE products matching the typed text (the empty query lists
 *     them all) — MOST-USED first (the sale_line usage count), then by
 *     name; each with its unit label and unit price (the picker's row).
 *     Archived products are never suggested (§3.3).
 *  2. the previous FREE-TEXT descriptions matching — distinct, most-used
 *     first (R-14's «الأوصاف النصية السابقة»).
 *  3. exactMatch — whether the typed text exactly matches (case-insensitive
 *     after trim) one of them; the picker shows its «وصف نصي» row only
 *     when it does NOT.
 */
import type postgres from "postgres";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";

/** One suggested product row (the picker's «منتجاتي» list). */
export interface LineSuggestionProduct {
  productId: string;
  name: string;
  unitLabel: string | null;
  unitPriceFils: number;
  /** Field-style text of the unit price («25.000»). */
  unitPriceText: string;
  /** How many sale lines ever used this product (the ordering key). */
  usedCount: number;
}

/** The suggestions response. */
export interface LineSuggestionsResponse {
  products: LineSuggestionProduct[];
  descriptions: Array<{ description: string; usedCount: number }>;
  exactMatch: boolean;
}

/** Read the picker's suggestions for the typed text. */
export async function readLineSuggestions(
  sql: postgres.Sql,
  projectId: string,
  query: string,
): Promise<LineSuggestionsResponse> {
  const q = query.trim();
  const pattern = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const like = q.length === 0 ? null : pattern;
  const productRows = (await sql`
    SELECT p.id, p.name, p.unit_label, p.unit_price_minor,
           (SELECT count(*)::int FROM sale_line l
             WHERE l.project_id = ${projectId} AND l.product_id = p.id) AS used
    FROM product p
    WHERE p.project_id = ${projectId} AND p.archived = false
      AND (${like}::text IS NULL OR p.name ILIKE ${like})
    ORDER BY used DESC, p.name
    LIMIT 10`) as Array<{
    id: string;
    name: string;
    unit_label: string | null;
    unit_price_minor: string | number;
    used: number;
  }>;
  const descriptionRows = (await sql`
    SELECT l.description, count(*)::int AS used
    FROM sale_line l
    WHERE l.project_id = ${projectId} AND l.product_id IS NULL
      AND (${like}::text IS NULL OR l.description ILIKE ${like})
    GROUP BY l.description
    ORDER BY used DESC, l.description
    LIMIT 5`) as Array<{ description: string; used: number }>;
  const exact =
    q.length > 0 &&
    (productRows.some(p => p.name.toLowerCase() === q.toLowerCase()) ||
      descriptionRows.some(d => d.description.toLowerCase() === q.toLowerCase()));
  return {
    products: productRows.map(p => ({
      productId: String(p.id),
      name: String(p.name),
      unitLabel: p.unit_label === null ? null : String(p.unit_label),
      unitPriceFils: Number(p.unit_price_minor),
      unitPriceText: jodTextFromFils(Number(p.unit_price_minor)),
      usedCount: Number(p.used),
    })),
    descriptions: descriptionRows.map(d => ({
      description: String(d.description),
      usedCount: Number(d.used),
    })),
    exactMatch: exact,
  };
}
