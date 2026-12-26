/**
 * Delivery v2 driver execution sheets (delivery plan part 3ج — التنفيذ
 * والإغلاق والمال؛ spec §9 D-10 (the four execution sheets), D-10.5/D-10.6,
 * ر-س4/ر-س5/ر-س6/ر-س7, and G-09's driver side): استلمت/وصّلت/تعذّر التسليم/
 * أرجعت الغرض with the driver's DEVICE time (G-07 — the step is recorded at
 * press time, not arrival-at-server time; the server also records its own
 * receipt moment in the event row), the no-show objection (قرار 18), the
 * money hand-over half of the settlement pair (ر-ص9), and the driver's
 * after-confirm cancellation (G-09 + 11.3).
 *
 * Binding rules this module keeps:
 *  - «خطوات تنفيذ السائق الأربع تُحفظ دون اتصال، وتُرسل بوقتها الأصلي»
 *    (G-07): each sheet takes occurredAt (device time) validated within the
 *    documented reasonable bounds; re-sends are idempotent by the mark
 *    (duplicate:true, no second event, no second notification).
 *  - «بعد تسجيل الاستلام، لا يمكنك إلغاء الحجز» (D-10.1): pickup moves
 *    مؤكد → مع السائق; cancellation only exists before it.
 *  - «استلمت الغرض» بعد «لم يحضر» يعيد الحجز «مع السائق» والبلاغ يبقى لدى
 *    الإدارة (ر-ص4/6) — within the 48h objection window (قرار 18).
 *  - «وصّلت» من «مؤكد» مباشرة جائز (جدول 4.5: مؤكد ← وصل)، ومن «تعذّر»
 *    محاولة ثانية ناجحة (ر-ص6/3).
 *  - المبلغ المستلم بحسب السائق مع أسباب 11.5 وإشارة قرار 20 («سبب آخر»
 *    وحده يُحتسب عليه)، والصافي من الخادم بـBigInt حصراً.
 */

