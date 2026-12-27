#!/usr/bin/env node
/**
 * أداة التحديثات الدائمة لقاعدة بيانات Micro (db:migrate) — الأمر الواحد.
 *
 * أي تعديل لاحق على القاعدة يصير روتينًا آمنًا: ملف هجرة جديد بالمستودع
 * (apps/prototype-web/worker/db/migrations-pg/)، وبعد الدمج يطبّقه المالك/Manus
 * بالأمر نفسه كل مرة — لا psql ولا تطبيق يدوي إطلاقًا:
 *
 *   MICRO_DB_MIGRATE=1 MICRO_DB_URL='<رابط Neon>' \
 *   MICRO_SITE_URL='https://micro-prototype.pages.dev' \
 *   pnpm db:migrate
 *
 * السلوك (كل مخرجاته بالعربية والسطر الأخير وحدة من ثلاث حصرًا):
 *  1. بوابة فاشلة مغلقة: يرفض العمل كليًا (لا اتصال أصلًا) ما لم يُضبط
 *     MICRO_DB_MIGRATE=1 صراحةً، والرابط في MICRO_DB_URL فقط (لا يوضع في
 *     المستودع أبدًا ولا يُطبع ولا أي جزء منه في أي مخرج — نجاحًا أو فشلًا).
 *  2. يطبع نسخة خادم PostgreSQL دومًا (17 و18 هما المفحوصتان — تنبيه خارجهما).
 *  3. سجل التحديثات: جدول schema_migrations (اسم الملف، بصمة محتواه SHA-256،
 *     وقت التطبيق) — **الأداة وحدها تنشئه** (لا ملف هجرة 0021 له: أبسط تركيب
 *     يحافظ على اختبارات العامل الحالية التي تطبّق الهجرات العشرين ولا تعرف
 *     شيئًا عن الجدول، وعلى تعرّف أول تشغيل على قاعدة Neon الحالية بلا سجل).
 *  4. عند وجود سجل: يتحقق أن كل ملف مسجَّل ما زال موجودًا وبصمته كما سُجّلت
 *     (ملف مطبق تغيّر محتواه → توقف وتحذير ولا يُطبَّق أي شيء)، ثم يطبّق
 *     الملفات الناقصة حصرًا بترتيب أسمائها، كل ملف بمعاملة وحدة واحدة تشمل
 *     تطبيقه وتسجيله معًا (فشل ملف = تراجعه الكامل والتوقف الفوري قبله ما
 *     بعده والخطأ كاملًا) — فالتشغيل قابل للإعادة بأمان بعد أي فشل.
 *  5. أول تشغيل على قاعدة بلا سجل (منطق مقارنة الحالات من سكربت إصلاح Neon
 *     السابق المنقول إلى هنا): قاعدة Neon الحالية (كل الهجرات العشرين
 *     مطبقة — الحالة B) → يتعرف عليها ويُسجّل الملفات العشرين كمطبقة بلا
 *     تطبيق أي شيء (وقت التسجيل = الآن لأن القاعدة بلا سجل سابق)؛ وقاعدة
 *     فاضية → يطبّق كل الملفات بالترتيب؛ وأي حالة أخرى بلا سجل → توقف بلا
 *     أي تغيير (ولا ينشئ جدول السجل أصلًا) مع طباعة الفرق بالضبط.
 *  6. فحص النشر (اختياري — MICRO_SITE_URL): قراءة وسم
 *     <meta name="micro-app-identity"> ومقارنته بآخر commit على main
 *     (MICRO_EXPECTED_COMMIT أو git) — فشله فشل للتشغيل كله (انتظر اكتمال
 *     نشر Cloudflare Pages ثم أعد التشغيل).
 *
 * الوضع التجريبي (--dry-run، المهمة 7 — 10/12/2026): قراءة فقط بالكامل.
 *   يطبع الملفات التي *ستُطبَّق* (أو التي *ستُسجَّل* في حالة التعرف على قاعدة
 *   Neon) بلا تطبيق أي ترحيل، وبلا إنشاء جدول السجل، وبلا تغيير أي شيء في
 *   القاعدة أو في سجل الترحيلات. لا يطبع رابط القاعدة ولا أي سر. يُستخدم
 *   قبل التشغيل الحقيقي لمعرفة ما سيحدث بالضبط.
 *
 * السطر الأخير واحد من أربعة حصرًا:
 *   «النتيجة: نجح ✅» (طُبّق شيء جديد أو سُجّلت الحالة القائمة)
 *   «النتيجة: القاعدة محدّثة، ما في إشي جديد ✅» (لا ناقص)
 *   «النتيجة: تجربة ناجحة — <وصف>، ولم يتغير شيء ✅» (--dry-run فقط)
 *   «النتيجة: فشل ❌ — <السبب>»
 *
 * الاختبار: scripts/db-migrate.test.mjs (السيناريوهات التسعة المطلوبة فوق
 * PostgreSQL 17 و18 معًا). الاستقلال عن النسخة: ترشيح قيود contype ‹n› من
 * اللقطة (18 يسجّل قيود NOT NULL بأسماء آلية و17 لا يسجّلها).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import postgres from "postgres";
import {
  B_TABLES,
  B_COLUMNS,
  B_INDEXES,
  B_CONSTRAINT_NAMES,
  CONSTRAINT_MARKS,
  EXPECTED_TRIGGERS,
} from "./db-migrate.expected.mjs";

export const MIGRATE_GUARD_ENV = "MICRO_DB_MIGRATE";
export const MIGRATE_URL_ENV = "MICRO_DB_URL";
export const MIGRATE_SITE_ENV = "MICRO_SITE_URL";
export const MIGRATE_EXPECTED_COMMIT_ENV = "MICRO_EXPECTED_COMMIT";
export const MIGRATE_MIGRATIONS_DIR_ENV = "MICRO_MIGRATIONS_DIR";
export const RECORD_TABLE = "schema_migrations";
/** علم الوضع التجريبي: قراءة فقط بلا تطبيق ولا إنشاء سجل. */
export const DRY_RUN_FLAG = "--dry-run";

