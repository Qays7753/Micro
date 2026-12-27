/**
 * Delivery v2 booking read models (delivery plan part 3ب — الدليل والحجز
 * والرد؛ spec §8 O-09/O-10 and §9 D-05/D-06/D-08, §8 O-16): the owner's
 * bookings list, the driver's requests and work agendas, the booking
 * detail shaped per viewer (O-10 for the owner, D-06/D-09 for the driver),
 * and the project's delivery-suspension state the O-16 banner reads.
 *
 * Binding rules this module keeps:
 *  - «الحالة الواحدة لها اسمان بحسب من يرى» (§3.3): the wire carries the
 *    INTERNAL status; the client catalog renders the per-viewer name — the
 *    read model never hard-codes display strings.
 *  - «هاتف السائق للمسجلين فقط» / «بيانات صاحب المشروع تصل السائق مع
 *    الطلب» (§1.3): each viewer's detail exposes ONLY the other party's
 *    contact — never both.
 *  - «اللوحة تظهر بعد التأكيد» (قرار 17): plateNo rides the owner's view
 *    only in the post-confirmation states.
 *  - «تقاطع اليوم الكامل تنبيه فقط لا منع» (قرار 7): the driver's request
 *    detail carries the overlap FACT for the ورقة أ banner — the approval
 *    itself never blocks on it.
 */

import { rowNumber, rowString, type Db } from "../../db/db.ts";
import { nowMs } from "../../clock.ts";
import { HttpError } from "../../http.ts";
import { deriveExecution, OPEN_POST_CONFIRM_STATUSES } from "./executionRules.ts";
import { codNetMinor } from "./executionMoney.ts";
import { getOpenProposal } from "./proposals.ts";

interface BookingListRow {
  bookingId: string;
  bookingNo: number;
  status: string;
  /** الحالة المعروضة المشتقة (خطة §3.3 قاعدة 2) — قد تسبق تخزين المهمة. */
  effectiveStatus: string;
  needType: string;
  fullDay: boolean;
  fromGovernorate: string;
  toGovernorate: string;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  codAmountMinor: string | null;
  modifiedAt: number | null;
  createdAt: number;
  driverName: string | null;
  projectName: string | null;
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
  codFareMode: "owner_pays" | "driver_deducts" | null;
  netMinor: string | null;
  notCompletedReason: string | null;
  statusReason: string | null;
  noShowReportedAt: number | null;
  noShowObjectedAt: number | null;
  noShowSettledAt: number | null;
  closedAt: number | null;
  ratedStars: number | null;
  ratingWindowUntil: number | null;
  closedKind: string | null;
  adminNote: string | null;
  noShowSettled: boolean;
}

const SELECT_LIST =
  "SELECT b.id, b.booking_no, b.status, b.need_type, b.full_day, b.payload_json, b.ready_from, " +
  "b.arrival_start, b.arrival_end, b.pickup_at, b.offered_fare_minor, b.agreed_fare_minor, " +
  "b.cod_amount_minor, b.cod_received_minor, b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, " +
  "b.cod_confirmed_at, b.modified_at, b.created_at, b.driver_responded_at, b.pickup_recorded_at, b.delivered_at, " +
  "b.failed_at, b.failure_reason, b.returned_at, b.not_completed_reason, b.status_reason, b.no_show_reported_at, " +
  "b.no_show_objected_at, b.no_show_settled_at, b.closed_at, b.closed_kind, b.admin_note, " +
  "b.rating_window_until, (SELECT r.stars FROM delivery_rating r WHERE r.booking_id = b.id) AS rated_stars, " +
  "d.v2_last_submitted_json AS driver_json, d.status AS driver_status, p.name AS project_name FROM delivery_booking b " +
  "JOIN driver_profile d ON d.id = b.driver_profile_id JOIN network_project p ON p.id = b.project_id";

/** قناع «مستخدم سابق» — قرار 2026-11-21 (دورة الدور): «السجلات المنتهية التي
 * تخص الطرف الآخر تبقى باسم «مستخدم سابق»» — يظهر على وجه الطالب فقط
 * (وجه السائق نفسه يبقى باسمه). 4ب (08/12/2026): أُنيط بقراءة حالة السائق
 * على دفتر v2 (كان يقرأ من مخطط v1). */
