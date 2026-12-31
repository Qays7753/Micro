/**
 * Delivery v2 administration cases (delivery plan part 3ج — التنفيذ
 * والإغلاق والمال؛ spec §10 A-01 كامل/A-08/A-09/A-10 (no-show half)/A-15
 * (الإشارات والسجل أقسام)/A-16, and ر-أ3/ر-أ4/ر-أ5): the administration
 * queue over `delivery_admin_case`, the case detail with BOTH parties and
 * the booking's money, the close-a-booking sheet («على من يُحتسب»
 * admin-only + a note that reaches both sides), the no-show objection
 * decision (قرار 18 «ثبّت/ألغِ»), the report closing note (internal), the
 * notify sheet (A-16), and the queue counts A-01's rows read.
 *
 * Binding rules this module keeps:
 *  - «الإدارة تقرر، ولا شيء تلقائي في المحاسبة على الطرفين»: every admin
 *    decision writes flags/notes only — no money is moved, no fare changes.
 *  - «على من يُحتسب؟» تراه الإدارة في كل مكان، ولا يراه غيرها (§11): the
 *    countedOn value leaves this module ONLY inside the admin read models
 *    and the case rows; owner/driver views never carry it.
 *  - «كل قرار يصل إلى طرف آخر فيه نص إلزامي» (§10): the close decision
 *    note is mandatory and rides the notification + the case + the booking
 *    trail; the report's closing note is internal by contrast (A-09).
 *  - «إن احتُسب على السائق، يمكن لصاحب المشروع تقييمه» (A-09 ورقة
 *    الإغلاق): counted_on='driver' مع نتيجة «مكتمل» يفتح نافذة التقييم.
 */

import { newId, rowNumber, rowString, type Db, withDbTransaction } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { driverBookingTarget, notifyDeliveryV2 } from "./notifications.ts";
import { driverEvent } from "./driverValidation.ts";
import { loadExecutionBooking, withLockedBooking } from "./executionSheets.ts";
import { codNetMinor } from "./executionMoney.ts";
import { dropOpenProposal } from "./proposals.ts";
import {
  HOUR_MS,
  OPEN_POST_CONFIRM_STATUSES,
  RATING_WINDOW_HOURS,
  recordFlag,
  resolveOpenControlCases,
  type AdminCaseKind,
} from "./executionRules.ts";

/* ─── A-01: صفوف المهام من حالة الإدارة (عدد + أقدم عنصر) ─────────────── */

export interface AdminCaseQueueSummary {
  withAdminCases: number;
  objections: number;
  ratingObjections: number;
  reports: number;
  routeRequests: number;
  oldestCaseAt: number | null;
}

export async function adminCaseQueueSummary(db: Db): Promise<AdminCaseQueueSummary> {
  const control = await db
    .prepare(
      "SELECT COUNT(*) AS n, MIN(opened_at) AS oldest FROM delivery_admin_case WHERE resolved_at IS NULL " +
        "AND kind IN ('problem', 'not_arrived', 'stuck')",
    )
    .first<Record<string, unknown>>();
  const objections = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_admin_case WHERE resolved_at IS NULL AND kind = 'no_show_objection'",
    )
    .first<Record<string, unknown>>();
  const ratingObjections = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_admin_case WHERE resolved_at IS NULL AND kind = 'rating_objection'",
    )
    .first<Record<string, unknown>>();
  const reports = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_admin_case WHERE resolved_at IS NULL AND kind = 'report'")
    .first<Record<string, unknown>>();
  const routes = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_route_request WHERE created_at > ?")
    .bind(Date.now() - 30 * 24 * HOUR_MS)
    .first<Record<string, unknown>>();
  const num = (row: Record<string, unknown> | null): number =>
    row === null || row.n === null || row.n === undefined ? 0 : Number(row.n);
  return {
    withAdminCases: num(control),
    objections: num(objections),
    ratingObjections: num(ratingObjections),
    reports: num(reports),
    routeRequests: num(routes),
    oldestCaseAt:
      control === null || control.oldest === null || control.oldest === undefined
        ? null
        : Number(control.oldest),
  };
}

/* ─── A-08: لدى الإدارة (قائمة الحالات المفتوحة) ──────────────────────── */

