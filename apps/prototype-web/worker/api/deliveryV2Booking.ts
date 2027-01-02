/**
 * Delivery v2 booking API (delivery plan part 3ب — الدليل والحجز الرد):
 * the directory surfaces (V-01/V-02 for guests, O-01/O-02/O-04 for owners),
 * the booking draft cycle (O-05/O-06/O-07/G-02/G-07), the owner's bookings
 * and decisions (O-09/O-10/O-11.1/G-09), the driver's requests and reply
 * sheets (D-05/D-06/D-08), and the administration's project suspension
 * (ر-أ7/A-15 → the O-16 state).
 *
 * Postures (the 2أ/3أ inheritance; the admin line updated by أ.9):
 *  - The DIRECTORY and the public driver file are flag-gated but SESSION-
 *    OPTIONAL — a guest browses them (V-01/V-02: «الرقم لا يُرسل للهاتف»
 *    is enforced server-side in the read, never hidden client-only).
 *  - Every other route is fail-closed behind the `delivery_v2` flag AND a
 *    real session; driver reply routes additionally require the caller's
 *    approved driver profile; admin routes sit behind the ONE admin
 *    checkpoint `requireAdmin` alone (أ.1/أ.9 — لوحة الإدارة): the admin
 *    account passes through no user feature flag.
 *  - Writes run as plain audited routes (the send is idempotent by draft
 *    key — G-07); reads are plain authed routes.
 */

import { nowMs } from "../clock.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { audit } from "../audit.ts";
import { rowString, type Db } from "../db/db.ts";
import { authenticate } from "../api/auth.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { requireAdmin, refuseAdminBusinessAction } from "../auth/admin.ts";
/* 4ب (08/12/2026): حد قراءة الضيف نفسه الذي كان على مسارات v1 العامة
 * (F-09 — تحكم إساءة الاستخدام) ينزل على قراءات الدليل العام v2. */
import { enforceDeliveryWriteLimit, enforceGuestReadLimit } from "../ratelimit.ts";
import {
  listDirectory,
  getDriverPublicProfile,
  getDriverPublicProfileByNo,
  toggleFavorite,
  type DirectoryFilter,
} from "../application/delivery/driverDirectory.ts";
import {
  analyzeDraft,
  modifyBookingRequest,
  readProjectProfile,
  recordBookingConsent,
  saveProjectProfile,
  sendBookingRequest,
  type BookingDraft,
  type BookingDraftNeed,
  type BookingDraftRoutePoint,
} from "../application/delivery/bookingDraft.ts";
import {
  driverApprove,
  driverApologize,
  ownerApprovePrice,
  ownerCancelAfterConfirm,
  ownerCancelBeforeReply,
  ownerRejectPrice,
  restoreProjectDelivery,
  suspendProjectDelivery,
} from "../application/delivery/bookingRespond.ts";
import {
  getBookingDetail,
  listDriverRequests,
  listDriverWork,
  listOwnerBookings,
  readProjectDeliveryState,
} from "../application/delivery/bookingViews.ts";
import { findOwnProject, listProjects } from "../application/delivery/projects.ts";
import {
  requireDriverProfileId,
  requireExecutionDriverProfileId,
} from "../application/delivery/driverStateViews.ts";
import { JORDAN_GOVERNORATES_LIST } from "../application/delivery/driverValidation.ts";

const ROUTE_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;

async function readBody(ctx: RouteContext): Promise<Record<string, unknown>> {
  return (await readJsonBody(ctx.request)) as Record<string, unknown>;
}

function pathId(ctx: RouteContext, key: string): string {
  const value = ctx.params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "bad_request", { field: key });
  }
  return value;
}

/** Flag-gated, session-OPTIONAL wrapper (V-01/V-02 — the guest posture). */
function guestGated(handler: (ctx: RouteContext, auth: AuthenticatedContext | null) => Promise<Response>) {
  return async (ctx: RouteContext) => {
    // الجلسة اختيارية هنا: الزائر بلا إيميل فلا يدخل عبر قائمة المختبِرين.
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!(await deliveryV2Access(ctx.env.DB, auth?.email ?? null, auth?.identityId)).enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    return handler(ctx, auth);
  };
}

/** Session + flag (the 2أ party posture). */
function ownerGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    if (!(await deliveryV2Access(ctx.env.DB, auth.email, auth.identityId)).enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    return handler(ctx, auth);
  });
}

