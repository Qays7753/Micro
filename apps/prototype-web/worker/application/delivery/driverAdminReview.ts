/**
 * Delivery v2 driver administration — the review surfaces (delivery plan
 * part 3أ — A-01 الهيكل وA-02 الطابور وA-03 مراجعة التقديم وA-04 مراجعة
 * تعديل الملف): العدادات والقوائم والتفاصيل وقرارات القبول والرفض بكل
 * قواعدها (كل قرار يصل إلى طرف فيه نص إلزامي ويسجل في السجل الدائم).
 */
import { randomToken } from "../../crypto.ts";
import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import {
  type DriverProfileStatus,
  type EvidenceCategory,
  EVIDENCE_CATEGORIES,
  type VehicleType,
  loadDriverRow,
  driverEvent,
  notifyAdmins,
} from "./driverValidation.ts";
import {
  type ApplicationSnapshot,
  type DriverDuplicate,
  findDuplicates,
  loadSubmittedSnapshot,
  parseSnapshot,
} from "./driverApplication.ts";
import { readDraftObject } from "./driverValidation.ts";
import {
  type DriverEvidenceView,
  type DriverPriceView,
  type DriverRouteView,
  loadEvidence,
  loadPendingChange,
  loadPrices,
  loadProfileRow,
  loadRoutes,
} from "./driverStateViews.ts";
import { DELIVERY_V2_TARGETS, notifyDeliveryV2 } from "./notifications.ts";

export interface AdminQueueCounts {
  applicationsNew: number;
  applicationsResubmitted: number;
  profileEditsPending: number;
  documentsExpiring: number;
  documentsExpired: number;
  withAdminBookings: number;
  oldestApplicationAt: number | null;
  oldestProfileEditAt: number | null;
}

/** A-01's task rows (the structures that exist in 3أ; the booking-driven
 * ones count live from delivery_booking — zero while it is empty). */
export async function readAdminQueue(db: Db, now: number, warnDays: number): Promise<AdminQueueCounts> {
  const newCount = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM driver_profile WHERE status IN ('submitted', 'under_review') AND v2_resubmitted_at IS NULL",
    )
    .first<Record<string, unknown>>();
  const resubmitted = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM driver_profile WHERE status IN ('submitted', 'under_review') AND v2_resubmitted_at IS NOT NULL",
    )
    .first<Record<string, unknown>>();
  const edits = await db
    .prepare("SELECT COUNT(*) AS n FROM driver_profile_change WHERE status = 'pending'")
    .first<Record<string, unknown>>();
  const expiring = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM driver_evidence WHERE status = 'approved' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .bind(now + warnDays * 24 * 60 * 60 * 1000)
    .first<Record<string, unknown>>();
  const expired = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM driver_evidence WHERE status = 'approved' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .bind(now)
    .first<Record<string, unknown>>();
  const adminBookings = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE status = 'with_admin'")
    .first<Record<string, unknown>>();
  const oldestApp = await db
    .prepare(
      "SELECT MIN(v2_submitted_at) AS oldest FROM driver_profile WHERE status IN ('submitted', 'under_review')",
    )
    .first<Record<string, unknown>>();
  const oldestEdit = await db
    .prepare("SELECT MIN(created_at) AS oldest FROM driver_profile_change WHERE status = 'pending'")
    .first<Record<string, unknown>>();
  const num = (row: Record<string, unknown> | null, key: string): number =>
    row === null || row[key] === null || row[key] === undefined ? 0 : Number(row[key]);
  const timeOrNull = (row: Record<string, unknown> | null, key: string): number | null =>
    row === null || row[key] === null || row[key] === undefined ? null : Number(row[key]);
  return {
    applicationsNew: num(newCount, "n"),
    applicationsResubmitted: num(resubmitted, "n"),
    profileEditsPending: num(edits, "n"),
    documentsExpiring: num(expiring, "n"),
    documentsExpired: num(expired, "n"),
    withAdminBookings: num(adminBookings, "n"),
    oldestApplicationAt: timeOrNull(oldestApp, "oldest"),
    oldestProfileEditAt: timeOrNull(oldestEdit, "oldest"),
  };
}

export interface AdminApplicationRow {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  phone: string | null;
  photoMediaId: string | null;
  vehicleType: VehicleType | null;
  homeGovernorate: string | null;
  status: DriverProfileStatus;
  resubmitted: boolean;
  submittedAt: number;
  hasDuplicates: boolean;
}

