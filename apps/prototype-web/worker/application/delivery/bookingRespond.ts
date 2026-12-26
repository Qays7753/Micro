/**
 * Delivery v2 booking response (delivery plan part 3ب — الدليل والحجز
 * والرد؛ spec §9 D-06 (ورقة أ: وافق / ورقة ب: اعتذر), §8 O-09/O-10/O-11.1,
 * §6 G-09 بوضعيّه (قرار 11), and ر-ص12/ر-أ7 project delivery suspension):
 * the driver's reply sheets, the owner's price decision, both cancellation
 * modes, and the administration's project suspension/restore.
 *
 * Binding rules this module keeps:
 *  - «إن وافق بالسعر المكتوب في ملفه، يتأكد الحجز مباشرة» — price == the
 *    frozen offered fare ⇒ confirmed; أي سعر آخر ⇒ awaiting_price_approval
 *    (the driver's price rides agreed_fare_minor until the owner decides).
 *  - «الجلب: وقت واحد يختاره السائق عند الموافقة» (قرار 16) داخل حدود
 *    «من جاهز_من إلى نهاية_الوصول» — واليوم الكامل جلبه وقت البداية
 *    ثابت لا يختاره السائق (قرار 3) بسعر اليوم المجمد.
 *  - «الاعتذار يصل سببه للمشروع حرفيًا» (§12.2) — apology_reason frozen.
 *  - G-09 قبل الرد: تأكيد بخطوة واحدة بلا سبب (قرار 11) — بلا سبب للسائق
 *    أيضًا؛ وبعد التأكيد: سبب إلزامي يصل للطرف الآخر.
 *  - «الإلغاء لا يُحتسب على أحد» حين سببه إيقاف المشروع (ر-ص12).
 *  - Money: TEXT minor units everywhere; the only ceiling is the setting.
 */

import { rowNumber, rowString, type Db, withDbTransaction } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { driverBookingTarget, notifyDeliveryV2 } from "./notifications.ts";
import { applyReasonCountedOn, OWNER_CANCEL_REASONS, requireReasonKey } from "./executionRules.ts";
import { dropOpenProposal } from "./proposals.ts";
import { withLockedBooking } from "./executionSheets.ts";

/* ─── أمر ما قبل الإطلاق 3.3 (SYS-71): انتقال حالة الحجز الذري ─────── */

interface BookingTransitionWrite {
  /** أعمدة SET الإضافية بعد status (بأسهم ? لقيمها) — قد تكون سلسلة فارغة. */
  extraSets: string;
  /** قيم أعمدة SET الإضافية بالترتيب نفسه. */
  extraBinds: unknown[];
  /** الحالات المسموح الانتقال منها — شرط CAS على الحالة المقروءة. */
  fromStatuses: readonly string[];
  event: {
    actorKind: "owner" | "driver" | "admin" | "system";
    actorIdentityId: string | null;
    eventType: string;
    axis: "status" | "money" | "no_show" | "rating" | "admin" | "change";
    detail: Record<string, unknown>;
  };
  notification: {
    identityId: string;
    type: string;
    targetPath: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
  };
}

/**
 * انتقال حالة الحجز ذريًا (أمر ما قبل الإطلاق 3.3 — SYS-71): تحديث الحالة
 * مشروط بالحالة المقروءة (AND status IN …)، والسجل الدائم والإشعار
 * يُكتبان في العبارة نفسها (WITH … RETURNING) فلا يُكتب أي منهما إن خسر
 * الانتقال السباق — التحديث صفر صفوف ⇒ لا سجل ولا إشعار، و409
 * booking_state_conflict. لا نصف كتابة أبدًا: الانتقال وأثره كلاهما معًا
 * أو لا شيء (طلب معاكس لطلب خسر السباق لا يعبر أبدًا بقراءة قديمة).
 */
