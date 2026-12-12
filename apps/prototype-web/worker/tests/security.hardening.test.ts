/**
 * Post-Group 6 security hardening batch (owner order bd242b3e — WS-251/DOC-041):
 * focused tests directly exercising the risky behavior of each closed finding:
 *  - AUTHZ-01: an admin who is NOT a party can never accept/reject an
 *    agreement change (parties only — the administrative decision is a
 *    separate path);
 *  - AUTHZ-02: the admin reviewer is refused on their own driver
 *    profile/evidence/vehicle records (separation of duties);
 *  - AUTH-03: a returnTo containing a backslash never passes as internal;
 *  - SRV-02: an oversized declared body is refused BEFORE it is read;
 *  - SRV-06: rate keys never contain the raw IP (hashed) and expired windows
 *    are cleaned (bounded retention);
 *  - API-01: the public quantity-check path is rate-limited (429 over limit);
 *  - WEB-01: responses carry frame-ancestors 'none' (CSP) + X-Frame-Options.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";
import { readJsonBody } from "../router.ts";

let worker: WorkerInstance;
let adminCookie: string;
let adminDriverRefs: { cookie: string; driverProfileId: string };

async function grantAdmin(email: string): Promise<void> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1) ON CONFLICT(identity_id, role) DO UPDATE SET status='active'",
    )
    .bind(identity!.id)
    .run();
}

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "sec-admin", email: "sec-admin@example.test" })).cookieHeader;
  await grantAdmin("sec-admin@example.test");
  /* أ.2.1 (لوحة الإدارة — D-008): الحارس الموحد أغلق مسار API لتقديم
   * حساب الإدارة كسائق (403 admin_account_no_business) — فالحالة متعددة
   * القبعات، هدف فصل الواجبات أدناه، تُبذر مباشرة في القاعدة كما كان
   * التعليق يوثق («seeded here directly»)، لا عبر المسار الحي. */
  const db = await rawDb(worker);
  const adminIdentity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("sec-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO driver_profile (id, identity_id, work_copy_json, status, created_at, updated_at) VALUES ('dp_sec_admin_hat', ?, '{}', 'submitted', 1, 1)",
    )
    .bind(adminIdentity!.id)
    .run();
  /* والسائق الحقيقي (غير الإداري) يُبنى عبر المسار الطبيعي لدليل العموم. */
  adminDriverRefs = await createApprovedDriver(
    { worker, adminCookie },
    "sec-driver0@example.test",
    "sec-driver0",
  );
});

afterAll(async () => {
  await worker.close();
});