export interface AdminCaseRow {
  caseId: string;
  bookingId: string;
  bookingNo: number;
  bookingStatus: string;
  kind: AdminCaseKind;
  reporterSide: string;
  reason: string | null;
  note: string | null;
  openedAt: number;
  projectName: string;
  driverProfileId: string;
  driverNo: number | null;
  driverName: string | null;
}

export type AdminCaseFilter =
  "all" | "problem" | "not_arrived" | "stuck" | "no_show_objection" | "report" | "rating_objection";

export async function listAdminCases(db: Db, filter: AdminCaseFilter): Promise<AdminCaseRow[]> {
  const kindFilter = filter === "all" ? null : filter;
  const rows = await db
    .prepare(
      "SELECT c.id, c.booking_id, c.kind, c.reporter_side, c.reason, c.note, c.opened_at, b.booking_no, b.status AS booking_status, " +
        "p.name AS project_name, d.id AS driver_profile_id, d.driver_no, d.v2_last_submitted_json AS driver_json " +
        "FROM delivery_admin_case c JOIN delivery_booking b ON b.id = c.booking_id " +
        "JOIN network_project p ON p.id = b.project_id JOIN driver_profile d ON d.id = b.driver_profile_id " +
        `WHERE c.resolved_at IS NULL ${kindFilter === null ? "" : "AND c.kind = ? "}ORDER BY c.opened_at ASC`,
    )
    .bind(...(kindFilter === null ? [] : [kindFilter]))
    .all<Record<string, unknown>>();
  return rows.results.map(row => {
    let driverName: string | null = null;
    try {
      const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
        s1?: { displayName?: string } | null;
      } | null;
      driverName = snapshot?.s1?.displayName ?? null;
    } catch {
      driverName = null;
    }
    return {
      caseId: rowString(row, "id"),
      bookingId: rowString(row, "booking_id"),
      bookingNo: rowNumber(row, "booking_no"),
      bookingStatus: rowString(row, "booking_status"),
      kind: rowString(row, "kind") as AdminCaseKind,
      reporterSide: rowString(row, "reporter_side"),
      reason: row.reason === null || row.reason === undefined ? null : String(row.reason),
      note: row.note === null || row.note === undefined ? null : String(row.note),
      openedAt: rowNumber(row, "opened_at"),
      projectName: rowString(row, "project_name"),
      driverProfileId: rowString(row, "driver_profile_id"),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      driverName,
    };
  });
}

/* ─── A-09: حجز لدى الإدارة (الحالة بطرفيها ومالها وسجلها) ─────────────── */

export interface AdminCaseDetail {
  caseRow: AdminCaseRow & {
    resolvedAt: number | null;
    resolutionNote: string | null;
    countedOn: string | null;
  };
  booking: {
    id: string;
    projectId: string;
    bookingNo: number;
    status: string;
    needType: string;
    fullDay: boolean;
    agreedFareMinor: string | null;
    offeredFareMinor: string | null;
    codAmountMinor: string | null;
    codReceivedMinor: string | null;
    codNotReceivedReason: string | null;
    codRecordedBy: string | null;
    codHandedAt: number | null;
    codConfirmedAt: number | null;
    codFareMode: "owner_pays" | "driver_deducts" | null;
    netMinor: string | null;
    notCompletedReason: string | null;
    adminNote: string | null;
    readyFrom: number;
    arrivalStart: number;
    arrivalEnd: number;
    pickupAt: number | null;
    payloadJson: string;
  };
  owner: { identityId: string; name: string | null; phone: string | null };
  driver: {
    identityId: string;
    profileId: string;
    driverNo: number | null;
    name: string | null;
    phone: string | null;
    flags30d: number;
    bookings30d: number;
  };
  /** 4أ/A-10: بيانات اعتراض التقييم حين نوع الحالة rating_objection حصرًا. */
  ratingObjection: {
    stars: number;
    reasonKey: string | null;
    createdAt: number;
    objectionAt: number | null;
    objectionResolvedAt: number | null;
    objectionRemoved: boolean | null;
    objectionNote: string | null;
  } | null;
}

