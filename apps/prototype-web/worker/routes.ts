/**
 * API route table core (EX-D18): base routes (health, auth, media,
 * notifications) plus the shared auth wrapper. Feature routes are registered
 * by routes.market.ts / routes.delivery.ts; the entry (index.ts) stays a thin
 * static+API dispatcher.
 */

import {
  authenticate,
  deviceSessions,
  googleCallback,
  googleStart,
  health,
  revokeOneDeviceSession,
  securityLog,
  sessionInfo,
  signOut,
  signOutAll,
  signOutOthers,
} from "./api/auth.ts";
import { readMedia, removeMedia, uploadMedia } from "./api/media.ts";
import {
  getAdminSetting,
  listAdminSettings,
  listMyNotifications,
  markNotificationsRead,
  putAdminSetting,
} from "./api/system.ts";
import { createWorkspace } from "./api/workspace.ts";
import type { AuthenticatedContext } from "./auth/session.ts";
import { command } from "./commands.ts";
import { errorResponse, HttpError, jsonResponse } from "./http.ts";
/* مركز التحكم (أمر 2/1/2027 — البند 3أ): رسالة السوق المغلق من المالك مع الرفض. */
import { readControlSwitches } from "./application/controlCenter/switches.ts";
import {
  markNotificationCenterRead,
  notificationCenterCounts,
  parseNotificationCenterCursor,
  parseNotificationCenterReadBody,
  readNotificationCenter,
} from "./domain/notificationCenter.ts";
import { refuseAdminBusinessAction } from "./auth/admin.ts";
import { enforceMarketWriteLimit } from "./ratelimit.ts";
import { nowMs } from "./clock.ts";
import {
  ApiRouter,
  JSON_BODY_MAX_BYTES,
  readBodyTextWithin,
  readJsonBody,
  type RouteContext,
  type RouteHandler,
} from "./router.ts";
import { registerMarketV2Routes } from "./routes.market.v2.ts";
import {
  cancelDriverDraft,
  cancelSupplierDraft,
  removeDriverRole,
  removeSupplierRole,
} from "./api/accountRoles.ts";
import { askConsentGrant, askConsentRevoke, askQuestion, askStatus } from "./api/ask.ts";
import { registerAskAssistantRoutes } from "./api/askAssistant.ts";
import { registerAskAdminRoutes } from "./api/askAdmin.ts";
import { deleteProject, exportProject } from "./api/projectLifecycle.ts";
import { exportAccountMange, resetAccountMange } from "./api/accountMange.ts";
import { registerProjectRestoreRoutes } from "./api/projectRestore.ts";
import { getAccountSetup, saveAccountSetup } from "./api/accountSetup.ts";
import {
  getAccountPhotos,
  removeIdentityPhoto,
  removeProjectPhoto,
  setIdentityPhoto,
  setProjectPhoto,
} from "./api/accountPhotos.ts";
import { getNotificationPreferences, saveNotificationPreference } from "./api/notificationPreferences.ts";
import { deleteAccount } from "./api/accountDelete.ts";
import { adminDeleteIdentity } from "./api/adminAccountDelete.ts";
import { registerDeliveryRoutes } from "./routes.delivery.ts";
import { registerDeliveryV2Routes } from "./api/deliveryV2.ts";
import { runScheduledInternal } from "./api/scheduledRun.ts";
import { registerDeliveryV2DriverRoutes } from "./api/deliveryV2Driver.ts";
import { registerDeliveryV2BookingRoutes } from "./api/deliveryV2Booking.ts";
import { registerDeliveryV2ExecutionRoutes } from "./api/deliveryV2Execution.ts";
import { registerDeliveryV2RatingRoutes } from "./api/deliveryV2Rating.ts";
import { registerDeliveryV2Part4aRoutes } from "./api/deliveryV2Part4a.ts";
import { registerManageRoutes } from "./routes.manage.ts";
import { registerManageV2Routes } from "./api/manageV2.ts";
import { registerManageV2ProductRoutes } from "./api/manageV2Products.ts";
/* أمر «المكونات المحفوظة» (31/12/2026): مسارات المكوّنات المحفوظة — قائمة
 * مع عدد المنتجات المستعملة، وحفظ، وأرشفة وإلغاء — كتابات مباشرة (R-17). */
