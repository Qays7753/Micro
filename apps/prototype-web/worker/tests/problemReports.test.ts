/**
 * أمر «أبلغ عن مشكلة» (30/12/2026) — ب1: السيرفر.
 *
 *  - POST /api/problem-reports: للمستخدم المسجّل وحده (الزائر 401)؛ الهوية
 *    من الجلسة؛ الحقول الأربعة حصراً وأي زائد 400؛ النص 5–500 بعد القص
 *    والشاشة قالب بلا استعلام والنسخة كأعطال الشاشات؛ حد 5/ساعة لكل حساب
 *    (429 للسادس)؛ إعادة الإرسال بالمعرّف نفسه لا تنشئ بلاغاً ثانياً.
 *  - GET /api/admin/problem-reports: الإدارة وحدها (401/403)، غير المعالج
 *    أولاً ثم الأحدث، 50 في الصفحة مع offset وnextOffset.
 *  - POST /api/admin/problem-reports/:id/handled: التعليم والتراجع، 404
 *    للمجهول.
 *  - الجدول غائب (ترحيل 0058 لم يُطبَّق): الإرسال 503 واضحاً (لا «وصل»)،
 *    القائمة فارغة، حذف الحساب والمهمة المجدولة يعملان.
 *  - حذف الحساب يحذف بلاغاته؛ وما عولج ومرّ 90 يوماً يُحذف من المهمة.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { purgeStaleProblemReports } from "../application/problemReports.ts";

const MIGRATION_0058_SQL = readFileSync(
  path.join(import.meta.dirname, "..", "db", "migrations-pg", "0058_user_problem_report.sql"),
  "utf8",
);

async function recreateProblemReportTable(db: Awaited<ReturnType<typeof rawDb>>): Promise<void> {
  for (const statement of MIGRATION_0058_SQL.split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0)) {
    await db.prepare(statement).run();
  }
}

let worker: WorkerInstance;
let adminCookie: string;

beforeEach(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, {
    sub: "problem-admin",
    email: "problem-admin@example.test",
    name: "قيس",
  });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("problem-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
});

afterEach(async () => {
  await worker.close();
});

const VALID = {
  id: "report-aaaaaaaa-bbbb",
  text: "زر الحفظ لا يعمل",
  screen: "/market",
  appVersion: "sha1abcdef0123456789",
};

async function report(body: unknown, cookie: string | null = null): Promise<Response> {
  return apiPost(worker, cookie, "/api/problem-reports", body);
}

async function listReports(cookie: string | null, offset = 0): Promise<Response> {
  return apiGet(worker, cookie, `/api/admin/problem-reports?offset=${offset}`);
}

async function mark(cookie: string, id: string, handled: boolean): Promise<Response> {
  return apiPost(worker, cookie, `/api/admin/problem-reports/${encodeURIComponent(id)}/handled`, {
    handled,
  });
}

async function rows(): Promise<Record<string, unknown>[]> {
  const db = await rawDb(worker);
  const result = await db
    .prepare(
      "SELECT id, identity_id, report_text, screen, app_version, created_at, handled_at " +
        "FROM user_problem_report ORDER BY created_at DESC, id",
    )
    .all<Record<string, unknown>>();
  return result.results;
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`no identity for ${email}`);
  return row.id;
}

describe("ب1: إرسال بلاغ مستخدم", () => {
  it("الزائر 401 — الإرسال للمستخدم المسجل وحده", { timeout: 60_000 }, async () => {
    const res = await report(VALID, null);
    expect(res.status).toBe(401);
    expect((await rows()).length).toBe(0);
  });

  it(
    "المسجل يرسل: 201 وسطر واحد بنصّه وقالب شاشته ونسخته — والهوية من الجلسة",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "problem-user", email: "problem-user@example.test" });
      const res = await report(VALID, user.cookieHeader);
      expect(res.status).toBe(201);
      const body = (await res.json()) as { ok: boolean; text?: unknown };
      expect(body.ok).toBe(true);
      expect(JSON.stringify(body)).not.toContain(VALID.text);
      const stored = await rows();
      expect(stored.length).toBe(1);
      expect(String(stored[0]?.report_text)).toBe(VALID.text);
      expect(String(stored[0]?.screen)).toBe("/market");
      expect(String(stored[0]?.app_version)).toBe(VALID.appVersion);
      expect(String(stored[0]?.identity_id)).toBe(await identityIdOf("problem-user@example.test"));
      expect(stored[0]?.handled_at).toBeNull();
    },
  );

  it(
    "أي حقل زائد أو قيمة خارج القوائم أو شكل فاسد: 400 بحقل معلن — بلا كتابة",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "problem-bad", email: "problem-bad@example.test" });
      const cases: { body: unknown; field: string }[] = [
        { body: { ...VALID, message: "إضافي" }, field: "body" },
        { body: { ...VALID, id: "short" }, field: "id" },
        { body: { ...VALID, text: "قصير" }, field: "text" },
        { body: { ...VALID, text: "أ".repeat(501) }, field: "text" },
        { body: { ...VALID, text: 42 }, field: "text" },
        { body: { ...VALID, screen: "market" }, field: "screen" },
        { body: { ...VALID, screen: "/market?q=1" }, field: "screen" },
        { body: { ...VALID, appVersion: "" }, field: "appVersion" },
        { body: { ...VALID, appVersion: "نسخة عربية" }, field: "appVersion" },
      ];
      for (const { body, field } of cases) {
        const res = await report(body, user.cookieHeader);
        expect(res.status, JSON.stringify(body)).toBe(400);
        const parsed = (await res.json()) as { error: { details?: { field?: string } } };
        expect(parsed.error.details?.field).toBe(field);
      }
      expect((await rows()).length).toBe(0);
    },
  );

  it("إعادة الإرسال بالمعرّف نفسه لا تنشئ بلاغاً ثانياً", { timeout: 60_000 }, async () => {
    const user = await signInAs(worker, { sub: "problem-dup", email: "problem-dup@example.test" });
    const first = await report(VALID, user.cookieHeader);
    const second = await report(VALID, user.cookieHeader);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await rows()).length).toBe(1);
  });

  it("البلاغ السادس في الساعة 429 — وكل حساب بدلو مستقل", { timeout: 120_000 }, async () => {
    const user = await signInAs(worker, { sub: "problem-rate", email: "problem-rate@example.test" });
    for (let index = 0; index < 5; index += 1) {
      const res = await report(
        { ...VALID, id: `report-rate-${index}-aaaaaaaa`, text: `بلاغ رقم ${index}` },
        user.cookieHeader,
      );
      expect(res.status).toBe(201);
    }
    const sixth = await report(
      { ...VALID, id: "report-rate-6-aaaaaaaa", text: "البلاغ السادس" },
      user.cookieHeader,
    );
    expect(sixth.status).toBe(429);
    expect((await rows()).length).toBe(5);
    /* حساب آخر لا يتأثر بدلو صاحبه. */
    const other = await signInAs(worker, { sub: "problem-other", email: "problem-other@example.test" });
    const otherRes = await report(
      { ...VALID, id: "report-other-aaaaaaaa", text: "بلاغ من حساب آخر" },
      other.cookieHeader,
    );
    expect(otherRes.status).toBe(201);
  });
});