describe("AUTHZ-02 — the admin never reviews their own driver records", () => {
  it("refuses the admin's own driver profile review (self_review_forbidden) and the record stays submitted", async () => {
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE driver_profile SET status = 'submitted' WHERE id = ?")
      .bind("dp_sec_admin_hat")
      .run();
    /* 4ب (08/12/2026): قرار التقديم v2 واحد (القبول بوثائقه داخل جسمه —
     * كان مسارا مراجعة driver/evidence/vehicle الثلاثة v1 المحذوفة)؛ حرس
     * فصل الواجبات داخل acceptApplication/rejectApplication نفسهما. */
    const review = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/dp_sec_admin_hat/accept`,
      { evidence: [] },
    );
    expect(review.status).toBe(403);
    expect(((await review.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    const after = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind("dp_sec_admin_hat")
      .first<{ status: string }>();
    expect(after?.status).toBe("submitted");
  });

  it("refuses the admin's own application decision on the reject path the same way (documents ride both)", async () => {
    const db = await rawDb(worker);
    const rejectReview = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/dp_sec_admin_hat/reject`,
      { reason: "رفض ذاتي" },
    );
    expect(rejectReview.status).toBe(403);
    expect(((await rejectReview.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    const after = await db
      .prepare("SELECT status FROM driver_profile WHERE id = ?")
      .bind("dp_sec_admin_hat")
      .first<{ status: string }>();
    expect(after?.status).toBe("submitted");
  });
});

describe("AUTHZ-01 — agreement changes are decided by the PARTIES only", () => {
  it("refuses an admin non-party decision on a pending proposal (agreement_parties_only)", async () => {
    const driver = await createApprovedDriver(
      { worker, adminCookie },
      "sec-driver@example.test",
      "sec-driver-sub",
    );
    const owner = await signInAs(worker, { sub: "sec-owner", email: "sec-owner@example.test" });
    const ownerWorkspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع قرار الاتفاق");
    const requestId = await setupExecutionPair(
      worker,
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
      ownerWorkspaceId,
    );
    // The owner (a party) proposes a fare change.
    /* 4ب (08/12/2026): اقتراح G-08 على دفتر v2 (كان مسارا v1 المحذوفين
     * change/decide)؛ الرد من الطرف المقابل حصراً — غير الطرف يرى 403
     * not_the_responder. */
    const proposal = await apiPost(
      worker,
      owner.cookieHeader,
      `/api/delivery-v2/bookings/${requestId}/proposal`,
      {
        fareMinor: "400",
      },
    );
    expect(proposal.status).toBe(200);

    // The ADMIN (not a party) can never answer it — the honest 403.
    const adminDecision = await apiPost(
      worker,
      adminCookie,
      `/api/delivery-v2/bookings/${requestId}/proposal-answer`,
      { decision: "accept" },
    );
    expect(adminDecision.status).toBe(403);
    expect(((await adminDecision.json()) as { error: { code: string } }).error.code).toBe("forbidden");

    // The driver (the other party) decides it fine.
    const driverDecision = await apiPost(
      worker,
      driver.cookie,
      `/api/delivery-v2/bookings/${requestId}/proposal-answer`,
      { decision: "accept" },
    );
    expect(driverDecision.status).toBe(200);
  });
});

describe("AUTH-03 — backslash returnTo is never an internal path", () => {
  it("falls back to / when returnTo carries a backslash trick", async () => {
    const start = await worker.fetch(
      "/api/auth/google/start?returnTo=" + encodeURIComponent("/\\evil.example.test/x"),
    );
    expect(start.status).toBe(302);
    // The stored destination of the opened flow is the sanitized "/" — the
    // unsafe path never survives to any redirect (AUTH-03).
    const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
    const db = await rawDb(worker);
    const flow = await db
      .prepare("SELECT return_to FROM oauth_flow ORDER BY created_at DESC LIMIT 1")
      .first<{ return_to: string }>();
    expect(flow?.return_to).toBe("/");
  });

  it("keeps a genuinely internal path", async () => {
    const start = await worker.fetch("/api/auth/google/start?returnTo=%2Fmarket");
    expect(start.status).toBe(302);
    const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
  });
});

describe("SRV-02 — declared body size is refused before reading", () => {
  it("refuses an oversized declared body BEFORE reading it (unit — the transport forbids a lying header)", async () => {
    // A real transport recomputes content-length from the body, so the precheck
    // is exercised directly with a request whose DECLARED length lies — exactly
    // the early-refusal behavior SRV-02 adds before any streaming begins.
    const oversized = {
      headers: new Headers({
        "content-type": "application/json",
        "content-length": String(300 * 1024),
      }),
      body: new ReadableStream({
        pull() {
          throw new Error("the body must never be read when the declared length is over the cap");
        },
      }),
    } as unknown as Request;
    await expect(readJsonBody(oversized)).rejects.toMatchObject({
      status: 400,
      details: { reason: "body_too_large" },
    });
    // An honest small body still parses normally.
    const honest = new Request("http://mf.local/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ok: true }),
    });
    await expect(readJsonBody(honest)).resolves.toEqual({ ok: true });
  });
});

describe("SRV-06 — rate keys hold no raw IP and expired windows are cleaned", () => {
  it("stores hashed keys only (no raw address) in rate_counter", async () => {
    const guest = await apiGet(worker, null, "/api/market/listings");
    expect(guest.status).toBe(200);
    const db = await rawDb(worker);
    const rows = (await db.prepare("SELECT bucket FROM rate_counter").all<{ bucket: string }>()).results;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.bucket).not.toContain("127.0.0.1");
      expect(row.bucket).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    }
  });

  it("cleans windows older than the retention horizon", { timeout: 30_000 }, async () => {
    const db = await rawDb(worker);
    await db
      .prepare("INSERT INTO rate_counter (bucket, window_start, count) VALUES ('sec-stale:test', 1, 5)")
      .run();
    /* M1b (05/12/2026): التنظيف الفرصي احتمالي (2% لكل طلب إلزامي —
     * SRV-06)؛ عدد الطلبات الثابت (200) ترك احتمال ~1.8% ألا يُطلق التنظيف
     * أصلًا، ومهلته القصيرة 5 ثوان اندلعت فعلاً على CI (المحاولة الثانية من
     * run 46590222381 — 01/12/2026: «Test timed out in 5000ms» في هذا
     * الاختبار نفسه). الحسم: استمر بالطلبات الإلزامية حتى إزالة النافذة
     * المتقاعدة — مرتبَطة بألف طلب (احتمال البقاء ~1.7e-9) وبمهلة صريحة
     * 30 ثانية — فيصير الاختبار حتميّاً على أي مشغّل مهما بطُؤ، والادعاء
     * نفسه: حركة الإلزام الكافية تجرف النوافذ المتقاعدة. */
    const staleCount = async (): Promise<number> =>
      Number(
        (
          await db
            .prepare("SELECT COUNT(*) AS n FROM rate_counter WHERE bucket = 'sec-stale:test'")
            .first<{ n: number }>()
        )?.n ?? 0,
      );
    for (let i = 0; i < 1_000 && (await staleCount()) > 0; i += 1) {
      await apiGet(worker, null, "/api/market/listings");
    }
    expect(await staleCount()).toBe(0);
  });
});