/** A-02 — the queue (new / resubmitted / profile edits). */
export async function listApplications(
  db: Db,
  filter: "new" | "resubmitted" | "edits",
): Promise<{ applications: AdminApplicationRow[]; edits: AdminChangeRow[] }> {
  if (filter === "edits") {
    return { applications: [], edits: await listPendingChanges(db) };
  }
  const resubmitted = filter === "resubmitted";
  const rows = await db
    .prepare(
      "SELECT p.id, p.driver_no, p.status, p.v2_resubmitted_at, p.v2_submitted_at, p.v2_last_submitted_json, " +
        "p.photo_media_id, p.home_governorate FROM driver_profile p WHERE p.status IN ('submitted', 'under_review') " +
        `AND p.v2_resubmitted_at IS ${resubmitted ? "NOT" : ""} NULL ORDER BY p.v2_submitted_at ASC`,
    )
    .all<Record<string, unknown>>();
  const applications: AdminApplicationRow[] = [];
  for (const row of rows.results) {
    const snapshot = parseSnapshot(
      row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json),
    );
    const vehicle = await db
      .prepare(
        "SELECT vehicle_type FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
      )
      .bind(String(row.id))
      .first<Record<string, unknown>>();
    const duplicates = snapshot ? await findDuplicates(db, String(row.id), snapshot) : [];
    applications.push({
      driverProfileId: String(row.id),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      displayName: snapshot?.s1.displayName ?? null,
      phone: snapshot?.s1.phone ?? null,
      photoMediaId:
        row.photo_media_id === null || row.photo_media_id === undefined ? null : String(row.photo_media_id),
      vehicleType:
        vehicle === null || vehicle.vehicle_type === null || vehicle.vehicle_type === undefined
          ? null
          : (String(vehicle.vehicle_type) as VehicleType),
      homeGovernorate:
        row.home_governorate === null || row.home_governorate === undefined
          ? null
          : String(row.home_governorate),
      status: rowString(row, "status") as DriverProfileStatus,
      resubmitted: row.v2_resubmitted_at !== null && row.v2_resubmitted_at !== undefined,
      submittedAt: rowNumber(row, "v2_submitted_at"),
      hasDuplicates: duplicates.length > 0,
    });
  }
  return { applications, edits: [] };
}

export interface AdminChangeRow {
  changeId: string;
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  createdAt: number;
}

async function listPendingChanges(db: Db): Promise<AdminChangeRow[]> {
  const rows = await db
    .prepare(
      "SELECT c.id AS change_id, c.created_at, p.id AS driver_id, p.driver_no, p.v2_last_submitted_json " +
        "FROM driver_profile_change c JOIN driver_profile p ON p.id = c.driver_profile_id " +
        "WHERE c.status = 'pending' ORDER BY c.created_at ASC",
    )
    .all<Record<string, unknown>>();
  return rows.results.map(row => {
    const snapshot = parseSnapshot(
      row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json),
    );
    return {
      changeId: rowString(row, "change_id"),
      driverProfileId: rowString(row, "driver_id"),
      driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
      displayName: snapshot?.s1.displayName ?? null,
      createdAt: rowNumber(row, "created_at"),
    };
  });
}