export async function getAdminCase(db: Db, caseId: string): Promise<AdminCaseDetail> {
  const row = await db
    .prepare(
      "SELECT c.*, b.booking_no, b.status AS booking_status, p.name AS project_name, " +
        "d.id AS driver_profile_id, d.driver_no, d.v2_last_submitted_json AS driver_json, d.identity_id AS driver_identity_id " +
        "FROM delivery_admin_case c JOIN delivery_booking b ON b.id = c.booking_id " +
        "JOIN network_project p ON p.id = b.project_id JOIN driver_profile d ON d.id = b.driver_profile_id WHERE c.id = ?",
    )
    .bind(caseId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "case_not_found" });
  const bookingId = rowString(row, "booking_id");
  const booking = await loadExecutionBooking(db, bookingId);
  let driverName: string | null = null;
  let driverPhone: string | null = null;
  try {
    const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
      s1?: { displayName?: string; phone?: string } | null;
    } | null;
    driverName = snapshot?.s1?.displayName ?? null;
    driverPhone = snapshot?.s1?.phone ?? null;
  } catch {
    driverName = null;
  }
  const since = Date.now() - 30 * 24 * HOUR_MS;
  const flags = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_flag WHERE side = 'driver' AND driver_profile_id = ? AND created_at > ?",
    )
    .bind(rowString(row, "driver_profile_id"), since)
    .first<Record<string, unknown>>();
  const bookings30 = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND created_at > ?")
    .bind(rowString(row, "driver_profile_id"), since)
    .first<Record<string, unknown>>();
  const ownerProfile = await db
    .prepare("SELECT owner_display_name, owner_phone FROM delivery_project_profile WHERE project_id = ?")
    .bind(booking.projectId)
    .first<Record<string, unknown>>();
  const payloadRow = await db
    .prepare("SELECT payload_json, admin_note FROM delivery_booking WHERE id = ?")
    .bind(bookingId)
    .first<Record<string, unknown>>();
  const netMinor =
    booking.codReceivedMinor !== null && booking.agreedFareMinor !== null && booking.codFareMode !== null
      ? codNetMinor(booking.codReceivedMinor, booking.codFareMode, booking.agreedFareMinor)
      : null;
  let ratingObjection: AdminCaseDetail["ratingObjection"] = null;
  if (rowString(row, "kind") === "rating_objection") {
    const rating = await db
      .prepare(
        "SELECT stars, reason_key, created_at, objection_at, objection_resolved_at, objection_removed, objection_note " +
          "FROM delivery_rating WHERE booking_id = ?",
      )
      .bind(bookingId)
      .first<Record<string, unknown>>();
    if (rating !== null) {
      ratingObjection = {
        stars: rowNumber(rating, "stars"),
        reasonKey:
          rating.reason_key === null || rating.reason_key === undefined ? null : String(rating.reason_key),
        createdAt: rowNumber(rating, "created_at"),
        objectionAt:
          rating.objection_at === null || rating.objection_at === undefined
            ? null
            : rowNumber(rating, "objection_at"),
        objectionResolvedAt:
          rating.objection_resolved_at === null || rating.objection_resolved_at === undefined
            ? null
            : rowNumber(rating, "objection_resolved_at"),
        objectionRemoved:
          rating.objection_removed === null || rating.objection_removed === undefined
            ? null
            : Number(rating.objection_removed) === 1,
        objectionNote:
          rating.objection_note === null || rating.objection_note === undefined
            ? null
            : String(rating.objection_note),
      };
    }
  }
  return {
    caseRow: {
      caseId: rowString(row, "id"),
      bookingId,
      bookingNo: rowNumber(row, "booking_no"),
      bookingStatus: rowString(row, "booking_status"),
      kind: rowString(row, "kind") as AdminCaseKind,
      reporterSide: rowString(row, "reporter_side"),
      reason: row.reason === null || row.reason === undefined ? null : String(row.reason),
      note: row.note === null || row.note === undefined ? null : String(row.note),
      openedAt: rowNumber(row, "opened_at"),
      resolvedAt:
        row.resolved_at === null || row.resolved_at === undefined ? null : rowNumber(row, "resolved_at"),
      resolutionNote:
        row.resolution_note === null || row.resolution_note === undefined
          ? null
          : String(row.resolution_note),
      countedOn: row.counted_on === null || row.counted_on === undefined ? null : String(row.counted_on),
      projectName: rowString(row, "project_name"),
      driverProfileId: rowString(row, "driver_profile_id"),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      driverName,
    },
    booking: {
      id: booking.id,
      projectId: booking.projectId,
      bookingNo: booking.bookingNo,
      status: booking.status,
      needType: booking.needType,
      fullDay: booking.fullDay,
      agreedFareMinor: booking.agreedFareMinor,
      offeredFareMinor: booking.offeredFareMinor,
      codAmountMinor: booking.codAmountMinor,
      codReceivedMinor: booking.codReceivedMinor,
      codNotReceivedReason: booking.codNotReceivedReason,
      codRecordedBy: booking.codRecordedBy,
      /* أمر تصحيحات الإدارة 31/12/2026 (إ1): من يدفع الأجرة — حقل قراءة من
       * الصف نفسه ليقرأه المدير بجانب المبالغ (بلا معادلة). */
      codFareMode: booking.codFareMode,
      codHandedAt: booking.codHandedAt,
      codConfirmedAt: booking.codConfirmedAt,
      netMinor,
      notCompletedReason: booking.notCompletedReason,
      adminNote:
        payloadRow === null || payloadRow.admin_note === null || payloadRow.admin_note === undefined
          ? null
          : String(payloadRow.admin_note),
      readyFrom: booking.readyFrom,
      arrivalStart: booking.arrivalStart,
      arrivalEnd: booking.arrivalEnd,
      pickupAt: booking.pickupAt,
      payloadJson: payloadRow === null ? "{}" : String(payloadRow.payload_json ?? "{}"),
    },
    owner: {
      identityId: booking.requesterIdentityId,
      name:
        ownerProfile === null ||
        ownerProfile.owner_display_name === null ||
        ownerProfile.owner_display_name === undefined
          ? null
          : String(ownerProfile.owner_display_name),
      phone:
        ownerProfile === null || ownerProfile.owner_phone === undefined
          ? null
          : String(ownerProfile.owner_phone ?? null),
    },
    driver: {
      identityId: rowString(row, "driver_identity_id"),
      profileId: rowString(row, "driver_profile_id"),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      name: driverName,
      phone: driverPhone,
      flags30d: flags === null || flags.n === null || flags.n === undefined ? 0 : Number(flags.n),
      bookings30d:
        bookings30 === null || bookings30.n === null || bookings30.n === undefined ? 0 : Number(bookings30.n),
    },
    ratingObjection,
  };
}

