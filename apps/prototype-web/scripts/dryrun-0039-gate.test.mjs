/**
 * بوابة أمر ما قبل الإطلاق النهائية (§2 من الأمر): db:migrate --dry-run
 * يُظهر آخر ترحيل وحده ناقصًا — قاعدة PostgreSQL محلية تُرحَّل بالأداة
 * الحقيقية إلى ما قبل الأخير (مجلد مؤقت بلا الأخير)، ثم الأداة الحقيقية
 * بوضع التجربة بالمجلد الكامل تطبعه وحده (قراءة فقط). كانت البوابة على
 * 0039 (أمر ما قبل الإطلاق) وتتبع آخر ترحيل مع كل إضافة: 0050 الآن (ق2 أمر
 * المرحلة 3 المالية — 27/12/2026؛ وكانت 0045 لسوق-32 أمر market-part1). التطبيق الحقيقي على Neon بيد
 * المالك وحده (MICRO_DB_URL سرّ لا يُخزن في المستودع — §0.2).
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const MIG_DIR = path.join(import.meta.dirname, "..", "worker", "db", "migrations-pg");
const SCRIPT = path.join(import.meta.dirname, "db-migrate.mjs");
const ALL_FILES = readdirSync(MIG_DIR)
  .filter(f => f.endsWith(".sql"))
  .sort();
const DB_NAME = "prelaunch_dryrun_gate";

function adminUrl() {
  const value = process.env.MICRO_TEST_PG_CONNECTION;
  if (!value) throw new Error("MICRO_TEST_PG_CONNECTION is not set — run under vitest");
  return value;
}

function urlFor(dbName) {
  const parsed = new URL(adminUrl());
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function runTool(args, url, dir) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      MICRO_DB_MIGRATE: "1",
      MICRO_DB_URL: url,
      MICRO_MIGRATIONS_DIR: dir,
    },
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

describe("بوابة dry-run: يُظهر آخر ترحيل وحده ناقصًا", () => {
  it("قاعدة مُرحّلة بالأداة إلى 45/46 → --dry-run يطبع 0050 وحده ولا يغيّر شيئًا", async () => {
    /* سوق-5 أمر المرحلة 1-ب (25/12/2026): آخر ترحيل صار 0041 —
     * البوابة تتبع الأخير دائماً. */
    expect(ALL_FILES).toHaveLength(46); /* ق2 أمر المرحلة 3 المالية (27/12/2026، DOC-055): 45→46 — ترحيل عنوان الطلب 0050 فوق الفجوة المحجوزة 0046–0049. */ /* market-part1 (مراجعة PR #477): 41→45 — ترحيلات 0042-0045. */
    expect(ALL_FILES[45]).toBe("0050_sale_title.sql");
    /* مجلد مؤقت بلا الأخير — تُرحَّل به قاعدة محلية جديدة إلى 44 بالأداة الحقيقية */
    const dir = mkdtempSync(path.join(os.tmpdir(), "prelaunch-39-migs-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    rmSync(path.join(dir, "0050_sale_title.sql"));
    const admin = postgres(adminUrl(), { max: 1 });
    await admin`drop database if exists ${admin(DB_NAME)}`;
    await admin`create database ${admin(DB_NAME)}`;
    await admin.end();
    const url = urlFor(DB_NAME);
    const migrate39 = runTool([], url, dir);
    /* الملفات الـ40 تُطبّق وتُسجّل (كل ملف بمعاملته)؛ التحقق النهائي للأداة
     * يقارن بالحالة الكاملة المتوقعة (45) فيفشل عمدًا هنا — بتصميم الأداة؛
     * المطلوب لدليل البوابة: السجل = 44 والمخرج أثبت تطبيقها كلها. */
    console.log(
      "=== MIGRATE-39 OUTPUT (tail) ===\n" +
        migrate39.out.split("\n").slice(-6).join("\n") +
        "\n=== END 39 ===",
    );
    expect(migrate39.out).toContain("0040_manage_v2_payment_schedules.sql ✅");
    /* dry-run بالمجلد الكامل (45 ملفًا): 0045 وحده ناقصًا */
    const dry = runTool(["--dry-run"], url, MIG_DIR);
    console.log("=== DRY-RUN GATE OUTPUT ===\n" + dry.out + "=== END ===");
    expect(dry.status).toBe(0);
    expect(dry.out).toContain("--dry-run");
    expect(dry.out).toContain("ستُطبَّق 1 ملفًا ناقصًا");
    expect(dry.out).toContain("0050_sale_title.sql (سيُطبَّق)");
    expect(dry.out).toContain("لم يتغير شيء");
    expect(dry.out).not.toContain("0040_manage_v2");
    /* قراءة فقط: السجل ما زال 44 بعد التشغيل التجريبي */
    const db = postgres(url, { max: 1 });
    const rows = await db`SELECT COUNT(*)::int AS n FROM schema_migrations`;
    await db.end();
    expect(rows[0].n).toBe(45); /* ق2: 44→45. */ /* market-part1: 40→44. */
    rmSync(dir, { recursive: true, force: true });
  });
});
