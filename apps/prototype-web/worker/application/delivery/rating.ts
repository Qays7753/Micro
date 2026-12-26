/**
 * Delivery v2 rating (خطة التسليم 3د — المواصفة §8/O-12 وكتلة السمعة
 * 2.2.9 و§9/D-11 «سجلّي» وD-12 «اعتراض على تقييم» وقائمة الأسباب 11.9
 * والقرار 15 ورحلة ر-س8): تقييم واحد لا يتغير لكل حجز مكتمل داخل نافذة
 * 48 ساعة، والسبب إلزامي لنجمة أو نجمتين (من قائمة مغلقة)، وسمعة السائق
 * تُحسب في الخادم حصرًا (المعدّل و«من كم مشروعاً» و«أكمل X من Y»)،
 * واعتراض السائق يبقى محسوبًا حتى قرار الإدارة (قرار 15 — A-10 في 4أ).
 */
import { newId, rowNumber, rowString, type Db, withDbTransaction } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { randomToken } from "../../crypto.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { findOwnProject } from "./projects.ts";
import { notifyAdminCaseOpened, openAdminCase, recordFlag } from "./executionRules.ts";
import { notifyDeliveryV2, DELIVERY_V2_TARGETS } from "./notifications.ts";
import { codNetMinor } from "./executionMoney.ts";

/* ─── 11.9: أسباب التقييم المنخفض (نجمة أو نجمتان) — قائمة مغلقة ─────── */

export const LOW_RATING_REASON_KEYS = [
  "late",
  "no_answer",
  "rude",
  "goods_damaged_or_missing",
  "amount_not_paid",
  "wrong_person_or_vehicle",
  "other",
] as const;

export type LowRatingReasonKey = (typeof LOW_RATING_REASON_KEYS)[number];

export const RATING_WINDOW_MS = 48 * 60 * 60 * 1000;
export const RATING_REMINDER_AFTER_MS = 24 * 60 * 60 * 1000;
/** [اقتراح] ر-س8/D-11: زر «اعترض» يبقى 7 أيام بعد التقييم. */
export const RATING_OBJECTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

interface RatingBookingRow {
  id: string;
  bookingNo: number;
  projectId: string;
  projectName: string;
  driverProfileId: string;
  driverIdentityId: string;
  driverName: string | null;
  requesterIdentityId: string;
  status: string;
  ratingWindowUntil: number | null;
  createdAt: number;
}

async function loadRatingBooking(db: Db, bookingId: string): Promise<RatingBookingRow> {
  const row = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.project_id, p.name AS project_name, p.owner_identity_id, " +
        "d.id AS driver_profile_id, d.identity_id AS driver_identity_id, d.v2_last_submitted_json AS driver_json, " +
        "b.requester_identity_id, b.status, b.rating_window_until, b.created_at " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id WHERE b.id = ?",
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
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
    id: rowString(row, "id"),
    bookingNo: rowNumber(row, "booking_no"),
    projectId: rowString(row, "project_id"),
    projectName: rowString(row, "project_name"),
    driverProfileId: rowString(row, "driver_profile_id"),
    driverIdentityId: rowString(row, "driver_identity_id"),
    driverName,
    requesterIdentityId: rowString(row, "requester_identity_id"),
    status: rowString(row, "status"),
    ratingWindowUntil:
      row.rating_window_until === null || row.rating_window_until === undefined
        ? null
        : Number(row.rating_window_until),
    createdAt: rowNumber(row, "created_at"),
  };
}

/* ─── O-12: تقديم التقييم (مرة واحدة ولا يتغير) ──────────────────────── */

export interface RatingReceipt {
  bookingId: string;
  bookingNo: number;
  stars: number;
}