/* ─── ورقة «أغلق الحجز» (A-09) ────────────────────────────────────────── */

export interface AdminCloseInput {
  result: "completed" | "not_completed";
  countedOn: "driver" | "project" | "none";
  note: string;
}

export async function adminCloseBooking(
  db: Db,
  adminIdentityId: string,
  bookingId: string,
  input: AdminCloseInput,
  now: number,
): Promise<{ resolvedCases: number; note: string }> {
  /* M-19: القفل ثم الفحص ثم الكتابة — إغلاق الإدارة متزامن مع فعل طرف:
   * الأول يفوز والثاني 409. شرط الحالة داخل UPDATE أيضاً (المجموع نفسه
   * OPEN_POST_CONFIRM_STATUSES الذي يفحصه الكود اليوم). */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    if (!OPEN_POST_CONFIRM_STATUSES.includes(booking.status)) {
      throw new HttpError(409, "wrong_status", { status: booking.status });
    }
    const note = input.note.trim();
    if (note.length < 3 || note.length > 300) {
      throw new HttpError(400, "bad_request", { field: "note" });
    }
    const openRating = input.result === "completed" ? now + RATING_WINDOW_HOURS * HOUR_MS : null;
    const result = await tx
      .prepare(
        `UPDATE delivery_booking SET status = ?, closed_kind = 'admin', closed_at = ?, admin_counted_on = ?, ` +
          `admin_note = ?, rating_window_until = COALESCE(?, rating_window_until), updated_at = ? WHERE id = ? ` +
          `AND status IN (${OPEN_POST_CONFIRM_STATUSES.map(() => "?").join(", ")})`,
      )
      .bind(
        input.result,
        now,
        input.countedOn,
        note,
        openRating,
        now,
        bookingId,
        ...OPEN_POST_CONFIRM_STATUSES,
      )
      .run();
    if (Number(result.meta.changes ?? 0) === 0)
      throw new HttpError(409, "wrong_status", { status: booking.status });
    // 4أ/ر-ص7: إغلاق الإدارة للحجز يسقط أي اقتراح مفتوح — سطر بلا إشعار.
    await dropOpenProposal(tx, bookingId, now);
    if (input.result === "not_completed") {
      await tx
        .prepare("UPDATE delivery_booking SET not_completed_reason = 'admin_decision' WHERE id = ?")
        .bind(bookingId)
        .run();
    }
    await bookingEvent(
      tx,
      bookingId,
      "admin",
      adminIdentityId,
      "admin_closed_booking",
      "admin",
      { result: input.result, countedOn: input.countedOn, note },
      now,
    );
    if (input.countedOn === "driver") {
      await recordFlag(
        tx,
        "driver",
        { driverProfileId: booking.driverProfileId, projectId: null },
        bookingId,
        "admin_decision",
        null,
        now,
      );
    } else if (input.countedOn === "project") {
      await recordFlag(
        tx,
        "project",
        { driverProfileId: null, projectId: booking.projectId },
        bookingId,
        "admin_decision",
        null,
        now,
      );
    }
    const resolvedCases = await resolveOpenControlCases(
      tx,
      bookingId,
      adminIdentityId,
      note,
      input.countedOn,
      now,
    );
    const parties = [
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_admin_decision" as const,
        path: `/v2/bookings/${bookingId}`,
      },
      {
        identityId: booking.driverIdentityId,
        type: "dv2_d_admin_decision" as const,
        path: driverBookingTarget(bookingId),
      },
    ];
    for (const party of parties) {
      await notifyDeliveryV2(
        tx,
        {
          identityId: party.identityId,
          type: party.type,
          targetPath: party.path,
          payload: {
            bookingNo: booking.bookingNo,
            note,
            driver: booking.driverName,
            project: booking.projectName,
          },
          idempotencyKey: `dv2_admin_close:${party.type}:${bookingId}`,
        },
        now,
      );
    }
    /* أ.7 (لوحة الإدارة): الملاحظة المتحقق منها تعود مع الأثر ليُكتب في
     * السجل الدائم (meta.reason) — استجابة المسار كما كانت تماماً. */
    return { resolvedCases, note };
  });
}

