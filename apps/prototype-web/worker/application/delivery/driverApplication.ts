/**
 * Delivery v2 driver application (delivery plan part 3أ — D-02 التقديم
 * بثماني خطواتها وD-02.8 الإرسال): حفظ كل خطوة في الخادم (قرار 11)، ورقم
 * السائق عند حفظ الخطوة 1، والإرسال بموافقتين مع نسخة النص 13.1، ولقطة
 * التقديم التي تراجعها الإدارة، وحساب «ما تغيّر» عند الإعادة، وكشف
 * التكرار (D-02.1 — كشف لا رفض تلقائي). الانقسام عن driverApplication.ts
 * القديم موثق في سجل الجزء: كل ملف تحت سقف شريط المراجعة.
 */
import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import {
  type DriverDraft,
  type DriverDraftPrice,
  type DriverDraftRoute,
  type DriverDraftStep1,
  type DriverDraftStep2,
  type DriverDraftStep3,
  type DriverDraftStep4,
  type DriverDraftStep7,
  type DriverProfileStatus,
  type EvidenceCategory,
  EVIDENCE_CATEGORIES,
  type VehicleType,
  loadDriverRow,
  normalizePair,
  parseDraft,
  requireOwnedMedia,
  validateDisplayName,
  validateGovernorate,
  validateHomeArea,
  validateNationalIdNo,
  validatePhone,
  validatePlateNo,
  validatePickupTime,
  validatePriceMinor,
  validateRouteDays,
  validateServingGovernorates,
  validateVehicleType,
  driverEvent,
  notifyAdmins,
  JORDAN_GOVERNORATES_LIST,
  readDraftObject,
  type DriverRow,
} from "./driverValidation.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { adminApplicationTarget } from "./notifications.ts";
import { allocateDriverNo } from "./identifiers.ts";
/* 4ب (08/12/2026): إعادة التقديم بعد الإزالة تُدوّق audit — انظر
 * saveApplicationStep. */
import { audit } from "../../audit.ts";

export const APPLICATION_STEP_COUNT = 8;

/** The consent text recorded with the application (13.1 — نسخة النص مع
 * الموافقة: المستخدم والوقت ونسخة النص). Kept in one place, verbatim
 * from the spec; the client catalog mirrors it for display. */
export const CONSENT_TEXT_MICRO =
  "تصلك Micro بسائقين موثوقين، وتسجّل كل خطوة، وتتابع البلاغات، وتوقف المخالف. Micro ليست طرفاً في التوصيل، ولا تتحمل تعويض أي غرض أو مبلغ. الاتفاق والتعويض بين صاحب المشروع والسائق.";
export const CONSENT_TEXT_PERSONAL_VEHICLE = "أتعهد بأن أوصّل بنفسي، وبسيارتي المعتمدة.";

/** Persist the vehicle row (created at step 2 — one active row per driver). */
async function saveVehicle(
  db: Db,
  driverProfileId: string,
  step2: DriverDraftStep2,
  now: number,
): Promise<void> {
  const existing = await db
    .prepare("SELECT id FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (existing === null) {
    await db
      .prepare(
        "INSERT INTO driver_vehicle (id, driver_profile_id, info_json, status, vehicle_type, plate_no, created_at, updated_at) " +
          "VALUES (?, ?, '{}', 'pending', ?, ?, ?, ?)",
      )
      .bind(newId("veh", randomToken), driverProfileId, step2.vehicleType, step2.plateNo, now, now)
      .run();
  } else {
    await db
      .prepare(
        "UPDATE driver_vehicle SET vehicle_type = ?, plate_no = ?, status = 'pending', updated_at = ? WHERE id = ?",
      )
      .bind(step2.vehicleType, step2.plateNo, now, rowString(existing, "id"))
      .run();
  }
}