describe("ب1: قائمة الإدارة والتعليم", () => {
  it(
    "الإدارة وحدها: الضيف 401 وغير الإدارة 403 — غير المعالج أولاً ثم الأحدث",
    { timeout: 60_000 },
    async () => {
      const guest = await listReports(null);
      expect(guest.status).toBe(401);
      const plain = await signInAs(worker, { sub: "problem-plain", email: "problem-plain@example.test" });
      const refused = await listReports(plain.cookieHeader);
      expect(refused.status).toBe(403);

      const db = await rawDb(worker);
      const now = Date.now();
      const identity = await identityIdOf("problem-admin@example.test");
      await db
        .prepare(
          "INSERT INTO user_problem_report (id, identity_id, report_text, screen, app_version, created_at, handled_at) VALUES " +
            "('report-old-handled', ?, 'بلاغ قديم معالج', '/settings', 'v1', ?, ?), " +
            "('report-new-unhandled', ?, 'بلاغ أحدث غير معالج', '/market', 'v2', ?, NULL), " +
            "('report-older-unhandled', ?, 'بلاغ أقدم غير معالج', '/tools', 'v3', ?, NULL)",
        )
        .bind(identity, now - 5000, now - 4000, identity, now - 1000, identity, now - 3000)
        .run();

      const list = await listReports(adminCookie);
      expect(list.status).toBe(200);
      const body = (await list.json()) as {
        rows: { id: string; text: string; reporterName: string; handledAt: number | null }[];
        nextOffset: number | null;
      };
      expect(body.rows.map(row => row.id)).toEqual([
        "report-new-unhandled",
        "report-older-unhandled",
        "report-old-handled",
      ]);
      expect(body.rows[0]?.text).toBe("بلاغ أحدث غير معالج");
      expect(body.rows[0]?.reporterName).toBe("قيس");
      expect(body.rows[0]?.handledAt).toBeNull();
      expect(body.nextOffset).toBeNull();
    },
  );

  it("50 في الصفحة مع nextOffset — والصفحة التالية تبقى بلا تكرار", { timeout: 60_000 }, async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const identity = await identityIdOf("problem-admin@example.test");
    const values: string[] = [];
    const params: unknown[] = [];
    for (let index = 0; index < 55; index += 1) {
      values.push("(?, ?, ?, '/settings', 'v1', ?, NULL)");
      params.push(`report-page-${index}`, identity, `بلاغ صفحة ${index}`, now - index);
    }
    await db
      .prepare(
        "INSERT INTO user_problem_report (id, identity_id, report_text, screen, app_version, created_at, handled_at) VALUES " +
          values.join(", "),
      )
      .bind(...params)
      .run();
    const first = (await (await listReports(adminCookie, 0)).json()) as {
      rows: { id: string }[];
      nextOffset: number | null;
    };
    expect(first.rows).toHaveLength(50);
    expect(first.nextOffset).toBe(50);
    const second = (await (await listReports(adminCookie, 50)).json()) as {
      rows: { id: string }[];
      nextOffset: number | null;
    };
    expect(second.rows).toHaveLength(5);
    expect(second.nextOffset).toBeNull();
    const ids = new Set([...first.rows, ...second.rows].map(row => row.id));
    expect(ids.size).toBe(55);
    /* offset غير رقمي: 400. */
    const bad = await apiGet(worker, adminCookie, "/api/admin/problem-reports?offset=abc");
    expect(bad.status).toBe(400);
  });

  it(
    "تعليم البلاغ ينقله إلى آخر القائمة ويبقى بعد إعادة التحميل — والتراجع يعيده",
    { timeout: 60_000 },
    async () => {
      const db = await rawDb(worker);
      const now = Date.now();
      const identity = await identityIdOf("problem-admin@example.test");
      await db
        .prepare(
          "INSERT INTO user_problem_report (id, identity_id, report_text, screen, app_version, created_at, handled_at) VALUES " +
            "('report-mark-a', ?, 'بلاغ أ', '/market', 'v1', ?, NULL), " +
            "('report-mark-b', ?, 'بلاغ ب', '/market', 'v1', ?, NULL)",
        )
        .bind(identity, now - 2000, identity, now - 1000)
        .run();
      const handled = await mark(adminCookie, "report-mark-b", true);
      expect(handled.status).toBe(200);
      expect(((await handled.json()) as { handledAt: number | null }).handledAt).not.toBeNull();
      /* القائمة بعد التعليم: غير المعالج أولاً ثم المعالج. */
      const list = (await (await listReports(adminCookie)).json()) as {
        rows: { id: string; handledAt: number | null }[];
      };
      expect(list.rows.map(row => row.id)).toEqual(["report-mark-a", "report-mark-b"]);
      /* يبقى بعد إعادة التحميل (قيمة القاعدة نفسها). */
      const dbRows = await db
        .prepare("SELECT id, handled_at FROM user_problem_report ORDER BY id")
        .all<{ id: string; handled_at: number | null }>();
      expect(dbRows.results.find(row => row.id === "report-mark-b")?.handled_at).not.toBeNull();
      /* التراجع يعيده غير معالج. */
      const undone = await mark(adminCookie, "report-mark-b", false);
      expect(undone.status).toBe(200);
      expect(((await undone.json()) as { handledAt: number | null }).handledAt).toBeNull();
      /* معرّف مجهول: 404. */
      const missing = await mark(adminCookie, "report-missing-0000", true);
      expect(missing.status).toBe(404);
      /* جسم بغير {handled}: 400. */
      const badBody = await apiPost(worker, adminCookie, "/api/admin/problem-reports/report-mark-a/handled", {
        handled: true,
        extra: 1,
      });
      expect(badBody.status).toBe(400);
    },
  );
});

