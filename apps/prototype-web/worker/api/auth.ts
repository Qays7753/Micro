/**
 * Auth/session API: Google OIDC start/callback, session info, sign-out.
 * The client never sees or handles any token — only the HttpOnly cookie.
 */

import { isSafeInternalPath } from "../auth/csrf.ts";
import {
  consumeOAuthFlow,
  createOAuthFlow,
  defaultOutboundFetch,
  exchangeCode,
  googleAuthorizeUrl,
  validateIdTokenPayload,
  type OutboundFetch,
} from "../auth/oidc.ts";
import {
  bootstrapFirstAdmin,
  createSession,
  listActiveSessions,
  renewUserSession,
  resolveSession,
  revokeAllSessions,
  revokeSession,
  revokeSessionById,
  upsertIdentity,
} from "../auth/session.ts";
import { describeDevice } from "../auth/device.ts";
import { notify } from "../audit.ts";
import { driverStatus, listWorkspaceMemberships, vendorStatus } from "../authorization.ts";
import { readAccountProject } from "../application/delivery/projects.ts";
import { deleteAllPushSubscriptions, removePushSubscription } from "../webPush.ts";
import { JSON_BODY_MAX_BYTES, readBodyTextWithin } from "../router.ts";
import { audit } from "../audit.ts";
import { nowMs } from "../clock.ts";
import { randomToken, sha256Hex } from "../crypto.ts";
import { newId, type Db } from "../db/db.ts";
import { enforceRate, ipBucketKey, minuteBucket, rateLimits } from "../ratelimit.ts";
import { apiBindingsConfigured, type Env } from "../env.ts";
import type { RuntimeEnv } from "../db/db.ts";
import {
  clearedSessionCookie,
  errorResponse,
  HttpError,
  jsonResponse,
  parseCookies,
  sessionCookie,
} from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
/* مركز التحكم (أمر 2/1/2027 — البندان 3 و4): المفاتيح العامة داخل رد الجلسة
 * الذي يطلبه التطبيق أصلاً عند البدء (بلا طلب جديد)، وإيقاف التسجيل عند
 * بوابة دخول Google. */
import { readControlSwitches } from "../application/controlCenter/switches.ts";

export const SESSION_COOKIE = "micro_session";

function cookieToken(request: Request): string | undefined {
  return parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE);
}

/** حد فحص القاعدة في health — لا يعلّق النبضة على قاعدة متعطلة.
 * أمر دفعة السيرفر 30/12/2026 (س7): محاولتان — الأولى بمهلة 1.5 ثانية،
 * ثم محاولة ثانية واحدة بمهلة 5 ثوانٍ، ثم 503 (قاعدة نائمة تعود بعد
 * إقامة أول بطيئة فلم تعد تُرجع 503 كاذبة). */
const HEALTH_DB_PROBE_FIRST_TIMEOUT_MS = 1500;
const HEALTH_DB_PROBE_SECOND_TIMEOUT_MS = 5000;

/** محاولة واحدة بمهلة: الاستعلام يعود حيًا (true) أو تتجاوز المهلة
 * (false). رفض الاستعلام يُتلقى هنا (then الثانية) — فالمحاولة الأولى
 * المتأخرة عن مهلتها لا تترك خطأ غير معالج أبدًا. */
function probeDbOnce(env: RuntimeEnv<Env>, timeoutMs: number): Promise<boolean> {
  const query = env.DB.prepare("SELECT 1 AS ok")
    .first()
    .then(
      () => true,
      () => false,
    );
  const timeout = new Promise<boolean>(resolve => {
    setTimeout(() => resolve(false), timeoutMs);
  });
  return Promise.race([query, timeout]);
}

/** فحص القاعدة بمحاولتين (س7): الأولى بمهلة 1.5 ثانية، ثم محاولة ثانية
 * واحدة بمهلة 5 ثوانٍ — ثم يُقرر 503 عند فشلهما. */
async function probeDb(env: RuntimeEnv<Env>): Promise<boolean> {
  if (!Boolean(env.DB)) return false;
  if (await probeDbOnce(env, HEALTH_DB_PROBE_FIRST_TIMEOUT_MS)) return true;
  return probeDbOnce(env, HEALTH_DB_PROBE_SECOND_TIMEOUT_MS);
}

