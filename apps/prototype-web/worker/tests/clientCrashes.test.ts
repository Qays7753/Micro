/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): مسارا أعطال الشاشات.
 *
 *  - POST /api/client/crash-report: الزائر والمسجل معاً؛ السطر الواحد لكل
 *    عطل مختلف والتكرار يزيد العد؛ لا رسالة ولا أثر مكدس ولا هوية ولا
 *    عنوان في الطلب أو القاعدة (حقول القوائم الخمسة حصراً)؛ أي حقل زائد
 *    أو قيمة خارج القوائم أو جسم يتجاوز الحد الصغير: 400؛ بلا رأس
 *    x-micro-api أو بأصل غريب: 403؛ تجاوز حد المعدل لكل عنوان: 429؛
 *    سقف 500 سطر مختلف في اليوم: السطر الجديد لا يسجل والموجود يزيد؛
 *    والزيادة بأمر واحد تتحمل تزامن طلبين متوازيين.
 *  - GET /api/admin/errors: الإدارة وحدها (401 للضيف و403 لغير الإدارة)،
 *    أحدث أولاً، وغاب الجدول (ترحيل 0054 لم يُطبَّق بعد) فالإرسال 200
 *    والقائمة فارغة.
 *  - purgeStaleClientCrashes: ما مرّ على آخر مرة له 30 يوماً يُحذف
 *    والمتاع الحديث يبقى (المهمة المجدولة الموجودة تستدعيها).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { purgeStaleClientCrashes } from "../application/clientCrashes.ts";

/* قاعدة الملف مشتركة بين اختباراته — كل اختبار تدميري (إسقاط الجدول)
 * يعيد إنشاءه من ملف الترحيل نفسه فيبقى باقي الاختبارات معزولاً عنه. */
const MIGRATION_0054_SQL = readFileSync(
  path.join(import.meta.dirname, "..", "db", "migrations-pg", "0054_client_crash_report.sql"),
  "utf8",
);

