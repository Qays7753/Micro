/**
 * Delivery v2 booking draft (delivery plan part 3ب — الدليل والحجز والرد؛
 * spec §8 O-05/O-06/O-07 and §6 G-02/G-07): the six-section request draft,
 * the project's missing-info completion (O-06), the first-booking consent
 * (G-02 — user, time, and the verbatim 13.1 text copy), the expected-fare
 * computation (route pair any direction / inside-home price / full-day
 * price), and the idempotent send that freezes the payload and the fare at
 * the moment of «أرسل الطلب» (G-07 — the same draft id never duplicates).
 *
 * Binding rules this module keeps:
 *  - «السعر يُثبَّت لحظة الإرسال» (decision 5): offered_fare_minor is
 *    computed and stored ONCE at send; any later change by the driver goes
 *    through bookingRespond's approval flow, never by editing the request.
 *  - «من أين معبّأة من موقع المشروع» — the from/to that is the project's
 *    side is read from delivery_project_profile, never from the filter.
 *  - «بيانات صاحب المشروع تصل السائق مع الطلب» (§1.3): the frozen payload
 *    carries the owner's Arabic name + phone snapshot from the profile.
 *  - G-07 idempotency: draft_key is UNIQUE — a retry with the same draft id
 *    returns the SAME booking, no duplicate rows, no second notification.
 *  - «تجميع الطلبات الجديدة للسائق نفسه خلال 5 دقائق» (§12.1): a second
 *    request within the window upgrades the driver's row to the batch type
 *    with a growing count instead of a second row.
 *  - «إن كان وقت التذكير قد مضى عند الإرسال، لا يُرسل التذكير» (§3.2
 *    row 2): the no-reply reminder mark is set at send time when the
 *    reminder moment is already past — the tick will never remind it.
 */

