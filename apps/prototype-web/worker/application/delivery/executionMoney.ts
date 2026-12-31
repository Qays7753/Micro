/**
 * Delivery v2 execution money (delivery plan part 3ج — التنفيذ والإغلاق
 * والمال؛ spec §8 O-15 المبالغ لدى السائقين, ر-ص9 التسوية, قرار 6 المبلغ
 * «بحسب صاحب المشروع», قرار 13 الرصيد السالب): the settlement net per
 * booking (المبلغ المستلم − الأجرة المخصومة), the owner's O-15 balance
 * reads (per driver, positive and negative sections, and the recently
 * settled disclosure), and the settlement-preview line both money sheets
 * render from the server («سطر النتيجة يأتي من الخادم»).
 *
 * Binding rules this module keeps:
 *  - «هذه المبالغ لا تنتقل إلى مانج ولا تأتي منه» (0.6): every read and
 *    write stays inside delivery_booking's cod columns; no mango table is
 *    touched anywhere in this module.
 *  - «يجب أن يضغط الاثنان» (ر-ص9/5): the balance closes only when BOTH
 *    cod_handed_at and cod_confirmed_at are set — either order.
 *  - «الرصيد السالب... لا يدخل في مجموع "لدى السائقين"» (قرار 13).
 *  - Money is TEXT minor units; all arithmetic is BigInt — never Number.
 *  - المبالغ المحسوبة من الخادم وحده (plan §1 rule 9): the interface only
 *    renders what these functions return.
 */

