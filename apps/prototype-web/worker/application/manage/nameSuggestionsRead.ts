/**
 * Post-execution audit (UX §2.0 C-05 / spec R-14, H2+M13): the C-05 name
 * fields' «اقتراحات من الأسماء السابقة» — a READ-ONLY query route (the
 * line-suggestions posture: no body, R-24 — the signed-in caller's own
 * project).
 *
 * R-14: «Counterparty names are free text, trimmed. No customer/supplier
 * entities. Name matching is exact after trimming. The UI offers
 * suggestions from previously used names.» — so the ONLY name source is
 * the operations' counterparty_name column (customers, suppliers and
 * persons alike; there are no entities to join). This read answers the
 * distinct names, MOST-RECENTLY-USED first; the typed-text matching
 * itself («المطابقة بعد حذف المسافات» — C-05) is a pure client-side
 * filter over this list, so the form opens with ONE fetch and filters as
 * the user types.
 */
import type postgres from "postgres";

/** The suggestions response: the recent distinct names, newest use first. */
export interface NameSuggestionsResponse {
  names: string[];
}

/** The most recently used distinct counterparty names (cap 50). */
export async function readNameSuggestions(
  sql: postgres.Sql,
  projectId: string,
): Promise<NameSuggestionsResponse> {
  const rows = (await sql`
    SELECT o.counterparty_name AS name, max(o.created_at) AS last_used
    FROM operation o
    WHERE o.project_id = ${projectId} AND o.counterparty_name IS NOT NULL
      AND o.status = 'active'
    GROUP BY o.counterparty_name
    ORDER BY last_used DESC, name
    LIMIT 50`) as Array<{ name: string; last_used: unknown }>;
  return { names: rows.map(r => String(r.name).trim()).filter(n => n.length > 0) };
}
