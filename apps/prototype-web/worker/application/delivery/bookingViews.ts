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
import { HttpError } from "../../http.ts";

interface BookingListRow {
  bookingId: string;
  bookingNo: number;
  status: string;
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
}

const SELECT_LIST =
  "SELECT b.id, b.booking_no, b.status, b.need_type, b.full_day, b.payload_json, b.ready_from, " +
  "b.arrival_start, b.arrival_end, b.pickup_at, b.offered_fare_minor, b.agreed_fare_minor, " +
  "b.cod_amount_minor, b.modified_at, b.created_at, d.v2_last_submitted_json AS driver_json, " +
  "p.name AS project_name FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
  "JOIN network_project p ON p.id = b.project_id";

function mapListRow(row: Record<string, unknown>): BookingListRow {
  let fromGov = "";
  let toGov = "";
  try {
    const payload = JSON.parse(String(row.payload_json ?? "{}")) as {
      draft?: { from?: { governorate?: string }; to?: { governorate?: string } };
    };
    fromGov = payload.draft?.from?.governorate ?? "";
    toGov = payload.draft?.to?.governorate ?? "";
  } catch {
    fromGov = "";
    toGov = "";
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
  return {
    bookingId: rowString(row, "id"),
    bookingNo: rowNumber(row, "booking_no"),
    status: rowString(row, "status"),
    needType: rowString(row, "need_type"),
    fullDay: Number(row.full_day) === 1,
    fromGovernorate: fromGov,
    toGovernorate: toGov,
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
    modifiedAt:
      row.modified_at === null || row.modified_at === undefined ? null : rowNumber(row, "modified_at"),
    createdAt: rowNumber(row, "created_at"),
    driverName,
    projectName:
      row.project_name === null || row.project_name === undefined ? null : String(row.project_name),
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
  const mapped = rows.results.map(mapListRow);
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
  const mapped = rows.results.map(mapListRow);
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
  return rows.results.map(mapListRow);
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
  status: string;
  needType: string;
  fullDay: boolean;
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
  /** لصاحب المشروع: قسم السائق (O-10) — وللسائق: قسم المشروع (D-06). */
  counterpart: {
    kind: "driver" | "project";
    displayName: string | null;
    phone: string | null;
    driverNo: number | null;
    plateNo: string | null;
    projectName: string | null;
  };
  events: BookingEventView[];
  /** قرار 7: تقاطع هذا الطلب مع يوم كامل مؤكد لدى السائق (تنبيه فقط). */
  fullDayOverlap: { projectName: string; start: number; end: number } | null;
  driverStatus: string;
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
      "SELECT b.*, p.owner_identity_id, p.name AS project_name, d.status AS driver_status, " +
        "d.v2_last_submitted_json AS driver_json, d.driver_no FROM delivery_booking b " +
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
  const plateRow = await db
    .prepare("SELECT plate_no FROM driver_vehicle WHERE driver_profile_id = ? LIMIT 1")
    .bind(rowString(row, "driver_profile_id"))
    .first<Record<string, unknown>>();
  const status = rowString(row, "status");
  const postConfirmation = new Set([
    "confirmed",
    "with_driver",
    "delivery_failed",
    "delivered",
    "with_admin",
    "completed",
    "not_completed",
  ]).has(status);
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
  return {
    bookingId,
    bookingNo: rowNumber(row, "booking_no"),
    status,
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
            driverNo:
              row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
            // قرار 17: اللوحة بعد التأكيد فقط
            plateNo: postConfirmation && plateRow !== null ? String(plateRow.plate_no ?? "") || null : null,
            projectName: null,
          }
        : {
            kind: "project",
            displayName: payload.ownerContact?.name ?? null,
            phone: payload.ownerContact?.phone ?? null,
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
  };
}
