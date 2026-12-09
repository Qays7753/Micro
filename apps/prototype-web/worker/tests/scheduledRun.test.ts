/**
 * المهمة 3 (10/12/2026) — باب التشغيل الداخلي للمهمة المجدولة:
 * POST /api/internal/delivery-v2/scheduled/run
 *
 *  - بلا رأس → 401 (رفض بلا سر).
 *  - برأس خاطئ → 403 (رفض بقيمة غير صحيحة).
 *  - بالسر الصحيح → 200 ويشغّل نفس runDeliveryScheduledTick.
 *  - النبض idempotent: التشغيل الثاني لا يكرر أي أثر (لا تنقية ثانية ولا
 *    إشعارات ولا انتقالات) — والعداد يبقى كما هو.
 *  - بلا جلسة: الطلب لا يحمل أي cookie.
 *
 * فوق PostgreSQL حقيقية (harness). لا قيمة سرية حقيقية: القيمة هنا ثابت
 * اختبار صريح ولا علاقة له بأي بيئة.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { checkScheduledToken } from "../api/scheduledRun.ts";

const TOKEN = "unit-test-scheduled-token-not-a-real-secret";
const PATH = "/api/internal/delivery-v2/scheduled/run";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
});

afterAll(async () => {
  await worker.close();
});

function postHeaders(headers: Record<string, string>): Record<string, string> {
  return { "x-micro-api": "1", ...headers };
}

describe("المهمة 3 — باب التشغيل الداخلي المحمي بالرأس", () => {
  it("قرار الرأس النقي: بلا سر في البيئة، بلا رأس، برأس خاطئ، وبالرأس الصحيح", () => {
    expect(checkScheduledToken({}, TOKEN)).toBe("not_configured");
    expect(checkScheduledToken({ SCHEDULED_RUN_TOKEN: "" }, TOKEN)).toBe("not_configured");
    expect(checkScheduledToken({ SCHEDULED_RUN_TOKEN: TOKEN }, null)).toBe("missing");
    expect(checkScheduledToken({ SCHEDULED_RUN_TOKEN: TOKEN }, "")).toBe("missing");
    expect(checkScheduledToken({ SCHEDULED_RUN_TOKEN: TOKEN }, "wrong-token")).toBe("invalid");
    expect(checkScheduledToken({ SCHEDULED_RUN_TOKEN: TOKEN }, TOKEN)).toBe("ok");
  });

  it("رفض بلا رأس: 401 unauthorized مع سبب صريح — بلا جلسة ولا قيمة متوقعة في الرد", async () => {
    const response = await worker.fetch(PATH, { method: "POST", headers: postHeaders({}) });
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string; details?: { reason?: string } } };
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.details?.reason).toBe("missing_scheduled_token");
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("رفض برأس خاطئ: 403 forbidden — ولا كشف لأي جزء من القيمة المتوقعة", async () => {
    const response = await worker.fetch(PATH, {
      method: "POST",
      headers: postHeaders({ "x-scheduled-token": "definitely-wrong" }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string; details?: { reason?: string } } };
    expect(body.error.code).toBe("forbidden");
    expect(body.error.details?.reason).toBe("invalid_scheduled_token");
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("قبول بالسر: 200 يشغّل نفس النبضة، والنبض الثاني لا يكرر أي أثر", async () => {
    const db = await rawDb(worker);
    const user = await signInAs(worker, { sub: "scheduled-run-owner", email: "scheduled-run@example.test" });
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(user.identityEmail)
      .first<{ id: string }>();
    if (identity === null) throw new Error("scheduled-run test identity missing");
    const identityId = identity.id;
    const now = Date.now();
    // إشعار أقدم من أفق الاحتفاظ (30 يومًا) — يُنقّى في النبضة الأولى فقط.
    await db
      .prepare(
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(identityId, "dv2_o_no_reply_reminder", "/", "{}", now - 40 * 24 * 60 * 60 * 1000)
      .run();

    const first = await worker.fetch(PATH, {
      method: "POST",
      headers: postHeaders({ "x-scheduled-token": TOKEN }),
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      ok: boolean;
      summary: { notificationsPurged: number; transitionsApplied: number; notificationsSent: number };
    };
    expect(firstBody.ok).toBe(true);
    expect(firstBody.summary.notificationsPurged).toBe(1);
    expect(firstBody.summary.transitionsApplied).toBe(0);
    expect(firstBody.summary.notificationsSent).toBe(0);

    const second = await worker.fetch(PATH, {
      method: "POST",
      headers: postHeaders({ "x-scheduled-token": TOKEN }),
    });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as {
      ok: boolean;
      summary: { notificationsPurged: number; transitionsApplied: number; notificationsSent: number };
    };
    expect(secondBody.ok).toBe(true);
    // لا تكرار: لا تنقية ثانية ولا إشعارات ولا انتقالات.
    expect(secondBody.summary.notificationsPurged).toBe(0);
    expect(secondBody.summary.transitionsApplied).toBe(0);
    expect(secondBody.summary.notificationsSent).toBe(0);

    const remaining = await db
      .prepare("SELECT COUNT(*)::int AS count FROM network_notification WHERE identity_id = ?")
      .bind(identityId)
      .first<{ count: number }>();
    expect(remaining?.count).toBe(0);
    // لم تُنشأ أي جلسة لهذا الباب: لا cookie في أي رد.
    expect(first.headers.get("set-cookie")).toBeNull();
    expect(second.headers.get("set-cookie")).toBeNull();
  });
});