/** (Re)create the three evidence rows from step 3 media ids (pending). */
async function saveEvidenceRows(
  db: Db,
  driverProfileId: string,
  evidence: Record<EvidenceCategory, string>,
  now: number,
): Promise<void> {
  for (const category of EVIDENCE_CATEGORIES) {
    const mediaId = evidence[category];
    await db
      .prepare("DELETE FROM driver_evidence WHERE driver_profile_id = ? AND category = ?")
      .bind(driverProfileId, category)
      .run();
    await db
      .prepare(
        "INSERT INTO driver_evidence (id, driver_profile_id, category, media_id, status, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, 'pending', ?, ?)",
      )
      .bind(newId("evd", randomToken), driverProfileId, category, mediaId, now, now)
      .run();
  }
}

export interface SaveStepResult {
  driverNo: number;
  reached: number;
  /** 4ب (08/12/2026): معرّف الصف الحالي وراية «إعادة تقديم بعد إزالة
   * الدور» — القرار 2026-11-21 (دورة الدور): «الإضافة من «حسابي» في أي
   * وقت» فيبدأ الصف المُزال طلباً جديداً كلياً لا استعادة للقديم. */
  driverProfileId: string;
  reapplied: boolean;
}

/** POST one step of the application draft. Step 1 allocates the driver
 * number (D-02: «يُعطى عند حفظ الخطوة 1») and creates the profile row. */
