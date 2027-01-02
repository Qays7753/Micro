/**
 * Delivery v2 driver API (delivery plan part 3أ — السائق، التقديم
 * والقبول): the driver's application surfaces (D-01…D-16) and the
 * administration surfaces (A-01…A-07, A-14's search, A-16's warn sheet).
 *
 * Every party-facing route is fail-closed behind the `delivery_v2` flag
 * (closed until the owner's 4ج approval) and behind a real session — the
 * same `deliveryV2Gated` posture part 2أ set. Admin routes sit behind the
 * ONE admin checkpoint `requireAdmin` alone (أ.1/أ.9 — لوحة الإدارة):
 * the admin account passes through no user feature flag — no `delivery_v2`
 * flag gate remains on any admin route here.
 *
 * Writes that change the driver's state run as commands (idempotency
 * storage); reads are plain authed routes.
 */

import { nowMs } from "../clock.ts";
import { enforceDeliveryWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { audit } from "../audit.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { requireAdmin, refuseAdminBusinessAction } from "../auth/admin.ts";
import { readDeliveryV2Settings } from "../application/delivery/settings.ts";
import { saveApplicationStep, submitApplication } from "../application/delivery/driverApplication.ts";
import {
  type AdminDriverFilter,
  adminSearch,
  getDriverLog,
  listDrivers,
  reactivateDriver,
  readSuspendImpact,
  suspendDriver,
  warnDriver,
} from "../application/delivery/driverAdminDrivers.ts";
import {
  acceptApplication,
  acceptProfileEdit,
  getApplicationDetail,
  getProfileChangeDetail,
  listApplications,
  readAdminQueue,
  rejectApplication,
  rejectProfileEdit,
} from "../application/delivery/driverAdminReview.ts";
import {
  deleteRoute,
  saveFullDay,
  savePrices,
  saveRoute,
  saveWorkArea,
  setAcceptingNew,
  setRouteWeekPaused,
  submitProfileEdit,
} from "../application/delivery/driverSelfService.ts";
import { getDriverState } from "../application/delivery/driverStateViews.ts";

/** Fail-closed flag + session wrapper (the 2أ posture). */
function driverGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    if (!(await deliveryV2Access(ctx.env.DB, auth.email, auth.identityId)).enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    return handler(ctx, auth);
  });
}

/** أمر ما قبل الإطلاق 3.4 (SYS-13): كتابة توصيل السائق — البوابة نفسها ثم
 * حد كتابات التوصيل لكل هوية (30/10 دقائق افتراضيًا عبر rate.limits)؛
 * القراءات والإدارة بلا حد جديد. */
function driverWrite(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return driverGated(async (ctx, auth) => {
    await enforceDeliveryWriteLimit(ctx.env.DB, auth, nowMs());
    return handler(ctx, auth);
  });
}

/** Admin routes: session + the ONE admin checkpoint (أ.1/أ.9 — لوحة
 * الإدارة): فحص المدير وحده؛ الإدارة لا تمر على مفاتيح ميزات
 * المستخدمين فلا حاجز مفتاح delivery_v2 هنا. */
function adminDeliveryGated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    requireAdmin(auth);
    return handler(ctx, auth);
  });
}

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

/* ─── Driver surfaces ───────────────────────────────────────────────────── */

/** GET /api/delivery-v2/driver — D-01/D-02/D-03/D-13's single state read. */
async function getMyDriverState(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const state = await getDriverState(ctx.env.DB, auth.identityId);
  return jsonResponse({ state });
}

/** POST /api/delivery-v2/driver/step — save one application step (D-02).
 * أ.2.1 (لوحة الإدارة — تصليح حارس العمل): الحارس الموحد — حساب الإدارة
 * لا يحفظ خطوة تقديم؛ الخطوة 1 تنشئ صف driver_profile (رقم السائق
 * يُخصص عند حفظها) فلو بقيت بلا حارس لاكتسب حساب الإدارة ملف سائق
 * رغم أن الإرسال محروس. */
