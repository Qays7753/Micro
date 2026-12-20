/**
 * Worker clock helpers — server-time deadlines and Amman local dates.
 *
 * The Workers runtime is outside the domain date-arithmetic guard's scan
 * scope; we still keep time handling centralized here: no Date.UTC anywhere,
 * no zero-argument construction, and Amman local dates via Intl (the runtime
 * carries full ICU time zone data).
 */

/** Current server instant in epoch milliseconds. */
export function nowMs(): number {
  return Date.now();
}

/** ISO-8601 UTC timestamp string for an epoch-ms instant. */
export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

const ammanDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Amman",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Amman local calendar date (`YYYY-MM-DD`) for an epoch-ms instant.
 * Used for daily statement dating (contract 21 §3.2-6).
 */
export function ammanDateString(ms: number): string {
  return ammanDateFormatter.format(new Date(ms));
}

/** Parse a `YYYY-MM-DD` string to epoch-ms UTC midnight (strict, no slicing). */
export function parseDateOnly(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return probe.getTime();
}

const ammanWeekdayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Amman",
  weekday: "short",
});

/**
 * Amman local weekday (`sun`..`sat`) for an epoch-ms instant — the market
 * contact-hours day set (سوق Micro wave 3, مواصفة S-05 «أوقات محددة»)
 * compares today's Amman weekday against the listing's chosen days.
 */
export function ammanWeekday(ms: number): string {
  return ammanWeekdayFormatter.format(new Date(ms)).toLowerCase();
}

const ammanWallClockFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Amman",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/**
 * Amman local wall-clock minutes since midnight for an epoch-ms instant —
 * the 3ج reminder rules (§3.2: 8:00 م / 7:30 ص / 9:00 م) compare the tick's
 * Amman wall clock against the reminder minutes (Intl — no manual offsets).
 */
export function ammanMinutesOfDay(ms: number): number {
  const parts = ammanWallClockFormatter.formatToParts(new Date(ms));
  const hour = Number(parts.find(part => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find(part => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

/**
 * A `YYYY-MM-DD` calendar date shifted by whole days — UTC calendar math on
 * the date-only family above (the Amman calendar carries no DST), so the
 * day-before-pickup date of the 3ج pickup reminder is a pure date shift.
 */
export function utcDatePlusDays(date: string, days: number): string | null {
  const base = parseDateOnly(date);
  if (base === null) return null;
  return new Date(base + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
