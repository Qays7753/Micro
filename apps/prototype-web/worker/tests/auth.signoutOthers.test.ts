/**
 * أمر دفعة السيرفر 30/12/2026 — س2: «أخرج الأجهزة الأخرى كلها» في السيرفر
 * (docs/system/orders/server-batch-2026-12-30.md). مسار جديد
 * POST /api/auth/signout-others بجسم {pushEndpoint?} بنفس حماية signout-all:
 * في معاملة واحدة يُبطل كل جلسات الحساب إلا الحالية، ويحذف اشتراكات
 * الإشعارات إلا عنوان هذا الهاتف إن أُرسل وكان لهذا الحساب، ويسجل سطر
 * تدقيق signout_other_devices. الجواب {ok, revoked}، ولا أجهزة أخرى =
 * revoked: 0 بلا خطأ، والكوكي الحالي لا يتغير.
 *
 * القبول: حساب بثلاث جلسات يبقى داخلاً من الحالية وحدها والأخريان 401؛
 * اشتراك هذا الهاتف باقٍ واشتراك غيره محذوف؛ حساب آخر لم يتأثر؛ الضغط
 * مرتين آمن. (قاعدة اختبار محلية فقط — لا اتصال بقاعدة الإنتاج.)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

/* مفاتيح اشتراك صحيحة الشكل (نفس أساس اختبار الجلسات القائم): p256dh بطول
 * 65 بايت وauth بطول 16 بايت — الخادم يرفض غير الصالح. */
const P256DH = Buffer.from("p".repeat(65)).toString("base64url");
const AUTH = Buffer.from("a".repeat(16)).toString("base64url");

async function registerPush(cookieHeader: string, endpoint: string): Promise<void> {
  const response = await apiPost(worker, cookieHeader, "/api/auth/push-subscriptions", {
    endpoint,
    keys: { p256dh: P256DH, auth: AUTH },
  });
  expect(response.status).toBe(201);
}

async function subscriptionEndpoints(email: string): Promise<string[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT s.endpoint AS endpoint FROM web_push_subscription s " +
        "JOIN network_identity i ON i.id = s.identity_id WHERE i.email = ? ORDER BY s.endpoint",
    )
    .bind(email)
    .all<{ endpoint: string }>();
  return rows.results.map(row => String(row.endpoint));
}

async function auditCount(email: string, action: string): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM network_audit_event e " +
        "JOIN network_identity i ON i.id = e.actor_identity_id WHERE i.email = ? AND e.action = ?",
    )
    .bind(email, action)
    .first<{ n: number }>();
  return Number(row!.n);
}

describe("س2 — «أخرج الأجهزة الأخرى كلها» (POST /api/auth/signout-others)", () => {
  it("حساب بثلاث جلسات: يبقى داخلاً من الحالية وحدها والأخريان ترجعان 401", async () => {
    const sub = `sb2-three-${suffix()}`;
    const email = `${sub}@example.com`;
    const first = await signInAs(worker, { sub, email });
    const second = await signInAs(worker, { sub, email });
    const third = await signInAs(worker, { sub, email });

    const response = await apiPost(worker, first.cookieHeader, "/api/auth/signout-others", {});
    expect(response.status).toBe(200);
    expect(((await response.json()) as { ok: boolean; revoked: number }).revoked).toBe(2);

    /* الحالية وحدها باقية. */
    expect((await apiGet(worker, first.cookieHeader, "/api/auth/sessions")).status).toBe(200);
    expect((await apiGet(worker, second.cookieHeader, "/api/auth/sessions")).status).toBe(401);
    expect((await apiGet(worker, third.cookieHeader, "/api/auth/sessions")).status).toBe(401);
  });

  it("اشتراك هذا الهاتف باقٍ واشتراك غيره محذوف، وحساب آخر لم يتأثر", async () => {
    const sub = `sb2-push-${suffix()}`;
    const email = `${sub}@example.com`;
    const mine = `https://fcm.googleapis.com/fcm/send/${sub}-mine`;
    const theirs = `https://fcm.googleapis.com/fcm/send/${sub}-theirs`;
    const current = await signInAs(worker, { sub, email });
    await registerPush(current.cookieHeader, mine);
    await registerPush(current.cookieHeader, theirs);

    const otherSub = `sb2-other-${suffix()}`;
    const otherEmail = `${otherSub}@example.com`;
    const other = await signInAs(worker, { sub: otherSub, email: otherEmail });
    const otherEndpoint = `https://fcm.googleapis.com/fcm/send/${otherSub}-keep`;
    await registerPush(other.cookieHeader, otherEndpoint);

    const response = await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {
      pushEndpoint: mine,
    });
    expect(response.status).toBe(200);
    expect(await subscriptionEndpoints(email)).toEqual([mine]);
    /* حساب آخر: جلساته واشتراكاته كما هما. */
    expect((await apiGet(worker, other.cookieHeader, "/api/auth/sessions")).status).toBe(200);
    expect(await subscriptionEndpoints(otherEmail)).toEqual([otherEndpoint]);
  });

  it("بلا عنوان: تُحذف اشتراكات الحساب كلها", async () => {
    const sub = `sb2-noend-${suffix()}`;
    const email = `${sub}@example.com`;
    const current = await signInAs(worker, { sub, email });
    await registerPush(current.cookieHeader, `https://fcm.googleapis.com/fcm/send/${sub}-a`);
    await registerPush(current.cookieHeader, `https://fcm.googleapis.com/fcm/send/${sub}-b`);

    const response = await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {});
    expect(response.status).toBe(200);
    expect(await subscriptionEndpoints(email)).toEqual([]);
  });

  it("لا أجهزة أخرى: revoked 0 بلا خطأ، والكوكي الحالي لا يتغير", async () => {
    const sub = `sb2-solo-${suffix()}`;
    const current = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const response = await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {});
    expect(response.status).toBe(200);
    expect(((await response.json()) as { ok: boolean; revoked: number }).revoked).toBe(0);
    /* الكوكي الحالي لا يتغير: لا set-cookie في الرد. */
    expect(response.headers.get("set-cookie")).toBeNull();
    expect((await apiGet(worker, current.cookieHeader, "/api/auth/sessions")).status).toBe(200);
  });

  it("الضغط مرتين آمن: الثانية revoked 0 وما زال داخلاً", async () => {
    const sub = `sb2-twice-${suffix()}`;
    const email = `${sub}@example.com`;
    const current = await signInAs(worker, { sub, email });
    await signInAs(worker, { sub, email });
    const first = await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {});
    expect(((await first.json()) as { revoked: number }).revoked).toBe(1);
    const second = await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {});
    expect(second.status).toBe(200);
    expect(((await second.json()) as { revoked: number }).revoked).toBe(0);
    expect((await apiGet(worker, current.cookieHeader, "/api/auth/sessions")).status).toBe(200);
  });

  it("سطر تدقيق signout_other_devices للفاعل نفسه", async () => {
    const sub = `sb2-audit-${suffix()}`;
    const email = `${sub}@example.com`;
    const current = await signInAs(worker, { sub, email });
    await signInAs(worker, { sub, email });
    const before = await auditCount(email, "signout_other_devices");
    await apiPost(worker, current.cookieHeader, "/api/auth/signout-others", {});
    expect(await auditCount(email, "signout_other_devices")).toBe(before + 1);
  });

  it("المجهول: 401", async () => {
    const response = await apiPost(worker, null, "/api/auth/signout-others", {});
    expect(response.status).toBe(401);
  });
});