import { rowNumber, rowString, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { optionalTime } from "./executionRules.ts";

/** الصافي: المبلغ المستلم − الأجرة المخصومة (قرار وضع الأجرة «يخصمها
 * السائق من المبلغ» وحدها تُخصم؛ «أدفعها أنا» تُدفع خارج التطبيق — D-11). */
export function codNetMinor(receivedMinor: string, fareMode: string, fareMinor: string): string {
  const received = BigInt(receivedMinor);
  const deducted = fareMode === "driver_deducts" ? BigInt(fareMinor) : 0n;
  return String(received - deducted);
}

export type MoneyHandedState = "not_handed" | "handed" | "awaiting_driver" | "settled";

export interface BookingMoneyView {
  bookingId: string;
  bookingNo: number;
  createdAt: number;
  /** المستلم عند التسليم (اسم جهة الاتصال) — O-15 صف السائق. */
  recipientName: string | null;
  fareMinor: string | null;
  fareMode: "owner_pays" | "driver_deducts" | null;
  receivedMinor: string;
  recordedBy: "driver" | "owner";
  notReceivedReason: string | null;
  netMinor: string;
  state: MoneyHandedState;
  handedAt: number | null;
  confirmedAt: number | null;
}

interface MoneyRow {
  id: string;
  booking_no: number;
  created_at: number;
  payload_json: string;
  agreed_fare_minor: string | null;
  cod_received_minor: string;
  cod_not_received_reason: string | null;
  cod_recorded_by: string;
  cod_handed_at: number | null;
  cod_confirmed_at: number | null;
  fareMode: "owner_pays" | "driver_deducts";
  recipientName: string | null;
}

function mapMoneyRow(row: Record<string, unknown>): MoneyRow {
  let fareMode: "owner_pays" | "driver_deducts" = "owner_pays";
  let recipientName: string | null = null;
  try {
    const payload = JSON.parse(String(row.payload_json ?? "{}")) as {
      draft?: { cod?: { fareMode?: string } | null; contactPerson?: { name?: string } | null };
    };
    if (payload.draft?.cod?.fareMode === "driver_deducts") fareMode = "driver_deducts";
    recipientName = payload.draft?.contactPerson?.name ?? null;
  } catch {
    fareMode = "owner_pays";
  }
  return {
    id: rowString(row, "id"),
    booking_no: rowNumber(row, "booking_no"),
    created_at: rowNumber(row, "created_at"),
    payload_json: String(row.payload_json ?? "{}"),
    agreed_fare_minor:
      row.agreed_fare_minor === null || row.agreed_fare_minor === undefined
        ? null
        : String(row.agreed_fare_minor),
    cod_received_minor: String(row.cod_received_minor ?? "0"),
    cod_not_received_reason:
      row.cod_not_received_reason === null || row.cod_not_received_reason === undefined
        ? null
        : String(row.cod_not_received_reason),
    cod_recorded_by: String(row.cod_recorded_by ?? "driver"),
    cod_handed_at: optionalTime(row, "cod_handed_at"),
    cod_confirmed_at: optionalTime(row, "cod_confirmed_at"),
    fareMode,
    recipientName,
  };
}

function moneyViewOf(row: MoneyRow): BookingMoneyView {
  const handed = row.cod_handed_at !== null;
  const confirmed = row.cod_confirmed_at !== null;
  const state: MoneyHandedState =
    handed && confirmed ? "settled" : handed ? "handed" : confirmed ? "awaiting_driver" : "not_handed";
  const netMinor =
    row.agreed_fare_minor !== null
      ? codNetMinor(row.cod_received_minor, row.fareMode, row.agreed_fare_minor)
      : row.cod_received_minor;
  return {
    bookingId: row.id,
    bookingNo: row.booking_no,
    createdAt: row.created_at,
    recipientName: row.recipientName,
    fareMinor: row.agreed_fare_minor,
    fareMode: row.fareMode,
    receivedMinor: row.cod_received_minor,
    recordedBy: row.cod_recorded_by === "owner" ? "owner" : "driver",
    notReceivedReason: row.cod_not_received_reason,
    netMinor,
    state,
    handedAt: row.cod_handed_at,
    confirmedAt: row.cod_confirmed_at,
  };
}

/** صافي حجز واحد من صف الحجز — codNetMinor نفسها بالضبط التي تراها شاشة
 * صاحب المشروع (O-15). أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ2): تجميع
 * سجل السائق (A-06 «المبالغ») يمرّ من هنا أيضًا فلا معادلة ثانية. */
export function bookingNetMinorOfRow(row: Record<string, unknown>): string {
  return moneyViewOf(mapMoneyRow(row)).netMinor;
}

const SETTLED_WINDOW_DAYS = 30;

/** O-15: مبالغ لدى السائقين — بالموجب قسم «لدى السائقين»، وبالسالب قسم
 * «مبالغ عليك للسائقين» المنفصل (قرار 13)، والمجموع بالموجب وحده. */
export interface DriverBalanceRow {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  netMinor: string;
  bookingsCount: number;
}

export interface OwnerBalancesView {
  totalMinor: string;
  driversCount: number;
  drivers: DriverBalanceRow[];
  negativeDrivers: DriverBalanceRow[];
  recentlySettled: BookingMoneyView[];
}

export async function listOwnerDriverBalances(db: Db, projectId: string): Promise<OwnerBalancesView> {
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.created_at, b.payload_json, b.agreed_fare_minor, b.cod_received_minor, " +
        "b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, b.cod_confirmed_at, " +
        "d.id AS driver_profile_id, d.driver_no, d.v2_last_submitted_json AS driver_json " +
        "FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id " +
        "WHERE b.project_id = ? AND b.cod_received_minor IS NOT NULL AND NOT (b.cod_handed_at IS NOT NULL AND b.cod_confirmed_at IS NOT NULL) " +
        "ORDER BY b.created_at ASC",
    )
    .bind(projectId)
    .all<Record<string, unknown>>();
  const byDriver = new Map<string, { net: bigint; count: number; row: Record<string, unknown> }>();
  for (const raw of rows.results) {
    const driverId = rowString(raw, "driver_profile_id");
    const net = BigInt(bookingNetMinorOfRow(raw));
    const entry = byDriver.get(driverId) ?? { net: 0n, count: 0, row: raw };
    entry.net += net;
    entry.count += 1;
    byDriver.set(driverId, entry);
  }
  const displayNameOf = (raw: Record<string, unknown>): string | null => {
    try {
      const snapshot = JSON.parse(String(raw.driver_json ?? "null")) as {
        s1?: { displayName?: string } | null;
      } | null;
      return snapshot?.s1?.displayName ?? null;
    } catch {
      return null;
    }
  };
  const toRow = (
    driverId: string,
    entry: { net: bigint; count: number; row: Record<string, unknown> },
  ): DriverBalanceRow => ({
    driverProfileId: driverId,
    driverNo:
      entry.row.driver_no === null || entry.row.driver_no === undefined
        ? null
        : rowNumber(entry.row, "driver_no"),
    displayName: displayNameOf(entry.row),
    netMinor: String(entry.net),
    bookingsCount: entry.count,
  });
  const all = [...byDriver.entries()].map(([driverId, entry]) => toRow(driverId, entry));
  const positive = all.filter(row => BigInt(row.netMinor) > 0n);
  const negative = all.filter(row => BigInt(row.netMinor) < 0n);
  positive.sort((a, b) => (BigInt(b.netMinor) > BigInt(a.netMinor) ? 1 : -1));
  const settledRows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.created_at, b.payload_json, b.agreed_fare_minor, b.cod_received_minor, " +
        "b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, b.cod_confirmed_at " +
        "FROM delivery_booking b WHERE b.project_id = ? AND b.cod_received_minor IS NOT NULL AND " +
        "b.cod_handed_at IS NOT NULL AND b.cod_confirmed_at IS NOT NULL AND b.cod_confirmed_at > ? " +
        "ORDER BY b.cod_confirmed_at DESC",
    )
    .bind(projectId, Date.now() - SETTLED_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    .all<Record<string, unknown>>();
  return {
    totalMinor: String(positive.reduce((sum, row) => sum + BigInt(row.netMinor), 0n)),
    driversCount: positive.length,
    drivers: positive,
    negativeDrivers: negative,
    recentlySettled: settledRows.results.map(raw => moneyViewOf(mapMoneyRow(raw))),
  };
}