import { newId, rowNumber, rowString, withDbTransaction, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import { readDeliveryV2Settings } from "./settings.ts";
import { allocateBookingNo } from "./identifiers.ts";
import { loadProfileRow } from "./driverStateViews.ts";
import { JORDAN_GOVERNORATES_LIST } from "./driverValidation.ts";
import { driverBookingTarget, notifyDeliveryV2 } from "./notifications.ts";
import { withLockedBooking } from "./executionSheets.ts";

/* ─── The draft shape (O-05's six sections, frozen as payload_json) ────── */

export type BookingDraftNeed = "deliver_to_customer" | "fetch_ready_goods" | "full_day";

export interface BookingDraftRoutePoint {
  governorate: string;
  area: string;
  description: string;
}

export interface BookingDraftPerson {
  name: string;
  phone: string;
}

export interface BookingDraft {
  needType: BookingDraftNeed;
  from: BookingDraftRoutePoint;
  to: BookingDraftRoutePoint;
  /** المستلم (توصيل لعميل) أو «اسأل عن» (إحضار أغراض). */
  contactPerson: BookingDraftPerson | null;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  load: {
    loadClass: string | null;
    weightBand: string | null;
    pieceCount: number | null;
    description: string | null;
  } | null;
  cod: { amountMinor: string; fareMode: "owner_pays" | "driver_deducts" } | null;
  notes: string | null;
}

export const BOOKING_NEEDS: readonly BookingDraftNeed[] = [
  "deliver_to_customer",
  "fetch_ready_goods",
  "full_day",
];

/** السجل الدائم للحجز (2أ item 4 — «لا يُحذف»). */
export async function bookingEvent(
  db: Db,
  bookingId: string,
  actorKind: "owner" | "driver" | "admin" | "system",
  actorIdentityId: string | null,
  eventType: string,
  axis: "status" | "money" | "no_show" | "rating" | "admin" | "change",
  detail: Record<string, unknown>,
  now: number,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO delivery_booking_event (booking_id, actor_identity_id, actor_kind, axis, event_type, detail_json, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(bookingId, actorIdentityId, actorKind, axis, eventType, JSON.stringify(detail), now)
    .run();
}

/* ─── O-06: the project profile (missing info) ─────────────────────────── */

export interface ProjectProfile {
  ownerDisplayName: string | null;
  ownerPhone: string | null;
  location: BookingDraftRoutePoint | null;
  bookingConsentAt: number | null;
  bookingConsentText: string | null;
}

export async function readProjectProfile(db: Db, projectId: string): Promise<ProjectProfile> {
  const row = await db
    .prepare(
      "SELECT owner_display_name, owner_phone, location_governorate, location_area, location_description, " +
        "booking_consent_at, booking_consent_text FROM delivery_project_profile WHERE project_id = ?",
    )
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (row === null) {
    return {
      ownerDisplayName: null,
      ownerPhone: null,
      location: null,
      bookingConsentAt: null,
      bookingConsentText: null,
    };
  }
  const locationGov = row.location_governorate;
  return {
    ownerDisplayName:
      row.owner_display_name === null || row.owner_display_name === undefined
        ? null
        : String(row.owner_display_name),
    ownerPhone: row.owner_phone === null || row.owner_phone === undefined ? null : String(row.owner_phone),
    location:
      locationGov === null || locationGov === undefined
        ? null
        : {
            governorate: String(locationGov),
            area: String(row.location_area ?? ""),
            description: String(row.location_description ?? ""),
          },
    bookingConsentAt:
      row.booking_consent_at === null || row.booking_consent_at === undefined
        ? null
        : rowNumber(row, "booking_consent_at"),
    bookingConsentText:
      row.booking_consent_text === null || row.booking_consent_text === undefined
        ? null
        : String(row.booking_consent_text),
  };
}

/** O-06 «احفظ وتابع» — يكتب الناقص فقط (UPSERT على سطر المشروع الواحد). */
export async function saveProjectProfile(
  db: Db,
  projectId: string,
  input: { ownerDisplayName?: string; ownerPhone?: string; location?: BookingDraftRoutePoint },
  now: number,
): Promise<void> {
  const existing = await readProjectProfile(db, projectId);
  const name =
    input.ownerDisplayName === undefined ? existing.ownerDisplayName : input.ownerDisplayName.trim();
  const phone = input.ownerPhone === undefined ? existing.ownerPhone : input.ownerPhone.trim();
  const location = input.location === undefined ? existing.location : input.location;
  if (name !== null && name.length > 0 && (name.length < 2 || name.length > 40)) {
    throw new HttpError(400, "bad_request", { field: "ownerDisplayName" });
  }
  if (phone !== null && phone.length > 0 && !/^\d{9,15}$/.test(phone)) {
    throw new HttpError(400, "bad_request", { field: "ownerPhone" });
  }
  if (location !== null) {
    if (!JORDAN_GOVERNORATES_LIST.includes(location.governorate)) {
      throw new HttpError(400, "bad_request", { field: "location.governorate" });
    }
    if (location.area.trim().length < 2 || location.area.trim().length > 40) {
      throw new HttpError(400, "bad_request", { field: "location.area" });
    }
    if (location.description.trim().length < 2 || location.description.trim().length > 200) {
      throw new HttpError(400, "bad_request", { field: "location.description" });
    }
  }
  await db
    .prepare(
      "INSERT INTO delivery_project_profile (project_id, owner_display_name, owner_phone, location_governorate, location_area, location_description, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (project_id) DO UPDATE SET owner_display_name = EXCLUDED.owner_display_name, " +
        "owner_phone = EXCLUDED.owner_phone, location_governorate = EXCLUDED.location_governorate, " +
        "location_area = EXCLUDED.location_area, location_description = EXCLUDED.location_description, " +
        "updated_at = EXCLUDED.updated_at",
    )
    .bind(
      projectId,
      name,
      phone,
      location === null ? null : location.governorate,
      location === null ? null : location.area.trim(),
      location === null ? null : location.description.trim(),
      now,
      now,
    )
    .run();
}

/** G-02 «أوافق وأتابع» — يسجّل الموافقة: المستخدم والوقت ونسخة النص (13.1). */
export async function recordBookingConsent(
  db: Db,
  projectId: string,
  ownerIdentityId: string,
  consentText: string,
  now: number,
): Promise<void> {
  const text = consentText.trim();
  if (text.length < 10 || text.length > 2000) {
    throw new HttpError(400, "bad_request", { field: "consentText" });
  }
  const profile = await readProjectProfile(db, projectId);
  await db
    .prepare(
      "INSERT INTO delivery_project_profile (project_id, owner_display_name, owner_phone, location_governorate, location_area, location_description, booking_consent_at, booking_consent_text, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (project_id) DO UPDATE SET booking_consent_at = EXCLUDED.booking_consent_at, " +
        "booking_consent_text = EXCLUDED.booking_consent_text, updated_at = EXCLUDED.updated_at",
    )
    .bind(
      projectId,
      profile.ownerDisplayName,
      profile.ownerPhone,
      profile.location === null ? null : profile.location.governorate,
      profile.location === null ? null : profile.location.area,
      profile.location === null ? null : profile.location.description,
      now,
      text,
      now,
      now,
    )
    .run();
  void ownerIdentityId;
}

/* ─── O-05: the expected fare (ActionBar) ──────────────────────────────── */

/** السعر المتوقع: زوج المحافظات بأي اتجاه، أو «داخل محافظته» إن كانتا
 * محافظته، أو سعر اليوم الكامل. bلا سعر ⇒ يحدد السائق السعر. */
export async function expectedFareForDraft(
  db: Db,
  driverProfileId: string,
  draft: BookingDraft,
): Promise<{ expectedFareMinor: string | null; source: "route_pair" | "inside_home" | "full_day" | null }> {
  const profile = await loadProfileRow(db, driverProfileId);
  if (profile === null) throw new HttpError(404, "not_found", { reason: "driver_not_found" });
  if (draft.needType === "full_day") {
    return {
      expectedFareMinor: profile.fullDayPriceMinor,
      source: profile.fullDayPriceMinor === null ? null : "full_day",
    };
  }
  const from = draft.from.governorate;
  const to = draft.to.governorate;
  if (from === to && profile.homeGovernorate === from) {
    return { expectedFareMinor: await pairPrice(db, driverProfileId, from, to), source: "inside_home" };
  }
  const price = await pairPrice(db, driverProfileId, from, to);
  return { expectedFareMinor: price, source: price === null ? null : "route_pair" };
}

async function pairPrice(db: Db, driverProfileId: string, from: string, to: string): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT price_minor FROM driver_route_price WHERE driver_profile_id = ? AND " +
        "((from_governorate = ? AND to_governorate = ?) OR (from_governorate = ? AND to_governorate = ?))",
    )
    .bind(driverProfileId, from, to, to, from)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return rowString(row, "price_minor");
}

