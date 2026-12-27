/**
 * Delivery v2 proposals (خطة التسليم 4أ — المواصفة §6 G-08 «اقترح تغيير
 * السعر أو الموعد» مع قسم الاقتراح 2.2.6 ورحلة ر-ص7 وقرار 19 لأجرة
 * الإرجاع من D-10.4): اقتراح واحد مفتوح لكل حجز يبدأه أحد الطرفين من
 * «⋯» في مؤكد/مع السائق/تعذّر، ويردّ عليه الطرف الآخر من قسم الاقتراح
 * في البطاقة — «وافق» يطبّق فورًا وتُحسب المهل من جديد، و«ارفض» يبقي
 * الاتفاق الأول. استثناء أجرة الإرجاع (قرار 19): اقتراح من ورقة
 * «أرجعت الغرض» نفسها بعد إغلاق الحجز، يبقى مفتوحًا 48 ساعة بعد الإغلاق،
 * وقبوله يحدّث الأجرة المسجّلة. إغلاق الحجز يسقط كل اقتراح مفتوح (ر-ص7)
 * بسطر في السجل الدائم بلا إشعار (12.5).
 *
 * Postures (2أ/3أ/3ب/3ج/3د inheritance): الملكية فشل مغلق (المالك = صاحب
 * المشروع بfindOwnProject، والسائق = هوية ملف السائق)، وكل المهل تعاد
 * من أعمدة الحجز نفسها عند القبول — لا عمود «مهلة» منفصل أصلًا — وتُصفَّر
 * مزلات التذكيرات ذات الطلقة الواحدة ليعاد إطلاقها على الأوقات الجديدة.
 */
