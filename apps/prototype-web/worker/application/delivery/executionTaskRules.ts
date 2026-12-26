/**
 * Delivery v2 scheduled task — the 3ج execution rules (delivery plan part
 * 3ج — التنفيذ والإغلاق والمال؛ spec §3.2 rows 5-11 and §4.4 driver
 * reminders): the six automatic transitions (no-show settle قرر 18, auto
 * close of «وصل» + its 4h-early reminder, «مؤكد» بلا حركة ← لم يكتمل,
 * «مع السائق»/«تعذّر» ← لدى الإدارة) and the three driver reminders
 * (8pm the day before the pickup, 7:30am on the delivery day, and the 9pm
 * «حجوزات تحتاج تحديثاً» aggregate) — every rule idempotent, every
 * transition written by «النظام» into the permanent booking log (خطة §3.3).
 *
 * Wall-clock times: the three reminder moments are Amman wall clock
 * (§3.2 «8:00 م / 7:30 ص / 9:00 م») compared through clock.ts's Intl
 * helpers — the settings carry minutes-since-midnight, never offsets.
 *
 * M-20 (أمر حماية البيانات والتوصيل 26/12/2026): كل حجز انتقاله وسجله
 * وإشعاره داخل معاملة واحدة — فشل أي خطوة يرجعه كله.
 * M-43 (الأمر نفسه): معاملة لكل حجز مع try/catch — الحجز المعطوب يُسجَّل
 * رقمه (بلا بيانات شخصية) ويُحتسب فاشلاً في نتيجة القاعدة ثم تُكمل بقية
 * الحجوزات؛ لا يوقف حجزٌ خاطئٌ دورةً كاملة.
 */

import { ammanDateString, ammanMinutesOfDay, utcDatePlusDays } from "../../clock.ts";
import { rowNumber, rowString, type Db, withDbTransaction } from "../../db/db.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { DELIVERY_V2_TARGETS, notifyDeliveryV2 } from "./notifications.ts";
import {
  AUTO_CLOSE_HOURS,
  HOUR_MS,
  NO_SHOW_OBJECTION_HOURS,
  NO_SHOW_AFTER_PICKUP_HOURS,
  notifyAdminCaseOpened,
  notifyMovedToAdmin,
  openAdminCase,
  RATING_WINDOW_HOURS,
  recordFlag,
  STUCK_HOURS,
} from "./executionRules.ts";
import type { DeliveryV2Settings } from "./settings.ts";
import { dropOpenProposal } from "./proposals.ts";

export interface ExecutionTickResult {
  transitions: number;
  sent: number;
  /** M-43: حجوزات فشل معالجتها (معزولة عن الباقي) في قواعد هذه الدورة. */
  failed: number;
}

/** M-43: سطر فشل الحجز — رقم الحجز واسم الخطأ فقط، بلا بيانات شخصية. */
function logFailedBooking(rule: string, bookingNo: number | string, error: unknown): void {
  const errorName = error instanceof Error ? error.name : typeof error;
  console.error(`delivery rule ${rule} failed booking_no=${bookingNo} name=${errorName}`);
}

/* ─── القرار 18: «ثبتت» تلقائيًا بعد 48 ساعة بلا اعتراض ─────────────────── */

async function settleNoShows(db: Db, now: number): Promise<{ transitions: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT id, booking_no, driver_profile_id, project_id, no_show_reported_at FROM delivery_booking " +
        "WHERE status = 'not_completed' AND not_completed_reason = 'owner_no_show' AND no_show_objected_at IS NULL " +
        "AND no_show_settled_at IS NULL AND no_show_reported_at IS NOT NULL AND no_show_reported_at + ? <= ?",
    )
    .bind(NO_SHOW_OBJECTION_HOURS * HOUR_MS, now)
    .all<Record<string, unknown>>();
  let transitions = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    try {
      /* M-20: الحجز والسجل والعلامة داخل معاملة واحدة — M-43: لكل حجز. */
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET no_show_settled_at = ?, rating_window_until = ?, updated_at = ? " +
              "WHERE id = ? AND no_show_settled_at IS NULL",
          )
          .bind(now, now + RATING_WINDOW_HOURS * HOUR_MS, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        await bookingEvent(tx, bookingId, "system", null, "no_show_settled", "no_show", {}, now);
        await recordFlag(
          tx,
          "driver",
          { driverProfileId: rowString(row, "driver_profile_id"), projectId: null },
          bookingId,
          "no_show",
          null,
          now,
        );
        return true;
      });
      if (applied) transitions += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("settle_no_show", rowNumber(row, "booking_no"), error);
    }
  }
  return { transitions, failed };
}