/** أمر ما قبل الإطلاق 3.4 (SYS-13): كتابة توصيل صاحب المشروع — البوابة
 * نفسها ثم حد كتابات التوصيل لكل هوية (30/10 دقائق افتراضيًا عبر
 * rate.limits)؛ القراءات والإدارة بلا حد جديد. */
function ownerWrite(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return ownerGated(async (ctx, auth) => {
    await enforceDeliveryWriteLimit(ctx.env.DB, auth, nowMs());
    return handler(ctx, auth);
  });
}

/** Session + the ONE admin checkpoint (أ.1/أ.9 — لوحة الإدارة): فحص المدير
 * وحده؛ الإدارة لا تمر على مفاتيح ميزات المستخدمين. */
function adminDeliveryGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    requireAdmin(auth);
    return handler(ctx, auth);
  });
}

async function activeProjectId(
  db: Db,
  auth: AuthenticatedContext,
  raw: string | null,
): Promise<string | null> {
  if (raw === null || raw.length === 0) return null;
  return (await findOwnProject(db, auth.identityId, raw)).id;
}

/** السائق ذاته إن كان لحساب المستخدم ملف سائق (شارة «أنت»/استثناء وضع الاختيار). */
async function loadSelfDriverProfileId(db: Db, auth: AuthenticatedContext): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(auth.identityId)
    .first<{ id: string }>();
  return row === null ? null : String(row.id);
}

/* ─── V-01/V-02 + O-01/O-02/O-04: الدليل وملف السائق ─────────────────── */

async function getDirectory(ctx: RouteContext, auth: AuthenticatedContext | null): Promise<Response> {
  /* 4ب (08/12/2026): F-09 — حد قراءة الضيف على القراءة العامة المجهولة. */
  if (auth === null) {
    await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  }
  const params = ctx.url.searchParams;
  const filter: DirectoryFilter = {
    fromGovernorate: params.get("from"),
    toGovernorate: params.get("to"),
    day: params.get("day"),
    vehicleType: params.get("vehicle"),
    favoritesOnly: params.get("favorites") === "1",
  };
  if (filter.fromGovernorate !== null && !JORDAN_GOVERNORATES_LIST.includes(filter.fromGovernorate)) {
    throw new HttpError(400, "bad_request", { field: "from" });
  }
  if (filter.toGovernorate !== null && !JORDAN_GOVERNORATES_LIST.includes(filter.toGovernorate)) {
    throw new HttpError(400, "bad_request", { field: "to" });
  }
  if (filter.day !== null && !(ROUTE_DAYS as readonly string[]).includes(filter.day)) {
    throw new HttpError(400, "bad_request", { field: "day" });
  }
  let projectId: string | null = null;
  let selfDriverProfileId: string | null = null;
  if (auth !== null) {
    projectId = await activeProjectId(ctx.env.DB, auth, params.get("projectId"));
    selfDriverProfileId = await loadSelfDriverProfileId(ctx.env.DB, auth);
  }
  const result = await listDirectory(ctx.env.DB, filter, {
    projectId,
    selfDriverProfileId,
    excludeDriverProfileId: params.get("exclude"),
  });
  const suspension = projectId === null ? null : await readProjectDeliveryState(ctx.env.DB, projectId);
  return jsonResponse({ ...result, suspension });
}

async function getDriverEntry(ctx: RouteContext, auth: AuthenticatedContext | null): Promise<Response> {
  /* 4ب (08/12/2026): F-09 — حد قراءة الضيف على القراءة العامة المجهولة. */
  if (auth === null) {
    await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  }
  const driverNo = Number(pathId(ctx, "driverNo"));
  if (!Number.isInteger(driverNo) || driverNo <= 0) {
    throw new HttpError(400, "bad_request", { field: "driverNo" });
  }
  let projectId: string | null = null;
  let selfDriverProfileId: string | null = null;
  if (auth !== null) {
    projectId = await activeProjectId(ctx.env.DB, auth, ctx.url.searchParams.get("projectId"));
    selfDriverProfileId = await loadSelfDriverProfileId(ctx.env.DB, auth);
  }
  const profile = await getDriverPublicProfileByNo(ctx.env.DB, driverNo, {
    authenticated: auth !== null,
    favoriteProjectId: projectId,
    selfDriverProfileId,
  });
  return jsonResponse({ profile });
}