/* ─── O-05/O-07: draft validation + the review payload ─────────────────── */

export interface DraftAnalysis {
  missingInfo: string[];
  firstBooking: boolean;
  consentRecorded: boolean;
  expectedFareMinor: string | null;
  fareSource: "route_pair" | "inside_home" | "full_day" | null;
}

/** M-43 (أمر حماية البيانات والتوصيل 26/12/2026): حد المول نفسه
 * (maxFareMinor) عند الحجز والتعديل — كان يُقبل عند الحجز ثم يُرفض تسجيله
 * عند التسليم (400 في executionSheets)؛ اليوم ما يُقبل عند الحجز مقبول عند
 * التسليم. */
export function validateCodLimit(draft: BookingDraft, maxFareMinor: number): void {
  if (draft.needType === "deliver_to_customer" && draft.cod !== null) {
    const minor = Number(draft.cod.amountMinor);
    if (Number.isInteger(minor) && minor > 0 && minor > maxFareMinor) {
      throw new HttpError(400, "bad_request", { field: "cod.amountMinor", reason: "above_max" });
    }
  }
}

/** «راجع الطلب»: يتحقق ويجمع الناقص (O-06) والسعر المتوقع — بلا إرسال. */
export async function analyzeDraft(
  db: Db,
  projectId: string,
  driverProfileId: string,
  draft: BookingDraft,
  now: number,
): Promise<DraftAnalysis> {
  validateDraft(draft, now);
  /* M-43: الحد عند الإرسال والتعديل معاً (المساران كلاهما يمر هنا). */
  const validateSettings = await readDeliveryV2Settings(db);
  validateCodLimit(draft, validateSettings.maxFareMinor);
  const profile = await readProjectProfile(db, projectId);
  const missingInfo: string[] = [];
  if (profile.ownerDisplayName === null || profile.ownerDisplayName.trim().length < 2) {
    missingInfo.push("owner_name");
  }
  if (profile.ownerPhone === null || !/^\d{9,15}$/.test(profile.ownerPhone)) {
    missingInfo.push("owner_phone");
  }
  if (profile.location === null) {
    missingInfo.push("project_location");
  }
  const countRow = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE project_id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  const firstBooking = Number(countRow?.n ?? 0) === 0;
  const fare = await expectedFareForDraft(db, driverProfileId, draft);
  return {
    missingInfo,
    firstBooking,
    consentRecorded: profile.bookingConsentAt !== null,
    expectedFareMinor: fare.expectedFareMinor,
    fareSource: fare.source,
  };
}

function requireGovernorate(point: BookingDraftRoutePoint, field: string): void {
  if (!JORDAN_GOVERNORATES_LIST.includes(point.governorate)) {
    throw new HttpError(400, "bad_request", { field });
  }
  if (point.area.trim().length < 2 || point.area.trim().length > 40) {
    throw new HttpError(400, "bad_request", { field: `${field}.area` });
  }
  if (point.description.trim().length < 2 || point.description.trim().length > 200) {
    throw new HttpError(400, "bad_request", { field: `${field}.description` });
  }
}