/* ─── «وصل ← مكتمل تلقائياً» بعد 24 ساعة (والإغلاق بلا إشعار — قرار 9) ─── */

async function autoCloseDelivered(db: Db, now: number): Promise<{ transitions: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT id, booking_no FROM delivery_booking WHERE status = 'delivered' AND delivered_at IS NOT NULL AND delivered_at + ? <= ?",
    )
    .bind(AUTO_CLOSE_HOURS * HOUR_MS, now)
    .all<Record<string, unknown>>();
  let transitions = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    try {
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET status = 'completed', closed_kind = 'auto', closed_at = ?, " +
              "rating_window_until = ?, updated_at = ? WHERE id = ? AND status = 'delivered'",
          )
          .bind(now, now + RATING_WINDOW_HOURS * HOUR_MS, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        // 4أ/ر-ص7: الإغلاق التلقائي يسقط أي اقتراح مفتوح — سطر بلا إشعار.
        await dropOpenProposal(tx, bookingId, now);
        await bookingEvent(tx, bookingId, "system", null, "auto_closed_completed", "status", {}, now);
        return true;
      });
      if (applied) transitions += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("auto_close_delivered", rowNumber(row, "booking_no"), error);
    }
  }
  return { transitions, failed };
}

/** §3.2 [اقتراح 4]: تذكير قبل الإغلاق التلقائي — «سيصير الحجز مكتملاً بعد
 * 4 ساعات. إن كانت هناك مشكلة، سجّلها الآن.» */
async function remindAutoClose(
  db: Db,
  now: number,
  reminderHours: number,
): Promise<{ sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.requester_identity_id, b.driver_profile_id, p.name AS project_name " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE b.status = 'delivered' AND b.delivered_at IS NOT NULL AND b.auto_close_reminded_at IS NULL " +
        "AND b.delivered_at + ? <= ? AND b.delivered_at + ? > ?",
    )
    .bind((AUTO_CLOSE_HOURS - reminderHours) * HOUR_MS, now, AUTO_CLOSE_HOURS * HOUR_MS, now)
    .all<Record<string, unknown>>();
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    try {
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET auto_close_reminded_at = ?, updated_at = ? WHERE id = ? AND auto_close_reminded_at IS NULL",
          )
          .bind(now, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "requester_identity_id"),
            type: "dv2_o_auto_close_reminder",
            targetPath: `/v2/bookings/${bookingId}`,
            payload: { bookingNo: rowNumber(row, "booking_no") },
            idempotencyKey: `dv2_auto_close_reminder:${bookingId}`,
          },
          now,
        );
        return true;
      });
      if (applied) sent += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("remind_auto_close", rowNumber(row, "booking_no"), error);
    }
  }
  return { sent, failed };
}

/* ─── «مؤكد بلا حركة ← لم يكتمل» عند نهاية_الوصول + 24 (بلا إشارة) ─────── */

async function expireConfirmedStale(db: Db, now: number): Promise<{ transitions: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT id, booking_no FROM delivery_booking WHERE status = 'confirmed' AND pickup_recorded_at IS NULL AND arrival_end + ? <= ?",
    )
    .bind(STUCK_HOURS * HOUR_MS, now)
    .all<Record<string, unknown>>();
  let transitions = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    try {
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET status = 'not_completed', not_completed_reason = 'no_progress', " +
              "closed_kind = 'auto', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'confirmed'",
          )
          .bind(now, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        // 4أ/ر-ص7: «مؤكد بلا حركة ← لم يكتمل» يسقط أي اقتراح مفتوح.
        await dropOpenProposal(tx, bookingId, now);
        await bookingEvent(tx, bookingId, "system", null, "stale_not_completed", "status", {}, now);
        return true;
      });
      if (applied) transitions += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("expire_confirmed_stale", rowNumber(row, "booking_no"), error);
    }
  }
  return { transitions, failed };
}

/* ─── «مع السائق»/«تعذّر» ← «لدى الإدارة» (حجز عالق) ──────────────────── */

