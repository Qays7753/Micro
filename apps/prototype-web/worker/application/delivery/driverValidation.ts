/**
 * Delivery v2 driver application domain (delivery plan part 3أ — السائق،
 * التقديم والقبول؛ spec §9 screens D-01…D-16 and §10 screens A-01…A-07):
 * the 8-step server-saved application draft (D-02 — decision 11: every step
 * saved on «التالي»), the submission with duplicate detection, the admin
 * review cycle (A-02/A-03/A-04), suspension and reactivation (A-07/A-06),
 * and the driver's own profile editing surfaces (D-13/D-14/D-15/D-16).
 *
 * Binding rules this module keeps:
 *  - «رقم السائق يُعطى عند حفظ الخطوة 1» (D-02) — allocation happens once,
 *    on the first step save, through identifiers.ts alone.
 *  - «الأسعار لكل زوج محافظات وصالحة في الاتجاهين» (D-02.5) — pairs are
 *    stored direction-normalized; «داخل {محافظتك}» is from = to = home.
 *  - «رقم الهوية: كشف التكرار عند التقديم، ويظهر للإدارة» (D-02.1) —
 *    duplicates are DETECTED, never auto-rejected; the admin sees them.
 *  - «كل قرار يصل إلى طرف آخر فيه نص إلزامي… ولا يُحذف» (§10 intro) —
 *    every admin decision writes a permanent delivery_driver_event row and
 *    notifies the driver.
 *  - Money is TEXT minor units everywhere (2أ posture); the only fare
 *    ceiling comes from settings (delivery.max_fare_minor) — no hard-coded
 *    delivery numbers.
 *  - D-003: the database is empty; nothing migrates data.
 */

import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import { allocateDriverNo } from "./identifiers.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import {
  DELIVERY_V2_TARGETS,
  adminApplicationTarget,
  adminProfileChangeTarget,
  notifyDeliveryV2,
} from "./notifications.ts";

/* ─── Closed lists (annex م.1 + §0.5) ─────────────────────────────────── */

export const VEHICLE_TYPES = [
  "motorcycle",
  "sedan",
  "suv",
  "small_van",
  "pickup",
  "large_van",
  "small_truck",
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const ROUTE_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type RouteDay = (typeof ROUTE_DAYS)[number];

export const EVIDENCE_CATEGORIES = ["identity", "license", "vehicle_ownership"] as const;
export type EvidenceCategory = (typeof EVIDENCE_CATEGORIES)[number];

export const DRIVER_PROFILE_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "approved",
  "changes_requested",
  "rejected",
  "suspended_new",
  /* 4ب (08/12/2026): «removed» كان غائباً من القائمة رغم أنه داخل قيد
   * driver_profile_status_check منذ هجرة 0012 (دورة الدور) — يُضاف لتطابق
   * القيد والقائمة (إزالة الدور + إعادة التقديم بعدها). */
  "removed",
] as const;
export type DriverProfileStatus = (typeof DRIVER_PROFILE_STATUSES)[number];

/** قائمة المحافظات الاثنتا عشرة (م.5/دومين market) — تصدير مشترك. */
/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 3): قائمة
 * المحافظات الأردنية الاثنتا عشرة انتقلت من domain/market.ts
 * المحذوف (السوق القديم حُذف معه) — التوصيل مستهلكها
 * الحي الوحيد الآن. */
const JORDAN_GOVERNORATES = [
  "عمان",
  "إربد",
  "الزرقاء",
  "البلقاء",
  "المفرق",
  "العقبة",
  "جرش",
  "عجلون",
  "مادبا",
  "الكرك",
  "الطفيلة",
  "معان",
] as const;
export const JORDAN_GOVERNORATES_LIST: readonly string[] = JORDAN_GOVERNORATES;

/* ─── Draft shape (driver_profile.v2_draft_json) ────────────────────────── */

export interface DriverDraftStep1 {
  /** الاسم بالعربية — كلمتان بحروف عربية على الأقل (D-02.1). */
  displayName: string;
  /** الهاتف بصيغة دولية بلا + (9627XXXXXXXX) — يصير رقم الحساب بعد القبول. */
  phone: string;
  /** الرقم الوطني — 10 أرقام، للإدارة فقط (D-02.1). */
  nationalIdNo: string;
  /** الصورة الشخصية — media id بغرض driver_photo (D-02.1). */
  photoMediaId: string;
}

export interface DriverDraftStep2 {
  vehicleType: VehicleType;
  /** رقم اللوحة الأردنية «12-34567» (D-02.2 — قرار 17: متأخر الظهور). */
  plateNo: string;
}

export interface DriverDraftStep3 {
  /** media id لكل وثيقة بغرض driver_evidence (D-02.3). */
  evidence: Record<EvidenceCategory, string>;
}

export interface DriverDraftStep4 {
  homeGovernorate: string;
  homeArea: string;
  servingGovernorates: string[];
}