async function recreateCrashTable(db: Awaited<ReturnType<typeof rawDb>>): Promise<void> {
  for (const statement of MIGRATION_0054_SQL.split("\n")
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
  const admin = await signInAs(worker, { sub: "crash-admin", email: "crash-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("crash-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
});

afterEach(async () => {
  await worker.close();
});

const VALID_REPORT = {
  code: "render_crash",
  errorType: "TypeError",
  screen: "/market",
  appVersion: "sha1abcdef0123456789",
  location: "ErrorBoundary-abc123.js:42:7",
};

async function report(body: unknown, cookie: string | null = null): Promise<Response> {
  return apiPost(worker, cookie, "/api/client/crash-report", body);
}

async function crashRows(): Promise<Record<string, unknown>[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at " +
        "FROM client_crash_report ORDER BY code, location",
    )
    .all<Record<string, unknown>>();
  return rows.results;
}

describe("ح3: مسار إرسال أعطال الشاشات", () => {
  it(
    "الزائر والمسجل معاً: سطر واحد لكل عطل مختلف والتكرار يزيد العد بلا سطر جديد",
    { timeout: 60_000 },
    async () => {
      const guest = await report(VALID_REPORT);
      expect(guest.status).toBe(200);
      expect(((await guest.json()) as { ok: boolean }).ok).toBe(true);
      const user = await signInAs(worker, { sub: "crash-user", email: "crash-user@example.test" });
      const again = await report(VALID_REPORT, user.cookieHeader);
      expect(again.status).toBe(200);
      const rows = await crashRows();
      expect(rows.length).toBe(1);
      expect(Number(rows[0]?.occurrences)).toBe(2);
      /* عطل مختلف (موضع مختلف): سطر ثانٍ مستقل. */
      const other = await report({ ...VALID_REPORT, location: "MarketPage-def456.js:7:1" }, null);
      expect(other.status).toBe(200);
      expect((await crashRows()).length).toBe(2);
    },
  );

  it(
    "لا رسالة ولا أثر ولا هوية ولا عنوان في القاعدة — الحقول الخمسة حصراً",
    { timeout: 60_000 },
    async () => {
      /* الرسالة الحساسة (اسم ومبلغ) لا ترسل أصلاً من العميل — وهنا نثبت أن ما
       * يخزَّن ليس فيه أي سبيها: أعمدة الجدول نفسها مقفلة على القوائم. */
      const row = (await report(VALID_REPORT), (await crashRows())[0]);
      expect(Object.keys(row).sort()).toEqual(
        [
          "app_version",
          "code",
          "error_type",
          "first_seen_at",
          "last_seen_at",
          "location",
          "occurrences",
          "screen",
        ].sort(),
      );
      const stored = JSON.stringify(row);
      expect(stored).not.toContain("أحمد");
      expect(stored).not.toContain("دينار");
      expect(stored).not.toContain("message");
      expect(stored).not.toContain("stack");
      expect(stored).not.toContain("identity");
      expect(stored).not.toContain("ip");
    },
  );

  it("أي حقل زائد أو قيمة خارج القوائم أو شكل فاسد: 400 بحقل معلن", { timeout: 60_000 }, async () => {
    const cases: { body: unknown; field: string }[] = [
      { body: { ...VALID_REPORT, message: "خطأ" }, field: "body" },
      { body: { ...VALID_REPORT, code: "unknown_code" }, field: "code" },
      { body: { ...VALID_REPORT, errorType: "NotARealError" }, field: "errorType" },
      { body: { ...VALID_REPORT, errorType: "other" }, field: "" },
      { body: { ...VALID_REPORT, screen: "market" }, field: "screen" },
      { body: { ...VALID_REPORT, screen: "/market?q=1" }, field: "screen" },
      { body: { ...VALID_REPORT, appVersion: "" }, field: "appVersion" },
      { body: { ...VALID_REPORT, location: "no colons here" }, field: "location" },
      { body: { ...VALID_REPORT, location: `${"x".repeat(200)}.js:1:1` }, field: "location" },
      { body: { ...VALID_REPORT, code: 42 }, field: "code" },
    ];
    for (const { body, field } of cases) {
      if (field === "") continue; /* «other» قيمة صادقة من القائمة — لا ترفض */
      const res = await report(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      const parsed = (await res.json()) as { error: { details?: { field?: string } } };
      expect(parsed.error.details?.field).toBe(field);
    }
    /* «other» نفسها مقبولة — ما عدا القائمة يرسَل other. */
    expect((await report({ ...VALID_REPORT, errorType: "other" })).status).toBe(200);
    /* جسم فارغ/ليس JSON: 400. */
    expect((await report("not-an-object")).status).toBe(400);
  });

  it(
    "بلا رأس x-micro-api أو بأصل غريب: 403 — فحص الأصل نفسه كباقي الكتابة",
    { timeout: 60_000 },
    async () => {
      const noHeader = await worker.fetch("/api/client/crash-report", {
        method: "POST",
        headers: { "content-type": "application/json", origin: worker.origin },
        body: JSON.stringify(VALID_REPORT),
      });
      expect(noHeader.status).toBe(403);
      const foreignOrigin = await worker.fetch("/api/client/crash-report", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example", "x-micro-api": "1" },
        body: JSON.stringify(VALID_REPORT),
      });
      expect(foreignOrigin.status).toBe(403);
      expect((await crashRows()).length).toBe(0);
    },
  );

  it("الحد الصغير لحجم الطلب: جسم يتجاوزه مرفوض 400 بلا كتابة", { timeout: 60_000 }, async () => {
    const big = { ...VALID_REPORT, location: "x.js:1:1" };
    /* حشوة داخل حقل غير معلن لا تصل؛ نثبت الحد بحجم جسم فعلي كبير. */
    const res = await worker.fetch("/api/client/crash-report", {
      method: "POST",
      headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1" },
      body: JSON.stringify(big) + " ".repeat(3 * 1024),
    });
    expect(res.status).toBe(400);
    expect((await crashRows()).length).toBe(0);
  });

  it("تجاوز حد المعدل لكل عنوان: 429", { timeout: 120_000 }, async () => {
    /* 30 في الدقيقة لكل دلو عنوان (كل الطلبات خلف عنوان واحد محاكى). */
    let saw429 = false;
    for (let index = 0; index < 35; index += 1) {
      const res = await report({ ...VALID_REPORT, location: `F${index}.js:1:1` });
      if (res.status === 429) {
        saw429 = true;
        break;
      }
      expect(res.status).toBe(200);
    }
    expect(saw429).toBe(true);
  });

  it("سقف 500 سطر مختلف في اليوم: الجديد لا يسجل والموجود يزيد", { timeout: 120_000 }, async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    /* 500 سطر مختلف مسجل اليوم مباشرة (بذر SQL دفعة واحدة). */
    const values: string[] = [];
    const params: unknown[] = [];
    for (let index = 0; index < 500; index += 1) {
      values.push("(?, ?, ?, ?, ?, 1, ?, ?)");
      params.push("render_crash", "TypeError", "/market", "v1", `F${index}.js:1:1`, now, now);
    }
    await db
      .prepare(
        `INSERT INTO client_crash_report (code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at) VALUES ${values.join(", ")}`,
      )
      .bind(...params)
      .run();
    /* سطر جديد مختلف: لا يُسجَّل (فوق السقف) — والرد ليس خطأ. */
    const capped = await report(VALID_REPORT);
    expect(capped.status).toBe(200);
    expect((await crashRows()).length).toBe(500);
    /* سطر موجود: يزيد العد كالمعتاد. */
    const existing = await report({
      ...VALID_REPORT,
      code: "render_crash",
      errorType: "TypeError",
      screen: "/market",
      appVersion: "v1",
      location: "F0.js:1:1",
    });
    expect(existing.status).toBe(200);
    const rows = await crashRows();
    expect(rows.length).toBe(500);
    expect(
      rows.find(row => String(row.location) === "F0.js:1:1" && Number(row.occurrences) === 2),
    ).toBeTruthy();
  });

  it("الزيادة بأمر واحد يتحمل التزامن: طلبان متوازيان لنفس العطل = عد 2", { timeout: 60_000 }, async () => {
    const [first, second] = await Promise.all([report(VALID_REPORT), report(VALID_REPORT)]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const rows = await crashRows();
    expect(rows.length).toBe(1);
    expect(Number(rows[0]?.occurrences)).toBe(2);
  });

  it(
    "غاب الجدول (الترحيل لم يُطبَّق بعد): الإرسال 200 والقائمة الإدارية فارغة — بلا 500",
    { timeout: 60_000 },
    async () => {
      const db = await rawDb(worker);
      await db.prepare("DROP TABLE client_crash_report").run();
      const sent = await report(VALID_REPORT);
      expect(sent.status).toBe(200);
      const list = await apiGet(worker, adminCookie, "/api/admin/errors");
      expect(list.status).toBe(200);
      expect(((await list.json()) as { rows: unknown[] }).rows).toEqual([]);
      /* إعادة الجدول لتبقى بقية اختبارات الملف على الحالة الكاملة. */
      await recreateCrashTable(db);
    },
  );
});

describe("ح3: قائمة أعطال الإدارة", () => {
  it("الإدارة وحدها: الضيف 401 وغير الإدارة 403، والقائمة أحدث أولاً", { timeout: 60_000 }, async () => {
    const guest = await apiGet(worker, null, "/api/admin/errors");
    expect(guest.status).toBe(401);
    const plain = await signInAs(worker, { sub: "crash-plain", email: "crash-plain@example.test" });
    const refused = await apiGet(worker, plain.cookieHeader, "/api/admin/errors");
    expect(refused.status).toBe(403);
    /* سطران بآخر مرة مختلفة: الأحدث يتصدر. */
    const now = Date.now();
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO client_crash_report (code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at) VALUES " +
          "('render_crash', 'TypeError', '/market', 'v1', 'Old.js:1:1', 3, ?, ?), " +
          "('chunk_load_failed', 'other', '/admin', 'v1', '', 1, ?, ?)",
      )
      .bind(now - 5000, now - 5000, now, now)
      .run();
    const list = await apiGet(worker, adminCookie, "/api/admin/errors");
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      rows: {
        code: string;
        errorType: string;
        screen: string;
        appVersion: string;
        location: string;
        occurrences: number;
        firstSeenAt: number;
        lastSeenAt: number;
      }[];
    };
    expect(body.rows.length).toBe(2);
    expect(body.rows[0]!.code).toBe("chunk_load_failed");
    expect(body.rows[0]!.occurrences).toBe(1);
    expect(body.rows[1]!.code).toBe("render_crash");
    expect(body.rows[1]!.occurrences).toBe(3);
  });
});