import { rowNumber, rowString, withDbTransaction, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { notifyDeliveryV2, ownerMoneyTarget } from "./notifications.ts";
import {
  applyReasonCountedOn,
  COD_NOT_RECEIVED_REASONS,
  DELIVERY_FAILURE_REASONS,
  DRIVER_CANCEL_REASONS,
  FULL_DAY_FAILURE_REASONS,
  HOUR_MS,
  NO_SHOW_AFTER_PICKUP_HOURS,
  NO_SHOW_OBJECTION_HOURS,
  notifyAdminCaseOpened,
  openAdminCase,
  optionalTime,
  requireDeviceTime,
  requireReasonKey,
  type ReasonDef,
} from "./executionRules.ts";
import { codNetMinor } from "./executionMoney.ts";
import { dropOpenProposal } from "./proposals.ts";

export interface ExecutionBookingRow {
  id: string;
  bookingNo: number;
  projectId: string;
  projectName: string;
  driverProfileId: string;
  driverIdentityId: string;
  requesterIdentityId: string;
  status: string;
  needType: string;
  driverName: string | null;
  fullDay: boolean;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  codAmountMinor: string | null;
  codFareMode: "owner_pays" | "driver_deducts" | null;
  recipientName: string | null;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  pickupRecordedAt: number | null;
  deliveredAt: number | null;
  failedAt: number | null;
  failureReason: string | null;
  returnedAt: number | null;
  codReceivedMinor: string | null;
  codNotReceivedReason: string | null;
  codRecordedBy: string | null;
  codHandedAt: number | null;
  codConfirmedAt: number | null;
  noShowReportedAt: number | null;
  noShowObjectedAt: number | null;
  noShowSettledAt: number | null;
  closedAt: number | null;
  notCompletedReason: string | null;
  statusReason: string | null;
}

function minorOrNull(row: Record<string, unknown>, column: string): string | null {
  const value = row[column];
  return value === null || value === undefined ? null : String(value);
}

/** حمل الحجز بأعمدة التنفيذ كاملة — الحمل الموحّد لأوراق 3ج كلها.
 * M-19 (أمر حماية البيانات والتوصيل 26/12/2026): خيار القفل — الحمل داخل
 * معاملة مفتوحة بـSELECT … FOR UPDATE OF b يقفل صف الحجز وحده (لا صفوف
 * المشروع/السائق المضيفة في الوصلة) فتُعاد كل فحوص الحالة بعد القبل ثم
 * تُكتب الكتابة داخل المعاملة نفسها — فعلان متزامنان على الحجز نفسه:
 * الأول يكمل والثاني يرى الحالة الجديدة بعد القفل فيُرفض 409. */
export async function loadExecutionBooking(
  db: Db,
  bookingId: string,
  options: { forUpdate?: boolean } = {},
): Promise<ExecutionBookingRow> {
  const row = await db
    .prepare(
      "SELECT b.*, p.name AS project_name, p.delivery_suspended_at, d.identity_id AS driver_identity_id, " +
        "d.v2_last_submitted_json AS driver_json " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id WHERE b.id = ?" +
        (options.forUpdate === true ? " FOR UPDATE OF b" : ""),
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  let driverDisplayName: string | null = null;
  try {
    const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
      s1?: { displayName?: string } | null;
    } | null;
    driverDisplayName = snapshot?.s1?.displayName ?? null;
  } catch {
    driverDisplayName = null;
  }
  let codFareMode: "owner_pays" | "driver_deducts" | null = null;
  let recipientName: string | null = null;
  try {
    const payload = JSON.parse(String(row.payload_json ?? "{}")) as {
      draft?: {
        cod?: { fareMode?: string } | null;
        contactPerson?: { name?: string } | null;
      };
    };
    codFareMode = payload.draft?.cod?.fareMode === "driver_deducts" ? "driver_deducts" : "owner_pays";
    if (payload.draft?.cod === null || payload.draft?.cod === undefined) codFareMode = null;
    recipientName = payload.draft?.contactPerson?.name ?? null;
  } catch {
    codFareMode = null;
  }
  return {
    id: rowString(row, "id"),
    bookingNo: rowNumber(row, "booking_no"),
    projectId: rowString(row, "project_id"),
    projectName: rowString(row, "project_name"),
    driverProfileId: rowString(row, "driver_profile_id"),
    driverIdentityId: rowString(row, "driver_identity_id"),
    requesterIdentityId: rowString(row, "requester_identity_id"),
    status: rowString(row, "status"),
    needType: rowString(row, "need_type"),
    driverName: driverDisplayName,
    fullDay: Number(row.full_day) === 1,
    offeredFareMinor: minorOrNull(row, "offered_fare_minor"),
    agreedFareMinor: minorOrNull(row, "agreed_fare_minor"),
    codAmountMinor: minorOrNull(row, "cod_amount_minor"),
    codFareMode,
    recipientName,
    readyFrom: rowNumber(row, "ready_from"),
    arrivalStart: rowNumber(row, "arrival_start"),
    arrivalEnd: rowNumber(row, "arrival_end"),
    pickupAt: optionalTime(row, "pickup_at"),
    pickupRecordedAt: optionalTime(row, "pickup_recorded_at"),
    deliveredAt: optionalTime(row, "delivered_at"),
    failedAt: optionalTime(row, "failed_at"),
    failureReason: minorOrNull(row, "failure_reason"),
    returnedAt: optionalTime(row, "returned_at"),
    codReceivedMinor: minorOrNull(row, "cod_received_minor"),
    codNotReceivedReason: minorOrNull(row, "cod_not_received_reason"),
    codRecordedBy: minorOrNull(row, "cod_recorded_by"),
    codHandedAt: optionalTime(row, "cod_handed_at"),
    codConfirmedAt: optionalTime(row, "cod_confirmed_at"),
    noShowReportedAt: optionalTime(row, "no_show_reported_at"),
    noShowObjectedAt: optionalTime(row, "no_show_objected_at"),
    noShowSettledAt: optionalTime(row, "no_show_settled_at"),
    closedAt: optionalTime(row, "closed_at"),
    notCompletedReason: minorOrNull(row, "not_completed_reason"),
    statusReason: minorOrNull(row, "status_reason"),
  };
}

function requireDriverBooking(booking: ExecutionBookingRow, driverProfileId: string): void {
  if (booking.driverProfileId !== driverProfileId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
}

/** M-19 (أمر 26/12/2026): معاملة واحدة يقفل صف الحجز (FOR UPDATE OF b)
 * ثم يعيد كل فحوص الحالة بعد القفل ثم يكتب — كل دوّ الأفعال المتزامنة
 * على الحجز تمر من هنا فلا يسبق فحصٌ كتابةً بلا قفل. الجسم يستلم Db
 * المعاملة بلا db الخارجي ولا batch داخله — انظر withDbTransaction).
 * الدوال الموجودة (bookingEvent وnotifyDeliveryV2 وdropOpenProposal)
 * تعمل عليها بلا تغيير. */
export async function withLockedBooking<T>(
  db: Db,
  bookingId: string,
  fn: (tx: Db, booking: ExecutionBookingRow) => Promise<T>,
): Promise<T> {
  return withDbTransaction(db, async tx =>
    fn(tx, await loadExecutionBooking(tx, bookingId, { forUpdate: true })),
  );
}

/* ─── D-10.1: «استلمت الغرض» (يوم كامل: «بدأت اليوم») ─────────────────── */

export interface SheetResult {
  duplicate: boolean;
  netMinor?: string;
}

export async function driverRecordPickup(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  occurredAt: number,
  now: number,
): Promise<SheetResult> {
  /* M-19: القفل ثم الفحص ثم الكتابة داخل معاملة واحدة — استلام متزامن مع
   * إلغاء: الأول يفوز والثاني يرى الحالة بعد القفل فيُرفض 409. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireDriverBooking(booking, driverProfileId);
    if (booking.pickupRecordedAt !== null) return { duplicate: true };
    const afterNoShow = booking.status === "not_completed" && booking.notCompletedReason === "owner_no_show";
    if (booking.status !== "confirmed" && !afterNoShow) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    if (afterNoShow) {
      if (booking.noShowObjectedAt !== null || booking.noShowSettledAt !== null) {
        throw new HttpError(409, "wrong_status", { status: booking.status });
      }
      if (
        booking.noShowReportedAt === null ||
        now >= booking.noShowReportedAt + NO_SHOW_OBJECTION_HOURS * HOUR_MS
      ) {
        throw new HttpError(409, "objection_window_closed", { reason: "no_show_settled" });
      }
    }
    const deviceTime = requireDeviceTime(occurredAt, now);
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET pickup_recorded_at = ?, status = 'with_driver', updated_at = ? " +
          "WHERE id = ? AND pickup_recorded_at IS NULL",
      )
      .bind(deviceTime, now, bookingId)
      .run();
    /* M-19: داخل القفل والتكرار مُلتقط أعلاه — صفر تغييرات هنا سباق لا
     * تكرار: 409 صادقة لا تجاهل. */
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    await bookingEvent(
      tx,
      bookingId,
      "driver",
      booking.driverIdentityId,
      "driver_picked_up",
      "status",
      { occurredAt: deviceTime, afterNoShow },
      now,
    );
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.requesterIdentityId,
        type: afterNoShow ? "dv2_o_pickup_after_no_show" : "dv2_o_pickup_recorded",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: {
          bookingNo: booking.bookingNo,
          fullDay: booking.fullDay,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_pickup:${bookingId}`,
      },
      now,
    );
    return { duplicate: false };
  });
}

/* ─── D-10.2: «وصّلت» ومعها المبلغ المستلم إن وُجد ────────────────────── */

export interface DeliveryMoneyInput {
  receivedMinor?: string;
  notReceivedReasonKey?: string;
}

export async function driverRecordDelivery(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  input: DeliveryMoneyInput,
  occurredAt: number,
  now: number,
): Promise<SheetResult> {
  /* M-19: القفل ثم الفحص ثم الكتابة — تسليم متزامن مع تأكيد وصول/إلغاء. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireDriverBooking(booking, driverProfileId);
    const settings = await readDeliveryV2Settings(tx);
    if (booking.deliveredAt !== null) return { duplicate: true };
    if (!["confirmed", "with_driver", "delivery_failed"].includes(booking.status)) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const deviceTime = requireDeviceTime(occurredAt, now);
    let receivedMinor: string | null = null;
    let notReceivedReason: string | null = null;
    let reasonDef: ReasonDef | null = null;
    if (booking.codAmountMinor !== null) {
      if (input.receivedMinor !== undefined && input.notReceivedReasonKey !== undefined) {
        throw new HttpError(400, "bad_request", { field: "receivedMinor", reason: "choose_one" });
      }
      if (input.receivedMinor !== undefined) {
        const minor = Number(input.receivedMinor);
        if (!Number.isInteger(minor) || minor < 0 || minor > settings.maxFareMinor) {
          throw new HttpError(400, "bad_request", { field: "receivedMinor" });
        }
        receivedMinor = input.receivedMinor;
      } else if (input.notReceivedReasonKey !== undefined) {
        reasonDef = requireReasonKey(
          COD_NOT_RECEIVED_REASONS,
          input.notReceivedReasonKey,
          "notReceivedReasonKey",
        );
        notReceivedReason = input.notReceivedReasonKey;
      } else {
        throw new HttpError(400, "bad_request", { field: "receivedMinor", reason: "money_choice_required" });
      }
    } else if (input.receivedMinor !== undefined || input.notReceivedReasonKey !== undefined) {
      throw new HttpError(400, "bad_request", { field: "receivedMinor", reason: "no_cod_on_booking" });
    }
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'delivered', delivered_at = ?, cod_received_minor = ?, " +
          "cod_not_received_reason = ?, cod_recorded_by = ?, updated_at = ? WHERE id = ? AND delivered_at IS NULL",
      )
      .bind(
        deviceTime,
        receivedMinor,
        notReceivedReason,
        receivedMinor === null ? null : "driver",
        now,
        bookingId,
      )
      .run();
    /* M-19: داخل القفل — صفر تغييرات سباق: 409. */
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    await bookingEvent(
      tx,
      bookingId,
      "driver",
      booking.driverIdentityId,
      "driver_delivered",
      "status",
      { occurredAt: deviceTime, receivedMinor, notReceivedReason, recipient: booking.recipientName },
      now,
    );
    /* M-37 (أمر 26/12/2026): التسليم يغلق مسار السعر — اقتراح السعر/الموعد
     * المفتوح يُسقط هنا (ر-ص7)، فلا يُقبل اقتراح قديم فوق غرض مُسلَّم
     * ومال مُسلَّم فيتغير الصافي بعد التسليم. */
    await dropOpenProposal(tx, bookingId, now);
    if (reasonDef !== null && notReceivedReason !== null) {
      await applyReasonCountedOn(tx, booking, reasonDef, "cod_not_received", notReceivedReason, now);
    }
    const netMinor =
      receivedMinor !== null && booking.agreedFareMinor !== null && booking.codFareMode !== null
        ? codNetMinor(receivedMinor, booking.codFareMode, booking.agreedFareMinor)
        : null;
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_delivered_recorded",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: {
          bookingNo: booking.bookingNo,
          recipient: booking.recipientName,
          fullDay: booking.fullDay,
          receivedMinor,
          notReceivedReason,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_delivered:${bookingId}`,
      },
      now,
    );
    return { duplicate: false, ...(netMinor === null ? {} : { netMinor }) };
  });
}