async function transitionBooking(
  db: Db,
  bookingId: string,
  toStatus: string,
  write: BookingTransitionWrite,
  now: number,
): Promise<void> {
  const fromPlaceholders = write.fromStatuses.map(() => "?").join(", ");
  const row = await db
    .prepare(
      "WITH transitioned AS (" +
        `UPDATE delivery_booking SET status = ?${write.extraSets.length > 0 ? `, ${write.extraSets}` : ""}, updated_at = ? ` +
        `WHERE id = ? AND status IN (${fromPlaceholders}) RETURNING id` +
        "), evt AS (" +
        "INSERT INTO delivery_booking_event (booking_id, actor_identity_id, actor_kind, axis, event_type, detail_json, created_at) " +
        "SELECT id, ?, ?, ?, ?, ?, ? FROM transitioned" +
        "), ntf AS (" +
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) " +
        "SELECT ?, ?, ?, ?, ?, ? FROM transitioned ON CONFLICT DO NOTHING" +
        ") SELECT COUNT(*)::int AS n FROM transitioned",
    )
    .bind(
      toStatus,
      ...write.extraBinds,
      now,
      bookingId,
      ...write.fromStatuses,
      write.event.actorIdentityId,
      write.event.actorKind,
      write.event.axis,
      write.event.eventType,
      JSON.stringify(write.event.detail),
      now,
      write.notification.identityId,
      write.notification.type,
      write.notification.targetPath,
      JSON.stringify(write.notification.payload),
      now,
      write.notification.idempotencyKey,
    )
    .first<{ n: number }>();
  if (row === null || Number(row.n) !== 1) {
    throw new HttpError(409, "booking_state_conflict", { bookingId });
  }
}

interface BookingCoreRow {
  id: string;
  projectId: string;
  driverProfileId: string;
  driverIdentityId: string;
  requesterIdentityId: string;
  status: string;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  fullDay: boolean;
  fullDayPriceMinor: string | null;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  bookingNo: number;
}