export async function saveApplicationStep(
  db: Db,
  identityId: string,
  step: number,
  body: Record<string, unknown>,
  now: number,
): Promise<SaveStepResult> {
  if (!Number.isInteger(step) || step < 1 || step > 7) {
    throw new HttpError(400, "bad_request", { field: "step", rule: "step_range" });
  }
  const existing = await loadDriverRow(db, identityId);
  /* 4ب (08/12/2026) — دورة الدور (قرار 2026-11-21): الصف المُزال ليس طلباً
   * حياً بل أرشيف — «الإضافة من «حسابي» في أي وقت» تبدأ طلباً جديداً كلياً
   * (صف draft برقم جديد)؛ الصف القديم يبقى أرشيفاً بحجوزه القديمة مقنّعة
   * «مستخدم سابق» على وجه الطالب (قناع bookingViews). */
  const removedReapply = existing !== null && existing.status === "removed";
  if (
    existing !== null &&
    !removedReapply &&
    existing.status !== "draft" &&
    existing.status !== "rejected"
  ) {
    // After submission the application is locked until the admin decides
    // (resubmission happens through the same D-02 flow after a rejection).
    throw new HttpError(409, "conflict", { reason: "application_locked", status: existing.status });
  }

  let driverProfileId: string;
  let driverNo: number | null;
  let draft: DriverDraft;
  if (existing === null || removedReapply) {
    if (step !== 1) {
      throw new HttpError(409, "conflict", { reason: "application_not_started" });
    }
    driverNo = await allocateDriverNo(db);
    driverProfileId = newId("drv", randomToken);
    draft = { v: 1, reached: 0 };
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, work_copy_json, status, driver_no, v2_draft_json, accepting_new, created_at, updated_at) " +
          "VALUES (?, ?, '{}', 'draft', ?, ?, 0, ?, ?)",
      )
      .bind(driverProfileId, identityId, driverNo, JSON.stringify(draft), now, now)
      .run();
    if (removedReapply) {
      /* المسار المدوّق: إعادة التقديم بعد الإزالة طلب جديد — نفس نمط إعادة
       * المورد (supplier_role_reapplied في accountRoles). */
      await audit(
        db,
        {
          actorIdentityId: identityId,
          action: "driver_role_reapplied",
          objectType: "driver_profile",
          objectId: driverProfileId,
          result: "success",
        },
        now,
      );
    }
  } else {
    driverProfileId = existing.id;
    driverNo = existing.driverNo;
    draft = parseDraft(existing.draftJson) ?? { v: 1, reached: 0 };
  }

  switch (step) {
    case 1: {
      const data = readDraftObject(body, "data");
      const s1: DriverDraftStep1 = {
        displayName: validateDisplayName(data.displayName),
        phone: validatePhone(data.phone),
        nationalIdNo: validateNationalIdNo(data.nationalIdNo),
        photoMediaId: await requireOwnedMedia(
          db,
          identityId,
          data.photoMediaId,
          "driver_photo",
          "photoMediaId",
        ),
      };
      draft.s1 = s1;
      break;
    }
    case 2: {
      const data = readDraftObject(body, "data");
      const s2: DriverDraftStep2 = {
        vehicleType: validateVehicleType(data.vehicleType),
        plateNo: validatePlateNo(data.plateNo),
      };
      draft.s2 = s2;
      await saveVehicle(db, driverProfileId, s2, now);
      break;
    }
    case 3: {
      const data = readDraftObject(body, "data");
      const evidenceRaw = readDraftObject(data, "evidence");
      const evidence = {
        identity: await requireOwnedMedia(
          db,
          identityId,
          evidenceRaw.identity,
          "driver_evidence",
          "evidence.identity",
        ),
        license: await requireOwnedMedia(
          db,
          identityId,
          evidenceRaw.license,
          "driver_evidence",
          "evidence.license",
        ),
        vehicle_ownership: await requireOwnedMedia(
          db,
          identityId,
          evidenceRaw.vehicle_ownership,
          "driver_evidence",
          "evidence.vehicle_ownership",
        ),
      } as Record<EvidenceCategory, string>;
      draft.s3 = { evidence };
      await saveEvidenceRows(db, driverProfileId, evidence, now);
      break;
    }
    case 4: {
      const data = readDraftObject(body, "data");
      const home = validateGovernorate(data.homeGovernorate, "homeGovernorate");
      const s4: DriverDraftStep4 = {
        homeGovernorate: home,
        homeArea: validateHomeArea(data.homeArea),
        servingGovernorates: validateServingGovernorates(data.servingGovernorates, home),
      };
      draft.s4 = s4;
      break;
    }
    case 5: {
      const data = readDraftObject(body, "data");
      const home = draft.s4?.homeGovernorate ?? validateGovernorate(data.homeGovernorate, "homeGovernorate");
      const rawPrices = Array.isArray(data.prices) ? data.prices : [];
      const seen = new Set<string>();
      const prices: DriverDraftPrice[] = [];
      for (const entry of rawPrices) {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
          throw new HttpError(400, "bad_request", { field: "prices", rule: "price_entry_shape" });
        }
        const item = entry as Record<string, unknown>;
        const from = validateGovernorate(item.fromGovernorate, "fromGovernorate");
        const to = validateGovernorate(item.toGovernorate, "toGovernorate");
        const priceMinor = await validatePriceMinor(db, item.priceMinor, "priceMinor");
        const [a, b] = normalizePair(from, to);
        const key = `${a}|${b}`;
        if (seen.has(key)) {
          throw new HttpError(400, "bad_request", { field: "prices", rule: "duplicate_route" });
        }
        seen.add(key);
        prices.push({ fromGovernorate: a, toGovernorate: b, priceMinor });
      }
      // «سعر محافظة السائق نفسها إلزامي» (D-02.5/plan 3أ).
      const homeKey = `${home}|${home}`;
      if (!seen.has(homeKey)) {
        throw new HttpError(400, "bad_request", { field: "prices", rule: "home_price_required" });
      }
      draft.s5 = prices;
      break;
    }
    case 6: {
      const data = readDraftObject(body, "data");
      const rawRoutes = Array.isArray(data.routes) ? data.routes : [];
      const routes: DriverDraftRoute[] = [];
      for (const entry of rawRoutes) {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
          throw new HttpError(400, "bad_request", { field: "routes", rule: "route_entry_shape" });
        }
        const item = entry as Record<string, unknown>;
        const from = validateGovernorate(item.fromGovernorate, "fromGovernorate");
        const toList = Array.isArray(item.toGovernorates)
          ? item.toGovernorates.filter((g): g is string => typeof g === "string")
          : [];
        const to = [...new Set(toList)];
        if (to.length === 0 || !to.every(g => JORDAN_GOVERNORATES_LIST.includes(g))) {
          throw new HttpError(400, "bad_request", {
            field: "toGovernorates",
            rule: "governorate_closed_list",
          });
        }
        routes.push({
          fromGovernorate: from,
          toGovernorates: to,
          days: validateRouteDays(item.days),
          pickupTime: validatePickupTime(item.pickupTime),
        });
      }
      draft.s6 = routes;
      break;
    }
    case 7: {
      const data = readDraftObject(body, "data");
      const enabled = data.fullDayEnabled === true;
      if (enabled) {
        const price = await validatePriceMinor(db, data.fullDayPriceMinor, "fullDayPriceMinor");
        draft.s7 = { fullDayEnabled: true, fullDayPriceMinor: price };
      } else {
        draft.s7 = { fullDayEnabled: false, fullDayPriceMinor: null };
      }
      break;
    }
    default:
      throw new HttpError(400, "bad_request", { field: "step", rule: "step_range" });
  }

  draft.reached = Math.max(draft.reached, step);
  await db
    .prepare("UPDATE driver_profile SET v2_draft_json = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(draft), now, driverProfileId)
    .run();

  if (driverNo === null) {
    // Unreachable: step 1 on a fresh row allocated above; existing rows
    // from v1 carry no number only outside this flow.
    driverNo = await allocateDriverNo(db);
    await db
      .prepare("UPDATE driver_profile SET driver_no = ? WHERE id = ?")
      .bind(driverNo, driverProfileId)
      .run();
  }
  /* 4ب: الحقول الجديدة (driverProfileId/reapplied) لكل استدعاء — reapplied
   * صادقة فقط حين بدأ هذا الاستدعاء طلباً جديداً بعد إزالة الدور. */
  return { driverNo, reached: draft.reached, driverProfileId, reapplied: removedReapply };
}