/** صفحة السائق في O-15: الحجوزات غير المسوّاة مع الصافي وحالته ووسيلة
 * التواصل (13.4.3 تُركّب في الواجهة من رقم السائق). */
export interface DriverBalanceDetail {
  driver: {
    driverProfileId: string;
    driverNo: number | null;
    displayName: string | null;
    phone: string | null;
  };
  netMinor: string;
  bookings: BookingMoneyView[];
}

export async function getDriverBalanceDetail(
  db: Db,
  projectId: string,
  driverProfileId: string,
): Promise<DriverBalanceDetail> {
  const driverRow = await db
    .prepare("SELECT id, driver_no, v2_last_submitted_json FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (driverRow === null) throw new HttpError(404, "not_found", { reason: "driver_not_found" });
  const rows = await db
    .prepare(
      "SELECT b.id, b.booking_no, b.created_at, b.payload_json, b.agreed_fare_minor, b.cod_received_minor, " +
        "b.cod_not_received_reason, b.cod_recorded_by, b.cod_handed_at, b.cod_confirmed_at " +
        "FROM delivery_booking b WHERE b.project_id = ? AND b.driver_profile_id = ? AND b.cod_received_minor IS NOT NULL " +
        "AND NOT (b.cod_handed_at IS NOT NULL AND b.cod_confirmed_at IS NOT NULL) ORDER BY b.created_at ASC",
    )
    .bind(projectId, driverProfileId)
    .all<Record<string, unknown>>();
  let displayName: string | null = null;
  let phone: string | null = null;
  try {
    const snapshot = JSON.parse(String(driverRow.v2_last_submitted_json ?? "null")) as {
      s1?: { displayName?: string; phone?: string } | null;
    } | null;
    displayName = snapshot?.s1?.displayName ?? null;
    phone = snapshot?.s1?.phone ?? null;
  } catch {
    displayName = null;
  }
  const bookings = rows.results.map(raw => moneyViewOf(mapMoneyRow(raw)));
  const net = bookings.reduce((sum, view) => sum + BigInt(view.netMinor), 0n);
  return {
    driver: {
      driverProfileId,
      driverNo:
        driverRow.driver_no === null || driverRow.driver_no === undefined
          ? null
          : rowNumber(driverRow, "driver_no"),
      displayName,
      phone,
    },
    netMinor: String(net),
    bookings,
  };
}