async function loadBooking(db: Db, bookingId: string): Promise<BookingCoreRow> {
  const row = await db
    .prepare(
      "SELECT b.id, b.project_id, b.driver_profile_id, b.requester_identity_id, b.status, b.offered_fare_minor, " +
        "b.agreed_fare_minor, b.full_day, b.full_day_price_minor, b.ready_from, b.arrival_start, b.arrival_end, " +
        "b.pickup_at, b.booking_no, p.name AS project_name, d.identity_id AS driver_identity_id " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id WHERE b.id = ?",
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  return {
    id: rowString(row, "id"),
    projectId: rowString(row, "project_id"),
    driverProfileId: rowString(row, "driver_profile_id"),
    driverIdentityId: rowString(row, "driver_identity_id"),
    requesterIdentityId: rowString(row, "requester_identity_id"),
    status: rowString(row, "status"),
    offeredFareMinor:
      row.offered_fare_minor === null || row.offered_fare_minor === undefined
        ? null
        : String(row.offered_fare_minor),
    agreedFareMinor:
      row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
        ? null
        : String(row.agreed_fare_minor),
    fullDay: Number(row.full_day) === 1,
    fullDayPriceMinor:
      row.full_day_price_minor === null || row.full_day_price_minor === undefined
        ? null
        : String(row.full_day_price_minor),
    readyFrom: rowNumber(row, "ready_from"),
    arrivalStart: rowNumber(row, "arrival_start"),
    arrivalEnd: rowNumber(row, "arrival_end"),
    pickupAt: row.pickup_at === null || row.pickup_at === undefined ? null : rowNumber(row, "pickup_at"),
    bookingNo: rowNumber(row, "booking_no"),
  };
}

function requireStatus(booking: BookingCoreRow, allowed: string[]): void {
  if (!allowed.includes(booking.status)) {
    throw new HttpError(409, "wrong_status", { status: booking.status });
  }
}

/* ─── D-06 الورقة أ: «وافق على الطلب» ────────────────────────────────── */

export interface DriverApproveResult {
  confirmedDirectly: boolean;
}

export async function driverApprove(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  input: { priceMinor: string; pickupAt: number },
  now: number,
): Promise<DriverApproveResult> {
  /* M-14 (أمر 26/12/2026): القبول في معاملة واحدة تقفل صف السائق FOR
   * SHARE وتتأكد أنه ما زال approved — إزالة الدور المتزامنة تنتظر هنا
   * فلا يمر حجز لسائق مُزال (الجهة الثانية من إغلاق السباق). */
  return withDbTransaction(db, async tx => {
    const settings = await readDeliveryV2Settings(tx);
    const driverLocked = await tx
      .prepare("SELECT status FROM driver_profile WHERE id = ? FOR SHARE")
      .bind(driverProfileId)
      .first<Record<string, unknown>>();
    if (driverLocked === null || rowString(driverLocked, "status") !== "approved") {
      throw new HttpError(403, "forbidden", { reason: "driver_not_approved" });
    }
    const booking = await loadBooking(tx, bookingId);
    if (booking.driverProfileId !== driverProfileId) {
      throw new HttpError(403, "forbidden", { reason: "not_your_request" });
    }
    requireStatus(booking, ["awaiting_driver"]);
    const price = Number(input.priceMinor);
    if (!Number.isInteger(price) || price <= 0 || price > settings.maxFareMinor) {
      throw new HttpError(400, "bad_request", { field: "priceMinor" });
    }
    let pickupAt = input.pickupAt;
    if (booking.fullDay) {
      // قرار 3: الجلب = وقت البداية، ثابت لا يختاره السائق، بسعر اليوم المجمد.
      pickupAt = booking.arrivalStart;
      if (booking.fullDayPriceMinor === null || Number(booking.fullDayPriceMinor) !== price) {
        throw new HttpError(400, "bad_request", { field: "priceMinor", reason: "full_day_price_fixed" });
      }
    } else {
      if (pickupAt < booking.readyFrom || pickupAt > booking.arrivalEnd) {
        throw new HttpError(400, "bad_request", { field: "pickupAt", reason: "outside_ready_to_arrival" });
      }
    }
    const offered = booking.offeredFareMinor === null ? null : Number(booking.offeredFareMinor);
    // «إن وافق بالسعر المكتوب في ملفه، يتأكد الحجز مباشرة» — واليوم الكامل
    // سعره المجمد هو المكتوب نفسه (قرار 3)، فالمطابقة تغطيه كذلك.
    const confirmedDirectly = offered !== null && offered === price;
    const status = confirmedDirectly ? "confirmed" : "awaiting_price_approval";
    /* أمر ما قبل الإطلاق 3.3 (SYS-71): الانتقال والسجل والإشعار في عبارة
     * واحدة مشروطة بالحالة المقروءة — سباق الإلغاء/الرد لا يعبر أبدًا. */
    await transitionBooking(
      tx,
      bookingId,
      status,
      {
        extraSets: "agreed_fare_minor = ?, pickup_at = ?, driver_responded_at = ?",
        extraBinds: [input.priceMinor, pickupAt, now],
        fromStatuses: ["awaiting_driver"],
        event: {
          actorKind: "driver",
          actorIdentityId: booking.driverIdentityId,
          eventType: "driver_approved",
          axis: "status",
          detail: { priceMinor: input.priceMinor, pickupAt, confirmedDirectly },
        },
        notification: {
          identityId: booking.requesterIdentityId,
          type: confirmedDirectly ? "dv2_o_driver_confirmed" : "dv2_o_driver_offered_other_price",
          targetPath: `/v2/bookings/${bookingId}`,
          payload: { bookingNo: booking.bookingNo, priceMinor: input.priceMinor, pickupAt },
          idempotencyKey: `dv2_driver_approved:${bookingId}`,
        },
      },
      now,
    );
    return { confirmedDirectly };
  });
}

/* ─── D-07 (4أ): «وافق على الكل» — طلبات المشروع نفسه بضغطة ───────────── */

export interface DriverApproveAllItem {
  bookingId: string;
  priceMinor: string;
}

export interface DriverApproveAllResult {
  results: { bookingId: string; bookingNo: number; confirmedDirectly: boolean }[];
}

export async function driverApproveAll(
  db: Db,
  driverProfileId: string,
  input: { items: DriverApproveAllItem[]; pickupAt: number },
  now: number,
): Promise<DriverApproveAllResult> {
  const items = input.items.filter(item => typeof item.bookingId === "string" && item.bookingId.length > 0);
  if (items.length === 0) throw new HttpError(400, "bad_request", { field: "items" });
  const bookings = [];
  for (const item of items) {
    const booking = await loadBooking(db, item.bookingId);
    if (booking.driverProfileId !== driverProfileId) {
      throw new HttpError(403, "forbidden", { reason: "not_your_request" });
    }
    requireStatus(booking, ["awaiting_driver"]);
    if (booking.fullDay) {
      // جلب اليوم الكامل ثابت عند وقت البداية (قرار 3) — لا يدخل الدفعة.
      throw new HttpError(400, "bad_request", { field: "items", reason: "full_day_not_batchable" });
    }
    // AmountField لكل طلب معبّأ بالمتوقع أو فارغ يجب ملؤه (D-07).
    if (typeof item.priceMinor !== "string" || item.priceMinor.length === 0) {
      throw new HttpError(400, "bad_request", { field: "priceMinor", reason: "price_required" });
    }
    bookings.push({ booking, priceMinor: item.priceMinor });
  }
  // «طلبات المشروع نفسه في اليوم نفسه» (D-07) — المشروع واحد للكل.
  const projectId = bookings[0].booking.projectId;
  if (!bookings.every(entry => entry.booking.projectId === projectId)) {
    throw new HttpError(400, "bad_request", { field: "items", reason: "same_project_required" });
  }
  // «وقت جلب واحد للكل» داخل تقاطع حدود كل الطلبات: أقصى جاهز_من إلى أدنى
  // نهاية_وصول (نفس حدود الورقة أ — قرار 16).
  const from = Math.max(...bookings.map(entry => entry.booking.readyFrom));
  const to = Math.min(...bookings.map(entry => entry.booking.arrivalEnd));
  if (from > to || input.pickupAt < from || input.pickupAt > to) {
    throw new HttpError(400, "bad_request", { field: "pickupAt", reason: "no_common_pickup_window" });
  }
  const results = [];
  for (const entry of bookings) {
    // كل طلب بسعره: المطابق للمتوقع يتأكد والباقي بانتظار موافقة المشروع.
    const outcome = await driverApprove(
      db,
      driverProfileId,
      entry.booking.id,
      { priceMinor: entry.priceMinor, pickupAt: input.pickupAt },
      now,
    );
    results.push({
      bookingId: entry.booking.id,
      bookingNo: entry.booking.bookingNo,
      confirmedDirectly: outcome.confirmedDirectly,
    });
  }
  return { results };
}

/* ─── D-06 الورقة ب: «اعتذر» (بلا تأكيد ثانٍ) ────────────────────────── */

export async function driverApologize(
  db: Db,
  driverProfileId: string,
  bookingId: string,
  reason: string,
  now: number,
): Promise<void> {
  const booking = await loadBooking(db, bookingId);
  if (booking.driverProfileId !== driverProfileId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_request" });
  }
  requireStatus(booking, ["awaiting_driver"]);
  const trimmed = reason.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason" });
  }
  /* أمر ما قبل الإطلاق 3.3 (SYS-71 + امتداده): الانتقال والسجل والإشعار
   * في عبارة واحدة مشروطة بالحالة — الاعتذار المتسابق مع الموافقة أو
   * الإلغاء لا يعبر أبدًا بقراءة قديمة. */
  await transitionBooking(
    db,
    bookingId,
    "driver_declined",
    {
      extraSets: "apology_reason = ?, driver_responded_at = ?",
      extraBinds: [trimmed, now],
      fromStatuses: ["awaiting_driver"],
      event: {
        actorKind: "driver",
        actorIdentityId: booking.driverIdentityId,
        eventType: "driver_apologized",
        axis: "status",
        detail: { reason: trimmed },
      },
      notification: {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_driver_declined",
        targetPath: `/v2/bookings/${bookingId}`,
        payload: { bookingNo: booking.bookingNo, reason: trimmed },
        idempotencyKey: `dv2_driver_apologized:${bookingId}`,
      },
    },
    now,
  );
}

