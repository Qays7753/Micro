/**
 * Delivery v2 scheduled task — the STRUCTURE (delivery plan part 2أ item
 * 5, plan §3.3) plus the two 3ب rules (الجزء 3ب — الدليل والحجز والرد):
 * an isolated Cloudflare Cron-driven tick that (a) applies the automatic
 * status transitions of the 12-state model and (b) sends their reminders,
 * idempotently. Part 2أ shipped the tick's contract, run summary, and
 * idempotency discipline with an EMPTY registry; each later part registers
 * its own rules as its screens and states land. 3ب registers the two rules
 * its states need (§3.2 rows 1-2); 3ج registers its six transitions and
 * three reminders (executionTaskRules — §3.2 rows 5-11 + driver
 * reminders); 3د will add the rating-window rules.
 *
 * Isolation (owner answer to phase-1 question 4 — تقرير المرحلة 1 §2):
 * completely separate from the contract-19 in-app reminders processor
 * (api/reminders.ts). Nothing here calls into it and nothing there calls
 * into delivery v2; both run from the same `scheduled` export as two
 * isolated dispatches.
 *
 * Idempotency (plan §3.3): re-running the tick never duplicates a
 * transition or a notification. The 3ب rules are idempotent by their
 * transition marks (expired_at / no_reply_reminded_at — set in the SAME
 * statement batch as the transition) and by their notification keys
 * (per booking id); the expiry re-run finds nothing left to flip. The
 * permanent booking/driver event logs are never touched beyond the one
 * INSERT per applied transition; the box is NOT the permanent log.
 *
 * Invocation paths (mirroring reminders exactly):
 * 1. The worker `scheduled` export (Cron Trigger — an owner/Manus setup
 *    step outside the repository).
 * 2. POST /api/admin/delivery-v2/scheduled/run — the admin-only manual run
 *    for local emulation and tests.
 */

import { rowNumber, rowString, type Db, withDbTransaction } from "../../db/db.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { driverBookingTarget } from "./notifications.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { notifyDeliveryV2 } from "./notifications.ts";
import { runExecutionRules } from "./executionTaskRules.ts";
import { remindRatings } from "./rating.ts";
import { expireReturnFareProposals } from "./proposals.ts";

/** One registered automatic-transition rule. Every rule MUST be idempotent:
 * repeated runs of the same rule over the same rows produce no second
 * transition, no second event row, no second notification. */
export interface DeliveryTransitionRule {
  id: string;
  /** Source: the spec row that defines this rule (e.g. «3.2: مؤكد بلا حركة
   * ← لم يكتمل تلقائياً»). Recorded in the rule so the registry reads as
   * the audit table of the model's automatic edges. */
  source: string;
}

/** The transition registry — 2أ shipped it EMPTY by design; 3ب registers
 * its two rules (§3.2 rows 1-2); 3ج registers its six transition rules and
 * its three reminder rules (§3.2 rows 5-11 + the driver reminders). */