/* ─── Submission (D-02.8 «راجع وأرسل») ─────────────────────────────────── */

/** The merged application payload the admin reviews (A-03 §«الأسعار والخطوط
 * واليوم الكامل» للقراءة) and the resubmission diff is computed against. */
export interface ApplicationSnapshot {
  s1: DriverDraftStep1;
  s2: DriverDraftStep2;
  s3: DriverDraftStep3;
  s4: DriverDraftStep4;
  s5: DriverDraftPrice[];
  s6: DriverDraftRoute[];
  s7: DriverDraftStep7;
}

function snapshotOf(draft: DriverDraft): ApplicationSnapshot | null {
  if (!draft.s1 || !draft.s2 || !draft.s3 || !draft.s4 || !draft.s5 || !draft.s7) return null;
  return {
    s1: draft.s1,
    s2: draft.s2,
    s3: draft.s3,
    s4: draft.s4,
    s5: draft.s5,
    s6: draft.s6 ?? [],
    s7: draft.s7,
  };
}

/** «ما تغيّر» (A-03) — top-level field diff against the previous submission. */
function diffSnapshots(previous: ApplicationSnapshot, current: ApplicationSnapshot): string[] {
  const changed: string[] = [];
  const keys: [string, unknown, unknown][] = [
    ["about", previous.s1, current.s1],
    ["vehicle", previous.s2, current.s2],
    ["documents", previous.s3, current.s3],
    ["areas", previous.s4, current.s4],
    ["prices", previous.s5, current.s5],
    ["routes", previous.s6, current.s6],
    ["fullDay", previous.s7, current.s7],
  ];
  for (const [label, before, after] of keys) {
    if (JSON.stringify(before) !== JSON.stringify(after)) changed.push(label);
  }
  return changed;
}

export interface SubmitResult {
  driverNo: number;
  resubmitted: boolean;
}

/** POST the final submission (step 8): requires all 7 steps + both consents,
 * records the consent times and the exact text copy (D-02.8), snapshots the
 * submitted data, and notifies the admins (§12.4 تقديم/إعادة). */
