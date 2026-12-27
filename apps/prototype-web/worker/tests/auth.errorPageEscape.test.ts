/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 6): صفحة خطأ الدخول — قيمة
 * returnTo توضع في href بلا تهريب وisSafeInternalPath يسمح بعلامة
 * الاقتباس فيمكن لمسار فيه "> كسر الصفحة (خروج من الخاصية وحقن عناصر).
 * الإثبات: مسار فيه "> لا يكسر الصفحة (يظهر مهرباً داخل href) وسبب
 * الإيقاف الإداري (نص من الإدارة داخل reason) يهرَّب هو الآخر.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row?.id ?? "");
}

describe("مراجعة PR #479 — الخطأ 6: تهريب نصوص صفحة خطأ الدخول", () => {
  it('مسار فيه "> لا يكسر الصفحة — يظهر مهرباً داخل href', async () => {
    const start = await worker.fetch(
      `/api/auth/google/start?returnTo=${encodeURIComponent('/p">onmouseover="x')}`,
    );
    expect(start.status).toBe(302);
    const location = start.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
    expect(flowCookie).toBeDefined();
    const cancelled = await worker.fetch(
      `/api/auth/google/callback?error=access_denied&state=${encodeURIComponent(params.get("state") ?? "")}`,
      { headers: { cookie: `micro_flow=${flowCookie}` } },
    );
    expect(cancelled.status).toBe(200);
    const page = await cancelled.text();
    /* المسار كله داخل قيمة href — العلامتان المهرَّبتان تمنعان الخروج من
     * الخاصة؛ لا يظهر النص الخام فيظهر كسراً للسمة. */
    expect(page).toContain('href="/p&quot;&gt;onmouseover=&quot;x"');
    expect(page).not.toContain('href="/p">');
  });

  it("سبب الإيقاف الإداري يهرَّب هو الآخر — لا حقن خام في الصفحة", async () => {
    const email = "r479-suspend@example.test";
    const owner = await signInAs(worker, { sub: "r479-suspend", email });
    void owner;
    const db = await rawDb(worker);
    const identityId = await identityIdOf(email);
    await db
      .prepare(
        "INSERT INTO identity_suspension (id, identity_id, reason, suspended_by, suspended_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind("sus_r479", identityId, `انتهاك <script>س" & 'كتابة'`, identityId, 1)
      .run();

    /* دخول جديد بنفس sub — الهوية موقوفة فيرفض الدخول بصفحة السبب. */
    const start = await worker.fetch(`/api/auth/google/start?returnTo=/profile`);
    expect(start.status).toBe(302);
    const location = start.headers.get("location") ?? "";
    const params = new URL(location).searchParams;
    const state = params.get("state");
    const nonce = params.get("nonce");
    worker.googleMock.nextPayload = {
      iss: "https://accounts.google.com",
      aud: "test-client-id",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce,
      sub: "r479-suspend",
      email,
      email_verified: true,
      name: "موقوف للمراجعة",
      picture: null,
    };
    const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
    const suspended = await worker.fetch(
      `/api/auth/google/callback?code=test-code&state=${encodeURIComponent(state ?? "")}`,
      { headers: { cookie: `micro_flow=${flowCookie}` } },
    );
    expect(suspended.status).toBe(403);
    const page = await suspended.text();
    expect(page).toContain("حسابك موقوف حاليًا بقرار إداري");
    /* السبب الخام هرِّب كله — لا <script> خام ولا اقتباس خام. */
    expect(page).toContain("&lt;script&gt;");
    expect(page).toContain("س&quot; &amp; &#39;كتابة&#39;");
    expect(page).not.toContain("<script>");
    expect(page).not.toContain('س" &');
  });
});
