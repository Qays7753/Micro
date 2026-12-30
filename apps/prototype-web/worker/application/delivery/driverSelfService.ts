/**
 * Delivery v2 driver self-service (delivery plan part 3أ — D-13 الملف
 * الفوري وD-14 الأسعار وD-15 الخط الثابت وD-16 عدّل معلوماتي): كل ما
 * يعدّله السائق بنفسه — الأقسام الفورية بحفظ مباشر، والتعديل الذي يحتاج
 * مراجعة الإدارة يُرسل طابورًا (A-04).
 */
import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import {
  type DriverDraftPrice,
  type DriverDraftRoute,
  type DriverDraftStep4,
  type DriverProfileStatus,
  EVIDENCE_CATEGORIES,
  type EvidenceCategory,
  JORDAN_GOVERNORATES_LIST,
  loadDriverRow,
  driverEvent,
  notifyAdmins,
  normalizePair,
  requireOwnedMedia,
  validateDisplayName,
  validateGovernorate,
  validateHomeArea,
  validatePhone,
  validatePlateNo,
  validatePickupTime,
  validatePriceMinor,
  validateRouteDays,
  validateServingGovernorates,
  validateVehicleType,
  type VehicleType,
  readDraftObject,
} from "./driverValidation.ts";
import { requireDriverProfileId } from "./driverStateViews.ts";
import { type DriverEvidenceView, loadEvidence, loadProfileRow } from "./driverStateViews.ts";
import { adminProfileChangeTarget } from "./notifications.ts";

/** «أستقبل الطلبات» toggle (D-13 — التشغيل فوري والإطفاء بورقة تأكيد
 * client-side). */
export async function setAcceptingNew(
  db: Db,
  identityId: string,
  accepting: boolean,
  now: number,
): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  await db
    .prepare("UPDATE driver_profile SET accepting_new = ?, updated_at = ? WHERE id = ?")
    .bind(accepting ? 1 : 0, now, driverProfileId)
    .run();
}

export async function savePrices(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  const homeRow = await db
    .prepare("SELECT home_governorate FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const home = homeRow === null ? null : String(homeRow.home_governorate);
  const rawPrices = Array.isArray(body.prices) ? body.prices : [];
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
  if (home === null || !seen.has(`${home}|${home}`)) {
    throw new HttpError(400, "bad_request", { field: "prices", rule: "home_price_required" });
  }
  await db.prepare("DELETE FROM driver_route_price WHERE driver_profile_id = ?").bind(driverProfileId).run();
  for (const price of prices) {
    await db
      .prepare(
        "INSERT INTO driver_route_price (id, driver_profile_id, from_governorate, to_governorate, price_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        newId("drp", randomToken),
        driverProfileId,
        price.fromGovernorate,
        price.toGovernorate,
        price.priceMinor,
        now,
        now,
      )
      .run();
  }
  await db.prepare("UPDATE driver_profile SET updated_at = ? WHERE id = ?").bind(now, driverProfileId).run();
}

/** Upsert the per-destination prices from D-15/D-14 (normalized pairs). */
async function upsertRoutePrices(
  db: Db,
  driverProfileId: string,
  prices: DriverDraftPrice[],
  now: number,
): Promise<void> {
  for (const price of prices) {
    const existing = await db
      .prepare(
        "SELECT id, price_minor FROM driver_route_price WHERE driver_profile_id = ? AND from_governorate = ? AND to_governorate = ?",
      )
      .bind(driverProfileId, price.fromGovernorate, price.toGovernorate)
      .first<Record<string, unknown>>();
    if (existing === null) {
      await db
        .prepare(
          "INSERT INTO driver_route_price (id, driver_profile_id, from_governorate, to_governorate, price_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          newId("drp", randomToken),
          driverProfileId,
          price.fromGovernorate,
          price.toGovernorate,
          price.priceMinor,
          now,
          now,
        )
        .run();
    } else {
      await db
        .prepare("UPDATE driver_route_price SET price_minor = ?, updated_at = ? WHERE id = ?")
        .bind(price.priceMinor, now, rowString(existing, "id"))
        .run();
    }
  }
}

/** D-15 — add or edit one fixed line. The per-destination prices for
 * destinations with no stored price are mandatory (spec: «لا سعر لها» →
 * AmountField إلزامي) and are upserted into driver_route_price with the
 * direction-normalized pair. */
export async function saveRoute(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ routeId: string }> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  const from = validateGovernorate(body.fromGovernorate, "fromGovernorate");
  const toRaw = Array.isArray(body.toGovernorates)
    ? body.toGovernorates.filter((g): g is string => typeof g === "string")
    : [];
  const to = [...new Set(toRaw)];
  if (to.length === 0 || !to.every(g => JORDAN_GOVERNORATES_LIST.includes(g))) {
    throw new HttpError(400, "bad_request", { field: "toGovernorates", rule: "governorate_closed_list" });
  }
  const days = validateRouteDays(body.days);
  const pickupTime = validatePickupTime(body.pickupTime);
  // Per-destination prices (each must validate; the pair normalizes).
  const rawPrices = Array.isArray(body.prices) ? body.prices : [];
  const destPrices: DriverDraftPrice[] = [];
  for (const entry of rawPrices) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new HttpError(400, "bad_request", { field: "prices", rule: "price_entry_shape" });
    }
    const item = entry as Record<string, unknown>;
    const priceFrom = validateGovernorate(item.fromGovernorate, "fromGovernorate");
    const priceTo = validateGovernorate(item.toGovernorate, "toGovernorate");
    const priceMinor = await validatePriceMinor(db, item.priceMinor, "priceMinor");
    const [a, b] = normalizePair(priceFrom, priceTo);
    destPrices.push({ fromGovernorate: a, toGovernorate: b, priceMinor });
  }
  const existingId = typeof body.routeId === "string" && body.routeId.length > 0 ? body.routeId : null;
  if (existingId === null) {
    const routeId = newId("drt", randomToken);
    await db
      .prepare(
        "INSERT INTO driver_route (id, driver_profile_id, from_governorate, to_governorates_json, days_json, pickup_time, paused_week, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
      )
      .bind(routeId, driverProfileId, from, JSON.stringify(to), JSON.stringify(days), pickupTime, now, now)
      .run();
    await upsertRoutePrices(db, driverProfileId, destPrices, now);
    return { routeId };
  }
  const existing = await db
    .prepare("SELECT id FROM driver_route WHERE id = ? AND driver_profile_id = ?")
    .bind(existingId, driverProfileId)
    .first<Record<string, unknown>>();
  if (existing === null) throw new HttpError(404, "not_found", { field: "routeId" });
  await db
    .prepare(
      "UPDATE driver_route SET from_governorate = ?, to_governorates_json = ?, days_json = ?, pickup_time = ?, updated_at = ? WHERE id = ?",
    )
    .bind(from, JSON.stringify(to), JSON.stringify(days), pickupTime, now, existingId)
    .run();
  await upsertRoutePrices(db, driverProfileId, destPrices, now);
  return { routeId: existingId };
}