/** GET /api/health — honest configuration state (no resource claims).
 * أمر ما قبل الإطلاق 4.5 (SYS-77): مؤشر إقلاع أول مدير — هل ضُبط بريد
 * BOOTSTRAP_OWNER_EMAIL أصلًا (configured) أم غاب (missing: النظام بلا
 * سبيل منح إدارة إطلاقًا). البريد نفسه لا يظهر أبدًا — الحالة فقط.
 * أمر ما قبل الإطلاق 5.1 (SYS-34): فحص القاعدة الحقيقي — SELECT 1 بحد
 * زمني؛ الفشل أو التجاوز 503 db_unavailable بلا أي تفاصيل (لا كشف بنية
 * الخطأ ولا نصه أبدًا). */
export async function health(env: RuntimeEnv<Env>): Promise<Response> {
  const googleConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const bootstrapConfigured =
    typeof env.BOOTSTRAP_OWNER_EMAIL === "string" && env.BOOTSTRAP_OWNER_EMAIL.length > 0;
  let dbAlive = false;
  if (Boolean(env.DB)) {
    try {
      dbAlive = await probeDb(env);
    } catch {
      dbAlive = false;
    }
  }
  if (!dbAlive) {
    return errorResponse("db_unavailable", 503);
  }
  return jsonResponse({
    status: "ok",
    api: "micro-network/1",
    bindings: { db: Boolean(env.DB), media: Boolean(env.MEDIA) },
    googleSignIn: googleConfigured ? "configured" : "not_configured",
    bootstrap: bootstrapConfigured ? "configured" : "missing",
    ready: apiBindingsConfigured(env) && googleConfigured,
  });
}

/** GET /api/auth/session — current identity + server-derived capabilities.
 *
 * المرحلة 1 (M-03 — أمر المالك 25/12/2026): كل قراءة دور (vendor/driver/
 * workspaces) بمعالجة خطأ مستقلة — عطل جدول واحد (مثل تعطيل جدول السائق)
 * لم يعد يُسقط فحص الجلسة كله بخطأ 500 (كان يُظهر المستخدم خارجاً). فشل
 * resolveSession نفسه يبقى فوقها خطأً حقيقياً 5xx. القراءة المعطلة يحذف
 * حقلها من الرد (لا ترجع driver:null عند الفشل — فمعناها «ليس سائقاً»)
 * وتُدرج في rolesUnavailable ويُسجَّل الخطأ في سجل الخادم بلا بيانات شخصية
 * (اسم الخطأ فقط — نمط scheduledRun). */