async function moveStuckToAdmin(
  db: Db,
  now: number,
): Promise<{ transitions: number; sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.status, b.booking_no, b.requester_identity_id, b.driver_profile_id, b.failure_reason, " +
        "b.arrival_end, b.failed_at, d.identity_id AS driver_identity_id, p.name AS project_name " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status IN ('with_driver', 'delivery_failed') AND " +
        "(CASE WHEN b.status = 'with_driver' THEN b.arrival_end ELSE GREATEST(b.arrival_end, COALESCE(b.failed_at, 0)) END) + ? <= ?",
    )
    .bind(STUCK_HOURS * HOUR_MS, now)
    .all<Record<string, unknown>>();
  let transitions = 0;
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    const status = rowString(row, "status") === "with_driver" ? "with_driver" : "delivery_failed";
    try {
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            `UPDATE delivery_booking SET status = 'with_admin', updated_at = ? WHERE id = ? AND status = ?`,
          )
          .bind(now, bookingId, status)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        const party = {
          requesterIdentityId: rowString(row, "requester_identity_id"),
          driverIdentityId: rowString(row, "driver_identity_id"),
          bookingNo: rowNumber(row, "booking_no"),
        };
        const reason = status === "with_driver" ? null : rowString(row, "failure_reason");
        // M-37: الانتقال إلى الإدارة يسقط أي اقتراح مفتوح (ر-ص7).
        await dropOpenProposal(tx, bookingId, now);
        const opened = await openAdminCase(tx, bookingId, "stuck", null, "system", reason, null, now);
        await bookingEvent(tx, bookingId, "system", null, "moved_to_admin_stuck", "admin", { reason }, now);
        await notifyMovedToAdmin(tx, party, bookingId, now);
        await notifyAdminCaseOpened(tx, party, opened.caseId, "stuck", reason, now);
        return true;
      });
      if (applied) {
        transitions += 1;
        // الطرفان + إخطار الإدارة (يُعدّ واحدًا مهما توزّع على المشرفين).
        sent += 3;
      }
    } catch (error) {
      failed += 1;
      logFailedBooking("move_stuck_to_admin", rowNumber(row, "booking_no"), error);
    }
  }
  return { transitions, sent, failed };
}

/* ─── تذكيرات السائق الثلاثة (بوقت جدار عمّان) ─────────────────────────── */

/** 8:00 م في اليوم السابق للجلب — وإن تأكد الحجز بعد هذا الوقت فلا تذكير. */
async function remindPickup(
  db: Db,
  now: number,
  reminderMinutes: number,
): Promise<{ sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.pickup_at, b.driver_responded_at, b.price_decided_at, d.identity_id AS driver_identity_id " +
        "FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status = 'confirmed' AND b.pickup_recorded_at IS NULL AND b.pickup_reminded_at IS NULL AND b.pickup_at IS NOT NULL",
    )
    .all<Record<string, unknown>>();
  const nowDate = ammanDateString(now);
  const nowMinutes = ammanMinutesOfDay(now);
  if (nowMinutes < reminderMinutes) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    const pickupAt = rowNumber(row, "pickup_at");
    const prevDay = utcDatePlusDays(ammanDateString(pickupAt), -1);
    if (prevDay === null || nowDate !== prevDay || now >= pickupAt) continue;
    const confirmedAt = Math.max(Number(row.driver_responded_at ?? 0), Number(row.price_decided_at ?? 0));
    if (confirmedAt === 0) continue;
    const confirmedDate = ammanDateString(confirmedAt);
    const confirmedMinutes = ammanMinutesOfDay(confirmedAt);
    // «إن تأكد الحجز بعد هذا الوقت فلا تذكير» (§3.2).
    if (confirmedDate > prevDay || (confirmedDate === prevDay && confirmedMinutes >= reminderMinutes))
      continue;
    try {
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET pickup_reminded_at = ?, updated_at = ? WHERE id = ? AND pickup_reminded_at IS NULL",
          )
          .bind(now, now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false;
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "driver_identity_id"),
            type: "dv2_d_pickup_reminder",
            targetPath: DELIVERY_V2_TARGETS.driverWork,
            payload: { bookingNo: rowNumber(row, "booking_no"), pickupAt },
            idempotencyKey: `dv2_pickup_reminder:${bookingId}`,
          },
          now,
        );
        return true;
      });
      if (applied) sent += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("remind_pickup", rowNumber(row, "booking_no"), error);
    }
  }
  return { sent, failed };
}

