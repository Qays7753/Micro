/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 4): توحيد اسم المشروع عند
 * الربط في الترحيل 0046 — المصدر network_project.name فproject.name يوحَّد
 * عليه (الاسم فقط، بلا أي مبلغ). قاعدة PostgreSQL محلية تُرحَّل بالأداة
 * الحقيقية إلى ما قبل 0046 (مجلد مؤقت بلا 0046 وما بعده)، يُزرع مالك له
 * مشروع توصيل نشط باسم ومشروع مانج باسم آخر غير موصولين، ثم تُطبَّق
 * البقية بالأداة نفسها → الوصل يجري ويوحِّد الاسم على المصدر. (الترحيل لم
 * يُطبَّق على الإنتاج فيُعدَّل مباشرة — قرار المالك في أمر المراجعة.)
 */
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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
const DB_NAME = "r479_0046_name_unification";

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

describe("مراجعة PR #479 — الخطأ 4: ترحيل 0046 يوحّد الاسم عند الربط", () => {
  it("مالك بتوصيل (اسم أ) ومانج (اسم ب) غير موصولين → بعد 0046: project.name = أ", async () => {
    expect(ALL_FILES).toHaveLength(
      62 /* أمر «أقسام خارج نماذج المال» 2/1/2027 (WS-285): 61→62 — ترحيل 0062_problem_report_number بعد 0061. */ /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 31/12/2026 (DOC-078/WS-276): 60→61 — ترحيل 0060_ask_assistant قبل 0061 (0061 يبقى الأخير). */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */,
    ); /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يكمل 0001–0057. */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057؛ آخرها 0057. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055 (الفجوة 0054 محجوزة لفرع آخر). */ /* سوق-73: 52→53 — 0053؛ آخرها 0053 */ /* دمج التمويل: 51→52 — ترحيل 0050_sale_title.sql؛ آخرها 0052 */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 49→51 — ترحيلا السوق 0051 و0052 (سوق-50 وسوق-54 — DOC-056)؛ آخر ترحيل فعلياً 0052 والفجوة 0050 محجوزة لوكيل التمويل. */
    /* مجلد مؤقت بلا 0046 وما بعده — تُرحَّل به قاعدة محلية جديدة إلى 0045. */
    const dir = mkdtempSync(path.join(os.tmpdir(), "r479-46-migs-"));
    cpSync(MIG_DIR, dir, { recursive: true });
    for (const file of ALL_FILES.slice(45)) rmSync(path.join(dir, file));
    const admin = postgres(adminUrl(), { max: 1 });
    await admin`drop database if exists ${admin(DB_NAME)}`;
    await admin`create database ${admin(DB_NAME)}`;
    await admin.end();
    const url = urlFor(DB_NAME);
    const first = runTool([], url, dir);
    expect(first.out).toContain("0045_market_listing_view_identity.sql ✅");

    /* زرع الحالة قبل 0046: هوية + مشروع توصيل نشط (اسم أ) + مشروع مانج (اسم ب). */
    const seed = postgres(url, { max: 1 });
    const mangeId = crypto.randomUUID();
    await seed`INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at)
               VALUES ('idn_r479_46', 'sub_r479_46', 'r479-46@example.test', 1, 'مراجعة ٤٦', 1, 1)`;
    await seed`INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at)
               VALUES ('prj_r479_46_np', 'idn_r479_46', ${"اسم التوصيل قبل الوصل"}, TRUE, 1, 1, 1)`;
    await seed`INSERT INTO project (id, name, owner_account_id, created_at)
               VALUES (${mangeId}, ${"اسم مانج المختلف"}, 'idn_r479_46', now())`;
    await seed.end();

    /* البقية بالأداة الحقيقية بالمجلد الكامل → 0046 يصل ويوحّد الاسم. */
    const second = runTool([], url, MIG_DIR);
    expect(second.status).toBe(0);
    expect(second.out).toContain("0046_delivery_manage_project_link.sql ✅");

    const check = postgres(url, { max: 1 });
    const link =
      await check`SELECT manage_project_id, name AS unified_name FROM network_project WHERE id = 'prj_r479_46_np'`;
    expect(link[0].manage_project_id).toBe(mangeId);
    expect(link[0].unified_name).toBe("اسم التوصيل قبل الوصل");
    const manage = await check`SELECT name FROM project WHERE id = ${mangeId}`;
    expect(manage[0].name).toBe("اسم التوصيل قبل الوصل");
    await check.end();
    rmSync(dir, { recursive: true, force: true });
  });
});