/* ─── D-10.3: «تعذّر التسليم» (11.4 — واليوم الكامل قائمته الخاصة) ─────── */

export async function driverRecordFailure(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  reasonKey: string,
  occurredAt: number,
  now: number,
): Promise<SheetResult> {
  /* M-19: القفل ثم الفحص ثم الكتابة داخل معاملة واحدة. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireDriverBooking(booking, driverProfileId);
    if (booking.failedAt !== null) return { duplicate: true };
    if (booking.status !== "with_driver") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const list = booking.fullDay ? FULL_DAY_FAILURE_REASONS : DELIVERY_FAILURE_REASONS;
    const def = requireReasonKey(list, reasonKey, "reasonKey");
    const deviceTime = requireDeviceTime(occurredAt, now);
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'delivery_failed', failed_at = ?, failure_reason = ?, updated_at = ? " +
          "WHERE id = ? AND failed_at IS NULL",
      )
      .bind(deviceTime, reasonKey, now, bookingId)
      .run();
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    await bookingEvent(
      tx,
      bookingId,
      "driver",
      booking.driverIdentityId,
      "driver_failed_delivery",
      "status",
      { reasonKey, occurredAt: deviceTime, fullDay: booking.fullDay },
      now,
    );
    await applyReasonCountedOn(tx, booking, def, "delivery_failed", reasonKey, now);
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_delivery_failed_recorded",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: {
          bookingNo: booking.bookingNo,
          reasonKey,
          fullDay: booking.fullDay,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_failed:${bookingId}`,
      },
      now,
    );
    return { duplicate: false };
  });
}

/* ─── D-10.4: «أرجعت الغرض» (أجرة الإرجاع اقتراحها 4أ بقرار 19) ────────── */

export async function driverRecordReturn(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  occurredAt: number,
  now: number,
): Promise<SheetResult> {
  /* M-19: القفل ثم الفحص ثم الكتابة — الإرجاع وسقوط الاقتراح وإغلاق
   * الحجز داخل المعاملة نفسها (M-20 للجزء المتبقي أيضاً). */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireDriverBooking(booking, driverProfileId);
    if (booking.returnedAt !== null) return { duplicate: true };
    if (booking.status !== "delivery_failed") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const deviceTime = requireDeviceTime(occurredAt, now);
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'not_completed', not_completed_reason = 'returned', " +
          // 4أ/قرار 19: الإرجاع نفسه إغلاق (ر-ص7 يسقط المفتوح هنا) — فتُضبط
          // لحظة الإغلاق ليبدأ منها مبدئيًا مفتاح نافذة الـ48 ساعة لأجرة الإرجاع
          // (expires_at النهائي يحسب من هذه القيمة عند إنشاء الاقتراح).
          "returned_at = ?, closed_at = ?, updated_at = ? WHERE id = ? AND returned_at IS NULL",
      )
      .bind(deviceTime, now, now, bookingId)
      .run();
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    // 4أ/ر-ص7: الإغلاق يسقط أي اقتراح مفتوح (اقتراح أجرة الإرجاع نفسه يُنشأ
    // من الطبقة العليا بعد هذا الإغلاق — قرار 19).
    await dropOpenProposal(tx, bookingId, now);
    await bookingEvent(
      tx,
      bookingId,
      "driver",
      booking.driverIdentityId,
      "driver_returned_goods",
      "status",
      { occurredAt: deviceTime },
      now,
    );
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_return_recorded",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: { bookingNo: booking.bookingNo, driver: booking.driverName, project: booking.projectName },
        idempotencyKey: `dv2_returned:${bookingId}`,
      },
      now,
    );
    return { duplicate: false };
  });
}