/** M-39 (أمر حماية البيانات والتوصيل 26/12/2026): نافذة وقت الوصول
 * الواحدة على الخادم — تُستخدم في الإرسال والتعديل وإنشاء الاقتراح
 * (وقبوله): كل القيم أعداد صحيحة، والبداية بعد الآن (كانت النهاية وحدها
 * تفحص فمرّ حجز بدايته ماضية أو صفر ثم أنهته المهمة المجدولة)، والنهاية
 * بعد البداية بساعة على الأقل (الحد القائم)، والجاهزية والجلب قبل نهاية
 * الوصول. كل وقت غير صالح يعطي 400 باسم الحقل. */
export function requireArrivalWindow(input: {
  readyFrom: number | null;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt?: number | null;
  now: number;
}): void {
  if (!Number.isSafeInteger(input.arrivalStart) || !Number.isSafeInteger(input.arrivalEnd)) {
    throw new HttpError(400, "bad_request", { field: "arrivalWindow", reason: "not_integers" });
  }
  if (input.readyFrom !== null && !Number.isSafeInteger(input.readyFrom)) {
    throw new HttpError(400, "bad_request", { field: "readyFrom", reason: "not_integer" });
  }
  if (input.pickupAt !== undefined && input.pickupAt !== null && !Number.isSafeInteger(input.pickupAt)) {
    throw new HttpError(400, "bad_request", { field: "pickupAt", reason: "not_integer" });
  }
  /* البداية بعد الآن — مضت البداية (أو صفر) مرفوض. */
  if (input.arrivalStart <= input.now) {
    throw new HttpError(400, "bad_request", { field: "arrivalStart", reason: "past" });
  }
  if (input.arrivalEnd <= input.arrivalStart) {
    throw new HttpError(400, "bad_request", { field: "arrivalWindow", reason: "end_after_start" });
  }
  /* الحد القائم: ساعة على الأقل بين البداية والنهاية. */
  if (input.arrivalEnd - input.arrivalStart < 60 * 60 * 1000) {
    throw new HttpError(400, "bad_request", { field: "arrivalWindow", reason: "hour_minimum" });
  }
  /* الجاهزية والجلب قبل نهاية الوصول. */
  if (input.readyFrom !== null && input.readyFrom >= input.arrivalEnd) {
    throw new HttpError(400, "bad_request", { field: "readyFrom", reason: "before_arrival_end" });
  }
  if (input.pickupAt !== undefined && input.pickupAt !== null && input.pickupAt > input.arrivalEnd) {
    throw new HttpError(400, "bad_request", { field: "pickupAt", reason: "outside_ready_to_arrival" });
  }
}

function validateDraft(draft: BookingDraft, now: number): void {
  if (!BOOKING_NEEDS.includes(draft.needType)) {
    throw new HttpError(400, "bad_request", { field: "needType" });
  }
  if (draft.needType === "full_day") {
    requireGovernorate(draft.from, "from");
    /* M-39: النافذة الموحدة (بما فيها بداية بعد الآن وجاهزية قبل النهاية). */
    requireArrivalWindow({
      readyFrom: draft.readyFrom,
      arrivalStart: draft.arrivalStart,
      arrivalEnd: draft.arrivalEnd,
      now,
    });
    return;
  }
  requireGovernorate(draft.from, "from");
  requireGovernorate(draft.to, "to");
  if (draft.contactPerson === null) {
    throw new HttpError(400, "bad_request", { field: "contactPerson" });
  }
  if (draft.contactPerson.name.trim().length < 2 || draft.contactPerson.name.trim().length > 40) {
    throw new HttpError(400, "bad_request", { field: "contactPerson.name" });
  }
  if (!/^\d{9,15}$/.test(draft.contactPerson.phone)) {
    throw new HttpError(400, "bad_request", { field: "contactPerson.phone" });
  }
  /* M-39: النافذة الموحدة — البداية بعد الآن والساعة الدنيا والجاهزية
   * قبل النهاية (كانت البداية الماضية أو الصفر تمر وتُنهيها المهمة). */
  requireArrivalWindow({
    readyFrom: draft.readyFrom,
    arrivalStart: draft.arrivalStart,
    arrivalEnd: draft.arrivalEnd,
    now,
  });
  if (draft.notes !== null && draft.notes.length > 300) {
    throw new HttpError(400, "bad_request", { field: "notes" });
  }
  if (draft.needType === "deliver_to_customer" && draft.cod !== null) {
    const minor = Number(draft.cod.amountMinor);
    if (!Number.isInteger(minor) || minor <= 0) {
      throw new HttpError(400, "bad_request", { field: "cod.amountMinor" });
    }
  }
  if (draft.load !== null && draft.load.pieceCount !== null) {
    if (draft.load.pieceCount < 1 || draft.load.pieceCount > 200) {
      throw new HttpError(400, "bad_request", { field: "load.pieceCount" });
    }
  }
}