export async function submitApplication(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<SubmitResult> {
  const row = await loadDriverRow(db, identityId);
  if (row === null) throw new HttpError(409, "conflict", { reason: "application_not_started" });
  if (row.status !== "draft" && row.status !== "rejected") {
    throw new HttpError(409, "conflict", { reason: "application_locked", status: row.status });
  }
  const draft = parseDraft(row.draftJson);
  const snapshot = draft === null ? null : snapshotOf(draft);
  if (snapshot === null) {
    throw new HttpError(400, "bad_request", { field: "application", rule: "steps_incomplete" });
  }
  if (body.consentMicro !== true || body.consentPersonal !== true) {
    throw new HttpError(400, "bad_request", { field: "consents", rule: "both_consents_required" });
  }
  const consentText = JSON.stringify({ micro: CONSENT_TEXT_MICRO, personal: CONSENT_TEXT_PERSONAL_VEHICLE });
  const resubmitted = row.status === "rejected";
  const previous = parseSnapshot(row.v2LastSubmittedJson);
  const changed = resubmitted && previous ? diffSnapshots(previous, snapshot) : [];

  // Materialize the submitted application onto the live columns and the
  // prices/routes tables — the admin review (A-03) and the driver surfaces
  // (D-13/D-14/D-15) read these, not the draft.
  await db
    .prepare(
      "UPDATE driver_profile SET national_id_no = ?, home_governorate = ?, home_area = ?, " +
        "serving_governorates_json = ?, photo_media_id = ?, full_day_enabled = ?, full_day_price_minor = ? WHERE id = ?",
    )
    .bind(
      snapshot.s1.nationalIdNo,
      snapshot.s4.homeGovernorate,
      snapshot.s4.homeArea,
      JSON.stringify(snapshot.s4.servingGovernorates),
      snapshot.s1.photoMediaId,
      snapshot.s7.fullDayEnabled ? 1 : 0,
      snapshot.s7.fullDayPriceMinor,
      row.id,
    )
    .run();
  await db.prepare("DELETE FROM driver_route_price WHERE driver_profile_id = ?").bind(row.id).run();
  for (const price of snapshot.s5) {
    await db
      .prepare(
        "INSERT INTO driver_route_price (id, driver_profile_id, from_governorate, to_governorate, price_minor, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        newId("drp", randomToken),
        row.id,
        price.fromGovernorate,
        price.toGovernorate,
        price.priceMinor,
        now,
        now,
      )
      .run();
  }
  await db.prepare("DELETE FROM driver_route WHERE driver_profile_id = ?").bind(row.id).run();
  for (const route of snapshot.s6) {
    await db
      .prepare(
        "INSERT INTO driver_route (id, driver_profile_id, from_governorate, to_governorates_json, days_json, pickup_time, paused_week, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
      )
      .bind(
        newId("drt", randomToken),
        row.id,
        route.fromGovernorate,
        JSON.stringify(route.toGovernorates),
        JSON.stringify(route.days),
        route.pickupTime,
        now,
        now,
      )
      .run();
  }

  // «كشف التكرار عند التقديم» (D-02.1): duplicates are attached to the
  // submission payload for the admin (never auto-reject — the admin decides).
  const duplicates = await findDuplicates(db, row.id, snapshot);
  const payload: Record<string, unknown> = { driverNo: row.driverNo };
  if (duplicates.length > 0) payload.duplicates = duplicates;

  await db
    .prepare(
      "UPDATE driver_profile SET status = 'submitted', v2_draft_json = ?, v2_submitted_at = ?, " +
        "v2_resubmitted_at = ?, v2_changed_json = ?, v2_last_submitted_json = ?, " +
        "consent_micro_at = ?, consent_personal_at = ?, consent_text = ?, review_reason = NULL, updated_at = ? WHERE id = ?",
    )
    .bind(
      JSON.stringify(draft),
      now,
      resubmitted ? now : null,
      JSON.stringify(changed),
      JSON.stringify(snapshot),
      now,
      now,
      consentText,
      now,
      row.id,
    )
    .run();

  await driverEvent(
    db,
    row.id,
    "driver",
    identityId,
    resubmitted ? "application_resubmitted" : "application_submitted",
    payload,
    now,
  );
  await notifyAdmins(
    db,
    {
      type: resubmitted ? "dv2_a_driver_reapplication" : "dv2_a_driver_application",
      targetPath: adminApplicationTarget(row.id),
      payload: { driverProfileId: row.id, driverNo: row.driverNo, displayName: snapshot.s1.displayName },
      idempotencyKey: `dv2-app:${row.id}:${now}`,
    },
    now,
  );
  return { driverNo: row.driverNo ?? 0, resubmitted };
}

export function parseSnapshot(raw: string | null): ApplicationSnapshot | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as ApplicationSnapshot;
    return value && typeof value === "object" && value.s1 ? value : null;
  } catch {
    return null;
  }
}

