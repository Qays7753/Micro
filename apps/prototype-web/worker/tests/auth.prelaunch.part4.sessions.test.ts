/**
 * أمر ما قبل الإطلاق — الجزء 4.6 (الجلسات والأمان الشخصي — SYS-22، 23،
 * 82، 81، 27). ما يُختبر بالمسارات نفسها:
 *  - **سحب جلسة جهاز واحد (SYS-22):** DELETE /api/auth/sessions/:id لجلسة
 *    أخرى للمستخدم نفسه → تنطفئ هي وتبقى الحالية؛ وسحب الحالية يخلي
 *    الكوكي؛ ومعرّف جلسة غيرك أو الملغاة → 404 واحدة لا تكشف شيئًا.
 *  - **وصف الجهاز (SYS-82):** الدخول بUser-Agent حقيقي يخزّن وصفًا مختصرًا
 *    «متصفح · نظام» يظهر في قائمة الأجهزة — بلا IP ولا UA خام.
 *  - **جهاز جديد (SYS-23):** أول دخول بجهاز وصفه لم يسبق → إشعار داخل
 *    التطبيق security_new_device_signin وسجل أمني بنوع new_device؛ وإعادة
 *    الدخول بالجهاز نفسه لا تكرر الإشعار؛ والدخول بجهاز مختلف يضيفه.
 *  - **السجل الأمني:** GET /api/auth/security-log يعيد الأحداث الشخصية
 *    بأحقول آمنة (نوع مشتق، وقت، وصف جهاز) بلا بريد ولا IP.
 *  - **تنظيف الجلسات (SYS-81):** sweepDeadSessions يمسح الميت الأقدم من
 *    90 يومًا (منتهية وملغاة) ويبقي الحديثة والحية.
 *  - **قائمة المختبِرين بالهوية (SYS-27):** البريد المُدرج يمنح هوية تحمله
 *    فعلاً، لا هوية أخرى صادف مرور بريدها في المعامل.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { sweepDeadSessions } from "../application/account/sessionCleanup.ts";
import { deliveryV2Access } from "../application/delivery/settings.ts";
import { putSetting, type Db } from "../db/db.ts";
import { sha256Hex } from "../crypto.ts";

const CHROME_WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const FIREFOX_LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0";
const DAY = 24 * 60 * 60 * 1000;

let worker: WorkerInstance;
let db: Db;

/** دخول OIDC كامل بUser-Agent مخصص (نفس تدفق harness.signInAs مع ترويسة). */
async function signInAsWithUa(sub: string, email: string, userAgent: string | null): Promise<string> {
  const start = await worker.fetch(`/api/auth/google/start?returnTo=/`);
  const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
  const params = new URL(start.headers.get("location") ?? "").searchParams;
  const state = params.get("state");
  const nonce = params.get("nonce");
  if (!flowCookie || !state || !nonce) throw new Error("sign-in start failed");
  worker.googleMock.nextPayload = {
    iss: "https://accounts.google.com",
    aud: "test-client-id",
    exp: Math.floor(Date.now() / 1000) + 3600,
    nonce,
    sub,
    email,
    email_verified: true,
    name: email,
    picture: null,
  };
  const callback = await worker.fetch(
    `/api/auth/google/callback?code=test-code&state=${encodeURIComponent(state)}`,
    {
      headers: {
        cookie: `micro_flow=${flowCookie}`,
        ...(userAgent === null ? {} : { "user-agent": userAgent }),
      },
    },
  );
  if (callback.status !== 302) throw new Error(`callback failed: ${callback.status}`);
  const token = /micro_session=([^;]+)/.exec(callback.headers.get("set-cookie") ?? "")?.[1];
  if (!token) throw new Error("callback did not set the session cookie");
  return `micro_session=${token}`;
}

async function identityIdOf(email: string): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null) throw new Error(`identity ${email} missing`);
  return row.id;
}

