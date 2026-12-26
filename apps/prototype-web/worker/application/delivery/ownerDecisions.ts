/**
 * Delivery v2 owner decision sheets (delivery plan part 3ج — التنفيذ
 * والإغلاق والمال؛ spec §8 O-11 (لم يحضر O-11.2, وصل الغرض O-11.3 بقرار 6,
 * الغرض لم يصل O-11.4, هناك مشكلة O-11.5, استلمت المبلغ O-11.6), ص11
 * «كل شيء سليم», ر-ص3/ر-ص4/ر-ص5, and G-06 «بلّغ الإدارة» for both sides
 * with decision 10's 48h-after-close window): every owner execution
 * decision, the settlement's owner half (ر-ص9 — «استلمت المبلغ»), and the
 * report sheet that reaches the administration queue without ever moving
 * the booking.
 *
 * Binding rules this module keeps:
 *  - «ظهور "لم يحضر السائق" — الجلب + ساعة، في "مؤكد" فقط» (§3.2): the
 *    server enforces the window, the sheet is honest about the status.
 *  - «وصل الغرض» من صاحب المشروع في حجز بمبلغ عند التسليم يُسأل «كم دفع
 *    العميل؟» (قرار 6) — المبلغ يُسجَّل «بحسب صاحب المشروع» ويدخل الرصيد
 *    كأي مبلغ سجّله السائق، ويصل السائق إشعاره.
 *  - «الغرض لم يصل» في «مع السائق» فقط ومن نهاية_الوصول (قرار 5 + ص9).
 *  - «هناك مشكلة» بعد «وصّلت» (ص11) — كل أسبابها تقررها الإدارة (11.6).
 *  - «البلاغ لا يغيّر حالة الحجز» (ر-ص14/4) — وحتى 48 ساعة بعد الإغلاق
 *    (قرار 10).
 *  - «التقييم يُفتح عند الإغلاق» — نافذته (48 ساعة) تُثبَّت هنا ويستهلكها
 *    3د.
 */

import type { Db } from "../../db/db.ts";
import { withDbTransaction } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { notifyDeliveryV2 } from "./notifications.ts";
import { loadExecutionBooking, withLockedBooking, type ExecutionBookingRow } from "./executionSheets.ts";
import { codNetMinor } from "./executionMoney.ts";
import { dropOpenProposal } from "./proposals.ts";
import {
  DRIVER_REPORT_REASONS,
  HOUR_MS,
  NOT_ARRIVED_REASONS,
  NO_SHOW_AFTER_PICKUP_HOURS,
  notifyAdminCaseOpened,
  notifyMovedToAdmin,
  OPEN_POST_CONFIRM_STATUSES,
  openAdminCase,
  OWNER_REPORT_REASONS,
  PROBLEM_REASONS,
  RATING_WINDOW_HOURS,
  REPORT_WINDOW_HOURS,
  requireReasonKey,
} from "./executionRules.ts";

function requireOwnerBooking(booking: ExecutionBookingRow, projectId: string): void {
  if (booking.projectId !== projectId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
}

/* ─── O-11.2: «لم يحضر السائق» (ر-ص4) ─────────────────────────────────── */

export async function ownerRecordNoShow(
  db: Db,
  projectId: string,
  bookingId: string,
  now: number,
): Promise<void> {
  /* M-20 (أمر 26/12/2026): القفل ثم الحجز والسجل وسقوط الاقتراح والإشعار داخل معاملة واحدة (M-19 للمفتاح). */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireOwnerBooking(booking, projectId);
    if (booking.status !== "confirmed" || booking.pickupRecordedAt !== null || booking.pickupAt === null) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    if (now < booking.pickupAt + NO_SHOW_AFTER_PICKUP_HOURS * HOUR_MS) {
      throw new HttpError(409, "too_early", { reason: "pickup_hour_not_passed" });
    }
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'not_completed', not_completed_reason = 'owner_no_show', " +
          "no_show_reported_at = ?, updated_at = ? WHERE id = ? AND status = 'confirmed'",
      )
      .bind(now, now, bookingId)
      .run();
    if (Number(result.meta.changes ?? 0) === 0)
      throw new HttpError(409, "wrong_status", { status: booking.status });
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      booking.requesterIdentityId,
      "owner_recorded_no_show",
      "no_show",
      {},
      now,
    );
    // 4أ/ر-ص7: إغلاق الحجز يسقط أي اقتراح مفتوح — سطر في السجل بلا إشعار.
    await dropOpenProposal(tx, bookingId, now);
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.driverIdentityId,
        type: "dv2_d_no_show_recorded",
        targetPath: `/v2/driver/requests/${bookingId}`,
        payload: { bookingNo: booking.bookingNo, driver: booking.driverName, project: booking.projectName },
        idempotencyKey: `dv2_no_show:${bookingId}`,
      },
      now,
    );
  });
}

