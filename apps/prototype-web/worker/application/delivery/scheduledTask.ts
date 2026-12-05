/**
 * Delivery v2 scheduled task — the STRUCTURE only (delivery plan part 2أ item
 * 5, plan §3.3): an isolated Cloudflare Cron-driven tick that (a) applies the
 * automatic status transitions of the 12-state model and (b) sends their
 * reminders, idempotently. In this foundation part the transition registry
 * is EMPTY on purpose — each build part (3ب, 3ج…) registers its own rules as
 * its screens and states land; the tick's contract, run summary, and
 * idempotency discipline are fixed HERE so later parts only add rules.
 *
 * Isolation (owner answer to phase-1 question 4 — تقرير المرحلة 1 §2):
 * completely separate from the contract-19 in-app reminders processor
 * (api/reminders.ts). Nothing here calls into it and nothing there calls
 * into delivery v2; both run from the same `scheduled` export as two
 * isolated dispatches.
 *
 * Idempotency (plan §3.3): re-running the tick never duplicates a
 * transition or a notification. Today's only live rule — the G-03
 * notification-box retention purge — is naturally idempotent (deleting
 * rows older than the retention horizon twice deletes nothing new the
 * second time). The permanent booking/driver event logs are never touched
 * by the tick: they are append-only (2أ item 4), and the box is NOT the
 * permanent log.
 *
 * Invocation paths (mirroring reminders exactly):
 * 1. The worker `scheduled` export (Cron Trigger — an owner/Manus setup
 *    step outside the repository).
 * 2. POST /api/admin/delivery-v2/scheduled/run — the admin-only manual run
 *    for local emulation and tests.
 */

import type { Db } from "../../db/db.ts";
import { readDeliveryV2Settings } from "./settings.ts";

/** One registered automatic-transition rule. The registry is empty in 2أ
 * (structure only); later parts push their rules here. Every rule MUST be
 * idempotent: repeated runs of the same rule over the same rows produce no
 * second transition, no second event row, no second notification. */
export interface DeliveryTransitionRule {
  id: string;
  /** Source: the spec row that defines this rule (e.g. «3.2: مؤكد بلا حركة
   * ← لم يكتمل تلقائياً»). Recorded in the rule so the registry reads as
   * the audit table of the model's automatic edges. */
  source: string;
}

/** The transition registry — EMPTY in part 2أ by design. */
export const DELIVERY_TRANSITION_RULES: readonly DeliveryTransitionRule[] = [];

export interface DeliveryScheduledRunSummary {
  ranAt: number;
  /** Rules registered at run time (structure proof for the report). */
  registeredRules: number;
  /** Automatic transitions applied (0 until the rules land). */
  transitionsApplied: number;
  /** Notifications sent by the tick's rules (0 until the rules land). */
  notificationsSent: number;
  /** G-03 box rows purged by retention this run. */
  notificationsPurged: number;
  /** The retention horizon actually used (from settings, not a constant). */
  retentionDays: number;
}

/**
 * One delivery v2 tick. Never throws across rules (a failure aborts the run
 * honestly — the summary is only returned on a clean pass), never mutates
 * product state while the registry is empty, and never writes anything twice.
 */
export async function runDeliveryScheduledTick(db: Db, now: number): Promise<DeliveryScheduledRunSummary> {
  const settings = await readDeliveryV2Settings(db);
  const retentionCutoff = now - settings.notificationsRetentionDays * 24 * 60 * 60 * 1000;
  // G-03 «مدة البقاء 30 يوماً [اقتراح]» — the notification BOX only. The
  // network_audit_event trail and the two permanent delivery event logs are
  // out of scope by contract (they are never deleted).
  const purge = await db
    .prepare("DELETE FROM network_notification WHERE created_at < ?")
    .bind(retentionCutoff)
    .run();
  return {
    ranAt: now,
    registeredRules: DELIVERY_TRANSITION_RULES.length,
    transitionsApplied: 0,
    notificationsSent: 0,
    notificationsPurged: purge.meta.changes,
    retentionDays: settings.notificationsRetentionDays,
  };
}