/* ─── O-09/O-10: قرار صاحب المشروع على السعر ─────────────────────────── */

export async function ownerApprovePrice(
  db: Db,
  projectId: string,
  bookingId: string,
  now: number,
): Promise<void> {
  const booking = await loadBooking(db, bookingId);
  if (booking.projectId !== projectId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
  requireStatus(booking, ["awaiting_price_approval"]);
  /* أمر ما قبل الإطلاق 3.3 (SYS-71): موافقة السعر مع السجل والإشعار في
   * عبارة واحدة مشروطة بالحالة — الرفض المتسابق لا يعبر بعدها أبدًا. */
  await transitionBooking(
    db,
    bookingId,
    "confirmed",
    {
      extraSets: "price_decided_at = ?",
      extraBinds: [now],
      fromStatuses: ["awaiting_price_approval"],
      event: {
        actorKind: "owner",
        actorIdentityId: booking.requesterIdentityId,
        eventType: "price_approved",
        axis: "money",
        detail: {},
      },
      notification: {
        identityId: booking.driverIdentityId,
        type: "dv2_d_price_approved",
        targetPath: driverBookingTarget(bookingId),
        payload: {
          bookingNo: booking.bookingNo,
          priceMinor: booking.agreedFareMinor,
          pickupAt: booking.pickupAt,
        },
        idempotencyKey: `dv2_price_approved:${bookingId}`,
      },
    },
    now,
  );
}

/** O-11.1 «ارفض وألغِ الطلب» — ملغى، والزر بعدها «أرسل لسائق آخر». */
export async function ownerRejectPrice(
  db: Db,
  projectId: string,
  bookingId: string,
  now: number,
): Promise<void> {
  const booking = await loadBooking(db, bookingId);
  if (booking.projectId !== projectId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
  requireStatus(booking, ["awaiting_price_approval"]);
  /* أمر ما قبل الإطلاق 3.3 (SYS-71): رفض السعر مع السجل والإشعار في
   * عبارة واحدة مشروطة بالحالة — الموافقة المتسابقة لا تعبر بعدها أبدًا. */
  await transitionBooking(
    db,
    bookingId,
    "cancelled",
    {
      extraSets: "status_reason = 'price_rejected', price_decided_at = ?",
      extraBinds: [now],
      fromStatuses: ["awaiting_price_approval"],
      event: {
        actorKind: "owner",
        actorIdentityId: booking.requesterIdentityId,
        eventType: "price_rejected",
        axis: "money",
        detail: {},
      },
      notification: {
        identityId: booking.driverIdentityId,
        type: "dv2_d_price_rejected",
        targetPath: driverBookingTarget(bookingId),
        payload: { bookingNo: booking.bookingNo },
        idempotencyKey: `dv2_price_rejected:${bookingId}`,
      },
    },
    now,
  );
}

/* ─── G-09: الإلغاء بوضعيّه (قرار 11) ────────────────────────────────── */

/** قبل رد السائق: خطوة واحدة، بلا سبب (قرار 11) — والسائق بلا سبب أيضًا. */
export async function ownerCancelBeforeReply(
  db: Db,
  projectId: string,
  bookingId: string,
  now: number,
): Promise<void> {
  const booking = await loadBooking(db, bookingId);
  if (booking.projectId !== projectId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
  requireStatus(booking, ["awaiting_driver"]);
  /* أمر ما قبل الإطلاق 3.3 (SYS-71): الإلغاء قبل الرد مع السجل والإشعار
   * في عبارة واحدة مشروطة بالحالة — رد السائق المتسابق لا يعبر بعدها. */
  await transitionBooking(
    db,
    bookingId,
    "cancelled",
    {
      extraSets: "status_reason = 'owner_cancelled_before_reply'",
      extraBinds: [],
      fromStatuses: ["awaiting_driver"],
      event: {
        actorKind: "owner",
        actorIdentityId: booking.requesterIdentityId,
        eventType: "request_cancelled",
        axis: "status",
        detail: {},
      },
      notification: {
        identityId: booking.driverIdentityId,
        type: "dv2_d_request_cancelled_before_reply",
        targetPath: driverBookingTarget(bookingId),
        payload: { bookingNo: booking.bookingNo },
        idempotencyKey: `dv2_cancelled_before_reply:${bookingId}`,
      },
    },
    now,
  );
}

/** بعد رد السائق (مؤكد قبل الجلب): سبب إلزامي من قائمة 11.2 يصل للطرف الآخر
 * — و3ج: السبب مفتاح من القائمة المغلقة وإشارته تُحتسب حسب §11.2. */
export async function ownerCancelAfterConfirm(
  db: Db,
  projectId: string,
  bookingId: string,
  reasonKey: string,
  now: number,
): Promise<void> {
  const booking = await loadBooking(db, bookingId);
  if (booking.projectId !== projectId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_booking" });
  }
  requireStatus(booking, ["confirmed"]);
  const def = requireReasonKey(OWNER_CANCEL_REASONS, reasonKey, "reasonKey");
  /* أمر ما قبل الإطلاق 3.3 (SYS-71): إلغاء ما بعد التأكيد مع السجل
   * والإشعار في عبارة واحدة مشروطة بالحالة — إلغاءان متسابقان لا
   * يعبران معًا ولا يكرر السجل ولا الإشعار. */
  await transitionBooking(
    db,
    bookingId,
    "cancelled",
    {
      extraSets: "status_reason = 'owner_cancelled'",
      extraBinds: [],
      fromStatuses: ["confirmed"],
      event: {
        actorKind: "owner",
        actorIdentityId: booking.requesterIdentityId,
        eventType: "booking_cancelled",
        axis: "status",
        detail: { by: "owner", reasonKey },
      },
      notification: {
        identityId: booking.driverIdentityId,
        type: "dv2_d_booking_cancelled_after_reply",
        targetPath: driverBookingTarget(bookingId),
        payload: { bookingNo: booking.bookingNo, reasonKey },
        idempotencyKey: `dv2_cancelled_after_reply:${bookingId}`,
      },
    },
    now,
  );
  // 4أ/ر-ص7: إغلاق الحجز يسقط أي اقتراح مفتوح — سطر في السجل بلا إشعار
  // (idempotent بشرط status='open'؛ لا يصل هنا إلا إذا نجح الانتقال).
  await dropOpenProposal(db, bookingId, now);
  await applyReasonCountedOn(db, booking, def, "cancellation", reasonKey, now);
}

/* ─── ر-أ7/A-15: إيقاف حجز التوصيل للمشروع (O-16) ───────────────────── */

/** «أوقف حجز التوصيل»: الطلبات المفتوحة تُلغى بالسبب الثابت، والمؤكدة تبقى.
 * أ.7 (لوحة الإدارة): يعيد السبب المتحقق منه مع الأثر ليُكتب في السجل
 * الدائم (meta.reason) — استجابة الأثر للشاشة كما كانت تماماً. */
export async function suspendProjectDelivery(
  db: Db,
  adminIdentityId: string,
  projectId: string,
  reason: string,
  now: number,
): Promise<{ cancelledOpenRequests: number; reason: string }> {
  const trimmed = reason.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason" });
  }
  await db
    .prepare(
      "UPDATE network_project SET delivery_suspended_reason = ?, delivery_suspended_at = ?, updated_at = ? WHERE id = ?",
    )
    .bind(trimmed, now, now, projectId)
    .run();
  const openRequests = await db
    .prepare(
      "SELECT id, requester_identity_id, driver_profile_id, booking_no FROM delivery_booking " +
        "WHERE project_id = ? AND status IN ('awaiting_driver', 'awaiting_price_approval')",
    )
    .bind(projectId)
    .all<Record<string, unknown>>();
  for (const request of openRequests.results) {
    const bookingId = rowString(request, "id");
    /* M-19: معاملة واحدة لكل طلب (قفل الصف ثم إعادة فحص حالته) — إيقاف
     * المشروع الجماعي يتخطّى ما تغيّرت حالته (قبله السائق مثلاً) بلا
     * مسح أثر قبوله. */
    await withLockedBooking(db, bookingId, async (tx, locked) => {
      if (locked.status !== "awaiting_driver" && locked.status !== "awaiting_price_approval") {
        return; /* تغيّرت حالته — تخطَّ (M-19) */
      }
      const updated = await tx
        .prepare(
          "UPDATE delivery_booking SET status = 'cancelled', status_reason = 'project_delivery_suspended', " +
            "updated_at = ? WHERE id = ? AND status IN ('awaiting_driver', 'awaiting_price_approval')",
        )
        .bind(now, bookingId)
        .run();
      if (Number(updated.meta.changes ?? 0) === 0) return; /* تغيّرت أثناء التنفيذ — بلا أثر */
      await bookingEvent(
        tx,
        bookingId,
        "admin",
        adminIdentityId,
        "cancelled_by_project_suspension",
        "status",
        { reason: "project_delivery_suspended" },
        now,
      );
      await notifyDeliveryV2(
        tx,
        {
          identityId: rowString(request, "requester_identity_id"),
          type: "dv2_o_project_delivery_suspended",
          targetPath: "/v2/directory",
          payload: { bookingNo: rowNumber(request, "booking_no") },
          idempotencyKey: `dv2_proj_suspend:${bookingId}`,
        },
        now,
      );
      const driverIdentityRow = await tx
        .prepare("SELECT identity_id FROM driver_profile WHERE id = ?")
        .bind(rowString(request, "driver_profile_id"))
        .first<Record<string, unknown>>();
      if (driverIdentityRow !== null) {
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(driverIdentityRow, "identity_id"),
            type: "dv2_d_request_cancelled_before_reply",
            targetPath: driverBookingTarget(bookingId),
            payload: { bookingNo: rowNumber(request, "booking_no"), reason: "project_delivery_suspended" },
            idempotencyKey: `dv2_suspend_cancelled:${bookingId}`,
          },
          now,
        );
      }
    });
  }
  const ownerRow = await db
    .prepare("SELECT owner_identity_id FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (ownerRow !== null) {
    await notifyDeliveryV2(
      db,
      {
        identityId: rowString(ownerRow, "owner_identity_id"),
        type: "dv2_o_project_delivery_suspended",
        targetPath: "/v2/directory",
        payload: { reason: trimmed },
        idempotencyKey: `dv2_proj_suspend_owner:${projectId}:${now}`,
      },
      now,
    );
  }
  return { cancelledOpenRequests: openRequests.results.length, reason: trimmed };
}

