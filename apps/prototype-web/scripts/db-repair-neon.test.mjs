/**
 * اختبار سكربت إصلاح قاعدة Neon (scripts/db-repair-neon.mjs) على
 * PostgreSQL الحقيقي للاختبارات (pg-test-server.mjs / MICRO_TEST_PG_CONNECTION —
 * شغّل الملف نفسه فوق 17 وفوق 18: كل اختباراته يجب أن تنجح على النسختين):
 *
 *  0) بيانات الحالات المتوقعة الثلاث (A وA2 وB) تُشتق من ملفات الهجرات
 *     الحية وتُقارن حرفيًا — فأي تعديل لاحق على الهجرات يُفشل هذا الاختبار.
 *  1) قاعدة بحالة A بالضبط (0001 + 0018 + 0019 فقط) → السكربت ينجح، يطبع
 *     الملفات الـ 17 كلها ✅، والقاعدة تصير B مطابقة تمامًا.
 *  2) تشغيل ثانٍ على نفس القاعدة → «جاهزة مسبقاً» بنجاح بلا أي تغيير.
 *  3) قاعدة بحالة A2 بالضبط (0001 + 0002 + 0018 + 0019 — واقع قاعدة Neon:
 *     0002 مطبّق بالفعل) → ينجح بـ 16 ملفًا (0003–0017 ثم 0020) من دون
 *     إعادة تطبيق 0002 أبدًا، والقاعدة تصير B، والإعادة → «جاهزة مسبقاً».
 *  4) حالة غريبة (جدول من 0001 محذوف) → توقف فوري بلا أي تغيير،
 *     مع تقرير بالناقص/الزايد بالضبط.
 *  5) ملف يفشل بالنص (سم محقون في نسخة من مجلد الهجرات) → لا يُطبَّق من
 *     الملف شيء أصلًا (تراجع المعاملة الواحدة) والتوقف قبل ما بعده — في
 *     مسار A وفي مسار A2 معًا.
 *  6) بدون المتغير الصريح → يرفض قبل أي اتصال (بوابة فاشلة مغلقة).
 *  7) الرابط لا يظهر في أي مخرج أبدًا — لا في النجاح ولا في الفشل.
 *  8) استقلال اللقطة عن نسخة PostgreSQL: قيود NOT NULL المسجّلة كقيود
 *     (contype ‹n› — 18 يسجّلها بأسماء آلية و17 لا يسجّلها إطلاقًا)
 *     مرشّحة من snapshot دائمًا؛ فوق 18 يثبت وجودها الفعلي في الكتالوج
 *     أن الترشيح يعمل، وفوق 17 يثبت غيابها — النتيجة نفسها على النسختين.
 *  9) عينة مانج v2 الأساسية على نفس القاعدة الناتجة (الحالة B عبر مسار
 *     الإصلاح نفسه) عبر العامل الحقيقي (Miniflare) مع ربط DB إليها.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { apiPost, signInAs, startWorker } from "../worker/tests/harness.ts";
import { ammanDateString } from "../worker/clock.ts";
import { localDatePlusDays } from "../../../src/domain/shared/numeric.ts";
import { ALREADY_APPLIED, PENDING_FILES, PENDING_FILES_A2 } from "./db-repair-neon.expected.mjs";
import {
  REPAIR_GUARD_ENV,
  REPAIR_MIGRATIONS_DIR_ENV,
  REPAIR_URL_ENV,
  STATE_A,
  STATE_A2,
  STATE_B,
  compare,
  snapshot,
} from "./db-repair-neon.mjs";

const SCRIPT = path.join(import.meta.dirname, "db-repair-neon.mjs");
const MIG_DIR = path.join(import.meta.dirname, "..", "worker", "db", "migrations-pg");
const SENTINEL_PASSWORD = "SentinelPass123456";

function adminUrl() {
  const value = process.env.MICRO_TEST_PG_CONNECTION;
  if (!value)
    throw new Error("MICRO_TEST_PG_CONNECTION is not set — run under vitest (pg-test-server globalSetup)");
  return value;
}

function urlFor(dbName, password) {
  const parsed = new URL(adminUrl());
  parsed.pathname = `/${dbName}`;
  if (password) parsed.password = password;
  return parsed.toString();
}

async function freshDb(name) {
  const admin = postgres(adminUrl(), { max: 1 });
  await admin`drop database if exists ${admin(name)}`;
  await admin`create database ${admin(name)}`;
  await admin.end();
  return postgres(urlFor(name), { max: 1 });
}

async function applyFiles(db, names) {
  for (const name of names) await db.unsafe(readFileSync(path.join(MIG_DIR, name), "utf8"));
}

/** تشغيل السكربت الحقيقي كعملية مستقلة (بوابة/كود خروج/مخرجات كما هي). */
function runScript(overrides) {
  const result = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: { ...process.env, ...overrides },
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

describe("سكربت إصلاح قاعدة Neon (db-repair-neon.mjs)", () => {
  it("بيانات الحالات الثلاث المتوقعة (A وA2 وB) مطابقة حرفيًا لما تنتجه ملفات الهجرات الحية", async () => {
    const dbA = await freshDb("repair_expected_a");
    await applyFiles(dbA, ALREADY_APPLIED);
    expect((await snapshot(dbA)).tables).toHaveLength(45);
    expect(compare(await snapshot(dbA), STATE_A)).toEqual([]);
    await dbA.end();
    const dbA2 = await freshDb("repair_expected_a2");
    await applyFiles(dbA2, [...ALREADY_APPLIED, "0002_report_moderation.sql"]);
    expect((await snapshot(dbA2)).tables).toHaveLength(45);
    expect(compare(await snapshot(dbA2), STATE_A2)).toEqual([]);
    await dbA2.end();
    const dbB = await freshDb("repair_expected_b");
    await applyFiles(dbB, [...ALREADY_APPLIED, ...PENDING_FILES]);
    expect((await snapshot(dbB)).tables).toHaveLength(56);
    expect(compare(await snapshot(dbB), STATE_B)).toEqual([]);
    await dbB.end();
  });

  let repairedUrl = "";

  it("قاعدة بحالة A بالضبط → ينجح ويطبع الملفات الـ 17 كلها والقاعدة تصير B", async () => {
    const dbName = "repair_state_a";
    const db = await freshDb(dbName);
    await applyFiles(db, ALREADY_APPLIED);
    expect((await snapshot(db)).tables).toHaveLength(45);
    const run = runScript({ [REPAIR_GUARD_ENV]: "1", [REPAIR_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    expect(run.out).toContain("الحالة: A — مطابقة تمامًا");
    for (const file of PENDING_FILES) expect(run.out).toContain(`${file} ✅`);
    expect(run.out).toContain("فحص النشر: لم يُطلب");
    expect(run.out).toContain("النتيجة: نجح ✅");
    expect(run.out).toContain("56/56 ✅");
    expect(run.out).toContain("19/19 ✅");
    expect(run.out).toContain("15/15 ✅");
    expect(compare(await snapshot(db), STATE_B)).toEqual([]);
    await db.end();
    repairedUrl = urlFor(dbName);
  });

  it("تشغيل ثانٍ على نفس القاعدة → «جاهزة مسبقاً» بنجاح بلا أي تغيير", async () => {
    const db = postgres(repairedUrl, { max: 1 });
    const before = await snapshot(db);
    const run = runScript({ [REPAIR_GUARD_ENV]: "1", [REPAIR_URL_ENV]: repairedUrl });
    expect(run.status).toBe(0);
    expect(run.out).toContain("القاعدة جاهزة، ما في داعي لأي إشي");
    expect(run.out).toContain("النتيجة: جاهزة مسبقاً ✅");
    expect(await snapshot(db)).toEqual(before);
    await db.end();
  });

  it("قاعدة بحالة A2 بالضبط (0002 مطبّق) → ينجح بـ 16 ملفًا بلا إعادة تطبيق 0002 والقاعدة تصير B", async () => {
    const dbName = "repair_state_a2";
    const db = await freshDb(dbName);
    await applyFiles(db, [...ALREADY_APPLIED, "0002_report_moderation.sql"]);
    expect((await snapshot(db)).tables).toHaveLength(45);
    const run = runScript({ [REPAIR_GUARD_ENV]: "1", [REPAIR_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    expect(run.out).toContain("الحالة: A2 — مطابقة تمامًا");
    expect(run.out).toContain("التطبيق: 16 ملفًا");
    for (const file of PENDING_FILES_A2) expect(run.out).toContain(`${file} ✅`);
    expect(run.out).not.toContain("0002_report_moderation.sql ✅"); // لا يُعاد تطبيقه أبدًا
    expect(run.out).toContain("النتيجة: نجح ✅");
    expect(compare(await snapshot(db), STATE_B)).toEqual([]);
    await db.end();
  });

  it("تشغيل ثانٍ على القاعدة الناتجة من A2 → «جاهزة مسبقاً» بنجاح بلا أي تغيير", async () => {
    const db = postgres(urlFor("repair_state_a2"), { max: 1 });
    const before = await snapshot(db);
    const run = runScript({ [REPAIR_GUARD_ENV]: "1", [REPAIR_URL_ENV]: urlFor("repair_state_a2") });
    expect(run.status).toBe(0);
    expect(run.out).toContain("القاعدة جاهزة، ما في داعي لأي إشي");
    expect(run.out).toContain("النتيجة: جاهزة مسبقاً ✅");
    expect(await snapshot(db)).toEqual(before);
    await db.end();
  });

  it("حالة غريبة (جدول من 0001 محذوف) → توقف فوري بلا أي تغيير وتقرير بالناقص بالضبط", async () => {
    const dbName = "repair_weird";
    const db = await freshDb(dbName);
    await applyFiles(db, ALREADY_APPLIED);
    await db`drop table oauth_flow`;
    const before = await snapshot(db);
    const run = runScript({ [REPAIR_GUARD_ENV]: "1", [REPAIR_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(1);
    expect(run.out).toContain("حالة قاعدة غير متوقعة");
    expect(run.out).toContain("oauth_flow");
    expect(run.out).toContain("لم يغيّر السكربت أي شيء");
    expect(await snapshot(db)).toEqual(before);
    await db.end();
  });

  it("ملف يفشل بالنص → لا يُطبَّق منه شيء (تراجع معاملته) والتوقف قبل ما بعده", async () => {
    const dbName = "repair_poison";
    const db = await freshDb(dbName);
    await applyFiles(db, ALREADY_APPLIED);
    const dir = mkdtempSync(path.join(os.tmpdir(), "repair-migs-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    expect(readdirSync(dir).filter(f => f.endsWith(".sql"))).toHaveLength(20);
    const victim = path.join(dir, "0010_delivery_product.sql");
    writeFileSync(
      victim,
      `${readFileSync(victim, "utf8")}\nCREATE TABLE zz_repair_probe(id int);\nSELECT 1/0;\n`,
      "utf8",
    );
    const run = runScript({
      [REPAIR_GUARD_ENV]: "1",
      [REPAIR_URL_ENV]: urlFor(dbName),
      [REPAIR_MIGRATIONS_DIR_ENV]: dir,
    });
    rmSync(dir, { recursive: true, force: true });
    expect(run.status).toBe(1);
    expect(run.out).toContain("0010_delivery_product.sql ❌");
    expect(run.out).toContain("code: 22012"); // SQLSTATE لقسمة الصفر — مستقل عن لغة الخادم
    expect(run.out).toContain("لم يُطبَّق من هذا الملف أي شيء");
    const tables = (await db`select tablename from pg_tables where schemaname = 'public' order by 1`).map(
      row => row.tablename,
    );
    expect(tables).not.toContain("zz_repair_probe"); // تراجع المعاملة كاملًا
    expect(tables).not.toContain("recipient_data_consent"); // حتى ما قبل الفشل داخل الملف نفسه
    expect(tables).toContain("manage_owner_link"); // 0003 طبُّقت وبقيت
    expect(tables).toContain("market_phone_reveal"); // 0008 طبُّقت وبقيت
    expect(tables).not.toContain("ask_consent"); // 0016 لم تُصل أصلًا
    const probe = await db`select count(*)::int as n from information_schema.columns
      where table_name = 'delivery_request' and column_name = 'load_class'`;
    expect(probe[0].n).toBe(0); // حتى أوامر الملف قبل الفشل تراجعت معه
    await db.end();
  });

  it("ملف يفشل بالنص في مسار A2 أيضًا → لا يُطبَّق منه شيء (تراجع معاملته) والتوقف قبل ما بعده", async () => {
    const dbName = "repair_poison_a2";
    const db = await freshDb(dbName);
    await applyFiles(db, [...ALREADY_APPLIED, "0002_report_moderation.sql"]);
    const dir = mkdtempSync(path.join(os.tmpdir(), "repair-migs-a2-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    const victim = path.join(dir, "0013_admin_panel.sql");
    writeFileSync(
      victim,
      `${readFileSync(victim, "utf8")}\nCREATE TABLE zz_repair_probe_a2(id int);\nSELECT 1/0;\n`,
      "utf8",
    );
    const run = runScript({
      [REPAIR_GUARD_ENV]: "1",
      [REPAIR_URL_ENV]: urlFor(dbName),
      [REPAIR_MIGRATIONS_DIR_ENV]: dir,
    });
    rmSync(dir, { recursive: true, force: true });
    expect(run.status).toBe(1);
    expect(run.out).toContain("0013_admin_panel.sql ❌");
    expect(run.out).toContain("code: 22012"); // SQLSTATE لقسمة الصفر — مستقل عن لغة الخادم
    expect(run.out).toContain("لم يُطبَّق من هذا الملف أي شيء");
    expect(run.out).not.toContain("0002_report_moderation.sql ✅"); // مسار A2 لا يعيد 0002
    const tables = (await db`select tablename from pg_tables where schemaname = 'public' order by 1`).map(
      row => row.tablename,
    );
    expect(tables).not.toContain("zz_repair_probe_a2"); // تراجع المعاملة كاملًا
    expect(tables).not.toContain("ask_consent"); // 0016 لم تُصل أصلًا
    expect(tables).toContain("manage_migration"); // 0005 طبُّقت وبقيت
    await db.end();
  });

  it("بدون المتغير الصريح → يرفض قبل أي اتصال (فشل مغلق)", async () => {
    const run = runScript({ [REPAIR_URL_ENV]: "postgres://nowhere.example.invalid/db" });
    expect(run.status).toBe(1);
    expect(run.out).toContain("رفض:");
    expect(run.out).toContain(REPAIR_GUARD_ENV);
    expect(run.out).not.toContain("الاتصال:");
    expect(run.out).not.toContain("الحالة الحالية:");
  });

  it("الرابط لا يظهر في أي مخرج أبدًا — لا في النجاح ولا في الفشل", async () => {
    const host = new URL(adminUrl()).host;
    const ok = runScript({
      [REPAIR_GUARD_ENV]: "1",
      [REPAIR_URL_ENV]: urlFor("repair_state_a", SENTINEL_PASSWORD),
    });
    expect(ok.status).toBe(0);
    // رابط فاشل بكلمة سر حارسة — يُبنى وقت التشغيل (حارس الأسرار يمنع الصيغة الحرفية في المصدر)
    const badUrl = new URL(adminUrl());
    badUrl.password = SENTINEL_PASSWORD;
    badUrl.hostname = "127.0.0.1";
    badUrl.port = "1";
    badUrl.pathname = "/sentinel_db_name9";
    const bad = runScript({
      [REPAIR_GUARD_ENV]: "1",
      [REPAIR_URL_ENV]: badUrl.toString(),
    });
    expect(bad.status).toBe(1);
    for (const run of [ok, bad]) {
      expect(run.out).not.toContain(SENTINEL_PASSWORD);
      expect(run.out).not.toContain("sentinel_db_name9");
      expect(run.out).not.toContain("postgres://");
      expect(run.out).not.toContain(host);
      expect(run.out).not.toContain("127.0.0.1:1");
    }
  });

  it("اللقطة مستقلة عن نسخة PostgreSQL: قيود contype ‹n› (18 حصرًا) مرشّحة من قيود اللقطة دائمًا", async () => {
    const db = await freshDb("repair_version_filter");
    await applyFiles(db, ALREADY_APPLIED);
    const snap = await snapshot(db);
    const nonNull = await db`select conname from pg_constraint
      where connamespace = 'public'::regnamespace and contype <> 'n' order by 1`;
    expect(Object.keys(snap.constraints).sort()).toEqual(nonNull.map(row => row.conname).sort());
    const recorded = await db`select count(*)::int as n from pg_constraint
      where connamespace = 'public'::regnamespace and contype = 'n'`;
    const versionNum = (await db`select current_setting('server_version_num')::int as num`)[0].num;
    if (versionNum >= 180000) {
      // PostgreSQL 18 يسجّل قيود NOT NULL بأسماء آلية ‹table_column_not_null› — فوجودها
      // الفعلي هنا يثبت أن الترشيح في snapshot هو ما يوحّد النتيجة مع 17 (لا غيابها)
      expect(recorded[0].n).toBeGreaterThan(0);
    } else {
      expect(recorded[0].n).toBe(0); // 17 لا يسجّلها أصلًا — نفس النتيجة على النسختين
    }
    await db.end();
  });

  it("عينة مانج v2 الأساسية تعمل على القاعدة الناتجة نفسها (عبر العامل الحقيقي)", async () => {
    const db = postgres(repairedUrl, { max: 1 });
    await db`INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES ('rate.limits', ${JSON.stringify(
      {
        submissionsPerDay: 1000,
        imagesPerDay: 1000,
        reportsPerDay: 1000,
        guestReadsPerMinute: 100000,
        authStartsPerMinute: 100000,
      },
    )}, 1, 'db-repair-neon.test')`;
    const worker = await startWorker({ bindings: { DB: { connectionString: repairedUrl } } });
    try {
      const session = await signInAs(worker, {
        sub: `repair-${Math.random().toString(36).slice(2, 10)}`,
        email: `repair-${Math.random().toString(36).slice(2, 10)}@example.com`,
      });
      const cookie = session.cookieHeader;
      const setup = await apiPost(worker, cookie, "/api/manage-v2/setup", {
        requestId: `repair-${crypto.randomUUID()}`,
        projectName: "مشروع الإصلاح",
        boxes: [
          { kind: "cash", opening: { openingFils: 200_000 } },
          { kind: "account", opening: { openingFils: 0 } },
        ],
      });
      expect(setup.status).toBe(200);
      const projectId = (await setup.json()).projectId;
      const productId = crypto.randomUUID();
      const product = await apiPost(worker, cookie, "/api/manage-v2/products", {
        projectId,
        productId,
        name: "منسف",
        unitPriceFils: 25_000,
        components: [{ name: "لحم", costFils: 18_000 }],
      });
      expect(product.status).toBe(200);
      const sale = await apiPost(worker, cookie, "/api/manage-v2/sale-create", {
        requestId: `repair-${crypto.randomUUID()}`,
        projectId,
        lines: [{ productId, quantityMilli: 1000 }],
        plannedDeliveryOn: localDatePlusDays(ammanDateString(Date.now()), 1),
        customerName: "سامي",
        finalPriceFils: 25_000,
      });
      expect(sale.status).toBe(200);
      const saleId = (await sale.json()).result.data.saleId;
      const deliver = await apiPost(worker, cookie, "/api/manage-v2/deliver", {
        requestId: `repair-${crypto.randomUUID()}`,
        projectId,
        saleId,
        collection: { amountFils: 25_000, box: "cash" },
      });
      expect(deliver.status).toBe(200);
      const expense = await apiPost(worker, cookie, "/api/manage-v2/expense", {
        requestId: `repair-${crypto.randomUUID()}`,
        projectId,
        amountFils: 3_000,
        category: "materials_packaging",
        payment: { type: "credit" },
        supplierName: "محل الأدوات",
      });
      expect(expense.status).toBe(200);
      for (const table of ["operation", "ledger_entry", "ledger_posting", "manage_v2_idempotency"]) {
        const rows = await db.unsafe(`select count(*)::int as n from ${table} where project_id = $1`, [
          projectId,
        ]);
        expect(Number(rows[0].n)).toBeGreaterThan(0); // §3 حقيقية على القاعدة الناتجة من الإصلاح
      }
    } finally {
      await worker.close();
      await db.end();
    }
  });
});