import { registerManageV2SavedComponentRoutes } from "./api/manageV2SavedComponents.ts";
import { registerManageV2SaleRoutes } from "./api/manageV2Sales.ts";
import { registerManageV2BoxRoutes } from "./api/manageV2Boxes.ts";
import { registerManageV2ProjectRoutes } from "./api/manageV2Project.ts";
import { registerManageV2FormRoutes } from "./api/manageV2Forms.ts";
import { registerManageV2EffectRoute } from "./api/manageV2Effect.ts";
import { registerManageV2PaymentRoutes } from "./api/manageV2Payments.ts";
import {
  adminCancelBooking,
  adminDecisionsLog,
  adminPanelQueues,
  adminUserSearch,
  liftIdentitySuspension,
  suspendIdentity,
} from "./api/adminPanel.ts";
import { registerAdminAuditRoutes } from "./api/adminAudit.ts";
import { adminBackupStatus } from "./api/backupAdmin.ts";
/* لوحة الإدارة — الخطوة 4 (أ.4): نقطة «بانتظارك» — قراءة موحدة للطوابير
 * القائمة، بلا جدول جديد وبلا استلام وبلا تأجيل. */
import { adminAwaitingQueue } from "./api/adminAwaiting.ts";
/* لوحة الإدارة — الخطوة 5 (أ.6): نقطة البحث الواحدة ونقطة الشخص وعرض
 * الحجز للقراءة وعرض الإعلان — قراءات وحدها على الجداول القائمة. */
import { adminBookingView, adminListingView, adminPerson, adminSearch } from "./api/adminSearch.ts";
import { getPushConfig, registerPushSubscription, removePushSubscription } from "./webPush.ts";
/* ح3 (أمر pre-trial-hardening — 28/12/2026): مسارا أعطال الشاشات — الإرسال
 * للزائر والمسجل معاً، والقراءة للإدارة وحدها. */
import { adminListClientCrashReports, reportClientCrash } from "./api/clientCrashes.ts";
/* أمر «أبلغ عن مشكلة» (30/12/2026): مسارا بلاغات المستخدمين — الإرسال
 * للمستخدم المسجل وحده، والقائمة والتعليم للإدارة وحدها. */
import {
  adminListProblemReports,
  adminSetProblemReportHandled,
  reportProblem,
} from "./api/problemReports.ts";

/** Resolve the session then run the handler with it (uniform auth guard). */
export function withAuth(
  ctx: RouteContext,
  handler: (auth: AuthenticatedContext) => Promise<Response>,
): Promise<Response> {
  return (async () => {
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!auth) return errorResponse("unauthorized", 401);
    return handler(auth);
  })();
}

/** Wrap a (ctx, auth) handler into a RouteHandler via withAuth. */
export function authedRoute(
  handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>,
): RouteHandler {
  return async (ctx: RouteContext) => withAuth(ctx, auth => handler(ctx, auth));
}

/**
 * Phase F (final-review integration, F-25 completion): wrap a PARTY-FACING
 * business write of a module with the global kill-switch check. The switch
 * fails the module's business actions closed (503 module_globally_disabled)
 * while public reads, personal bookmarks, abuse reports, admin review/
 * settings/invitations, and the shared shell entry points all stay available
 * (EX-D19) — an incident stop must never remove the way to report abuse or
 * for admins to act. Thrown errors bypass idempotency storage, so wrapping
 * inside command() is safe.
 * أمر ما قبل الإطلاق 3.7 (SYS-11): السوق وحده — فرع التوصيل أُزيل (لا
 * مستهلك له أبدًا؛ مفتاح التوصيل الحي هو delivery_v2).
 */