async function getDriverProfile(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = await activeProjectId(ctx.env.DB, auth, ctx.url.searchParams.get("projectId"));
  const selfDriverProfileId = await loadSelfDriverProfileId(ctx.env.DB, auth);
  const profile = await getDriverPublicProfile(ctx.env.DB, pathId(ctx, "driverProfileId"), {
    authenticated: true,
    favoriteProjectId: projectId,
    selfDriverProfileId,
  });
  return jsonResponse({ profile });
}

async function postFavorite(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const projectId = await activeProjectId(
    ctx.env.DB,
    auth,
    typeof body.projectId === "string" ? body.projectId : null,
  );
  if (projectId === null) throw new HttpError(400, "bad_request", { field: "projectId" });
  if (typeof body.driverProfileId !== "string")
    throw new HttpError(400, "bad_request", { field: "driverProfileId" });
  await toggleFavorite(ctx.env.DB, projectId, body.driverProfileId, body.favorite === true, nowMs());
  return jsonResponse({ ok: true });
}

/* ─── O-05/O-06/O-07/G-02/G-07: المسودة والإرسال ─────────────────────── */

function readRoutePoint(raw: unknown, field: string): BookingDraftRoutePoint {
  if (raw === null || typeof raw !== "object") throw new HttpError(400, "bad_request", { field });
  const value = raw as Record<string, unknown>;
  if (
    typeof value.governorate !== "string" ||
    typeof value.area !== "string" ||
    typeof value.description !== "string"
  ) {
    throw new HttpError(400, "bad_request", { field });
  }
  return { governorate: value.governorate, area: value.area, description: value.description };
}

function readDraft(raw: unknown): BookingDraft {
  if (raw === null || typeof raw !== "object") throw new HttpError(400, "bad_request", { field: "draft" });
  const value = raw as Record<string, unknown>;
  const needType = value.needType as BookingDraftNeed;
  const loadRaw = value.load as Record<string, unknown> | null | undefined;
  const codRaw = value.cod as Record<string, unknown> | null | undefined;
  const personRaw = value.contactPerson as Record<string, unknown> | null | undefined;
  return {
    needType,
    from: readRoutePoint(value.from, "from"),
    to: readRoutePoint(value.to, "to"),
    contactPerson:
      personRaw === null || personRaw === undefined
        ? null
        : { name: String(personRaw.name ?? ""), phone: String(personRaw.phone ?? "") },
    readyFrom: Number(value.readyFrom),
    arrivalStart: Number(value.arrivalStart),
    arrivalEnd: Number(value.arrivalEnd),
    load:
      loadRaw === null || loadRaw === undefined
        ? null
        : {
            loadClass: loadRaw.loadClass === undefined ? null : String(loadRaw.loadClass),
            weightBand: loadRaw.weightBand === undefined ? null : String(loadRaw.weightBand),
            pieceCount: loadRaw.pieceCount === undefined ? null : Number(loadRaw.pieceCount),
            description: loadRaw.description === undefined ? null : String(loadRaw.description),
          },
    cod:
      codRaw === null || codRaw === undefined
        ? null
        : {
            amountMinor: String(codRaw.amountMinor ?? ""),
            fareMode: codRaw.fareMode === "driver_deducts" ? "driver_deducts" : "owner_pays",
          },
    notes: value.notes === undefined || value.notes === null ? null : String(value.notes),
  };
}

async function resolveProject(ctx: RouteContext, auth: AuthenticatedContext, body: Record<string, unknown>) {
  const raw = typeof body.projectId === "string" ? body.projectId : null;
  if (raw === null) throw new HttpError(400, "bad_request", { field: "projectId" });
  return findOwnProject(ctx.env.DB, auth.identityId, raw);
}

async function getBookingContext(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const driverProfileId = ctx.url.searchParams.get("driverProfileId") ?? "";
  if (driverProfileId.length === 0) throw new HttpError(400, "bad_request", { field: "driverProfileId" });
  const projectId = ctx.url.searchParams.get("projectId") ?? "";
  if (projectId.length === 0) throw new HttpError(400, "bad_request", { field: "projectId" });
  const project = await findOwnProject(ctx.env.DB, auth.identityId, projectId);
  const profile = await readProjectProfile(ctx.env.DB, project.id);
  const driverProfile = await getDriverPublicProfile(ctx.env.DB, driverProfileId, {
    authenticated: true,
    favoriteProjectId: project.id,
    selfDriverProfileId: null,
  });
  const countRow = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE project_id = ?")
    .bind(project.id)
    .first<Record<string, unknown>>();
  const projects = await listProjects(ctx.env.DB, auth.identityId);
  return jsonResponse({
    project: { id: project.id, name: project.name, ordinal: project.ordinal },
    projectsCount: projects.length,
    profile,
    firstBooking: Number(countRow?.n ?? 0) === 0,
    driver: driverProfile,
  });
}

