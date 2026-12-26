/**
 * Delivery v2 driver state views (delivery plan part 3أ): قراءة حالة السائق
 * الواحدة الكاملة (D-01 البداية/الاستئناف، D-02 المسودة، D-03 الحالة،
 * D-13 الأقسام) ولوaderها المشتركة (الوثائق والخطوط والأسعار وتغيير الملف
 * المعلق) التي يستهلكها السائق والإدارة معًا.
 */
import { rowNumber, rowString, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import {
  type DriverDraft,
  type DriverProfileStatus,
  type RouteDay,
  type VehicleType,
  type EvidenceCategory,
  loadDriverRow,
  parseDraft,
} from "./driverValidation.ts";
import { parseSnapshot } from "./driverApplication.ts";

export interface DriverEvidenceView {
  id: string;
  category: EvidenceCategory;
  status: string;
  mediaId: string;
  expiresAt: number | null;
}

export interface DriverRouteView {
  id: string;
  fromGovernorate: string;
  toGovernorates: string[];
  days: RouteDay[];
  pickupTime: string;
  pausedWeek: boolean;
}

export interface DriverPriceView {
  id: string;
  fromGovernorate: string;
  toGovernorate: string;
  priceMinor: string;
}

export interface DriverPendingChangeView {
  id: string;
  fields: Record<string, { before: unknown; after: unknown }>;
  createdAt: number;
}

export interface DriverStateView {
  /** null = لم يقدّم بعد (D-01 البداية). */
  application: {
    /* 4ب (08/12/2026): «removed» داخل القيد منذ 0012 — الصادق أن حالة
     * السائق المُزال تُقرأ كما هي (وإعادة التقديم تبدأ طلباً جديداً). */
    status: "draft" | "submitted" | "under_review" | "rejected" | "suspended_new" | "approved" | "removed";
    driverNo: number | null;
    reachedStep: number;
    draft: DriverDraft | null;
    submittedAt: number | null;
    resubmittedAt: number | null;
    rejectedReason: string | null;
    fixSteps: number[];
    suspendedReason: string | null;
  } | null;
  profile: {
    displayName: string | null;
    phone: string | null;
    photoMediaId: string | null;
    vehicleType: VehicleType | null;
    plateNo: string | null;
    homeGovernorate: string | null;
    homeArea: string | null;
    servingGovernorates: string[];
    fullDayEnabled: boolean;
    fullDayPriceMinor: string | null;
    acceptingNew: boolean;
  };
  evidence: DriverEvidenceView[];
  routes: DriverRouteView[];
  prices: DriverPriceView[];
  pendingChange: DriverPendingChangeView | null;
  rejectedChangeReason: string | null;
}

export interface ProfileRow {
  id: string;
  identityId: string;
  status: string;
  driverNo: number | null;
  draftJson: string | null;
  submittedAt: number | null;
  resubmittedAt: number | null;
  reviewReason: string | null;
  fixStepsJson: string | null;
  suspendedReason: string | null;
  displayName: string | null;
  phone: string | null;
  photoMediaId: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  servingJson: string | null;
  fullDayEnabled: number;
  fullDayPriceMinor: string | null;
  nationalIdNo: string | null;
  acceptingNew: number;
}

const PROFILE_COLUMNS =
  "id, identity_id, status, driver_no, v2_draft_json, v2_submitted_at, v2_resubmitted_at, " +
  "review_reason, v2_fix_steps_json, suspended_reason, national_id_no, home_governorate, home_area, " +
  "serving_governorates_json, photo_media_id, full_day_enabled, full_day_price_minor, accepting_new, " +
  "v2_last_submitted_json";

function mapProfileRow(row: Record<string, unknown>): ProfileRow {
  const snapshot = parseSnapshot(
    row.v2_last_submitted_json === null || row.v2_last_submitted_json === undefined
      ? null
      : String(row.v2_last_submitted_json),
  );
  const displayName = snapshot?.s1.displayName ?? null;
  const phone = snapshot?.s1.phone ?? null;
  return {
    id: rowString(row, "id"),
    identityId: rowString(row, "identity_id"),
    status: rowString(row, "status"),
    driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
    draftJson:
      row.v2_draft_json === null || row.v2_draft_json === undefined ? null : String(row.v2_draft_json),
    submittedAt:
      row.v2_submitted_at === null || row.v2_submitted_at === undefined
        ? null
        : rowNumber(row, "v2_submitted_at"),
    resubmittedAt:
      row.v2_resubmitted_at === null || row.v2_resubmitted_at === undefined
        ? null
        : rowNumber(row, "v2_resubmitted_at"),
    reviewReason:
      row.review_reason === null || row.review_reason === undefined ? null : String(row.review_reason),
    fixStepsJson:
      row.v2_fix_steps_json === null || row.v2_fix_steps_json === undefined
        ? null
        : String(row.v2_fix_steps_json),
    suspendedReason:
      row.suspended_reason === null || row.suspended_reason === undefined
        ? null
        : String(row.suspended_reason),
    displayName,
    phone,
    photoMediaId:
      row.photo_media_id === null || row.photo_media_id === undefined ? null : String(row.photo_media_id),
    homeGovernorate:
      row.home_governorate === null || row.home_governorate === undefined
        ? null
        : String(row.home_governorate),
    homeArea: row.home_area === null || row.home_area === undefined ? null : String(row.home_area),
    servingJson:
      row.serving_governorates_json === null || row.serving_governorates_json === undefined
        ? null
        : String(row.serving_governorates_json),
    fullDayEnabled: Number(row.full_day_enabled) === 1 ? 1 : 0,
    fullDayPriceMinor:
      row.full_day_price_minor === null || row.full_day_price_minor === undefined
        ? null
        : String(row.full_day_price_minor),
    nationalIdNo:
      row.national_id_no === null || row.national_id_no === undefined ? null : String(row.national_id_no),
    acceptingNew: Number(row.accepting_new) === 1 ? 1 : 0,
  };
}

export async function loadProfileRow(db: Db, driverProfileId: string): Promise<ProfileRow | null> {
  const row = await db
    .prepare(`SELECT ${PROFILE_COLUMNS} FROM driver_profile WHERE id = ?`)
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return mapProfileRow(row);
}

/** أمر ما قبل الإطلاق 3.6 (SYS-73): حد الدفعة لكل استعلام IN — دفعات محددة
 * لا قائمة معاملات بلا سقف. */
const IN_CHUNK = 200;

function* chunksOf(ids: string[]): Generator<string[]> {
  for (let i = 0; i < ids.length; i += IN_CHUNK) yield ids.slice(i, i + IN_CHUNK);
}

/** أمر ما قبل الإطلاق 3.6 (SYS-73): ملفات كل المرشحين بدفعات IN محددة —
 * بدل استعلام لكل سائق (N+1). نفس خريطة loadProfileRow حرفيًا. */
export async function loadProfileRows(db: Db, driverProfileIds: string[]): Promise<Map<string, ProfileRow>> {
  const out = new Map<string, ProfileRow>();
  for (const chunk of chunksOf(driverProfileIds)) {
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = await db
      .prepare(`SELECT ${PROFILE_COLUMNS} FROM driver_profile WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<Record<string, unknown>>();
    for (const row of rows.results) out.set(rowString(row, "id"), mapProfileRow(row));
  }
  return out;
}

/** أمر ما قبل الإطلاق 3.6 (SYS-73): خطوط كل المرشحين بدفعات IN محددة — نفس
 * ترتيب loadRoutes لكل سائق (created_at). */
export async function loadRoutesForDrivers(
  db: Db,
  driverProfileIds: string[],
): Promise<Map<string, DriverRouteView[]>> {
  const out = new Map<string, DriverRouteView[]>();
  for (const id of driverProfileIds) out.set(id, []);
  for (const chunk of chunksOf(driverProfileIds)) {
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = await db
      .prepare(
        "SELECT id, driver_profile_id, from_governorate, to_governorates_json, days_json, pickup_time, paused_week " +
          `FROM driver_route WHERE driver_profile_id IN (${placeholders}) ORDER BY driver_profile_id, created_at`,
      )
      .bind(...chunk)
      .all<Record<string, unknown>>();
    for (const row of rows.results) {
      const driverId = rowString(row, "driver_profile_id");
      out.set(driverId, [
        ...(out.get(driverId) ?? []),
        {
          id: rowString(row, "id"),
          fromGovernorate: rowString(row, "from_governorate"),
          toGovernorates: parseJsonArray(
            row.to_governorates_json === null ? null : String(row.to_governorates_json),
          ),
          days: parseJsonArray(row.days_json === null ? null : String(row.days_json)) as RouteDay[],
          pickupTime: rowString(row, "pickup_time"),
          pausedWeek: Number(row.paused_week) === 1,
        },
      ]);
    }
  }
  return out;
}

export function parseJsonArray(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function parseNumberArray(raw: string | null): number[] {
  if (raw === null) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((x): x is number => typeof x === "number" && Number.isInteger(x))
      : [];
  } catch {
    return [];
  }
}

export async function loadRoutes(db: Db, driverProfileId: string): Promise<DriverRouteView[]> {
  const rows = await db
    .prepare(
      "SELECT id, from_governorate, to_governorates_json, days_json, pickup_time, paused_week FROM driver_route WHERE driver_profile_id = ? ORDER BY created_at",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: rowString(row, "id"),
    fromGovernorate: rowString(row, "from_governorate"),
    toGovernorates: parseJsonArray(
      row.to_governorates_json === null ? null : String(row.to_governorates_json),
    ),
    days: parseJsonArray(row.days_json === null ? null : String(row.days_json)) as RouteDay[],
    pickupTime: rowString(row, "pickup_time"),
    pausedWeek: Number(row.paused_week) === 1,
  }));
}

export async function loadPrices(db: Db, driverProfileId: string): Promise<DriverPriceView[]> {
  const rows = await db
    .prepare(
      "SELECT id, from_governorate, to_governorate, price_minor FROM driver_route_price WHERE driver_profile_id = ? ORDER BY created_at",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: rowString(row, "id"),
    fromGovernorate: rowString(row, "from_governorate"),
    toGovernorate: rowString(row, "to_governorate"),
    priceMinor: rowString(row, "price_minor"),
  }));
}

export async function loadEvidence(db: Db, driverProfileId: string): Promise<DriverEvidenceView[]> {
  const rows = await db
    .prepare(
      "SELECT id, category, status, media_id, expires_at FROM driver_evidence WHERE driver_profile_id = ?",
    )
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: rowString(row, "id"),
    category: rowString(row, "category") as EvidenceCategory,
    status: rowString(row, "status"),
    mediaId: rowString(row, "media_id"),
    expiresAt: row.expires_at === null || row.expires_at === undefined ? null : rowNumber(row, "expires_at"),
  }));
}

export async function loadPendingChange(
  db: Db,
  driverProfileId: string,
): Promise<{ pending: DriverPendingChangeView | null; rejectedReason: string | null }> {
  const rejectedRow = await db
    .prepare(
      "SELECT reason FROM driver_profile_change WHERE driver_profile_id = ? AND status = 'rejected' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const rejectedReason =
    rejectedRow === null || rejectedRow.reason === null || rejectedRow.reason === undefined
      ? null
      : String(rejectedRow.reason);
  const pendingRow = await db
    .prepare(
      "SELECT id, fields_json, created_at FROM driver_profile_change WHERE driver_profile_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (pendingRow === null) return { pending: null, rejectedReason };
  let fields: Record<string, { before: unknown; after: unknown }> = {};
  try {
    const parsed = JSON.parse(String(pendingRow.fields_json)) as Record<
      string,
      { before: unknown; after: unknown }
    >;
    fields = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    fields = {};
  }
  return {
    pending: {
      id: rowString(pendingRow, "id"),
      fields,
      createdAt: rowNumber(pendingRow, "created_at"),
    },
    rejectedReason,
  };
}

/** M-14 (أمر حماية البيانات والتوصيل 26/12/2026): الحجز «الحي» بمعناه
 * الأوسع — كل حالة غير نهائية (المنتهية: completed, not_completed,
 * cancelled, driver_declined, expired): إزالة دور السائق وحذف الحساب
 * كلاهما يحرس بها (كانت إزالة الدور تحرس الثلاث الأولى فقط فيفوز
 * السائق بإزالة دوره والغرض أو المال معه). */
export const LIVE_BOOKING_STATUSES_SQL =
  "('awaiting_driver','awaiting_price_approval','confirmed','with_driver','delivery_failed','delivered','with_admin')" as const;

/** «السائق المعتمد فقط» — the guard every self-service write applies
 * before touching a driver_profile row. */
export async function requireDriverProfileId(db: Db, identityId: string): Promise<string> {
  const row = await loadDriverRow(db, identityId);
  if (row === null || row.status !== "approved") {
    throw new HttpError(403, "forbidden", { reason: "driver_not_approved" });
  }
  return row.id;
}

/** M-38 (أمر حماية البيانات والتوصيل 26/12/2026): «السائق الموقوف يكمل
 * ما معه» (المواصفة 1147/1264) — حارس أوراق تنفيذ السائق وقراءات عمله
 * وتفاصيل حجوزه حصراً: يقبل approved و suspended_new (عملٌ قائم فقط لا
 * قبول جديد). كل ما عداها (القبول والاقتراح والدليل وتعديل الملف)
 * يبقى على approved عبر requireDriverProfileId؛ ومن أُزيل دوره أو رُفض
 * ممنوع من كل شيء (ليس في المجموعة). */
export async function requireExecutionDriverProfileId(db: Db, identityId: string): Promise<string> {
  const row = await loadDriverRow(db, identityId);
  if (row === null || (row.status !== "approved" && row.status !== "suspended_new")) {
    throw new HttpError(403, "forbidden", { reason: "driver_not_approved" });
  }
  return row.id;
}

/** GET the driver's own full state (D-01's resume line, D-02's draft,
 * D-03's status, D-13's profile sections). */
export async function getDriverState(db: Db, identityId: string): Promise<DriverStateView> {
  const row = await loadDriverRow(db, identityId);
  if (row === null) {
    return {
      application: null,
      profile: {
        displayName: null,
        phone: null,
        photoMediaId: null,
        vehicleType: null,
        plateNo: null,
        homeGovernorate: null,
        homeArea: null,
        servingGovernorates: [],
        fullDayEnabled: false,
        fullDayPriceMinor: null,
        acceptingNew: false,
      },
      evidence: [],
      routes: [],
      prices: [],
      pendingChange: null,
      rejectedChangeReason: null,
    };
  }
  const profile = await loadProfileRow(db, row.id);
  const vehicleRow = await db
    .prepare(
      "SELECT vehicle_type, plate_no FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
    )
    .bind(row.id)
    .first<Record<string, unknown>>();
  const { pending, rejectedReason } = await loadPendingChange(db, row.id);
  const fixSteps = parseNumberArray(row.v2FixStepsJson).filter(value => value >= 1 && value <= 6);
  const draft = parseDraft(row.draftJson);
  return {
    application: {
      status: row.status as NonNullable<DriverStateView["application"]>["status"],
      driverNo: row.driverNo,
      reachedStep: draft?.reached ?? 0,
      draft,
      submittedAt: row.v2SubmittedAt,
      resubmittedAt: row.v2ResubmittedAt,
      rejectedReason: row.status === "rejected" ? row.reviewReason : null,
      fixSteps: row.status === "rejected" ? fixSteps : [],
      suspendedReason: row.status === "suspended_new" ? row.suspendedReason : null,
    },
    profile: {
      displayName: profile?.displayName ?? draft?.s1?.displayName ?? null,
      phone: profile?.phone ?? draft?.s1?.phone ?? null,
      photoMediaId: profile?.photoMediaId ?? draft?.s1?.photoMediaId ?? null,
      vehicleType:
        vehicleRow === null || vehicleRow.vehicle_type === null || vehicleRow.vehicle_type === undefined
          ? (draft?.s2?.vehicleType ?? null)
          : (String(vehicleRow.vehicle_type) as VehicleType),
      plateNo:
        vehicleRow === null || vehicleRow.plate_no === null || vehicleRow.plate_no === undefined
          ? (draft?.s2?.plateNo ?? null)
          : String(vehicleRow.plate_no),
      homeGovernorate: profile?.homeGovernorate ?? draft?.s4?.homeGovernorate ?? null,
      homeArea: profile?.homeArea ?? draft?.s4?.homeArea ?? null,
      servingGovernorates:
        profile !== null && profile.servingJson !== null
          ? parseJsonArray(profile.servingJson)
          : (draft?.s4?.servingGovernorates ?? []),
      fullDayEnabled:
        profile !== null && profile.fullDayEnabled === 1 ? true : (draft?.s7?.fullDayEnabled ?? false),
      fullDayPriceMinor:
        profile?.fullDayPriceMinor !== null && profile?.fullDayPriceMinor !== undefined
          ? profile.fullDayPriceMinor
          : (draft?.s7?.fullDayPriceMinor ?? null),
      acceptingNew: row.acceptingNew,
    },
    evidence: await loadEvidence(db, row.id),
    routes: await loadRoutes(db, row.id),
    prices: await loadPrices(db, row.id),
    pendingChange: pending,
    rejectedChangeReason: rejectedReason,
  };
}

/* ─── D-13 self-service (immediate sections — «تُطبَّق فوراً») ───────────── */
