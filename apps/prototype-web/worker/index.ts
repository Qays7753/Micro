/**
 * Micro network worker entry (Cloudflare Pages advanced mode `_worker.js`).
 *
 * EX-D18: same-origin BFF compatible with Pages Functions/Workers, deployed
 * from the repository's actual build output (`apps/prototype-web/dist/public`).
 * The worker owns: `/api/*` routing, static-asset serving with SPA fallback,
 * and the security headers (the `_headers`/`_redirects` conventions are
 * re-applied here deterministically because advanced mode bypasses them).
 */

import { assertSameOrigin } from "./auth/csrf.ts";
import type { Env } from "./env.ts";
import { errorResponse, jsonResponse } from "./http.ts";
import { runDeliveryScheduledTick } from "./application/delivery/scheduledTask.ts";
import { processMarketFreshness } from "./application/market/freshness.ts";
import { sweepDeletedListingMedia } from "./application/market/mediaSweep.ts";
import { sweepDeletedAccountMedia } from "./application/account/mediaSweep.ts";
import { sweepDeadSessions } from "./application/account/sessionCleanup.ts";
/* ح3 (أمر pre-trial-hardening — 28/12/2026): استبقاء سطور أعطال الشاشات. */
import { purgeStaleClientCrashes } from "./application/clientCrashes.ts";
/* أمر «أبلغ عن مشكلة» (30/12/2026): استبقاء البلاغات المعالجة (90 يوماً). */
import { purgeStaleProblemReports } from "./application/problemReports.ts";
import { sweepStaleAskReservations } from "./application/ask/assistant/limits.ts";
import { sweepAskRetention } from "./application/ask/assistant/improve.ts";
import { sweepMarketLogsWithSettings } from "./application/market/marketLogSweep.ts";
/* أمر النسخ الليلي المشفّر (WS-279 — الأمر الثاني بند 3): قراءة حالة النسخ
 * وتحذير الـ26 ساعة فقط؛ النسخ بأمر Node خارج العامل. */
import { runBackupWatch } from "./application/backup/backupWarn.ts";
import type { RouteContext } from "./router.ts";
import { buildRouter } from "./routes.ts";
import { endDb, withDbEnv } from "./db/db.ts";

/** Mirror of `client/public/_headers` (advanced mode bypasses the file). */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
  /* WEB-01 (Post-Group 6 — order bd242b3e): no site may embed the app. */
  "frame-ancestors 'none'";

const NO_CACHE_PATHS = new Set(["/sw.js", "/registerSW.js", "/manifest.webmanifest"]);

function applyStaticHeaders(response: Response, url: URL): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("content-security-policy")) headers.set("content-security-policy", CSP);
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  if (!headers.has("x-frame-options")) headers.set("x-frame-options", "DENY");
  if (!headers.has("service-worker-allowed")) headers.set("service-worker-allowed", "/");
  if (NO_CACHE_PATHS.has(url.pathname)) headers.set("cache-control", "no-cache, no-store, must-revalidate");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isNavigationRequest(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = request.headers.get("sec-fetch-dest") ?? request.headers.get("accept") ?? "";
  return accept.includes("document") || accept.includes("text/html");
}

/** Serve the SPA: asset first, `/index.html` fallback for navigations. */
async function serveStatic(request: Request, url: URL, env: Env): Promise<Response> {
  const direct = await env.ASSETS.fetch(request);
  if (direct.status !== 404) return applyStaticHeaders(direct, url);
  if (isNavigationRequest(request)) {
    const indexRequest = new Request(new URL("/index.html", url.origin), { method: "GET" });
    const indexResponse = await env.ASSETS.fetch(indexRequest);
    if (indexResponse.status !== 404) {
      return applyStaticHeaders(
        new Response(indexResponse.body, { status: 200, headers: indexResponse.headers }),
        url,
      );
    }
  }
  return applyStaticHeaders(direct, url);
}