/* ─── The send (O-07 «أرسل الطلب» — idempotent by draft key) ───────────── */

export interface SendBookingResult {
  bookingId: string;
  bookingNo: number;
  /** true حين كان الطلب موجوداً بالفعل بنفس معرّف المسودة (G-07). */
  duplicate: boolean;
}

export async function sendBookingRequest(
  db: Db,
  ownerIdentityId: string,
  projectId: string,
  driverProfileId: string,
  draftId: string,
  draft: BookingDraft,
  now: number,
): Promise<SendBookingResult> {
  const settings = await readDeliveryV2Settings(db);
  const existing = await db
    .prepare("SELECT id, booking_no FROM delivery_booking WHERE draft_key = ?")
    .bind(draftId)
    .first<Record<string, unknown>>();
  if (existing !== null) {
    return {
      bookingId: rowString(existing, "id"),
      bookingNo: rowNumber(existing, "booking_no"),
      duplicate: true,
    };
  }
  const analysis = await analyzeDraft(db, projectId, driverProfileId, draft, now);
  if (analysis.missingInfo.length > 0) {
    throw new HttpError(400, "missing_info", { missing: analysis.missingInfo });
  }
  if (analysis.firstBooking && !analysis.consentRecorded) {
    throw new HttpError(409, "consent_required", { reason: "first_booking_g02" });
  }
  const projectRow = await db
    .prepare("SELECT id, name, delivery_suspended_at, deleted_at FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  if (projectRow === null) throw new HttpError(404, "not_found", { reason: "project_not_found" });
  /* أمر ما قبل الإطلاق 4.2 (حجز أثناء الحذف): مشروع مقبّر (شاهد قبر حذف
   * الحساب) لا يُرسل عليه حجز — 409 صادقة قبل أي أثر. المسار العادي
   * يصدّه findOwnProject بـ404 قبل الوصول إلى هنا؛ هذا الحارس (والحارس
   * الذري داخل الإدراج أدناه) يغلقان نافذة السباق بين القراءة والإدراج
   * مهما صار الحذف بينهما. */
  if (projectRow.deleted_at !== null && projectRow.deleted_at !== undefined) {
    throw new HttpError(409, "project_deleted", { reason: "project_tombstoned" });
  }
  if (projectRow.delivery_suspended_at !== null && projectRow.delivery_suspended_at !== undefined) {
    throw new HttpError(409, "project_delivery_suspended", { reason: "o16_banner" });
  }
  const driverRow = await db
    .prepare("SELECT id, status, accepting_new, identity_id FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (
    driverRow === null ||
    rowString(driverRow, "status") !== "approved" ||
    Number(driverRow.accepting_new) !== 1
  ) {
    throw new HttpError(409, "driver_not_accepting", { reason: "o07_send_failure" });
  }
  /* 4ج (الجزء 15 «الخصوصية والقواعد»، 09/12/2026): منع حجز المستخدم مع
   * نفسه خادميًا — أي مشروع له وأي طريق (الدليل، والروابط، و«احجز الطلب
   * نفسه» O-13، وطلبات مانج O-14): قوائم العرض تستثني سائق المستخدم
   * نفسه (شارة «أنت» في O-01 واستثناء O-14 الخادمي)، وهذا الحارس نقطة
   * الخنق الأخيرة على الإرسال نفسه فلا يمر حجز إلى سائق المستخدم مهما
   * صُنع الطلب — المسارات العرضية وحدها لم تكن تحرس الإرسال. */
  if (rowString(driverRow, "identity_id") === ownerIdentityId) {
    throw new HttpError(403, "forbidden", { reason: "self_booking_forbidden" });
  }
  const profile = await readProjectProfile(db, projectId);
  const payload = {
    v: 1,
    draft,
    ownerContact: { name: profile.ownerDisplayName, phone: profile.ownerPhone },
    projectName: rowString(projectRow, "name"),
  };
  const bookingId = newId("bkg", randomToken);
  const bookingNo = await allocateBookingNo(db);
  /* M-20 (أمر حماية البيانات 26/12/2026): الإدراج والسجل والتذكير
   * والإشعار معاً في معاملة واحدة — انقطاع أو فشل أي خطوة يرجع الحجز
   * كله فلا حجز بلا سجل ولا إشعار. سباق draft_key يُلغي المعاملة نفسها
   * فيُلتقط خارجها (أدناه) ثم يُقرأ الحجز الموجود (إعادة المحاولة تنتج
   * سجلاً وإشعاراً واحدَين لا اثنين). */
  try {
    await withDbTransaction(db, async tx => {
      /* M-14 (أمر 26/12/2026): قفل صف السائق FOR SHARE داخل المعاملة —
       * إزالة الدور المتزامنة تنتظر هنا ولا يمر حجز لسائق مُزال. */
      const driverLocked = await tx
        .prepare("SELECT id, status, accepting_new FROM driver_profile WHERE id = ? FOR SHARE")
        .bind(driverProfileId)
        .first<Record<string, unknown>>();
      if (
        driverLocked === null ||
        rowString(driverLocked, "status") !== "approved" ||
        Number(driverLocked.accepting_new) !== 1
      ) {
        throw new HttpError(409, "driver_not_accepting", { reason: "o07_send_failure" });
      }
      /* أمر ما قبل الإطلاق 4.2 (حجز أثناء الحذف): الحارس داخل الإدراج الذري
       * نفسه — الإدراج لا يمر إلا والمشروع حيًّا (deleted_at IS NULL) وهوية
       * الطالب لم تُعلَّم محذوفة في اللحظة نفسها؛ الصفر صفوف = الحارس صدّ
       * الإدراج (لا استثناء) فيفرَّق صادقًا أدناه. سباق draft_key يبقى
       * استثناء تفرد يُلتقط خارج المعاملة كما كان (G-07). */
      const result = await tx
        .prepare(
          "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, " +
            "need_type, payload_json, load_class, weight_band, piece_count, full_day, full_day_price_minor, " +
            "ready_from, arrival_start, arrival_end, cod_amount_minor, cod_status, offered_fare_minor, " +
            "draft_key, status, status_reason, created_at, updated_at) " +
            "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_driver', NULL, ?, ? " +
            "FROM network_project p " +
            "WHERE p.id = ? AND p.deleted_at IS NULL " +
            "AND NOT EXISTS (SELECT 1 FROM network_identity i WHERE i.id = ? AND i.deleted_at IS NOT NULL)",
        )
        .bind(
          bookingId,
          bookingNo,
          projectId,
          driverProfileId,
          ownerIdentityId,
          draft.needType,
          JSON.stringify(payload),
          draft.load?.loadClass ?? null,
          draft.load?.weightBand ?? null,
          draft.load?.pieceCount ?? null,
          draft.needType === "full_day",
          draft.needType === "full_day" ? analysis.expectedFareMinor : null,
          draft.readyFrom,
          draft.arrivalStart,
          draft.arrivalEnd,
          draft.cod?.amountMinor ?? null,
          draft.cod === null ? "none" : "declared_by_driver",
          analysis.expectedFareMinor,
          draftId,
          now,
          now,
          projectId,
          ownerIdentityId,
        )
        .run();
      const inserted = Number(result.meta.changes ?? 0);
      if (inserted === 0) {
        /* الحارس الذري صدّ الإدراج: المشروع قُبّر أو الهوية حُذفت بين الفحص
         * المسبق وهذه اللحظة — فرّق صادقًا (استثناء draft_key استُهلك في catch
         * أعلاه، فما وصل هنا رفض حارس لا سباق مفاتيح). */
        const guard = await tx
          .prepare(
            "SELECT (SELECT deleted_at FROM network_project WHERE id = ?) AS project_deleted_at, " +
              "(SELECT deleted_at FROM network_identity WHERE id = ?) AS identity_deleted_at",
          )
          .bind(projectId, ownerIdentityId)
          .first<Record<string, unknown>>();
        if (guard !== null && guard.project_deleted_at !== null && guard.project_deleted_at !== undefined) {
          throw new HttpError(409, "project_deleted", { reason: "project_tombstoned" });
        }
        throw new HttpError(409, "booking_conflict", { reason: "identity_deleted" });
      }
      await bookingEvent(
        tx,
        bookingId,
        "owner",
        ownerIdentityId,
        "request_sent",
        "status",
        { bookingNo, offeredFareMinor: analysis.expectedFareMinor },
        now,
      );
      // «إن كان وقت التذكير قد مضى عند الإرسال، لا يُرسل التذكير» (§3.2)
      const reminderMoment =
        Math.min(draft.readyFrom, draft.arrivalStart) - settings.notifyNoReplyHours * 60 * 60 * 1000;
      if (reminderMoment <= now) {
        await tx
          .prepare("UPDATE delivery_booking SET no_reply_reminded_at = ?, updated_at = ? WHERE id = ?")
          .bind(now, now, bookingId)
          .run();
      }
      await notifyDriverOfNewRequest(
        tx,
        rowString(driverRow, "identity_id"),
        bookingId,
        bookingNo,
        payload.projectName,
        now,
      );
    });
  } catch (error) {
    /* M-20: تكرار draft_key وحده هو إعادة الطلب الموجود (G-07) — المعاملة
     * أُلغيت بالكامل فلا أثر ناقص؛ أي خطأ آخر يظهر كما هو. */
    const duplicateDraftKey =
      String((error as { code?: unknown }).code) === "23505" &&
      /uq_delivery_booking_draft_key/.test(String((error as { message?: unknown }).message));
    if (duplicateDraftKey) {
      const raced = await db
        .prepare("SELECT id, booking_no FROM delivery_booking WHERE draft_key = ?")
        .bind(draftId)
        .first<Record<string, unknown>>();
      if (raced !== null) {
        return {
          bookingId: rowString(raced, "id"),
          bookingNo: rowNumber(raced, "booking_no"),
          duplicate: true,
        };
      }
      throw new HttpError(409, "booking_conflict", { reason: "insert_failed" });
    }
    throw error;
  }
  return { bookingId, bookingNo, duplicate: false };
}

/** §12.1 التجميع: طلبات جديدة للسائق نفسه خلال 5 دقائق ⇒ صف واحد ينمو عدده.
 * أمر ما قبل الإطلاق 3.3 (سباق تجميع الإشعارات): الرفع أو الإدراج كله في
 * معاملة واحدة — قفل صف هوية السائق (نقطة التسلسل الواحدة) يمنع أول
 * إرسالين متوازيين من كتابة صفين (لا إشعارين متوازيين)، وقفل صف الإشعار
 * المرشح (FOR UPDATE) يمنع العدّ الناقص عند رفعين متوازيين للصف نفسه. */
async function notifyDriverOfNewRequest(
  db: Db,
  driverIdentityId: string,
  bookingId: string,
  bookingNo: number,
  projectName: string,
  now: number,
): Promise<void> {
  const windowStart = now - 5 * 60 * 1000;
  await db
    .prepare(
      "WITH locked AS (" +
        "SELECT id FROM network_identity WHERE id = ? FOR UPDATE" +
        "), candidate AS (" +
        "SELECT id FROM network_notification WHERE identity_id = ? AND " +
        "(type = 'dv2_d_new_request' OR type = 'dv2_d_new_requests_batch') AND created_at > ? " +
        "ORDER BY created_at DESC LIMIT 1 FOR UPDATE" +
        "), bumped AS (" +
        "UPDATE network_notification SET type = 'dv2_d_new_requests_batch', " +
        "payload_json = (payload_json::jsonb || jsonb_build_object('count', CASE " +
        "WHEN jsonb_typeof(payload_json::jsonb -> 'count') = 'number' " +
        "THEN (payload_json::jsonb ->> 'count')::int + 1 ELSE 2 END, 'project', ?::text))::text, " +
        "created_at = ? WHERE id IN (SELECT id FROM candidate) RETURNING id" +
        "), inserted AS (" +
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) " +
        "SELECT ?, 'dv2_d_new_request', ?, jsonb_build_object('bookingNo', ?::int, 'project', ?::text)::text, ?, ? " +
        "WHERE NOT EXISTS (SELECT 1 FROM bumped) ON CONFLICT DO NOTHING" +
        ") SELECT 1 AS ok FROM locked",
    )
    .bind(
      driverIdentityId,
      driverIdentityId,
      windowStart,
      projectName,
      now,
      driverIdentityId,
      driverBookingTarget(bookingId),
      bookingNo,
      projectName,
      now,
      `dv2_new_request:${bookingId}`,
    )
    .first();
}