/** الحالة الكاملة المتوقعة (B): نتيجة تطبيق كل ملفات الهجرات بالترتيب. */
export const STATE_B = {
  tables: B_TABLES,
  columns: B_COLUMNS,
  indexes: B_INDEXES,
  constraints: B_CONSTRAINT_NAMES,
};

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appDir, "..", "..");
const DEFAULT_MIGRATIONS_DIR = path.join(appDir, "worker", "db", "migrations-pg");

/* ── طباعة محرّرة: لا يظهر الرابط ولا أي جزء منه في أي مخرج أبدًا ─────── */
let secrets = [];

function collectSecrets(url) {
  secrets.push(url);
  try {
    const parsed = new URL(url);
    if (parsed.password) secrets.push(parsed.password, `${parsed.username}:${parsed.password}@`);
    secrets.push(parsed.host, parsed.hostname);
    if (parsed.pathname !== "/" && parsed.pathname !== "/postgres") secrets.push(parsed.pathname.slice(1));
    secrets = [...new Set(secrets)].filter(s => s && s.length > 3).sort((a, b) => b.length - a.length);
  } catch {
    /* رابط غير قابل للتفكيك: يُحجب حرفيًا كما هو */
  }
}

function redact(text) {
  return secrets.reduce((out, secret) => out.split(secret).join("[مخفي]"), String(text));
}

function say(text) {
  console.log(redact(text));
}

function describeError(error) {
  const lines = [error?.message ?? String(error)];
  for (const key of ["code", "severity", "detail", "hint", "where", "position", "routine"]) {
    const value = error?.[key];
    if (value !== undefined && value !== null && `${value}` !== "") lines.push(`${key}: ${value}`);
  }
  return lines.join("\n");
}

export const checksumOf = content => createHash("sha256").update(content, "utf8").digest("hex");