beforeAll(async () => {
  worker = await startWorker();
  db = await rawDb(worker);
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 4.6 — سحب جلسة جهاز واحد (SYS-22)", () => {
  it("سحب جلسة الجهاز الآخر يطفئها وحدها؛ وسحب الحالية يخلي الكوكي؛ وغيرك و الملغاة 404", async () => {
    const current = await signInAs(worker, { sub: "pl46-revoke", email: "pl46-revoke@example.test" });
    const other = await signInAs(worker, { sub: "pl46-revoke", email: "pl46-revoke@example.test" });
    const list = (await (await apiGet(worker, current.cookieHeader, "/api/auth/sessions")).json()) as {
      sessions: { id: string; current: boolean }[];
    };
    expect(list.sessions).toHaveLength(2);
    const otherId = list.sessions.find(s => !s.current)!.id;
    const currentId = list.sessions.find(s => s.current)!.id;

    /* سحب جلسة الجهاز الآخر: تنطفئ هي وتبقى الحالية حية. */
    const revokeOther = await worker.fetch(`/api/auth/sessions/${encodeURIComponent(otherId)}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: current.cookieHeader },
    });
    expect(revokeOther.status).toBe(200);
    const otherAfter = await apiGet(worker, other.cookieHeader, "/api/auth/session");
    expect(((await otherAfter.json()) as { authenticated: boolean }).authenticated).toBe(false);
    const currentAfter = await apiGet(worker, current.cookieHeader, "/api/auth/session");
    expect(((await currentAfter.json()) as { authenticated: boolean }).authenticated).toBe(true);

    /* الملغاة سابقًا → 404 واحدة صادقة. */
    const revokeAgain = await worker.fetch(`/api/auth/sessions/${encodeURIComponent(otherId)}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: current.cookieHeader },
    });
    expect(revokeAgain.status).toBe(404);

    /* جلسة غيرك لا تُبطَل أبدًا — 404 ولا أثر عنده. */
    const stranger = await signInAs(worker, { sub: "pl46-stranger", email: "pl46-stranger@example.test" });
    const strangerList = (await (
      await apiGet(worker, stranger.cookieHeader, "/api/auth/sessions")
    ).json()) as { sessions: { id: string }[] };
    const strangerId = strangerList.sessions[0]!.id;
    const revokeStranger = await worker.fetch(`/api/auth/sessions/${encodeURIComponent(strangerId)}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: current.cookieHeader },
    });
    expect(revokeStranger.status).toBe(404);
    const strangerAlive = await apiGet(worker, stranger.cookieHeader, "/api/auth/session");
    expect(((await strangerAlive.json()) as { authenticated: boolean }).authenticated).toBe(true);

    /* سحب الجلسة الحالية يخلي كوكي هذا الجهاز (خروج هذا الجهاز). */
    const revokeCurrent = await worker.fetch(`/api/auth/sessions/${encodeURIComponent(currentId)}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: current.cookieHeader },
    });
    expect(revokeCurrent.status).toBe(200);
    expect(((await revokeCurrent.json()) as { current: boolean }).current).toBe(true);
    expect(revokeCurrent.headers.get("set-cookie")).toContain("micro_session=");
    const currentDead = await apiGet(worker, current.cookieHeader, "/api/auth/session");
    expect(((await currentDead.json()) as { authenticated: boolean }).authenticated).toBe(false);
    /* وسطر التدقيق يوثق كل سحب. */
    const auditRows = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'session_revoked' AND actor_identity_id = ?",
      )
      .bind(await identityIdOf("pl46-revoke@example.test"))
      .first<{ n: number }>();
    expect(Number(auditRows!.n)).toBe(2);
  });
});

describe("أمر ما قبل الإطلاق 4.6 — وصف الجهاز وجهاز جديد والسجل الأمني (SYS-82/23)", () => {
  it("الوصف المختصر يظهر في القائمة، والجهاز الجديد يُشعَر مرة لكل جهاز، والسجل الأمني حقول آمنة", async () => {
    /* أول دخول بChrome/Windows — جهاز جديد بطبيعته. */
    const chromeCookie = await signInAsWithUa("pl46-device", "pl46-device@example.test", CHROME_WINDOWS_UA);
    const list = (await (await apiGet(worker, chromeCookie, "/api/auth/sessions")).json()) as {
      sessions: { device: string | null; current: boolean }[];
    };
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]!.device).toBe("Chrome · Windows");

    /* إشعار داخل التطبيق «دخول من جهاز جديد» — نوع الأمان الجديد. */
    const notifications = (await (await apiGet(worker, chromeCookie, "/api/notifications")).json()) as {
      notifications: { type: string; payload: { device?: string } | null }[];
    };
    const newDeviceNotes = notifications.notifications.filter(n => n.type === "security_new_device_signin");
    expect(newDeviceNotes).toHaveLength(1);
    expect(newDeviceNotes[0]!.payload?.device).toBe("Chrome · Windows");

    /* إعادة الدخول بالجهاز نفسه: لا إشعار جديد (الجهاز معروف). */
    const chromeAgain = await signInAsWithUa("pl46-device", "pl46-device@example.test", CHROME_WINDOWS_UA);
    const notificationsAgain = (await (await apiGet(worker, chromeAgain, "/api/notifications")).json()) as {
      notifications: { type: string }[];
    };
    expect(
      notificationsAgain.notifications.filter(n => n.type === "security_new_device_signin"),
    ).toHaveLength(1);

    /* جهاز مختلف (Firefox/Linux) — إشعار ثانٍ ووصف ثانٍ في القائمة. */
    const firefoxCookie = await signInAsWithUa("pl46-device", "pl46-device@example.test", FIREFOX_LINUX_UA);
    const listBoth = (await (await apiGet(worker, firefoxCookie, "/api/auth/sessions")).json()) as {
      sessions: { device: string | null; current: boolean }[];
    };
    expect(listBoth.sessions).toHaveLength(3); /* الدخول الثلاثة كلها جلسات حية */
    expect(listBoth.sessions.filter(s => s.current)[0]!.device).toBe("Firefox · Linux");
    const notificationsThird = (await (await apiGet(worker, firefoxCookie, "/api/notifications")).json()) as {
      notifications: { type: string }[];
    };
    expect(
      notificationsThird.notifications.filter(n => n.type === "security_new_device_signin"),
    ).toHaveLength(2);

    /* السجل الأمني: الأحدث أولًا بأنواع مشتقة وحقول آمنة (لا بريد ولا IP). */
    const log = await apiGet(worker, firefoxCookie, "/api/auth/security-log");
    expect(log.status).toBe(200);
    const logBody = (await log.json()) as { events: { kind: string; at: number; device: string | null }[] };
    expect(logBody.events.length).toBeGreaterThanOrEqual(3);
    expect(logBody.events[0]!.kind).toBe("new_device");
    expect(logBody.events[0]!.device).toBe("Firefox · Linux");
    expect(logBody.events.map(e => e.kind)).toContain("signin");
    const logRaw = JSON.stringify(logBody);
    expect(logRaw).not.toContain("pl46-device@example.test");
    expect(logRaw).not.toContain("Mozilla");

    /* الخروج يظهر في السجل بنوعه. */
    await apiPost(worker, firefoxCookie, "/api/auth/signout", {});
    const logAfter = (await (await apiGet(worker, chromeCookie, "/api/auth/security-log")).json()) as {
      events: { kind: string }[];
    };
    expect(logAfter.events[0]!.kind).toBe("signout");

    /* المجهول 401. */
    const guestLog = await apiGet(worker, null, "/api/auth/security-log");
    expect(guestLog.status).toBe(401);
  });
});

