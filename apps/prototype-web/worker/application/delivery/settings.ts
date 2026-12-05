/**
 * Delivery v2 settings (delivery plan part 2أ item 3 — خطة التنفيذ §المرحلة 2):
 * every [اقتراح] value and every deadline that the spec marks as a setting is
 * read from `network_settings` through this module ALONE — no delivery v2
 * number is hard-coded anywhere else in the worker. Defaults are the
 * documented suggestions (docs/delivery/data-model.md §4); the admin
 * allowlist (worker/api/system.ts) lets the owner/admin flip each key
 * in-product without a deploy.
 *
 * The feature flag `delivery_v2` (plan §3.2) is CLOSED by default and stays
 * closed until the owner approves opening it in part 4ج — every v2
 * party-facing route is fail-closed behind it (`deliveryV2Gated`).
 */

import { getSetting, type Db } from "../../db/db.ts";

export interface DeliveryV2Settings {
  /** delivery_v2 — the feature flag (plan §3.2): closed until 4ج. */
  enabled: boolean;
  /** delivery.evidence_expiry_warn_days — A-12 warning lead [اقتراح 7]. */
  evidenceExpiryWarnDays: number;
  /** delivery.max_fare_minor — the fare ceiling (0.5; carried from the
   * existing limit; money is TEXT minor units everywhere in delivery v2). */
  maxFareMinor: number;
  /** delivery.notify_no_reply_hours — the no-reply reminder before the
   * earlier of جاهز_من/بداية_الوصول (3.2 [اقتراح 24]). */
  notifyNoReplyHours: number;
  /** delivery.notifications_retention_days — G-03 notification box
   * retention [اقتراح 30]. The permanent booking/driver event logs are NOT
   * covered by this: they are never deleted (2أ item 4). */
  notificationsRetentionDays: number;
}

const DEFAULTS: DeliveryV2Settings = {
  enabled: false,
  evidenceExpiryWarnDays: 7,
  maxFareMinor: 10_000_000,
  notifyNoReplyHours: 24,
  notificationsRetentionDays: 30,
};

/** The closed default set, exposed for the settings-shape test. */
export function deliveryV2SettingsDefaults(): DeliveryV2Settings {
  return { ...DEFAULTS };
}

/** Read the whole delivery v2 settings block in one round trip of reads. */
export async function readDeliveryV2Settings(db: Db): Promise<DeliveryV2Settings> {
  const [enabled, evidenceExpiryWarnDays, maxFareMinor, notifyNoReplyHours, retentionDays] =
    await Promise.all([
      getSetting<boolean>(db, "delivery_v2", DEFAULTS.enabled),
      getSetting<number>(db, "delivery.evidence_expiry_warn_days", DEFAULTS.evidenceExpiryWarnDays),
      getSetting<number>(db, "delivery.max_fare_minor", DEFAULTS.maxFareMinor),
      getSetting<number>(db, "delivery.notify_no_reply_hours", DEFAULTS.notifyNoReplyHours),
      getSetting<number>(db, "delivery.notifications_retention_days", DEFAULTS.notificationsRetentionDays),
    ]);
  return {
    enabled,
    evidenceExpiryWarnDays,
    maxFareMinor,
    notifyNoReplyHours,
    notificationsRetentionDays: retentionDays,
  };
}

/** The feature flag alone (fail-closed default) for cheap route gating. */
export async function deliveryV2Enabled(db: Db): Promise<boolean> {
  return getSetting<boolean>(db, "delivery_v2", DEFAULTS.enabled);
}

/** Coerce a raw admin-provided value for a delivery v2 settings key — the
 * shared validation used by the allowlist entries in api/system.ts. */
export function validateDeliveryV2SettingValue(key: string, value: unknown): unknown | null {
  switch (key) {
    case "delivery_v2":
      return typeof value === "boolean" ? value : null;
    case "delivery.evidence_expiry_warn_days":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 90 ? value : null;
    case "delivery.max_fare_minor":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000_000
        ? value
        : null;
    case "delivery.notify_no_reply_hours":
      return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 72 ? value : null;
    case "delivery.notifications_retention_days":
      return typeof value === "number" && Number.isInteger(value) && value >= 7 && value <= 365
        ? value
        : null;
    default:
      return null;
  }
}