/* ─── D-10.6: «غير صحيح» — اعتراض على «لم يحضر» (قرار 18) ─────────────── */

export async function driverObjectNoShow(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  now: number,
): Promise<{ caseId: string }> {
  const booking = await loadExecutionBooking(db, bookingId);
  requireDriverBooking(booking, driverProfileId);
  if (booking.status !== "not_completed" || booking.notCompletedReason !== "owner_no_show") {
    throw new HttpError(409, "wrong_status", { status: booking.status });
  }
  if (booking.noShowObjectedAt !== null) throw new HttpError(409, "already_objected", {});
  if (booking.noShowReportedAt === null) throw new HttpError(409, "wrong_status", { status: booking.status });
  if (
    booking.noShowSettledAt !== null ||
    now >= booking.noShowReportedAt + NO_SHOW_OBJECTION_HOURS * HOUR_MS
  ) {
    throw new HttpError(409, "objection_window_closed", { reason: "settled_48h" });
  }
  const result = await db
    .prepare(
      "UPDATE delivery_booking SET no_show_objected_at = ?, updated_at = ? WHERE id = ? AND no_show_objected_at IS NULL",
    )
    .bind(now, now, bookingId)
    .run();
  if (Number(result.meta.changes ?? 0) === 0) throw new HttpError(409, "already_objected", {});
  const opened = await openAdminCase(
    db,
    bookingId,
    "no_show_objection",
    booking.driverIdentityId,
    "driver",
    "owner_no_show",
    null,
    now,
  );
  await bookingEvent(
    db,
    bookingId,
    "driver",
    booking.driverIdentityId,
    "driver_objected_no_show",
    "no_show",
    {},
    now,
  );
  await notifyAdminCaseOpened(
    db,
    {
      requesterIdentityId: booking.requesterIdentityId,
      driverIdentityId: booking.driverIdentityId,
      bookingNo: booking.bookingNo,
    },
    opened.caseId,
    "no_show_objection",
    "owner_no_show",
    now,
  );
  return { caseId: opened.caseId };
}