export interface AdminApplicationDetail {
  driverProfileId: string;
  identityId: string;
  driverNo: number;
  status: DriverProfileStatus;
  displayName: string;
  phone: string;
  photoMediaId: string;
  nationalIdNo: string;
  homeGovernorate: string;
  homeArea: string;
  servingGovernorates: string[];
  vehicleType: VehicleType;
  plateNo: string;
  evidence: DriverEvidenceView[];
  prices: DriverPriceView[];
  routes: DriverRouteView[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  duplicates: DriverDuplicate[];
  changedFields: string[];
  previousRejectReason: string | null;
  resubmitted: boolean;
  submittedAt: number;
}

/** A-03 — the full review payload: duplicates first, then info, docs,
 * prices/routes/full-day (§12.4 + the screen's order). */
export async function getApplicationDetail(db: Db, driverProfileId: string): Promise<AdminApplicationDetail> {
  const profile = await loadProfileRow(db, driverProfileId);
  if (profile === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  const snapshot = await loadSubmittedSnapshot(db, driverProfileId);
  if (snapshot === null) throw new HttpError(409, "conflict", { reason: "application_not_submitted" });
  const vehicleRow = await db
    .prepare(
      "SELECT vehicle_type, plate_no FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const changedRaw = await db
    .prepare("SELECT v2_changed_json FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const prevReject = await db
    .prepare(
      "SELECT detail_json FROM delivery_driver_event WHERE driver_profile_id = ? AND event_type = 'application_rejected' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  let previousRejectReason: string | null = null;
  if (prevReject !== null) {
    try {
      const detail = JSON.parse(String(prevReject.detail_json)) as { reason?: string };
      previousRejectReason = typeof detail.reason === "string" ? detail.reason : null;
    } catch {
      previousRejectReason = null;
    }
  }
  let changedFields: string[] = [];
  if (
    changedRaw !== null &&
    changedRaw.v2_changed_json !== null &&
    changedRaw.v2_changed_json !== undefined
  ) {
    try {
      const parsed = JSON.parse(String(changedRaw.v2_changed_json)) as unknown;
      if (Array.isArray(parsed)) changedFields = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      changedFields = [];
    }
  }
  const row = await db
    .prepare(
      "SELECT identity_id, driver_no, status, v2_submitted_at, v2_resubmitted_at FROM driver_profile WHERE id = ?",
    )
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  return {
    driverProfileId,
    identityId: rowString(row as Record<string, unknown>, "identity_id"),
    driverNo: rowNumber(row as Record<string, unknown>, "driver_no"),
    status: rowString(row as Record<string, unknown>, "status") as DriverProfileStatus,
    displayName: snapshot.s1.displayName,
    phone: snapshot.s1.phone,
    photoMediaId: snapshot.s1.photoMediaId,
    nationalIdNo: snapshot.s1.nationalIdNo,
    homeGovernorate: snapshot.s4.homeGovernorate,
    homeArea: snapshot.s4.homeArea,
    servingGovernorates: snapshot.s4.servingGovernorates,
    vehicleType: snapshot.s2.vehicleType,
    plateNo: snapshot.s2.plateNo,
    evidence: await loadEvidence(db, driverProfileId),
    prices: await loadPrices(db, driverProfileId),
    routes: await loadRoutes(db, driverProfileId),
    fullDayEnabled: snapshot.s7.fullDayEnabled,
    fullDayPriceMinor: snapshot.s7.fullDayPriceMinor,
    duplicates: await findDuplicates(db, driverProfileId, snapshot),
    changedFields,
    previousRejectReason,
    resubmitted:
      (row as Record<string, unknown>).v2_resubmitted_at !== null &&
      (row as Record<string, unknown>).v2_resubmitted_at !== undefined,
    submittedAt: rowNumber(row as Record<string, unknown>, "v2_submitted_at"),
  };
  void vehicleRow;
}

/* ─── A-03 decisions: «اقبل السائق» / «ارفض» ─────────────────────────── */

export interface EvidenceDecision {
  evidenceId: string;
  accepted: boolean;
  /** إلزامي للقبول (A-03: «تاريخ الانتهاء (إلزامي للقبول)»). */
  expiresAt: number | null;
}

function readEvidenceDecisions(raw: unknown): EvidenceDecision[] {
  const list = Array.isArray(raw) ? raw : [];
  const decisions: EvidenceDecision[] = [];
  for (const entry of list) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new HttpError(400, "bad_request", { field: "evidence", rule: "decision_shape" });
    }
    const item = entry as Record<string, unknown>;
    decisions.push({
      evidenceId: String(item.evidenceId ?? ""),
      accepted: item.accepted === true,
      expiresAt: typeof item.expiresAt === "number" && item.expiresAt > 0 ? item.expiresAt : null,
    });
  }
  return decisions;
}

/** «اقبل السائق» — every document accepted WITH an expiry date, then the
 * profile turns approved and accepting (A-03: القبول). */
export async function acceptApplication(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<void> {
  const row = await db
    .prepare("SELECT id, identity_id, driver_no, status FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  /* AUTHZ-02 (عقد 22 — فصل الواجبات، 4ب 08/12/2026): الأدمن لا يراجع سجله
   * هو أبدًا — كان الحرس على مسارات المراجعة v1 المحذوفة
   * (self_review_forbidden على review/driver+evidence+vehicle)؛ ينزل على
   * قرار التقديم v2 كاملاً (الوثائق والمركبة داخل جسم القبول نفسه). */
  if (rowString(row, "identity_id") === adminIdentityId) {
    throw new HttpError(403, "forbidden", { reason: "self_review_forbidden" });
  }
  const status = rowString(row, "status");
  if (status !== "submitted" && status !== "under_review") {
    throw new HttpError(409, "conflict", { reason: "application_not_in_review", status });
  }
  const decisions = readEvidenceDecisions(body.evidence);
  const evidence = await loadEvidence(db, driverProfileId);
  for (const doc of evidence) {
    const decision = decisions.find(d => d.evidenceId === doc.id);
    if (decision === undefined) {
      throw new HttpError(400, "bad_request", {
        field: "evidence",
        rule: "decision_missing",
        evidenceId: doc.id,
      });
    }
    if (decision.accepted && decision.expiresAt === null) {
      throw new HttpError(400, "bad_request", {
        field: "evidence",
        rule: "expiry_required_for_accept",
        evidenceId: doc.id,
      });
    }
  }
  const allAccepted = evidence.every(doc => decisions.find(d => d.evidenceId === doc.id)?.accepted === true);
  if (!allAccepted) {
    throw new HttpError(400, "bad_request", { field: "evidence", rule: "all_documents_must_be_accepted" });
  }
  /* أ.14 قرار 1 (لوحة الإدارة — D-009): قبول التقديم يعتمد مركبات السائق
   * بحالة pending في المعاملة نفسها — driver_evidence وdriver_profile
   * وdriver_vehicle في دفعة واحدة (db.batch = معاملة PostgreSQL واحدة)،
   * فلا تبقى مركبة معلقة بلا مستهلك بعد القبول، ولا تغيير فيما يراه
   * المستخدم ولا قاعدة v3 جديدة. */
  await db.batch([
    ...decisions.map(decision =>
      db
        .prepare(
          "UPDATE driver_evidence SET status = ?, expires_at = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
        )
        .bind(
          decision.accepted ? "approved" : "rejected",
          decision.expiresAt,
          adminIdentityId,
          now,
          now,
          decision.evidenceId,
        ),
    ),
    db
      .prepare(
        "UPDATE driver_profile SET status = 'approved', accepting_new = 1, reviewed_by = ?, reviewed_at = ?, review_reason = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(adminIdentityId, now, now, driverProfileId),
    db
      .prepare(
        "UPDATE driver_vehicle SET status = 'approved', updated_at = ? WHERE driver_profile_id = ? AND status = 'pending'",
      )
      .bind(now, driverProfileId),
  ]);
  await driverEvent(
    db,
    driverProfileId,
    "admin",
    adminIdentityId,
    "application_accepted",
    { driverNo: rowNumber(row, "driver_no") },
    now,
  );
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(row, "identity_id"),
      type: "dv2_d_application_accepted",
      targetPath: DELIVERY_V2_TARGETS.driverWelcome,
      payload: { driverNo: rowNumber(row, "driver_no") },
      idempotencyKey: `dv2-accepted:${driverProfileId}:${now}`,
    },
    now,
  );
}

/** «ارفض» — reason (≤300 chars) + which steps to fix (the driver's D-02
 * opens on the first marked step). أ.7 (لوحة الإدارة): يعيد السبب
 * المتحقق منه ليُكتب في السجل الدائم (meta.reason) لا الخام. */
export async function rejectApplication(
  db: Db,
  adminIdentityId: string,
  driverProfileId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ reason: string }> {
  const row = await db
    .prepare("SELECT id, identity_id, driver_no, status FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "driverProfileId" });
  /* AUTHZ-02 (عقد 22 — فصل الواجبات، 4ب 08/12/2026): الأدمن لا يراجع سجله
   * هو أبدًا — كان الحرس على مسارات المراجعة v1 المحذوفة
   * (self_review_forbidden على review/driver+evidence+vehicle)؛ ينزل على
   * قرار التقديم v2 كاملاً (الوثائق والمركبة داخل جسم القبول نفسه). */
  if (rowString(row, "identity_id") === adminIdentityId) {
    throw new HttpError(403, "forbidden", { reason: "self_review_forbidden" });
  }
  const status = rowString(row, "status");
  if (status !== "submitted" && status !== "under_review") {
    throw new HttpError(409, "conflict", { reason: "application_not_in_review", status });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  const fixSteps = Array.isArray(body.fixSteps)
    ? body.fixSteps.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 6)
    : [];
  await db
    .prepare(
      "UPDATE driver_profile SET status = 'rejected', review_reason = ?, v2_fix_steps_json = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
    )
    .bind(reason, JSON.stringify(fixSteps), adminIdentityId, now, now, driverProfileId)
    .run();
  await driverEvent(
    db,
    driverProfileId,
    "admin",
    adminIdentityId,
    "application_rejected",
    { reason, fixSteps },
    now,
  );
  await notifyDeliveryV2(
    db,
    {
      identityId: rowString(row, "identity_id"),
      type: "dv2_d_application_rejected",
      targetPath: DELIVERY_V2_TARGETS.driverStatus,
      payload: { reason },
      idempotencyKey: `dv2-rejected:${driverProfileId}:${now}`,
    },
    now,
  );
  return { reason };
}

/* ─── A-04 review of a profile edit ───────────────────────────────────── */

export interface AdminChangeDetail {
  changeId: string;
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  phone: string | null;
  fields: Record<string, { before: unknown; after: unknown }>;
  evidence: DriverEvidenceView[];
  createdAt: number;
}

export async function getProfileChangeDetail(db: Db, changeId: string): Promise<AdminChangeDetail> {
  const row = await db
    .prepare(
      "SELECT c.id, c.driver_profile_id, c.fields_json, c.created_at, p.driver_no, p.v2_last_submitted_json " +
        "FROM driver_profile_change c JOIN driver_profile p ON p.id = c.driver_profile_id WHERE c.id = ?",
    )
    .bind(changeId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { field: "changeId" });
  const snapshot = parseSnapshot(
    row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json),
  );
  let fields: Record<string, { before: unknown; after: unknown }> = {};
  try {
    const parsed = JSON.parse(String(row.fields_json)) as Record<string, { before: unknown; after: unknown }>;
    fields = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    fields = {};
  }
  return {
    changeId: rowString(row, "id"),
    driverProfileId: rowString(row, "driver_profile_id"),
    driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
    displayName: snapshot?.s1.displayName ?? null,
    phone: snapshot?.s1.phone ?? null,
    fields,
    evidence: await loadEvidence(db, rowString(row, "driver_profile_id")),
    createdAt: rowNumber(row, "created_at"),
  };
}

/** «اقبل التعديل» — القيم الجديدة تُطبَّق فورًا (A-04). */
export async function acceptProfileEdit(
  db: Db,
  adminIdentityId: string,
  changeId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<void> {
  const change = await getProfileChangeDetail(db, changeId);
  const pending = await db
    .prepare("SELECT id, driver_profile_id FROM driver_profile_change WHERE id = ? AND status = 'pending'")
    .bind(changeId)
    .first<Record<string, unknown>>();
  if (pending === null) throw new HttpError(409, "conflict", { reason: "change_not_pending" });
  const driverProfileId = rowString(pending, "driver_profile_id");
  const after = change.fields;
  if (after.displayName !== undefined && after.displayName.after !== null) {
    await db
      .prepare(
        "UPDATE driver_profile SET v2_last_submitted_json = jsonb_set(v2_last_submitted_json::jsonb, '{s1,displayName}', to_jsonb(?::text))::text WHERE id = ?",
      )
      .bind(String(after.displayName.after), driverProfileId)
      .run();
  }
  if (after.phone !== undefined && after.phone.after !== null) {
    await db
      .prepare(
        "UPDATE driver_profile SET v2_last_submitted_json = jsonb_set(v2_last_submitted_json::jsonb, '{s1,phone}', to_jsonb(?::text))::text WHERE id = ?",
      )
      .bind(String(after.phone.after), driverProfileId)
      .run();
  }
  if (after.photoMediaId !== undefined && after.photoMediaId.after !== null) {
    await db
      .prepare("UPDATE driver_profile SET photo_media_id = ? WHERE id = ?")
      .bind(String(after.photoMediaId.after), driverProfileId)
      .run();
    await db
      .prepare(
        "UPDATE driver_profile SET v2_last_submitted_json = jsonb_set(v2_last_submitted_json::jsonb, '{s1,photoMediaId}', to_jsonb(?::text))::text WHERE id = ?",
      )
      .bind(String(after.photoMediaId.after), driverProfileId)
      .run();
  }
  const vehicleAfter = after.vehicleType?.after ?? null;
  const plateAfter = after.plateNo?.after ?? null;
  if (vehicleAfter !== null || plateAfter !== null) {
    const currentVehicle = await db
      .prepare(
        "SELECT id, vehicle_type, plate_no FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
      )
      .bind(driverProfileId)
      .first<Record<string, unknown>>();
    const nextType =
      vehicleAfter !== null
        ? String(vehicleAfter)
        : currentVehicle === null
          ? null
          : String(currentVehicle.vehicle_type);
    const nextPlate =
      plateAfter !== null
        ? String(plateAfter)
        : currentVehicle === null
          ? null
          : String(currentVehicle.plate_no);
    if (currentVehicle === null) {
      await db
        .prepare(
          "INSERT INTO driver_vehicle (id, driver_profile_id, info_json, status, vehicle_type, plate_no, created_at, updated_at) VALUES (?, ?, '{}', 'approved', ?, ?, ?, ?)",
        )
        .bind(newId("veh", randomToken), driverProfileId, nextType, nextPlate, now, now)
        .run();
    } else {
      await db
        .prepare("UPDATE driver_vehicle SET vehicle_type = ?, plate_no = ?, updated_at = ? WHERE id = ?")
        .bind(nextType, nextPlate, now, rowString(currentVehicle, "id"))
        .run();
    }
  }
  if (after.evidence !== undefined && after.evidence.after !== null) {
    const decisions = readEvidenceDecisions(body.evidence);
    const newDocs = after.evidence.after as Record<string, string | null>;
    for (const category of EVIDENCE_CATEGORIES) {
      const mediaId = newDocs[category];
      if (mediaId === null || mediaId === undefined) continue;
      const decision = decisions.find(d => d.evidenceId === mediaId);
      await db
        .prepare("DELETE FROM driver_evidence WHERE driver_profile_id = ? AND category = ?")
        .bind(driverProfileId, category)
        .run();
      await db
        .prepare(
          "INSERT INTO driver_evidence (id, driver_profile_id, category, media_id, status, expires_at, reviewed_by, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          newId("evd", randomToken),
          driverProfileId,
          category,
          mediaId,
          decision && decision.accepted ? "approved" : "pending",
          decision && decision.accepted ? decision.expiresAt : null,
          adminIdentityId,
          now,
          now,
          now,
        )
        .run();
    }
  }
  await db
    .prepare(
      "UPDATE driver_profile_change SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?",
    )
    .bind(adminIdentityId, now, changeId)
    .run();
  await driverEvent(
    db,
    driverProfileId,
    "admin",
    adminIdentityId,
    "profile_edit_accepted",
    { changeId },
    now,
  );
  const identityRow = await db
    .prepare("SELECT identity_id FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (identityRow !== null) {
    await notifyDeliveryV2(
      db,
      {
        identityId: rowString(identityRow, "identity_id"),
        type: "dv2_d_profile_edit_accepted",
        targetPath: DELIVERY_V2_TARGETS.driverProfile,
        idempotencyKey: `dv2-edit-accepted:${changeId}`,
      },
      now,
    );
  }
}

/** رفض التعديل — سبب إلزامي يصل إلى السائق (A-04). أ.7 (لوحة الإدارة):
 * يعيد السبب المتحقق منه ليُكتب في السجل الدائم (meta.reason). */
export async function rejectProfileEdit(
  db: Db,
  adminIdentityId: string,
  changeId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ reason: string }> {
  const pending = await db
    .prepare("SELECT id, driver_profile_id FROM driver_profile_change WHERE id = ? AND status = 'pending'")
    .bind(changeId)
    .first<Record<string, unknown>>();
  if (pending === null) throw new HttpError(409, "conflict", { reason: "change_not_pending" });
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 300) {
    throw new HttpError(400, "bad_request", { field: "reason", rule: "reason_required_3_300" });
  }
  const driverProfileId = rowString(pending, "driver_profile_id");
  await db
    .prepare(
      "UPDATE driver_profile_change SET status = 'rejected', reason = ?, decided_by = ?, decided_at = ? WHERE id = ?",
    )
    .bind(reason, adminIdentityId, now, changeId)
    .run();
  await driverEvent(
    db,
    driverProfileId,
    "admin",
    adminIdentityId,
    "profile_edit_rejected",
    { changeId, reason },
    now,
  );
  const identityRow = await db
    .prepare("SELECT identity_id FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (identityRow !== null) {
    await notifyDeliveryV2(
      db,
      {
        identityId: rowString(identityRow, "identity_id"),
        type: "dv2_d_profile_edit_rejected",
        targetPath: DELIVERY_V2_TARGETS.driverProfile,
        payload: { reason },
        idempotencyKey: `dv2-edit-rejected:${changeId}`,
      },
      now,
    );
  }
  return { reason };
}