const FORMER_DRIVER_MASK = "مستخدم سابق";

function mapListRow(
  row: Record<string, unknown>,
  now: number,
  viewerKind: "owner" | "driver" = "driver",
): BookingListRow {
  let fromGov = "";
  let toGov = "";
  let codFareMode: "owner_pays" | "driver_deducts" | null = null;
  try {
    const payload = JSON.parse(String(row.payload_json ?? "{}")) as {
      draft?: {
        from?: { governorate?: string };
        to?: { governorate?: string };
        cod?: { fareMode?: string } | null;
      };
    };
    fromGov = payload.draft?.from?.governorate ?? "";
    toGov = payload.draft?.to?.governorate ?? "";
    if (payload.draft?.cod !== null && payload.draft?.cod !== undefined) {
      codFareMode = payload.draft.cod.fareMode === "driver_deducts" ? "driver_deducts" : "owner_pays";
    }
  } catch {
    fromGov = "";
  }
  let driverName: string | null = null;
  try {
    const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
      s1?: { displayName?: string } | null;
    } | null;
    driverName = snapshot?.s1?.displayName ?? null;
  } catch {
    driverName = null;
  }
  /* القناع على وجه صاحب المشروع فقط — قرار دورة الدور (أعلاه). */
  if (viewerKind === "owner" && rowString(row, "driver_status") === "removed") {
    driverName = FORMER_DRIVER_MASK;
  }
  const optional = (column: string): number | null => {
    const value = row[column];
    return value === null || value === undefined ? null : rowNumber(row, column);
  };
  const minor = (column: string): string | null => {
    const value = row[column];
    return value === null || value === undefined ? null : String(value);
  };
  const agreedFareMinor = minor("agreed_fare_minor");
  const codReceivedMinor = minor("cod_received_minor");
  const status = rowString(row, "status");
  const derived = deriveExecution(
    {
      status,
      pickupRecordedAt: optional("pickup_recorded_at"),
      deliveredAt: optional("delivered_at"),
      failedAt: optional("failed_at"),
      arrivalEnd: rowNumber(row, "arrival_end"),
      noShowReportedAt: optional("no_show_reported_at"),
      noShowObjectedAt: optional("no_show_objected_at"),
      noShowSettledAt: optional("no_show_settled_at"),
    },
    now,
  );
  const netMinor =
    codReceivedMinor !== null && agreedFareMinor !== null && codFareMode !== null
      ? codNetMinor(codReceivedMinor, codFareMode, agreedFareMinor)
      : null;
  return {
    bookingId: rowString(row, "id"),
    bookingNo: rowNumber(row, "booking_no"),
    status,
    effectiveStatus: derived.status,
    needType: rowString(row, "need_type"),
    fullDay: Number(row.full_day) === 1,
    fromGovernorate: fromGov,
    toGovernorate: toGov,
    readyFrom: rowNumber(row, "ready_from"),
    arrivalStart: rowNumber(row, "arrival_start"),
    arrivalEnd: rowNumber(row, "arrival_end"),
    pickupAt: optional("pickup_at"),
    offeredFareMinor: minor("offered_fare_minor"),
    agreedFareMinor,
    codAmountMinor: minor("cod_amount_minor"),
    codReceivedMinor,
    codNotReceivedReason: minor("cod_not_received_reason"),
    codRecordedBy: minor("cod_recorded_by"),
    codHandedAt: optional("cod_handed_at"),
    codConfirmedAt: optional("cod_confirmed_at"),
    codFareMode,
    netMinor,
    modifiedAt: optional("modified_at"),
    createdAt: rowNumber(row, "created_at"),
    driverName,
    projectName:
      row.project_name === null || row.project_name === undefined ? null : String(row.project_name),
    pickupRecordedAt: optional("pickup_recorded_at"),
    deliveredAt: optional("delivered_at"),
    failedAt: optional("failed_at"),
    failureReason: minor("failure_reason"),
    returnedAt: optional("returned_at"),
    notCompletedReason: minor("not_completed_reason"),
    statusReason: minor("status_reason"),
    noShowReportedAt: optional("no_show_reported_at"),
    noShowObjectedAt: optional("no_show_objected_at"),
    noShowSettledAt: optional("no_show_settled_at"),
    closedAt: optional("closed_at"),
    closedKind: minor("closed_kind"),
    ratedStars: row.rating_stars === null || row.rating_stars === undefined ? null : Number(row.rating_stars),
    ratingWindowUntil: optional("rating_window_until"),
    adminNote: minor("admin_note"),
    noShowSettled: derived.noShowSettled,
  };
}