async function postDriverStep(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    ctx.env.DB,
    auth,
    { action: "driver_application", objectType: "driver_profile", route: "/api/delivery-v2/driver/step" },
    nowMs(),
  );
  const body = await readBody(ctx);
  const step = Number(body.step);
  const result = await saveApplicationStep(ctx.env.DB, auth.identityId, step, body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_step_saved",
      objectType: "driver_profile",
      objectId: null,
      result: "success",
      meta: { step },
    },
    nowMs(),
  );
  return jsonResponse({ ...result }, 201);
}

/** POST /api/delivery-v2/driver/submit — the final submission (D-02.8).
 * أ.2.1 (لوحة الإدارة): الحارس الموحد — حساب الإدارة لا يقدّم سائقاً. */
async function postDriverSubmit(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    ctx.env.DB,
    auth,
    { action: "driver_application", objectType: "driver_profile", route: "/api/delivery-v2/driver/submit" },
    nowMs(),
  );
  const body = await readBody(ctx);
  const result = await submitApplication(ctx.env.DB, auth.identityId, body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_application_submitted",
      objectType: "driver_profile",
      objectId: null,
      result: "success",
      meta: { resubmitted: result.resubmitted },
    },
    nowMs(),
  );
  return jsonResponse({ ...result }, 201);
}

