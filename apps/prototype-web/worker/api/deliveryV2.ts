/**
 * Delivery v2 foundation API (delivery plan part 2أ — the foundation routes
 * of the connected build, behind the `delivery_v2` feature flag which stays
 * CLOSED until the owner opens it in part 4ج — plan §3.2):
 *
 * - GET  /api/delivery-v2/state — the flag + settings read. NOT gated: the
 *   client must see the flag honestly to keep serving the current UI while
 *   the flag is closed (the same posture as the F-25 module switches).
 * - GET  /api/delivery-v2/projects — list the caller's unified projects.
 * - POST /api/delivery-v2/projects — create the caller's next project
 *   (≤ 2, structural). Not idempotent on purpose — a retried creation
 *   surfaces the existing state (the workspace posture).
 * - POST /api/delivery-v2/notifications/test — G-05's trial notification to
 *   the caller themself + the honest Web Push attempt status.
 * - POST /api/admin/delivery-v2/scheduled/run — admin-only manual tick of
 *   the scheduled structure (the reminders emulation posture; admin
 *   operations tooling, not the user feature — not flag-gated).
 */

import { audit } from "../audit.ts";
import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin, refuseAdminBusinessAction } from "../auth/admin.ts";
import { authenticate } from "../api/auth.ts";
import { attemptWebPush, type PushAttempt } from "../webPush.ts";
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import { ensureAccountProject, listProjects, validateProjectName } from "../application/delivery/projects.ts";
import { buildTestNotification, notifyDeliveryV2 } from "../application/delivery/notifications.ts";
import { deliveryV2Access, readDeliveryV2Settings } from "../application/delivery/settings.ts";
/* مركز التحكم (أمر 2/1/2027 — البند 3ب): رسالة التوصيل المغلق من المالك. */
import { readControlSwitches } from "../application/controlCenter/switches.ts";
import { deliveryClosedError } from "../application/controlCenter/closedErrors.ts";
import { runDeliveryScheduledTick } from "../application/delivery/scheduledTask.ts";
import { processMarketFreshness } from "../application/market/freshness.ts";

/**
 * Fail-closed wrapper for delivery v2 party-facing routes: 503 while the
 * flag is closed (until the owner's 4ج approval), mirroring moduleGated.
 */
function deliveryV2Gated(handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>) {
  return authedRoute(async (ctx, auth) => {
    const access = await deliveryV2Access(ctx.env.DB, auth.email, auth.identityId);
    if (!access.enabled) {
      throw await deliveryClosedError(ctx.env.DB, nowMs());
    }
    return handler(ctx, auth);
  });
}

/** GET /api/delivery-v2/state — the flag and settings (ungated read).
 * أمر ما قبل الإطلاق 3.1 (SYS-09 + امتداده): القراءة بلا جلسة أيضًا — الزائر
 * يأخذ الحالة العامة: `enabled` تبقى حالة الحساب المحلي (والزائر بلا حساب
 * فمصدرها المفتاح العام وحده)، و`publicEnabled` المفتاح العام كما هو.
 * 401 لم يعد ردّ هذه القراءة أصلًا، وعطل الشبكة عند العميل يبقى error لا
 * «مغلق» (البوابة لا تحوّل أي فشل إلى مغلق). قائمة المختبِرين (إيميلات
 * حسابات) تُحجب عن من لا جلسة له — لا سطح زائر يستهلكها. */
export async function getDeliveryV2State(
  db: Parameters<typeof readDeliveryV2Settings>[0],
  auth: AuthenticatedContext | null,
): Promise<Response> {
  const [settings, access, switches] = await Promise.all([
    readDeliveryV2Settings(db),
    deliveryV2Access(db, auth?.email ?? null, auth?.identityId),
    /* مركز التحكم (البند 3ب): رسالة الإغلاق التي يكتبها المالك تصل في القراءة نفسها. */
    readControlSwitches(db, nowMs()),
  ]);
  // `enabled` is THIS account's effective state (public flag OR allowlist);
  // `publicEnabled` stays the owner's switch, so the client can never infer
  // a public launch from a tester's private access. For the visitor (no
  // account, no allowlist email) `enabled` is the public state alone.
  const body = {
    enabled: access.enabled,
    publicEnabled: access.publicEnabled,
    accessSource: access.source,
    settings,
    message: switches.delivery.message,
  };
  if (auth === null) {
    const { testers: omitted, ...visitorSettings } = settings;
    return jsonResponse({ ...body, settings: visitorSettings });
  }
  return jsonResponse(body);
}

/** GET /api/delivery-v2/projects — the caller's unified projects. */
export async function listMyDeliveryV2Projects(
  db: Parameters<typeof listProjects>[0],
  auth: AuthenticatedContext,
): Promise<Response> {
  const projects = await listProjects(db, auth.identityId);
  return jsonResponse({ projects });
}

/** POST /api/delivery-v2/projects — create the caller's next project.
 * أ.2.1 (لوحة الإدارة): الحارس الموحد أولاً — حساب الإدارة لا ينشئ مشروعاً. */
