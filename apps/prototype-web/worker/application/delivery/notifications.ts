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
 * G-03's box opens the notification's target screen — spec §12.1).
 * ش5 (أمر مركز إشعارات واحد 29/12/2026): هدف «notifications» صار المركز
 * الواحد /notifications بدل رابط التوصيل القديم — الإحالة القديمة تبقى
 * حية لكن الهدف الجديد يفتح الصفحة الواحدة مباشرة. */
export const DELIVERY_V2_TARGETS = {
  /** The notification center itself (admin alerts). */
  notifications: "/notifications",
  /** G-05 — the enable-and-test screen (trial notification lands here). */
  notificationsSetup: "/v2/notifications/setup",
  /** D-03 — the application status screen (rejection/suspension land here). */
  driverStatus: "/v2/driver/status",
  /** D-04 — the welcome screen (acceptance lands here — ر-س1). */
  driverWelcome: "/v2/driver/welcome",
  /** D-13 — the driver profile (profile-edit decisions land here). */
  driverProfile: "/v2/driver/profile",
  /** D-05 — the requests list (§12.3 new requests and reactivation). */
  driverRequests: "/v2/driver/requests",
  /** D-08 — the driver's work list (pickup/delivery-day reminders). */
  driverWork: "/v2/driver/work",
  /** D-11 — the driver's log «سجلّي» (3د: new rating lands in تقييماتي). */
  driverLog: "/v2/driver/log",
  /** O-01 — the directory (project suspension/restore banners §12.2). */
  directory: "/v2/directory",
  /** O-09 — the owner's bookings list. */
  ownerBookings: "/v2/bookings",
  /** O-15 — المبالغ لدى السائقين (3ج). */
  ownerMoney: "/v2/money",
  /** A-02 — the driver requests queue (§12.4 admin alerts on it). */
  adminDriverRequests: "/v2/admin/delivery/requests",
  /** A-08 — the administration's case queue (3ج: حجوزات لدى الإدارة). */
  adminCases: "/v2/admin/delivery/cases",
} as const;

/** A-09 — one administration case (3ج). */
export function adminCaseTarget(caseId: string): string {
  return `/v2/admin/delivery/cases/${caseId}`;
}

/** O-15 — one driver's money page (3ج). */
export function ownerMoneyTarget(driverProfileId: string): string {
  return `/v2/money/${driverProfileId}`;
}

/** A-03 — one application's review screen (the driver profile id rides the path). */
export function adminApplicationTarget(driverProfileId: string): string {
  return `/v2/admin/delivery/requests/${driverProfileId}`;
}

/** A-04 — one profile-edit review screen. */
export function adminProfileChangeTarget(changeId: string): string {
  return `/v2/admin/delivery/changes/${changeId}`;
}

/** A-06 — one driver's log screen. */
export function adminDriverLogTarget(driverProfileId: string): string {
  return `/v2/admin/delivery/drivers/${driverProfileId}`;
}

/** O-10 — one booking's detail screen for the project owner (§12.2). */
export function ownerBookingTarget(bookingId: string): string {
  return `/v2/bookings/${bookingId}`;
}

/** D-06/D-09 — one request/booking detail screen for the driver (§12.3). */
export function driverBookingTarget(bookingId: string): string {
  return `/v2/driver/requests/${bookingId}`;
}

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
