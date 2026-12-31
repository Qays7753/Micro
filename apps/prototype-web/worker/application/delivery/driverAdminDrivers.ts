/**
 * Delivery v2 driver administration — the driver registry surfaces
 * (delivery plan part 3أ — A-05 كل السائقين، وA-06 سجل السائق، وA-07
 * الإيقاف بما يلغي، وA-16 التنبيه، وA-14 البحث): قوائم الحالة والسجل
 * الكامل بالإحداث الدائمة وقرارات الإيقاف وإعادة التفعيل.
 */
import { rowNumber, rowString, newId, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import { type DriverProfileStatus, type VehicleType, driverEvent } from "./driverValidation.ts";
import { loadSubmittedSnapshot, parseSnapshot } from "./driverApplication.ts";
import {
  type DriverEvidenceView,
  type DriverPriceView,
  type DriverRouteView,
  loadEvidence,
  loadPrices,
  loadProfileRow,
  loadRoutes,
} from "./driverStateViews.ts";
import { DELIVERY_V2_TARGETS, notifyDeliveryV2 } from "./notifications.ts";
import { dropOpenProposal } from "./proposals.ts";
import { withLockedBooking } from "./executionSheets.ts";
import { bookingNetMinorOfRow } from "./executionMoney.ts";

export interface AdminDriverRow {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  status: DriverProfileStatus;
  acceptingNew: boolean;
  ratingAverage: number | null;
  ratingCount: number;
  signals30: number;
}

export const ADMIN_DRIVER_FILTERS = ["approved", "in_review", "rejected", "suspended", "paused"] as const;
export type AdminDriverFilter = (typeof ADMIN_DRIVER_FILTERS)[number];

/** A-05 — الحالة: مقبول، قيد المراجعة، مرفوض، موقوف، أوقف الاستقبال. */
export async function listDrivers(db: Db, filter: AdminDriverFilter): Promise<AdminDriverRow[]> {
  const where =
    filter === "approved"
      ? "status = 'approved' AND accepting_new = 1"
      : filter === "in_review"
        ? "status IN ('submitted', 'under_review')"
        : filter === "rejected"
          ? "status = 'rejected'"
          : filter === "suspended"
            ? "status = 'suspended_new'"
            : "status = 'approved' AND accepting_new = 0";
  const rows = await db
    .prepare(
      `SELECT id, driver_no, v2_last_submitted_json, photo_media_id, status, accepting_new FROM driver_profile WHERE ${where} ORDER BY driver_no DESC`,
    )
    .all<Record<string, unknown>>();
  return rows.results.map(row => {
    const snapshot = parseSnapshot(
      row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json),
    );
    return {
      driverProfileId: rowString(row, "id"),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      displayName: snapshot?.s1.displayName ?? null,
      photoMediaId:
        row.photo_media_id === null || row.photo_media_id === undefined ? null : String(row.photo_media_id),
      status: rowString(row, "status") as DriverProfileStatus,
      acceptingNew: Number(row.accepting_new) === 1,
      ratingAverage: null,
      ratingCount: 0,
      signals30: 0,
    };
  });
}

