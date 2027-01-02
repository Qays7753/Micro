/**
 * اختبار أداة التحديثات الدائمة db:migrate (scripts/db-migrate.mjs) على
 * PostgreSQL حقيقي للاختبارات (pg-test-server.mjs / MICRO_TEST_PG_CONNECTION —
 * شغّل الملف نفسه فوق 17 وفوق 18: كل اختباراته يجب أن تنجح على النسختين):
 *
 *  0) بيانات الحالة الكاملة المتوقعة (B) تُشتق من ملفات الهجرات الحية
 *     وتُقارن حرفيًا (وأي ملف هجرة يحوي BEGIN/COMMIT يُفشل الاختبار — ضمان
 *     المعاملة الواحدة لكل ملف) — فأي تعديل لاحق على الهجرات يُفشل الاختبار.
 *  1) قاعدة بحالة B بالضبط (كل الهجرات الحالية مطبقة) **بلا سجل** (واقع قاعدة
 *     Neon الحالية) → تعرّف أول تشغيل: تسجيل الـ62 كلها بلا تطبيق أي شيء،
 *     ولا يتغير أي شيء في المخطط (غير جدول السجل نفسه).
 *  2) تشغيل ثانٍ على نفس القاعدة → «النتيجة: القاعدة محدّثة، ما في إشي جديد ✅».
 *  3) قاعدة فارغة → يطبّق كل الملفات الـ62 بترتيب أسمائها ويسجّلها،
 *     والقاعدة تصير B مطابقة تمامًا.
 *  4) ملف هجرة وهمي جديد (0050) → يطبّقه هو حصرًا ويسجّله، والـ49
 *     المسجّلة لا يعاد تطبيقها ولا يتغير غيره (جدول واحد جديد بالضبط).
 *  5) حالة غريبة بلا سجل (الحالة A: 0001+0018+0019 فقط؛ وبعدها B ناقصة
 *     جدولًا) → توقف فوري بلا أي تغيير (ولا ينشئ جدول السجل أصلًا) مع
 *     تقرير بالناقص بالضبط.
 *  6) ملف يفشل بالنص (سم محقون في 0010 فوق قاعدة فارغة) → 0001–0009 تطبّق
 *     وتُسجّل، ولا يُطبَّق من 0010 شيء أصلًا (تراجع المعاملة الواحدة) والتوقف
 *     قبل ما بعده، والخطأ كامل في المخرجات.
 *  7) ملف مطبق تغيّر محتواه (تعليق في 0002 يغيّر البصمة بلا تغيير المخطط)
 *     → توقف وتحذير ولا يُطبَّق أي شيء والسجل والمخطط كما هما.
 *  8) بدون المتغير الصريح MICRO_DB_MIGRATE → يرفض قبل أي اتصال (بوابة
 *     فاشلة مغلقة).
 *  9) الرابط لا يظهر في أي مخرج أبدًا — لا في النجاح ولا في الفشل.
 * 10) فحص النشر (MICRO_SITE_URL): وسم micro-app-identity يُقرأ ويقارن بآخر
 *     commit على main (MICRO_EXPECTED_COMMIT) — تطابق ✅ وخلافه فشل للتشغيل.
 * 11) --dry-run (المهمة 7 — 10/12/2026): قراءة فقط تطبع ما سيُطبَّق بلا أي
 *     تطبيق ولا إنشاء سجل ولا تغيير في المخطط — على قاعدة فارغة (ثم ينجح
 *     التشغيل الحقيقي بعدها) وعلى قاعدة بسجل ناقص (ويبقى السجل كما هو).
 */
import { spawnSync } from "node:child_process";
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import postgres from "postgres";
import {
  DRY_RUN_FLAG,
  MIGRATE_GUARD_ENV,
  MIGRATE_MIGRATIONS_DIR_ENV,
  MIGRATE_URL_ENV,
  STATE_B,
  checksumOf,
  compare,
  snapshot,
} from "./db-migrate.mjs";

const SCRIPT = path.join(import.meta.dirname, "db-migrate.mjs");
const MIG_DIR = path.join(import.meta.dirname, "..", "worker", "db", "migrations-pg");
const ALL_FILES = readdirSync(MIG_DIR)
  .filter(file => file.endsWith(".sql"))
  .sort();
const A_FILES = ["0001_init.sql", "0018_manage_v2_schema.sql", "0019_manage_v2_idempotency.sql"];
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

/** تشغيل الأداة الحقيقية كعملية مستقلة (بوابة/كود خروج/مخرجات كما هي). */
function runTool(overrides) {
  const result = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: { ...process.env, ...overrides },
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** تشغيل الأداة بمعاملات إضافية (وضع --dry-run) كعملية مستقلة. */
function runToolArgs(args, overrides) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...overrides },
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** تشغيل الأداة كعملية مستقلة غير محجوبة — لسيناريو فحص النشر: الخادم يعيش في
 * هذه العملية، فلو حُجب حدثها بspawnSync لتعذر الرد على نداء الأداة حتى
 * انتهاء مهلته (مأزق حتمي)، لذا الاختبار يشغّلها بexecFile غير المحجوب. */
async function runToolAsync(overrides) {
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [SCRIPT], {
      encoding: "utf8",
      env: { ...process.env, ...overrides },
    });
    return { status: 0, out: `${stdout ?? ""}${stderr ?? ""}` };
  } catch (error) {
    return { status: error.code ?? 1, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

/** مجلد هجرات مؤقت (نسخة كاملة) لتعديلات السيناريوهات. */
function tempMigrationsDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "db-migrate-migs-"));
  cpSync(MIG_DIR, dir, { recursive: true });
  expect(readdirSync(dir).filter(f => f.endsWith(".sql"))).toHaveLength(ALL_FILES.length);
  return dir;
}