/* ── لقطة الحالة الكاملة من القاعدة (كل ما يُبنى عليه قرار أول تشغيل) ──────
 * جدول السجل schema_migrations خارج اللقطة دومًا: هو دفتر الأداة لا حالة
 * الهجرات، فوجوده (من تشغيل سابق انقطع) لا يفسد التعرّف ولا المقارنة. */
export async function snapshot(sql) {
  const tables = (
    await sql`select tablename from pg_tables where schemaname = 'public' and tablename <> ${RECORD_TABLE} order by 1`
  ).map(row => row.tablename);
  const columns = Object.fromEntries(
    (
      await sql`select table_name, string_agg(column_name, ' ' order by column_name) as cols
                  from information_schema.columns where table_schema = 'public' and table_name <> ${RECORD_TABLE} group by table_name`
    ).map(row => [row.table_name, row.cols]),
  );
  const indexes = (
    await sql`select indexname from pg_indexes where schemaname = 'public' and tablename <> ${RECORD_TABLE} order by 1`
  ).map(row => row.indexname);
  const constraints = Object.fromEntries(
    /* contype ‹n› = قيود NOT NULL المسجّلة كقيود بأسماء آلية في PostgreSQL 18
     * حصرًا (17 لا يسجّلها إطلاقًا) — ترشيحها يجعل اللقطة حرفيًا نفسها فوق
     * النسختين (منطق مقارنة الحالات المنقول من سكربت إصلاح Neon). قيود جدول
     * السجل تُرشّح بالاسم في JS (لا بـ::regclass — يفشل على جدول غير موجود). */
    (
      await sql`select conname, pg_get_constraintdef(oid) as def, conrelid::regclass::text as tbl
                  from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'`
    )
      .filter(row => row.tbl !== RECORD_TABLE)
      .map(row => [row.conname, row.def]),
  );
  const triggers = (
    await sql`select tgname, tgrelid::regclass::text as tbl, tgtype
                from pg_trigger where not tgisinternal order by 1`
  )
    .filter(row => row.tbl !== RECORD_TABLE)
    .map(row => `${row.tgname}|${row.tbl}|${row.tgtype}`);
  return { tables, columns, indexes, constraints, triggers };
}

/* ── مقارنة اللقطة بحالة متوقعة → قائمة مشاكل (فارغة = مطابقة تامة) ────── */
export function compare(actual, state) {
  const problems = [];
  const missingTables = state.tables.filter(table => !actual.tables.includes(table));
  const extraTables = actual.tables.filter(table => !state.tables.includes(table));
  if (missingTables.length > 0)
    problems.push(`جداول ناقصة (${missingTables.length}): ${missingTables.join("، ")}`);
  if (extraTables.length > 0)
    problems.push(`جداول زائدة غير متوقعة (${extraTables.length}): ${extraTables.join("، ")}`);
  for (const table of state.tables) {
    if (!actual.tables.includes(table)) continue;
    const want = (state.columns[table] ?? "").split(" ").filter(Boolean);
    const have = (actual.columns[table] ?? "").split(" ").filter(Boolean);
    const missingCols = want.filter(column => !have.includes(column));
    const extraCols = have.filter(column => !want.includes(column));
    if (missingCols.length > 0) problems.push(`أعمدة ناقصة في ${table}: ${missingCols.join("، ")}`);
    if (extraCols.length > 0) problems.push(`أعمدة زائدة في ${table}: ${extraCols.join("، ")}`);
  }
  const missingIndexes = state.indexes.filter(index => !actual.indexes.includes(index));
  const extraIndexes = actual.indexes.filter(index => !state.indexes.includes(index));
  if (missingIndexes.length > 0)
    problems.push(`فهارس ناقصة (${missingIndexes.length}): ${missingIndexes.join("، ")}`);
  if (extraIndexes.length > 0)
    problems.push(`فهارس زائدة غير متوقعة (${extraIndexes.length}): ${extraIndexes.join("، ")}`);
  const missingConstraints = state.constraints.filter(name => !(name in actual.constraints));
  const extraConstraints = Object.keys(actual.constraints).filter(name => !state.constraints.includes(name));
  if (missingConstraints.length > 0)
    problems.push(`قيود ناقصة (${missingConstraints.length}): ${missingConstraints.join("، ")}`);
  if (extraConstraints.length > 0)
    problems.push(`قيود زائدة غير متوقعة (${extraConstraints.length}): ${extraConstraints.join("، ")}`);
  for (const [name, mark] of CONSTRAINT_MARKS) {
    const definition = actual.constraints[name];
    if (definition === undefined) continue; // فقدان القيد نفسه مسجل أعلاه
    if (!definition.includes(mark))
      problems.push(`القيد ${name} بصيغة لا تتضمن «${mark}» (هجرة معلقة غير مطبقة؟)`);
  }
  const wantedTriggers = EXPECTED_TRIGGERS.map(([name, table, type]) => `${name}|${table}|${type}`);
  for (const trigger of wantedTriggers)
    if (!actual.triggers.includes(trigger))
      problems.push(`مشغّل مفقود أو مختلف: ${trigger.replace(/\|/g, " على ")}`);
  for (const trigger of actual.triggers)
    if (!wantedTriggers.includes(trigger))
      problems.push(`مشغّل زائد غير متوقع: ${trigger.replace(/\|/g, " على ")}`);
  return problems;
}

