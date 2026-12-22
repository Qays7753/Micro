/**
 * Append-only audit trail (contract 22 §4) and in-app notifications
 * (contract 19 — closed type set, in-app only, no external providers).
 * PII and tokens are never placed in meta payloads.
 */

import type { Db } from "./db/db.ts";

export async function audit(
  db: Db,
  entry: {
    actorIdentityId: string | null;
    action: string;
    objectType: string;
    objectId: string | null;
    result: "success" | "denied" | "error";
    meta?: Record<string, unknown>;
  },
  now: number,
): Promise<void> {
  const safeMeta = entry.meta === undefined ? null : JSON.stringify(entry.meta);
  await db
    .prepare(
      "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(entry.actorIdentityId, entry.action, entry.objectType, entry.objectId, entry.result, now, safeMeta)
    .run();
}

/** أمر ما قبل الإطلاق 3.5 (SYS-70/D-012): فعل تدقيق قراءة بيانات المستلم
 * الإدارية — يُسجَّل قبل الرد في كل سطح إداري يعرض بيانات مستلم الحجز
 * (عرض الحجز من البحث وقضية A-09): الفاعل ووقت القراءة ومعرف الحجز
 * والسطح حصرًا — لا محتوى أبدًا (لا حمولة ولا أسماء ولا هواتف). */
export const DELIVERY_ADMIN_RECIPIENT_READ_ACTION = "delivery_admin_recipient_read";

/** Contract 19 §9 notification types (closed set — delivery model). */
export const DELIVERY_NOTIFICATION_TYPES = [
  "booking_request_received",
  "quote_submitted",
  "quote_expiring",
  "quote_expired",
  "booking_outcome",
  "booking_modified",
  "consent_proposed",
  "declaration_recorded",
  "confirmation_requested",
  "daily_statement_submitted",
  "driver_review_decision",
  "evidence_expiry_reminder",
  "objection_recorded",
  "report_replied",
  "status_changed",
  /* Post-Group 6 Wave 3 (G09 د-6 / Q242): مهلة الرد المنتهية تُبلّغ صاحب
   * الحجز (لا ضمان وصول Push — الإشعار داخل التطبيق هو الأساس)، وبلاغ
   * «لم يحضر» المتكرر يرفع علم المراجعة اليدوية لحسابات الإدارة. */
  "response_window_expired",
  "manual_review_required",
] as const;

/** Contract 19 §9 notification types (market model). */
export const MARKET_NOTIFICATION_TYPES = [
  "moderation_decision",
  "vendor_file_decision",
  "attention_promotion",
  "listing_freshness_reminder",
  "listing_expired",
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 1؛ مواصفة 9.2 للبلاغ):
   * نتيجة قرار البلاغ للمبلّغ «راجعنا بلاغك…» — تكتبها notifyReportResult
   * عند القرار (مسار الإدارة في الموجة 7 يستدعيها). إضافة مؤرخة. */
  "market_report_result",
] as const;

/** Delivery v2 notification types (delivery plan part 2أ — spec §12.2
 * owner table, §12.3 driver table, §12.4 admin table, §12.5 additions, plus
 * G-05's trial). Names read dv2_<audience>_<event>: o = project owner,
 * d = driver, a = administration. The list lives here (with the other two
 * closed sets) so the closed-set union stays in ONE import direction; the
 * composer module re-exports it for delivery callers. Adding a type is an
 * explicit, dated action in this file. */