export const DELIVERY_TRANSITION_RULES: readonly DeliveryTransitionRule[] = [
  {
    id: "expire_unanswered_requests",
    source: "§3.2 صف 1: «ينتهي الطلب بلا رد (بانتظار السائق أو بانتظار موافقتك على السعر) عند بداية_الوصول»",
  },
  {
    id: "remind_no_reply",
    source:
      "§3.2 صف 2 + قرار 4: تذكير صاحب المشروع «لم يرد بعد» قبل الأقرب بين جاهز_من وبداية_الوصول بـ24 ساعة — ولا يُرسل إن كان وقت التذكير قد مضى عند الإرسال (علامة no_reply_reminded_at توضع عند الإرسال)",
  },
  {
    id: "settle_no_show",
    source: "§3.2 + قرار 18: «ثبتت» لم يحضر — 48 ساعة بلا اعتراض تُحتسب على السائق وتفتح التقييم",
  },
  {
    id: "auto_close_delivered",
    source: "§3.2: «وصل ← مكتمل تلقائياً» عند وقت «وصّلت» + 24 ساعة (والإغلاق التلقائي بلا إشعار — قرار 9)",
  },
  {
    id: "remind_auto_close",
    source: "§3.2 [اقتراح 4]: تذكير صاحب المشروع قبل الإغلاق التلقائي («سيصير الحجز مكتملاً بعد 4 ساعات»)",
  },
  {
    id: "expire_confirmed_stale",
    source: "§3.2: «مؤكد بلا حركة ← لم يكتمل تلقائياً» عند نهاية_الوصول + 24 ساعة، بلا إشارة على أحد (ر-ص5)",
  },
  {
    id: "move_stuck_to_admin",
    source:
      "§3.2: «مع السائق ← لدى الإدارة» عند نهاية_الوصول + 24، و«تعذّر ← لدى الإدارة» عند الأبعد بين نهاية_الوصول + 24 ووقت التعذّر + 24 (حجز عالق)",
  },
  {
    id: "remind_pickup",
    source:
      "§3.2 [اقتراح]: تذكير السائق بالجلب 8:00 م في اليوم السابق — وإن تأكد الحجز بعد هذا الوقت فلا تذكير",
  },
  {
    id: "remind_delivery_day",
    source: "§3.2 [اقتراح]: تذكير السائق بيوم التوصيل 7:30 ص (بوقت جدار عمّان من الإعدادات)",
  },
  {
    id: "remind_evening",
    source: "§3.2 [اقتراح]: تذكير المساء 9:00 م — «لديك {N} حجوزات تحتاج تحديثاً» مجمّعة لكل سائق (ر-س12)",
  },
  {
    id: "remind_rating",
    source:
      "§12.2 + الخطة 3د: تذكير التقييم بعد 24 ساعة من الإغلاق داخل نافذة 48 ساعة — «كيف كان {السائق}؟ قيّمه قبل {الوقت}.» (علامة rating_reminded_at عند الإرسال)",
  },
];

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
  /** M-43 (أمر 26/12/2026): حجوزات فشل معالجتها هذه الدورة (معزولة) —
   * ظاهرة في الملخص حتى لا يصير الفشل صامتاً. */
  failedBookings: number;
  /** M-43: قواعد فشلت كاملة هذه الدورة (لا توقف الباقيات). */
  failedRules: number;
  /** 4أ/قرار 19: اقتراحات أجرة الإرجاع المسقطة هذه الدورة. */
  returnFareProposalsDropped: number;
}

/** Rule 1 — انتهاء الطلب بلا رد عند بداية_الوصول (§3.2 صف 1). */
async function expireUnansweredRequests(
  db: Db,
  now: number,
): Promise<{ transitions: number; sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.driver_profile_id, b.requester_identity_id, b.project_id, b.status, " +
        "p.name AS project_name, d.identity_id AS driver_identity_id FROM delivery_booking b " +
        "JOIN network_project p ON p.id = b.project_id JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status IN ('awaiting_driver', 'awaiting_price_approval') AND b.arrival_start < ? AND b.expired_at IS NULL",
    )
    .bind(now)
    .all<Record<string, unknown>>();
  let transitions = 0;
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    try {
      /* M-20+M-43 (أمر 26/12/2026): انتهاء الطلب وسجله وإشعاريه في معاملة
       * واحدة لكل حجز — الحجز المعطوب يُسجَّل رقمه ويُكمل الباقي. */
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET status = 'expired', expired_at = ?, status_reason = 'unanswered_expired', " +
              "updated_at = ? WHERE id = ? AND status IN ('awaiting_driver', 'awaiting_price_approval')",
          )
          .bind(now, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false; // سباق/تكرار تشغيل — بلا ازدواج
        await bookingEvent(tx, bookingId, "system", null, "request_expired", "status", {}, now);
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "requester_identity_id"),
            type: "dv2_o_request_expired",
            targetPath: `/v2/bookings/${bookingId}`,
            payload: { bookingNo: rowNumber(row, "booking_no") },
            idempotencyKey: `dv2_expired_owner:${bookingId}`,
          },
          now,
        );
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "driver_identity_id"),
            type: "dv2_d_request_expired",
            targetPath: driverBookingTarget(bookingId),
            payload: { bookingNo: rowNumber(row, "booking_no"), project: rowString(row, "project_name") },
            idempotencyKey: `dv2_expired_driver:${bookingId}`,
          },
          now,
        );
        return true;
      });
      if (applied) {
        transitions += 1;
        sent += 2;
      }
    } catch (error) {
      failed += 1;
      const errorName = error instanceof Error ? error.name : typeof error;
      console.error(
        `delivery rule expire_unanswered failed booking_no=${rowNumber(row, "booking_no")} name=${errorName}`,
      );
    }
  }
  return { transitions, sent, failed };
}