describe("ح3: استبقاء الأعطال من المهمة المجدولة", () => {
  it(
    "ما مرّ على آخر مرة له 30 يوماً يُحذف والأحدث يبقى — وغاب الجدول فلا أثر",
    { timeout: 60_000 },
    async () => {
      const DAY = 24 * 60 * 60 * 1000;
      const now = Date.now();
      const db = await rawDb(worker);
      await db
        .prepare(
          "INSERT INTO client_crash_report (code, error_type, screen, app_version, location, occurrences, first_seen_at, last_seen_at) VALUES " +
            "('render_crash', 'TypeError', '/market', 'v1', 'Old.js:1:1', 9, ?, ?), " +
            "('render_crash', 'TypeError', '/market', 'v1', 'Fresh.js:1:1', 2, ?, ?)",
        )
        .bind(now - 40 * DAY, now - 31 * DAY, now - DAY, now)
        .run();
      const purged = await purgeStaleClientCrashes(db, now);
      expect(purged).toBe(1);
      const rows = await crashRows();
      expect(rows.length).toBe(1);
      expect(String(rows[0]?.location)).toBe("Fresh.js:1:1");
      /* غاب الجدول: الحذف لا يفشل — ثم يعاد الجدول لبقية اختبارات الملف. */
      await db.prepare("DROP TABLE client_crash_report").run();
      expect(await purgeStaleClientCrashes(db, now)).toBe(0);
      await recreateCrashTable(db);
    },
  );
});