export const DELIVERY_V2_NOTIFICATION_TYPES = [
  // §12.2 — project owner
  "dv2_o_driver_confirmed",
  "dv2_o_driver_offered_other_price",
  "dv2_o_driver_declined",
  "dv2_o_no_reply_reminder",
  "dv2_o_request_expired",
  "dv2_o_driver_cancelled_after_confirm",
  "dv2_o_proposal_received",
  "dv2_o_proposal_answered",
  "dv2_o_pickup_recorded",
  "dv2_o_delivered_recorded",
  "dv2_o_auto_close_reminder",
  /* الجزء 3د — التقييم (§12.2): تذكير التقييم بعد 24 ساعة داخل النافذة. */
  "dv2_o_rate_reminder",
  "dv2_o_delivery_failed_recorded",
  "dv2_o_return_recorded",
  "dv2_o_pickup_after_no_show",
  "dv2_o_rating_reminder",
  "dv2_o_money_handed",
  "dv2_o_moved_to_admin",
  "dv2_o_admin_decision",
  "dv2_o_admin_alert",
  "dv2_o_project_delivery_suspended",
  "dv2_o_project_delivery_restored",
  "dv2_o_driver_suspended_booking_cancelled",
  "dv2_o_driver_suspended_goods_with_driver",
  // §12.3 — driver
  "dv2_d_new_request",
  "dv2_d_new_requests_batch",
  "dv2_d_request_modified",
  "dv2_d_request_cancelled_before_reply",
  "dv2_d_booking_cancelled_after_reply",
  "dv2_d_price_approved",
  "dv2_d_price_rejected",
  "dv2_d_request_expired",
  "dv2_d_proposal_received",
  "dv2_d_proposal_answered",
  "dv2_d_completion_confirmed",
  "dv2_d_owner_recorded_delivery_and_payment",
  "dv2_d_no_show_recorded",
  "dv2_d_money_receipt_confirmed",
  "dv2_d_new_rating",
  "dv2_d_pickup_reminder",
  "dv2_d_delivery_day_reminder",
  "dv2_d_evening_reminder",
  "dv2_d_moved_to_admin",
  "dv2_d_admin_decision",
  "dv2_d_application_accepted",
  "dv2_d_application_rejected",
  "dv2_d_profile_edit_accepted",
  "dv2_d_profile_edit_rejected",
  "dv2_d_evidence_expiring",
  "dv2_d_admin_alert",
  "dv2_d_suspended",
  "dv2_d_reactivated",
  "dv2_d_project_suspended_impact",
  // §12.4 — administration
  "dv2_a_driver_application",
  "dv2_a_driver_reapplication",
  "dv2_a_driver_profile_edit",
  "dv2_a_booking_moved_to_admin",
  "dv2_a_objection",
  "dv2_a_report",
  "dv2_a_repeat_signals",
  "dv2_a_route_request",
  "dv2_a_evidence_expiry_batch",
  // G-05 — the enable-and-test trial notification
  "dv2_test",
] as const;

export type NotificationType =
  | (typeof DELIVERY_NOTIFICATION_TYPES)[number]
  | (typeof MARKET_NOTIFICATION_TYPES)[number]
  | (typeof DELIVERY_V2_NOTIFICATION_TYPES)[number];

export function isNotificationType(value: string): value is NotificationType {
  return (
    (DELIVERY_NOTIFICATION_TYPES as readonly string[]).includes(value) ||
    (MARKET_NOTIFICATION_TYPES as readonly string[]).includes(value) ||
    (DELIVERY_V2_NOTIFICATION_TYPES as readonly string[]).includes(value)
  );
}

export async function notify(
  db: Db,
  entry: {
    identityId: string;
    type: NotificationType;
    targetPath: string;
    payload?: Record<string, unknown>;
    idempotencyKey: string;
  },
  now: number,
): Promise<void> {
  const payload = entry.payload === undefined ? null : JSON.stringify(entry.payload);
  await db
    .prepare(
      "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) " +
        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .bind(entry.identityId, entry.type, entry.targetPath, payload, now, entry.idempotencyKey)
    .run();
}

/** List a recipient's notifications (newest first, bounded page). */
export async function listNotifications(db: Db, identityId: string, limit: number) {
  const rows = await db
    .prepare(
      "SELECT id, type, target_path, payload_json, read_at, created_at FROM network_notification " +
        "WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
    )
    .bind(identityId, limit)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: Number(row.id),
    type: String(row.type),
    targetPath: String(row.target_path),
    payload:
      row.payload_json === null ? null : (JSON.parse(String(row.payload_json)) as Record<string, unknown>),
    readAt: row.read_at === null ? null : Number(row.read_at),
    createdAt: Number(row.created_at),
  }));
}