/** Rule 2 — تذكير «لم يرد بعد» (§3.2 صف 2 + قرار 4). */
async function remindNoReply(
  db: Db,
  now: number,
  noReplyHours: number,
): Promise<{ sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.driver_profile_id, b.requester_identity_id, b.ready_from, b.arrival_start " +
        "FROM delivery_booking b WHERE b.status = 'awaiting_driver' AND b.no_reply_reminded_at IS NULL",
    )
    .all<Record<string, unknown>>();
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const reminderMoment =
      Math.min(rowNumber(row, "ready_from"), rowNumber(row, "arrival_start")) - noReplyHours * 60 * 60 * 1000;
    if (now < reminderMoment) continue; // لم يحن وقت التذكير بعد
    if (now >= Math.min(rowNumber(row, "ready_from"), rowNumber(row, "arrival_start"))) continue; // انتهى أو على وشك الانتهاء — الانتهاء يتكفل به
    const bookingId = rowString(row, "id");
    try {
      /* M-20+M-43: العلامة والإشعار معاً في معاملة لكل حجز. */
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET no_reply_reminded_at = ?, updated_at = ? WHERE id = ? AND no_reply_reminded_at IS NULL",
          )
          .bind(now, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "requester_identity_id"),
            type: "dv2_o_no_reply_reminder",
            targetPath: `/v2/bookings/${bookingId}`,
            payload: { bookingNo: rowNumber(row, "booking_no") },
            idempotencyKey: `dv2_no_reply:${bookingId}`,
          },
          now,
        );
        return true;
      });
      if (applied) sent += 1;
    } catch (error) {
      failed += 1;
      const errorName = error instanceof Error ? error.name : typeof error;
      console.error(
        `delivery rule remind_no_reply failed booking_no=${rowNumber(row, "booking_no")} name=${errorName}`,
      );
    }
  }
  return { sent, failed };
}

/**
 * One delivery v2 tick. M-43 (أمر 26/12/2026): كل قاعدة معزولة بtry/catch —
 * فشل قاعدة لا يوقف الباقيات (كان يوقف الدورة كلها)؛ والحجز المعطوب لا
 * يمنع غيره (المعاملة لكل حجز داخل القاعدة) ويُحتسب في ملخص الدورة حتى
 * لا يصير الفشل صامتاً.
 */
export async function runDeliveryScheduledTick(db: Db, now: number): Promise<DeliveryScheduledRunSummary> {
  const settings = await readDeliveryV2Settings(db);
  let expiry = { transitions: 0, sent: 0, failed: 0 };
  let reminder = { sent: 0, failed: 0 };
  let execution = { transitions: 0, sent: 0, failed: 0 };
  let rating = { sent: 0, failed: 0 };
  let failedRules = 0;
  const runRule = async (id: string, run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (error) {
      failedRules += 1;
      const errorName = error instanceof Error ? error.name : typeof error;
      console.error(`delivery rule ${id} failed name=${errorName}`);
    }
  };
  await runRule("expire_unanswered_requests", async () => {
    expiry = await expireUnansweredRequests(db, now);
  });
  await runRule("remind_no_reply", async () => {
    reminder = await remindNoReply(db, now, settings.notifyNoReplyHours);
  });
  await runRule("execution_rules", async () => {
    execution = await runExecutionRules(db, now, settings);
  });
  await runRule("remind_rating", async () => {
    rating = await remindRatings(db, now);
  });
  // 4أ/قرار 19: سقوط اقتراحات أجرة الإرجاع بانتهاء الـ48 ساعة بعد الإغلاق.
  let returnFare = { dropped: 0, failed: 0 };
  await runRule("expire_return_fare_proposals", async () => {
    returnFare = await expireReturnFareProposals(db, now);
  });
  const retentionCutoff = now - settings.notificationsRetentionDays * 24 * 60 * 60 * 1000;
  // G-03 «مدة البقاء 30 يوماً [اقتراح]» — the notification BOX only. The
  // network_audit_event trail and the two permanent delivery event logs are
  // out of scope by contract (they are never deleted).
  // أمر ما قبل الإطلاق 3.7 (SYS-16): صندوق الإشعارات جدول مشترك — الحذف
  // يشمل أنواع وحدة التوصيل dv2_* حصرًا فلا يرث أي منتج آخر في الصندوق
  // نفسه سياسة احتفاظ التوصيل.
  const purge = await db
    .prepare("DELETE FROM network_notification WHERE created_at < ? AND type LIKE 'dv2_%'")
    .bind(retentionCutoff)
    .run();
  return {
    ranAt: now,
    registeredRules: DELIVERY_TRANSITION_RULES.length,
    transitionsApplied: expiry.transitions + execution.transitions,
    notificationsSent: expiry.sent + reminder.sent + execution.sent + rating.sent,
    notificationsPurged: purge.meta.changes,
    retentionDays: settings.notificationsRetentionDays,
    /* M-43: الفشل المرئي — حجوزات فشلت معالجتها وقواعد فشلت كاملة. */
    failedBookings:
      expiry.failed + reminder.failed + execution.failed + rating.failed + returnFare.failed,
    failedRules,
    returnFareProposalsDropped: returnFare.dropped,
  };
}
