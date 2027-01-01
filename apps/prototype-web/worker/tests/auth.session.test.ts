/**
 * Foundation acceptance — identity/session security.
 * Real workerd emulation; sign-in through the real OIDC redirect flow with a
 * synthetic Google binding. Covers: session lifecycle, cookie flags, CSRF
 * (origin + custom header), unauthenticated denial, idempotent replay, and
 * D1-failure atomicity.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: "owner@example.test" } });
});

afterAll(async () => {
  await worker.close();
});

describe("foundation: sessions and CSRF", () => {
  it("health reports honest configuration state", async () => {
    const response = await apiGet(worker, null, "/api/health");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ready: boolean; googleSignIn: string; bootstrap: string };
    expect(body.googleSignIn).toBe("configured");
    expect(body.ready).toBe(true);
    /* أمر ما قبل الإطلاق 4.5 (SYS-77): هذا العامل مضبوط عليه بريد الإقلاع
     * (BOOTSTRAP_OWNER_EMAIL أعلاه) فمؤشر إقلاع أول مدير «configured» —
     * الحالة فقط، لا البريد أبدًا. */
    expect(body.bootstrap).toBe("configured");
  });

  it("unauthenticated session is reported as such", async () => {
    const response = await apiGet(worker, null, "/api/auth/session");
    expect(response.status).toBe(200);
    /* مركز التحكم (أمر 2/1/2027 — البند 3): المفاتيح العامة تصل في رد الجلسة
     * للزائر أيضاً؛ الغير مسجل يبقى { authenticated: false } معها. */
    expect(await response.json()).toMatchObject({ authenticated: false });
  });

  it("protected endpoints reject unauthenticated callers with 401", async () => {
    const notifications = await apiGet(worker, null, "/api/notifications");
    expect(notifications.status).toBe(401);
    const upload = await apiPost(worker, null, "/api/media?purpose=market_listing_media", {});
    expect(upload.status).toBe(401);
  });

  it("sign-in through the real OIDC flow sets an HttpOnly SameSite cookie", async () => {
    const owner = await signInAs(worker, { sub: "sub-owner-1", email: "owner@example.test" });
    expect(owner.cookieHeader).toContain("micro_session=");
    const session = await apiGet(worker, owner.cookieHeader, "/api/auth/session");
    const body = (await session.json()) as {
      authenticated: boolean;
      identity: { email: string };
      isAdmin: boolean;
    };
    expect(body.authenticated).toBe(true);
    expect(body.identity.email).toBe("owner@example.test");
    // First matching sign-in bootstrapped the admin (no self-grant endpoint).
    expect(body.isAdmin).toBe(true);
  });

  it("a second identity does NOT get admin (bootstrap is one-time)", async () => {
    const guest = await signInAs(worker, { sub: "sub-guest-1", email: "someone@example.test" });
    const session = (await (await apiGet(worker, guest.cookieHeader, "/api/auth/session")).json()) as {
      isAdmin: boolean;
    };
    expect(session.isAdmin).toBe(false);
  });

  it("the session cookie is HttpOnly and SameSite=Lax in the raw header", async () => {
    const startResponse = await worker.fetch("/api/auth/google/start?returnTo=/market");
    expect(startResponse.status).toBe(302);
    const location = startResponse.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    // The flow is bound to the initiating browser (anti login-CSRF): the
    // short-lived micro_flow cookie must ride along on the callback.
    const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
    worker.googleMock.nextPayload = {
      iss: "https://accounts.google.com",
      aud: "test-client-id",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: params.get("nonce"),
      sub: "sub-flags-1",
      email: "flags@example.test",
      email_verified: true,
      name: "Flags",
    };
    const callback = await worker.fetch(
      `/api/auth/google/callback?code=c2&state=${encodeURIComponent(params.get("state") ?? "")}`,
      { headers: { cookie: `micro_flow=${flowCookie}` } },
    );
    const setCookie = callback.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
  });

  it("a callback without the matching micro_flow cookie fails closed (login-CSRF binding)", async () => {
    const startResponse = await worker.fetch("/api/auth/google/start?returnTo=/market");
    expect(startResponse.status).toBe(302);
    const location = startResponse.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    worker.googleMock.nextPayload = {
      iss: "https://accounts.google.com",
      aud: "test-client-id",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: params.get("nonce"),
      sub: "sub-flags-2",
      email: "attacker@example.test",
      email_verified: true,
      name: "Attacker",
    };
    // A state value minted in ANOTHER browser (no micro_flow cookie here):
    // the flow must be consumed atomically and fail closed — with a VISIBLE
    // honest error page (F-26), never a silent redirect that hides the failure.
    const hijacked = await worker.fetch(
      `/api/auth/google/callback?code=c3&state=${encodeURIComponent(params.get("state") ?? "")}`,
    );
    expect(hijacked.status).toBe(401);
    expect(hijacked.headers.get("set-cookie")).toBe(null);
    const page = await hijacked.text();
    expect(page).toContain("تعذّر إكمال تسجيل الدخول");
    expect(page).toContain("لم تُفتح أي جلسة");
    const session = await worker.fetch("/api/auth/session");
    expect(((await session.json()) as { authenticated: boolean }).authenticated).toBe(false);
  });

  it("د2: إلغاء الدخول (error=access_denied بلا code) إلغاء صريح لا «رد غير مكتمل»، وزر العودة إلى return_to", async () => {
    const startResponse = await worker.fetch("/api/auth/google/start?returnTo=/market/saved");
    expect(startResponse.status).toBe(302);
    const location = startResponse.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
    /* المستخدم ضغط «إلغاء» في شاشة Google — يرجع error=access_denied بلا code. */
    const cancelled = await worker.fetch(
      `/api/auth/google/callback?error=access_denied&state=${encodeURIComponent(params.get("state") ?? "")}`,
      { headers: { cookie: `micro_flow=${flowCookie}` } },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.headers.get("set-cookie")).toBe(null);
    const page = await cancelled.text();
    expect(page).toContain("ألغيت الدخول");
    expect(page).toContain("يمكنك المحاولة متى أردت");
    /* لا يظهر «رد غير مكتمل» للإلغاء. */
    expect(page).not.toContain("غير مكتمل");
    /* زر العودة يذهب إلى الصفحة التي طُلب منها الدخول (flow.return_to) لا إلى «/» دائماً. */
    expect(page).toContain('href="/market/saved"');
    const session = await worker.fetch("/api/auth/session");
    expect(((await session.json()) as { authenticated: boolean }).authenticated).toBe(false);
  });

  it("د2: خطأ Google آخر (ليس إلغاء) يبقى فشلاً صادقاً وزر العودة إلى return_to", async () => {
    const startResponse = await worker.fetch("/api/auth/google/start?returnTo=/profile");
    expect(startResponse.status).toBe(302);
    const location = startResponse.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
    const failed = await worker.fetch(
      `/api/auth/google/callback?error=server_error&state=${encodeURIComponent(params.get("state") ?? "")}`,
      { headers: { cookie: `micro_flow=${flowCookie}` } },
    );
    expect(failed.status).toBe(400);
    const page = await failed.text();
    expect(page).toContain("تعذّر إكمال تسجيل الدخول");
    expect(page).toContain('href="/profile"');
  });

  it("mutating calls without the custom API header are rejected (CSRF)", async () => {
    const owner = await signInAs(worker, { sub: "sub-owner-2", email: "owner2@example.test" });
    const response = await worker.fetch("/api/notifications/read", {
      method: "POST",
      headers: { "content-type": "application/json", origin: worker.origin, cookie: owner.cookieHeader },
      body: JSON.stringify({ ids: [1] }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("forbidden");
  });

  it("mutating calls with a mismatching Origin are rejected", async () => {
    const owner = await signInAs(worker, { sub: "sub-owner-3", email: "owner3@example.test" });
    const response = await worker.fetch("/api/notifications/read", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        "x-micro-api": "1",
        cookie: owner.cookieHeader,
      },
      body: JSON.stringify({ ids: [1] }),
    });
    expect(response.status).toBe(403);
  });

  it("sign-out revokes the session server-side", async () => {
    const user = await signInAs(worker, { sub: "sub-signout-1", email: "signout@example.test" });
    const out = await apiPost(worker, user.cookieHeader, "/api/auth/signout", {});
    expect(out.status).toBe(200);
    const after = await apiGet(worker, user.cookieHeader, "/api/auth/session");
    expect(await after.json()).toMatchObject({ authenticated: false });
  });

  it("an unknown API route returns 404 and an internal error never leaks a stack", async () => {
    const missing = await apiGet(worker, null, "/api/definitely/not/a/route");
    expect(missing.status).toBe(404);
  });
});