export async function submitRating(
  db: Db,
  requesterIdentityId: string,
  bookingId: string,
  stars: number,
  reasonKey: string | null,
  now: number,
): Promise<RatingReceipt> {
  // الملكية: صاحب المشروع نفسه (findOwnProject يرفض غيره 404).
  const booking = await loadRatingBooking(db, bookingId);
  await findOwnProject(db, requesterIdentityId, booking.projectId);

  if (booking.status !== "completed") {
    throw new HttpError(409, "wrong_state", { reason: "rating_needs_completed" });
  }
  if (booking.ratingWindowUntil === null || booking.ratingWindowUntil <= now) {
    throw new HttpError(409, "window_closed", { reason: "rating_window_closed" });
  }
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new HttpError(400, "bad_request", { reason: "rating_stars_range" });
  }
  const low = stars <= 2;
  if (low && (reasonKey === null || !(LOW_RATING_REASON_KEYS as readonly string[]).includes(reasonKey))) {
    throw new HttpError(400, "bad_request", { reason: "rating_low_reason_required" });
  }
  if (!low && reasonKey !== null) {
    throw new HttpError(400, "bad_request", { reason: "rating_reason_only_for_low" });
  }

  const existing = await db
    .prepare("SELECT id FROM delivery_rating WHERE booking_id = ?")
    .bind(bookingId)
    .first();
  if (existing !== null) {
    throw new HttpError(409, "already_rated", { reason: "rating_once" });
  }

  await db
    .prepare(
      "INSERT INTO delivery_rating (id, booking_id, project_id, driver_profile_id, author_identity_id, stars, reason_key, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      newId("drat", randomToken),
      bookingId,
      booking.projectId,
      booking.driverProfileId,
      requesterIdentityId,
      stars,
      low ? reasonKey : null,
      now,
    )
    .run();

  await bookingEvent(
    db,
    bookingId,
    "owner",
    requesterIdentityId,
    "booking_rated",
    "rating",
    { stars, reasonKey: low ? reasonKey : null },
    now,
  );
  // 11.9: التقييم المنخفض إشارة على السائق (الكونسبت §5.3) — السبب يظهر له في سجلّه.
  if (low) {
    await recordFlag(
      db,
      "driver",
      { driverProfileId: booking.driverProfileId, projectId: booking.projectId },
      bookingId,
      "low_rating",
      reasonKey,
      now,
    );
  }
  // ر-س8: «قيّمك {المشروع} بـ{N} نجوم.» ثم D-11 قسم «تقييماتي».
  await notifyDeliveryV2(
    db,
    {
      identityId: booking.driverIdentityId,
      type: "dv2_d_new_rating",
      targetPath: DELIVERY_V2_TARGETS.driverLog,
      payload: { project: booking.projectName, stars: String(stars), driver: booking.driverName },
      idempotencyKey: `dv2_d_new_rating:${bookingId}`,
    },
    now,
  );
  return { bookingId, bookingNo: booking.bookingNo, stars };
}

/* ─── 2.2.9: كتلة السمعة — كل الأرقام من الخادم ──────────────────────── */

export interface DriverReputationView {
  driverProfileId: string;
  /** المعدّل بنجمة واحدة ورقم (خانة عشرية واحدة) — أو null لسائق جديد. */
  averageText: string | null;
  ratingCount: number;
  /** «من كم مشروعاً» — مشاريع مميزة قيّمته. */
  projectCount: number;
  isNew: boolean;
  /** «أكمل X من Y حجزاً مؤكداً». */
  completedCount: number;
  confirmedEverCount: number;
  /** «سائق منذ 03/2026». */
  driverSinceMonth: string;
}