export interface DriverDraftPrice {
  fromGovernorate: string;
  toGovernorate: string;
  /** TEXT minor units (D-02.5). */
  priceMinor: string;
}

export interface DriverDraftRoute {
  fromGovernorate: string;
  toGovernorates: string[];
  days: RouteDay[];
  /** «HH:MM» 24h (D-15). */
  pickupTime: string;
}

export interface DriverDraftStep5 {
  prices: DriverDraftPrice[];
}

export interface DriverDraftStep6 {
  routes: DriverDraftRoute[];
}

export interface DriverDraftStep7 {
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
}

export interface DriverDraft {
  v: 1;
  /** أعلى خطوة وصلها التقديم (D-01 «وصلت إلى الخطوة {N} من 8»). */
  reached: number;
  s1?: DriverDraftStep1;
  s2?: DriverDraftStep2;
  s3?: DriverDraftStep3;
  s4?: DriverDraftStep4;
  s5?: DriverDraftPrice[];
  s6?: DriverDraftRoute[];
  s7?: DriverDraftStep7;
}

export function parseDraft(raw: string | null): DriverDraft | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as DriverDraft;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/* ─── Field validation (server-side, mirroring the spec's error texts) ──── */

const ARABIC_LETTER = /[\u0621-\u064A]/;

export function validateDisplayName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length < 2 || !words.every(word => ARABIC_LETTER.test(word))) {
    throw new HttpError(400, "bad_request", { field: "displayName", rule: "name_arabic_two_words" });
  }
  return name;
}

export function validatePhone(raw: unknown): string {
  const phone = typeof raw === "string" ? raw.replace(/[\s-]/g, "") : "";
  if (!/^9627\d{8}$/.test(phone)) {
    throw new HttpError(400, "bad_request", { field: "phone", rule: "phone_jordan" });
  }
  return phone;
}

export function validateNationalIdNo(raw: unknown): string {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{10}$/.test(id)) {
    throw new HttpError(400, "bad_request", { field: "nationalIdNo", rule: "national_ten_digits" });
  }
  return id;
}

export function validatePlateNo(raw: unknown): string {
  const plate = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{1,3}-\d{4,6}$/.test(plate)) {
    throw new HttpError(400, "bad_request", { field: "plateNo", rule: "plate_format" });
  }
  return plate;
}

export function validateGovernorate(raw: unknown, field: string): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!JORDAN_GOVERNORATES_LIST.includes(value)) {
    throw new HttpError(400, "bad_request", { field, rule: "governorate_closed_list" });
  }
  return value;
}

export function validateHomeArea(raw: unknown): string {
  const area = typeof raw === "string" ? raw.trim() : "";
  if (area.length < 2 || area.length > 40) {
    throw new HttpError(400, "bad_request", { field: "homeArea", rule: "area_length" });
  }
  return area;
}

export function validateVehicleType(raw: unknown): VehicleType {
  if (typeof raw !== "string" || !(VEHICLE_TYPES as readonly string[]).includes(raw)) {
    throw new HttpError(400, "bad_request", { field: "vehicleType", rule: "vehicle_type_closed_list" });
  }
  return raw as VehicleType;
}

/** Direction-normalized pair: the unordered province pair stored once
 * (D-02.5 «كل سعر للاتجاهين») — home price is from = to = home. */
export function normalizePair(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

/** Price validation with the settings ceiling (maxFareMinor — 0.5):
 * positive integer minor units as TEXT, within the admin-settable cap. */
export async function validatePriceMinor(db: Db, raw: unknown, field: string): Promise<string> {
  const value = typeof raw === "string" ? raw.trim() : String(raw ?? "");
  if (!/^\d{1,10}$/.test(value) || Number(value) <= 0) {
    throw new HttpError(400, "bad_request", { field, rule: "price_positive" });
  }
  const { maxFareMinor } = await readDeliveryV2Settings(db);
  if (Number(value) > maxFareMinor) {
    throw new HttpError(400, "bad_request", { field, rule: "price_above_max" });
  }
  return value;
}

export function validatePickupTime(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new HttpError(400, "bad_request", { field: "pickupTime", rule: "time_format" });
  }
  return value;
}

export function validateRouteDays(raw: unknown): RouteDay[] {
  const days = Array.isArray(raw)
    ? raw.filter((d): d is RouteDay => typeof d === "string" && (ROUTE_DAYS as readonly string[]).includes(d))
    : [];
  if (days.length === 0) {
    throw new HttpError(400, "bad_request", { field: "days", rule: "days_min_one" });
  }
  return [...new Set(days)];
}

export async function requireOwnedMedia(
  db: Db,
  identityId: string,
  mediaId: unknown,
  purpose: "driver_photo" | "driver_evidence",
  field: string,
): Promise<string> {
  const id = typeof mediaId === "string" && mediaId.length > 0 ? mediaId : null;
  if (!id) throw new HttpError(400, "bad_request", { field, rule: "required" });
  const media = await db
    .prepare("SELECT id, owner_identity_id, purpose FROM media_object WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!media || String(media.owner_identity_id) !== identityId || String(media.purpose) !== purpose) {
    throw new HttpError(404, "not_found", { field });
  }
  return id;
}

