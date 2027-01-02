/**
 * Delivery v2 rating API (delivery plan part 3د — التقييم والسمعة): the
 * owner's one-shot rating submit (O-12), the driver's log «سجلّي» with its
 * three tabs and earnings periods (D-11), the driver's rating objection
 * (D-12), and the rating reminder rides the scheduled tick (no route).
 *
 * Postures (the 2أ/3أ/3ب/3ج inheritance, kept verbatim):
 *  - Every route is fail-closed behind the `delivery_v2` flag AND a real
 *    session; driver routes additionally require the caller's approved
 *    driver profile; the owner's rating route checks project ownership in
 *    the application layer (findOwnProject).
 *  - Writes run as plain audited routes; the log is a plain authed read.
 */

import { nowMs } from "../clock.ts";
import { enforceDeliveryWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { ApiRouter } from "../router.ts";
import { authedRoute } from "../routes.ts";
import { audit } from "../audit.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { requireDriverProfileId } from "../application/delivery/driverStateViews.ts";
import { getDriverLog, objectRating, submitRating } from "../application/delivery/rating.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";

async function readBody(ctx: RouteContext): Promise<Record<string, unknown>> {
  const { readJsonBody } = await import("../router.ts");
  return (await readJsonBody(ctx.request)) as Record<string, unknown>;
}

function pathId(ctx: RouteContext, key: string): string {
  const value = ctx.params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "bad_request", { field: key });
  }
  return value;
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

/** أمر ما قبل الإطلاق 3.4 (SYS-13): كتابة توصيل — البوابة نفسها ثم حد
 * كتابات التوصيل لكل هوية (30/10 دقائق افتراضيًا عبر rate.limits)؛
 * القراءات والإدارة بلا حد جديد. */
function ownerWrite(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return ownerGated(async (ctx, auth) => {
    await enforceDeliveryWriteLimit(ctx.env.DB, auth, nowMs());
    return handler(ctx, auth);
  });
}

/** O-12: أرسل التقييم (نجوم 1-5 + سبب إلزامي لنجمة أو نجمتين).
 * أ.2.1 (لوحة الإدارة): الحارس الموحد — حساب الإدارة لا يقيّم. */
async function postRating(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    ctx.env.DB,
    auth,
    {
      action: "delivery_rating",
      objectType: "delivery_booking",
      route: "/api/delivery-v2/bookings/:id/rating",
    },
    nowMs(),
  );
  const body = await readBody(ctx);
  const bookingId = pathId(ctx, "id");
  if (typeof body.stars !== "number" || !Number.isInteger(body.stars)) {
    throw new HttpError(400, "bad_request", { field: "stars" });
  }
  const reasonKey = typeof body.reasonKey === "string" && body.reasonKey.length > 0 ? body.reasonKey : null;
  const receipt = await submitRating(ctx.env.DB, auth.identityId, bookingId, body.stars, reasonKey, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_rating_submitted",
      objectType: "delivery_booking",
      objectId: bookingId,
      result: "success",
      meta: { stars: body.stars, reasonKey },
    },
    nowMs(),
  );
  return jsonResponse({ ...receipt });
}

/** D-11 «سجلّي»: المقاييس والأقسام الثلاثة (period = الأجور). */
async function getLog(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const period = ctx.url.searchParams.get("period");
  const view = await getDriverLog(
    ctx.env.DB,
    auth.identityId,
    period === "last_month" || period === "all" ? period : "month",
  );
  return jsonResponse({ log: view });
}

/** D-12: اعتراض السائق على تقييمه (نافذة 7 أيام). */
async function postObjection(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await requireDriverProfileId(ctx.env.DB, auth.identityId);
  const bookingId = pathId(ctx, "id");
  const result = await objectRating(ctx.env.DB, auth.identityId, bookingId, nowMs());
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_rating_objected",
      objectType: "delivery_booking",
      objectId: bookingId,
      result: "success",
      meta: {},
    },
    nowMs(),
  );
  return jsonResponse({ ...result });
}

export function registerDeliveryV2RatingRoutes(router: ApiRouter): void {
  router.post("api/delivery-v2/bookings/:id/rating", ownerWrite(postRating));
  router.get("api/delivery-v2/driver/log", ownerGated(getLog));
  router.post("api/delivery-v2/driver/bookings/:id/object-rating", ownerWrite(postObjection));
}