export async function driverReputation(db: Db, driverProfileId: string): Promise<DriverReputationView> {
  // قرار 15: المعترض عليه يبقى محسوبًا؛ المحسوب = غير المُزال بقرار إدارة.
  const ratingRow = await db
    .prepare(
      "SELECT COUNT(*) AS cnt, COALESCE(AVG(stars), 0) AS avg_stars, COUNT(DISTINCT project_id) AS projects " +
        "FROM delivery_rating WHERE driver_profile_id = ? AND objection_removed IS NOT TRUE",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  // PostgreSQL يعيد COUNT/AVG نصًا (bigint/numeric) — التحويل الرقمي الصريح
  // لا rowNumber (يرمي على غير الأعداد).
  const ratingCount = Number(ratingRow?.cnt ?? 0);
  const projectCount = Number(ratingRow?.projects ?? 0);
  const averageText = ratingCount === 0 ? null : Number(ratingRow?.avg_stars ?? 0).toFixed(1);

  const countsRow = await db
    .prepare(
      "SELECT COUNT(*) FILTER (WHERE status = 'completed') AS completed, " +
        "COUNT(*) FILTER (WHERE status IN ('completed', 'not_completed', 'cancelled', 'expired', 'driver_declined') OR driver_responded_at IS NOT NULL) AS confirmed_ever " +
        "FROM delivery_booking WHERE driver_profile_id = ?",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const profileRow = await db
    .prepare("SELECT created_at FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const createdAt = profileRow === null ? 0 : rowNumber(profileRow, "created_at");
  // «سائق منذ 03/2026» — شهر الإنشاء بتوقيت جدار عمّان (UTC+3 ثابت).
  const date = new Date(createdAt + 3 * 60 * 60 * 1000);
  const driverSinceMonth = `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;

  return {
    driverProfileId,
    averageText,
    ratingCount,
    projectCount,
    isNew: ratingCount < 3,
    completedCount: Number(countsRow?.completed ?? 0),
    confirmedEverCount: Number(countsRow?.confirmed_ever ?? 0),
    driverSinceMonth,
  };
}

/* ─── D-11 «سجلّي» — المقاييس والأقسام الثلاثة ───────────────────────── */

export interface DriverLogBookingRow {
  bookingId: string;
  bookingNo: number;
  projectName: string;
  status: string;
  effectiveStatus: string;
  createdAt: number;
  agreedFareMinor: string | null;
}

export interface DriverRatingRow {
  bookingId: string;
  bookingNo: number;
  projectName: string;
  stars: number;
  reasonKey: string | null;
  createdAt: number;
  objectionState: "none" | "pending" | "removed" | "kept";
}

export interface DriverProjectMoneyRow {
  projectId: string;
  projectName: string;
  netMinor: string;
  bookingsCount: number;
  phone: string | null;
  bookings: {
    bookingId: string;
    bookingNo: number;
    createdAt: number;
    recipientName: string | null;
    fareMinor: string | null;
    receivedMinor: string;
    netMinor: string;
    state: "not_handed" | "handed" | "awaiting_driver" | "settled";
    handedAt: number | null;
    confirmedAt: number | null;
  }[];
}

export interface DriverEarningsView {
  /** الأجور المسجّلة في الحجوزات المكتملة للفترة المطلوبة. */
  totalMinor: string;
  period: "month" | "last_month" | "all";
}

export interface DriverLogView {
  reputation: DriverReputationView;
  earnings: DriverEarningsView;
  deliveries: DriverLogBookingRow[];
  ratings: DriverRatingRow[];
  money: { totalMinor: string; projects: DriverProjectMoneyRow[] };
}

export async function getDriverLog(
  db: Db,
  driverIdentityId: string,
  period: "month" | "last_month" | "all",
): Promise<DriverLogView> {
  const profileRow = await db
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ? AND status = 'approved'")
    .bind(driverIdentityId)
    .first<{ id: string }>();
  if (profileRow === null) throw new HttpError(403, "forbidden", { reason: "driver_not_approved" });
  const driverProfileId = profileRow.id;

  const reputation = await driverReputation(db, driverProfileId);

  // الأجور: الحجوزات المكتملة (أجرة متفق عليها) داخل الفترة — بوقت الإغلاق.
  const startOfMonth = (offset: number): number => {
    const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1) - 3 * 60 * 60 * 1000;
  };
  const periodStart = period === "month" ? startOfMonth(0) : period === "last_month" ? startOfMonth(-1) : 0;
  const periodEnd =
    period === "month"
      ? startOfMonth(1)
      : period === "last_month"
        ? startOfMonth(0)
        : Number.MAX_SAFE_INTEGER;
  const earningsRow = await db
    .prepare(
      "SELECT COALESCE(SUM(agreed_fare_minor::BIGINT), 0) AS total FROM delivery_booking " +
        "WHERE driver_profile_id = ? AND status = 'completed' AND agreed_fare_minor IS NOT NULL AND " +
        "closed_at >= ? AND closed_at < ?",
    )
    .bind(driverProfileId, periodStart, periodEnd)
    .first<Record<string, unknown>>();

  // توصيلاتي — كل تاريخ السائق (الأحدث أولًا، 20 دفعة في الواجهة).
  const deliveryRows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.status, b.created_at, b.agreed_fare_minor, b.not_completed_reason, b.status_reason, " +
        "p.name AS project_name FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE b.driver_profile_id = ? AND b.driver_responded_at IS NOT NULL ORDER BY b.created_at DESC LIMIT 100",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();

  // تقييماتي — مع حالة الاعتراض (قرار 15: الباقي محسوب).
  const ratingRows = await db
    .prepare(
      "SELECT r.booking_id, r.stars, r.reason_key, r.created_at, r.objection_at, r.objection_resolved_at, r.objection_removed, " +
        "p.name AS project_name, b.booking_no FROM delivery_rating r JOIN network_project p ON p.id = r.project_id " +
        "JOIN delivery_booking b ON b.id = r.booking_id WHERE r.driver_profile_id = ? ORDER BY r.created_at DESC LIMIT 100",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();

  // مبالغ لديك — لكل مشروع: الصافي غير المسوّى والصفحة تفصيلية.
  const moneyRows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.created_at, b.payload_json, b.project_id, p.name AS project_name, " +
        "pp.owner_display_name, pp.owner_phone, " +
        "b.agreed_fare_minor, b.cod_received_minor, b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, b.cod_confirmed_at " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "LEFT JOIN delivery_project_profile pp ON pp.project_id = b.project_id " +
        "WHERE b.driver_profile_id = ? AND b.cod_received_minor IS NOT NULL AND (b.cod_handed_at IS NULL OR b.cod_confirmed_at IS NULL) " +
        "ORDER BY b.created_at DESC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const byProject = new Map<string, DriverProjectMoneyRow>();
  for (const raw of moneyRows.results) {
    let fareMode: "owner_pays" | "driver_deducts" = "owner_pays";
    let recipientName: string | null = null;
    try {
      const payload = JSON.parse(String(raw.payload_json ?? "{}")) as {
        draft?: { cod?: { fareMode?: string } | null; contactPerson?: { name?: string } | null };
      };
      if (payload.draft?.cod?.fareMode === "driver_deducts") fareMode = "driver_deducts";
      recipientName = payload.draft?.contactPerson?.name ?? null;
    } catch {
      fareMode = "owner_pays";
    }
    const receivedMinor = String(raw.cod_received_minor ?? "0");
    const fareMinor =
      raw.agreed_fare_minor === null || raw.agreed_fare_minor === undefined
        ? null
        : String(raw.agreed_fare_minor);
    const netMinor = fareMinor !== null ? codNetMinor(receivedMinor, fareMode, fareMinor) : receivedMinor;
    const handedAt =
      raw.cod_handed_at === null || raw.cod_handed_at === undefined ? null : Number(raw.cod_handed_at);
    const confirmedAt =
      raw.cod_confirmed_at === null || raw.cod_confirmed_at === undefined
        ? null
        : Number(raw.cod_confirmed_at);
    const state =
      handedAt !== null && confirmedAt !== null
        ? "settled"
        : handedAt !== null
          ? "handed"
          : confirmedAt !== null
            ? "awaiting_driver"
            : "not_handed";
    const projectId = rowString(raw, "project_id");
    let entry = byProject.get(projectId);
    if (entry === undefined) {
      entry = {
        projectId,
        projectName: rowString(raw, "project_name"),
        netMinor: "0",
        bookingsCount: 0,
        phone: raw.owner_phone === null || raw.owner_phone === undefined ? null : String(raw.owner_phone),
        bookings: [],
      };
      byProject.set(projectId, entry);
    }
    entry.netMinor = String(BigInt(entry.netMinor) + BigInt(netMinor));
    entry.bookingsCount += 1;
    entry.bookings.push({
      bookingId: rowString(raw, "id"),
      bookingNo: rowNumber(raw, "booking_no"),
      createdAt: rowNumber(raw, "created_at"),
      recipientName,
      fareMinor,
      receivedMinor,
      netMinor,
      state,
      handedAt,
      confirmedAt,
    });
  }
  const projects = [...byProject.values()];
  const moneyTotal = projects.reduce((sum, row) => sum + BigInt(row.netMinor), 0n);

  return {
    reputation,
    earnings: { totalMinor: String(earningsRow?.total ?? "0"), period },
    deliveries: deliveryRows.results.map(raw => ({
      bookingId: rowString(raw, "id"),
      bookingNo: rowNumber(raw, "booking_no"),
      projectName: rowString(raw, "project_name"),
      status: rowString(raw, "status"),
      effectiveStatus: rowString(raw, "status"),
      createdAt: rowNumber(raw, "created_at"),
      agreedFareMinor:
        raw.agreed_fare_minor === null || raw.agreed_fare_minor === undefined
          ? null
          : String(raw.agreed_fare_minor),
    })),
    ratings: ratingRows.results.map(raw => ({
      bookingId: rowString(raw, "booking_id"),
      bookingNo: rowNumber(raw, "booking_no"),
      projectName: rowString(raw, "project_name"),
      stars: rowNumber(raw, "stars"),
      reasonKey: raw.reason_key === null || raw.reason_key === undefined ? null : String(raw.reason_key),
      createdAt: rowNumber(raw, "created_at"),
      objectionState:
        raw.objection_resolved_at !== null && raw.objection_resolved_at !== undefined
          ? raw.objection_removed === true
            ? "removed"
            : "kept"
          : raw.objection_at !== null && raw.objection_at !== undefined
            ? "pending"
            : "none",
    })),
    money: { totalMinor: String(moneyTotal), projects },
  };
}

/* ─── D-12: اعتراض السائق على تقييمه (يبقى محسوبًا — قرار 15) ────────── */

export async function objectRating(
  db: Db,
  driverIdentityId: string,
  bookingId: string,
  now: number,
): Promise<{ bookingNo: number; objectionState: "pending" }> {
  const ratingRow = await db
    .prepare(
      "SELECT r.id, b.booking_no, r.created_at, r.objection_at, r.driver_profile_id, d.identity_id AS driver_identity_id, " +
        "b.requester_identity_id, p.name AS project_name " +
        "FROM delivery_rating r JOIN delivery_booking b ON b.id = r.booking_id " +
        "JOIN driver_profile d ON d.id = r.driver_profile_id " +
        "JOIN network_project p ON p.id = b.project_id WHERE r.booking_id = ?",
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (ratingRow === null) throw new HttpError(404, "not_found", { reason: "rating_not_found" });
  if (rowString(ratingRow, "driver_identity_id") !== driverIdentityId) {
    throw new HttpError(403, "forbidden", { reason: "not_your_rating" });
  }
  if (ratingRow.objection_at !== null && ratingRow.objection_at !== undefined) {
    throw new HttpError(409, "already_objected", { reason: "rating_objection_once" });
  }
  const createdAt = rowNumber(ratingRow, "created_at");
  if (now > createdAt + RATING_OBJECTION_WINDOW_MS) {
    throw new HttpError(409, "window_closed", { reason: "rating_objection_window_closed" });
  }
  await db
    .prepare("UPDATE delivery_rating SET objection_at = ? WHERE booking_id = ? AND objection_at IS NULL")
    .bind(now, bookingId)
    .run();
  await bookingEvent(db, bookingId, "driver", driverIdentityId, "booking_rating_objected", "rating", {}, now);
  // 4أ/A-10: الاعتراض يفتح حالة إدارة (rating_objection) في طابور A-08
  // بقرار الإدارة على A-10 — 3د سجّل الاعتراض نفسه وترك الحسم لهذا الجزء.
  const opened = await openAdminCase(
    db,
    bookingId,
    "rating_objection",
    driverIdentityId,
    "driver",
    "rating_objection",
    null,
    now,
  );
  await notifyAdminCaseOpened(
    db,
    {
      requesterIdentityId: rowString(ratingRow, "requester_identity_id"),
      driverIdentityId,
      bookingNo: rowNumber(ratingRow, "booking_no"),
      driverName: null,
      projectName: rowString(ratingRow, "project_name"),
    },
    opened.caseId,
    "rating_objection",
    "rating_objection",
    now,
  );
  return { bookingNo: rowNumber(ratingRow, "booking_no"), objectionState: "pending" };
}

/* ─── §12.2: تذكير التقييم بعد 24 ساعة داخل النافذة (المهمة المجدولة) ── */

/** قاعدة المهلة: مكتمل، بلا تقييم، داخل النافذة، مضى على الإغلاق 24 ساعة
 *  — تذكير واحد (علامة rating_reminded_at توضع عند الإرسال — idempotent). */
export async function remindRatings(db: Db, now: number): Promise<{ sent: number; failed: number }> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.rating_window_until, b.closed_at, b.driver_profile_id, b.requester_identity_id, " +
        "d.v2_last_submitted_json AS driver_json FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.status = 'completed' AND b.rating_window_until > ? AND b.rating_reminded_at IS NULL AND " +
        "b.closed_at IS NOT NULL AND b.closed_at <= ? AND NOT EXISTS (SELECT 1 FROM delivery_rating r WHERE r.booking_id = b.id)",
    )
    .bind(now, now - RATING_REMINDER_AFTER_MS)
    .all<Record<string, unknown>>();
  let sent = 0;
  let failed = 0;
  for (const row of rows.results) {
    const bookingId = rowString(row, "id");
    let driverName: string | null = null;
    try {
      const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
        s1?: { displayName?: string } | null;
      } | null;
      driverName = snapshot?.s1?.displayName ?? null;
    } catch {
      driverName = null;
    }
    try {
      /* M-20+M-43 (أمر 26/12/2026): العلامة والإشعار معاً في معاملة لكل
       * حجز — معطوب واحد لا يمنع تذكيرات الباقين ويُحتسب فاشلاً. */
      const applied = await withDbTransaction(db, async tx => {
        const result = await tx
          .prepare(
            "UPDATE delivery_booking SET rating_reminded_at = ? WHERE id = ? AND rating_reminded_at IS NULL",
          )
          .bind(now, bookingId)
          .run();
        if (Number(result.meta.changes ?? 0) === 0) return false; // سباق/تكرار تشغيل — بلا ازدواج
        // «كيف كان {السائق}؟ قيّمه قبل {الوقت}.» — الوقت نهاية النافذة صيغة ساعة.
        const windowEnd = Number(row.rating_window_until ?? now);
        const untilText = new Date(windowEnd).toLocaleTimeString("ar-JO", {
          hour: "numeric",
          minute: "2-digit",
        });
        await notifyDeliveryV2(
          tx,
          {
            identityId: rowString(row, "requester_identity_id"),
            type: "dv2_o_rate_reminder",
            targetPath: DELIVERY_V2_TARGETS.ownerBookings,
            payload: { driver: driverName, time: untilText, bookingNo: rowNumber(row, "booking_no") },
            idempotencyKey: `dv2_o_rate_reminder:${bookingId}`,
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
        `delivery rule remind_rating failed booking_no=${rowNumber(row, "booking_no")} name=${errorName}`,
      );
    }
  }
  return { sent, failed };
}