/** 7:30 ص يوم التوصيل — «اليوم لديك {N} توصيلات». */
async function remindDeliveryDay(
  db: Db,
  now: number,
  reminderMinutes: number,
): Promise<{ sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.arrival_start, b.driver_profile_id, d.identity_id AS driver_identity_id " +
        "FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status IN ('confirmed', 'with_driver', 'delivery_failed') AND b.delivered_at IS NULL " +
        "AND b.delivery_day_reminded_at IS NULL",
    )
    .all<Record<string, unknown>>();
  const nowDate = ammanDateString(now);
  if (ammanMinutesOfDay(now) < reminderMinutes) return { sent: 0, failed: 0 };
  const perDriver = new Map<string, { identityId: string; count: number; bookingNo: number }>();
  let failed = 0;
  for (const row of rows.results) {
    if (ammanDateString(rowNumber(row, "arrival_start")) !== nowDate) continue;
    const driverId = rowString(row, "driver_profile_id");
    const entry = perDriver.get(driverId) ?? {
      identityId: rowString(row, "driver_identity_id"),
      count: 0,
      bookingNo: rowNumber(row, "booking_no"),
    };
    entry.count += 1;
    perDriver.set(driverId, entry);
    /* M-20+M-43: العلامة والإشعار معاً في معاملة لكل حجز — معطوب واحد لا
     * يمنع علامات الباقين. */
    try {
      await withDbTransaction(db, async tx => {
        await tx
          .prepare(
            "UPDATE delivery_booking SET delivery_day_reminded_at = ?, updated_at = ? WHERE id = ? AND delivery_day_reminded_at IS NULL",
          )
          .bind(now, now, rowString(row, "id"))
          .run();
      });
    } catch (error) {
      failed += 1;
      logFailedBooking("remind_delivery_day", rowNumber(row, "booking_no"), error);
    }
  }
  let sent = 0;
  for (const [driverId, entry] of perDriver) {
    try {
      await notifyDeliveryV2(
        db,
        {
          identityId: entry.identityId,
          type: "dv2_d_delivery_day_reminder",
          targetPath: DELIVERY_V2_TARGETS.driverWork,
          payload: { count: entry.count },
          idempotencyKey: `dv2_day_reminder:${driverId}:${nowDate}`,
        },
        now,
      );
      sent += 1;
    } catch (error) {
      failed += 1;
      logFailedBooking("remind_delivery_day_notify", driverId, error);
    }
  }
  return { sent, failed };
}

/** 9:00 م يومياً — «لديك {N} حجوزات تحتاج تحديثاً» (مجمّعة لكل سائق).
 * «مضى وقتها»: «مؤكد» مضى الجلب + ساعة، أو «مع السائق» مضت نهاية_الوصول. */
async function remindEvening(db: Db, now: number, reminderMinutes: number): Promise<{ sent: number }> {
  if (ammanMinutesOfDay(now) < reminderMinutes) return { sent: 0 };
  const rows = await db
    .prepare(
      "SELECT b.id, b.driver_profile_id, d.identity_id AS driver_identity_id " +
        "FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status = 'confirmed' AND b.pickup_recorded_at IS NULL AND b.pickup_at IS NOT NULL AND b.pickup_at + ? <= ? " +
        "UNION ALL " +
        "SELECT b.id, b.driver_profile_id, d.identity_id AS driver_identity_id " +
        "FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status = 'with_driver' AND b.arrival_end + ? <= ?",
    )
    .bind(NO_SHOW_AFTER_PICKUP_HOURS * HOUR_MS, now, 0, now)
    .all<Record<string, unknown>>();
  const perDriver = new Map<string, { identityId: string; count: number }>();
  for (const row of rows.results) {
    const driverId = rowString(row, "driver_profile_id");
    const entry = perDriver.get(driverId) ?? { identityId: rowString(row, "driver_identity_id"), count: 0 };
    entry.count += 1;
    perDriver.set(driverId, entry);
  }
  let sent = 0;
  const dayKey = ammanDateString(now);
  for (const [driverId, entry] of perDriver) {
    // يفتح D-08 (ر-س12: مفلترة على «تحتاج تحديثاً» من شاشة التذكير).
    await notifyDeliveryV2(
      db,
      {
        identityId: entry.identityId,
        type: "dv2_d_evening_reminder",
        targetPath: DELIVERY_V2_TARGETS.driverWork,
        payload: { count: entry.count },
        idempotencyKey: `dv2_evening:${driverId}:${dayKey}`,
      },
      now,
    );
    sent += 1;
  }
  return { sent };
}

/** One 3ج execution tick — idempotent rules only; every transition lands in
 * the permanent booking log with the «النظام» actor. */
export async function runExecutionRules(
  db: Db,
  now: number,
  settings: DeliveryV2Settings,
): Promise<ExecutionTickResult> {
  const settled = await settleNoShows(db, now);
  const closed = await autoCloseDelivered(db, now);
  const closeReminder = await remindAutoClose(db, now, settings.autoCloseReminderHours);
  const stale = await expireConfirmedStale(db, now);
  const stuck = await moveStuckToAdmin(db, now);
  const pickup = await remindPickup(db, now, settings.pickupReminderMinutes);
  const day = await remindDeliveryDay(db, now, settings.deliveryDayReminderMinutes);
  const evening = await remindEvening(db, now, settings.eveningReminderMinutes);
  return {
    transitions: settled.transitions + closed.transitions + stale.transitions + stuck.transitions,
    sent: closeReminder.sent + stuck.sent + pickup.sent + day.sent + evening.sent,
    failed:
      settled.failed +
      closed.failed +
      closeReminder.failed +
      stale.failed +
      stuck.failed +
      pickup.failed +
      day.failed,
  };
}
