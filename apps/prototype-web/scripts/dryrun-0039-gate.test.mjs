/**
 * بوابة أمر ما قبل الإطلاق النهائية (§2 من الأمر): db:migrate --dry-run
 * يُظهر آخر ترحيل وحده ناقصًا — قاعدة PostgreSQL محلية تُرحَّل بالأداة
 * الحقيقية إلى ما قبل الأخير (مجلد مؤقت بلا الأخير)، ثم الأداة الحقيقية
 * بوضع التجربة بالمجلد الكامل تطبعه وحده (قراءة فقط). كانت البوابة على
 * 0039 (أمر ما قبل الإطلاق) وتتبع آخر ترحيل مع كل إضافة: 0052 الآن (د5 أمر
 * phase3-general — 27/12/2026؛ وكانت 0049 لصورتي المشروع والشخص د4 — 27/12/2026). التطبيق الحقيقي على Neon بيد
 * المالك وحده (دمج التمويل: 0050_sale_title.sql دخل — 52 ملفاً آخرها 0052).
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
  it("قاعدة مُرحّلة بالأداة إلى 48/49 → --dry-run يطبع 0052 وحده ولا يغيّر شيئًا", async () => {
    /* د5 أمر phase3-general (27/12/2026): آخر ترحيل صار 0052 —
     * البوابة تتبع الأخير دائماً. */
    expect(ALL_FILES).toHaveLength(
      61 /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 31/12/2026 (DOC-078/WS-276): 60→61 — ترحيل 0060_ask_assistant قبل 0061 (0061 يبقى الأخير). */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */,
    ); /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054 من فرعنا يكمل القائمة فآخر ترحيل 0057 عند الفهرس 56. */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 49→52 — ترحيلا السوق 0051 و0052 وترحيل التمويل 0050 فوق ترحيلات العموم. */ /* د5 أمر phase3-general (27/12/2026): 48→49 — تفضيلات الإشعارات (0052). */ /* د4 أمر phase3-general (27/12/2026): 47→48 — صورتا المشروع والشخص (0049). */ /* M-12 أمر phase3-general (27/12/2026): 46→47 — جدول إعدادات الحساب الواحد (0047). */ /* M-06 أمر phase3-general (27/12/2026): 45→46 — ربط المشروع الواحد (0046). */ /* market-part1 (مراجعة PR #477): 41→45 — ترحيلات 0042-0045. */
    expect(ALL_FILES[60]).toBe(
      "0061_project_wipe_permission.sql",
    ); /* أمر «اسأل مايكرو» 31/12/2026 (DOC-078): 0060 يدخل قبله فالأخير عند الفهرس 60. */ /* أمر «المكونات المحفوظة» 31/12/2026: الأخير صار 0059 عند الفهرس 58. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: الأخير 0058 عند الفهرس 57. */ /* نق11 (أمر manage-batch-a): الأخير 0055 — 54 ملفاً */ /* كان الأخير 0052 بعد الدمجين */
    /* مجلد مؤقت بلا الأخير — تُرحَّل به قاعدة محلية جديدة إلى 48 بالأداة الحقيقية */
    const dir = mkdtempSync(path.join(os.tmpdir(), "prelaunch-39-migs-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    rmSync(
      path.join(dir, "0061_project_wipe_permission.sql"),
    ); /* آخر حقيقية — البوابة تتبعها (أمر «المكونات المحفوظة» 31/12/2026) */
    const admin = postgres(adminUrl(), { max: 1 });
    await admin`drop database if exists ${admin(DB_NAME)}`;
    await admin`create database ${admin(DB_NAME)}`;
    await admin.end();
    const url = urlFor(DB_NAME);
    const migrate39 = runTool([], url, dir);
    /* الملفات الـ48 تُطبّق وتُسجّل (كل ملف بمعاملته)؛ التحقق النهائي للأداة
     * يقارن بالحالة الكاملة المتوقعة (49) فيفشل عمدًا هنا — بتصميم الأداة؛
     * المطلوب لدليل البوابة: السجل = 48 والمخرج أثبت تطبيقها كلها. */
    console.log(
      "=== MIGRATE-39 OUTPUT (tail) ===\n" +
        migrate39.out.split("\n").slice(-6).join("\n") +
        "\n=== END 39 ===",
    );
    expect(migrate39.out).toContain("0048_account_photos.sql ✅");
    /* dry-run بالمجلد الكامل (49 ملفًا): 0049 وحده ناقصًا */
    const dry = runTool(["--dry-run"], url, MIG_DIR);
    console.log("=== DRY-RUN GATE OUTPUT ===\n" + dry.out + "=== END ===");
    expect(dry.status).toBe(0);
    expect(dry.out).toContain("--dry-run");
    expect(dry.out).toContain("ستُطبَّق 1 ملفًا ناقصًا");
    expect(dry.out).toContain("0061_project_wipe_permission.sql (سيُطبَّق)");
    expect(dry.out).toContain("لم يتغير شيء");
    expect(dry.out).not.toContain("0040_manage_v2");
    /* قراءة فقط: السجل ما زال 48 بعد التشغيل التجريبي */
    const db = postgres(url, { max: 1 });
    const rows = await db`SELECT COUNT(*)::int AS n FROM schema_migrations`;
    await db.end();
    expect(rows[0].n).toBe(
      60 /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 31/12/2026 (DOC-078/WS-276): 59→60 — ترحيل 0060 قبل 0061. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 57→58 — 59 ملفًا أُخرِج الأخير. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 56→57 — 58 ملفًا أُخرِج الأخير. */,
    ); /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 57-1=56 بعد حذف الأخير (0054 من فرعنا جعل الكل 57). */ /* نق1 (أمر manage-batch-a 28/12/2026): 56-1=55 بعد حذف الأخير (0057) من المجلد المؤقت. */ /* نق12: 55-1=54. */ /* نق11: 54-1=53. */ /* سوق-73: 53-1=52. */ /* دمج الأمرين: 48→51 — ترحيلا السوق وترحيل التمويل فوق العموم. */ /* د5: 47→48. */ /* د4: 46→47. */ /* M-12: 45→46. */ /* M-06: 44→45. */ /* market-part1: 40→44. */
    rmSync(dir, { recursive: true, force: true });
  });
});