/* ─── D-10.5: «سلّمت المبلغ» (نصف زوج التسوية — ر-ص9) ──────────────────── */

export async function driverHandOverMoney(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  now: number,
): Promise<SheetResult & { settled: boolean }> {
  const booking = await loadExecutionBooking(db, bookingId);
  requireDriverBooking(booking, driverProfileId);
  if (booking.codReceivedMinor === null || booking.codRecordedBy === null) {
    throw new HttpError(409, "no_money_recorded", {});
  }
  if (booking.codHandedAt !== null) return { duplicate: true, settled: booking.codConfirmedAt !== null };
  const netMinor =
    booking.agreedFareMinor !== null && booking.codFareMode !== null
      ? codNetMinor(booking.codReceivedMinor, booking.codFareMode, booking.agreedFareMinor)
      : booking.codReceivedMinor;
  const result = await db
    .prepare(
      "UPDATE delivery_booking SET cod_handed_at = ?, updated_at = ? WHERE id = ? AND cod_handed_at IS NULL",
    )
    .bind(now, now, bookingId)
    .run();
  if (Number(result.meta.changes ?? 0) === 0)
    return { duplicate: true, settled: booking.codConfirmedAt !== null };
  await bookingEvent(
    db,
    bookingId,
    "driver",
    booking.driverIdentityId,
    "driver_handed_money",
    "money",
    { amountMinor: netMinor },
    now,
  );
  await notifyDeliveryV2(
    db,
    {
      identityId: booking.requesterIdentityId,
      type: "dv2_o_money_handed",
      targetPath: ownerMoneyTarget(booking.driverProfileId),
      payload: {
        bookingNo: booking.bookingNo,
        amountMinor: netMinor,
        driver: booking.driverName,
        project: booking.projectName,
      },
      idempotencyKey: `dv2_money_handed:${bookingId}`,
    },
    now,
  );
  return { duplicate: false, netMinor, settled: booking.codConfirmedAt !== null };
}

