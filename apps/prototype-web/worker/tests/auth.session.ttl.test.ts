/**
 * M-02 (المرحلة 1 — أمر المالك 25/12/2026، قرار 6 المعتمد): مدة الجلسة —
 * 30 يوماً للمستخدم تتجدد بالاستخدام بحد أقصى 180 يوماً من created_at،
 * و7 أيام لحساب الإدارة بلا تجديد.
 *
 * حالات القبول كما في الأمر:
 *  1. استخدام في اليوم 20 يمدد القاعدة والكوكي معاً.
 *  2. جلسة بلا استخدام 30 يوماً تنتهي.
 *  3. المسحوبة والمنتهية لا تتجدد.
 *  4. جلسة عمرها 179 يوماً تبقى صالحة حتى اليوم 180 ولا تتجاوزه، وفي آخر
 *     30 يوماً قبل الحد لا تتكرر الكتابة في القاعدة مع كل فتح.
 *  5. الإدارة تنتهي بعد 7 أيام — ولا يتجدد حساب الإدارة أبداً.
 *  6. لا ترحيل مطلوب — الأمر كله فوق العمودين القائمين created_at/expires_at.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { sha256Hex } from "../crypto.ts";

const DAY = 24 * 60 * 60 * 1000;
/** تسامح المقارنة الزمنية — فرق تنفيذ الطلبات بين القياسين. */
const TOLERANCE_MS = 10_000;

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

interface SessionRow {
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
}

/** الرمز من ترويسة الكوكي — الصف الذي يخدم الطلب فعلاً (بلا اجتهاد
 * «الأحدث created_at»: التقادم نفسه يقلب الترتيب). */
async function sessionRowByCookie(cookieHeader: string): Promise<SessionRow & { id: string }> {
  const token = /micro_session=([^;]+)/.exec(cookieHeader)?.[1];
  if (!token) throw new Error("cookie token missing");
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id, created_at, expires_at, revoked_at FROM network_session WHERE token_hash = ?")
    .bind(await sha256Hex(token))
    .first<{ id: string; created_at: number; expires_at: number; revoked_at: number | null }>();
  if (!row) throw new Error("session row by cookie missing");
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    revokedAt: row.revoked_at,
  };
}

/** محاكاة عمر الجلسة: كأنها أُنشئت قبل «أيام» بعدد أيام، وانتهاؤها
 * الأصلي = تاريخ الإنشاء + أيام المدة (TTL وقت الإنشاء) — الصفان متسقان
 * دائماً كما تنتجهما createSession فعلياً. تحدد الصف بترويسة كوكيها. */
async function ageSessionTo(cookieHeader: string, daysAgo: number, ttlDays: number): Promise<SessionRow> {
  const db = await rawDb(worker);
  const target = await sessionRowByCookie(cookieHeader);
  const createdAt = Date.now() - daysAgo * DAY;
  const expiresAt = createdAt + ttlDays * DAY;
  await db
    .prepare("UPDATE network_session SET created_at = ?, expires_at = ? WHERE id = ?")
    .bind(createdAt, expiresAt, target.id)
    .run();
  return { createdAt, expiresAt, revokedAt: null };
}

/** حساب إداري بلا عمل تجاري: عضوية نشطة ثم دخول جديد ليطبق الإنشاء 7 أيام. */
async function makeAdmin(email: string): Promise<string> {
  const first = await signInAs(worker, { sub: email, email });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind(email)
    .run();
  void first;
  return (await signInAs(worker, { sub: email, email })).cookieHeader;
}