export async function createMyDeliveryV2Project(
  db: Parameters<typeof ensureAccountProject>[0],
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db,
    auth,
    { action: "create_project", objectType: "network_project", route: "/api/delivery-v2/projects" },
    nowMs(),
  );
  const body = (await readJsonBody(ctx.request)) as Record<string, unknown>;
  if (typeof body.name !== "string") {
    throw new HttpError(400, "bad_request", { field: "name" });
  }
  const name = validateProjectName(body.name);
  const now = nowMs();
  /* M-06 (أمر 27/12/2026 — القرار 1): المشروع الواحد — الدالة الواحدة تنشئ
   * المشروع المشترك أو تعيد الموجود وتوصل الموجود بمانج؛ طلب إنشاء ثانٍ
   * يعيد المشروع الموجود نفسه (200) لا 409 ولا مشروعاً ثانياً. */
  const ensured = await ensureAccountProject(db, auth.identityId, name, now, randomToken);
  if (ensured.created) {
    await audit(
      db,
      {
        actorIdentityId: auth.identityId,
        action: "delivery_v2_project_created",
        objectType: "network_project",
        objectId: ensured.project.id,
        result: "success",
        meta: { ordinal: ensured.project.ordinal },
      },
      now,
    );
    return jsonResponse({ project: ensured.project }, 201);
  }
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_project_ensured",
      objectType: "network_project",
      objectId: ensured.project.id,
      result: "success",
      meta: { reason: "existing_project_returned" },
    },
    now,
  );
  return jsonResponse({ project: ensured.project }, 200);
}

/** POST /api/delivery-v2/notifications/test — G-05's trial notification. */
export async function sendDeliveryV2TestNotification(
  db: Parameters<typeof notifyDeliveryV2>[0],
  env: { PUSH_VAPID_PRIVATE_KEY?: string },
  auth: AuthenticatedContext,
): Promise<Response> {
  const now = nowMs();
  const notification = buildTestNotification(auth.identityId, now);
  await notifyDeliveryV2(db, notification, now);
  // Best-effort side-channel (G09/د-6): the box row above is the honest
  // delivery; the push outcome is reported exactly as attempted.
  const push: PushAttempt = await attemptWebPush(db, env, auth.identityId);
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "delivery_v2_test_notification",
      objectType: "network_identity",
      objectId: auth.identityId,
      result: "success",
      meta: { pushStatus: push.status },
    },
    now,
  );
  return jsonResponse({ ok: true, notification: { type: notification.type }, push });
}

/** POST /api/admin/delivery-v2/scheduled/run — manual scheduled tick.
 * أمر ما قبل الإطلاق 2.3 (SYS-03): الباب اليدوي صار يطابق الباب الداخلي
 * والمعالج المجدول — نبضة السوق (processMarketFreshness) بعد نبضة التوصيل
 * ويعيد الملخصين معًا. */
export async function runDeliveryScheduledNow(
  db: Parameters<typeof runDeliveryScheduledTick>[0],
  _auth: AuthenticatedContext,
): Promise<Response> {
  const now = nowMs();
  const summary = await runDeliveryScheduledTick(db, now);
  const marketFreshness = await processMarketFreshness(db, now);
  return jsonResponse({ ok: true, summary, marketFreshness });
}

export function registerDeliveryV2Routes(router: ApiRouter): void {
  // The flag + settings read stays ungated: the client must see the closed
  // flag honestly to keep serving the current UI while delivery_v2 is off.
  router.get(
    "api/delivery-v2/state",
    // أمر ما قبل الإطلاق 3.1 (SYS-09): الجلسة اختيارية هنا — الزائر يقرأ
    // الحالة العامة بلا 401؛ كل مسار أعمال آخر يبقى خلف authedRoute.
    async ctx => getDeliveryV2State(ctx.env.DB, await authenticate(ctx.env.DB, ctx.request)),
  );
  router.get(
    "api/delivery-v2/projects",
    deliveryV2Gated(async (ctx, auth) => listMyDeliveryV2Projects(ctx.env.DB, auth)),
  );
  router.post(
    "api/delivery-v2/projects",
    deliveryV2Gated(async (ctx, auth) => createMyDeliveryV2Project(ctx.env.DB, ctx, auth)),
  );
  router.post(
    "api/delivery-v2/notifications/test",
    deliveryV2Gated(async (ctx, auth) => sendDeliveryV2TestNotification(ctx.env.DB, ctx.env, auth)),
  );
  // Admin operations tooling (the reminders emulation posture): NOT
  // flag-gated — the owner/admin can exercise the scheduled structure and
  // the retention purge regardless of the user-facing flag.
  router.post(
    "api/admin/delivery-v2/scheduled/run",
    authedRoute(async (ctx, auth) => {
      requireAdmin(auth);
      return runDeliveryScheduledNow(ctx.env.DB, auth);
    }),
  );
}