/* ── فحص النشر (اختياري): وسم micro-app-identity مقابل آخر commit على main ── */
async function publishCheck(env) {
  if (!env[MIGRATE_SITE_ENV]) return { skipped: true };
  const out = { published: null, expected: env[MIGRATE_EXPECTED_COMMIT_ENV] ?? null };
  if (!out.expected) {
    for (const ref of ["origin/main", "main", "HEAD"]) {
      try {
        out.expected = execFileSync("git", ["rev-parse", ref], { cwd: repoRoot, encoding: "utf8" }).trim();
        break;
      } catch {
        /* المرجع التالي */
      }
    }
  }
  try {
    const response = await fetch(env[MIGRATE_SITE_ENV], {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    const html = await response.text();
    out.published =
      /<meta[^>]*name=["']micro-app-identity["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] ??
      /<meta[^>]*content=["']([^"']+)["'][^>]*name=["']micro-app-identity["']/i.exec(html)?.[1] ??
      null;
  } catch (error) {
    return { ...out, error: redact(describeError(error)) };
  }
  if (out.published === null) return { ...out, error: "وسم micro-app-identity غير موجود في الصفحة الرئيسية" };
  if (!out.expected)
    return { ...out, error: "تعذر معرفة آخر commit على main (لا MICRO_EXPECTED_COMMIT ولا git)" };
  return { ...out, ok: out.published.toLowerCase() === out.expected.toLowerCase() };
}

function sayPublish(publish) {
  if (publish.skipped) {
    say("فحص النشر: لم يُطلب (MICRO_SITE_URL غير مضبوط) — تم التخطي.");
    return null;
  }
  say(`فحص النشر: الالتزام المنشور على الموقع = ${publish.published ?? "غير موجود"}`);
  say(`فحص النشر: آخر commit على main (المتوقع) = ${publish.expected ?? "غير معروف"}`);
  if (publish.error !== undefined) return `فشل قراءة/حسم النشر: ${publish.error}`;
  if (publish.ok) {
    say("فحص النشر: متطابقان ✅");
    return null;
  }
  return "المنشور على الموقع يخالف آخر commit على main (انتظر اكتمال نشر Cloudflare Pages ثم أعد التشغيل)";
}

/** إنشاء جدول السجل إن لم يوجد (الأداة وحدها تنشئه — لا هجرة له). */
async function ensureRecordTable(sql) {
  await sql`create table if not exists ${sql(RECORD_TABLE)} (
    filename text primary key,
    checksum text not null,
    applied_at timestamptz not null default now()
  )`;
}

/** تطبيق ملف واحد بمعاملة واحدة تشمل تطبيقه وتسجيله معًا. */
async function applyFile(sql, migrationsDir, file) {
  const content = readFileSync(path.join(migrationsDir, file), "utf8");
  const checksum = checksumOf(content);
  await sql.begin(async tx => {
    await tx.unsafe(content);
    await tx`insert into ${sql(RECORD_TABLE)} (filename, checksum) values (${file}, ${checksum})`;
  });
}

/** جوهر الأداة — يعيد كود الخروج (0 نجاح/محدّثة، 1 رفض/فشل). */
export async function main(argv = process.argv) {
  const env = process.env;
  const dryRun = argv.includes(DRY_RUN_FLAG);
  if (env[MIGRATE_GUARD_ENV] !== "1") {
    say(`رفض: ${MIGRATE_GUARD_ENV} ليست 1 — هذه أداة تحديث قاعدة الإنتاج، ولا تعمل إلا بضبطها صراحةً.`);
    return 1;
  }
  const url = env[MIGRATE_URL_ENV];
  if (url === undefined || url.length === 0) {
    say(
      `رفض: ${MIGRATE_URL_ENV} غير مضبوط — مرّر رابط قاعدة البيانات الكامل في متغير البيئة، لا في المستودع أبدًا.`,
    );
    return 1;
  }
  collectSecrets(url);
  const migrationsDir = env[MIGRATE_MIGRATIONS_DIR_ENV] ?? DEFAULT_MIGRATIONS_DIR;
  say("===== أداة تحديثات قاعدة بيانات Micro (db:migrate) — الأمر الواحد =====");
  if (dryRun) say("الوضع: تجربة (--dry-run) — قراءة فقط؛ لن يُطبَّق أي ترحيل ولن يتغير شيء.");
  say(`الوقت (UTC): ${new Date().toISOString()}`);
  let sql = null;
  try {
    const files = readdirSync(migrationsDir)
      .filter(file => file.endsWith(".sql"))
      .sort();
    if (files.length === 0) {
      say(`فشل: لا ملفات هجرة في ${migrationsDir} — شغّل الأداة من جذر مستودع Micro محدّثًا.`);
      say("النتيجة: فشل ❌ — مجلد هجرات فارغ");
      return 1;
    }
    sql = postgres(url, { max: 1, connect_timeout: 10 });
    const versionRow = (
      await sql`select version() as v, current_setting('server_version_num')::int as num`
    )[0];
    say(`الاتصال: ناجح (${versionRow.v.split(" ").slice(0, 2).join(" ")}).`);
    const major = Math.floor(versionRow.num / 10000);
    if (major !== 17 && major !== 18)
      say(`تحذير: نسخة الخادم PostgreSQL ${major} خارج النسختين المفحوصتين (17 و18) — النتائج غير مضمونة.`);
    const recordExists =
      (await sql`select to_regclass(${"public." + RECORD_TABLE}) is not null as ok`)[0].ok === true;
    let record = {};
    if (recordExists) {
      record = Object.fromEntries(
        (await sql`select filename, checksum from ${sql(RECORD_TABLE)} order by filename`).map(row => [
          row.filename,
          row.checksum,
        ]),
      );
    }
    say(
      `سجل التحديثات (${RECORD_TABLE}): ${recordExists ? `${Object.keys(record).length} ملفًا مسجلًا` : "غير موجود"}.`,
    );

    /* ── الوضع التجريبي: نفس القراءة والقرار، بلا أي كتابة ─────────────────── */
    if (dryRun) {
      const fileSet = new Set(files);
      const missing = Object.keys(record).filter(file => !fileSet.has(file));
      if (missing.length > 0) {
        say(`تحذير: ملفات مسجلة كمطبقة غير موجودة في مجلد الهجرات: ${missing.join("، ")}`);
        say("لم يتغير شيء — السجل يحوي ملفات غير موجودة في المستودع (راجع فرعك).");
        say("النتيجة: فشل ❌ — سجل يحوي ملفات غير موجودة في المستودع");
        return 1;
      }
      const drifted = files.filter(
        file =>
          record[file] !== undefined &&
          record[file] !== checksumOf(readFileSync(path.join(migrationsDir, file), "utf8")),
      );
      if (drifted.length > 0) {
        say("تحذير: ملفات مطبقة تغيّر محتواها بعد التطبيق (البصمة المسجلة ≠ بصمة الملف الحالي):");
        for (const file of drifted) say(`  - ${file}`);
        say("لم يتغير شيء — الملف المطبق لا يُعدَّل أبدًا؛ استرجع محتواه الأصلي أو احسمه يدويًا.");
        say(`النتيجة: فشل ❌ — ملف مطبق تغيّر محتواه (${drifted.join("، ")})`);
        return 1;
      }
      if (Object.keys(record).length === 0) {
        const snap = await snapshot(sql);
        if (snap.tables.length === 0) {
          say("تعرّف أول تشغيل: قاعدة فارغة — ستُطبَّق كل الملفات بهذا الترتيب (في التشغيل الحقيقي فقط):");
          for (const file of files) say(`  - ${file} (سيُطبَّق)`);
          say(`النتيجة: تجربة ناجحة — ${files.length} ملفًا سيُطبَّق، ولم يتغير شيء ✅`);
          return 0;
        }
        const problems = compare(snap, STATE_B);
        if (problems.length > 0) {
          say("حالة قاعدة غير مفهومة بلا سجل — ليست فارغة ولا الحالة الكاملة المتوقعة:");
          for (const problem of problems) say(`  - ${problem}`);
          say("لم يتغير شيء (ولم يُنشأ جدول السجل) — حسم الفروق يدويًا أولًا ثم أعد التشغيل.");
          say("النتيجة: فشل ❌ — حالة قاعدة غير متوقعة بلا سجل (التفاصيل أعلاه)");
          return 1;
        }
        say("تعرّف أول تشغيل: كل الهجرات مطبقة فعلاً — ستُسجَّل كلها كمطبقة بلا تطبيق أي شيء:");
        for (const file of files) say(`  - ${file} (سيُسجَّل فقط)`);
        say(`النتيجة: تجربة ناجحة — ${files.length} ملفًا سيُسجَّل، ولم يتغير شيء ✅`);
        return 0;
      }
      const pending = files.filter(file => record[file] === undefined);
      if (pending.length === 0) {
        say("لا ملفات ناقصة — التشغيل الحقيقي لن يطبّق شيئًا.");
        say("النتيجة: تجربة ناجحة — لا ملفات ناقصة، ولم يتغير شيء ✅");
        return 0;
      }
      say(`ستُطبَّق ${pending.length} ملفًا ناقصًا بهذا الترتيب (في التشغيل الحقيقي فقط):`);
      for (const file of pending) say(`  - ${file} (سيُطبَّق)`);
      say(`النتيجة: تجربة ناجحة — ${pending.length} ملفًا سيُطبَّق، ولم يتغير شيء ✅`);
      return 0;
    }

    /* ── المسار الأول: أول تشغيل على قاعدة بلا سجل (تعرّف الحالة) ────────── */
    if (Object.keys(record).length === 0) {
      const snap = await snapshot(sql);
      say(`الحالة الحالية: ${snap.tables.length} جدولًا في المخطط العام (public) — بلا سجل تحديثات.`);
      if (snap.tables.length > 0) {
        const problems = compare(snap, STATE_B);
        if (problems.length > 0) {
          say("حالة قاعدة غير مفهومة بلا سجل — ليست فارغة ولا الحالة الكاملة المتوقعة (كل الهجرات مطبقة):");
          say("الفروق عن الحالة الكاملة المتوقعة:");
          for (const problem of problems) say(`  - ${problem}`);
          say(
            "لم تغيّر الأداة أي شيء وتوقفت (ولم تنشئ جدول السجل أصلًا) — حسم الفروق يدويًا أولًا ثم أعد التشغيل.",
          );
          say("النتيجة: فشل ❌ — حالة قاعدة غير متوقعة بلا سجل (التفاصيل أعلاه)");
          return 1;
        }
        say(
          "تعرّف أول تشغيل: كل الهجرات الحالية مطبقة بالفعل (قاعدة مثل Neon بعد الإصلاح) — تسجيلها كلها كمطبقة بلا تطبيق أي شيء:",
        );
        await ensureRecordTable(sql);
        await sql.begin(async tx => {
          for (const file of files) {
            await tx`insert into ${tx(RECORD_TABLE)} (filename, checksum) values (${file}, ${checksumOf(
              readFileSync(path.join(migrationsDir, file), "utf8"),
            )})`;
          }
        });
        for (const file of files) say(`  - ${file} ✅ (مسجّل — كان مطبقًا سابقًا)`);
        say(`سجل التحديثات: ${files.length} ملفًا مسجلًا (وقت التسجيل = الآن — القاعدة بلا سجل سابق).`);
        const publishReason = sayPublish(await publishCheck(env));
        if (publishReason !== null) {
          say(`النتيجة: فشل ❌ — القاعدة كانت محدّثة وسُجلت كاملة، لكن فحص النشر فشل: ${publishReason}`);
          return 1;
        }
        say("النتيجة: نجح ✅");
        return 0;
      }
      say("تعرّف أول تشغيل: قاعدة فارغة — تطبيق كل الملفات بالترتيب.");
      await ensureRecordTable(sql);
      say(
        `التطبيق: ${files.length} ملفًا بترتيب الأسماء، كل ملف بمعاملة وحدة واحدة (تطبيقه وتسجيله معًا؛ فشل ملف = تراجعه الكامل والتوقف الفوري):`,
      );
      const applied = [];
      for (const file of files) {
        try {
          await applyFile(sql, migrationsDir, file);
          applied.push(file);
          say(`  - ${file} ✅`);
        } catch (error) {
          say(`  - ${file} ❌`);
          say(`الخطأ الكامل من ${file}:`);
          say(describeError(error));
          say("لم يُطبَّق من هذا الملف أي شيء (معاملته الواحدة تراجعت بالكامل).");
          say(
            `الملفات التي طبُّقت قبله وسُجّلت وبقيت مطبقة (${applied.length}): ${applied.join("، ") || "لا شيء"} — أعد التشغيل لاحتسابها والمتابعة.`,
          );
          say(
            `النتيجة: فشل ❌ — توقف عند ${file} (الخطأ الكامل أعلاه) — لا تُصلح شيئًا يدويًا؛ أرسل المخرجات كما هي`,
          );
          return 1;
        }
      }
      const after = await snapshot(sql);
      const problems = compare(after, STATE_B);
      if (problems.length > 0) {
        say("التحقق بعد التطبيق: فشل — الفروق عن الحالة الكاملة المتوقعة:");
        for (const problem of problems) say(`  - ${problem}`);
        say("النتيجة: فشل ❌ — التطبيق تم لكن التحقق كشف فروقًا (أعلاه)");
        return 1;
      }
      say(
        `التحقق بعد التطبيق: القاعدة مطابقة تمامًا للحالة الكاملة المتوقعة (${after.tables.length} جدولًا) ✅`,
      );
      const publishReason = sayPublish(await publishCheck(env));
      if (publishReason !== null) {
        say(`النتيجة: فشل ❌ — كل الملفات طُبّقت وسُجّلت، لكن فحص النشر فشل: ${publishReason}`);
        return 1;
      }
      say("النتيجة: نجح ✅");
      return 0;
    }

    /* ── المسار الدائم: يوجد سجل — الناقص حصرًا، وبصمة كل مسجّل محفوظة ──── */
    const fileSet = new Set(files);
    const missing = Object.keys(record).filter(file => !fileSet.has(file));
    if (missing.length > 0) {
      say(`تحذير: ملفات مسجلة كمطبقة غير موجودة في مجلد الهجرات: ${missing.join("، ")}`);
      say("لم يُطبَّق أي شيء — السجل يحوي ملفات غير موجودة في المستودع (راجع فرعك).");
      say("النتيجة: فشل ❌ — سجل يحوي ملفات غير موجودة في المستودع");
      return 1;
    }
    const drifted = files.filter(
      file =>
        record[file] !== undefined &&
        record[file] !== checksumOf(readFileSync(path.join(migrationsDir, file), "utf8")),
    );
    if (drifted.length > 0) {
      say("تحذير: ملفات مطبقة تغيّر محتواها بعد التطبيق (البصمة المسجلة ≠ بصمة الملف الحالي):");
      for (const file of drifted) say(`  - ${file}`);
      say(
        "لم يُطبَّق أي شيء ولم يتغير أي شيء — الملف المطبق لا يُعدَّل أبدًا؛ استرجع محتواه الأصلي أو احسمه يدويًا.",
      );
      say(`النتيجة: فشل ❌ — ملف مطبق تغيّر محتواه (${drifted.join("، ")})`);
      return 1;
    }
    const pending = files.filter(file => record[file] === undefined);
    say(`سجل التحديثات: ${Object.keys(record).length} ملفًا مسجلًا سابقًا (كلها موجودة وبصماتها مطابقة).`);
    if (pending.length === 0) {
      say("ما في ملفات ناقصة — القاعدة محدّثة.");
      const publishReason = sayPublish(await publishCheck(env));
      if (publishReason !== null) {
        say(`النتيجة: فشل ❌ — القاعدة محدّثة، لكن فحص النشر فشل: ${publishReason}`);
        return 1;
      }
      say("النتيجة: القاعدة محدّثة، ما في إشي جديد ✅");
      return 0;
    }
    say(
      `التطبيق: ${pending.length} ملفًا ناقصًا بترتيب الأسماء، كل ملف بمعاملة وحدة واحدة (تطبيقه وتسجيله معًا؛ فشل ملف = تراجعه الكامل والتوقف الفوري):`,
    );
    const applied = [];
    for (const file of pending) {
      try {
        await applyFile(sql, migrationsDir, file);
        applied.push(file);
        say(`  - ${file} ✅`);
      } catch (error) {
        say(`  - ${file} ❌`);
        say(`الخطأ الكامل من ${file}:`);
        say(describeError(error));
        say("لم يُطبَّق من هذا الملف أي شيء (معاملته الواحدة تراجعت بالكامل).");
        say(
          `الملفات التي طبُّقت قبله وسُجّلت وبقيت مطبقة (${applied.length}): ${applied.join("، ") || "لا شيء"} — أعد التشغيل لاحتسابها والمتابعة.`,
        );
        say(
          `النتيجة: فشل ❌ — توقف عند ${file} (الخطأ الكامل أعلاه) — لا تُصلح شيئًا يدويًا؛ أرسل المخرجات كما هي`,
        );
        return 1;
      }
    }
    say(`سجل التحديثات بعد التطبيق: ${Object.keys(record).length + applied.length} ملفًا مسجلًا.`);
    const publishReason = sayPublish(await publishCheck(env));
    if (publishReason !== null) {
      say(`النتيجة: فشل ❌ — الملفات الناقصة طُبّقت وسُجّلت، لكن فحص النشر فشل: ${publishReason}`);
      return 1;
    }
    say("النتيجة: نجح ✅");
    return 0;
  } catch (error) {
    say("خطأ غير متوقع (كاملًا):");
    say(describeError(error));
    say("النتيجة: فشل ❌ — خطأ غير متوقع (التفاصيل أعلاه)");
    return 1;
  } finally {
    if (sql !== null) await sql.end({ timeout: 3 }).catch(() => {});
  }
}

/* التشغيل اليدوي فقط — تحت vitest لا يعمل main (استيراد الوحدة وحده). */
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