export function moduleGated(
  module: "market",
  handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>,
): RouteHandler {
  return authedRoute(async (ctx, auth) => {
    const market = (await readControlSwitches(ctx.env.DB, nowMs())).market;
    if (!market.enabled) {
      throw new HttpError(503, "module_globally_disabled", {
        reason: `module_${module}_disabled_globally`,
        message: market.message,
      });
    }
    return handler(ctx, auth);
  });
}

export function buildRouter(): ApiRouter {
  const router = new ApiRouter();
  router.get("api/health", ctx => health(ctx.env));
  router.get("api/auth/session", async ctx => sessionInfo(ctx.env.DB, ctx.request));
  // المهمة 4 (10/12/2026): المفتاح العام لـVAPID فقط — يحتاجه المتصفح
  // ليُنشئ اشتراك Web Push؛ لا سر هنا ولا جلسة.
  router.get("api/auth/push-config", async ctx => getPushConfig(ctx.env));
  router.get("api/auth/google/start", async ctx => googleStart(ctx.env.DB, ctx.env, ctx.url, ctx.request));
  router.get("api/auth/google/callback", async ctx =>
    googleCallback(ctx.env.DB, ctx.env, ctx.url, ctx.request),
  );
  router.post(
    "api/auth/signout",
    command("signout", async ctx => signOut(ctx.env.DB, ctx)),
  );
  // Post-Group 6 W1 (final decision أ-7 / EX-D24 — G06): the account's device
  // sessions and the server-side "sign out all devices". The list is a
  // metadata-only read; signout-all is a consequential audited command.
  router.get("api/auth/sessions", async ctx => deviceSessions(ctx.env.DB, ctx.request));
  // أمر ما قبل الإطلاق 4.6 (SYS-22/23/82): سحب جلسة جهاز واحد والسجل
  // الأمني الشخصي — جلسات الهوية نفسها فقط وحقول آمنة حصرًا.
  router.delete(
    "api/auth/sessions/:id",
    command(
      "session-revoke",
      authedRoute((ctx, auth) => revokeOneDeviceSession(ctx.env.DB, ctx, auth)),
    ),
  );
  router.get("api/auth/security-log", async ctx => securityLog(ctx.env.DB, ctx.request));
  router.post(
    "api/auth/signout-all",
    command("signout-all", async ctx => signOutAll(ctx.env.DB, ctx)),
  );
  // أمر دفعة السيرفر 30/12/2026 (س2): «أخرج الأجهزة الأخرى كلها» — نفس
  // حماية signout-all، ويُبقي الهاتف الحالي داخلاً.
  router.post(
    "api/auth/signout-others",
    command("signout-others", async ctx => signOutOthers(ctx.env.DB, ctx)),
  );
  // Post-Group 6 Wave 3 (G09 د-6 — القرار النهائي): Web Push أفضل جهد —
  // تسجيل اشتراك الجهاز وإلغاؤه فقط؛ لا مزود مهيأ ولا ضمان وصول أبدًا
  // (الإشعار داخل التطبيق والساعة الخادمية هما الأساس — worker/webPush.ts).
  router.post(
    "api/auth/push-subscriptions",
    command(
      "push-subscription-register",
      authedRoute(async (ctx, auth) => {
        /* SRV-02 (follow-up remediation 2026-11-24): this was the last body
         * read outside the canonical bounded doors — a raw `clone().json()`
         * with no cap at all when no idempotency key was sent (the command
         * wrapper only reads the body when a key IS present). It now reads
         * through the ONE streaming byte-capped door, preserving the
         * historical lenient empty-object fallback byte-for-byte. */
        const text = await readBodyTextWithin(ctx.request, JSON_BODY_MAX_BYTES);
        let body: {
          endpoint?: unknown;
          keys?: unknown;
        };
        try {
          body = JSON.parse(text) as { endpoint?: unknown; keys?: unknown };
        } catch {
          body = {}; /* the historical lenient empty-object fallback (only the
           * PARSE fails leniently — the byte cap above refuses honestly). */
        }
        await registerPushSubscription(ctx.env.DB, auth.identityId, body);
        return jsonResponse({ ok: true }, 201);
      }),
    ),
  );
  router.delete(
    "api/auth/push-subscriptions",
    command(
      "push-subscription-remove",
      authedRoute(async (ctx, auth) => {
        const url = new URL(ctx.request.url);
        const endpoint = url.searchParams.get("endpoint") ?? "";
        if (!/^https:\/\/.+/.test(endpoint)) {
          return errorResponse("bad_request", 400);
        }
        await removePushSubscription(ctx.env.DB, auth.identityId, endpoint);
        return jsonResponse({ ok: true });
      }),
    ),
  );
  // Post-Group 6 W1 (final decision أ-3/أ-4 / EX-D24 — G01/AUTHZ-05): the
  // ONE explicit project-creation request (one project per owner account,
  // one owner per project — no invitations, no implicit creation anywhere).
  router.post(
    "api/workspaces",
    command(
      "workspace-create",
      authedRoute((ctx, auth) => createWorkspace(ctx, auth)),
    ),
  );
  router.post(
    "api/media",
    command("media-upload", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      return uploadMedia(ctx, auth);
    }),
  );
  router.get("api/media/:id", async ctx => readMedia(ctx, await authenticate(ctx.env.DB, ctx.request)));
  router.delete(
    "api/media/:id",
    command("media-delete", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      return removeMedia(ctx, auth);
    }),
  );
  router.get(
    "api/notifications",
    command("notifications-list", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      return listMyNotifications(ctx.env.DB, auth);
    }),
  );
  router.post(
    "api/notifications/read",
    command("notifications-read", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      return markNotificationsRead(ctx.env.DB, ctx, auth);
    }),
  );
  /* مركز الإشعارات الواحد (أمر مركز إشعارات واحد 29/12/2026 — ش1): القراءة
   * الواحدة من الجدولين بترقيم المؤشر والعدّان من دالة واحدة. قراءتان بلا
   * command (نمط api/notifications) — هوية الطالب وحدها عبر authenticate.
   * المسارَان القديمان أعلاه يبقيان كما هما للنسخ القديمة من التطبيق. */
  router.get("api/notifications/center/counts", async ctx => {
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!auth) return errorResponse("unauthorized", 401);
    const counts = await notificationCenterCounts(ctx.env.DB, auth.identityId);
    return jsonResponse(counts);
  });
  router.get("api/notifications/center", async ctx => {
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!auth) return errorResponse("unauthorized", 401);
    const cursor = parseNotificationCenterCursor(ctx.url.searchParams.get("cursor"));
    const page = await readNotificationCenter(ctx.env.DB, auth.identityId, cursor);
    return jsonResponse(page);
  });
  /* بند ش2 — «مقروء» في مصدره: items (1..100 زوج) أو upTo، الكتابة في
   * الجدولين داخل معاملة واحدة والجواب العدّان الجديدان. حساب الإدارة:
   * items على السوق يبقى رفض refuseAdminBusinessAction نفسه (قبل حد
   * الكتابة — درس MK-36)، وupTo منه أو items على network وحدها تعلّم
   * network كما يفعل اليوم بلا حد (نمط enforceDeliveryWriteLimit). */
  router.post(
    "api/notifications/center/read",
    command("notifications-center-read", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      const shape = parseNotificationCenterReadBody(await readJsonBody(ctx.request));
      if (auth.isAdmin) {
        if (shape.kind === "items" && shape.items.some(item => item.source === "market")) {
          await refuseAdminBusinessAction(
            ctx.env.DB,
            auth,
            {
              action: "notifications_center_read",
              objectType: "mk_notification",
              route: "/api/notifications/center/read",
            },
            nowMs(),
          );
        }
        const counts = await markNotificationCenterRead(ctx.env.DB, auth.identityId, shape, nowMs(), {
          networkOnly: true,
        });
        return jsonResponse(counts);
      }
      /* حد الكتابة القائم (MK-36 — أصلحه اختبار الخطوة 4): حد كتابات
       * المستخدم المسجل نفسه الذي يطبّقه مسار تعليم السوق القديم. */
      await enforceMarketWriteLimit(ctx.env.DB, auth.identityId, nowMs());
      const counts = await markNotificationCenterRead(ctx.env.DB, auth.identityId, shape, nowMs());
      return jsonResponse(counts);
    }),
  );
  /* مركز التحكم (أمر 2/1/2027 — البند 1): القائمة الواحدة بقيمها وتاريخها —
   * قراءة واحدة للمدير وحده، والصفحة تُرسم منها. */
  router.get("api/admin/settings", async ctx => {
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!auth) return errorResponse("unauthorized", 401);
    return listAdminSettings(ctx.env.DB, auth);
  });
  router.get("api/admin/settings/:key", async ctx => {
    const auth = await authenticate(ctx.env.DB, ctx.request);
    if (!auth) return errorResponse("unauthorized", 401);
    return getAdminSetting(ctx.env.DB, ctx, auth);
  });
  router.put(
    "api/admin/settings/:key",
    command("admin-setting-update", async ctx => {
      const auth = await authenticate(ctx.env.DB, ctx.request);
      if (!auth) return errorResponse("unauthorized", 401);
      return putAdminSetting(ctx.env.DB, ctx, auth);
    }),
  );
  // Ask Micro — universal permission-scoped boundary (EX-D21). The GET is a
  // context/status read; the POST is a pure question (no state change — no
  // idempotency command wrapper needed).
  router.get("api/ask/status", async ctx => askStatus(ctx.env.DB, ctx));
  router.post("api/ask", async ctx => askQuestion(ctx.env.DB, ctx));
  // Owner supplement §10.2-7-1 (2026-11-22): the per-user revocable Ask
  // consent — grant and immediate revoke, both audited atomically.
  router.post("api/ask/consent", async ctx => askConsentGrant(ctx));
  router.post("api/ask/consent/revoke", async ctx => askConsentRevoke(ctx));
  // أمر «اسأل مايكرو» (31/12/2026): مسارات المساعد الذكي الجديدة — الحالة
  // والفهم والشرح والذاكرة والصوت — مسجّلة كلها في ملف واحد؛ المسار القديم
  // أعلاه يبقى كما هو لصفحته القديمة.
  registerAskAssistantRoutes(router);
  // أمر ذ8: مسارات إدارة «المساعد الذكي» — الإدارة وحدها (نقطة الفحص نفسها).
  registerAskAdminRoutes(router);
  // Owner supplement §10.1-3 (2026-11-22): the project export-first deletion
  // lifecycle — the export records the owner-accessible bundle; the deletion
  // requires that export + the explicit confirmation token + no ongoing
  // booking, and never touches the completed shared counterparty records.
  router.get(
    "api/account/projects/:id/export",
    command(
      "project-export",
      authedRoute((ctx, auth) => exportProject(ctx, auth)),
    ),
  );
  router.post(
    "api/account/projects/:id/delete",
    command(
      "project-delete",
      authedRoute((ctx, auth) => deleteProject(ctx, auth)),
    ),
  );
  // 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): زر «ابدأ من جديد» يمسح
  // بيانات مانج على الخادم. التصدير قراءة (هضم مغلف بيانات الحساب)،
  // والمسح أمر موثق idempotent بكلمة التأكيد المكتوبة حرفياً «ابدأ من
  // جديد» وهضم التصدير — النمط الصادق نفسه الذي يمشي عليه حذف المشروع
  // (التصدير أولاً، الهضم مُتحقق داخل معاملة الحذف SRV-07، وحدود
  // الأخطاء مقفلة). النطاق: جداول مانج المالية للحساب وحدها.
  router.get(
    "api/account/mange/export",
    command(
      "account-mange-export",
      authedRoute((ctx, auth) => exportAccountMange(ctx, auth)),
    ),
  );
  router.post(
    "api/account/mange/reset",
    command(
      "account-mange-reset",
      authedRoute((ctx, auth) => resetAccountMange(ctx, auth)),
    ),
  );
  // أمر «استرجاع المشروع» (1/1/2027): معاينة نسخة بيانات المشروع واسترجاعها —
  // المساران مسجلان في ملف واحد بجوار التنزيل والمسح.
  registerProjectRestoreRoutes(router);
  // M-12 + د3 + «الإعداد مرة واحدة» (أمر 27/12/2026): إعدادات الحساب —
  // الأدوار والبيانات الأساسية والخطوة في جدول واحد؛ تفضيل فقط لا صلاحية.
  router.get(
    "api/account-setup",
    command(
      "account-setup-read",
      authedRoute((ctx, auth) => getAccountSetup(ctx.env.DB, auth)),
    ),
  );
  router.post(
    "api/account-setup",
    command(
      "account-setup-save",
      authedRoute((ctx, auth) => saveAccountSetup(ctx, auth)),
    ),
  );
  // د4 (أمر 27/12/2026): صورة المشروع وصورة الشخص — وصل/إزالة بعد الرفع
  // بالغرض الصحيح؛ الملكية والغرض يُفحصان خادمياً (لا حذف من تحت المرجع).
  router.get(
    "api/account/photos",
    command(
      "account-photos-read",
      authedRoute((ctx, auth) => getAccountPhotos(ctx.env.DB, auth)),
    ),
  );
  router.post(
    "api/account/identity-photo",
    command(
      "account-identity-photo-set",
      authedRoute((ctx, auth) => setIdentityPhoto(ctx, auth)),
    ),
  );
  router.delete(
    "api/account/identity-photo",
    command(
      "account-identity-photo-remove",
      authedRoute((ctx, auth) => removeIdentityPhoto(ctx, auth)),
    ),
  );
  router.post(
    "api/account/project-photo",
    command(
      "account-project-photo-set",
      authedRoute((ctx, auth) => setProjectPhoto(ctx, auth)),
    ),
  );
  router.delete(
    "api/account/project-photo",
    command(
      "account-project-photo-remove",
      authedRoute((ctx, auth) => removeProjectPhoto(ctx, auth)),
    ),
  );
  // د5 (أمر 27/12/2026): تفضيلات الإشعارات لكل نوع — تخزين الأنواع الأربعة
  // وتطبيقها عند الإرسال؛ إطفاء «التوصيل» لسائق يُرفض خادمياً.
  router.get(
    "api/notification-preferences",
    command(
      "notification-preferences-read",
      authedRoute((ctx, auth) => getNotificationPreferences(ctx.env.DB, auth)),
    ),
  );
  router.post(
    "api/notification-preferences",
    command(
      "notification-preferences-save",
      authedRoute((ctx, auth) => saveNotificationPreference(ctx, auth)),
    ),
  );
  // 4ج — شرط الإطلاق: حذف الحساب. أمر موثق idempotent خلف الجلسة بكلمة
  // «حذف حسابي» الحرفية؛ الحجوزات الجارية تمنعه (لا إلغاء تلقائي)، وبيانات
  // مانج الخادمية لا تُمسح إلا بهضم تصدير حال، والسجلات المشتركة تبقى
  // للطرف الآخر بقناع «مستخدم سابق»، وسطر التدقيق يوثق الحذف.
  router.post(
    "api/account/delete",
    command(
      "account-delete",
      authedRoute((ctx, auth) => deleteAccount(ctx, auth)),
    ),
  );
  // Post-Group 6 continuous completion (final decision ب — دورة الدور Q5 /
  // G01): the account's OWN role lifecycle. Draft cancellation is immediate
  // (draft-only rows, never public); activated-role removal preserves every
  // record — the supplier's listings are hidden+archived, and a driver with
  // an ongoing booking is refused. Audited; never a financial/history delete.
  router.post(
    "api/account/roles/supplier/cancel-draft",
    command(
      "supplier-draft-cancel",
      authedRoute((ctx, auth) => cancelSupplierDraft(ctx, auth)),
    ),
  );
  router.post(
    "api/account/roles/driver/cancel-draft",
    command(
      "driver-draft-cancel",
      authedRoute((ctx, auth) => cancelDriverDraft(ctx, auth)),
    ),
  );
  router.post(
    "api/account/roles/supplier/remove",
    command(
      "supplier-role-remove",
      authedRoute((ctx, auth) => removeSupplierRole(ctx, auth)),
    ),
  );
  router.post(
    "api/account/roles/driver/remove",
    command(
      "driver-role-remove",
      authedRoute((ctx, auth) => removeDriverRole(ctx, auth)),
    ),
  );
  // Post-Group 6 continuous completion (G02 — Q129): the Platform Admin
  // panel — a separate unit (this API module + the /admin client unit),
  // server-protected on every route, admin-only, audited on the
  // consequential actions, with NO Manage financial access anywhere.
  router.get(
    "api/admin/panel/queues",
    authedRoute((ctx, auth) => adminPanelQueues(ctx, auth)),
  );
  router.get(
    "api/admin/panel/user-search",
    authedRoute((ctx, auth) => adminUserSearch(ctx, auth)),
  );
  router.get(
    "api/admin/panel/decisions",
    authedRoute((ctx, auth) => adminDecisionsLog(ctx, auth)),
  );
  router.post(
    "api/admin/panel/identities/:id/suspend",
    command(
      "admin-identity-suspend",
      authedRoute((ctx, auth) => suspendIdentity(ctx, auth)),
    ),
  );
  /* مركز التحكم (أمر 2/1/2027 — البند 7): حذف حساب موقوف بطلب من صاحبه —
   * بعد تحقق الإدارة، بالكود والعوائق نفسها، وبتأكيد صريح عن البيانات المالية. */
  router.post(
    "api/admin/panel/identities/:id/delete",
    command(
      "admin-identity-delete",
      authedRoute((ctx, auth) => adminDeleteIdentity(ctx, auth)),
    ),
  );
  // Owner supplement §10.1-2 (2026-11-22): the audited Admin lift of an
  // identity suspension — reason + Admin identity + timestamp recorded;
  // restores access only through roles that remain active/approved.
  router.post(
    "api/admin/panel/identities/:id/lift-suspension",
    command(
      "admin-identity-lift-suspension",
      authedRoute((ctx, auth) => liftIdentitySuspension(ctx, auth)),
    ),
  );
  router.post(
    "api/admin/panel/delivery/requests/:id/admin-cancel",
    command(
      "admin-booking-cancel",
      authedRoute((ctx, auth) => adminCancelBooking(ctx, auth)),
    ),
  );
  // لوحة الإدارة — الخطوة 4 (أ.4): «بانتظارك» — الصفوف الموحدة من كل
  // الطوابير القائمة (المدير وحده — نقطة فحص المدير الواحدة داخلها).
  router.get(
    "api/admin/awaiting",
    authedRoute((ctx, auth) => adminAwaitingQueue(ctx, auth)),
  );
  // لوحة الإدارة — الخطوة 5 (أ.6): البحث في الشريط العلوي وصفحة الشخص
  // وعرض الحجز وعرض الإعلان — قراءات للمدير وحده من المصادر القائمة
  // نفسها (نقطة فحص المدير الواحدة داخل كل نقطة، بلا جدول جديد).
  router.get(
    "api/admin/search",
    authedRoute((ctx, auth) => adminSearch(ctx, auth)),
  );
  router.get(
    "api/admin/people/:id",
    authedRoute((ctx, auth) => adminPerson(ctx, auth)),
  );
  router.get(
    "api/admin/booking-view/:ref",
    authedRoute((ctx, auth) => adminBookingView(ctx, auth)),
  );
  router.get(
    "api/admin/listing-view/:id",
    authedRoute((ctx, auth) => adminListingView(ctx, auth)),
  );
  /* ح3: POST /api/client/crash-report — الزائر والمسجل معاً (بلا بوابة جلسة):
   * فحص الأصل من مدخل العامل ككل مسارات الكتابة، وحدّ معدل لكل عنوان،
   * وسقف صغير للحجم. GET /api/admin/errors — الإدارة وحدها. */
  router.post("api/client/crash-report", async ctx => reportClientCrash(ctx));
  router.get(
    "api/admin/errors",
    authedRoute((ctx, auth) => adminListClientCrashReports(ctx, auth)),
  );
  /* أمر «أبلغ عن مشكلة» (30/12/2026): الإرسال للمستخدم المسجل وحده،
   * والقائمة والتعليم للإدارة وحدها. */
  router.post(
    "api/problem-reports",
    authedRoute((ctx, auth) => reportProblem(ctx, auth)),
  );
  /* أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): حالة آخر نسخة جيدة للإدارة. */
  router.get(
    "api/admin/backup-status",
    authedRoute((ctx, auth) => adminBackupStatus(ctx, auth)),
  );
  router.get(
    "api/admin/problem-reports",
    authedRoute((ctx, auth) => adminListProblemReports(ctx, auth)),
  );
  router.post(
    "api/admin/problem-reports/:id/handled",
    authedRoute((ctx, auth) => adminSetProblemReportHandled(ctx, auth)),
  );
  registerMarketV2Routes(router);
  registerDeliveryRoutes(router);
  // Delivery v2 foundation (plan part 2أ) — every party-facing route is
  // fail-closed behind the delivery_v2 flag (closed until 4ج) inside the
  // module itself; the state read stays ungated so the client can render
  // the honest closed state.
  registerDeliveryV2Routes(router);
  // المهمة 3 (10/12/2026): باب التشغيل الداخلي للمهمة المجدولة — بلا جلسة
  // وبلا مفتاح idempotency؛ الحماية برأس X-Scheduled-Token فقط (مقارنة ثابتة
  // الزمن بـSCHEDULED_RUN_TOKEN). يستدعي نفس runDeliveryScheduledTick.
  router.post("api/internal/delivery-v2/scheduled/run", async ctx => runScheduledInternal(ctx));
  // Delivery v2 driver (plan part 3أ — السائق، التقديم والقبول): the D-01…
  // D-16 driver surfaces and the A-01…A-07 admin console, all fail-closed
  // behind the delivery_v2 flag inside the module itself.
  registerDeliveryV2DriverRoutes(router);
  registerDeliveryV2BookingRoutes(router);
  registerDeliveryV2ExecutionRoutes(router);
  registerDeliveryV2RatingRoutes(router);
  registerDeliveryV2Part4aRoutes(router);
  registerManageRoutes(router);
  registerAdminAuditRoutes(router);
  registerManageV2Routes(router);
  registerManageV2ProductRoutes(router);
  registerManageV2SavedComponentRoutes(router);
  registerManageV2SaleRoutes(router);
  registerManageV2BoxRoutes(router);
  registerManageV2ProjectRoutes(router);
  registerManageV2FormRoutes(router);
  /* أمر أساس القالب 2/1/2027 (البند 1): مسار الأثر — قراءة فقط. */
  registerManageV2EffectRoute(router);
  registerManageV2PaymentRoutes(router);
  return router;
}