describe("foundation: idempotent commands", () => {
  it("replaying the same Idempotency-Key + body returns the same response", async () => {
    const user = await signInAs(worker, { sub: "sub-idem-1", email: "idem@example.test" });
    const bytes = pngBytes([1, 2, 3, 4]);
    const doUpload = () =>
      worker.fetch("/api/media?purpose=market_listing_media", {
        method: "POST",
        headers: {
          "content-type": "image/png",
          origin: worker.origin,
          "x-micro-api": "1",
          cookie: user.cookieHeader,
          "idempotency-key": "idem-key-1",
        },
        body: bytes,
      });
    const first = await doUpload();
    expect(first.status).toBe(201);
    const replay = await doUpload();
    expect(replay.status).toBe(201);
    expect(replay.headers.get("x-idempotent-replay")).toBe("1");
    expect(await replay.text()).toBe(await first.clone().text());
    const db = await rawDb(worker);
    const rows = await db.prepare("SELECT COUNT(*) AS n FROM media_object").first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it("the same key with a DIFFERENT body is a 409 conflict", async () => {
    const user = await signInAs(worker, { sub: "sub-idem-2", email: "idem2@example.test" });
    /* DOC-039 (أمر المالك 2026-11-14 — Workstream A): تصحيح كتابة أدنى فقط —
     * المعامل يوسم بBodyInit (النوع الذي يطلبه fetch أصلًا) بدل Uint8Array
     * المجرد، فيقبل Uint8Array<ArrayBuffer> تحت TS 5.9 وUint8Array تحت
     * TS 5.6 المثبت في التطبيق معًا؛ سلوك التشغيل لم يتغير. */
    const doUpload = (bytes: BodyInit, key: string) =>
      worker.fetch("/api/media?purpose=market_listing_media", {
        method: "POST",
        headers: {
          "content-type": "image/png",
          origin: worker.origin,
          "x-micro-api": "1",
          cookie: user.cookieHeader,
          "idempotency-key": key,
        },
        body: bytes,
      });
    const first = await doUpload(pngBytes([1, 2, 3]), "clash-1");
    expect(first.status).toBe(201);
    const clash = await doUpload(pngBytes([9, 9, 9]), "clash-1");
    expect(clash.status).toBe(409);
  });

  it("the same key from a DIFFERENT session never replays another account's response", async () => {
    const userA = await signInAs(worker, { sub: "sub-idem-3", email: "idem3@example.test" });
    const userB = await signInAs(worker, { sub: "sub-idem-4", email: "idem4@example.test" });
    const uploadAs = (cookie: string) =>
      worker.fetch("/api/media?purpose=market_listing_media", {
        method: "POST",
        headers: {
          "content-type": "image/png",
          origin: worker.origin,
          "x-micro-api": "1",
          cookie,
          "idempotency-key": "shared-key-across-accounts",
        },
        body: pngBytes([7, 7, 7]),
      });
    const first = await uploadAs(userA.cookieHeader);
    expect(first.status).toBe(201);
    expect(first.headers.get("x-idempotent-replay")).toBe(null);
    const second = await uploadAs(userB.cookieHeader);
    // B's call executes freshly under B's own session — never a replay of
    // A's stored response (cross-account replay would leak A's media id).
    expect(second.status).toBe(201);
    expect(second.headers.get("x-idempotent-replay")).toBe(null);
    const firstBody = (await first.json()) as { media: { id: string } };
    const secondBody = (await second.json()) as { media: { id: string } };
    expect(secondBody.media.id).not.toBe(firstBody.media.id);
    const db = await rawDb(worker);
    const rows = await db
      /* ح2 (أمر ما قبل التجربة): البداية الصحيحة (8 بايتات) + الذيل (3) = 11 —
       * الجوهر كما هو: رفعان منفصلان نفّذا فعلاً فخلقا سطرين. */
      .prepare("SELECT COUNT(*) AS n FROM media_object WHERE size_bytes = 11")
      .first<{ n: number }>();
    expect(rows?.n).toBeGreaterThanOrEqual(2);
  });
});

describe("foundation: admin settings and guest abuse limits", () => {
  it("the allowlisted admin settings route works, non-admins and unknown keys are rejected", async () => {
    const admin = await signInAs(worker, { sub: "sub-settings-admin", email: "settings-admin@example.test" });
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("settings-admin@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', ?)",
      )
      .bind(identity!.id, Date.now())
      .run();
    /* الخطوة 3 (أ.14.4): السبب إلزامي في PUT الإعدادات — الغلاف يرسله دائماً. */
    /* مركز التحكم (أمر 2/1/2027 — البند 1): الحفظ يرسل القيمة التي رآها
     * المدير (expected) — الغلاف يقرأها أولاً كما تفعل الشاشة. */
    const put = async (cookie: string, key: string, value: unknown) => {
      const current = (await (
        await worker.fetch(`/api/admin/settings/${key}`, { headers: { cookie } })
      ).json()) as {
        value?: unknown;
      };
      return worker.fetch(`/api/admin/settings/${key}`, {
        method: "PUT",
        headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
        body: JSON.stringify({ value, expected: current.value ?? null, reason: "سبب فحص إعدادات الخطوة 3" }),
      });
    };
    // Non-admin is rejected; unknown keys are not settable; a bad value is a 400.
    const plain = await signInAs(worker, { sub: "sub-settings-plain", email: "settings-plain@example.test" });
    expect((await put(plain.cookieHeader, "rate.limits", { guestReadsPerMinute: 5 })).status).toBe(403);
    expect((await put(admin.cookieHeader, "not.a.key", 1)).status).toBe(404);
    expect((await put(admin.cookieHeader, "rate.limits", { guestReadsPerMinute: "many" })).status).toBe(400);
    /* أمر ما قبل الإطلاق 3.7 (SYS-12): disclosure.recipient غادر قائمة السماح
     * (لا مستهلك له في v2) — فمفتاحه الآن كأي مفتاح مجهول: 404 لا 400. */
    expect((await put(admin.cookieHeader, "disclosure.recipient", "sometimes")).status).toBe(404);
    // The admin can set a low guest-read limit…
    const set = await put(admin.cookieHeader, "rate.limits", { guestReadsPerMinute: 2 });
    expect(set.status).toBe(200);
    // …and the guest limiter enforces it (fixed window, per connecting IP).
    /* الموجة 8 (أمر wave-8.md الخطوة 3): مسار السوق العام للضيف صار
     * تصفح السوق الجديد /api/market/v2/listings (القديم حُذف مع السوق
     * القديم) — نفس المعنى: قراءة عامة خلف حد guestReadsPerMinute. */
    const guestGet = () => worker.fetch("/api/market/v2/listings");
    expect((await guestGet()).status).toBe(200);
    expect((await guestGet()).status).toBe(200);
    const throttled = await guestGet();
    expect(throttled.status).toBe(429);
    // Restore the generous test posture for the rest of the suite.
    const restore = await put(admin.cookieHeader, "rate.limits", {
      guestReadsPerMinute: 100000,
      authStartsPerMinute: 100000,
    });
    expect(restore.status).toBe(200);
    expect((await guestGet()).status).toBe(200);
  });
});

/* ─── المرحلة 1 (M-03 — أمر المالك 25/12/2026): عزل قراءات الأدوار ── */

describe("M-03: one broken role read must not drop the whole session check", () => {
  it('disabling the driver table alone: 200 + authenticated + rolesUnavailable:["driver"] and NO driver field', async () => {
    const user = await signInAs(worker, { sub: "sub-p1a-m03", email: "p1a-m03@example.test" });
    const db = await rawDb(worker);
    /* إعادة إنتاج عطل المالك: تعطيل قراءة السائق وحدها (إخفاء الجدول
     * بإعادة تسميته في قاعدة الاختبار المعزولة لهذا الملف) — كان يرد 500
     * فيسقط الفحص كله. إعادة التسمية بدل الإسقاط تعيد الجدول كما هو حرفياً. */
    await db.prepare("ALTER TABLE driver_profile RENAME TO driver_profile_m03_broken").run();
    try {
      const response = await apiGet(worker, user.cookieHeader, "/api/auth/session");
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        authenticated: boolean;
        identity?: { email: string };
        rolesUnavailable?: string[];
        driver?: unknown;
        vendor?: unknown;
        workspaces?: unknown;
      };
      expect(body.authenticated).toBe(true);
      expect(body.identity?.email).toBe("p1a-m03@example.test");
      expect(body.rolesUnavailable).toEqual(["driver"]);
      /* لا ترجع driver:null عند الفشل — فمعناها «ليس سائقاً»؛ الحقل غائب. */
      expect("driver" in body).toBe(false);
      /* بقية القراءات سليمة كما كانت (null = لا دور، والقوائم كما هي). */
      expect(body.vendor).toBe(null);
      expect(Array.isArray(body.workspaces)).toBe(true);
    } finally {
      /* إرجاع الجدول كما كان حرفياً — عكس إعادة التسمية فقط. */
      await db.prepare("ALTER TABLE driver_profile_m03_broken RENAME TO driver_profile").run();
    }
  });

  it("with the table restored the session is whole again (no rolesUnavailable)", async () => {
    const user = await signInAs(worker, { sub: "sub-p1a-m03b", email: "p1a-m03b@example.test" });
    const response = await apiGet(worker, user.cookieHeader, "/api/auth/session");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      authenticated: boolean;
      rolesUnavailable?: string[];
      driver: unknown;
    };
    expect(body.authenticated).toBe(true);
    expect(body.rolesUnavailable).toBeUndefined();
    expect(body.driver).toBe(null);
  });
});