/** POST /api/delivery-v2/driver/accepting — «أستقبل الطلبات» (D-13). */
async function postAccepting(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  await setAcceptingNew(ctx.env.DB, auth.identityId, body.accepting === true, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/prices — D-14 «احفظ الأسعار». */
async function postPrices(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  await savePrices(ctx.env.DB, auth.identityId, body, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/routes — D-15 add/edit one line. */
async function postRoute(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const result = await saveRoute(ctx.env.DB, auth.identityId, body, nowMs());
  return jsonResponse({ ...result }, 201);
}

/** POST /api/delivery-v2/driver/routes/delete — D-15 «احذف الخط». */
async function postRouteDelete(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  if (typeof body.routeId !== "string") throw new HttpError(400, "bad_request", { field: "routeId" });
  await deleteRoute(ctx.env.DB, auth.identityId, body.routeId, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/routes/week — «أخرج هذا الأسبوع» (D-13). */
async function postRouteWeek(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  if (typeof body.routeId !== "string") throw new HttpError(400, "bad_request", { field: "routeId" });
  await setRouteWeekPaused(ctx.env.DB, auth.identityId, body.routeId, body.paused === true, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/area — D-13 «أين أعمل» edit. */
async function postArea(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  await saveWorkArea(ctx.env.DB, auth.identityId, body, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/full-day — D-13 «يوم كامل» edit. */
async function postFullDay(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  await saveFullDay(ctx.env.DB, auth.identityId, body, nowMs());
  return jsonResponse({ ok: true });
}

/** POST /api/delivery-v2/driver/edit — D-16 «أرسل للمراجعة». */
async function postProfileEdit(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const result = await submitProfileEdit(ctx.env.DB, auth.identityId, body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_profile_edit_submitted",
      objectType: "driver_profile_change",
      objectId: result.changeId,
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ...result }, 201);
}

/* ─── Admin surfaces ─────────────────────────────────────────────────────── */

/** GET /api/admin/delivery-v2/queue — A-01's task counts. */
async function getQueue(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const now = nowMs();
  const settings = await readDeliveryV2Settings(ctx.env.DB);
  const queue = await readAdminQueue(ctx.env.DB, now, settings.evidenceExpiryWarnDays);
  return jsonResponse({ queue });
}

/** GET /api/admin/delivery-v2/applications?filter= — A-02's list. */
async function getApplications(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const filterParam = ctx.url.searchParams.get("filter") ?? "new";
  const filter = filterParam === "resubmitted" || filterParam === "edits" ? filterParam : "new";
  const result = await listApplications(ctx.env.DB, filter as "new" | "resubmitted" | "edits");
  return jsonResponse({ ...result });
}

/** GET /api/admin/delivery-v2/applications/:id — A-03's payload. */
async function getApplication(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const detail = await getApplicationDetail(ctx.env.DB, pathId(ctx, "id"));
  return jsonResponse({ application: detail });
}

/** POST /api/admin/delivery-v2/applications/:id/accept — «اقبل السائق». */
async function postAccept(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = pathId(ctx, "id");
  await acceptApplication(ctx.env.DB, auth.identityId, driverProfileId, body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_application_accepted",
      objectType: "driver_profile",
      objectId: driverProfileId,
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** POST /api/admin/delivery-v2/applications/:id/reject — «ارفض». أ.7: السبب
 * المتحقق منه يكتب في السجل الدائم (meta.reason) لا في جداول العمل وحدها. */
async function postReject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = pathId(ctx, "id");
  const { reason } = await rejectApplication(ctx.env.DB, auth.identityId, driverProfileId, body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_application_rejected",
      objectType: "driver_profile",
      objectId: driverProfileId,
      result: "success",
      meta: { reason },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** GET /api/admin/delivery-v2/changes/:id — A-04's payload. */
async function getChange(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const detail = await getProfileChangeDetail(ctx.env.DB, pathId(ctx, "id"));
  return jsonResponse({ change: detail });
}

/** POST /api/admin/delivery-v2/changes/:id/accept — «اقبل التعديل». */
async function postChangeAccept(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  await acceptProfileEdit(ctx.env.DB, auth.identityId, pathId(ctx, "id"), body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_profile_edit_accepted",
      objectType: "driver_profile_change",
      objectId: pathId(ctx, "id"),
      result: "success",
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** POST /api/admin/delivery-v2/changes/:id/reject — «ارفض» بسبب. أ.7:
 * السبب المتحقق منه يكتب في السجل الدائم (meta.reason). */
async function postChangeReject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const { reason } = await rejectProfileEdit(ctx.env.DB, auth.identityId, pathId(ctx, "id"), body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_profile_edit_rejected",
      objectType: "driver_profile_change",
      objectId: pathId(ctx, "id"),
      result: "success",
      meta: { reason },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** GET /api/admin/delivery-v2/drivers?filter= — A-05's list. */
async function getDrivers(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const filterParam = ctx.url.searchParams.get("filter") ?? "approved";
  const filter = (["approved", "in_review", "rejected", "suspended", "paused"] as const).includes(
    filterParam as AdminDriverFilter,
  )
    ? (filterParam as AdminDriverFilter)
    : "approved";
  const drivers = await listDrivers(ctx.env.DB, filter);
  return jsonResponse({ drivers });
}

/** GET /api/admin/delivery-v2/drivers/:id — A-06's full log. */
async function getDriverLogRoute(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const log = await getDriverLog(ctx.env.DB, pathId(ctx, "id"));
  return jsonResponse({ driver: log });
}

/** GET /api/admin/delivery-v2/drivers/:id/suspend-impact — A-07's check page. */
async function getSuspendImpact(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const impact = await readSuspendImpact(ctx.env.DB, pathId(ctx, "id"));
  return jsonResponse({ impact });
}

/** POST /api/admin/delivery-v2/drivers/:id/suspend — «نعم، أوقفه» (A-07).
 * أ.7: السبب المتحقق منه يكتب في السجل الدائم (meta.reason)؛ استجابة
 * الأثر للشاشة كما كانت تماماً. */
async function postSuspend(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const driverProfileId = pathId(ctx, "id");
  const { reason, ...impact } = await suspendDriver(
    ctx.env.DB,
    auth.identityId,
    driverProfileId,
    body,
    nowMs(),
  );
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_suspended",
      objectType: "driver_profile",
      objectId: driverProfileId,
      result: "success",
      meta: { reason },
    },
    nowMs(),
  );
  return jsonResponse({ impact });
}

/** POST /api/admin/delivery-v2/drivers/:id/reactivate — A-06 «أعد تفعيل».
 * أ.7: السبب المتحقق منه يكتب في السجل الدائم (meta.reason). */
async function postReactivate(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const { reason } = await reactivateDriver(ctx.env.DB, auth.identityId, pathId(ctx, "id"), body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_reactivated",
      objectType: "driver_profile",
      objectId: pathId(ctx, "id"),
      result: "success",
      meta: { reason },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** POST /api/admin/delivery-v2/drivers/:id/warn — A-16 «نبّه». أ.7: النص
 * المتحقق منه يكتب في السجل الدائم (meta.reason). */
async function postWarn(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = await readBody(ctx);
  const { text } = await warnDriver(ctx.env.DB, auth.identityId, pathId(ctx, "id"), body, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_driver_warned",
      objectType: "driver_profile",
      objectId: pathId(ctx, "id"),
      result: "success",
      meta: { reason: text },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true });
}

/** GET /api/admin/delivery-v2/search?q= — A-14's results (3أ structure). */
async function getSearch(ctx: RouteContext, _auth: AuthenticatedContext): Promise<Response> {
  const query = ctx.url.searchParams.get("q") ?? "";
  const results = await adminSearch(ctx.env.DB, query);
  return jsonResponse({ results });
}

export function registerDeliveryV2DriverRoutes(router: ApiRouter): void {
  // Driver surfaces (D-01…D-16) — session + flag fail-closed.
  router.get("api/delivery-v2/driver", driverGated(getMyDriverState));
  router.post("api/delivery-v2/driver/step", driverWrite(postDriverStep));
  router.post("api/delivery-v2/driver/submit", driverWrite(postDriverSubmit));
  router.post("api/delivery-v2/driver/accepting", driverWrite(postAccepting));
  router.post("api/delivery-v2/driver/prices", driverWrite(postPrices));
  router.post("api/delivery-v2/driver/routes", driverWrite(postRoute));
  router.post("api/delivery-v2/driver/routes/delete", driverWrite(postRouteDelete));
  router.post("api/delivery-v2/driver/routes/week", driverWrite(postRouteWeek));
  router.post("api/delivery-v2/driver/area", driverWrite(postArea));
  router.post("api/delivery-v2/driver/full-day", driverWrite(postFullDay));
  router.post("api/delivery-v2/driver/edit", driverWrite(postProfileEdit));

  // Administration (A-01…A-07, A-14, A-16) — session + admin + flag.
  router.get("api/admin/delivery-v2/queue", adminDeliveryGated(getQueue));
  router.get("api/admin/delivery-v2/applications", adminDeliveryGated(getApplications));
  router.get("api/admin/delivery-v2/applications/:id", adminDeliveryGated(getApplication));
  router.post("api/admin/delivery-v2/applications/:id/accept", adminDeliveryGated(postAccept));
  router.post("api/admin/delivery-v2/applications/:id/reject", adminDeliveryGated(postReject));
  router.get("api/admin/delivery-v2/changes/:id", adminDeliveryGated(getChange));
  router.post("api/admin/delivery-v2/changes/:id/accept", adminDeliveryGated(postChangeAccept));
  router.post("api/admin/delivery-v2/changes/:id/reject", adminDeliveryGated(postChangeReject));
  router.get("api/admin/delivery-v2/drivers", adminDeliveryGated(getDrivers));
  router.get("api/admin/delivery-v2/drivers/:id", adminDeliveryGated(getDriverLogRoute));
  router.get("api/admin/delivery-v2/drivers/:id/suspend-impact", adminDeliveryGated(getSuspendImpact));
  router.post("api/admin/delivery-v2/drivers/:id/suspend", adminDeliveryGated(postSuspend));
  router.post("api/admin/delivery-v2/drivers/:id/reactivate", adminDeliveryGated(postReactivate));
  router.post("api/admin/delivery-v2/drivers/:id/warn", adminDeliveryGated(postWarn));
  router.get("api/admin/delivery-v2/search", adminDeliveryGated(getSearch));
}
