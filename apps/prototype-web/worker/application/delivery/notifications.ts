/**
 * Delivery v2 notification foundation (delivery plan part 2أ item 6 — spec
 * §12): the closed type set for every notification the new delivery flow can
 * send, plus the composer that writes one row into the in-app notification
 * box (network_notification) — the box is the authoritative surface; Web Push
 * is a best-effort side-channel on top (G09/د-6 posture, webPush.ts).
 *
 * The notification TEXT is never rendered here: rows carry the type plus the
 * payload variables ({السائق}, {المبلغ}, {اليوم}…), and the client renders
 * the final sentence from the `dl.*` strings catalog (application/delivery/
 * strings on the client — spec §12 texts live there verbatim). This keeps
 * every user-facing string in exactly one place and the worker free of
 * display literals.
 *
 * The open screens (target_path) follow the client v2 routes as they land
 * with each build part; this module owns the shared constants so the
 * composer callers never hard-code paths.
 */

import { notify, DELIVERY_V2_NOTIFICATION_TYPES, type NotificationType } from "../../audit.ts";

/** Closed set — delivery v2 notification types. Defined in audit.ts next to
 * the other two closed sets (one import direction, no cycle) and re-exported
 * here for delivery callers. */
export { DELIVERY_V2_NOTIFICATION_TYPES };

export type DeliveryV2NotificationType = (typeof DELIVERY_V2_NOTIFICATION_TYPES)[number];

export function isDeliveryV2NotificationType(value: string): value is DeliveryV2NotificationType {
  return (DELIVERY_V2_NOTIFICATION_TYPES as readonly string[]).includes(value);
}

/** Client v2 route paths the composer targets (added with each build part;
 * G-03's box opens the notification's target screen — spec §12.1). */
export const DELIVERY_V2_TARGETS = {
  /** G-03 — the notification center itself (admin alerts). */
  notifications: "/v2/notifications",
  /** G-05 — the enable-and-test screen (trial notification lands here). */
  notificationsSetup: "/v2/notifications/setup",
} as const;

export interface DeliveryV2Notification {
  identityId: string;
  type: DeliveryV2NotificationType;
  targetPath: string;
  /** The text variables the client catalog needs ({السائق}, {المبلغ}…). */
  payload?: Record<string, unknown>;
  /** Fixed key: re-running a producer never duplicates the row
   * (ON CONFLICT DO NOTHING — the notify() contract). */
  idempotencyKey: string;
}

/** Write one delivery v2 notification row (idempotent by key). */
export async function notifyDeliveryV2(
  db: Parameters<typeof notify>[0],
  entry: DeliveryV2Notification,
  now: number,
): Promise<void> {
  await notify(db, { ...entry, type: entry.type as unknown as NotificationType }, now);
}

/** G-05's trial notification — sent to the caller themself. */
export function buildTestNotification(identityId: string, now: number): DeliveryV2Notification {
  return {
    identityId,
    type: "dv2_test",
    targetPath: DELIVERY_V2_TARGETS.notificationsSetup,
    payload: { trial: true },
    idempotencyKey: `dv2_test:${identityId}:${now}`,
  };
}