import { newId, rowNumber, rowString, withDbTransaction, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { randomToken } from "../../crypto.ts";
import { bookingEvent, requireArrivalWindow } from "./bookingDraft.ts";
import { loadExecutionBooking, withLockedBooking, type ExecutionBookingRow } from "./executionSheets.ts";
import { findOwnProject } from "./projects.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { notifyDeliveryV2, DELIVERY_V2_TARGETS, type DeliveryV2NotificationType } from "./notifications.ts";

/** الحالات التي يظهر فيها خيار «اقترح تغيير السعر أو الموعد» (G-08). */
export const PROPOSAL_ALLOWED_STATUSES = ["confirmed", "with_driver", "delivery_failed"] as const;

/** قرار 19: نافذة اقتراح أجرة الإرجاع بعد الإغلاق. */
export const RETURN_FARE_WINDOW_MS = 48 * 60 * 60 * 1000;

export type ProposalSide = "owner" | "driver";
export type ProposalKind = "price" | "schedule" | "price_schedule" | "return_fare";
export type ProposalStatus = "open" | "accepted" | "rejected" | "dropped";

export interface ProposalView {
  id: string;
  bookingId: string;
  fromSide: ProposalSide;
  kind: ProposalKind;
  proposedFareMinor: string | null;
  proposedArrivalStart: number | null;
  proposedArrivalEnd: number | null;
  proposedPickupAt: number | null;
  status: ProposalStatus;
  createdAt: number;
  expiresAt: number | null;
}

/** ما يراه كل طرف في قسم الاقتراح (2.2.6) — والقراءة موحدة للبقية. */
export async function getOpenProposal(db: Db, bookingId: string): Promise<ProposalView | null> {
  const row = await db
    .prepare(
      "SELECT id, booking_id, from_side, kind, proposed_fare_minor, proposed_arrival_start, proposed_arrival_end, " +
        "proposed_pickup_at, status, created_at, expires_at FROM delivery_proposal WHERE booking_id = ? AND status = 'open'",
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return {
    id: rowString(row, "id"),
    bookingId: rowString(row, "booking_id"),
    fromSide: rowString(row, "from_side") as ProposalSide,
    kind: rowString(row, "kind") as ProposalKind,
    proposedFareMinor:
      row.proposed_fare_minor === null || row.proposed_fare_minor === undefined
        ? null
        : rowString(row, "proposed_fare_minor"),
    proposedArrivalStart:
      row.proposed_arrival_start === null || row.proposed_arrival_start === undefined
        ? null
        : rowNumber(row, "proposed_arrival_start"),
    proposedArrivalEnd:
      row.proposed_arrival_end === null || row.proposed_arrival_end === undefined
        ? null
        : rowNumber(row, "proposed_arrival_end"),
    proposedPickupAt:
      row.proposed_pickup_at === null || row.proposed_pickup_at === undefined
        ? null
        : rowNumber(row, "proposed_pickup_at"),
    status: rowString(row, "status") as ProposalStatus,
    createdAt: rowNumber(row, "created_at"),
    expiresAt: row.expires_at === null || row.expires_at === undefined ? null : rowNumber(row, "expires_at"),
  };
}

interface ProposalInput {
  fareMinor?: string;
  arrivalStart?: number;
  arrivalEnd?: number;
  pickupAt?: number;
  returnFare?: boolean;
}

/** نص «التغيير» في إشعار §12.2/12.3: «اقترح {الطرف} تغيير {التغيير}.» */
function changeTextOf(kind: ProposalKind): string {
  return kind === "price" ? "السعر" : kind === "schedule" ? "الموعد" : "السعر والموعد";
}

function counterpartTarget(
  booking: ExecutionBookingRow,
  fromSide: ProposalSide,
): { identityId: string; type: DeliveryV2NotificationType } {
  return fromSide === "owner"
    ? { identityId: booking.driverIdentityId, type: "dv2_d_proposal_received" }
    : { identityId: booking.requesterIdentityId, type: "dv2_o_proposal_received" };
}

function answerTarget(
  booking: ExecutionBookingRow,
  fromSide: ProposalSide,
  accepted: boolean,
): { identityId: string; type: DeliveryV2NotificationType } {
  // §12.2/12.3: «رد {الطرف} على اقتراحك» يصل للمقترِح نفسه (O-10 لاقتراح
  // المشروع يجيب عليه السائق، وD-09 لاقتراح السائق يجيب عليه المشروع).
  const toOwner = fromSide === "owner";
  const prefix = toOwner ? "dv2_o_proposal_answered_" : "dv2_d_proposal_answered_";
  return {
    identityId: toOwner ? booking.requesterIdentityId : booking.driverIdentityId,
    type: `${prefix}${accepted ? "yes" : "no"}` as DeliveryV2NotificationType,
  };
}

/** G-08: يرسل أحد الطرفين الاقتراح (بالأجرة/الموعد/كليهما، أو نسخة أجرة
 *  الإرجاع قرار 19 من السائق بعد «أرجعت الغرض»). */
export async function createProposal(
  db: Db,
  callerIdentityId: string,
  bookingId: string,
  input: ProposalInput,
  now: number,
): Promise<ProposalView> {
  /* M-20 (أمر 26/12/2026): الاقتراح وسجله وإشعاره داخل معاملة واحدة — لا اقتراح بلا سجل ولا إشعار. */
  return withDbTransaction(db, async tx => {
    const settings = await readDeliveryV2Settings(tx);
    const booking = await loadExecutionBooking(tx, bookingId);

    // الملكية: صاحب المشروع أو سائق الحجز — لا أحد غيرهما.
    let fromSide: ProposalSide;
    if (callerIdentityId === booking.requesterIdentityId) {
      await findOwnProject(tx, callerIdentityId, booking.projectId);
      fromSide = "owner";
    } else if (callerIdentityId === booking.driverIdentityId) {
      fromSide = "driver";
    } else {
      throw new HttpError(403, "forbidden", { reason: "not_a_booking_party" });
    }

    const existing = await getOpenProposal(tx, bookingId);
    if (existing !== null) {
      throw new HttpError(409, "proposal_open", { reason: "one_open_proposal" });
    }

    let kind: ProposalKind;
    let proposedFareMinor: string | null = null;
    let proposedArrivalStart: number | null = null;
    let proposedArrivalEnd: number | null = null;
    let proposedPickupAt: number | null = null;
    let expiresAt: number | null = null;

    if (input.returnFare === true) {
      // قرار 19: السائق وحده، من الحجز المرجوع المغلق، داخل 48 ساعة من الإغلاق.
      if (fromSide !== "driver") {
        throw new HttpError(403, "forbidden", { reason: "return_fare_driver_only" });
      }
      if (booking.status !== "not_completed" || booking.notCompletedReason !== "returned") {
        throw new HttpError(409, "wrong_state", { reason: "return_fare_needs_returned" });
      }
      if (booking.closedAt === null) {
        throw new HttpError(409, "wrong_state", { reason: "booking_not_closed" });
      }
      if (now > booking.closedAt + RETURN_FARE_WINDOW_MS) {
        throw new HttpError(409, "window_closed", { reason: "return_fare_window_closed" });
      }
      if (typeof input.fareMinor !== "string" || input.fareMinor.length === 0) {
        throw new HttpError(400, "bad_request", { field: "fareMinor" });
      }
      const fare = Number(input.fareMinor);
      if (!Number.isInteger(fare) || fare <= 0 || fare > settings.maxFareMinor) {
        throw new HttpError(400, "bad_request", { field: "fareMinor" });
      }
      if (booking.agreedFareMinor !== null && Number(booking.agreedFareMinor) === fare) {
        // الورقة تُعبّأ بالأجرة الحالية ويغيّرها السائق — «اكتب سعراً غير الحالي».
        throw new HttpError(400, "bad_request", { field: "fareMinor", reason: "same_as_current" });
      }
      kind = "return_fare";
      proposedFareMinor = input.fareMinor;
      expiresAt = booking.closedAt + RETURN_FARE_WINDOW_MS;
    } else {
      if (!PROPOSAL_ALLOWED_STATUSES.includes(booking.status as (typeof PROPOSAL_ALLOWED_STATUSES)[number])) {
        throw new HttpError(409, "wrong_state", { reason: "proposal_states" });
      }
      const hasPrice = typeof input.fareMinor === "string" && input.fareMinor.length > 0;
      const hasSchedule =
        typeof input.arrivalStart === "number" &&
        typeof input.arrivalEnd === "number" &&
        input.arrivalEnd > input.arrivalStart;
      if (!hasPrice && !hasSchedule) {
        throw new HttpError(400, "bad_request", { field: "proposal", reason: "one_change_required" });
      }
      if (hasSchedule) {
        /* M-39 (أمر 26/12/2026): نافذة الوقت الموحدة هنا أيضاً — اقتراح موعد
         * بدايته ماضية أو نافذته أقل من ساعة أو جلبه بعد النهاية يُرفض
         * باسم الحقل (كان يقبل ثم تنهيه المهمة المجدولة بعد دقائق). */
        requireArrivalWindow({
          readyFrom: null,
          arrivalStart: input.arrivalStart as number,
          arrivalEnd: input.arrivalEnd as number,
          pickupAt: typeof input.pickupAt === "number" ? input.pickupAt : null,
          now,
        });
      }
      if (hasPrice) {
        const fare = Number(input.fareMinor);
        if (!Number.isInteger(fare) || fare <= 0 || fare > settings.maxFareMinor) {
          throw new HttpError(400, "bad_request", { field: "fareMinor" });
        }
        if (booking.agreedFareMinor !== null && Number(booking.agreedFareMinor) === fare) {
          throw new HttpError(400, "bad_request", { field: "fareMinor", reason: "same_as_current" });
        }
        proposedFareMinor = input.fareMinor as string;
      }
      if (hasSchedule) {
        proposedArrivalStart = input.arrivalStart as number;
        proposedArrivalEnd = input.arrivalEnd as number;
        if (typeof input.pickupAt === "number" && !Number.isNaN(input.pickupAt)) {
          // وقت الجلب للسائق وحده، وإن لم يستلم الغرض بعد (G-08 جدول الحقول).
          if (fromSide !== "driver" || booking.pickupRecordedAt !== null) {
            throw new HttpError(400, "bad_request", { field: "pickupAt", reason: "pickup_driver_only" });
          }
          if (input.pickupAt < booking.readyFrom || input.pickupAt > proposedArrivalEnd) {
            throw new HttpError(400, "bad_request", {
              field: "pickupAt",
              reason: "outside_ready_to_arrival",
            });
          }
          proposedPickupAt = input.pickupAt;
        }
      }
      kind = hasPrice && hasSchedule ? "price_schedule" : hasPrice ? "price" : "schedule";
    }

    const proposalId = newId("dprop", randomToken);
    await tx
      .prepare(
        "INSERT INTO delivery_proposal (id, booking_id, from_side, kind, proposed_fare_minor, proposed_arrival_start, " +
          "proposed_arrival_end, proposed_pickup_at, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)",
      )
      .bind(
        proposalId,
        bookingId,
        fromSide,
        kind,
        proposedFareMinor,
        proposedArrivalStart,
        proposedArrivalEnd,
        proposedPickupAt,
        now,
        expiresAt,
      )
      .run();

    await bookingEvent(
      tx,
      bookingId,
      fromSide,
      callerIdentityId,
      "proposal_sent",
      "change",
      { kind, proposedFareMinor, proposedArrivalStart, proposedArrivalEnd, proposedPickupAt },
      now,
    );
    // §12.2/12.3: «اقترح {الطرف} تغيير {التغيير}.» — للطرف الآخر حصرًا.
    const received = counterpartTarget(booking, fromSide);
    await notifyDeliveryV2(
      tx,
      {
        identityId: received.identityId,
        type: received.type,
        targetPath:
          fromSide === "owner" ? DELIVERY_V2_TARGETS.driverRequests : DELIVERY_V2_TARGETS.ownerBookings,
        payload: {
          bookingNo: booking.bookingNo,
          التغيير: changeTextOf(kind),
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_proposal_sent:${bookingId}`,
      },
      now,
    );

    const view = await getOpenProposal(tx, bookingId);
    return view as ProposalView;
  });
}

/** رد الطرف الآخر (2.2.6): «وافق» يطبّق فورًا وتُحسب المهل من جديد،
 *  و«ارفض» يبقي الاتفاق الأول. */
export async function answerProposal(
  db: Db,
  callerIdentityId: string,
  bookingId: string,
  decision: "accept" | "reject",
  now: number,
): Promise<{ kind: ProposalKind; fromSide: ProposalSide }> {
  /* M-19: القفل ثم الفحص ثم الكتابة — الرد متزامن مع تسليم/إلغاء/تعديل
   * الحجز: الأول يفوز والثاني يرى الحالة بعد القفل فيُرفض (الاقتراح
   * نفسه يُقرأ بعد القفل). */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    const proposal = await getOpenProposal(tx, bookingId);
    if (proposal === null) {
      /* M-37 (أمر 26/12/2026): لا اقتراح مفتوح وحجز أُغلق (أسقطه الإغلاق —
       * التسليم/الوصول/الانتقال للإدارة/الإلغاء كلها تسقط اليوم): رسالة
       * الحالة الصادقة أن الحجز أُغلق، لا أن الاقتراح «اختفى» بلا سبب. */
      if (!PROPOSAL_ALLOWED_STATUSES.includes(booking.status as (typeof PROPOSAL_ALLOWED_STATUSES)[number])) {
        throw new HttpError(409, "wrong_state", {
          reason: "proposal_states",
          status: booking.status,
          message: "لا يمكن الرد على الاقتراح — الحجز تغيّر (سُلِّم أو أُغلق). راجع حالته الآن.",
        });
      }
      /* SYS-72 (أمر ما قبل الإطلاق 3.3) تحت قفل M-19: ردٌّ سبق هذا الردّ —
       * الاقتراح مُجاب لا مفقود؛ 409 already_answered بلا أثر مكرر. */
      const answeredRow = await tx
        .prepare(
          "SELECT id FROM delivery_proposal WHERE booking_id = ? AND status != 'open' ORDER BY answered_at DESC NULLS LAST, created_at DESC LIMIT 1",
        )
        .bind(bookingId)
        .first<Record<string, unknown>>();
      if (answeredRow !== null) {
        throw new HttpError(409, "already_answered", {
          bookingId,
          proposalId: rowString(answeredRow, "id"),
        });
      }
      throw new HttpError(404, "not_found", { reason: "no_open_proposal" });
    }
    /* M-37: الرد على اقتراح سعر أو موعد مسموح فقط في الحالات المسموحة
     * (فُحص بعد قفل الحجز وقبل تغيير حالة الاقتراح)؛ اقتراح أجرة الإرجاع
     * يبقى على قاعدته ونافذته (قرار 19 — حجز مُغلق أصلاً). */
    if (
      proposal.kind !== "return_fare" &&
      !PROPOSAL_ALLOWED_STATUSES.includes(booking.status as (typeof PROPOSAL_ALLOWED_STATUSES)[number])
    ) {
      throw new HttpError(409, "wrong_state", {
        reason: "proposal_states",
        status: booking.status,
        message: "لا يمكن الرد على الاقتراح — الحجز تغيّر (سُلِّم أو أُغلق). راجع حالته الآن.",
      });
    }

    /* M-39 (أمر 26/12/2026): قبول اقتراح موعد مضى وقته → 409 والحجز لا
     * يتغير (كان يُقبل فيصير الحجز «لم يكتمل» بعد دقائق بالمهمة المجدولة). */
    if (
      decision === "accept" &&
      proposal.proposedArrivalStart !== null &&
      proposal.proposedArrivalStart <= now
    ) {
      throw new HttpError(409, "window_closed", {
        reason: "arrival_window_passed",
        message: "مضى وقت موعد الاقتراح — راجع الحجز وأعد الاقتراح بوقت قادم.",
      });
    }

    // الرد من الطرف المقابل حصرًا (المقترِح يرى «بانتظار الرد» بلا زرين).
    const expected = proposal.fromSide === "owner" ? booking.driverIdentityId : booking.requesterIdentityId;
    if (callerIdentityId !== expected) {
      throw new HttpError(403, "forbidden", { reason: "not_the_responder" });
    }
    if (proposal.kind === "return_fare" && proposal.expiresAt !== null && now > proposal.expiresAt) {
      throw new HttpError(409, "window_closed", { reason: "return_fare_window_closed" });
    }

    const accepted = decision === "accept";
    /* أمر ما قبل الإطلاق 3.3 (SYS-72): الرد محكوم بشرط الحالة المقروءة
     * (status='open') مع فحص changes — ردّان متوازيان على الاقتراح نفسه:
     * الأول يجيب والثاني 409 already_answered قبل أي أثر أو إعادة تطبيق. */
    const answerUpdate = await tx
      .prepare("UPDATE delivery_proposal SET status = ?, answered_at = ? WHERE id = ? AND status = 'open'")
      .bind(accepted ? "accepted" : "rejected", now, proposal.id)
      .run();
    if (Number(answerUpdate.meta?.changes ?? 0) !== 1) {
      throw new HttpError(409, "already_answered", { bookingId, proposalId: proposal.id });
    }

    if (accepted) {
      // التطبيق الفوري: السعر (وأجرة الإرجاع قرار 19 — «تتحدث الأجرة المسجّلة»)،
      // والموعد (نافذة الوصول ووقت الجلب) وكل المهل تُحسب من جديد من الأعمدة
      // نفسها، وتُصفَّر مزلات التذكيرات ذات الطلقة الواحدة ليعاد إطلاقها.
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (proposal.proposedFareMinor !== null) {
        sets.push("agreed_fare_minor = ?");
        binds.push(proposal.proposedFareMinor);
      }
      if (proposal.proposedArrivalStart !== null && proposal.proposedArrivalEnd !== null) {
        sets.push("arrival_start = ?", "arrival_end = ?");
        binds.push(proposal.proposedArrivalStart, proposal.proposedArrivalEnd);
        if (proposal.proposedPickupAt !== null) {
          sets.push("pickup_at = ?");
          binds.push(proposal.proposedPickupAt);
        }
        sets.push(
          "auto_close_reminded_at = NULL",
          "pickup_reminded_at = NULL",
          "delivery_day_reminded_at = NULL",
        );
      }
      sets.push("updated_at = ?");
      binds.push(now, bookingId);
      await tx
        .prepare(`UPDATE delivery_booking SET ${sets.join(", ")} WHERE id = ?`)
        .bind(...binds)
        .run();
    }

    await bookingEvent(
      tx,
      bookingId,
      proposal.fromSide === "owner" ? "driver" : "owner",
      callerIdentityId,
      accepted ? "proposal_accepted" : "proposal_rejected",
      "change",
      { kind: proposal.kind, proposedFareMinor: proposal.proposedFareMinor },
      now,
    );
    const answered = answerTarget(booking, proposal.fromSide, accepted);
    await notifyDeliveryV2(
      tx,
      {
        identityId: answered.identityId,
        type: answered.type,
        targetPath:
          proposal.fromSide === "owner"
            ? DELIVERY_V2_TARGETS.ownerBookings
            : DELIVERY_V2_TARGETS.driverRequests,
        payload: {
          bookingNo: booking.bookingNo,
          driver: booking.driverName,
          project: booking.projectName,
        },
        idempotencyKey: `dv2_proposal_answered:${proposal.id}`,
      },
      now,
    );
    return { kind: proposal.kind, fromSide: proposal.fromSide };
  });
}

/** ر-ص7: «إن أُغلق الحجز يسقط المفتوح» — سطر في السجل بلا إشعار (12.5).
 *  تُستدعى من كل مسار إغلاق بعد تحديث الحالة (idempotent بشرط status='open'). */
export async function dropOpenProposal(db: Db, bookingId: string, now: number): Promise<boolean> {
  const rows = await db
    .prepare(
      "UPDATE delivery_proposal SET status = 'dropped', answered_at = ? WHERE booking_id = ? AND status = 'open' " +
        "AND kind != 'return_fare' RETURNING from_side",
    )
    .bind(now, bookingId)
    .all<Record<string, unknown>>();
  for (const row of rows.results) {
    await bookingEvent(
      db,
      bookingId,
      "system",
      null,
      "proposal_dropped",
      "change",
      { fromSide: rowString(row, "from_side"), cause: "booking_closed" },
      now,
    );
  }
  return rows.results.length > 0;
}

/** قرار 19: سقوط اقتراح أجرة الإرجاع بانتهاء نافذة الـ48 ساعة بعد الإغلاق
 *  (يعمل على نبضة المهمة المجدولة). سقوط واحد بمعاملة واحدة، والفشل
 *  يُسجّل باسم الخطأ ورقم الحجز ويُحتسب في ملخص الدورة (M-43 — أمر
 *  27/12/2026: الـcatch الصمتي يُزال). */
export async function expireReturnFareProposals(
  db: Db,
  now: number,
): Promise<{ dropped: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT p.id, p.booking_id, b.booking_no FROM delivery_proposal p JOIN delivery_booking b ON b.id = p.booking_id WHERE p.status = 'open' AND p.kind = 'return_fare' AND p.expires_at IS NOT NULL AND p.expires_at < ?",
    )
    .bind(now)
    .all<Record<string, unknown>>();
  let dropped = 0;
  let failed = 0;
  for (const row of rows.results) {
    /* M-20+M-43: السقوط وسطر سجله في معاملة لكل اقتراح — فشل واحد لا يوقف
     * الباقين ويُكمل الصف. */
    try {
      await withDbTransaction(db, async tx => {
        await tx
          .prepare(
            "UPDATE delivery_proposal SET status = 'dropped', answered_at = ? WHERE id = ? AND status = 'open'",
          )
          .bind(now, rowString(row, "id"))
          .run();
        await bookingEvent(
          tx,
          rowString(row, "booking_id"),
          "system",
          null,
          "proposal_expired",
          "change",
          { kind: "return_fare" },
          now,
        );
      });
      dropped += 1;
    } catch (error) {
      /* M-43: العزل المرئي — فشل اقتراح واحد لا يوقف البقية، ويُسجل باسم
       * الخطأ ورقم الحجز ويُحتسب في عدد الفاشل في ملخص الدورة. */
      const errorName = error instanceof Error ? error.name : typeof error;
      console.error(
        `delivery rule expire_return_fare_proposals failed booking_no=${rowNumber(row, "booking_no")} name=${errorName}`,
      );
      failed += 1;
    }
  }
  return { dropped, failed };
}