/* ─── «عدّل الطلب» قبل رد السائق (ر-ص2) ───────────────────────────────── */

export async function modifyBookingRequest(
  db: Db,
  ownerIdentityId: string,
  bookingId: string,
  draft: BookingDraft,
  now: number,
): Promise<void> {
  /* M-19: القفل ثم الفحص ثم الكتابة — تعديل المالك متزامن مع قبول السائق:
   * الأول يفوز والثاني يرى الحالة بعد القفل (لا يُمس السعر/الموعد فوق
   * قبول لحظي) وشرط الحالة داخل UPDATE أيضاً. */
  return withLockedBooking(db, bookingId, async (tx, booking) => {
    if (booking.status !== "awaiting_driver") {
      throw new HttpError(409, "not_modifiable", { reason: "driver_already_replied" });
    }
    const projectId = booking.projectId;
    const driverProfileId = booking.driverProfileId;
    validateDraft(draft, now);
    const analysis = await analyzeDraft(tx, projectId, driverProfileId, draft, now);
    if (analysis.missingInfo.length > 0) {
      throw new HttpError(400, "missing_info", { missing: analysis.missingInfo });
    }
    const profile = await readProjectProfile(tx, projectId);
    const projectRow = await tx
      .prepare("SELECT name FROM network_project WHERE id = ?")
      .bind(projectId)
      .first<Record<string, unknown>>();
    const payload = {
      v: 1,
      draft,
      ownerContact: { name: profile.ownerDisplayName, phone: profile.ownerPhone },
      projectName: projectRow === null ? null : rowString(projectRow, "name"),
    };
    /* أمر ما قبل الإطلاق 4.2 (حجز أثناء الحذف — مسار التعديل): الحارس داخل
     * التحديث الذري نفسه — التعديل لا يمر إلا والمشروع حيًّا وهوية الطالب
     * لم تُعلّم محذوفة؛ صفر تغييرات = 409 صادقة (لا تعديل على قبر). */
    const modified = await tx
      .prepare(
        "UPDATE delivery_booking SET payload_json = ?, offered_fare_minor = ?, ready_from = ?, arrival_start = ?, " +
          "arrival_end = ?, cod_amount_minor = ?, modified_at = ?, updated_at = ? WHERE id = ? " +
          "AND status = 'awaiting_driver' " +
          "AND project_id IN (SELECT id FROM network_project WHERE deleted_at IS NULL) " +
          "AND NOT EXISTS (SELECT 1 FROM network_identity i WHERE i.id = ? AND i.deleted_at IS NOT NULL)",
      )
      .bind(
        JSON.stringify(payload),
        analysis.expectedFareMinor,
        draft.readyFrom,
        draft.arrivalStart,
        draft.arrivalEnd,
        draft.cod?.amountMinor ?? null,
        now,
        now,
        bookingId,
        ownerIdentityId,
      )
      .run();
    if (Number(modified.meta.changes ?? 0) === 0) {
      /* داخل القفل الحالة لا تتغير — الصفر تبقى بوابات الحذف الصادقة. */
      const guard = await tx
        .prepare(
          "SELECT (SELECT deleted_at FROM network_project WHERE id = ?) AS project_deleted_at, " +
            "(SELECT deleted_at FROM network_identity WHERE id = ?) AS identity_deleted_at",
        )
        .bind(projectId, ownerIdentityId)
        .first<Record<string, unknown>>();
      if (guard !== null && guard.project_deleted_at !== null && guard.project_deleted_at !== undefined) {
        throw new HttpError(409, "project_deleted", { reason: "project_tombstoned" });
      }
      throw new HttpError(409, "booking_conflict", { reason: "identity_deleted" });
    }
    /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ4): كان التعديل يستبدل المطلوب
     * من الزبون والأجرة المعروضة ومن يدفع الأجرة ويكتب الحدث بلا أي مبلغ
     * فيضيع القديم. صار الحدث يحمل القديم والجديد لما تغيّر فعلاً وحده،
     * والقيم القديمة تُقرأ من صف الحجز المقفل نفسه (المُمرَّر إلى هذا
     * النطاق) لا من قراءة خارج القفل. */
    const nextCodAmountMinor = draft.cod?.amountMinor ?? null;
    const nextCodFareMode = draft.cod?.fareMode ?? null;
    const changes: Record<string, { from: string | null; to: string | null }> = {};
    if (nextCodAmountMinor !== booking.codAmountMinor) {
      changes.codAmountMinor = { from: booking.codAmountMinor, to: nextCodAmountMinor };
    }
    if (analysis.expectedFareMinor !== booking.offeredFareMinor) {
      changes.offeredFareMinor = { from: booking.offeredFareMinor, to: analysis.expectedFareMinor };
    }
    if (nextCodFareMode !== booking.codFareMode) {
      changes.codFareMode = { from: booking.codFareMode, to: nextCodFareMode };
    }
    await bookingEvent(
      tx,
      bookingId,
      "owner",
      ownerIdentityId,
      "request_modified",
      "change",
      Object.keys(changes).length > 0 ? { by: "owner", changes } : { by: "owner" },
      now,
    );
    const driverIdentityRow = await tx
      .prepare("SELECT identity_id FROM driver_profile WHERE id = ?")
      .bind(driverProfileId)
      .first<Record<string, unknown>>();
    if (driverIdentityRow !== null) {
      await notifyDeliveryV2(
        tx,
        {
          identityId: rowString(driverIdentityRow, "identity_id"),
          type: "dv2_d_request_modified",
          targetPath: driverBookingTarget(bookingId),
          payload: { bookingId },
          idempotencyKey: `dv2_request_modified:${bookingId}:${now}`,
        },
        now,
      );
    }
  });
}
