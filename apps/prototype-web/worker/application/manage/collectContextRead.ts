/**
 * M5.8 (Manage v2 phase 5 — spec §5 OP-COLLECT/OP-PAY, UX P-63 «تحصيل أو
 * سداد»): the collect form's context — a READ with a body (the
 * reconcile-diff posture: no write, no idempotency reservation).
 *
 * The form needs two things the ONE read module does not expose as-is:
 *  - the per-name TOTALS of the open lines in ONE direction («بقي {amount}»
 *    — the SUM of a name's remaining lines is a server figure; the client
 *    never adds), with the suggestion ordering (most remaining first, then
 *    the name); and
 *  - the LOCKED line when the form opens on one (P-45/P-21/P-20) — its
 *    resolved name and remaining, ready-formatted.
 *
 * The per-sale lock itself (P-21's «تحصيل» → the sale's open line) is
 * resolved by the client from figures.balanceLines[].saleId — finding a
 * row is not a computation; THIS read stays the sums' single home.
 */
import type postgres from "postgres";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";
import { computeManageFigures } from "./readModel.js";

/** The locked line's display row (null when the form is not locked). */
export interface CollectContextLocked {
  lineId: string;
  name: string | null;
  remainingFils: number;
  remainingText: string;
}

/** The collect-context response — every money value as ready text. */
export interface CollectContextResponse {
  /** The names with open lines in the direction, most remaining first. */
  names: Array<{ name: string; remainingFils: number; remainingText: string }>;
  /** The locked line (P-63 opened on a specific line), if any. */
  locked: CollectContextLocked | null;
}

/** Read the collect form's context: the direction's per-name totals and
 *  the locked line. */
export async function readCollectContext(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  body: Record<string, unknown>,
): Promise<CollectContextResponse> {
  const direction = body.direction;
  if (direction !== "to_me" && direction !== "by_me") throw new OperationRejected("E-AMOUNT");

  const figures = await computeManageFigures(sql, projectId, today, "month");
  const totals = new Map<string, number>();
  for (const line of figures.balanceLines) {
    if (line.direction !== direction || line.outstandingFils <= 0) continue;
    if (line.counterpartyName === null || line.counterpartyName.trim().length === 0) continue;
    totals.set(line.counterpartyName, (totals.get(line.counterpartyName) ?? 0) + line.outstandingFils);
  }
  const names = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([name, fils]) => ({
      name,
      remainingFils: fils,
      remainingText: `${jodTextFromFils(fils)} د`,
    }));

  let locked: CollectContextLocked | null = null;
  if (typeof body.lineId === "string" && body.lineId.length > 0) {
    const line = figures.balanceLines.find(l => l.id === body.lineId);
    if (line !== undefined) {
      locked = {
        lineId: line.id,
        name: line.counterpartyName,
        remainingFils: line.outstandingFils,
        remainingText: line.text,
      };
    }
  }
  return { names, locked };
}