/* ─── The driver row (latest per identity — the v1 posture) ─────────────── */

export interface DriverRow {
  id: string;
  identityId: string;
  status: DriverProfileStatus;
  driverNo: number | null;
  draftJson: string | null;
  v2SubmittedAt: number | null;
  v2ResubmittedAt: number | null;
  v2ChangedJson: string | null;
  v2LastSubmittedJson: string | null;
  v2FixStepsJson: string | null;
  reviewReason: string | null;
  suspendedReason: string | null;
  acceptingNew: boolean;
  createdAt: number;
}

export async function loadDriverRow(db: Db, identityId: string): Promise<DriverRow | null> {
  const row = await db
    .prepare(
      "SELECT id, identity_id, status, driver_no, v2_draft_json, v2_submitted_at, v2_resubmitted_at, " +
        "v2_changed_json, v2_last_submitted_json, v2_fix_steps_json, review_reason, suspended_reason, " +
        "accepting_new, created_at FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return {
    id: rowString(row, "id"),
    identityId: rowString(row, "identity_id"),
    status: rowString(row, "status") as DriverProfileStatus,
    driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
    draftJson:
      row.v2_draft_json === null || row.v2_draft_json === undefined ? null : String(row.v2_draft_json),
    v2SubmittedAt:
      row.v2_submitted_at === null || row.v2_submitted_at === undefined
        ? null
        : rowNumber(row, "v2_submitted_at"),
    v2ResubmittedAt:
      row.v2_resubmitted_at === null || row.v2_resubmitted_at === undefined
        ? null
        : rowNumber(row, "v2_resubmitted_at"),
    v2ChangedJson:
      row.v2_changed_json === null || row.v2_changed_json === undefined ? null : String(row.v2_changed_json),
    v2LastSubmittedJson:
      row.v2_last_submitted_json === null || row.v2_last_submitted_json === undefined
        ? null
        : String(row.v2_last_submitted_json),
    v2FixStepsJson:
      row.v2_fix_steps_json === null || row.v2_fix_steps_json === undefined
        ? null
        : String(row.v2_fix_steps_json),
    reviewReason:
      row.review_reason === null || row.review_reason === undefined ? null : String(row.review_reason),
    suspendedReason:
      row.suspended_reason === null || row.suspended_reason === undefined
        ? null
        : String(row.suspended_reason),
    acceptingNew: Number(row.accepting_new) === 1,
    createdAt: rowNumber(row, "created_at"),
  };
}

/** Permanent driver event (A-06 «السجل… لا يُحذف منه شيء» — §10 intro). */
export async function driverEvent(
  db: Db,
  driverProfileId: string,
  actorKind: "driver" | "admin" | "system",
  actorIdentityId: string | null,
  eventType: string,
  detail: Record<string, unknown>,
  now: number,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO delivery_driver_event (driver_profile_id, actor_identity_id, actor_kind, event_type, detail_json, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(driverProfileId, actorIdentityId, actorKind, eventType, JSON.stringify(detail), now)
    .run();
}

/** §12.4 — notify every active admin identity. */
interface AdminNotificationEntry {
  type: Parameters<typeof notifyDeliveryV2>[1]["type"];
  targetPath: string;
  payload?: Record<string, unknown>;
  idempotencyKey: string;
}

export async function notifyAdmins(db: Db, entry: AdminNotificationEntry, now: number): Promise<void> {
  const admins = await db
    .prepare("SELECT identity_id FROM network_membership WHERE role = 'admin' AND status = 'active'")
    .all<{ identity_id: string }>();
  for (const admin of admins.results) {
    await notifyDeliveryV2(
      db,
      {
        identityId: String(admin.identity_id),
        type: entry.type,
        targetPath: entry.targetPath,
        payload: entry.payload,
        idempotencyKey: `${entry.idempotencyKey}:${String(admin.identity_id)}`,
      },
      now,
    );
  }
}

/** المحافظات المخدومة يجب أن تشمل المحافظة الأم (D-02.4). */
export function validateServingGovernorates(raw: unknown, home: string): string[] {
  const list = Array.isArray(raw) ? raw.filter((g): g is string => typeof g === "string") : [];
  const unique = [...new Set(list)];
  if (
    unique.length === 0 ||
    !unique.includes(home) ||
    !unique.every(g => JORDAN_GOVERNORATES_LIST.includes(g))
  ) {
    throw new HttpError(400, "bad_request", {
      field: "servingGovernorates",
      rule: "serving_must_include_home",
    });
  }
  return unique;
}

/** جسم كائن مطلوب من حقل — فشل مغلق بحدّ حقل واضح. */
export function readDraftObject(body: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = body[key];
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "bad_request", { field: key, rule: "object_required" });
  }
  return value as Record<string, unknown>;
}