describe("ب1: غياب الجدول وحذف الحساب والاستبقاء", () => {
  it(
    "الجدول غائب: الإرسال 503 واضحاً لا «وصل»، والقائمة فارغة، والتعليم 503",
    { timeout: 60_000 },
    async () => {
      const db = await rawDb(worker);
      await db.prepare("DROP TABLE user_problem_report").run();
      const user = await signInAs(worker, { sub: "problem-missing", email: "problem-missing@example.test" });
      const res = await report(VALID, user.cookieHeader);
      expect(res.status).toBe(503);
      const parsed = (await res.json()) as { error: { code: string } };
      expect(parsed.error.code).toBe("problem_reports_unavailable");
      const list = await listReports(adminCookie);
      expect(list.status).toBe(200);
      expect(((await list.json()) as { rows: unknown[] }).rows).toEqual([]);
      const markRes = await mark(adminCookie, "report-missing-0000", true);
      expect(markRes.status).toBe(503);
      /* حذف الحساب والمهمة المجدولة يعملان بلا جدول. */
      const deleted = await apiPost(worker, user.cookieHeader, "/api/account/delete", {
        confirm: "حذف حسابي",
      });
      expect(deleted.status).toBe(200);
      expect(
        ((await deleted.json()) as { deleted: { problemReportsDeleted: number } }).deleted
          .problemReportsDeleted,
      ).toBe(0);
      expect(await purgeStaleProblemReports(db, Date.now())).toBe(0);
      await recreateProblemReportTable(db);
    },
  );

  it("حذف الحساب يحذف بلاغاته — وعدّها في الرد", { timeout: 60_000 }, async () => {
    const user = await signInAs(worker, { sub: "problem-del", email: "problem-del@example.test" });
    expect((await report(VALID, user.cookieHeader)).status).toBe(201);
    const identity = await identityIdOf("problem-del@example.test");
    const deleted = await apiPost(worker, user.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deleted.status).toBe(200);
    const body = (await deleted.json()) as { deleted: { problemReportsDeleted: number } };
    expect(body.deleted.problemReportsDeleted).toBe(1);
    const db = await rawDb(worker);
    const left = await db
      .prepare("SELECT COUNT(*)::int AS n FROM user_problem_report WHERE identity_id = ?")
      .bind(identity)
      .first<{ n: number }>();
    expect(Number(left?.n ?? 0)).toBe(0);
  });

  it("الاستبقاء: ما عولج ومرّ 90 يوماً يُحذف والأحدث وغير المعالج يبقى", { timeout: 60_000 }, async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const identity = await identityIdOf("problem-admin@example.test");
    await db
      .prepare(
        "INSERT INTO user_problem_report (id, identity_id, report_text, screen, app_version, created_at, handled_at) VALUES " +
          "('report-stale', ?, 'بلاغ قديم معالج', '/settings', 'v1', ?, ?), " +
          "('report-fresh-handled', ?, 'بلاغ معالج حديث', '/settings', 'v1', ?, ?), " +
          "('report-open', ?, 'بلاغ غير معالج', '/settings', 'v1', ?, NULL)",
      )
      .bind(
        identity,
        now - 200 * 86_400_000,
        now - 91 * 86_400_000,
        identity,
        now - 10 * 86_400_000,
        now - 9 * 86_400_000,
        identity,
        now - 5 * 86_400_000,
      )
      .run();
    expect(await purgeStaleProblemReports(db, now)).toBe(1);
    const left = await db.prepare("SELECT id FROM user_problem_report ORDER BY id").all<{ id: string }>();
    expect(left.results.map(row => row.id)).toEqual(["report-fresh-handled", "report-open"]);
    /* غاب الجدول: الحذف لا يفشل — ثم يعاد الجدول لبقية اختبارات الملف. */
    await db.prepare("DROP TABLE user_problem_report").run();
    expect(await purgeStaleProblemReports(db, now)).toBe(0);
    await recreateProblemReportTable(db);
  });
});