export async function sessionInfo(db: Db, request: Request): Promise<Response> {
  const now = nowMs();
  const token = cookieToken(request);
  const auth = await resolveSession(db, token, now);
  /* مركز التحكم (البند 3): المفاتيح العامة (المفتوحة والمغلقة ورسائلها
   * ورسالة المستخدمين) تصل في الرد نفسه للزائر والمسجل معاً — استعلام واحد. */
  const switches = await readControlSwitches(db, now, auth?.email ?? null);
  if (!auth) return jsonResponse({ authenticated: false, switches });

  /* M-02 (المرحلة 1 — أمر 25/12/2026، قرار 6): التجديد بالاستخدام في
   * المكان الواحد هذا فقط — جلسة المستخدم تُمدد إلى min(now + 30 يوماً،
   * created_at + 180 يوماً) بفاصل يوم على الأقل، والإدارية لا تتجدد.
   * إذا لم يتغير الصف لا كوكي: تمديد القاعدة وحده لا يكفي لأن المتصفح
   * سيحذف الكوكي في موعده القديم، لذلك يرسل الكوكي بالمدة الجديدة نفسها
   * المحسوبة في التحديث عند كل تجديد ناجح. */
  const renewal = await renewUserSession(db, token, now);
  const extraHeaders =
    renewal.renewed && renewal.expiresAt !== null
      ? {
          "set-cookie": sessionCookie(
            token!,
            Math.max(1, Math.floor((renewal.expiresAt - now) / 1000)),
            new URL(request.url).protocol === "https:",
          ),
        }
      : undefined;

  const rolesUnavailable: ("vendor" | "driver" | "workspaces" | "project")[] = [];
  const logRoleFailure = (role: string, error: unknown) => {
    rolesUnavailable.push(role as "vendor" | "driver" | "workspaces" | "project");
    console.error(
      `session role read failed role=${role} error=${error instanceof Error ? error.name : "unknown"}`,
    );
  };

  /* القراءات الثلاث متسلسلة أصلاً؛ تُنفَّذ بالتوازي الآن داخل معالجاتها
   * المستقلة — النجاح الكامل يبقي الرد كما كان حرفياً. */
  /* M-06 (أمر 27/12/2026): المشروع الواحد — الجلسة تحمل المشروع المشترك
   * نفسه (الأقدم النشط) بدل عرض workspaces؛ نفس عزل الأخطاء (فشل القراءة
   * يحذف الحقل ويوسم rolesUnavailable ولا يسقط الجلسة). */
  const [vendor, driver, workspaces, project] = await Promise.all([
    vendorStatus(db, auth.identityId).catch((error: unknown) => {
      logRoleFailure("vendor", error);
      return null;
    }),
    driverStatus(db, auth.identityId, nowMs()).catch((error: unknown) => {
      logRoleFailure("driver", error);
      return null;
    }),
    listWorkspaceMemberships(db, auth.identityId).catch((error: unknown) => {
      logRoleFailure("workspaces", error);
      return [];
    }),
    readAccountProject(db, auth.identityId).catch((error: unknown) => {
      logRoleFailure("project", error);
      return null;
    }),
  ]);

  const body: Record<string, unknown> = {
    authenticated: true,
    identity: { email: auth.email, displayName: auth.displayName },
    isAdmin: auth.isAdmin,
    switches,
  };
  /* الحقل المحذوف عند تعذر قراءته ≠ القيمة null (التي تعني «لا دور»):
   * العميل يميز بين «ليس سائقاً» (driver:null) و«تعذّر معرفة السائق»
   * (الحقل غائب وrolesUnavailable يضمه). */
  if (!rolesUnavailable.includes("workspaces")) {
    body.workspaces = workspaces.map(w => ({
      id: w.workspaceId,
      displayName: w.displayName,
      role: w.role,
      capabilities: { market: w.marketEnabled, delivery: w.deliveryEnabled },
    }));
  }
  if (!rolesUnavailable.includes("vendor")) {
    body.vendor = vendor ? { status: vendor.status, supplierProfileId: vendor.supplierProfileId } : null;
  }
  if (!rolesUnavailable.includes("driver")) {
    body.driver = driver
      ? {
          status: driver.profileStatus,
          eligibleForNewWork: driver.eligibleForNewWork,
          acceptingNew: driver.acceptingNew,
          evidenceValid: driver.requiredEvidenceValid,
          vehicleApproved: driver.vehicleApproved,
        }
      : null;
  }
  if (!rolesUnavailable.includes("project")) {
    /* M-06: project null = لا مشروع بعد؛ غياب الحقل = تعذرت قراءته. */
    body.project = project;
  }
  if (rolesUnavailable.length > 0) {
    body.rolesUnavailable = rolesUnavailable;
  }
  /* M-02: الكوكي يرسل مع الرد عند التجديد الناجح فقط — لم يتغير الصف
   * يعني لا كوكي (الأمر: إذا لم يتغير صف، لا ترسل كوكي). */
  return jsonResponse(body, 200, extraHeaders);
}

/** GET /api/auth/google/start?returnTo=... — begin the OIDC flow. */
export async function googleStart(
  db: Db,
  env: RuntimeEnv<Env>,
  url: URL,
  request: Request,
): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID)
    return errorResponse("network_not_configured", 503, { binding: "GOOGLE_CLIENT_ID" });
  // Anonymous abuse control: one row is written per start, so throttle per
  // connecting IP (engineering reference — configurable, not policy).
  const startNow = nowMs();
  /* SRV-06: مفتاح معدّل مجزأ — لا يخزن العنوان الخام في مفاتيح الحد. */
  const ipKey = await ipBucketKey(request);
  const limits = await rateLimits(db);
  await enforceRate(
    db,
    minuteBucket("auth-start", ipKey, startNow),
    limits.authStartsPerMinute ?? 10,
    60 * 1000,
    startNow,
  );
  const requested = url.searchParams.get("returnTo") ?? "/";
  const returnTo = isSafeInternalPath(requested) ? requested : "/";
  const now = nowMs();
  const { state, nonce, flowCookie } = await createOAuthFlow(db, returnTo, now);
  /* أمر ما قبل الإطلاق 5.4 (SYS-89): أصل callback من إعداد PUBLIC_ORIGIN إن
   * وُجد (يُضبط في Pages)، وإلا url.origin كما هو — لا تغيير عند الغياب. */
  const redirectUri = `${env.PUBLIC_ORIGIN ?? url.origin}/api/auth/google/callback`;
  return new Response(null, {
    status: 302,
    headers: {
      location: googleAuthorizeUrl(env.GOOGLE_CLIENT_ID, redirectUri, state, nonce),
      "set-cookie": `micro_flow=${encodeURIComponent(flowCookie)}; Path=/; HttpOnly; SameSite=Lax;${url.protocol === "https:" ? " Secure;" : ""} Max-Age=600`,
    },
  });
}