describe("أمر ما قبل الإطلاق 4.6 — تنظيف الجلسات الميتة (SYS-81)", () => {
  it("الميت الأقدم من 90 يومًا يغادر، والحديث والحية يبقيان", async () => {
    const identityId = await identityIdOf("pl46-device@example.test");
    const now = Date.now();
    const seed = async (
      key: string,
      createdDaysAgo: number,
      expiresAt: number,
      revokedAt: number | null,
    ): Promise<void> => {
      await db
        .prepare(
          "INSERT INTO network_session (id, identity_id, token_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(key, identityId, await sha256Hex(key), now - createdDaysAgo * DAY, expiresAt, revokedAt)
        .run();
    };
    await seed("pl46_dead_expired", 200, now - 100 * DAY, null); /* منتهية قديمة */
    await seed("pl46_dead_revoked", 200, now + 7 * DAY, now - 100 * DAY); /* ملغاة قديمة */
    await seed("pl46_recent_expired", 20, now - 10 * DAY, null); /* منتهية حديثة — تبقى */
    await seed("pl46_recent_revoked", 20, now + 7 * DAY, now - 10 * DAY); /* ملغاة حديثة — تبقى */
    await seed("pl46_alive", 1, now + 6 * DAY, null); /* حية — لا تُمس */

    const summary = await sweepDeadSessions(db, now);
    expect(summary.deleted).toBe(2);
    for (const key of ["pl46_dead_expired", "pl46_dead_revoked"]) {
      const row = await db
        .prepare("SELECT COUNT(*) AS n FROM network_session WHERE id = ?")
        .bind(key)
        .first<{ n: number }>();
      expect(Number(row!.n)).toBe(0);
    }
    for (const key of ["pl46_recent_expired", "pl46_recent_revoked", "pl46_alive"]) {
      const row = await db
        .prepare("SELECT COUNT(*) AS n FROM network_session WHERE id = ?")
        .bind(key)
        .first<{ n: number }>();
      expect(Number(row!.n)).toBe(1);
    }
  });
});

describe("أمر ما قبل الإطلاق 4.6 — قائمة المختبِرين بالهوية (SYS-27)", () => {
  it("البريد المُدرج يمنح هوية تحمله فعلاً لا أي هوية أخرى", async () => {
    await putSetting(db, "delivery_v2", false, "test", 1);
    await putSetting(db, "delivery_v2_testers", ["pl46-tester@example.test"], "test", 1);
    const testerId = await identityIdOf("pl46-device@example.test");
    /* هوية بريدها ليس في القائمة — الاسم في المعامل لا يكفي. */
    const stranger = await signInAs(worker, { sub: "pl46-nontester", email: "pl46-nontester@example.test" });
    const strangerId = await identityIdOf("pl46-nontester@example.test");
    void stranger;
    /* زرع بريد المختبِر على هوية المختبِر ثم الفحص بالهوية. */
    await db
      .prepare("UPDATE network_identity SET email = 'pl46-tester@example.test' WHERE id = ?")
      .bind(testerId)
      .run();
    const allowTester = await deliveryV2Access(db, "pl46-tester@example.test", testerId);
    expect(allowTester.enabled).toBe(true);
    expect(allowTester.source).toBe("allowlist");
    /* هوية لا تحمل البريد المُدرج: البريد في القائمة لا يمنحها. */
    const allowStranger = await deliveryV2Access(db, "pl46-tester@example.test", strangerId);
    expect(allowStranger.enabled).toBe(false);
    expect(allowStranger.source).toBe("none");
    /* إعادة البريد الأصلي حتى لا تتأثر بقية هذا الملف. */
    await db
      .prepare("UPDATE network_identity SET email = 'pl46-device@example.test' WHERE id = ?")
      .bind(testerId)
      .run();
  });
});