/* ─── G-09 للسائق: «ألغِ الحجز» بعد التأكيد (11.3) ─────────────────────── */

export async function driverCancelAfterConfirm(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  reasonKey: string,
  now: number,
): Promise<void> {
  /* M-19: القفل ثم الفحص ثم الكتابة — إلغاء السائق متزامن مع استلام السائق
   * نفسه أو تأكيد الوصول: الأول يفوز والثاني 409 بلا حجز «ملغى» فوق غرض
   * مُستلَم (الإثبات الحرفي من الأمر). شرط الحالة داخل UPDATE أيضاً. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    requireDriverBooking(booking, driverProfileId);
    if (booking.status !== "confirmed") {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const def = requireReasonKey(DRIVER_CANCEL_REASONS, reasonKey, "reasonKey");
    if (reasonKey === "project_suspended") {
      // «المشروع موقوف عن الحجز» يظهر في هذه الحالة فقط — الحجز قائم والسطر
      // الاختياري: نتحقق أن المشروع موقوف فعلاً.
      const suspended = await tx
        .prepare("SELECT delivery_suspended_at FROM network_project WHERE id = ?")
        .bind(booking.projectId)
        .first<Record<string, unknown>>();
      if (
        suspended === null ||
        suspended.delivery_suspended_at === null ||
        suspended.delivery_suspended_at === undefined
      ) {
        throw new HttpError(400, "bad_request", { field: "reasonKey", reason: "project_not_suspended" });
      }
    }
    const result = await tx
      .prepare(
        "UPDATE delivery_booking SET status = 'cancelled', status_reason = 'driver_cancelled', updated_at = ? " +
          "WHERE id = ? AND status = 'confirmed'",
      )
      .bind(now, bookingId)
      .run();
    if (Number(result.meta.changes ?? 0) === 0) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    // 4أ/ر-ص7: إغلاق الحجز يسقط أي اقتراح مفتوح — سطر في السجل بلا إشعار.
    await dropOpenProposal(tx, bookingId, now);
    await bookingEvent(
      tx,
      bookingId,
      "driver",
      booking.driverIdentityId,
      "booking_cancelled",
      "status",
      { by: "driver", reasonKey },
      now,
    );
    await applyReasonCountedOn(tx, booking, def, "cancellation", reasonKey, now);
    await notifyDeliveryV2(
      tx,
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_driver_cancelled_after_confirm",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: {
          bookingNo: booking.bookingNo,
          reasonKey,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_driver_cancelled:${bookingId}`,
      },
      now,
    );
  });
}