export interface AdminDriverLog {
  driverProfileId: string;
  identityId: string;
  driverNo: number;
  displayName: string;
  phone: string;
  photoMediaId: string | null;
  status: DriverProfileStatus;
  acceptingNew: boolean;
  suspendedReason: string | null;
  nationalIdNo: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  servingGovernorates: string[];
  vehicleType: VehicleType | null;
  plateNo: string | null;
  evidence: DriverEvidenceView[];
  prices: DriverPriceView[];
  routes: DriverRouteView[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  metrics: {
    ratingAverage: number | null;
    ratingCount: number;
    completed: number;
    confirmed: number;
    signals30: number;
    bookings30: number;
    /** أمر تصحيحات الإدارة 31/12/2026 (إ2): ما للمشروع على السائق وما للسائق
     * على المشروع منفصلان (بلا رقم سالب) والصافي = صافي شاشة صاحب المشروع
     * (codNetMinor نفسها)؛ الأرقام نصوص وحدات دنيا. */
    owesByProject: {
      projectName: string;
      projectIsOwedMinor: string;
      driverIsOwedMinor: string;
      netMinor: string;
    }[];
  };
  events: {
    id: number;
    actorKind: string;
    eventType: string;
    detailJson: string | null;
    createdAt: number;
  }[];
  bookings: { bookingNo: number; status: string; createdAt: number }[];
  /** 4أ/A-06 «التقييمات»: كل تقييم وسببه والاعتراضات ونتيجتها. */
  ratings: {
    bookingNo: number;
    stars: number;
    reasonKey: string | null;
    createdAt: number;
    objectionAt: number | null;
    objectionResolvedAt: number | null;
    /** قرار 15: null = ما زال محسوبًا (اعتراض مفتوح أو بلا اعتراض). */
    removed: boolean;
  }[];
  /** 4أ/A-06 «الإشارات والبلاغات»: كل إشارة وكل بلاغ عليه. */
  flags: { kind: string; reason: string | null; bookingNo: number | null; createdAt: number }[];
  reports: {
    bookingNo: number;
    reporterSide: string;
    reason: string | null;
    note: string | null;
    openedAt: number;
    resolvedAt: number | null;
    resolutionNote: string | null;
  }[];
}

/** A-06 — everything about one driver on his number («ولا يُحذف منه شيء»). */
export async function getDriverLog(db: Db, driverProfileId: string): Promise<AdminDriverLog> {
  const row = await db
    .prepare("SELECT id FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  const snapshot = await loadSubmittedSnapshot(db, driverProfileId);
  if (snapshot === null) throw new HttpError(409, "conflict", { reason: "driver_not_submitted" });
  const profile = await loadProfileRow(db, driverProfileId);
  const vehicleRow = await db
    .prepare(
      "SELECT vehicle_type, plate_no FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const identityRow = await db
    .prepare(
      "SELECT identity_id, driver_no, status, suspended_reason, accepting_new FROM driver_profile WHERE id = ?",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const events = await db
    .prepare(
      "SELECT id, actor_kind, event_type, detail_json, created_at FROM delivery_driver_event WHERE driver_profile_id = ? ORDER BY created_at ASC, id ASC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const bookings = await db
    .prepare(
      "SELECT booking_no, status, created_at FROM delivery_booking WHERE driver_profile_id = ? ORDER BY created_at DESC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const confirmedCount = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status = 'confirmed'",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const completedCount = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status = 'completed'",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const recent = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND created_at > ?")
    .bind(driverProfileId, Date.now() - 30 * 24 * 60 * 60 * 1000)
    .first<Record<string, unknown>>();
  const num = (r: Record<string, unknown> | null, key: string): number =>
    r === null || r[key] === null || r[key] === undefined ? 0 : Number(r[key]);
  // 4أ/A-06 — الأقسام الثلاثة الباقية بقيت أصفارًا صادقة في 3أ ووتصل هنا:
  // التقييمات، والإشارات والبلاغات، والمبالغ.
  const ratingRows = await db
    .prepare(
      "SELECT r.stars, r.reason_key, r.created_at, r.objection_at, r.objection_resolved_at, r.objection_removed, b.booking_no " +
        "FROM delivery_rating r JOIN delivery_booking b ON b.id = r.booking_id " +
        "WHERE r.driver_profile_id = ? ORDER BY r.created_at DESC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const flagRows = await db
    .prepare(
      "SELECT f.kind, f.reason, f.created_at, b.booking_no FROM delivery_flag f " +
        "LEFT JOIN delivery_booking b ON b.id = f.booking_id " +
        "WHERE f.side = 'driver' AND f.driver_profile_id = ? ORDER BY f.created_at DESC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const reportRows = await db
    .prepare(
      "SELECT c.reason, c.note, c.reporter_side, c.opened_at, c.resolved_at, c.resolution_note, b.booking_no " +
        "FROM delivery_admin_case c JOIN delivery_booking b ON b.id = c.booking_id " +
        "WHERE c.kind = 'report' AND b.driver_profile_id = ? ORDER BY c.opened_at DESC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const signals30Row = await db
    .prepare(
      "SELECT COUNT(DISTINCT booking_id) AS bookings, COUNT(*) AS n FROM delivery_flag " +
        "WHERE side = 'driver' AND driver_profile_id = ? AND created_at > ?",
    )
    .bind(driverProfileId, Date.now() - 30 * 24 * 60 * 60 * 1000)
    .first<Record<string, unknown>>();
  /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ2): كان يجمع المستلم قبل خصم
   * الأجرة (SUM(cod_received_minor)) وصاحب المشروع يرى الصافي. صار يقرأ
   * صفوف الحجز نفسها التي تقرأها شاشة صاحب المشروع (listOwnerDriverBalances:
   * مستلم وغير مسوّى) ويجمع صافي كل حجز بـbookingNetMinorOfRow — أي
   * codNetMinor نفسها — بلا معادلة ثانية: موجب الصافي «للمشروع على
   * السائق»، وسالبه «على المشروع للسائق» (بالقدر الموجب)، والصافي مجموعهما. */
  const moneyRows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.created_at, b.payload_json, b.agreed_fare_minor, b.cod_received_minor, " +
        "b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, b.cod_confirmed_at, " +
        "b.project_id, p.name AS project_name " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE b.driver_profile_id = ? AND b.cod_received_minor IS NOT NULL " +
        "AND NOT (b.cod_handed_at IS NOT NULL AND b.cod_confirmed_at IS NOT NULL) " +
        "ORDER BY b.created_at ASC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const owesByProject = new Map<
    string,
    { projectName: string; projectIsOwed: bigint; driverIsOwed: bigint; net: bigint }
  >();
  for (const raw of moneyRows.results) {
    const projectId = rowString(raw, "project_id");
    const net = BigInt(bookingNetMinorOfRow(raw));
    const entry = owesByProject.get(projectId) ?? {
      projectName: rowString(raw, "project_name"),
      projectIsOwed: 0n,
      driverIsOwed: 0n,
      net: 0n,
    };
    if (net > 0n) entry.projectIsOwed += net;
    if (net < 0n) entry.driverIsOwed += -net;
    entry.net += net;
    owesByProject.set(projectId, entry);
  }
  // المتوسط الخانة العشرية (2.2.9) — التقييم المعترض عليه يبقى محسوبًا حتى
  // قرار الإدارة (قرار 15)، والمزال يسقط من العدّ والمعدّل معًا.
  const counted = ratingRows.results.filter(
    r =>
      !(
        r.objection_removed !== null &&
        r.objection_removed !== undefined &&
        Number(r.objection_removed) === 1
      ),
  );
  const ratingAverage =
    counted.length === 0
      ? null
      : Math.round((counted.reduce((sum, r) => sum + Number(r.stars), 0) / counted.length) * 10) / 10;
  return {
    driverProfileId,
    identityId: rowString(identityRow as Record<string, unknown>, "identity_id"),
    driverNo: rowNumber(identityRow as Record<string, unknown>, "driver_no"),
    displayName: snapshot.s1.displayName,
    phone: snapshot.s1.phone,
    photoMediaId: snapshot.s1.photoMediaId,
    status: rowString(identityRow as Record<string, unknown>, "status") as DriverProfileStatus,
    acceptingNew: Number((identityRow as Record<string, unknown>).accepting_new) === 1,
    suspendedReason:
      (identityRow as Record<string, unknown>).suspended_reason === null ||
      (identityRow as Record<string, unknown>).suspended_reason === undefined
        ? null
        : String((identityRow as Record<string, unknown>).suspended_reason),
    nationalIdNo: profile?.nationalIdNo ?? snapshot.s1.nationalIdNo,
    homeGovernorate: snapshot.s4.homeGovernorate,
    homeArea: snapshot.s4.homeArea,
    servingGovernorates: snapshot.s4.servingGovernorates,
    vehicleType:
      vehicleRow === null || vehicleRow.vehicle_type === null || vehicleRow.vehicle_type === undefined
        ? snapshot.s2.vehicleType
        : (String(vehicleRow.vehicle_type) as VehicleType),
    plateNo:
      vehicleRow === null || vehicleRow.plate_no === null || vehicleRow.plate_no === undefined
        ? snapshot.s2.plateNo
        : String(vehicleRow.plate_no),
    evidence: await loadEvidence(db, driverProfileId),
    prices: await loadPrices(db, driverProfileId),
    routes: await loadRoutes(db, driverProfileId),
    fullDayEnabled: snapshot.s7.fullDayEnabled,
    fullDayPriceMinor: snapshot.s7.fullDayPriceMinor,
    metrics: {
      ratingAverage,
      ratingCount: counted.length,
      completed: num(completedCount, "n"),
      confirmed: num(confirmedCount, "n"),
      signals30: num(signals30Row, "n"),
      bookings30: num(recent, "n"),
      owesByProject: [...owesByProject.values()]
        .filter(entry => entry.projectIsOwed !== 0n || entry.driverIsOwed !== 0n)
        .map(entry => ({
          projectName: entry.projectName,
          projectIsOwedMinor: String(entry.projectIsOwed),
          driverIsOwedMinor: String(entry.driverIsOwed),
          netMinor: String(entry.net),
        })),
    },
    events: events.results.map(e => ({
      id: rowNumber(e, "id"),
      actorKind: rowString(e, "actor_kind"),
      eventType: rowString(e, "event_type"),
      detailJson: e.detail_json === null || e.detail_json === undefined ? null : String(e.detail_json),
      createdAt: rowNumber(e, "created_at"),
    })),
    bookings: bookings.results.map(b => ({
      bookingNo: rowNumber(b, "booking_no"),
      status: rowString(b, "status"),
      createdAt: rowNumber(b, "created_at"),
    })),
    ratings: ratingRows.results.map(r => ({
      bookingNo: rowNumber(r, "booking_no"),
      stars: rowNumber(r, "stars"),
      reasonKey: r.reason_key === null || r.reason_key === undefined ? null : String(r.reason_key),
      createdAt: rowNumber(r, "created_at"),
      objectionAt:
        r.objection_at === null || r.objection_at === undefined ? null : rowNumber(r, "objection_at"),
      objectionResolvedAt:
        r.objection_resolved_at === null || r.objection_resolved_at === undefined
          ? null
          : rowNumber(r, "objection_resolved_at"),
      removed:
        r.objection_removed !== null &&
        r.objection_removed !== undefined &&
        Number(r.objection_removed) === 1,
    })),
    flags: flagRows.results.map(f => ({
      kind: rowString(f, "kind"),
      reason: f.reason === null || f.reason === undefined ? null : String(f.reason),
      bookingNo: f.booking_no === null || f.booking_no === undefined ? null : rowNumber(f, "booking_no"),
      createdAt: rowNumber(f, "created_at"),
    })),
    reports: reportRows.results.map(c => ({
      bookingNo: rowNumber(c, "booking_no"),
      reporterSide: rowString(c, "reporter_side"),
      reason: c.reason === null || c.reason === undefined ? null : String(c.reason),
      note: c.note === null || c.note === undefined ? null : String(c.note),
      openedAt: rowNumber(c, "opened_at"),
      resolvedAt: c.resolved_at === null || c.resolved_at === undefined ? null : rowNumber(c, "resolved_at"),
      resolutionNote:
        c.resolution_note === null || c.resolution_note === undefined ? null : String(c.resolution_note),
    })),
  };
}

export interface SuspendImpact {
  withDriverBookings: number;
  confirmedToCancel: number;
  awaitingToCancel: number;
}

/** A-07 — the pre-suspend impact (الغرض معه / ستُلغى) from live bookings. */
export async function readSuspendImpact(db: Db, driverProfileId: string): Promise<SuspendImpact> {
  const withDriver = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status IN ('with_driver', 'delivery_failed')",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const confirmed = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status = 'confirmed'",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const awaiting = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status IN ('awaiting_driver', 'awaiting_price_approval')",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const num = (r: Record<string, unknown> | null): number =>
    r === null || r.n === null || r.n === undefined ? 0 : Number(r.n);
  return {
    withDriverBookings: num(withDriver),
    confirmedToCancel: num(confirmed),
    awaitingToCancel: num(awaiting),
  };
}

/** «أوقف السائق» (A-07): سبب إلزامي يصل إلى السائق، الطلبان المفتوحان
 * يُلغيان ولا يُحتسب الإلغاء على أحد (§12.2/§12.3) والحجوزات التي
 * غرضها معه تستمر ويصل أصحابها إشعار. */
export async function suspendDriver(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<SuspendImpact & { reason: string }> {
  const impact = await readSuspendImpact(db, driverProfileId);
  const row = await db
    .prepare(
      "SELECT id, identity_id, driver_no, status, v2_last_submitted_json FROM driver_profile WHERE id = ?",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  if (rowString(row, "status") === "suspended_new") {
    throw new HttpError(409, "conflict", { reason: "driver_already_suspended" });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  /* ش3 (أمر مركز إشعارات واحد 29/12/2026): اسم السائق في حمولة الإشعارين
   * (نمط dv2_a_repeat_signals نفسه — نمط v2_last_submitted_json/s1). */
  let driverName: string | null = null;
  try {
    const snapshot = JSON.parse(String(row.v2_last_submitted_json ?? "null")) as {
      s1?: { displayName?: string } | null;
    } | null;
    driverName = snapshot?.s1?.displayName ?? null;
  } catch {
    driverName = null;
  }
  const driverIdentity = rowString(row, "identity_id");
  const cancelled = await db
    .prepare(
      "SELECT id, booking_no, requester_identity_id, status FROM delivery_booking WHERE driver_profile_id = ? AND status IN ('awaiting_driver', 'awaiting_price_approval', 'confirmed')",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  for (const booking of cancelled.results) {
    const bookingId = rowString(booking, "id");
    /* M-19: معاملة واحدة لكل حجز (قفل الصف ثم إعادة فحص حالته) — الإيقاف
     * الجماعي يتخطّى ما تغيّرت حالته لحظة التنفيذ (استلمه السائق مثلاً)
     * بلا خطأ ولا مسح أثر الطرف الآخر. */
    await withLockedBooking(db, bookingId, async (tx, locked) => {
      if (!["awaiting_driver", "awaiting_price_approval", "confirmed"].includes(locked.status)) {
        return; /* تغيّرت حالته — تخطَّ (M-19) */
      }
      const updated = await tx
        .prepare(
          "UPDATE delivery_booking SET status = 'cancelled', status_reason = ?, updated_at = ? WHERE id = ? " +
            "AND status IN ('awaiting_driver', 'awaiting_price_approval', 'confirmed')",
        )
        .bind(`driver_suspended:${driverProfileId}`, now, bookingId)
        .run();
      if (Number(updated.meta.changes ?? 0) === 0) return; /* تغيّرت أثناء التخطي — بلا أثر */
      // 4أ/ر-ص7: إلغاء إيقاف السائق يسقط أي اقتراح مفتوح — سطر بلا إشعار.
      await dropOpenProposal(tx, bookingId, now);
      await tx
        .prepare(
          "INSERT INTO delivery_booking_event (booking_id, actor_identity_id, actor_kind, axis, event_type, detail_json, created_at) VALUES (?, ?, 'admin', 'status', 'booking_cancelled_driver_suspended', ?, ?)",
        )
        .bind(bookingId, adminIdentityId, JSON.stringify({ reason }), now)
        .run();
      await notifyDeliveryV2(
        tx,
        {
          identityId: rowString(booking, "requester_identity_id"),
          type: "dv2_o_driver_suspended_booking_cancelled",
          /* ش3: الوجهة الحجز نفسه (المعرّف الذي تفتح به صفحة التفاصيل
           * فعلاً — getBookingDetail يبحث بـ b.id) بدل صفحة الإشعارات. */
          targetPath: `/v2/bookings/${bookingId}`,
          payload: { bookingNo: rowNumber(booking, "booking_no"), driver: driverName },
          idempotencyKey: `dv2-susp-cancel:${bookingId}:${now}`,
        },
        now,
      );
    });
  }
  const withDriver = await db
    .prepare(
      "SELECT id, requester_identity_id FROM delivery_booking WHERE driver_profile_id = ? AND status IN ('with_driver', 'delivery_failed')",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  for (const booking of withDriver.results) {
    const withDriverBookingId = rowString(booking, "id");
    await notifyDeliveryV2(
      db,
      {
        identityId: rowString(booking, "requester_identity_id"),
        type: "dv2_o_driver_suspended_goods_with_driver",
        /* ش3: الوجهة الحجز نفسه بدل صفحة الإشعارات، والاسم في الحمولة. */
        targetPath: `/v2/bookings/${withDriverBookingId}`,
        payload: { bookingId: withDriverBookingId, driver: driverName },
        idempotencyKey: `dv2-susp-with:${withDriverBookingId}:${now}`,
      },
      now,
    );
  }
  await db
    .prepare(
      "UPDATE driver_profile SET status = 'suspended_new', suspended_reason = ?, accepting_new = 0, updated_at = ? WHERE id = ?",
    )
    .bind(reason, now, driverProfileId)
    .run();
  await driverEvent(
    db,
    driverProfileId,
    "admin",
    adminIdentityId,
    "driver_suspended",
    { reason, impact },
    now,
  );
  await notifyDeliveryV2(
    db,
    {
      identityId: driverIdentity,
      type: "dv2_d_suspended",
      targetPath: DELIVERY_V2_TARGETS.driverStatus,
      payload: { reason },
      idempotencyKey: `dv2-suspended:${driverProfileId}:${now}`,
    },
    now,
  );
  /* أ.7 (لوحة الإدارة): السبب المتحقق منه يعود مع الأثر ليُكتب في السجل
   * الدائم (meta.reason) — الاستجابة للشاشة كما كانت (impact). */
  return { ...impact, reason };
}

/** «أعد تفعيل السائق» (A-06 — سبب ورقة ثم تأكيد). أ.7: يعيد السبب
 * المتحقق منه ليُكتب في السجل الدائم (meta.reason). */
export async function reactivateDriver(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ reason: string }> {
  const row = await db
    .prepare("SELECT id, identity_id, status FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  if (rowString(row, "status") !== "suspended_new") {
    throw new HttpError(409, "conflict", { reason: "driver_not_suspended" });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  await db
    .prepare(
      "UPDATE driver_profile SET status = 'approved', suspended_reason = NULL, accepting_new = 1, updated_at = ? WHERE id = ?",
    )
    .bind(now, driverProfileId)
    .run();
  await driverEvent(db, driverProfileId, "admin", adminIdentityId, "driver_reactivated", { reason }, now);
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(row, "identity_id"),
      type: "dv2_d_reactivated",
      targetPath: DELIVERY_V2_TARGETS.driverRequests,
      idempotencyKey: `dv2-reactivated:${driverProfileId}:${now}`,
    },
    now,
  );
  return { reason };
}

/** A-16 «نبّه» — تنبيه من إدارة Micro يصل كإشعار ويسجّل في السجل.
 * أ.7 (لوحة الإدارة): يعيد النص المتحقق منه ليُكتب في السجل الدائم. */
export async function warnDriver(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ text: string }> {
  const row = await db
    .prepare("SELECT id, identity_id, status FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 3 || text.length > 300) {
    throw new HttpError(400, "bad_request", { field: "text", rule: "text_required_3_300" });
  }
  await driverEvent(db, driverProfileId, "admin", adminIdentityId, "admin_alert", { text }, now);
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(row, "identity_id"),
      type: "dv2_d_admin_alert",
      targetPath: DELIVERY_V2_TARGETS.notifications,
      payload: { text },
      idempotencyKey: `dv2-warn:${driverProfileId}:${now}`,
    },
    now,
  );
  return { text };
}

/* ─── A-14 search (بنيته في 3أ: سائقون بحقولهم + الحجوزات والمشاريع) ─── */

export interface AdminSearchResults {
  drivers: {
    driverProfileId: string;
    driverNo: number | null;
    displayName: string | null;
    phone: string | null;
    status: DriverProfileStatus;
  }[];
  bookings: { bookingNo: number; status: string }[];
  projects: { projectId: string; name: string }[];
}

/** A-01's search (A-14): رقم سائق/رقم حجز/اسم/هاتف/رقم وطني/لوحة. */
export async function adminSearch(db: Db, query: string): Promise<AdminSearchResults> {
  const q = query.trim();
  if (q.length === 0) return { drivers: [], bookings: [], projects: [] };
  const number = /^\d{1,9}$/.test(q) ? Number(q) : null;
  const plate = q.replace(/\s+/g, "");
  const drivers = await db
    .prepare(
      "SELECT p.id, p.driver_no, p.status, p.v2_last_submitted_json, p.national_id_no FROM driver_profile p " +
        "WHERE (p.driver_no = ?) OR (p.v2_last_submitted_json LIKE ?) OR (p.national_id_no = ?) " +
        "OR EXISTS (SELECT 1 FROM driver_vehicle v WHERE v.driver_profile_id = p.id AND v.plate_no = ?) " +
        "ORDER BY p.driver_no DESC LIMIT 25",
    )
    .bind(number, `%${q}%`, q, plate)
    .all<Record<string, unknown>>();
  const bookings =
    number === null
      ? []
      : await db
          .prepare("SELECT booking_no, status FROM delivery_booking WHERE booking_no = ? LIMIT 25")
          .bind(number)
          .all<Record<string, unknown>>()
          .then(r =>
            r.results.map(b => ({ bookingNo: rowNumber(b, "booking_no"), status: rowString(b, "status") })),
          );
  const projects = await db
    .prepare("SELECT id, name FROM network_project WHERE name LIKE ? ORDER BY created_at DESC LIMIT 25")
    .bind(`%${q}%`)
    .all<Record<string, unknown>>();
  return {
    drivers: drivers.results.map(d => {
      const snapshot = parseSnapshot(
        d.v2_last_submitted_json === null ? null : String(d.v2_last_submitted_json),
      );
      return {
        driverProfileId: rowString(d, "id"),
        driverNo: d.driver_no === null || d.driver_no === undefined ? null : rowNumber(d, "driver_no"),
        displayName: snapshot?.s1.displayName ?? null,
        phone: snapshot?.s1.phone ?? null,
        status: rowString(d, "status") as DriverProfileStatus,
      };
    }),
    bookings,
    projects: projects.results.map(p => ({ projectId: rowString(p, "id"), name: rowString(p, "name") })),
  };
}