/** D-15 «احذف الخط» + D-13 «أخرج هذا الأسبوع» weekly pause. */
export async function deleteRoute(db: Db, identityId: string, routeId: string, now: number): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  const existing = await db
    .prepare("SELECT id FROM driver_route WHERE id = ? AND driver_profile_id = ?")
    .bind(routeId, driverProfileId)
    .first<Record<string, unknown>>();
  if (existing === null) throw new HttpError(404, "not_found", { field: "routeId" });
  await db.prepare("DELETE FROM driver_route WHERE id = ?").bind(routeId).run();
  await db.prepare("UPDATE driver_profile SET updated_at = ? WHERE id = ?").bind(now, driverProfileId).run();
}

export async function setRouteWeekPaused(
  db: Db,
  identityId: string,
  routeId: string,
  paused: boolean,
  now: number,
): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  const existing = await db
    .prepare("SELECT id FROM driver_route WHERE id = ? AND driver_profile_id = ?")
    .bind(routeId, driverProfileId)
    .first<Record<string, unknown>>();
  if (existing === null) throw new HttpError(404, "not_found", { field: "routeId" });
  await db
    .prepare("UPDATE driver_route SET paused_week = ?, updated_at = ? WHERE id = ?")
    .bind(paused ? 1 : 0, now, routeId)
    .run();
}

/** D-13 «أين أعمل» — edit sheet fields (immediate). */
export async function saveWorkArea(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  const home = validateGovernorate(body.homeGovernorate, "homeGovernorate");
  const homeArea = validateHomeArea(body.homeArea);
  const serving = validateServingGovernorates(body.servingGovernorates, home);
  await db
    .prepare(
      "UPDATE driver_profile SET home_governorate = ?, home_area = ?, serving_governorates_json = ?, updated_at = ? WHERE id = ?",
    )
    .bind(home, homeArea, JSON.stringify(serving), now, driverProfileId)
    .run();
}