export interface DriverDuplicate {
  kind: "national_id_no" | "phone" | "plate_no";
  driverNo: number | null;
  status: DriverProfileStatus;
}

/** Live duplicate detection over the other drivers (D-02.1 — «يظهر
 * للإدارة»): national ID, phone (draft snapshot vs live columns), plate. */
export async function findDuplicates(
  db: Db,
  selfProfileId: string,
  snapshot: ApplicationSnapshot,
): Promise<DriverDuplicate[]> {
  const duplicates: DriverDuplicate[] = [];
  const others = await db
    .prepare(
      "SELECT p.id, p.driver_no, p.status, p.national_id_no, p.v2_last_submitted_json FROM driver_profile p WHERE p.id <> ?",
    )
    .bind(selfProfileId)
    .all<Record<string, unknown>>();
  const plates = await db
    .prepare("SELECT v.driver_profile_id, v.plate_no FROM driver_vehicle v WHERE v.plate_no IS NOT NULL")
    .all<Record<string, unknown>>();
  const plateByProfile = new Map<string, string>();
  for (const p of plates.results) plateByProfile.set(String(p.driver_profile_id), String(p.plate_no));

  const otherPhone = (row: Record<string, unknown>): string | null => {
    const snap = parseSnapshot(
      row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json),
    );
    return snap?.s1.phone ?? null;
  };
  for (const other of others.results) {
    const national =
      other.national_id_no === null || other.national_id_no === undefined
        ? null
        : String(other.national_id_no);
    if (national !== null && national === snapshot.s1.nationalIdNo) {
      duplicates.push({
        kind: "national_id_no",
        driverNo:
          other.driver_no === null || other.driver_no === undefined ? null : rowNumber(other, "driver_no"),
        status: rowString(other, "status") as DriverProfileStatus,
      });
    }
    const phone = otherPhone(other);
    if (phone !== null && phone === snapshot.s1.phone) {
      duplicates.push({
        kind: "phone",
        driverNo:
          other.driver_no === null || other.driver_no === undefined ? null : rowNumber(other, "driver_no"),
        status: rowString(other, "status") as DriverProfileStatus,
      });
    }
    const plate = plateByProfile.get(String(other.id));
    if (plate !== undefined && plate === snapshot.s2.plateNo) {
      duplicates.push({
        kind: "plate_no",
        driverNo:
          other.driver_no === null || other.driver_no === undefined ? null : rowNumber(other, "driver_no"),
        status: rowString(other, "status") as DriverProfileStatus,
      });
    }
  }
  return duplicates;
}

/* ─── The driver's own state (D-01/D-02/D-03/D-13 reads) ───────────────── */

/** لقطة التقديم المرسلة (A-03 يقرأها؛ الإعادة تحسب الفرق عليها). */
export async function loadSubmittedSnapshot(
  db: Db,
  driverProfileId: string,
): Promise<ApplicationSnapshot | null> {
  const row = await db
    .prepare("SELECT v2_last_submitted_json FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return parseSnapshot(row.v2_last_submitted_json === null ? null : String(row.v2_last_submitted_json));
}