/* ─── A-10 (نصف «لم يحضر»): ثبّت / ألغِ (قرار 18) ─────────────────────── */

export async function adminResolveNoShowObjection(
  db: Db,
  adminIdentityId: string,
  caseId: string,
  decision: "uphold" | "cancel",
  note: string,
  now: number,
): Promise<{ note: string }> {
  const caseRow = await db
    .prepare(
      "SELECT id, booking_id FROM delivery_admin_case WHERE id = ? AND kind = 'no_show_objection' AND resolved_at IS NULL",
    )
    .bind(caseId)
    .first<Record<string, unknown>>();
  if (caseRow === null) throw new HttpError(404, "not_found", { reason: "case_not_found" });
  const bookingId = rowString(caseRow, "booking_id");
  /* M-19: القفل ثم الفحص ثم الكتابة — قرار الإدارة على الاعتراض متزامن مع
   * استلام السائق بعد «لم يحضر» (ر-ص4): الأول يفوز والثاني يرى الحالة
   * بعد القفل. فحص الحالة اليوم هو فحص القضية (resolved_at) وهو داخل
   * المعاملة كما هو. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    const trimmed = note.trim();
    if (trimmed.length < 3 || trimmed.length > 300) {
      throw new HttpError(400, "bad_request", { field: "note" });
    }
    if (decision === "uphold") {
      // «ثبّت "لم يحضر"»: يُحتسب على السائق، ويُفتح التقييم.
      await tx
        .prepare(
          "UPDATE delivery_booking SET no_show_settled_at = ?, not_completed_reason = 'admin_decision', admin_counted_on = 'driver', " +
            "admin_note = ?, rating_window_until = ?, updated_at = ? WHERE id = ?",
        )
        .bind(now, trimmed, now + RATING_WINDOW_HOURS * HOUR_MS, now, bookingId)
        .run();
      await recordFlag(
        tx,
        "driver",
        { driverProfileId: booking.driverProfileId, projectId: null },
        bookingId,
        "no_show",
        null,
        now,
      );
    } else {
      // «ألغِ "لم يحضر"»: لا يُحتسب على أحد، ويبقى الحجز «لم يكتمل» بلا إشارة.
      await tx
        .prepare(
          "UPDATE delivery_booking SET not_completed_reason = 'admin_decision', admin_counted_on = 'none', admin_note = ?, updated_at = ? WHERE id = ?",
        )
        .bind(trimmed, now, bookingId)
        .run();
    }
    await tx
      .prepare(
        "UPDATE delivery_admin_case SET resolved_at = ?, resolved_by_identity_id = ?, resolution_note = ?, counted_on = ? WHERE id = ? AND resolved_at IS NULL",
      )
      .bind(now, adminIdentityId, trimmed, decision === "uphold" ? "driver" : "none", caseId)
      .run();
    await bookingEvent(
      tx,
      bookingId,
      "admin",
      adminIdentityId,
      "admin_no_show_decision",
      "no_show",
      { decision, note: trimmed },
      now,
    );
    const parties = [
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_admin_decision" as const,
        path: `/v2/bookings/${bookingId}`,
      },
      {
        identityId: booking.driverIdentityId,
        type: "dv2_d_admin_decision" as const,
        path: driverBookingTarget(bookingId),
      },
    ];
    for (const party of parties) {
      await notifyDeliveryV2(
        tx,
        {
          identityId: party.identityId,
          type: party.type,
          targetPath: party.path,
          payload: { bookingNo: booking.bookingNo, note: trimmed },
          idempotencyKey: `dv2_no_show_decision:${party.type}:${bookingId}`,
        },
        now,
      );
    }
    return { note: trimmed };
  });
}

/* ─── A-10 (4أ): قرار الإدارة على اعتراض التقييم — قرار 15 ────────────── */

export async function adminDecideRatingObjection(
  db: Db,
  adminIdentityId: string,
  caseId: string,
  decision: "remove" | "keep",
  note: string,
  now: number,
): Promise<{ bookingNo: number; removed: boolean; note: string }> {
  /* M-20 (أمر 26/12/2026): قرار الإدارة على اعتراض التقييم — القضية والتقييم والسجل والإشعاران داخل معاملة واحدة. */
  return withDbTransaction(db, async tx => {
    const caseRow = await tx
      .prepare(
        "SELECT id, booking_id FROM delivery_admin_case WHERE id = ? AND kind = 'rating_objection' AND resolved_at IS NULL",
      )
      .bind(caseId)
      .first<Record<string, unknown>>();
    if (caseRow === null) throw new HttpError(404, "not_found", { reason: "case_not_found" });
    const bookingId = rowString(caseRow, "booking_id");
    const booking = await loadExecutionBooking(tx, bookingId);
    const trimmed = note.trim();
    // «ملاحظة للطرفين» إلزامية (A-10) — تصل الطرفين في الإشعار (§12.2/12.3).
    if (trimmed.length < 3 || trimmed.length > 300) {
      throw new HttpError(400, "bad_request", { field: "note" });
    }
    const ratingRow = await tx
      .prepare(
        "SELECT stars FROM delivery_rating WHERE booking_id = ? AND objection_at IS NOT NULL AND objection_resolved_at IS NULL",
      )
      .bind(bookingId)
      .first<Record<string, unknown>>();
    if (ratingRow === null) {
      throw new HttpError(409, "wrong_state", { reason: "objection_already_resolved" });
    }
    const removed = decision === "remove";
    await tx
      .prepare(
        "UPDATE delivery_rating SET objection_resolved_at = ?, objection_removed = ?, objection_note = ? " +
          "WHERE booking_id = ? AND objection_resolved_at IS NULL",
      )
      // postgres.js: عمود BOOLEAN لا يقبل ربط الرقم (الرقم 1 يُكتب false بصمت
      // — أثبته تحقيق 08/12/2026)؛ القيمة المنطقية الحرفية هي الصحيحة،
      // والقراءة في rating.ts/adminCases.ts/driverAdminDrivers.ts تتوقع true.
      .bind(now, removed, trimmed, bookingId)
      .run();
    await tx
      .prepare(
        "UPDATE delivery_admin_case SET resolved_at = ?, resolved_by_identity_id = ?, resolution_note = ?, counted_on = 'none' WHERE id = ? AND resolved_at IS NULL",
      )
      .bind(now, adminIdentityId, trimmed, caseId)
      .run();
    await bookingEvent(
      tx,
      bookingId,
      "admin",
      adminIdentityId,
      "admin_rating_objection_decided",
      "rating",
      { decision, note: trimmed, stars: rowNumber(ratingRow, "stars") },
      now,
    );
    // §12.2/12.3: «قرار الإدارة على الحجز مع {الطرف}: {الملاحظة}» — للطرفين.
    const parties = [
      {
        identityId: booking.requesterIdentityId,
        type: "dv2_o_admin_decision" as const,
        path: `/v2/bookings/${bookingId}`,
      },
      {
        identityId: booking.driverIdentityId,
        type: "dv2_d_admin_decision" as const,
        path: driverBookingTarget(bookingId),
      },
    ];
    for (const party of parties) {
      await notifyDeliveryV2(
        tx,
        {
          identityId: party.identityId,
          type: party.type,
          targetPath: party.path,
          payload: {
            bookingNo: booking.bookingNo,
            note: trimmed,
            driver: booking.driverName,
            project: booking.projectName,
          },
          idempotencyKey: `dv2_rating_decision:${party.type}:${bookingId}`,
        },
        now,
      );
    }
    /* أ.7: الملاحظة المتحقق منها تعود للسجل الدائم؛ الاستجابة تفككها. */
    return { bookingNo: booking.bookingNo, removed, note: trimmed };
  });
}

/* ─── ورقة «أغلق البلاغ» (داخلية — لا تصل أحداً) ──────────────────────── */

export async function adminCloseReport(
  db: Db,
  adminIdentityId: string,
  caseId: string,
  note: string,
  now: number,
): Promise<{ note: string }> {
  const caseRow = await db
    .prepare("SELECT id, booking_id, kind FROM delivery_admin_case WHERE id = ? AND resolved_at IS NULL")
    .bind(caseId)
    .first<Record<string, unknown>>();
  if (caseRow === null) throw new HttpError(404, "not_found", { reason: "case_not_found" });
  if (rowString(caseRow, "kind") !== "report") {
    throw new HttpError(409, "wrong_kind", { reason: "not_a_report" });
  }
  const trimmed = note.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "note" });
  }
  await db
    .prepare(
      "UPDATE delivery_admin_case SET resolved_at = ?, resolved_by_identity_id = ?, resolution_note = ?, counted_on = 'none' WHERE id = ?",
    )
    .bind(now, adminIdentityId, trimmed, caseId)
    .run();
  await bookingEvent(
    db,
    rowString(caseRow, "booking_id"),
    "admin",
    adminIdentityId,
    "report_closed",
    "admin",
    { note: trimmed },
    now,
  );
  return { note: trimmed };
}

