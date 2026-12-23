/**
 * بوابة أمر ما قبل الإطلاق النهائية (§2 من الأمر): db:migrate --dry-run
 * يُظهر 0039 وحده ناقصًا — قاعدة PostgreSQL محلية تُرحَّل بالأداة الحقيقية
 * إلى 38 من 39 (مجلد مؤقت بلا 0039)، ثم الأداة الحقيقية بوضع التجربة
 * بالمجلد الكامل تطبع 0039 وحده (قراءة فقط). التطبيق الحقيقي على Neon
 * بيد المالك وحده (MICRO_DB_URL سرّ لا يُخزن في المستودع — §0.2).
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

describe("بوابة أمر ما قبل الإطلاق: dry-run يُظهر 0039 وحده ناقصًا", () => {
  it("قاعدة مُرحّلة بالأداة إلى 38/39 → --dry-run يطبع 0039 وحده ولا يغيّر شيئًا", async () => {
    expect(ALL_FILES).toHaveLength(39);
    expect(ALL_FILES[38]).toBe("0039_identity_deleted_at.sql");
    /* مجلد مؤقت بلا 0039 — تُرحَّل به قاعدة محلية جديدة إلى 38 بالأداة الحقيقية */
    const dir = mkdtempSync(path.join(os.tmpdir(), "prelaunch-38-migs-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    rmSync(path.join(dir, "0039_identity_deleted_at.sql"));
    const admin = postgres(adminUrl(), { max: 1 });
    await admin`drop database if exists ${admin(DB_NAME)}`;
    await admin`create database ${admin(DB_NAME)}`;
    await admin.end();
    const url = urlFor(DB_NAME);
    const migrate38 = runTool([], url, dir);
    /* الملفات الـ38 تُطبّق وتُسجّل (كل ملف بمعاملته)؛ التحقق النهائي للأداة
 * يقارن بالحالة الكاملة المتوقعة (39) فيفشل عمدًا هنا — بتصميم الأداة؛
 * المطلوب لدليل البوابة: السجل = 38 والمخرج أثبت تطبيقها كلها. */
    console.log("=== MIGRATE-38 OUTPUT (tail) ===\n" + migrate38.out.split("\n").slice(-6).join("\n") + "\n=== END 38 ===");
    expect(migrate38.out).toContain("0038_market_legacy_drop.sql ✅");
    /* dry-run بالمجلد الكامل (39 ملفًا): 0039 وحده ناقصًا */
    const dry = runTool(["--dry-run"], url, MIG_DIR);
    console.log("=== DRY-RUN GATE OUTPUT ===\n" + dry.out + "=== END ===");
    expect(dry.status).toBe(0);
    expect(dry.out).toContain("--dry-run");
    expect(dry.out).toContain("ستُطبَّق 1 ملفًا ناقصًا");
    expect(dry.out).toContain("0039_identity_deleted_at.sql (سيُطبَّق)");
    expect(dry.out).toContain("لم يتغير شيء");
    expect(dry.out).not.toContain("0038");
    /* قراءة فقط: السجل ما زال 38 بعد التشغيل التجريبي */
    const db = postgres(url, { max: 1 });
    const rows = await db`SELECT COUNT(*)::int AS n FROM schema_migrations`;
    await db.end();
    expect(rows[0].n).toBe(38);
    rmSync(dir, { recursive: true, force: true });
  });
});
