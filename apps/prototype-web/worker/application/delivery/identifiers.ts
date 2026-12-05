/**
 * Delivery v2 identifiers (delivery plan part 2أ item 2 — spec §0.4.1):
 * the driver number («السائق 1042», D- prefix only in admin search) and the
 * booking number («الحجز 20931», B- prefix only in admin search). Sequential,
 * never repeated, never reused — the two PostgreSQL sequences from migration
 * 0021 only move forward, so a rolled-back allocation leaves a gap (safe)
 * but can never hand the same number to a second record.
 *
 * The sequence start values (1000/20000) sit next to the spec's examples
 * (D-1042, B-20931); they are an implementation choice documented in the
 * migration header, and no code assumes a specific start — tests assert
 * distinctness and monotonicity, not fixed values.
 */

import { rowNumber, type Db } from "../../db/db.ts";

/** The next driver number (D-xxxx) — allocated when application step 1 is
 * saved (3أ); this module is the single allocation path. */
export async function allocateDriverNo(db: Db): Promise<number> {
  const row = await db.prepare("SELECT nextval('delivery_driver_no_seq') AS value").first();
  if (row === null) throw new Error("driver number sequence returned no row");
  return rowNumber(row, "value");
}

/** The next booking number (B-xxxxx) — allocated when the booking draft is
 * created (3ب); this module is the single allocation path. */
export async function allocateBookingNo(db: Db): Promise<number> {
  const row = await db.prepare("SELECT nextval('delivery_booking_no_seq') AS value").first();
  if (row === null) throw new Error("booking number sequence returned no row");
  return rowNumber(row, "value");
}

/** The number as the UI shows it: no prefix, plain digits (spec §0.4.1). */
export function displayNo(no: number): string {
  return String(no);
}