/* ─── O-11.3: «وصل الغرض» (قرار 6 — ومع المبلغ «كم دفع العميل؟») ──────── */

export interface ArrivalResult {
  netMinor: string | null;
}

export async function ownerConfirmArrival(
  db: Db,
  projectId: string,
  bookingId: string,
  amountMinor: string | null,
  now: number,
): Promise<ArrivalResult> {
  /* M-19: القفل ثم الفحص ثم الكتابة — تأكيد وصول متزامن مع تسليم السائق
   * أو إلغائه: الأول يفوز والثاني 409. تحصيل السائق لمبلغ ثم تأكيد المالك
   * لمبلغ آخر فوقه بلا تنبيه يستحيل هنا (المبلغ المسجّل لا يُبدّل بصمت). */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    const settings = await readDeliveryV2Settings(tx);
    requireOwnerBooking(booking, projectId);
    if (!["confirmed", "with_driver"].includes(booking.status) || booking.deliveredAt !== null) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    if (now < booking.arrivalStart) {
      throw new HttpError(409, "too_early", { reason: "arrival_not_started" });
    }
    let receivedMinor: string | null = null;
    if (booking.codAmountMinor !== null) {
      if (amountMinor === null) {
        throw new HttpError(400, "bad_request", { field: "amountMinor", reason: "amount_required" });
      }
      const minor = Number(amountMinor);
      if (!Number.isInteger(minor) || minor < 0 || minor > settings.maxFareMinor) {
        throw new HttpError(400, "bad_request", { field: "amountMinor" });
      }
      receivedMinor = amountMinor;
    } else if (amountMinor !== null) {
      throw new HttpError(400, "bad_request", { field: "amountMinor", reason: "no_cod_on_booking" });
    }
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'completed', closed_kind = 'owner_arrived', closed_at = ?, " +
          "rating_window_until = ?, cod_received_minor = ?, cod_recorded_by = ?, updated_at = ? WHERE id = ? " +
          "AND status IN ('confirmed', 'with_driver') AND delivered_at IS NULL",
      )
      .bind(
        now,
        now + RATING_WINDOW_HOURS * HOUR_MS,
        receivedMinor,
        receivedMinor === null ? null : "owner",
        now,
        bookingId,
      )
      .run();
    /* M-19: شرط الحالة داخل UPDATE أيضاً — صفر تغييرات سباق: 409. */
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    // 4أ/ر-ص7: إغلاق الحجز يسقط أي اقتراح مفتوح — سطر في السجل بلا إشعار.
    await dropOpenProposal(tx, bookingId, now);
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      booking.requesterIdentityId,
      "owner_confirmed_arrival",
      "status",
      { receivedMinor },
      now,
    );
    const netMinor =
      receivedMinor !== null && booking.agreedFareMinor !== null && booking.codFareMode !== null
        ? codNetMinor(receivedMinor, booking.codFareMode, booking.agreedFareMinor)
        : null;
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.driverIdentityId,
        type:
          receivedMinor === null ? "dv2_d_completion_confirmed" : "dv2_d_owner_recorded_delivery_and_payment",
        targetPath: `/v2/driver/requests/${bookingId}`,
        payload: {
          bookingNo: booking.bookingNo,
          amountMinor: receivedMinor,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_arrived:${bookingId}`,
      },
      now,
    );
    return { netMinor };
  });
}

/* ─── O-11.4: «الغرض لم يصل» (قرار 5 + ص9) ────────────────────────────── */

export async function ownerReportNotArrived(
  db: Db,
  projectId: string,
  bookingId: string,
  reasonKey: string,
  now: number,
): Promise<{ caseId: string }> {
  /* M-20: القفل ثم الحجز والقضية والسجل والإشعاران داخل معاملة واحدة. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireOwnerBooking(booking, projectId);
    requireReasonKey(NOT_ARRIVED_REASONS, reasonKey, "reasonKey");
    if (booking.status !== "with_driver") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    if (now < booking.arrivalEnd) {
      throw new HttpError(409, "too_early", { reason: "arrival_not_ended" });
    }
    await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'with_admin', updated_at = ? WHERE id = ? AND status = 'with_driver'",
      )
      .bind(now, bookingId)
      .run();
    /* M-37 (أمر 26/12/2026): الانتقال إلى الإدارة يسقط أي اقتراح مفتوح (ر-ص7). */
    await dropOpenProposal(tx, bookingId, now);
    const party = {
      requesterIdentityId: booking.requesterIdentityId,
      driverIdentityId: booking.driverIdentityId,
      bookingNo: booking.bookingNo,
      driverName: booking.driverName,
      projectName: booking.projectName,
    };
    const opened = await openAdminCase(
      tx,
      bookingId,
      "not_arrived",
      booking.requesterIdentityId,
      "owner",
      reasonKey,
      null,
      now,
    );
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      booking.requesterIdentityId,
      "owner_reported_not_arrived",
      "admin",
      { reasonKey },
      now,
    );
    await notifyMovedToAdmin(tx, party, bookingId, now);
    await notifyAdminCaseOpened(tx, party, opened.caseId, "not_arrived", reasonKey, now);
    return { caseId: opened.caseId };
  });
}

/* ─── O-11.5: «هناك مشكلة» (بعد «وصّلت» — 11.6 كلها تقرر الإدارة) ──────── */

export async function ownerReportProblem(
  db: Db,
  projectId: string,
  bookingId: string,
  reasonKey: string,
  now: number,
): Promise<{ caseId: string }> {
  /* M-20: القفل ثم الحجز والقضية والسجل والإشعاران داخل معاملة واحدة. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireOwnerBooking(booking, projectId);
    requireReasonKey(PROBLEM_REASONS, reasonKey, "reasonKey");
    if (booking.status !== "delivered") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'with_admin', updated_at = ? WHERE id = ? AND status = 'delivered'",
      )
      .bind(now, bookingId)
      .run();
    /* M-37: الانتقال إلى الإدارة يسقط أي اقتراح مفتوح (ر-ص7). */
    await dropOpenProposal(tx, bookingId, now);
    const party = {
      requesterIdentityId: booking.requesterIdentityId,
      driverIdentityId: booking.driverIdentityId,
      bookingNo: booking.bookingNo,
      driverName: booking.driverName,
      projectName: booking.projectName,
    };
    const opened = await openAdminCase(
      tx,
      bookingId,
      "problem",
      booking.requesterIdentityId,
      "owner",
      reasonKey,
      null,
      now,
    );
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      booking.requesterIdentityId,
      "owner_reported_problem",
      "admin",
      { reasonKey },
      now,
    );
    await notifyMovedToAdmin(tx, party, bookingId, now);
    await notifyAdminCaseOpened(tx, party, opened.caseId, "problem", reasonKey, now);
    return { caseId: opened.caseId };
  });
}

/* ─── ص11: «كل شيء سليم» — ر-ص3/4 تفتح التقييم ────────────────────────── */

export async function ownerConfirmCompletion(
  db: Db,
  projectId: string,
  bookingId: string,
  now: number,
): Promise<void> {
  /* M-20: القفل ثم الحجز والسجل وسقوط الاقتراح والإشعار داخل معاملة واحدة. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireOwnerBooking(booking, projectId);
    if (booking.status !== "delivered") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'completed', closed_kind = 'owner_confirm', closed_at = ?, " +
          "rating_window_until = ?, updated_at = ? WHERE id = ? AND status = 'delivered'",
      )
      .bind(now, now + RATING_WINDOW_HOURS * HOUR_MS, now, bookingId)
      .run();
    if (Number(result.meta.changes ?? 0) === 0)
      throw new HttpError(409, "wrong_status", { status: booking.status });
    // 4أ/ر-ص7: إغلاق الحجز يسقط أي اقتراح مفتوح — سطر في السجل بلا إشعار.
    await dropOpenProposal(tx, bookingId, now);
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      booking.requesterIdentityId,
      "owner_confirmed_completion",
      "status",
      {},
      now,
    );
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.driverIdentityId,
        type: "dv2_d_completion_confirmed",
        targetPath: `/v2/driver/requests/${bookingId}`,
        payload: { bookingNo: booking.bookingNo, driver: booking.driverName, project: booking.projectName },
        idempotencyKey: `dv2_completion:${bookingId}`,
      },
      now,
    );
  });
}

/* ─── O-11.6: «استلمت المبلغ» (نصف زوج التسوية — ر-ص9) ────────────────── */

export interface MoneyReceiptResult {
  confirmed: number;
  settled: number;
  totalMinor: string;
}

export async function ownerConfirmMoneyReceipt(
  db: Db,
  projectId: string,
  bookingIds: string[],
  now: number,
): Promise<MoneyReceiptResult> {
  /* M-20: تأكيد المبالغ كلها (الحجوزات وسجلاتها والإشعار المجمع) داخل معاملة واحدة — فشل الإشعار يرجع التأكيدات فتعيد المحاولة سليمة. */
  return withDbTransaction(db, async tx => {
    if (bookingIds.length === 0) throw new HttpError(400, "bad_request", { field: "bookingIds" });
    let confirmed = 0;
    let settled = 0;
    let total = 0n;
    let driverIdentityId: string | null = null;
    let driverProfileId: string | null = null;
    const confirmedNos: number[] = [];
    for (const bookingId of bookingIds) {
      const booking = await loadExecutionBooking(tx, bookingId);
      requireOwnerBooking(booking, projectId);
      if (driverProfileId === null) driverProfileId = booking.driverProfileId;
      if (booking.driverProfileId !== driverProfileId) {
        // O-11.6 من صفحة سائق واحد — حجوزات سائقين مختلفين تُرفض صادقة.
        throw new HttpError(403, "forbidden", { reason: "other_driver_booking" });
      }
      if (booking.codReceivedMinor === null || booking.codRecordedBy === null) {
        continue; // بلا مبلغ مسجَّل — لا رصيد يؤكَّد
      }
      if (booking.codConfirmedAt !== null) continue; // أكّده سابقًا — بلا ازدواج
      const netMinor =
        booking.agreedFareMinor !== null && booking.codFareMode !== null
          ? codNetMinor(booking.codReceivedMinor, booking.codFareMode, booking.agreedFareMinor)
          : booking.codReceivedMinor;
      const result = await tx
        .prepare(
          "UPDATE delivery_booking SET cod_confirmed_at = ?, updated_at = ? WHERE id = ? AND cod_confirmed_at IS NULL",
        )
        .bind(now, now, bookingId)
        .run();
      if (Number(result.meta.changes ?? 0) === 0) continue;
      confirmed += 1;
      settled += booking.codHandedAt !== null ? 1 : 0;
      total += BigInt(netMinor);
      confirmedNos.push(booking.bookingNo);
      driverIdentityId = booking.driverIdentityId;
      await bookingEvent(
        tx,
        bookingId,
        "owner",
        booking.requesterIdentityId,
        "owner_confirmed_money",
        "money",
        { amountMinor: netMinor },
        now,
      );
    }
    if (confirmed > 0 && driverIdentityId !== null && driverProfileId !== null) {
      await notifyDeliveryV2(
        tx,
        {
          identityId: driverIdentityId,
          type: "dv2_d_money_receipt_confirmed",
          targetPath: "/v2/driver/requests",
          payload: { amountMinor: String(total), bookingNos: confirmedNos },
          idempotencyKey: `dv2_money_confirmed:${driverProfileId}:${bookingIds[0]}`,
        },
        now,
      );
    }
    return { confirmed, settled, totalMinor: String(total) };
  });
}

/* ─── G-06: «بلّغ الإدارة» (للطرفين — قرار 10) ─────────────────────────── */

export async function fileReport(
  db: Db,
  viewer:
    | { kind: "owner"; projectId: string; identityId: string }
    | { kind: "driver"; driverProfileId: string; identityId: string },
  bookingId: string,
  reasonKey: string,
  note: string | null,
  now: number,
): Promise<{ caseId: string }> {
  /* M-20: القضية والسجل والإشعار داخل معاملة واحدة — البلاغ لا يغير حالة الحجز لكن أثره كله معاً. */
  return withDbTransaction(db, async tx => {
    const booking = await loadExecutionBooking(tx, bookingId);
    if (viewer.kind === "owner") {
      requireOwnerBooking(booking, viewer.projectId);
    } else if (booking.driverProfileId !== viewer.driverProfileId) {
      throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
    }
    const list = viewer.kind === "owner" ? OWNER_REPORT_REASONS : DRIVER_REPORT_REASONS;
    if (!list.includes(reasonKey)) {
      throw new HttpError(400, "bad_request", { field: "reasonKey", reason: "unknown_reason_key" });
    }
    const trimmedNote = note === null ? null : note.trim();
    if (trimmedNote !== null && trimmedNote.length > 300) {
      throw new HttpError(400, "bad_request", { field: "note" });
    }
    if (reasonKey === "other" && (trimmedNote === null || trimmedNote.length < 3)) {
      throw new HttpError(400, "bad_request", { field: "note", reason: "note_required" });
    }
    // قرار 10: ما دام الحجز مفتوحاً، وحتى 48 ساعة بعد إغلاقه.
    const closedRow = await tx
      .prepare(
        "SELECT closed_at, returned_at, no_show_reported_at, expired_at, updated_at FROM delivery_booking WHERE id = ?",
      )
      .bind(bookingId)
      .first<Record<string, unknown>>();
    if (
      closedRow !== null &&
      !OPEN_POST_CONFIRM_STATUSES.concat(["awaiting_driver", "awaiting_price_approval"]).includes(
        booking.status,
      )
    ) {
      const closedAt = [
        closedRow.closed_at,
        closedRow.returned_at,
        closedRow.no_show_reported_at,
        closedRow.expired_at,
        closedRow.updated_at,
      ]
        .map(value => (value === null || value === undefined ? 0 : Number(value)))
        .reduce((a, b) => Math.max(a, b), 0);
      if (now > closedAt + REPORT_WINDOW_HOURS * HOUR_MS) {
        throw new HttpError(409, "report_window_closed", {});
      }
    }
    const reporterSide = viewer.kind === "owner" ? "owner" : "driver";
    const opened = await openAdminCase(
      tx,
      bookingId,
      "report",
      viewer.identityId,
      reporterSide,
      reasonKey,
      trimmedNote,
      now,
    );
    await bookingEvent(
      tx,
      bookingId,
      reporterSide,
      viewer.identityId,
      "report_filed",
      "admin",
      { reasonKey, note: trimmedNote },
      now,
    );
    await notifyAdminCaseOpened(
      tx,
      {
        requesterIdentityId: booking.requesterIdentityId,
        driverIdentityId: booking.driverIdentityId,
        bookingNo: booking.bookingNo,
        driverName: booking.driverName,
        projectName: booking.projectName,
      },
      opened.caseId,
      "report",
      reasonKey,
      now,
    );
    return { caseId: opened.caseId };
  });
}