const router = buildRouter();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (!env.DB || !env.MEDIA) return errorResponse("network_not_configured", 503);
      const ctx: RouteContext = { request, url, params: {}, env: withDbEnv(env) };
      try {
        assertSameOrigin(request, url);
      } catch (error) {
        await endDb(ctx.env.DB);
        return errorResponse("forbidden", 403, (error as { details?: unknown }).details);
      }
      try {
        return await router.dispatch(ctx);
      } finally {
        // Request-scoped PostgreSQL client: close its socket before the
        // request context ends (workerd forbids cross-request I/O reuse).
        await endDb(ctx.env.DB);
      }
    }
    if (url.pathname === "/api") return jsonResponse({ api: "micro-network/1" });
    return serveStatic(request, url, env);
  },

  /** Scheduled handler (worker scheduled event). Enabled repository-side; the
   * trigger itself is an owner/Manus Cloudflare setup step (Cron Trigger on
   * the Pages project — see worker/README.md).
   * الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 3): معالج تذكيرات
   * العقد 19 (api/reminders.ts) حُذف مع السوق القديم.
   *
   * Delivery v2 scheduled structure (delivery plan part 2أ, plan §3.3 —
   * COMPLETELY ISOLATED from the contract-19 processor above: separate
   * module, separate dispatch, zero shared code, per the owner's answer to
   * phase-1 question 4): runs the delivery v2 tick — today the G-03 box
   * retention purge plus an EMPTY automatic-transition registry that the
   * later build parts (3ب, 3ج…) fill in. Idempotent; manual fallback
   * POST /api/admin/delivery-v2/scheduled/run. */
  async scheduled(_controller: unknown, env: Env, _ctx: unknown): Promise<void> {
    if (!env.DB) return;
    const runtimeEnv = withDbEnv(env);
    const db = runtimeEnv.DB;
    try {
      await runDeliveryScheduledTick(db, Date.now());
      /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 2): حداثة السوق بعد
       * نبضة التوصيل — نفس الباب المقفل في scheduledRun (لا سر جديد).
       * Idempotent: تشغيلان لا يكرران (dedupe_key) ولا يعيدان إظهاراً. */
      await processMarketFreshness(db, Date.now());
      /* أمر ما قبل الإطلاق 2.2 (SYS-66): تنظيف وسائط الإعلانات المحذوفة
       * بعد 30 يومًا بلا أي مرجع آخر — دفعة محدودة كل نبضة. */
      await sweepDeletedListingMedia(runtimeEnv, db, Date.now());
      /* أمر ما قبل الإطلاق 4.4 (SYS-78): وسائط الحساب المحذوف غير
       * المشتركة بعد 30 يومًا من deleted_at — دفعة محدودة كل نبضة. */
      await sweepDeletedAccountMedia(runtimeEnv, db, Date.now());
      /* أمر ما قبل الإطلاق 4.6 (SYS-81): الجلسات الميتة بعد 90 يومًا
       * تغادر — دفعة محدودة كل نبضة. */
      await sweepDeadSessions(db, Date.now());
      /* ح3 (أمر pre-trial-hardening — 28/12/2026): أسطر الأعطال ما مرّ على
       * آخر مرة لها 30 يوماً تُحذف — دفعة محدودة كل نبضة من المهمة المجدولة
       * الموجودة نفسها؛ وغاب الجدول (لم يُطبَّق الترحيل بعد) فلا أثر. */
      await purgeStaleClientCrashes(db, Date.now());
      /* أمر «أبلغ عن مشكلة» (30/12/2026): ما عولج ومرّ على معالجته 90 يوماً
       * يُحذف — دفعة محدودة كل نبضة من المهمة المجدولة الموجودة نفسها؛
       * وغاب الجدول (لم يُطبَّق ترحيل 0058 بعد) فلا أثر. */
      await purgeStaleProblemReports(db, Date.now());
      /* أمر دفعة السيرفر 30/12/2026 (س6 — SYS-65): سجلات السوق بعد 90
       * يوماً تغادر — دفعة محدودة كل نبضة، وكل جدول بمعزل عن فشل غيره.
       * تصحيح ت3 (31/12/2026): نافذة عدّ المشاهدات من قارئ إعدادات السوق —
       * وإن فشلت القراءة حُفظ جدولا المشاهدات هذه الدورة ونُظّف الباقي. */
      await sweepMarketLogsWithSettings(db, Date.now());
      /* أمر «اسأل مايكرو» — خادم المساعد الذكي (31/12/2026، ذ3 وذ7): تنظيف
       * حجوزات الطلبات الميتة واستبقاء سجل الطلبات والعدّاد اليومي 90 يوماً
       * وأسئلة التحسين 90 يوماً بعد معالجتها — كل جدول غائب قبل ترحيل 0060
       * يُتخطى بلا أثر. */
      await sweepStaleAskReservations(db, Date.now());
      await sweepAskRetention(db, Date.now());
      /* أمر النسخ الليلي المشفّر (WS-279 — الأمر الثاني بند 3): نبضة مراقبة
       * الحالة والتحذير فقط — آخر المهام، بلا أي ربط R2 للنسخ ولا مفتاح. */
      await runBackupWatch(db, Date.now());
    } finally {
      await endDb(db);
    }
  },
} satisfies {
  fetch(request: Request, env: Env): Promise<Response>;
  scheduled(controller: unknown, env: Env, ctx: unknown): Promise<void>;
};

export { router as apiRouter };