/* ─── O-16: حالة إيقاف حجز التوصيل للمشروع ───────────────────────────── */

export interface ProjectDeliveryState {
  suspended: boolean;
  reason: string | null;
  suspendedAt: number | null;
}

export async function readProjectDeliveryState(db: Db, projectId: string): Promise<ProjectDeliveryState> {
  const row = await db
    .prepare("SELECT delivery_suspended_reason, delivery_suspended_at FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "project_not_found" });
  return {
    suspended: row.delivery_suspended_at !== null && row.delivery_suspended_at !== undefined,
    reason:
      row.delivery_suspended_reason === null || row.delivery_suspended_reason === undefined
        ? null
        : String(row.delivery_suspended_reason),
    suspendedAt:
      row.delivery_suspended_at === null || row.delivery_suspended_at === undefined
        ? null
        : rowNumber(row, "delivery_suspended_at"),
  };
}

/* ─── O-09: حجوزاتي (بانتظار قرارك + القادمة + المنتهية) ─────────────── */

export interface OwnerBookingsView {
  waitingDecision: BookingListRow[];
  upcoming: BookingListRow[];
  ended: BookingListRow[];
  matched: BookingListRow[] | null;
}

export async function listOwnerBookings(
  db: Db,
  projectId: string,
  query: string | null,
): Promise<OwnerBookingsView> {
  const like = query === null ? null : `%${query.trim()}%`;
  const rows = await db
    .prepare(
      `${SELECT_LIST} WHERE b.project_id = ? ${like === null ? "" : "AND (CAST(b.booking_no AS TEXT) LIKE ? OR d.v2_last_submitted_json LIKE ? OR b.payload_json LIKE ?)"} ` +
        "ORDER BY b.arrival_start ASC, b.created_at ASC",
    )
    .bind(...(like === null ? [projectId] : [projectId, like, like, like]))
    .all<Record<string, unknown>>();
  /* وجه صاحب المشروع: القناع «مستخدم سابق» على سجلات السائق المُزال. */
  const mapped = rows.results.map(row => mapListRow(row, nowMs(), "owner"));
  const waitingDecision = mapped.filter(row => row.status === "awaiting_price_approval");
  const upcomingStatuses = new Set([
    "awaiting_driver",
    "awaiting_price_approval",
    "confirmed",
    "with_driver",
    "delivery_failed",
    "delivered",
    "with_admin",
  ]);
  const upcoming = mapped.filter(row => upcomingStatuses.has(row.status));
  const ended = mapped.filter(row => !upcomingStatuses.has(row.status));
  return { waitingDecision, upcoming, ended, matched: query === null ? null : mapped };
}

/* ─── D-05: الطلبات (بانتظار السائق) + بانتظار موافقتهم ──────────────── */

export interface DriverRequestsView {
  newRequests: BookingListRow[];
  awaitingOwnerPrice: BookingListRow[];
}

export async function listDriverRequests(db: Db, driverProfileId: string): Promise<DriverRequestsView> {
  const rows = await db
    .prepare(
      `${SELECT_LIST} WHERE b.driver_profile_id = ? AND b.status IN ('awaiting_driver', 'awaiting_price_approval') ` +
        "ORDER BY b.arrival_start ASC, b.created_at ASC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  /* وجه السائق نفسه: بلا قناع — يبقى باسمه. */
  const mapped = rows.results.map(row => mapListRow(row, nowMs(), "driver"));
  return {
    newRequests: mapped.filter(row => row.status === "awaiting_driver"),
    awaitingOwnerPrice: mapped.filter(row => row.status === "awaiting_price_approval"),
  };
}

/* ─── D-08: عملي (المؤكدة — والباقي حالات 3ج تُفتح معها) ─────────────── */

export async function listDriverWork(db: Db, driverProfileId: string): Promise<BookingListRow[]> {
  const rows = await db
    .prepare(
      `${SELECT_LIST} WHERE b.driver_profile_id = ? AND b.status IN ('confirmed', 'with_driver', 'delivery_failed', 'delivered', 'with_admin') ` +
        "ORDER BY b.pickup_at ASC, b.arrival_start ASC",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  return rows.results.map(row => mapListRow(row, nowMs(), "driver"));
}

/* ─── O-10/D-06/D-09: تفاصيل الحجز بحسب الناظر ───────────────────────── */

export interface BookingEventView {
  id: number;
  actorKind: string;
  eventType: string;
  detailJson: string | null;
  createdAt: number;
}

export interface BookingDetailView {
  bookingId: string;
  bookingNo: number;
  /* M-16 (أمر 27/12/2026): معرّف المشروع يعود مع بيانات الحجز من الخادم
   * — أزرار التفاصيل تعمل على مشروع ذلك الحجز لا على تخمين أول مشروع. */
  projectId: string;
  status: string;
  needType: string;
  fullDay: boolean;
  /* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5، 09/12/2026): اسما الفاعلين
   * لأسطر السجل الدائم (جمل 13.5 تحمل {السائق} و{المشروع}) — القيمتان
   * محمّلتان أصلًا في سطر القراءة (driver_json/project_name)؛ القناع
   * نفسه ينطبق على الاسم كما في counterpart. */
  driverName: string | null;
  projectName: string;
  draft: {
    from: { governorate: string; area: string; description: string };
    to: { governorate: string; area: string; description: string };
    contactPerson: { name: string; phone: string } | null;
    load: {
      loadClass: string | null;
      weightBand: string | null;
      pieceCount: number | null;
      description: string | null;
    } | null;
    cod: { amountMinor: string; fareMode: string } | null;
    notes: string | null;
  };
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  codAmountMinor: string | null;
  codFareMode: string | null;
  modifiedAt: number | null;
  apologyReason: string | null;
  createdAt: number;
  /** 3ج — الحالة المعروضة المشتقة (خطة §3.3 قاعدة 2) و«ثبتت» (قرار 18). */
  effectiveStatus: string;
  noShowSettled: boolean;
  ratedStars: number | null;
  ratingWindowUntil: number | null;
  execution: {
    pickupRecordedAt: number | null;
    deliveredAt: number | null;
    failedAt: number | null;
    failureReason: string | null;
    returnedAt: number | null;
    notCompletedReason: string | null;
    statusReason: string | null;
    noShowReportedAt: number | null;
    noShowObjectedAt: number | null;
    noShowSettledAt: number | null;
    closedAt: number | null;
    closedKind: string | null;
    adminNote: string | null;
  };
  money: {
    receivedMinor: string | null;
    notReceivedReason: string | null;
    recordedBy: string | null;
    handedAt: number | null;
    confirmedAt: number | null;
    netMinor: string | null;
  };
  /** لصاحب المشروع: قسم السائق (O-10) — وللسائق: قسم المشروع (D-06). */
  counterpart: {
    kind: "driver" | "project";
    displayName: string | null;
    phone: string | null;
    driverProfileId: string | null;
    driverNo: number | null;
    plateNo: string | null;
    projectName: string | null;
  };
  events: BookingEventView[];
  /** قرار 7: تقاطع هذا الطلب مع يوم كامل مؤكد لدى السائق (تنبيه فقط). */
  fullDayOverlap: { projectName: string; start: number; end: number } | null;
  driverStatus: string;
  /** 4أ/G-08: قسم الاقتراح المفتوح (2.2.6) — null حين لا اقتراح.
   *  يراه الطرفان؛ الطرف المقترِس يرى «بانتظار الرد» والآخر زرَي الرد. */
  openProposal: {
    fromSide: "owner" | "driver";
    kind: "price" | "schedule" | "price_schedule" | "return_fare";
    proposedFareMinor: string | null;
    proposedArrivalStart: number | null;
    proposedArrivalEnd: number | null;
    proposedPickupAt: number | null;
    createdAt: number;
    expiresAt: number | null;
  } | null;
}

export type BookingViewer =
  { kind: "owner"; ownerIdentityId: string } | { kind: "driver"; driverProfileId: string };

export async function getBookingDetail(
  db: Db,
  bookingId: string,
  viewer: BookingViewer,
): Promise<BookingDetailView> {
  const row = await db
    .prepare(
      "SELECT b.*, p.owner_identity_id, p.id AS project_id, p.name AS project_name, d.status AS driver_status, " +
        "d.v2_last_submitted_json AS driver_json, d.driver_no, " +
        "(SELECT r.stars FROM delivery_rating r WHERE r.booking_id = b.id) AS rated_stars FROM delivery_booking b " +
        "JOIN network_project p ON p.id = b.project_id JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.id = ?",
    )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  const projectIdOwner = rowString(row, "owner_identity_id");
  if (viewer.kind === "owner" && viewer.ownerIdentityId !== projectIdOwner) {
    throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  }
  if (viewer.kind === "driver" && viewer.driverProfileId !== rowString(row, "driver_profile_id")) {
    throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  }
  let payload: {
    draft?: {
      from: { governorate: string; area: string; description: string };
      to: { governorate: string; area: string; description: string };
      contactPerson?: { name: string; phone: string } | null;
      load?: BookingDetailView["draft"]["load"];
      cod?: { amountMinor: string; fareMode: string } | null;
      notes?: string | null;
    };
    ownerContact?: { name: string | null; phone: string | null };
  } = {};
  try {
    payload = JSON.parse(String(row.payload_json ?? "{}"));
  } catch {
    payload = {};
  }
  const draft = payload.draft ?? {
    from: { governorate: "", area: "", description: "" },
    to: { governorate: "", area: "", description: "" },
  };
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
  /* قناع «مستخدم سابق» على تفاصيل الحجز بوجه صاحب المشروع فقط — وبلا أي
   * وسيلة اتصال للسائق المُزال (القناع يغطي الاسم والهاتف معاً). */
  const driverRemoved = rowString(row, "driver_status") === "removed";
  if (viewer.kind === "owner" && driverRemoved) {
    driverName = FORMER_DRIVER_MASK;
    driverPhone = null;
  }
  const plateRow = await db
    .prepare("SELECT plate_no FROM driver_vehicle WHERE driver_profile_id = ? LIMIT 1")
    .bind(rowString(row, "driver_profile_id"))
    .first<Record<string, unknown>>();
  const status = rowString(row, "status");
  // قرار 17: اللوحة في الحالات المفتوحة بعد التأكيد فقط — تختفي حين يُغلق.
  const postConfirmation = OPEN_POST_CONFIRM_STATUSES.includes(status);
  const eventRows = await db
    .prepare(
      "SELECT id, actor_kind, event_type, detail_json, created_at FROM delivery_booking_event " +
        "WHERE booking_id = ? ORDER BY created_at ASC, id ASC",
    )
    .bind(bookingId)
    .all<Record<string, unknown>>();
  let fullDayOverlap: BookingDetailView["fullDayOverlap"] = null;
  if (viewer.kind === "driver" && status === "awaiting_driver") {
    const overlapRow = await db
      .prepare(
        "SELECT b2.arrival_start, b2.arrival_end, p2.name AS project_name FROM delivery_booking b2 " +
          "JOIN network_project p2 ON p2.id = b2.project_id WHERE b2.driver_profile_id = ? AND b2.status = 'confirmed' " +
          "AND b2.full_day = TRUE AND b2.arrival_start <= ? AND b2.arrival_end >= ? LIMIT 1",
      )
      .bind(rowString(row, "driver_profile_id"), rowNumber(row, "arrival_end"), rowNumber(row, "ready_from"))
      .first<Record<string, unknown>>();
    if (overlapRow !== null) {
      fullDayOverlap = {
        projectName: String(overlapRow.project_name),
        start: rowNumber(overlapRow, "arrival_start"),
        end: rowNumber(overlapRow, "arrival_end"),
      };
    }
  }
  const codFareMode = draft.cod?.fareMode ?? null;
  const opt = (column: string): number | null => {
    const value = row[column];
    return value === null || value === undefined ? null : rowNumber(row, column);
  };
  const text = (column: string): string | null => {
    const value = row[column];
    return value === null || value === undefined ? null : String(value);
  };
  const derived = deriveExecution(
    {
      status,
      pickupRecordedAt: opt("pickup_recorded_at"),
      deliveredAt: opt("delivered_at"),
      failedAt: opt("failed_at"),
      arrivalEnd: rowNumber(row, "arrival_end"),
      noShowReportedAt: opt("no_show_reported_at"),
      noShowObjectedAt: opt("no_show_objected_at"),
      noShowSettledAt: opt("no_show_settled_at"),
    },
    nowMs(),
  );
  const receivedMinor = text("cod_received_minor");
  const agreedFareMinorText =
    row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
      ? null
      : String(row.agreed_fare_minor);
  const netMinor =
    receivedMinor !== null && agreedFareMinorText !== null && codFareMode !== null
      ? codNetMinor(receivedMinor, codFareMode, agreedFareMinorText)
      : null;
  let ownerContactName: string | null = payload.ownerContact?.name ?? null;
  let ownerContactPhone: string | null = payload.ownerContact?.phone ?? null;
  if (viewer.kind === "driver") {
    /* قناع «مستخدم سابق» للمالك على وجه السائق — قرار 2026-11-21 (دورة
     * الدور): «السجلات المنتهية التي تخص الطرف الآخر تبقى باسم مستخدم
     * سابق». 4ب (08/12/2026): الصورة v2 — بعد حذف مالك المشروع مساحات
     * عمله كلها (شاهد القبر workspace.deleted_at) لم يعد مستخدماً نشطاً
     * فتُقنّع بياناته لسجلات السائق؛ إن عاد بمساحة نشطة عاد اسمه.
     * 4ج (08/12/2026 — حذف الحساب، الهجرة 0028): مالك v2 قد لا يملك
     * مساحة v1 أصلاً (مشروعه الموحد network_project وحده) فصار القناع
     * يقرأ المساحات والمشاريع الموحدة معاً — لا مساحة نشطة ولا مشروع
     * نشط مع قبر واحد على الأقل (مساحة أو مشروع) = «مستخدم سابق»؛ وإن
     * عاد بأي نشط منهما عاد اسمه. */
    const ownerState = await db
      .prepare(
        "SELECT " +
          "(SELECT COUNT(*) FROM workspace WHERE created_by_identity_id = ? AND deleted_at IS NULL) + " +
          "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL) AS active_n, " +
          "(SELECT COUNT(*) FROM workspace WHERE created_by_identity_id = ? AND deleted_at IS NOT NULL) + " +
          "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NOT NULL) AS deleted_n",
      )
      .bind(
        rowString(row, "requester_identity_id"),
        rowString(row, "requester_identity_id"),
        rowString(row, "requester_identity_id"),
        rowString(row, "requester_identity_id"),
      )
      .first<{ active_n: number; deleted_n: number }>();
    const ownerIsFormerUser =
      ownerState !== null && Number(ownerState.active_n) === 0 && Number(ownerState.deleted_n) > 0;
    if (ownerIsFormerUser) {
      ownerContactName = FORMER_DRIVER_MASK;
      ownerContactPhone = null;
    }
  }
  return {
    bookingId,
    bookingNo: rowNumber(row, "booking_no"),
    projectId: rowString(row, "project_id"),
    status,
    driverName,
    projectName: String(row.project_name ?? ""),
    effectiveStatus: derived.status,
    noShowSettled: derived.noShowSettled,
    ratedStars: row.rated_stars === null || row.rated_stars === undefined ? null : Number(row.rated_stars),
    ratingWindowUntil: opt("rating_window_until"),
    execution: {
      pickupRecordedAt: opt("pickup_recorded_at"),
      deliveredAt: opt("delivered_at"),
      failedAt: opt("failed_at"),
      failureReason: text("failure_reason"),
      returnedAt: opt("returned_at"),
      notCompletedReason: text("not_completed_reason"),
      statusReason: text("status_reason"),
      noShowReportedAt: opt("no_show_reported_at"),
      noShowObjectedAt: opt("no_show_objected_at"),
      noShowSettledAt: opt("no_show_settled_at"),
      closedAt: opt("closed_at"),
      closedKind: text("closed_kind"),
      adminNote: text("admin_note"),
    },
    money: {
      receivedMinor,
      notReceivedReason: text("cod_not_received_reason"),
      recordedBy: text("cod_recorded_by"),
      handedAt: opt("cod_handed_at"),
      confirmedAt: opt("cod_confirmed_at"),
      netMinor,
    },
    needType: rowString(row, "need_type"),
    fullDay: Number(row.full_day) === 1,
    draft: {
      from: draft.from,
      to: draft.to,
      contactPerson: draft.contactPerson ?? null,
      load: draft.load ?? null,
      cod: draft.cod ?? null,
      notes: draft.notes ?? null,
    },
    readyFrom: rowNumber(row, "ready_from"),
    arrivalStart: rowNumber(row, "arrival_start"),
    arrivalEnd: rowNumber(row, "arrival_end"),
    pickupAt: row.pickup_at === null || row.pickup_at === undefined ? null : rowNumber(row, "pickup_at"),
    offeredFareMinor:
      row.offered_fare_minor === null || row.offered_fare_minor === undefined
        ? null
        : String(row.offered_fare_minor),
    agreedFareMinor:
      row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
        ? null
        : String(row.agreed_fare_minor),
    codAmountMinor:
      row.cod_amount_minor === null || row.cod_amount_minor === undefined
        ? null
        : String(row.cod_amount_minor),
    codFareMode,
    modifiedAt:
      row.modified_at === null || row.modified_at === undefined ? null : rowNumber(row, "modified_at"),
    apologyReason:
      row.apology_reason === null || row.apology_reason === undefined ? null : String(row.apology_reason),
    createdAt: rowNumber(row, "created_at"),
    counterpart:
      viewer.kind === "owner"
        ? {
            kind: "driver",
            displayName: driverName,
            phone: driverPhone,
            driverProfileId: rowString(row, "driver_profile_id"),
            driverNo:
              row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
            // قرار 17: اللوحة بعد التأكيد فقط
            plateNo: postConfirmation && plateRow !== null ? String(plateRow.plate_no ?? "") || null : null,
            projectName: null,
          }
        : {
            kind: "project",
            displayName: ownerContactName,
            phone: ownerContactPhone,
            driverProfileId: null,
            driverNo: null,
            plateNo: null,
            projectName: String(row.project_name ?? ""),
          },
    events: eventRows.results.map(event => ({
      id: rowNumber(event, "id"),
      actorKind: rowString(event, "actor_kind"),
      eventType: rowString(event, "event_type"),
      detailJson:
        event.detail_json === null || event.detail_json === undefined ? null : String(event.detail_json),
      createdAt: rowNumber(event, "created_at"),
    })),
    fullDayOverlap,
    driverStatus: rowString(row, "driver_status"),
    openProposal: await (async () => {
      const proposal = await getOpenProposal(db, bookingId);
      return proposal === null
        ? null
        : {
            fromSide: proposal.fromSide,
            kind: proposal.kind,
            proposedFareMinor: proposal.proposedFareMinor,
            proposedArrivalStart: proposal.proposedArrivalStart,
            proposedArrivalEnd: proposal.proposedArrivalEnd,
            proposedPickupAt: proposal.proposedPickupAt,
            createdAt: proposal.createdAt,
            expiresAt: proposal.expiresAt,
          };
    })(),
  };
}