/* ─── A-16: «نبّه» (سائق أو مشروع) ────────────────────────────────────── */

export async function adminNotifyDriver(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  text: string,
  now: number,
): Promise<{ text: string }> {
  const driverRow = await db
    .prepare("SELECT identity_id FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (driverRow === null) throw new HttpError(404, "not_found", { reason: "driver_not_found" });
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "text" });
  }
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(driverRow, "identity_id"),
      type: "dv2_d_admin_alert",
      targetPath: "/v2/driver/requests",
      payload: { text: trimmed },
      idempotencyKey: `dv2_admin_alert:${driverProfileId}:${newId("alert", randomToken)}`,
    },
    now,
  );
  await driverEvent(db, driverProfileId, "admin", adminIdentityId, "admin_alert", { text: trimmed }, now);
  /* أ.7: النص المتحقق منه يعود للسجل الدائم (meta.reason). */
  return { text: trimmed };
}

export async function adminNotifyProject(
  db: Db,
  adminIdentityId: string,
  projectId: string,
  text: string,
  now: number,
): Promise<{ text: string }> {
  const ownerRow = await db
    .prepare("SELECT owner_identity_id FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (ownerRow === null) throw new HttpError(404, "not_found", { reason: "project_not_found" });
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > 300) {
    throw new HttpError(400, "bad_request", { field: "text" });
  }
  // سطر سجل المشروع: لا جدول أحداث مستقل للمشروع في مخطط الجزء (0021/0024) —
  // قرار التنبيه يُخزَّن في مسار التدقيق الإداري (audit) عند الـAPI، ويظهر
  // في سجل A-15 من أحداث حجوزات المشروع وحالات الإدارة؛ الشاشة تجمعهما.
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(ownerRow, "owner_identity_id"),
      type: "dv2_o_admin_alert",
      targetPath: "/v2/bookings",
      payload: { text: trimmed },
      idempotencyKey: `dv2_admin_alert_project:${projectId}:${newId("alert", randomToken)}`,
    },
    now,
  );
  return { text: trimmed };
}