/** D-13 «يوم كامل» — immediate edit. */
export async function saveFullDay(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<void> {
  const driverProfileId = await requireDriverProfileId(db, identityId);
  if (body.fullDayEnabled === true) {
    const price = await validatePriceMinor(db, body.fullDayPriceMinor, "fullDayPriceMinor");
    await db
      .prepare(
        "UPDATE driver_profile SET full_day_enabled = 1, full_day_price_minor = ?, updated_at = ? WHERE id = ?",
      )
      .bind(price, now, driverProfileId)
      .run();
  } else {
    await db
      .prepare(
        "UPDATE driver_profile SET full_day_enabled = 0, full_day_price_minor = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(now, driverProfileId)
      .run();
  }
}

/* ─── D-16 «عدّل معلوماتي» → A-04 review ─────────────────────────────── */

export interface ProfileEditFieldPatch {
  displayName?: string;
  phone?: string;
  photoMediaId?: string;
  vehicleType?: VehicleType;
  plateNo?: string;
  evidence?: Partial<Record<EvidenceCategory, string>>;
}

/** POST /api/delivery-v2/driver/edit — submit the pending change (D-16).
 * A new submission REPLACES any pending one (the spec's «إن أرسلت هذا، يحل
 * محله»). */
export async function submitProfileEdit(
  db: Db,
  identityId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ changeId: string }> {
  const row = await loadDriverRow(db, identityId);
  if (row === null || row.status !== "approved") {
    throw new HttpError(403, "forbidden", { reason: "driver_not_approved" });
  }
  const profile = await loadProfileRow(db, row.id);
  const vehicleRow = await db
    .prepare(
      "SELECT vehicle_type, plate_no FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1",
    )
    .bind(row.id)
    .first<Record<string, unknown>>();
  const patchRaw = readDraftObject(body, "fields");
  const before: Record<string, unknown> = {
    displayName: profile?.displayName ?? null,
    phone: profile?.phone ?? null,
    photoMediaId: profile?.photoMediaId ?? null,
    vehicleType:
      vehicleRow === null ? null : vehicleRow.vehicle_type === null ? null : String(vehicleRow.vehicle_type),
    plateNo: vehicleRow === null ? null : vehicleRow.plate_no === null ? null : String(vehicleRow.plate_no),
  };
  const after: Record<string, unknown> = { ...before };

  if (patchRaw.displayName !== undefined) {
    after.displayName = validateDisplayName(patchRaw.displayName);
  }
  if (patchRaw.phone !== undefined) {
    after.phone = validatePhone(patchRaw.phone);
  }
  if (patchRaw.photoMediaId !== undefined) {
    after.photoMediaId = await requireOwnedMedia(
      db,
      identityId,
      patchRaw.photoMediaId,
      "driver_photo",
      "photoMediaId",
    );
  }
  if (patchRaw.vehicleType !== undefined) {
    after.vehicleType = validateVehicleType(patchRaw.vehicleType);
  }
  if (patchRaw.plateNo !== undefined) {
    after.plateNo = validatePlateNo(patchRaw.plateNo);
  }
  const evidenceBefore: Record<string, string | null> = {};
  const evidenceAfter: Record<string, string | null> = {};
  if (patchRaw.evidence !== undefined) {
    const evidenceRaw = readDraftObject(patchRaw, "evidence");
    const current = await loadEvidence(db, row.id);
    for (const category of EVIDENCE_CATEGORIES) {
      evidenceBefore[category] = current.find(e => e.category === category)?.mediaId ?? null;
      evidenceAfter[category] = evidenceBefore[category];
      const mediaId = evidenceRaw[category];
      if (mediaId !== undefined && mediaId !== null) {
        evidenceAfter[category] = await requireOwnedMedia(
          db,
          identityId,
          mediaId,
          "driver_evidence",
          `evidence.${category}`,
        );
      }
    }
    before.evidence = evidenceBefore;
    after.evidence = { ...evidenceAfter };
  }

  const fields: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      fields[key] = { before: before[key], after: after[key] };
    }
  }
  if (Object.keys(fields).length === 0) {
    throw new HttpError(400, "bad_request", { field: "fields", rule: "nothing_changed" });
  }

  await db
    .prepare(
      "UPDATE driver_profile_change SET status = 'rejected', reason = 'replaced_by_new_edit', decided_at = ?, decided_by = ? WHERE driver_profile_id = ? AND status = 'pending'",
    )
    .bind(now, identityId, row.id)
    .run();
  const changeId = newId("dpc", randomToken);
  await db
    .prepare(
      "INSERT INTO driver_profile_change (id, driver_profile_id, fields_json, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
    )
    .bind(changeId, row.id, JSON.stringify(fields), now)
    .run();
  await driverEvent(db, row.id, "driver", identityId, "profile_edit_submitted", { changeId }, now);
  await notifyAdmins(
    db,
    {
      type: "dv2_a_driver_profile_edit",
      targetPath: adminProfileChangeTarget(changeId),
      /* ش3 (أمر مركز إشعارات واحد 29/12/2026): الاسم في الحمولة — نص
       * الإشعار «عدّل {الاسم} ملفه.» يُركّب منه بدل الرمز الخام. */
      payload: {
        changeId,
        driverProfileId: row.id,
        driverNo: row.driverNo,
        displayName: profile?.displayName ?? null,
      },
      idempotencyKey: `dv2-edit:${changeId}`,
    },
    now,
  );
  return { changeId };
}