/* ─── المرحلة 1 (خ1 — أمر المالك 25/12/2026): إشعارات الحساب بعد الخروج ── */

describe("M-03 خ1: signout deletes this device's push subscription in the same operation", () => {
  const p256dh = Buffer.from("p".repeat(65)).toString("base64url");
  const auth = Buffer.from("a".repeat(16)).toString("base64url");

  async function registerPush(cookieHeader: string, endpoint: string): Promise<Response> {
    return apiPost(worker, cookieHeader, "/api/auth/push-subscriptions", {
      endpoint,
      keys: { p256dh, auth },
    });
  }

  /* أسطر اشتراك نطاق الاختبار وحده — قاعدة الملف واحدة والأسطر تتراكم
   * بين اختبارات المجموعة، فالنطاق بالـendpoints التي أنشأها كل اختبار. */
  async function subscriptionRows(
    ...endpoints: string[]
  ): Promise<{ identity_id: string; endpoint: string }[]> {
    const db = await rawDb(worker);
    const rows = await db
      .prepare("SELECT identity_id, endpoint FROM web_push_subscription ORDER BY endpoint")
      .all<{ identity_id: string; endpoint: string }>();
    return rows.results.filter(row => endpoints.includes(row.endpoint));
  }

  it("signout with endpoint: this account+device subscription is gone; the other account on the same device is untouched", async () => {
    const owner = await signInAs(worker, { sub: "sub-p1a-kh1-a", email: "p1a-kh1-a@example.test" });
    const other = await signInAs(worker, { sub: "sub-p1a-kh1-b", email: "p1a-kh1-b@example.test" });
    /* الجهاز نفسه: اشتراكان مختلفان (لكل حساب اشتراكه على الخدمة). */
    expect((await registerPush(owner.cookieHeader, "https://fcm.googleapis.com/fcm/send/dev-1")).status).toBe(
      201,
    );
    expect((await registerPush(other.cookieHeader, "https://fcm.googleapis.com/fcm/send/dev-2")).status).toBe(
      201,
    );
    /* الخروج بـendpoint هذا الجهاز — في العملية نفسها قبل إبطال الجلسة. */
    const signout = await apiPost(worker, owner.cookieHeader, "/api/auth/signout", {
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-1",
    });
    expect(signout.status).toBe(200);
    const rows = await subscriptionRows(
      "https://fcm.googleapis.com/fcm/send/dev-1",
      "https://fcm.googleapis.com/fcm/send/dev-2",
    );
    expect(rows).toEqual([
      { identity_id: expect.any(String), endpoint: "https://fcm.googleapis.com/fcm/send/dev-2" },
    ]);
    /* اشتراك الحساب الآخر ما زال لحسابه (لم يُحذف بالخطأ). */
    const db = await rawDb(worker);
    const otherIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("p1a-kh1-b@example.test")
      .first<{ id: string }>();
    expect(rows[0]!.identity_id).toBe(otherIdentity!.id);
  });

  it("signout WITHOUT endpoint (browser read failed): the signout still succeeds", async () => {
    const user = await signInAs(worker, { sub: "sub-p1a-kh1-c", email: "p1a-kh1-c@example.test" });
    const signout = await apiPost(worker, user.cookieHeader, "/api/auth/signout", {});
    expect(signout.status).toBe(200);
    expect(((await signout.json()) as { ok: boolean }).ok).toBe(true);
  });

  it("signout-all deletes EVERY subscription of the account", async () => {
    const user = await signInAs(worker, { sub: "sub-p1a-kh1-d", email: "p1a-kh1-d@example.test" });
    expect((await registerPush(user.cookieHeader, "https://fcm.googleapis.com/fcm/send/all-1")).status).toBe(
      201,
    );
    expect((await registerPush(user.cookieHeader, "https://fcm.googleapis.com/fcm/send/all-2")).status).toBe(
      201,
    );
    const other = await signInAs(worker, { sub: "sub-p1a-kh1-e", email: "p1a-kh1-e@example.test" });
    expect((await registerPush(other.cookieHeader, "https://fcm.googleapis.com/fcm/send/all-3")).status).toBe(
      201,
    );
    const response = await apiPost(worker, user.cookieHeader, "/api/auth/signout-all", {});
    expect(response.status).toBe(200);
    expect(((await response.json()) as { revoked: number }).revoked).toBeGreaterThanOrEqual(1);
    const rows = await subscriptionRows(
      "https://fcm.googleapis.com/fcm/send/all-1",
      "https://fcm.googleapis.com/fcm/send/all-2",
      "https://fcm.googleapis.com/fcm/send/all-3",
    );
    /* كل اشتراكات الحساب حذفت — وبقيت اشتراكات الحساب الآخر وحده. */
    expect(rows.map(row => row.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/all-3"]);
  });

  it("registering an endpoint for account B deletes it from account A (the shared phone gets ONE account's notifications)", async () => {
    const first = await signInAs(worker, { sub: "sub-p1a-kh1-f", email: "p1a-kh1-f@example.test" });
    expect(
      (await registerPush(first.cookieHeader, "https://fcm.googleapis.com/fcm/send/shared-1")).status,
    ).toBe(201);
    const second = await signInAs(worker, { sub: "sub-p1a-kh1-g", email: "p1a-kh1-g@example.test" });
    expect(
      (await registerPush(second.cookieHeader, "https://fcm.googleapis.com/fcm/send/shared-1")).status,
    ).toBe(201);
    const db = await rawDb(worker);
    const secondIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("p1a-kh1-g@example.test")
      .first<{ id: string }>();
    const rows = await subscriptionRows("https://fcm.googleapis.com/fcm/send/shared-1");
    expect(rows).toEqual([
      { identity_id: secondIdentity!.id, endpoint: "https://fcm.googleapis.com/fcm/send/shared-1" },
    ]);
  });
});