describe("M-02 — مدة الجلسة: 30 يوماً متجددة بحد 180، و7 أيام للإدارة", () => {
  it("الإنشاء: مستخدم 30 يوماً وإداري 7 أيام — صفران متسقان في الصف", async () => {
    const user = `m02-user-${suffix()}@example.test`;
    const userCookie = (await signInAs(worker, { sub: user, email: user })).cookieHeader;
    const userRow = await sessionRowByCookie(userCookie);
    expect(Math.abs(userRow.expiresAt - userRow.createdAt - 30 * DAY)).toBeLessThan(TOLERANCE_MS);

    const admin = `m02-admin-${suffix()}@example.test`;
    const adminCookie = await makeAdmin(admin);
    const adminRow = await sessionRowByCookie(adminCookie);
    expect(Math.abs(adminRow.expiresAt - adminRow.createdAt - 7 * DAY)).toBeLessThan(TOLERANCE_MS);
    expect(adminRow.revokedAt).toBeNull();
  });

  it("استخدام في اليوم 20 يمدد القاعدة والكوكي معاً", async () => {
    const email = `m02-d20-${suffix()}@example.test`;
    const session = await signInAs(worker, { sub: email, email });
    /* جلسة أُنشئت قبل 20 يوماً (30 يوماً مدة) — انتهاؤها الأصلي بعد 10 أيام. */
    await ageSessionTo(session.cookieHeader, 20, 30);

    const response = await apiGet(worker, session.cookieHeader, "/api/auth/session");
    expect(response.status).toBe(200);
    expect(((await response.json()) as { authenticated: boolean }).authenticated).toBe(true);

    /* القاعدة: المدة الجديدة = min(now + 30، created + 180) = now + 30 يوماً. */
    const after = await sessionRowByCookie(session.cookieHeader);
    expect(Math.abs(after.expiresAt - (Date.now() + 30 * DAY))).toBeLessThan(TOLERANCE_MS);

    /* الكوكي: بالمدة الجديدة نفسها — لا بموعده القديم. */
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("micro_session=");
    const maxAge = /Max-Age=(\d+)/.exec(setCookie)?.[1];
    expect(maxAge).toBeDefined();
    expect(Math.abs(Number(maxAge) - (30 * DAY) / 1000)).toBeLessThan(TOLERANCE_MS / 1000);
  });

  it("جلسة بلا استخدام 30 يوماً تنتهي — والمنتهية لا تتجدد", async () => {
    const email = `m02-idle-${suffix()}@example.test`;
    const session = await signInAs(worker, { sub: email, email });
    /* أُنشئت قبل 31 يوماً (30 يوماً مدة) فانتهت منذ يوم. */
    const aged = await ageSessionTo(session.cookieHeader, 31, 30);
    expect(aged.expiresAt).toBeLessThan(Date.now());

    const response = await apiGet(worker, session.cookieHeader, "/api/auth/session");
    expect(((await response.json()) as { authenticated: boolean }).authenticated).toBe(false);
    expect(response.headers.get("set-cookie")).toBeNull();

    /* لا إحياء: الصف كما كان — expires_at الماضي لم يمتد. */
    const after = await sessionRowByCookie(session.cookieHeader);
    expect(after.expiresAt).toBe(aged.expiresAt);
    expect(after.revokedAt).toBeNull();
  });

  it("المسحوبة لا تتجدد", async () => {
    const email = `m02-revoked-${suffix()}@example.test`;
    const session = await signInAs(worker, { sub: email, email });
    /* تقادمت 20 يوماً مع بقاء صلاحيتها — ثم خروج فعلي يسحبها. */
    const aged = await ageSessionTo(session.cookieHeader, 20, 30);
    await apiPost(worker, session.cookieHeader, "/api/auth/signout", {});

    const response = await apiGet(worker, session.cookieHeader, "/api/auth/session");
    expect(((await response.json()) as { authenticated: boolean }).authenticated).toBe(false);
    expect(response.headers.get("set-cookie")).toBeNull();

    const after = await sessionRowByCookie(session.cookieHeader);
    expect(after.revokedAt).not.toBeNull();
    expect(after.expiresAt).toBe(aged.expiresAt);
  });

  it("الحسم عند اليوم 180 بالضبط: تجديد عمر 170 يوماً يقف عنده، ولا كتابة متكررة في آخر 30 يوماً قبل الحد", async () => {
    const email = `m02-cap-${suffix()}@example.test`;
    const session = await signInAs(worker, { sub: email, email });
    /* عمر 170 يوماً وصلاحية متبقية 5 أيام (كأن آخر تجديد قبل 25 يوماً مدّها
     * إلى now+5): آخر 30 يوماً قبل الحد مناخ هذا الاختبار بالضبط. */
    await ageSessionTo(session.cookieHeader, 170, 175);

    const first = await apiGet(worker, session.cookieHeader, "/api/auth/session");
    expect(((await first.json()) as { authenticated: boolean }).authenticated).toBe(true);

    /* القاعدة: المدة الجديدة = min(now + 30، created + 180) = created + 180
     * بالضبط — لا تتجاوزه (دونه كانت ستكون now + 30 يوماً). */
    const afterFirst = await sessionRowByCookie(session.cookieHeader);
    expect(Math.abs(afterFirst.expiresAt - (afterFirst.createdAt + 180 * DAY))).toBeLessThan(TOLERANCE_MS);
    expect(afterFirst.expiresAt - Date.now()).toBeLessThan(11 * DAY);

    /* الكوكي بالمدة المحسومة نفسها (نحو 10 أيام لا 30). */
    const maxAge = /Max-Age=(\d+)/.exec(first.headers.get("set-cookie") ?? "")?.[1];
    expect(maxAge).toBeDefined();
    expect(Math.abs(Number(maxAge) - (afterFirst.expiresAt - Date.now()) / 1000)).toBeLessThan(
      TOLERANCE_MS / 1000,
    );

    /* الفتح الثاني بعده مباشرة: لا كتابة ولا كوكي — القيمة المقصودة نفسها
     * لا تزيد يوماً عن القائمة (لا تتكرر الكتابة مع كل فتح). */
    const second = await apiGet(worker, session.cookieHeader, "/api/auth/session");
    expect(((await second.json()) as { authenticated: boolean }).authenticated).toBe(true);
    expect(second.headers.get("set-cookie")).toBeNull();
    const afterSecond = await sessionRowByCookie(session.cookieHeader);
    expect(afterSecond.expiresAt).toBe(afterFirst.expiresAt);
  });

  it("الإدارة لا تتجدد أبداً — جلسة عمرها 5 أيام صالحة ثم تنتهي في اليوم 7", async () => {
    const email = `m02-adminno-${suffix()}@example.test`;
    const session = await makeAdmin(email);
    /* عمر 5 أيام (مدة إدارية 7): صالحة لكن لا تمتد بالاستخدام. */
    const aged = await ageSessionTo(session, 5, 7);
    expect(aged.expiresAt).toBeGreaterThan(Date.now());

    const live = await apiGet(worker, session, "/api/auth/session");
    const liveBody = (await live.json()) as { authenticated: boolean; isAdmin: boolean };
    expect(liveBody.authenticated).toBe(true);
    expect(liveBody.isAdmin).toBe(true);
    expect(live.headers.get("set-cookie")).toBeNull();

    const afterLive = await sessionRowByCookie(session);
    expect(afterLive.expiresAt).toBe(aged.expiresAt);

    /* وبعد اليوم 7 تنتهي — الاستخدام لا يحييها. */
    const expiredAged = await ageSessionTo(session, 8, 7);
    expect(expiredAged.expiresAt).toBeLessThan(Date.now());
    const expired = await apiGet(worker, session, "/api/auth/session");
    expect(((await expired.json()) as { authenticated: boolean }).authenticated).toBe(false);
    expect(expired.headers.get("set-cookie")).toBeNull();
    const finalRow = await sessionRowByCookie(session);
    expect(finalRow.expiresAt).toBe(expiredAged.expiresAt);
  });
});