describe("API-01 — the public quantity-check path is rate-limited", () => {
  it("refuses with 429 after the per-minute engineering limit", async () => {
    /* M1b (05/12/2026): الحد 60/دقيقة بنافذة ثابتة تتصرّف عند كل دقيقة
     * جديدة، فعلى مشغّل CI بطيء تتوزع الطلبات على دقيقتين ولا تبلغ 60 في
     * نافذة واحدة فيبقى الرفض false (موثق في AUDIT-REPORT.md §18.5 —
     * رشّة قائمة في main نفسها؛ أصلها إيداع 7d737e44، ونجاحها في run
     * 1188/1190 محض حظ زمني). الحسم الحرفي الموثق هناك (نمط
     * auth.session.test.ts:277-291): زرع حد أدنى للمسار الإداري قبل
     * الحلقة — PUT /api/admin/settings/rate.limits بقيمة
     * {"quantityChecksPerMinute": 5} — ثم استرجاع الوضع السخي بعدها،
     * فيصبح الرفض حتميّاً في أي نافذة وعلى أي مشغّل بلا مساس بالادعاء
     * (الحد نفسه إشارة هندسية قابلة للضبط، EX-O16). */
    const putRateLimits = async (value: Record<string, number>): Promise<Response> =>
      worker.fetch("/api/admin/settings/rate.limits", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: worker.origin,
          "x-micro-api": "1",
          cookie: adminCookie,
        },
        body: JSON.stringify({ value, reason: "سبب فحص حدود الخطوة 3" }),
      });
    const planted = await putRateLimits({ quantityChecksPerMinute: 5 });
    expect(planted.status).toBe(200);
    let refused = false;
    for (let i = 0; i < 70 && !refused; i += 1) {
      const response = await apiPost(worker, null, "/api/market/quantity-check", {
        minQuantityMilli: "1000",
        stepMilli: "500",
        requestedMilli: "2000",
      });
      if (response.status === 429) {
        refused = true;
        expect(((await response.json()) as { error: { code: string } }).error.code).toBe("too_many_requests");
      } else {
        expect(response.status).toBe(200);
      }
    }
    expect(refused).toBe(true);
    // Restore the generous harness posture for the rest of the suite.
    const restored = await putRateLimits({
      submissionsPerDay: 1000,
      imagesPerDay: 1000,
      reportsPerDay: 1000,
      guestReadsPerMinute: 100_000,
      authStartsPerMinute: 100_000,
      quantityChecksPerMinute: 100_000,
    });
    expect(restored.status).toBe(200);
  });
});

describe("PUBLIC-DRIVER-PROFILE — the public page is an allowlist; the phone never leaks", () => {
  it("the guest entry returns ONLY the allowlisted fields (no phone for a guest)", async () => {
    /* 4ب (08/12/2026): ملف السائق العام v2 للضيف عبر رابطه الثابت
     * /d/{driverNo} (كان /api/delivery/drivers/:id v1) — القائمة المسموحة
     * بلا هاتف للضيف مطلقاً (الكشف للمصادق فقط — قاعدة السطر 18 أعلاه). */
    const db = await rawDb(worker);
    const driverNoRow = await db
      .prepare("SELECT driver_no FROM driver_profile WHERE id = ?")
      .bind(adminDriverRefs.driverProfileId)
      .first<{ driver_no: number }>();
    const response = await apiGet(worker, null, `/api/delivery-v2/directory/entry/${driverNoRow!.driver_no}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      profile: Record<string, unknown>;
    };
    expect(body.profile.displayName).toBeDefined();
    expect(body.profile.servingGovernorates).toBeDefined();
    expect(body.profile.phone).toBeNull();
  });

  it("the directory entries carry no contact fields either", async () => {
    /* 4ب: دليل v2 العام — بطاقاته بلا أي حقول اتصال (كان /api/delivery/drivers). */
    const response = await apiGet(worker, null, "/api/delivery-v2/directory");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { levels: { drivers: Record<string, unknown>[] }[] };
    const drivers = body.levels.flatMap(level => level.drivers);
    expect(drivers.length).toBeGreaterThan(0);
    for (const entry of drivers) {
      expect(entry.phone).toBeUndefined();
      expect(entry.terms).toBeUndefined();
    }
  });
});

describe("WEB-01 — frame protections on every response class", () => {
  it("API responses carry X-Frame-Options: DENY", async () => {
    const response = await apiGet(worker, null, "/api/health");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("the sign-in error page CSP includes frame-ancestors 'none'", async () => {
    const response = await worker.fetch("/api/auth/google/callback?code=x&state=y");
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});