/** «أعد حجز التوصيل» (ر-ص12/5): يختفي الشريط وتنفتح الحجوزات من جديد.
 * أ.14 قرار 3 (لوحة الإدارة — D-009): السبب إلزامي (3-300) كالإيقاف تماماً،
 * ويعود المتحقق منه ليُكتب في السجل الدائم (meta.reason). */
export async function restoreProjectDelivery(
  db: Db,
  adminIdentityId: string,
  projectId: string,
  reason: string,
  now: number,
): Promise<{ reason: string }> {
  const trimmed = reason.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  await db
    .prepare(
      "UPDATE network_project SET delivery_suspended_reason = NULL, delivery_suspended_at = NULL, updated_at = ? " +
        "WHERE id = ?",
    )
    .bind(now, projectId)
    .run();
  const ownerRow = await db
    .prepare("SELECT owner_identity_id FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (ownerRow !== null) {
    await notifyDeliveryV2(
      db,
      {
        identityId: rowString(ownerRow, "owner_identity_id"),
        type: "dv2_o_project_delivery_restored",
        targetPath: "/v2/directory",
        payload: {},
        idempotencyKey: `dv2_proj_restore:${projectId}:${now}`,
      },
      now,
    );
  }
  void adminIdentityId;
  return { reason: trimmed };
}