async function postProfile(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  const locationRaw = body.location as Record<string, unknown> | null | undefined;
  await saveProjectProfile(
    ctx.env.DB,
    project.id,
    {
      ownerDisplayName: body.ownerDisplayName === undefined ? undefined : String(body.ownerDisplayName),
      ownerPhone: body.ownerPhone === undefined ? undefined : String(body.ownerPhone),
      location: locationRaw === undefined ? undefined : readRoutePoint(locationRaw, "location"),
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function postConsent(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  if (typeof body.consentText !== "string") throw new HttpError(400, "bad_request", { field: "consentText" });
  await recordBookingConsent(ctx.env.DB, project.id, auth.identityId, body.consentText, nowMs());
  return jsonResponse({ ok: true });
}

async function postAnalyze(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  if (typeof body.driverProfileId !== "string")
    throw new HttpError(400, "bad_request", { field: "driverProfileId" });
  const analysis = await analyzeDraft(
    ctx.env.DB,
    project.id,
    body.driverProfileId,
    readDraft(body.draft),
    nowMs(),
  );
  return jsonResponse({ analysis });
}

async function postSend(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  /* أ.2.1 (لوحة الإدارة): الحارس الموحد — حساب الإدارة لا يحجز. */
  await refuseAdminBusinessAction(
    ctx.env.DB,
    auth,
    { action: "delivery_booking", objectType: "delivery_booking", route: "/api/delivery-v2/booking/send" },
    nowMs(),
  );
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  if (typeof body.driverProfileId !== "string")
    throw new HttpError(400, "bad_request", { field: "driverProfileId" });
  if (typeof body.draftId !== "string" || body.draftId.length < 8) {
    throw new HttpError(400, "bad_request", { field: "draftId" });
  }
  const result = await sendBookingRequest(
    ctx.env.DB,
    auth.identityId,
    project.id,
    body.driverProfileId,
    body.draftId,
    readDraft(body.draft),
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_booking_sent",
      objectType: "delivery_booking",
      objectId: result.bookingId,
      result: "success",
      meta: { bookingNo: result.bookingNo, duplicate: result.duplicate },
    },
    nowMs(),
  );
  return jsonResponse({ ...result }, 201);
}

async function postModify(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  if (typeof body.bookingId !== "string") throw new HttpError(400, "bad_request", { field: "bookingId" });
  await modifyBookingRequest(ctx.env.DB, auth.identityId, body.bookingId, readDraft(body.draft), nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_booking_modified",
      objectType: "delivery_booking",
      objectId: body.bookingId,
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/* ─── O-09/O-10/O-11.1/G-09: حجوزاتي والقرارات ───────────────────────── */

async function getBookings(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = ctx.url.searchParams.get("projectId") ?? "";
  if (projectId.length === 0) throw new HttpError(400, "bad_request", { field: "projectId" });
  const project = await findOwnProject(ctx.env.DB, auth.identityId, projectId);
  const query = ctx.url.searchParams.get("q");
  const view = await listOwnerBookings(
    ctx.env.DB,
    project.id,
    query === null || query.length === 0 ? null : query,
  );
  const suspension = await readProjectDeliveryState(ctx.env.DB, project.id);
  return jsonResponse({ ...view, suspension });
}

async function getBooking(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const bookingId = pathId(ctx, "id");
  // الناظر: صاحب الطلب، أو سائقه — غيرهما يرى 404 واحدة (شكل R-24 نفسه).
  const row = await ctx.env.DB.prepare(
    "SELECT requester_identity_id, driver_profile_id FROM delivery_booking WHERE id = ?",
  )
    .bind(bookingId)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "booking_not_found" });
  let viewer: Parameters<typeof getBookingDetail>[2];
  if (rowString(row, "requester_identity_id") === auth.identityId) {
    viewer = { kind: "owner", ownerIdentityId: auth.identityId };
  } else {
    const selfDriverProfileId = await loadSelfDriverProfileId(ctx.env.DB, auth);
    if (selfDriverProfileId !== null && selfDriverProfileId === rowString(row, "driver_profile_id")) {
      viewer = { kind: "driver", driverProfileId: selfDriverProfileId };
      /* عقد 22 §4 (4ب 08/12/2026): قراءة السائق المعيَّن لتفاصيل الحجز —
       * تفاصيل الطرف المقابل وبيانات المستلم تحت الإفصاح المسموح — تُدقَّق
       * بوسم النطاق حصراً **بلا أي نسخة محتوى** (لا يظهر الهاتف في السجل
       * إطلاقاً)؛ كان الفحص على مسارات v1 المحذوفة (delivery_scoped_read). */
      await audit(
        ctx.env.DB,
        {
          actorIdentityId: auth.identityId,
          action: "delivery_scoped_read",
          objectType: "delivery_booking",
          objectId: bookingId,
          result: "success",
          meta: { scope: "recipient_details" },
        },
        nowMs(),
      );
    } else {
      /* عقد 22 §4 (4ب 08/12/2026): المحاولة المرفوضة لغير الأطراف تُدقَّق
       * `delivery_booking_read`/`denied` بلا أي نسخة محتوى ثم 404 واحدة —
       * كان الفحص على مسارات v1 المحذوفة (delivery_request_read). */
      await audit(
        ctx.env.DB,
        {
          actorIdentityId: auth.identityId,
          action: "delivery_booking_read",
          objectType: "delivery_booking",
          objectId: bookingId,
          result: "denied",
        },
        nowMs(),
      );
      throw new HttpError(404, "not_found", { reason: "booking_not_found" });
    }
  }
  const detail = await getBookingDetail(ctx.env.DB, bookingId, viewer);
  return jsonResponse({ booking: detail });
}

async function postPriceApprove(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  await ownerApprovePrice(ctx.env.DB, project.id, pathId(ctx, "id"), nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_price_approved",
      objectType: "delivery_booking",
      objectId: pathId(ctx, "id"),
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function postPriceReject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  await ownerRejectPrice(ctx.env.DB, project.id, pathId(ctx, "id"), nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_price_rejected",
      objectType: "delivery_booking",
      objectId: pathId(ctx, "id"),
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function postCancel(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const project = await resolveProject(ctx, auth, body);
  if (body.mode === "after_confirm") {
    // 3ج: السبب بعد التأكيد مفتاح من قائمة 11.2 (يُتحقق منه في التطبيق).
    await ownerCancelAfterConfirm(
      ctx.env.DB,
      project.id,
      pathId(ctx, "id"),
      typeof body.reasonKey === "string" ? body.reasonKey : "",
      nowMs(),
    );
  } else {
    await ownerCancelBeforeReply(ctx.env.DB, project.id, pathId(ctx, "id"), nowMs());
  }
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_booking_cancelled",
      objectType: "delivery_booking",
      objectId: pathId(ctx, "id"),
      result: "success",
      meta: { mode: body.mode },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/* ─── D-05/D-06/D-08: طلبات السائق وردّه ─────────────────────────────── */

async function getDriverRequests(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const driverProfileId = await requireDriverProfileId(ctx.env.DB, auth.identityId);
  const view = await listDriverRequests(ctx.env.DB, driverProfileId);
  return jsonResponse({ ...view });
}

async function getDriverRequestDetail(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  /* M-38: تفاصيل الحجز لأوراق العمل القائم — الموقوف يراها ليكمل ما معه. */
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const detail = await getBookingDetail(ctx.env.DB, pathId(ctx, "bookingId"), {
    kind: "driver",
    driverProfileId,
  });
  return jsonResponse({ booking: detail });
}

async function postDriverApprove(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireDriverProfileId(ctx.env.DB, auth.identityId);
  if (typeof body.priceMinor !== "string") throw new HttpError(400, "bad_request", { field: "priceMinor" });
  const result = await driverApprove(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "bookingId"),
    { priceMinor: body.priceMinor, pickupAt: Number(body.pickupAt) },
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_approved",
      objectType: "delivery_booking",
      objectId: pathId(ctx, "bookingId"),
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ...result });
}

async function postDriverApologize(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = await requireDriverProfileId(ctx.env.DB, auth.identityId);
  await driverApologize(
    ctx.env.DB,
    driverProfileId,
    pathId(ctx, "bookingId"),
    typeof body.reason === "string" ? body.reason : "",
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_apologized",
      objectType: "delivery_booking",
      objectId: pathId(ctx, "bookingId"),
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

async function getDriverWork(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  /* M-38: قراءة «عملي» لأوراق العمل القائم — الموقوف يقرؤها ليكمل ما معه. */
  const driverProfileId = await requireExecutionDriverProfileId(ctx.env.DB, auth.identityId);
  const rows = await listDriverWork(ctx.env.DB, driverProfileId);
  return jsonResponse({ work: rows });
}

/* ─── ر-أ7/A-15: إيقاف/إعادة حجز التوصيل للمشروع ─────────────────────── */

async function postSuspendProject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  /* أ.7 (لوحة الإدارة): السبب المتحقق منه يكتب في السجل (meta.reason) مع
   * الأثر؛ استجابة الأثر للشاشة كما كانت تماماً. */
  const { reason, ...impact } = await suspendProjectDelivery(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "projectId"),
    typeof body.reason === "string" ? body.reason : "",
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_project_suspended",
      objectType: "network_project",
      objectId: pathId(ctx, "projectId"),
      result: "success",
      meta: { reason, ...impact },
    },
    nowMs(),
  );
  return jsonResponse({ ...impact });
}

async function postRestoreProject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  /* أ.14 قرار 3 (لوحة الإدارة — D-009): سبب الإعادة إلزامي (3-300) ويكتب
   * في السجل الدائم (meta.reason)؛ الحقل أُضيف بجانب زر الإعادة في شاشة
   * المشروع الحالية. */
  const { reason } = await restoreProjectDelivery(
    ctx.env.DB,
    auth.identityId,
    pathId(ctx, "projectId"),
    typeof body.reason === "string" ? body.reason : "",
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_project_delivery_restored",
      objectType: "network_project",
      objectId: pathId(ctx, "projectId"),
      result: "success",
      meta: { reason },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

export function registerDeliveryV2BookingRoutes(router: ApiRouter): void {
  // الدليل وملف السائق — الزائر يتصفح بلا جلسة (V-01/V-02) خلف المفتاح.
  router.get("api/delivery-v2/directory", guestGated(getDirectory));
  router.get("api/delivery-v2/directory/entry/:driverNo", guestGated(getDriverEntry));
  router.get("api/delivery-v2/directory/profile/:driverProfileId", ownerGated(getDriverProfile));
  router.post("api/delivery-v2/directory/favorite", ownerWrite(postFavorite));
  // O-03 route-request: مسار 4أ في deliveryV2Part4a.ts (كان هنا القديم يحجبه — أزيل 4أ).
  // المسودة والإرسال (O-05/O-06/O-07/G-02/G-07) — التحليل حساب خالص لا
  // يُنشئ مفاعيل فهو خارج حد الكتابات (3.4)، والإرسال والتعديل داخله.
  router.get("api/delivery-v2/booking/context", ownerGated(getBookingContext));
  router.post("api/delivery-v2/booking/profile", ownerWrite(postProfile));
  router.post("api/delivery-v2/booking/consent", ownerWrite(postConsent));
  router.post("api/delivery-v2/booking/analyze", ownerGated(postAnalyze));
  router.post("api/delivery-v2/booking/send", ownerWrite(postSend));
  router.post("api/delivery-v2/booking/modify", ownerWrite(postModify));
  // حجوزاتي والقرارات (O-09/O-10/O-11.1/G-09).
  router.get("api/delivery-v2/bookings", ownerGated(getBookings));
  router.get("api/delivery-v2/bookings/:id", ownerGated(getBooking));
  router.post("api/delivery-v2/bookings/:id/price-approve", ownerWrite(postPriceApprove));
  router.post("api/delivery-v2/bookings/:id/price-reject", ownerWrite(postPriceReject));
  router.post("api/delivery-v2/bookings/:id/cancel", ownerWrite(postCancel));
  // طلبات السائق وردّه (D-05/D-06/D-08).
  router.get("api/delivery-v2/driver/requests", ownerGated(getDriverRequests));
  router.get("api/delivery-v2/driver/requests/:bookingId", ownerGated(getDriverRequestDetail));
  router.post("api/delivery-v2/driver/requests/:bookingId/approve", ownerWrite(postDriverApprove));
  router.post("api/delivery-v2/driver/requests/:bookingId/apologize", ownerWrite(postDriverApologize));
  router.get("api/delivery-v2/driver/work", ownerGated(getDriverWork));
  // الإدارة: إيقاف/إعادة حجز التوصيل للمشروع (ر-أ7 → O-16).
  router.post("api/admin/delivery-v2/projects/:projectId/suspend", adminDeliveryGated(postSuspendProject));
  router.post("api/admin/delivery-v2/projects/:projectId/restore", adminDeliveryGated(postRestoreProject));
}