describe("أداة التحديثات الدائمة db:migrate (db-migrate.mjs)", () => {
  it("بيانات الحالة الكاملة (B) مشتقة حرفيًا من ملفات الهجرات الحية، ولا هجرة تحوي أوامر معاملات", async () => {
    const db = await freshDb("migrate_expected_b");
    await applyFiles(db, ALL_FILES);
    const snap = await snapshot(db);
    expect(snap.tables).toHaveLength(
      85 /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 80→85 — ترحيل 0060 (خمسة جداول: ask_memory وask_improvement_question وask_usage_total وask_call_log وask_settings). */ /* أمر «المكونات المحفوظة» 31/12/2026: 79→80 — ترحيل 0059 (جدول saved_component). */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 78→79 — ترحيل 0058 (جدول user_problem_report). */,
    ); /* ح3 أمر pre-trial-hardening (28/12/2026): 77→78 — جدول أعطال الشاشات (0054). */ /* سوق-32 أمر market-part1 (26/12/2026): 74→75 — جدول مشاهدات المسجل اليومية (0045). */ /* أمر مواعيد الدفع (24/12/2026 — أمر منطق «الطلبات» الجزء 3، DOC-046): 72→74 — جدولا payment_schedule وpayment_occurrence. */ /* الموجة 8: 79→72 — إسقاط مخطط السوق القديم السبعة (0038 — أمر wave-8.md الخطوة 4). */ /* الموجة 7: 78→79 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 3: 78 كما هي — محذوف جدول 0032 (التوحيد MK-15) + جدول حالة السوق mk_user_market_state. */ /* الموجة 2: 77→78 — جدول أحداث التواصل 0032. */ /* الموجة 0: 58→77 — جداول mk_* التسعة عشر في 0029. */ /* 4ب: 70→58 — إسقاط مخطط v1 (12 جدولاً) في 0027. */ /* 4أ: 69→70 — delivery_proposal. */
    expect(compare(snap, STATE_B)).toEqual([]);
    // ضمان المعاملة الواحدة لكل ملف: لا هجرة تحوي BEGIN/COMMIT/ROLLBACK
    for (const file of ALL_FILES) {
      const content = readFileSync(path.join(MIG_DIR, file), "utf8");
      expect(
        /^\s*(begin|commit|rollback|start transaction)[;\s]/im.test(content),
        `${file} يحوي أمر معاملة لا يعمل داخل معاملة الأداة`,
      ).toBe(false);
    }
    await db.end();
  });

  let migratedUrl = "";

  it("قاعدة بحالة B بالضبط بلا سجل (واقع Neon) → تسجيل الـ61 بلا تطبيق أي شيء وبلا أي تغيير بالمخطط", async () => {
    /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */
    const dbName = "migrate_adopt_b";
    const db = await freshDb(dbName);
    await applyFiles(db, ALL_FILES);
    const before = await snapshot(db);
    expect(before.tables).toHaveLength(
      85 /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 80→85 — ترحيل 0060 (خمسة جداول: ask_memory وask_improvement_question وask_usage_total وask_call_log وask_settings). */ /* أمر «المكونات المحفوظة» 31/12/2026: 79→80 — ترحيل 0059 (جدول saved_component). */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 78→79 — ترحيل 0058. */,
    ); /* ح3 أمر pre-trial-hardening (28/12/2026): 77→78 — جدول أعطال الشاشات (0054). */ /* سوق-32: +جدول 0045. */ /* أمر مواعيد الدفع (24/12/2026 — أمر منطق «الطلبات» الجزء 3، DOC-046): 72→74 — جدولا payment_schedule وpayment_occurrence. */ /* الموجة 8: 79→72 — إسقاط مخطط السوق القديم السبعة (0038). */ /* الموجة 7: 78→79 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 3: 78 كما هي (−محذوف 0032 +حالة السوق). */ /* الموجة 2: 77→78 — أحداث التواصل 0032. */ /* الموجة 0: 58→77 — جداول mk_* في 0029. */ /* 4ب: 70→58. */ /* 4أ: 69→70. */
    const run = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    expect(run.out).toContain("PostgreSQL");
    expect(run.out).toContain("تعرّف أول تشغيل: كل الهجرات الحالية مطبقة بالفعل");
    expect(run.out).toContain("بلا تطبيق أي شيء");
    expect(run.out).toContain("النتيجة: نجح ✅");
    // السجل: الملفات الـ24 كلها ببصماتها الحقيقية ووقت تطبيق غير فارغ
    const rows = await db`select filename, checksum, applied_at from schema_migrations order by filename`;
    expect(rows).toHaveLength(
      62 /* أمر «أقسام خارج نماذج المال» 2/1/2027: 61→62 — ترحيل 0062 (رقم البلاغ). */ /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 60→61 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057_sale_time_and_duration. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053_market_settings_dedupe. */ /* دمج التمويل: 51→52 — 0050_sale_title. */,
    ); /* د5 أمر phase3-general (27/12/2026): 48→49 — جدول تفضيلات الإشعارات (0049). */ /* د4 أمر phase3-general (27/12/2026): 47→48 — عمودا صورتي المشروع والشخص (0048). */ /* M-12 أمر phase3-general (27/12/2026): 46→47 — جدول إعدادات الحساب الواحد (0047). */ /* M-06 أمر phase3-general (27/12/2026): 45→46 — ربط المشروع الواحد manage_project_id (0046). */ /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */ /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — حالة ما قبل الإيقاف الإداري status_before_suspension (0042). */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 39→40 — جدولا المواعيد 0040. */ /* أمر ما قبل الإطلاق 4.1: 38→39 — شاهد قبر الهوية deleted_at (0039). */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات (علم S-10 ونوع وثيقة التوثيق). */ /* الموجة 5: 34→35 — إعلاناتي (مفتاح منع تكرار تنبيهات الحداثة). */ /* الموجة 4: 33→34 — محرر السوق (بصمة المحتوى والحد). */ /* الموجة 3: 32→33 — تفاصيل السوق وحذف جدول 0032 (MK-15). */ /* الموجة 2: 31→32 — أحداث التواصل 0032. */ /* الموجة 1: 30→31 — ترحيل بداية الترقيم 0031. */ /* الموجة 0: 28→30 — ترحيلا السوق 0029 و0030. */ /* 4ج: 27→28 — شواهد قبر المشروع الموحد. */ /* 4ب: 26→27 — هجرة إزالة القديم. */ /* 4أ: 25→26 — هجرة الجزء 4أ. */
    expect(rows.map(row => row.filename)).toEqual(ALL_FILES);
    for (const row of rows)
      expect(row.checksum).toBe(checksumOf(readFileSync(path.join(MIG_DIR, row.filename), "utf8")));
    expect(
      (await db`select count(*)::int as n from schema_migrations where applied_at is not null`)[0].n,
    ).toBe(
      62 /* أمر «أقسام خارج نماذج المال» 2/1/2027: 61→62 — ترحيل 0062 (رقم البلاغ). */ /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 60→61 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057_sale_time_and_duration. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053_market_settings_dedupe. */ /* دمج التمويل: 51→52 — 0050_sale_title. */,
    ); /* د5 أمر phase3-general (27/12/2026): 48→49 — جدول تفضيلات الإشعارات (0049). */ /* د4 أمر phase3-general (27/12/2026): 47→48 — عمودا صورتي المشروع والشخص (0048). */ /* M-12 أمر phase3-general (27/12/2026): 46→47 — جدول إعدادات الحساب الواحد (0047). */ /* M-06 أمر phase3-general (27/12/2026): 45→46 — ربط المشروع الواحد manage_project_id (0046). */ /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */ /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — ترحيل 0042. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 39→40 — جدولا المواعيد 0040. */ /* أمر ما قبل الإطلاق 4.1: 38→39 — شاهد قبر الهوية deleted_at (0039). */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038). */ /* الموجة 7: 36→37 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات. */ /* الموجة 5: 34→35. */ /* الموجة 4: 33→34. */ /* الموجة 3: 32→33. */ /* الموجة 2: 31→32 — أحداث التواصل 0032. */ /* الموجة 1: 30→31. */ /* الموجة 0: 28→30. */ /* 4ج: 27→28. */ /* 4ب: 26→27. */ /* 4أ: 25→26. */
    // المخطط كما هو حرفيًا (اللقطة تستثني جدول السجل وحده)
    expect(await snapshot(db)).toEqual(before);
    const extra = await db`select tablename from pg_tables
      where schemaname = 'public' and tablename <> all(${before.tables}) order by 1`;
    expect(extra.map(row => row.tablename)).toEqual(["schema_migrations"]);
    await db.end();
    migratedUrl = urlFor(dbName);
  });

  it("تشغيل ثانٍ على نفس القاعدة → «القاعدة محدّثة، ما في إشي جديد ✅» بلا أي تغيير", async () => {
    const db = postgres(migratedUrl, { max: 1 });
    const before = await snapshot(db);
    const run = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: migratedUrl });
    expect(run.status).toBe(0);
    expect(run.out).toContain("ما في ملفات ناقصة — القاعدة محدّثة.");
    expect(run.out).toContain("فحص النشر: لم يُطلب");
    expect(run.out).toContain("النتيجة: القاعدة محدّثة، ما في إشي جديد ✅");
    expect(await snapshot(db)).toEqual(before);
    expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(
      62 /* أمر «أقسام خارج نماذج المال» 2/1/2027: 61→62 — ترحيل 0062 (رقم البلاغ). */ /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 60→61 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057_sale_time_and_duration. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053_market_settings_dedupe. */ /* دمج التمويل: 51→52 — 0050_sale_title. */,
    ); /* سوق-50 أمر باقي السوق (27/12/2026): 46→47 — ترحيل 0051 (ترتيب البلاطات). */ /* سوق-54 أمر باقي السوق (27/12/2026): 45→46 — ترحيل 0052 (price_changed_at). */ /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */ /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — ترحيل 0042. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 39→40 — جدولا المواعيد 0040. */ /* أمر ما قبل الإطلاق 4.1: 38→39 — شاهد قبر الهوية deleted_at (0039). */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038). */ /* الموجة 7: 36→37 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات. */ /* الموجة 5: 34→35 — إعلاناتي (مفتاح منع تكرار الحداثة). */ /* الموجة 4: 33→34. */ /* الموجة 3: 32→33. */ /* الموجة 2: 31→32 — أحداث التواصل 0032. */ /* الموجة 1: 30→31 — ترحيل بداية الترقيم 0031. */ /* الموجة 0: 28→30. */ /* 4ج: 27→28. */ /* 4ب: 26→27. */ /* 4أ: 25→26. */
    await db.end();
  });

  it("قاعدة فارغة → يطبّق كل الملفات الـ62 بترتيب أسمائها ويسجّلها والقاعدة تصير B", async () => {
    const dbName = "migrate_empty";
    const db = await freshDb(dbName);
    const run = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    expect(run.out).toContain("تعرّف أول تشغيل: قاعدة فارغة — تطبيق كل الملفات بالترتيب.");
    expect(run.out).toContain(
      "التطبيق: 62 ملفًا بترتيب الأسماء" /* أمر «أقسام خارج نماذج المال» 2/1/2027: 61→62 — ترحيل 0062. */ /* أمر «اسأل مايكرو» 31/12/2026: 60→61 — ترحيل 0060. */ /* دمج main (30/12/2026): 56→57 — 0054 من فرعنا يكمل القائمة. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 49→51 و47→51 — ترحيلا السوق 0051 و0052 فوق ترحيلات العموم 0046-0049 */,
    ); /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */ /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — ترحيل 0042. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026): 39→40 — جدولا المواعيد 0040. */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038 — أمر wave-8.md الخطوة 4). */ /* الموجة 7: 36→37 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات. */ /* الموجة 5: 34→35. */ /* الموجة 4: 33→34. */ /* الموجة 3: 32→33. */ /* الموجة 2: 31→32. */ /* الموجة 1: 30→31. */ /* الموجة 0: 28→30. */ /* 4ج: 27→28. */ /* 4ب: 26→27. */
    // الملفات بالترتيب الحرفي نفسه في المخرجات
    const appliedLines = [...run.out.matchAll(/^  - (\S+\.sql) ✅$/gm)].map(match => match[1]);
    expect(appliedLines).toEqual(ALL_FILES);
    expect(run.out).toContain(
      "مطابقة تمامًا للحالة الكاملة المتوقعة (85 جدولًا)" /* أمر «اسأل مايكرو» 31/12/2026: +5 جداول 0060. */ /* سوق-32: +جدول 0045. */,
    ); /* الموجة 8: 79→72 — إسقاط مخطط السوق القديم السبعة بترتيب المفاتيح الأجنبية (0038 — أمر wave-8.md الخطوة 4). */ /* الموجة 3: 78 كما هي (−محذوف 0032 +حالة السوق). */ /* الموجة 2: 77→78 — أحداث التواصل 0032. */ /* الموجة 0: 58→77 — جداول mk_* في 0029. */ /* 4ب: 70→58 — إسقاط v1. */ /* 4أ: 69→70. */
    expect(run.out).toContain("النتيجة: نجح ✅");
    expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(
      62 /* أمر «أقسام خارج نماذج المال» 2/1/2027: 61→62 — ترحيل 0062 (رقم البلاغ). */ /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 60→61 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057_sale_time_and_duration. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053_market_settings_dedupe. */ /* دمج التمويل: 51→52 — 0050_sale_title. */,
    ); /* د5 أمر phase3-general (27/12/2026): 48→49 — جدول تفضيلات الإشعارات (0049). */ /* د4 أمر phase3-general (27/12/2026): 47→48 — عمودا صورتي المشروع والشخص (0048). */ /* M-12 أمر phase3-general (27/12/2026): 46→47 — جدول إعدادات الحساب الواحد (0047). */ /* M-06 أمر phase3-general (27/12/2026): 45→46 — ربط المشروع الواحد manage_project_id (0046). */ /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */ /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — ترحيل 0042. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 39→40 — جدولا المواعيد 0040. */ /* أمر ما قبل الإطلاق 4.1: 38→39 — شاهد قبر الهوية deleted_at (0039). */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038). */ /* الموجة 7: 36→37 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات. */ /* الموجة 5: 34→35 — إعلاناتي. */ /* الموجة 4: 33→34. */ /* الموجة 3: 32→33. */ /* الموجة 2: 31→32 — أحداث التواصل 0032. */ /* الموجة 1: 30→31 — ترحيل بداية الترقيم 0031. */ /* الموجة 0: 28→30. */ /* 4ج: 27→28. */ /* 4ب: 26→27. */ /* 4أ: 25→26. */
    expect(compare(await snapshot(db), STATE_B)).toEqual([]);
    /* الموجة 8 (أمر wave-8.md الخطوة 4): إثبات صفر المفاتيح المرجعية
     * المتبقية على المخطط المسقوط — لا قيد f واحداً يشير إلى أي جدول من
     * السبعة بعد 0038 (والإسقاط بلا CASCADE نفسه كان سيفشل لو بقي قيد). */
    expect(
      (
        await db`select count(*)::int as n from pg_constraint
                 where contype = 'f' and confrelid::regclass::text in ('listing_media','market_saved_item','market_report','market_moderation_event','market_phone_reveal','supplier_listing','supplier_profile')`
      )[0].n,
    ).toBe(0);
    /* والجداول السبعة نفسها غادرت pg_class. */
    expect(
      (
        await db`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relname in ('listing_media','market_saved_item','market_report','market_moderation_event','market_phone_reveal','supplier_listing','supplier_profile')`
      )[0].n,
    ).toBe(0);
    await db.end();
  });

  it("ملف هجرة وهمي جديد → يطبّقه هو حصرًا ويسجّله ولا يعيد تطبيق أي شيء", async () => {
    const dir = tempMigrationsDir();
    const dummy =
      "0063_dummy_probe.sql"; /* أمر «أقسام خارج نماذج المال» 2/1/2027: تقدّم الوهمي بعد آخر حقيقية 0062 (كان 0062 بعد 0061). */ أمر «المكونات المحفوظة» 31/12/2026: تقدّم الوهمي بعد آخر حقيقية 0059 (كان 0060 بعد 0058). */ /* دمج main (30/12/2026): 0054 صار حقيقياً من فرعنا والوهمي يبقى 0060 من main — بعد آخر حقيقية 0058 فلا حاجة لتقدّمه. */ /* نق1 (أمر manage-batch-a 28/12/2026): تقدم الوهمي بعد آخر حقيقية 0057 (كان 0059 بعد 0056). */ /* نق12 (أمر manage-batch-a 28/12/2026): تقدم الوهمي بعد آخر حقيقية 0056 (كان 0058 بعد 0055). */ /* نق11: كان 0054 — محجوز لفرع آخر فتقدم الوهمي بعد 0055. */ /* سوق-73 (أمر phase4-final): كان 0053 — صار حقيقياً (مفاتيح الإعدادات المكررة) فتقدّم الوهمي. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): كان 0050 — محجوز لترحيل وكيل التمويل القادم مع الدمج الثاني، فتقدّم الوهمي بعد آخر حقيقية 0052. */ /* د5 أمر phase3-general (27/12/2026): كان 0049 — صار حقيقياً (تفضيلات الإشعارات) فتقدّم الوهمي بعد آخر حقيقية. */ /* د4 أمر phase3-general (27/12/2026): كان 0048 — صار حقيقياً (صورتي المشروع والشخص) فتقدّم الوهمي بعد آخر حقيقية. */ /* M-12 أمر phase3-general (27/12/2026): كان 0047 — صار حقيقياً (جدول إعدادات الحساب الواحد) فتقدّم الوهمي بعد آخر حقيقية. */ /* M-06 أمر phase3-general (27/12/2026): كان 0046 — صار حقيقياً (ربط المشروع الواحد manage_project_id) فتقدّم الوهمي بعد آخر حقيقية. */ /* سوق-32 أمر market-part1 (26/12/2026): كان 0045 — صار حقيقياً (مشاهدات المسجل اليومية) فتقدّم الوهمي بعد آخر حقيقية. */ /* M-15 أمر market-part1 (26/12/2026): كان 0044 — صار حقيقياً (removed_at للمورد) فتقدّم الوهمي بعد آخر حقيقية. */ /* سوق-20 أمر market-part1 (26/12/2026): كان 0043 — صار حقيقياً (البلاغ الآلي) فتقدّم الوهمي بعد آخر حقيقية. */ /* سوق-17 أمر market-part1 (26/12/2026): كان 0042 — صار حقيقياً (حالة ما قبل الإيقاف الإداري) فتقدّم الوهمي بعد آخر حقيقية. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): كان 0041 — صار حقيقياً (ترحيل بيانات ساعات التواصل) فتقدّم الوهمي بعد آخر حقيقية. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): كان 0040 — صار حقيقياً (جدولا المواعيد وdue_on) فتقدّم الوهمي بعد آخر حقيقية. */ /* أمر ما قبل الإطلاق 4.1: كان 0039 — صار حقيقياً (شاهد قبر الهوية deleted_at — 0039) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 8: كان 0038 — صار حقيقياً (إسقاط مخطط السوق القديم) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 7: كان 0037 — صار حقيقياً (أرقام المورد mk_vendor_phone) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 6: كان 0036 — صار حقيقياً (المحفوظة والتنبيهات — علم S-10 ونوع الوثيقة) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 5: كان 0035 — صار حقيقياً (إعلاناتي — مفتاح منع تكرار الحداثة) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 4: كان 0034 — صار حقيقياً (محرر السوق) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 3: كان 0033 — صار حقيقياً (تفاصيل السوق) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 2: كان 0032 — صار حقيقياً (أحداث التواصل) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 1: كان 0031 — صار حقيقياً (بداية الترقيم) فتقدّم الوهمي بعد آخر حقيقية. */ /* الموجة 0: كان 0029 — صار حقيقياً (مع 0030) فتقدّم الوهمي بعد آخر حقيقية. */ /* 4ج: كان 0028 — صار حقيقياً فتقدّم الوهمي بعد آخر حقيقية. */ /* 4ب: كان 0026 — صار حقيقياً (0027) فتقدّم الوهمي بعد آخر حقيقية. */
    writeFileSync(path.join(dir, dummy), "CREATE TABLE zz_migrate_probe(id int primary key);\n", "utf8");
    try {
      const run = runTool({
        [MIGRATE_GUARD_ENV]: "1",
        [MIGRATE_URL_ENV]: migratedUrl,
        [MIGRATE_MIGRATIONS_DIR_ENV]: dir,
      });
      expect(run.status).toBe(0);
      expect(run.out).toContain("التطبيق: 1 ملفًا ناقصًا بترتيب الأسماء");
      expect(run.out).toContain(`  - ${dummy} ✅`);
      expect(run.out).not.toContain("0001_init.sql ✅"); // المسجّلة لا يعاد تطبيقها
      expect(run.out).toContain(
        "سجل التحديثات بعد التطبيق: 62 ملفًا مسجلًا." /* أمر «المكونات المحفوظة» 31/12/2026: 59→60 — 59 الحقيقية + الوهمي. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 58→59 — 58 الحقيقية + الوهمي. */ /* دمج main (30/12/2026): 57 الحقيقية + الوهمي = 58. */ /* نق1: 56 الحقيقية + الوهمي */ /* نق12: 55 الحقيقية + الوهمي */ /* نق11: 54 الحقيقية + الوهمي */ /* سوق-73: 53 الحقيقية + الوهمي */,
      ); /* سوق-32 أمر market-part1 (26/12/2026): 45 الحقيقية + الوهمي = 46. */ /* M-15 أمر market-part1 (26/12/2026): 44 الحقيقية + الوهمي = 45. */ /* سوق-20 أمر market-part1 (26/12/2026): 43 الحقيقية + الوهمي = 44. */ /* سوق-17 أمر market-part1 (26/12/2026): 42 الحقيقية + الوهمي = 43. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 41 الحقيقية + الوهمي = 42. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 40 الحقيقية + الوهمي = 41. */ /* أمر ما قبل الإطلاق 4.1: 39 الحقيقية + الوهمي = 40. */ /* الموجة 8: 38 الحقيقية + الوهمي = 39. */ /* الموجة 7: 37 الحقيقية + الوهمي = 38. */ /* الموجة 6: 36 الحقيقية + الوهمي = 37. */ /* الموجة 5: 35 الحقيقية + الوهمي = 36. */ /* الموجة 4: 34 الحقيقية + الوهمي = 35. */ /* الموجة 3: 33 الحقيقية + الوهمي = 34. */ /* الموجة 2: 32 الحقيقية + الوهمي = 33. */ /* الموجة 1: 31 الحقيقية + الوهمي = 32. */ /* الموجة 0: 30 الحقيقية + الوهمي = 31. */ /* 4ج: 28 الحقيقية + الوهمي = 29. */ /* 4ب: 27 الحقيقية + الوهمي = 28. */ /* 4أ: 26 الحقيقية + الوهمي = 27. */
      expect(run.out).toContain("النتيجة: نجح ✅");
      const db = postgres(migratedUrl, { max: 1 });
      expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(
        62 /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 61→62 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 59→60 — 59 الحقيقية + الوهمي. */,
      ); /* أمر «أبلغ عن مشكلة» 30/12/2026: 58→59 — 58 الحقيقية + الوهمي. */ /* دمج main (30/12/2026): 57 الحقيقية + الوهمي = 58 (كان 55 عند فرعنا و57 عند main). */ /* نق1 (أمر manage-batch-a 28/12/2026): 56 الحقيقية + الوهمي = 57. */ /* نق12: 55 الحقيقية + الوهمي = 56. */ /* نق11: 54 الحقيقية + الوهمي = 55. */ /* سوق-73: 53 الحقيقية + الوهمي = 54. */ /* دمج التمويل (أمر المتابعة): 52 الحقيقية + الوهمي = 53. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 51 الحقيقية + الوهمي = 52. */ /* د5 أمر phase3-general (27/12/2026): 49 الحقيقية + الوهمي = 50. */ /* د4 أمر phase3-general (27/12/2026): 48 الحقيقية + الوهمي = 49. */ /* M-12 أمر phase3-general (27/12/2026): 47 الحقيقية + الوهمي = 48. */ /* M-06 أمر phase3-general (27/12/2026): 46 الحقيقية + الوهمي = 47. */ /* سوق-32 أمر market-part1 (26/12/2026): 45 الحقيقية + الوهمي = 46. */ /* M-15 أمر market-part1 (26/12/2026): 44 الحقيقية + الوهمي = 45. */ /* سوق-20 أمر market-part1 (26/12/2026): 43 الحقيقية + الوهمي = 44. */ /* سوق-17 أمر market-part1 (26/12/2026): 42 الحقيقية + الوهمي = 43. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 41 الحقيقية + الوهمي = 42. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 40 الحقيقية + الوهمي = 41. */ /* أمر ما قبل الإطلاق 4.1: 39 الحقيقية + الوهمي = 40. */ /* الموجة 8: 38 الحقيقية + الوهمي = 39. */ /* الموجة 7: 37 الحقيقية + الوهمي = 38. */ /* الموجة 6: 36 الحقيقية + الوهمي = 37. */ /* الموجة 5: 35 الحقيقية + الوهمي. */ /* الموجة 4: 34 الحقيقية + الوهمي. */ /* الموجة 3: 33 الحقيقية + الوهمي. */ /* الموجة 2: 32 الحقيقية + الوهمي = 33. */ /* الموجة 1: 31 الحقيقية + الوهمي = 32. */ /* الموجة 0: 30 الحقيقية + الوهمي. */ /* 4ج: 28 الحقيقية + الوهمي. */ /* 4ب: 27 الحقيقية + الوهمي. */ /* 4أ: 26 + الوهمي. */
      expect((await db`select checksum from schema_migrations where filename = ${dummy}`)[0].checksum).toBe(
        checksumOf("CREATE TABLE zz_migrate_probe(id int primary key);\n"),
      );
      const snap = await snapshot(db);
      expect([...snap.tables].sort()).toEqual([...STATE_B.tables, "zz_migrate_probe"].sort()); // جدول واحد جديد بالضبط
      await db.end();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("حالة غريبة بلا سجل (A: 0001+0018+0019؛ ثم B ناقصة جدولًا) → توقف بلا أي تغيير ولا ينشئ جدول السجل", async () => {
    const dbName = "migrate_weird_a";
    const db = await freshDb(dbName);
    await applyFiles(db, A_FILES);
    const before = await snapshot(db);
    let run = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(1);
    expect(run.out).toContain("حالة قاعدة غير مفهومة بلا سجل");
    expect(run.out).toContain("جداول ناقصة");
    expect(run.out).toContain("ask_consent");
    expect(run.out).toContain("لم تغيّر الأداة أي شيء وتوقفت (ولم تنشئ جدول السجل أصلًا)");
    expect(run.out).toContain("النتيجة: فشل ❌ — حالة قاعدة غير متوقعة بلا سجل");
    expect(await snapshot(db)).toEqual(before);
    expect((await db`select to_regclass('public.schema_migrations') is not null as ok`)[0].ok).toBe(false);
    await db.end();
    const dbName2 = "migrate_weird_b_minus";
    const db2 = await freshDb(dbName2);
    await applyFiles(db2, ALL_FILES);
    await db2`drop table ask_consent`;
    const before2 = await snapshot(db2);
    run = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName2) });
    expect(run.status).toBe(1);
    expect(run.out).toContain("حالة قاعدة غير مفهومة بلا سجل");
    expect(run.out).toContain("جداول ناقصة (1): ask_consent");
    expect(run.out).toContain("النتيجة: فشل ❌ — حالة قاعدة غير متوقعة بلا سجل");
    expect(await snapshot(db2)).toEqual(before2);
    await db2.end();
  });

  it("ملف يفشل بالنص → 0001–0009 تطبّق وتُسجّل، ولا يُطبَّق من 0010 شيء (تراجع معاملته) والتوقف قبل ما بعده", async () => {
    const dbName = "migrate_poison";
    const db = await freshDb(dbName);
    const dir = tempMigrationsDir();
    const victim = path.join(dir, "0010_delivery_product.sql");
    writeFileSync(
      victim,
      `${readFileSync(victim, "utf8")}\nCREATE TABLE zz_poison_probe(id int);\nSELECT 1/0;\n`,
      "utf8",
    );
    try {
      const run = runTool({
        [MIGRATE_GUARD_ENV]: "1",
        [MIGRATE_URL_ENV]: urlFor(dbName),
        [MIGRATE_MIGRATIONS_DIR_ENV]: dir,
      });
      expect(run.status).toBe(1);
      expect(run.out).toContain("0010_delivery_product.sql ❌");
      expect(run.out).toContain("code: 22012"); // SQLSTATE لقسمة الصفر — مستقل عن لغة الخادم
      expect(run.out).toContain("لم يُطبَّق من هذا الملف أي شيء");
      expect(run.out).toContain("الملفات التي طبُّقت قبله وسُجّلت وبقيت مطبقة (9):");
      expect(run.out).toContain("النتيجة: فشل ❌ — توقف عند 0010_delivery_product.sql");
      expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(9);
      const recorded = (await db`select filename from schema_migrations order by filename`).map(
        row => row.filename,
      );
      expect(recorded).toEqual(ALL_FILES.slice(0, 9));
      const tables = (await db`select tablename from pg_tables where schemaname = 'public' order by 1`).map(
        row => row.tablename,
      );
      expect(tables).not.toContain("zz_poison_probe"); // تراجع المعاملة كاملًا
      expect(tables).not.toContain("recipient_data_consent"); // حتى ما قبل الفشل داخل الملف نفسه
      expect(tables).toContain("manage_owner_link"); // 0003 طبُّقت وبقيت
      expect(tables).toContain("market_phone_reveal"); // 0008 طبُّقت وبقيت
      expect(tables).not.toContain("ask_consent"); // 0016 لم تُصل أصلًا
      const probe = await db`select count(*)::int as n from information_schema.columns
        where table_name = 'delivery_request' and column_name = 'load_class'`;
      expect(probe[0].n).toBe(0); // حتى أوامر الملف قبل الفشل تراجعت معه
      await db.end();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ملف مطبق تغيّر محتواه (بصمة مختلفة بلا تغيير مخطط) → توقف وتحذير ولا يُطبَّق أي شيء", async () => {
    const dbName = "migrate_drift";
    const db = await freshDb(dbName);
    await applyFiles(db, ALL_FILES);
    const adopt = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(adopt.status).toBe(0);
    const before = await snapshot(db);
    const dir = tempMigrationsDir();
    const victim = path.join(dir, "0002_report_moderation.sql");
    writeFileSync(victim, `${readFileSync(victim, "utf8")}\n-- drift\n`, "utf8");
    try {
      const run = runTool({
        [MIGRATE_GUARD_ENV]: "1",
        [MIGRATE_URL_ENV]: urlFor(dbName),
        [MIGRATE_MIGRATIONS_DIR_ENV]: dir,
      });
      expect(run.status).toBe(1);
      expect(run.out).toContain("تحذير: ملفات مطبقة تغيّر محتواها بعد التطبيق");
      expect(run.out).toContain("0002_report_moderation.sql");
      expect(run.out).toContain("لم يُطبَّق أي شيء ولم يتغير أي شيء");
      expect(run.out).toContain("النتيجة: فشل ❌ — ملف مطبق تغيّر محتواه (0002_report_moderation.sql)");
      expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(
        61 /* أمر «اسأل مايكرو» (خادم المساعد الذكي) 31/12/2026: 60→61 — ترحيل 0060. */ /* أمر المالك 31/12/2026 (صلاحية المسح): ترحيل 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026: 58→59 — ترحيل 0059. */ /* أمر «أبلغ عن مشكلة» 30/12/2026: 57→58 — ترحيل 0058. */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 56→57 — 0054_client_crash_report من فرعنا يدخل القائمة فاكتملت 0001–0057 (main عدها 56 لأن 0054 محجوز له). */ /* نق1 (أمر manage-batch-a 28/12/2026): 55→56 — ترحيل 0057_sale_time_and_duration. */ /* نق12: 54→55 — ترحيل 0056. */ /* نق11: 53→54 — ترحيل 0055. */ /* سوق-73: 52→53 — 0053_market_settings_dedupe. */ /* دمج التمويل (أمر المتابعة): 51→52 — ترحيل 0050_sale_title.sql فوق دمج العموم. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 49→51 — ترحيلا السوق 0051 و0052. */ /* د5 أمر phase3-general (27/12/2026): 48→49 — جدول تفضيلات الإشعارات (0049). */ /* د4 أمر phase3-general (27/12/2026): 47→48 — عمودا صورتي المشروع والشخص (0048). */ /* M-12 أمر phase3-general (27/12/2026): 46→47 — جدول إعدادات الحساب الواحد (0047). */ /* M-06 أمر phase3-general (27/12/2026): 45→46 — ربط المشروع الواحد (0046). */ /* سوق-32 أمر market-part1 (26/12/2026): 44→45 — ترحيل 0045. */,
      ); /* M-15 أمر market-part1 (26/12/2026): 43→44 — ترحيل 0044. */ /* سوق-20 أمر market-part1 (26/12/2026): 42→43 — ترحيل 0043. */ /* سوق-17 أمر market-part1 (26/12/2026): 41→42 — ترحيل 0042. */ /* سوق-5 أمر المرحلة 1-ب (25/12/2026): 40→41 — ترحيل بيانات ساعات التواصل 0041. */ /* أمر مواعيد الدفع (24/12/2026 — DOC-046): 39→40 — جدولا المواعيد 0040. */ /* أمر ما قبل الإطلاق 4.1: 38→39 — شاهد قبر الهوية deleted_at (0039). */ /* الموجة 8: 37→38 — إسقاط مخطط السوق القديم (0038). */ /* الموجة 7: 36→37 — أرقام المورد mk_vendor_phone (0037). */ /* الموجة 6: 35→36 — المحفوظة والتنبيهات. */ /* الموجة 5: 34→35 — إعلاناتي (مفتاح منع تكرار الحداثة). */ /* الموجة 4: 33→34 — محرر السوق. */ /* الموجة 3: 32→33 — تفاصيل السوق. */ /* الموجة 2: 31→32 — أحداث التواصل 0032. */ /* الموجة 1: 30→31 — ترحيل بداية الترقيم 0031. */ /* الموجة 0: 28→30. */ /* 4ج: 27→28. */ /* 4ب: 26→27. */ /* 4أ: 25→26. */
      expect(await snapshot(db)).toEqual(before);
      await db.end();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("بدون المتغير الصريح → يرفض قبل أي اتصال (بوابة فاشلة مغلقة)", async () => {
    const run = runTool({ [MIGRATE_URL_ENV]: "postgres://nowhere.example.invalid/db" });
    expect(run.status).toBe(1);
    expect(run.out).toContain("رفض:");
    expect(run.out).toContain(MIGRATE_GUARD_ENV);
    expect(run.out).not.toContain("الاتصال:");
    expect(run.out).not.toContain("الحالة الحالية:");
    expect(run.out).not.toContain("سجل التحديثات:");
  });

  it("الرابط لا يظهر في أي مخرج أبدًا — لا في النجاح ولا في الفشل", async () => {
    const dbName = "migrate_secret_ok";
    const db = await freshDb(dbName);
    await applyFiles(db, ALL_FILES);
    await db.end();
    const ok = runTool({
      [MIGRATE_GUARD_ENV]: "1",
      [MIGRATE_URL_ENV]: urlFor(dbName, SENTINEL_PASSWORD),
    });
    expect(ok.status).toBe(0);
    // رابط فاشل بكلمة سر حارسة — يُبنى وقت التشغيل (حارس الأسرار يمنع الصيغة الحرفية في المصدر)
    const badUrl = new URL(adminUrl());
    badUrl.password = SENTINEL_PASSWORD;
    badUrl.hostname = "127.0.0.1";
    badUrl.port = "1";
    badUrl.pathname = "/sentinel_db_name9";
    const bad = runTool({
      [MIGRATE_GUARD_ENV]: "1",
      [MIGRATE_URL_ENV]: badUrl.toString(),
    });
    expect(bad.status).toBe(1);
    for (const run of [ok, bad]) {
      expect(run.out).not.toContain(SENTINEL_PASSWORD);
      expect(run.out).not.toContain("sentinel_db_name9");
      expect(run.out).not.toContain("postgres://");
      expect(run.out).not.toContain("127.0.0.1:1");
    }
  });

  it("--dry-run على قاعدة فارغة: يطبع كل الملفات بلا تطبيق ولا إنشاء سجل، ثم التشغيل الحقيقي ينجح", async () => {
    const dbName = "migrate_dry_empty";
    const db = await freshDb(dbName);
    const before = await snapshot(db);
    expect(before.tables).toHaveLength(0);
    const run = runToolArgs([DRY_RUN_FLAG], { [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    expect(run.out).toContain("الوضع: تجربة (--dry-run)");
    expect(run.out).toContain(`${ALL_FILES.length} ملفًا سيُطبَّق`);
    for (const file of ALL_FILES) expect(run.out).toContain(file);
    expect(run.out).not.toContain(urlFor(dbName));
    expect(await snapshot(db)).toEqual(before);
    const record = await db`select to_regclass('public.schema_migrations') is not null as ok`;
    expect(record[0].ok).toBe(false);
    // لم يُستهلك شيء: التشغيل الحقيقي بعدها يطبّق كل الملفات وينجح.
    const real = runTool({ [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(real.status).toBe(0);
    expect(real.out).toContain("النتيجة: نجح ✅");
    expect((await db`select count(*)::int as n from schema_migrations`)[0].n).toBe(ALL_FILES.length);
    await db.end();
  });

  it("--dry-run مع سجل ناقص: يطبع الناقص حصرًا ولا يغيّر السجل ولا المخطط", async () => {
    const dbName = "migrate_dry_pending";
    const db = await freshDb(dbName);
    await db`create table schema_migrations (
      filename text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`;
    const recorded = ALL_FILES.slice(0, -2);
    for (const file of recorded) {
      await db`insert into schema_migrations (filename, checksum) values (${file}, ${checksumOf(
        readFileSync(path.join(MIG_DIR, file), "utf8"),
      )})`;
    }
    const before = await snapshot(db);
    const rowsBefore = (await db`select filename from schema_migrations order by filename`).map(
      row => row.filename,
    );
    const run = runToolArgs([DRY_RUN_FLAG], { [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) });
    expect(run.status).toBe(0);
    const pending = ALL_FILES.slice(-2);
    for (const file of pending) expect(run.out).toContain(file);
    expect(run.out).toContain("2 ملفًا سيُطبَّق");
    expect(run.out).not.toContain(ALL_FILES[0]);
    expect(run.out).not.toContain(urlFor(dbName));
    expect(await snapshot(db)).toEqual(before);
    const rowsAfter = (await db`select filename from schema_migrations order by filename`).map(
      row => row.filename,
    );
    expect(rowsAfter).toEqual(rowsBefore);
    await db.end();
  });

  it("فحص النشر: وسم micro-app-identity يقارن بآخر commit على main (تطابق ✅ وخلافه فشل)", async () => {
    const dbName = "migrate_publish";
    const db = await freshDb(dbName);
    await applyFiles(db, ALL_FILES);
    await db.end();
    const identity = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><head><meta name="micro-app-identity" content="${identity}"></head><body>x</body></html>`,
      );
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = { [MIGRATE_GUARD_ENV]: "1", [MIGRATE_URL_ENV]: urlFor(dbName) };
    try {
      const match = await runToolAsync({
        ...base,
        MICRO_SITE_URL: `http://127.0.0.1:${port}/`,
        MICRO_EXPECTED_COMMIT: identity,
      });
      expect(match.status).toBe(0);
      expect(match.out).toContain("فحص النشر: متطابقان ✅");
      expect(match.out).toContain("النتيجة: نجح ✅");
      const mismatch = await runToolAsync({
        ...base,
        MICRO_SITE_URL: `http://127.0.0.1:${port}/`,
        MICRO_EXPECTED_COMMIT: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      });
      expect(mismatch.status).toBe(1);
      expect(mismatch.out).toContain(
        "فحص النشر: الالتزام المنشور على الموقع = aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      );
      expect(mismatch.out).toContain("يخالف آخر commit على main");
      expect(mismatch.out).toContain("النتيجة: فشل ❌"); // الإعادة باتت بالمسار الدائم: محدّثة لكن فحص النشر فشل
    } finally {
      server.close();
    }
  });
});