/* ─── A-15: المشروع للإدارة (الحجوزات/الإشارات/السجل) ───────────────────── */

export interface AdminProjectBookingRow {
  bookingId: string;
  bookingNo: number;
  status: string;
  effectiveStatus: string;
  needType: string;
  fullDay: boolean;
  createdAt: number;
  agreedFareMinor: string | null;
  offeredFareMinor: string | null;
  driverName: string | null;
  notCompletedReason: string | null;
  statusReason: string | null;
}

export interface AdminProjectFlagRow {
  kind: string;
  reason: string | null;
  createdAt: number;
}

export interface AdminProjectLogRow {
  at: number;
  kind: string;
  bookingNo: number | null;
  text: string;
}

export interface AdminProjectView {
  projectId: string;
  projectName: string;
  suspended: boolean;
  suspensionReason: string | null;
  bookings: AdminProjectBookingRow[];
  flags: AdminProjectFlagRow[];
  log: AdminProjectLogRow[];
}

export async function getAdminProject(db: Db, projectId: string): Promise<AdminProjectView> {
  const project = await db
    .prepare(
      "SELECT id, name, delivery_suspended_at, delivery_suspended_reason FROM network_project WHERE id = ?",
    )
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (project === null) throw new HttpError(404, "not_found", { reason: "project_not_found" });
  const bookingRows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.status, b.need_type, b.full_day, b.created_at, b.agreed_fare_minor, b.offered_fare_minor, " +
        "b.not_completed_reason, b.status_reason, d.v2_last_submitted_json AS driver_json FROM delivery_booking b " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id WHERE b.project_id = ? ORDER BY b.created_at DESC LIMIT 100",
    )
    .bind(projectId)
    .all<Record<string, unknown>>();
  const bookings: AdminProjectBookingRow[] = bookingRows.results.map(row => {
    let driverName: string | null = null;
    try {
      const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
        s1?: { displayName?: string } | null;
      } | null;
      driverName = snapshot?.s1?.displayName ?? null;
    } catch {
      driverName = null;
    }
    return {
      bookingId: rowString(row, "id"),
      bookingNo: rowNumber(row, "booking_no"),
      status: rowString(row, "status"),
      effectiveStatus: rowString(row, "status"),
      needType: rowString(row, "need_type"),
      fullDay: Number(row.full_day) === 1,
      createdAt: rowNumber(row, "created_at"),
      agreedFareMinor:
        row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
          ? null
          : String(row.agreed_fare_minor),
      offeredFareMinor:
        row.offered_fare_minor === null || row.offered_fare_minor === undefined
          ? null
          : String(row.offered_fare_minor),
      driverName,
      notCompletedReason:
        row.not_completed_reason === null || row.not_completed_reason === undefined
          ? null
          : String(row.not_completed_reason),
      statusReason:
        row.status_reason === null || row.status_reason === undefined ? null : String(row.status_reason),
    };
  });
  const flagRows = await db
    .prepare(
      "SELECT kind, reason, created_at FROM delivery_flag WHERE project_id = ? ORDER BY created_at DESC LIMIT 100",
    )
    .bind(projectId)
    .all<Record<string, unknown>>();
  const flags: AdminProjectFlagRow[] = flagRows.results.map(row => ({
    kind: rowString(row, "kind"),
    reason: row.reason === null || row.reason === undefined ? null : String(row.reason),
    createdAt: rowNumber(row, "created_at"),
  }));
  const eventRows = await db
    .prepare(
      "SELECT e.event_type, e.actor_kind, e.detail_json, e.created_at, b.booking_no FROM delivery_booking_event e " +
        "JOIN delivery_booking b ON b.id = e.booking_id WHERE b.project_id = ? ORDER BY e.created_at DESC, e.id DESC LIMIT 100",
    )
    .bind(projectId)
    .all<Record<string, unknown>>();
  const log: AdminProjectLogRow[] = eventRows.results.map(row => ({
    at: rowNumber(row, "created_at"),
    kind: rowString(row, "event_type"),
    bookingNo: row.booking_no === null || row.booking_no === undefined ? null : rowNumber(row, "booking_no"),
    text: rowString(row, "detail_json"),
  }));
  return {
    projectId,
    projectName: rowString(project, "name"),
    suspended: project.delivery_suspended_at !== null && project.delivery_suspended_at !== undefined,
    suspensionReason:
      project.delivery_suspended_reason === null || project.delivery_suspended_reason === undefined
        ? null
        : String(project.delivery_suspended_reason),
    bookings,
    flags,
    log,
  };
}
