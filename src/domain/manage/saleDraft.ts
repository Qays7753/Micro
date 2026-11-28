/**
 * M5.8 (Manage v2 phase 5 — spec §3.5, §8, UX P-60): the DRAFT sale's
 * figures — the server side of the sale form's live preview. The client
 * never sums a price or a cost (the golden rule); every figure the form
 * displays comes from HERE:
 *
 *  - the SUGGESTED FINAL PRICE (§3.5's C-01 auto-fill): Σ over the priced
 *    lines of round_half_up(quantity × unit price) — exactly one rounding
 *    per multiplication, M1.7's mulFilsByQuantityMilli — null when NO line
 *    has a price.
 *  - the EXPECTED PROFIT (§8): expectedProfitFils of the EFFECTIVE final
 *    price — the user's own edited value when given, else the suggested
 *    one — minus the draft's delivery cost; null when there is no effective
 *    final price or any line's cost is unknown.
 *
 * PURE (M1.6 boundary): the caller resolves each line's snapshot (price and
 * cost) against the live products — the same M3.1 builders OP-SALE-CREATE
 * snapshots with — and passes the resolved rows in. No I/O, no clock.
 */
import { expectedProfitFils } from "./figures/index.js";
import { mulFilsByQuantityMilli } from "./money/index.js";

/** One resolved draft line: what the preview needs per line (§3.5). */
export interface SaleDraftLineFigures {
  /** The line's quantity in milli-units (> 0). */
  quantityMilli: number;
  /** The line's unit price in fils — null for an unpriced line. */
  unitPriceFils: number | null;
  /** The line's unit cost in fils — null when unknown (§8's rule). */
  unitCostFils: number | null;
}

/** The draft's computed figures — both money values, no display text. */
export interface SaleDraftFigures {
  /** Σ round_half_up(qty × price) over the PRICED lines; null when none. */
  suggestedFinalFils: number | null;
  /** §8's expected profit of the effective final price; null when unknown. */
  expectedProfitFils: number | null;
}

/** The draft sale's figures (§3.5 suggested final + §8 expected profit). */
export function saleDraftFigures(input: {
  lines: readonly SaleDraftLineFigures[];
  /** The user's OWN final price when edited; null/undefined = not edited. */
  finalPriceFils: number | null;
  /** The draft's delivery-cost field (§8 subtracts it from the profit). */
  deliveryCostFils: number;
}): SaleDraftFigures {
  let suggested: number | null = null;
  for (const line of input.lines) {
    if (line.unitPriceFils === null) continue;
    suggested = (suggested ?? 0) + mulFilsByQuantityMilli(line.unitPriceFils, line.quantityMilli);
  }
  const effective = input.finalPriceFils ?? suggested;
  return {
    suggestedFinalFils: suggested,
    expectedProfitFils: expectedProfitFils(
      effective,
      input.lines,
      input.deliveryCostFils,
      mulFilsByQuantityMilli,
    ),
  };
}