/** GET /api/auth/google/callback — exchange code, validate, open session.
 *
 * F-26 (S12 scan): a FAILED sign-in callback is a VISIBLE honest error page
 * (Arabic RTL) — never a silent redirect to "/" that hides what happened.
 * The browser arrives here from Google's redirect, so the only honest
 * surfaces are a completed sign-in or a page that says sign-in failed and
 * why, with a way back. */
const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
  /* WEB-01: no site may embed the app. */
  "frame-ancestors 'none'";

/** مراجعة الكود على PR #479 (27/12/2026 — الخطأ 6): كل نص يدخل صفحة خطأ
 * الدخول يهرَّب ( & " ' < > ) — قيمة returnTo توضع في href بلا تهريب
 * وisSafeInternalPath يسمح بعلامة الاقتباس فيمكن لمسار فيه "> كسر
 * الصفحة؛ يشمل ذلك سبب الإيقاف الإداري (نص من الإدارة داخل reason). */
const PAGE_TEXT_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "'": "&#39;",
  "<": "&lt;",
  ">": "&gt;",
};

function escapePageText(value: string): string {
  return value.replace(/[&"'<>]/g, ch => PAGE_TEXT_ESCAPES[ch] ?? ch);
}

function signInErrorPage(
  status: number,
  reason: string,
  returnTo: string = "/",
  title: string = "تعذّر إكمال تسجيل الدخول",
  actionLabel: string = "العودة إلى مايكرو",
): Response {
  const page =
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapePageText(title)} — مايكرو</title></head>` +
    `<body style="margin:0;font-family:system-ui,sans-serif;background:#faf7f2;color:#1c1917;">` +
    `<main style="max-width:28rem;margin:0 auto;padding:3rem 1.25rem;text-align:center;">` +
    `<h1 style="font-size:1.35rem;margin:0 0 .75rem;">${escapePageText(title)}</h1>` +
    `<p style="margin:0 0 .5rem;">${escapePageText(reason)}</p>` +
    `<p style="margin:0 0 1.5rem;color:#57534e;font-size:.95rem;">لم تُفتح أي جلسة، ولم يتغير أي شيء في حسابك.</p>` +
    `<a href="${escapePageText(returnTo)}" style="display:inline-block;padding:.7rem 1.4rem;background:#1c1917;color:#faf7f2;border-radius:.5rem;text-decoration:none;">${escapePageText(actionLabel)}</a>` +
    `</main></body></html>`;
  return new Response(page, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy": CSP_HEADER,
    },
  });
}

export async function googleCallback(
  db: Db,
  env: RuntimeEnv<Env>,
  url: URL,
  ctxRequest: Request,
  outbound?: OutboundFetch,
): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return signInErrorPage(503, "تسجيل الدخول غير متاح حالياً. حاول لاحقاً.");
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");
  const now = nowMs();
  const flowCookie = parseCookies(ctxRequest.headers.get("cookie")).get("micro_flow");
  /* د2 (أمر 27/12/2026): الإلغاء يُقرأ قبل فحص code — Google يرجع
   * error=access_denied بلا code حين يضغط المستخدم «إلغاء» في شاشة
   * Google، فهو إلغاء صريح لا «رد غير مكتمل» (النص معتمد من المالك
   * 26/12/2026). زر العودة يذهب إلى الصفحة التي طُلب منها الدخول حين
   * تُعرف (flow.return_to)، وإلا إلى «/». */
  if (errorParam !== null) {
    let cancelReturnTo = "/";
    if (state !== null) {
      const cancelledFlow = await consumeOAuthFlow(db, state, flowCookie, now);
      if (cancelledFlow) cancelReturnTo = cancelledFlow.return_to;
    }
    if (errorParam === "access_denied") {
      return signInErrorPage(200, "ألغيت الدخول. يمكنك المحاولة متى أردت.", cancelReturnTo, "ألغيت الدخول");
    }
    return signInErrorPage(400, "رفض Google إكمال الدخول — أعد المحاولة من صفحة الدخول.", cancelReturnTo);
  }
  if (!code || !state) {
    return signInErrorPage(400, "لم يكتمل الدخول عبر Google. حاول مرة أخرى.");
  }
  const flow = await consumeOAuthFlow(db, state, flowCookie, now);
  if (!flow) {
    return signInErrorPage(401, "انتهت صلاحية محاولة الدخول. حاول مرة أخرى.");
  }
  /* أمر ما قبل الإطلاق 5.4 (SYS-89): نفس أصل البداية — PUBLIC_ORIGIN إن
   * وُجد وإلا url.origin؛ الاتساق بين البداية والصرف شرط Google. */
  const redirectUri = `${env.PUBLIC_ORIGIN ?? url.origin}/api/auth/google/callback`;
  const outboundFetch: OutboundFetch =
    outbound ?? (env.GOOGLE ? (tokenUrl, init) => env.GOOGLE!.fetch(tokenUrl, init) : defaultOutboundFetch);
  let idTokenPayload: ReturnType<typeof validateIdTokenPayload>;
  try {
    const exchanged = await exchangeCode(
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      code,
      redirectUri,
      outboundFetch,
    );
    idTokenPayload = validateIdTokenPayload(exchanged.idTokenPayload, {
      clientId: env.GOOGLE_CLIENT_ID,
      nonce: flow.nonce,
      now,
    });
  } catch {
    // Visible honest failure — the code exchange or the ID token validation
    // failed (expired code, mismatched nonce/audience…). No session opens.
    return signInErrorPage(401, "تعذّر التحقق من حسابك في Google. حاول مرة أخرى.", flow.return_to);
  }
  /* مركز التحكم (البند 3د): التسجيل مغلق — من ليس له حساب يرى رسالة
   * الإغلاق ولا يُنشأ له حساب ولا جلسة؛ والحسابات الحالية تدخل كالمعتاد،
   * وإعداد أول مدير (بريد الإقلاع) لا يُمنع أبداً. */
  const controlSwitches = await readControlSwitches(db, now);
  if (!controlSwitches.signup.enabled) {
    const existingIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE google_sub = ?")
      .bind(idTokenPayload.sub)
      .first<{ id: string }>();
    const isBootstrapOwner =
      typeof env.BOOTSTRAP_OWNER_EMAIL === "string" &&
      idTokenPayload.email === env.BOOTSTRAP_OWNER_EMAIL.trim().toLowerCase();
    if (existingIdentity === null && !isBootstrapOwner) {
      await audit(
        db,
        {
          actorIdentityId: null,
          action: "signin_signup_closed_refused",
          objectType: "network_identity",
          objectId: null,
          result: "denied",
        },
        now,
      );
      return signInErrorPage(403, controlSwitches.signup.message, flow.return_to, "التسجيل مغلق حالياً");
    }
  }
  const identityId = await upsertIdentity(db, idTokenPayload, now, newId("idn", randomToken));
  /* Post-Group 6 continuous completion (G02 — Q129 «إيقاف هوية كاملة
   * بسبب»): الهوية الموقوفة لا تفتح جلسة جديدة أبدًا — الرفض الصادق
   * يعرض السبب نفسه بلا تفاصيل أخرى. */
  const suspension = await db
    .prepare("SELECT reason FROM identity_suspension WHERE identity_id = ? AND lifted_at IS NULL")
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (suspension) {
    await audit(
      db,
      {
        actorIdentityId: identityId,
        action: "signin_suspended_refused",
        objectType: "network_identity",
        objectId: identityId,
        result: "denied",
      },
      now,
    );
    /* مركز التحكم (أمر 2/1/2027 — البند 7أ): الموقوف لا يستطيع حذف حسابه
     * بنفسه (لا جلسة)، فيوجَّه إلى بريد التواصل في صفحة الخصوصية. */
    return signInErrorPage(
      403,
      "حسابك موقوف حاليًا بقرار إداري. السبب المسجل: " +
        String(suspension.reason) +
        " لطلب حذف حسابك، راسلنا على البريد المذكور في صفحة الخصوصية.",
      flow.return_to,
    );
  }
  const bootstrapped = await bootstrapFirstAdmin(
    db,
    identityId,
    idTokenPayload.email,
    env.BOOTSTRAP_OWNER_EMAIL,
    now,
  );
  if (bootstrapped.reason === "business_role_present") {
    // G02 (final decision ب-المشرف): the administration account is separate —
    // a business identity never becomes the admin, and the attempt is
    // audited so the operator can see the misconfiguration attempt.
    await audit(
      db,
      {
        actorIdentityId: identityId,
        action: "signin_bootstrap_admin_refused",
        objectType: "network_membership",
        objectId: identityId,
        result: "denied",
        meta: { reason: "business_role_present" },
      },
      now,
    );
  }
  /* أمر ما قبل الإطلاق 4.6 (SYS-82/23): وصف الجهاز المختصر من User-Agent
   * (متصفح · نظام — لا IP ولا UA خام يُخزَّن أبدًا)، يرتبط بالجلسة في
   * حدث الدخول (meta.sessionId) فتعرفه قائمة الأجهزة والسجل الأمني. */
  const device = describeDevice(ctxRequest.headers.get("user-agent"));
  const { token, expiresAt, sessionId } = await createSession(db, identityId, now);
  /* (SYS-23) جهاز جديد = وصف لم يظهر قط في دخول سابق لهذه الهوية (سجل
   * التدقيق هو تاريخ الأجهزة — لا جدول جديد ولا هجرة). أول دخول على
   * الإطلاق جهاز جديد بطبيعته. الإشعار داخل التطبيق فقط — لا بريد. */
  let newDevice = false;
  if (device !== null) {
    const seenDevice = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event e " +
          "WHERE e.actor_identity_id = ? AND e.created_at < ? AND e.action IN ('signin', 'signin_bootstrap_admin') " +
          "AND (e.meta_json::json)->>'device' = ?",
      )
      .bind(identityId, now, device)
      .first<{ n: number }>();
    newDevice = Number(seenDevice?.n ?? 0) === 0;
  }
  await audit(
    db,
    {
      actorIdentityId: identityId,
      action: bootstrapped.granted ? "signin_bootstrap_admin" : "signin",
      objectType: "network_identity",
      objectId: identityId,
      result: "success",
      meta: { device, sessionId, newDevice },
    },
    now,
  );
  if (newDevice) {
    await notify(
      db,
      {
        identityId,
        type: "security_new_device_signin",
        targetPath: "/profile",
        payload: { device },
        idempotencyKey: `new-device:${sessionId}`,
      },
      now,
    );
  }
  const maxAge = Math.max(1, Math.floor((expiresAt - now) / 1000));
  return new Response(null, {
    status: 302,
    headers: {
      location: flow.return_to,
      "set-cookie": sessionCookie(token, maxAge, url.protocol === "https:"),
    },
  });
}

/** POST /api/auth/signout — revoke the session and clear the cookie.
 *
 * المرحلة 1 (خ1 — أمر المالك 25/12/2026): إشعارات الحساب كانت تصل الهاتف
 * بعد الخروج — الاشتراك مرتبط identity_id وendpoint فقط (لا بالجلسة)،
 * وإلغاؤه بعد إبطال الجلسة يُرفض 401. الآن: الجسم الاختياري يحمل endpoint
 * هذا الجهاز، فيُحذف اشتراك هذا الحساب وهذا الجهاز في العملية نفسها قبل
 * إبطال الجلسة؛ فشل قراءة المتصفح لا يمنع الخروج (طلب بلا endpoint)،
 * واشتراك حساب آخر بالجهاز نفسه لا يُمس (القيد identity_id). */
export async function signOut(db: Db, ctx: RouteContext): Promise<Response> {
  // Resolve FIRST (capture the identity) — after revocation the session row
  // is filtered out and the signout audit would never fire.
  const auth = await resolveSession(db, cookieToken(ctx.request), nowMs());
  /* خ1: قراءة endpoint الاختياري عبر الباب المقيد الوحيد (نمط SRV-02) —
   * أي فشل تحليل يعني خروجاً بلا endpoint (أفضل الجهد لا منع). */
  let endpoint: string | null = null;
  try {
    const text = await readBodyTextWithin(ctx.request, JSON_BODY_MAX_BYTES);
    if (text.length > 0) {
      const body = JSON.parse(text) as { endpoint?: unknown };
      if (
        typeof body.endpoint === "string" &&
        /^https:\/\/.+/.test(body.endpoint) &&
        body.endpoint.length <= 2048
      ) {
        endpoint = body.endpoint;
      }
    }
  } catch {
    endpoint = null;
  }
  if (auth !== null && endpoint !== null) {
    await removePushSubscription(db, auth.identityId, endpoint);
  }
  await revokeSession(db, cookieToken(ctx.request), nowMs());
  if (auth) {
    await audit(
      db,
      {
        actorIdentityId: auth.identityId,
        action: "signout",
        objectType: "network_identity",
        objectId: auth.identityId,
        result: "success",
      },
      nowMs(),
    );
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "set-cookie": clearedSessionCookie() },
  });
}

/** Resolve the authenticated context for API handlers (or null for guest). */
export async function authenticate(db: Db, request: Request) {
  return resolveSession(db, cookieToken(request), nowMs());
}

/**
 * GET /api/auth/sessions — the caller's active device sessions (final
 * decision أ-7 / EX-D24 — G06): multi-device is allowed and the account page
 * shows every live session; only metadata is returned, never tokens.
 */
export async function deviceSessions(db: Db, request: Request): Promise<Response> {
  const auth = await resolveSession(db, cookieToken(request), nowMs());
  if (!auth) return errorResponse("unauthorized", 401);
  const sessions = await listActiveSessions(db, auth.identityId, cookieToken(request), nowMs());
  return jsonResponse({
    sessions: sessions.map(session => ({
      id: session.sessionId,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      current: session.current,
      /* أمر ما قبل الإطلاق 4.6 (SYS-82): الوصف المختصر أو null للجلسات
       * الأقدم من هذه الدفقة — لا وصف مخترع. */
      device: session.device,
    })),
  });
}

/**
 * POST /api/auth/signout-all — server-side "sign out all devices" (final
 * decision أ-7 / G06): revokes EVERY active session of the identity,
 * including the current one, clears the cookie, and audits the action.
 * A revoked token can never authenticate again (resolveSession filters
 * revoked rows) — tested directly in auth.workspace.test.ts.
 */
export async function signOutAll(db: Db, ctx: RouteContext): Promise<Response> {
  const auth = await resolveSession(db, cookieToken(ctx.request), nowMs());
  if (!auth) return errorResponse("unauthorized", 401);
  /* المرحلة 1 (خ1): «الخروج من كل الأجهزة» يحذف كل اشتراكات الحساب —
   * لا يبقى للهاتف المشترك أي إشعار من الحساب بعد إبطال كل جلساته. */
  await deleteAllPushSubscriptions(db, auth.identityId);
  const revoked = await revokeAllSessions(db, auth.identityId, nowMs());
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "signout_all_devices",
      objectType: "network_session",
      objectId: auth.identityId,
      result: "success",
      meta: { revoked },
    },
    nowMs(),
  );
  return new Response(JSON.stringify({ ok: true, revoked }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "set-cookie": clearedSessionCookie() },
  });
}

/**
 * أمر دفعة السيرفر 30/12/2026 — س2: POST /api/auth/signout-others — «أخرج
 * الأجهزة الأخرى كلها». بنفس حماية signout-all (command wrapper)، لكن
 * **يبقي الهاتف الحالي داخلاً** (قرار المالك): في معاملة واحدة (دفعة
 * D1 ذرّية) يُبطل كل جلسات الحساب إلا الحالية، ويحذف اشتراكات الإشعارات
 * إلا `pushEndpoint` المرسل إن كان لهذا الحساب (بلا عنوان = تُحذف كلها،
 * ويعيد هذا الهاتف تسجيل اشتراكه إن كان الإشعار مفعّلاً — في العميل)،
 * ويسجل سطر تدقيق `signout_other_devices`. الجواب `{ok, revoked}` ولا
 * أجهزة أخرى = `revoked: 0` بلا خطأ؛ والكوكي الحالي لا يتغير.
 */
export async function signOutOthers(db: Db, ctx: RouteContext): Promise<Response> {
  const token = cookieToken(ctx.request);
  const auth = await resolveSession(db, token, nowMs());
  if (!auth) return errorResponse("unauthorized", 401);
  /* جسم الطلب عبر الباب الموحّد المحدود — والقديم المتسامح نفسه: لا جسم
   * أو جسم غير موضوعي = لا عنوان (تُحذف الاشتراكات كلها). */
  let pushEndpoint: string | null = null;
  try {
    const text = await readBodyTextWithin(ctx.request, JSON_BODY_MAX_BYTES);
    if (text.length > 0) {
      const body = JSON.parse(text) as { pushEndpoint?: unknown };
      if (typeof body.pushEndpoint === "string" && body.pushEndpoint.length > 0) {
        pushEndpoint = body.pushEndpoint;
      }
    }
  } catch {
    pushEndpoint = null;
  }
  const now = nowMs();
  /* معاملة واحدة: الإبطال (إلا الحالية) + حذف الاشتراكات (إلا عنوان هذا
   * الهاتف) + سطر التدقيق — دفعة ذرّية واحدة، فأي فشل يرجع الثلاثة. */
  const results = await db.batch([
    db
      .prepare(
        "UPDATE network_session SET revoked_at = ? WHERE identity_id = ? AND revoked_at IS NULL AND token_hash <> ?",
      )
      .bind(now, auth.identityId, await sha256Hex(token ?? "")),
    pushEndpoint === null
      ? db.prepare("DELETE FROM web_push_subscription WHERE identity_id = ?").bind(auth.identityId)
      : db
          .prepare("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint <> ?")
          .bind(auth.identityId, pushEndpoint),
    db
      .prepare(
        "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
          "VALUES (?, 'signout_other_devices', 'network_session', ?, 'success', ?, ?)",
      )
      .bind(
        auth.identityId,
        auth.identityId,
        now,
        JSON.stringify({ ...(pushEndpoint === null ? {} : { keptPushEndpoint: true }) }),
      ),
  ]);
  const revoked = Number(results[0]?.meta.changes ?? 0);
  /* الكوكي الحالي لا يتغير — لا set-cookie في هذا الرد (خلافًا لـsignout-all). */
  return new Response(JSON.stringify({ ok: true, revoked }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * أمر ما قبل الإطلاق 4.6 (SYS-22): DELETE /api/auth/sessions/:id — سحب جلسة
 * جهاز واحد. جلسات الهوية نفسها فقط (شرط identity_id داخل التحديث)؛
 * معرّف جلسة غير موجود أو لغيرك أو ملغاة سابقًا → 404 واحدة صادقة (لا
 * كشف). سحب الجلسة الحالية يُخلي كوكي هذه الجلسة أيضًا (خروج هذا الجهاز).
 * فعل مُدقَّق كسحب كل الأجهزة.
 */
export async function revokeOneDeviceSession(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const sessionId = ctx.params.id ?? "";
  if (sessionId.length === 0 || sessionId.length > 64) {
    throw new HttpError(400, "bad_request", { field: "sessionId" });
  }
  const revoked = await revokeSessionById(db, auth.identityId, sessionId, nowMs());
  if (!revoked) throw new HttpError(404, "not_found", { reason: "session_not_found" });
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "session_revoked",
      objectType: "network_session",
      objectId: sessionId,
      result: "success",
    },
    nowMs(),
  );
  /* هل المسحوب هو جلسة هذا الطلب نفسها؟ — أخلِ الكوكي (خروج هذا الجهاز). */
  const token = cookieToken(ctx.request);
  if (token !== undefined) {
    const row = await db
      .prepare("SELECT token_hash FROM network_session WHERE id = ?")
      .bind(sessionId)
      .first<{ token_hash: string }>();
    if (row !== null && row.token_hash === (await sha256Hex(token))) {
      return new Response(JSON.stringify({ ok: true, current: true }), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "set-cookie": clearedSessionCookie(),
        },
      });
    }
  }
  return jsonResponse({ ok: true, current: false });
}

/** أحداث السجل الأمني الشخصي كما تُعرض لصاحبها (أمر ما قبل الإطلاق 4.6 —
 * SYS-23/82): دخول وخروج وجهاز جديد وحذف الحساب — حقول آمنة فقط (الفعل
 * مشتقًّا إلى نوعه، الوقت، ووصف الجهاز المختصر إن وُجد). لا IP ولا UA خام
 * ولا بريد ولا حمولة. أحدث 50 حدثًا. */
const SECURITY_LOG_ACTIONS: Record<string, "signin" | "signout" | "deleted"> = {
  signin: "signin",
  signin_bootstrap_admin: "signin",
  signout: "signout",
  signout_all_devices: "signout",
  signout_other_devices: "signout",
  session_revoked: "signout",
  account_deleted: "deleted",
};

export async function securityLog(db: Db, request: Request): Promise<Response> {
  const auth = await resolveSession(db, cookieToken(request), nowMs());
  if (!auth) return errorResponse("unauthorized", 401);
  const rows = await db
    .prepare(
      "SELECT action, created_at, meta_json FROM network_audit_event " +
        "WHERE actor_identity_id = ? AND action IN ('signin', 'signin_bootstrap_admin', 'signout', 'signout_all_devices', 'session_revoked', 'account_deleted') " +
        "ORDER BY created_at DESC, id DESC LIMIT 50",
    )
    .bind(auth.identityId)
    .all<Record<string, unknown>>();
  const events = rows.results.map(row => {
    let device: string | null = null;
    let newDevice = false;
    if (row.meta_json !== null && row.meta_json !== undefined) {
      try {
        const meta = JSON.parse(String(row.meta_json)) as { device?: unknown; newDevice?: unknown };
        if (typeof meta.device === "string" && meta.device.length > 0) device = meta.device;
        newDevice = meta.newDevice === true;
      } catch {
        /* سجل تاريخي بلا meta قابلة للتفكيك — بلا وصف. */
      }
    }
    const action = String(row.action);
    const kind =
      newDevice && SECURITY_LOG_ACTIONS[action] === "signin"
        ? "new_device"
        : (SECURITY_LOG_ACTIONS[action] ?? "signin");
    return { kind, at: Number(row.created_at), device };
  });
  return jsonResponse({ events });
}

export async function sessionTokenHash(token: string): Promise<string> {
  return sha256Hex(token);
}
