#!/usr/bin/env node
/**
 * إصلاح قاعدة بيانات Neon المرتبطة بالتطبيق (Micro) بأمر تشغيل واحد.
 *
 * الوضعان المعروفان المطبّقان على قاعدة Neon (كل واحد منهما نقطة انطلاق
 * مسموحة):
 *  - الحالة A: 0001 + 0018 + 0019 فقط (45 جدولًا — واقع 30/11/2026).
 *  - الحالة A2: 0001 + 0002 + 0018 + 0019 (45 جدولًا و0002 مطبّق —
 *    واقع قاعدة Neon بعد أن طبّق Manus 0002 يدويًا: قيد
 *    market_moderation_event_object_type_check يتضمن market_report).
 * السكربت:
 *  1. يرفض العمل ما لم يُضبط MICRO_DB_REPAIR=1 وMICRO_DB_URL (فشل مغلق: لا
 *     اتصال قبل البوابة أصلًا)، ولا يطبع الرابط ولا أي جزء منه أبدًا.
 *  2. يفحص الحالة كاملة (الجداول والأعمدة والفهارس وأسماء القيود
 *     والمشغّلات وتكرارات workspace_member وdaily_statement التي كانت ستكسر
 *     الفهارس الفريدة في 0007/0010): الحالة A → يطبّق 0002–0017 ثم 0020؛
 *     الحالة A2 → يطبّق 0003–0017 ثم 0020 من دون إعادة تطبيق 0002 أبدًا؛
 *     الحالة B (كل الهجرات) → «القاعدة جاهزة» بلا أي تغيير؛ أي حالة أخرى
 *     → طباعة الناقص/الزايد بالضبط والتوقف بلا أي تغيير.
 *  3. المقارنة مستقلة عن نسخة PostgreSQL (17/18): 18 يسجّل قيود NOT NULL
 *     في pg_constraint (contype ‹n› بأسماء آلية ‹table_column_not_null›)
 *     و17 لا يسجّلها — فتُرشّح من اللقطة كلها فتصير النتيجة نفسها حرفيًا
 *     على النسختين، ونسخة الخادم تُطبع دومًا مع تنبيه إذا كانت خارجهما.
 *  4. يطبّق الملفات بحسب الحالة (A: 0002–0017 ثم 0020؛ A2: 0003–0017 ثم
 *     0020) بالترتيب الحرفي، كل ملف في معاملة واحدة
 *     (sql.begin والملف كاملًا بنداء unsafe واحد — نمط rtl-review-server)
 *     فشل ملف = تراجعه الكامل والتوقف الفوري قبله ما بعده. لا يوجد في
 *     هذه الهجرات أي أمر خارج المعاملات (كلها CREATE/ALTER/DROP عادية —
 *     مثبت بذلك في اختبار السكربت).
 *  5. يتحقق بعد التطبيق مقابل الحالة المتوقعة بالضبط (بيانات
 *     db-repair-neon.expected.mjs): 56 جدولًا، الجداول الـ 11 الجديدة،
 *     غياب manage_record (أنشأه 0004 وأسقطه 0020)، الأعمدة الـ 19، القيود
 *     الثلاث التي فيها market_report وactive وremoved (مع
 *     delivery_request_need_type_check وperiod_booking)، 15 فهرس
 *     idx_manage_v2%، المشغّلان فقط على ledger_entry/ledger_posting،
 *     والتكرارات صفر.
 *  6. فحص النشر (اختياري — MICRO_SITE_URL): قراءة وسم
 *     <meta name="micro-app-identity"> ومقارنة الالتزام المنشور بالمتوقع
 *     (MICRO_EXPECTED_COMMIT أو رأس git للمستودع).
 *
 * التشغيل (من جذر المستودع):
 *   MICRO_DB_REPAIR=1 MICRO_DB_URL='<رابط Neon>' MICRO_SITE_URL='<رابط الموقع>' \
 *   node apps/prototype-web/scripts/db-repair-neon.mjs
 *
 * المخرجات بالعربية والسطر الأخير وحدة من ثلاث: «النتيجة: نجح ✅» أو
 * «النتيجة: جاهزة مسبقاً ✅» أو «النتيجة: فشل ❌ — <السبب>». الاختبار:
 * scripts/db-repair-neon.test.mjs (سيناريوهات A وA2 وB والحالات الشاذة
 * فوق PostgreSQL 17 و18 معًا + عينة مانج v2 على القاعدة الناتجة نفسها).
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import postgres from "postgres";
import {
  ALREADY_APPLIED,
  PENDING_FILES,
  PENDING_FILES_A2,
  CONSTRAINT_MARKS,
  MARK_0002,
  EXPECTED_TRIGGERS,
  NEW_TABLES,
  ALTER_ADDED_COLUMNS,
  A_TABLES,
  A_COLUMNS,
  A_INDEXES,
  A_CONSTRAINT_NAMES,
  B_TABLES,
  B_COLUMNS,
  B_INDEXES,
  B_CONSTRAINT_NAMES,
} from "./db-repair-neon.expected.mjs";

export const REPAIR_GUARD_ENV = "MICRO_DB_REPAIR";
export const REPAIR_URL_ENV = "MICRO_DB_URL";
export const REPAIR_SITE_ENV = "MICRO_SITE_URL";
export const REPAIR_EXPECTED_COMMIT_ENV = "MICRO_EXPECTED_COMMIT";
export const REPAIR_MIGRATIONS_DIR_ENV = "MICRO_MIGRATIONS_DIR";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appDir, "..", "..");
const DEFAULT_MIGRATIONS_DIR = path.join(appDir, "worker", "db", "migrations-pg");

/**
 * الحالات الثلاث المتوقعة (البوابة: فحصها كامل فوق لقطة القاعدة). marks =
 * العلامات التي يجب أن تتضمنها تعريفات القيود المُعاد تعريفها (أي علامة
 * خارجها تُعدّ تطبيقًا قبل أوانه): A بلا علامات، وA2 بعلامة 0002 وحدها
 * (قاعدة Neon الحالية — 0002 مطبّق فيها يدويًا)، وB بكل العلامات.
 */
export const STATE_A = {
  tables: A_TABLES,
  columns: A_COLUMNS,
  indexes: A_INDEXES,
  constraints: A_CONSTRAINT_NAMES,
  marks: [],
};
export const STATE_A2 = {
  tables: A_TABLES,
  columns: A_COLUMNS,
  indexes: A_INDEXES,
  constraints: A_CONSTRAINT_NAMES,
  marks: [MARK_0002.join("|")],
};
export const STATE_B = {
  tables: B_TABLES,
  columns: B_COLUMNS,
  indexes: B_INDEXES,
  constraints: B_CONSTRAINT_NAMES,
  marks: CONSTRAINT_MARKS.map(([name, mark]) => `${name}|${mark}`),
};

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

/* ── لقطة الحالة الكاملة من القاعدة (كل ما يبنى عليه القرار) ──────────── */
export async function snapshot(sql) {
  const tables = (await sql`select tablename from pg_tables where schemaname = 'public' order by 1`).map(
    row => row.tablename,
  );
  const columns = Object.fromEntries(
    (
      await sql`select table_name, string_agg(column_name, ' ' order by column_name) as cols
                  from information_schema.columns where table_schema = 'public' group by table_name`
    ).map(row => [row.table_name, row.cols]),
  );
  const indexes = (await sql`select indexname from pg_indexes where schemaname = 'public' order by 1`).map(
    row => row.indexname,
  );
  const constraints = Object.fromEntries(
    (
      /* contype ‹n› = قيود NOT NULL المسجّلة كقيود بأسماء آلية في PostgreSQL 18
       * حصرًا (17 لا يسجّلها إطلاقًا) — ترشيحها يجعل اللقطة حرفيًا نفسها فوق
       * النسختين؛ وهو الفرق الوحيد بينهما في كل ما يُستقصى هنا (الجداول
       * والأعمدة والفهارس وتعريفات بقية القيود والمشغّلات — مثبت بالاختبار
       * scripts/db-repair-neon.test.mjs على الخادمين معًا). */
      await sql`select conname, pg_get_constraintdef(oid) as def
                  from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'`
    ).map(row => [row.conname, row.def]),
  );
  const triggers = (
    await sql`select tgname, tgrelid::regclass::text as tbl, tgtype
                from pg_trigger where not tgisinternal order by 1`
  ).map(row => `${row.tgname}|${row.tbl}|${row.tgtype}`);
  const dups = {};
  if (tables.includes("workspace_member")) {
    dups.workspace_member = await sql`select identity_id, count(*)::int as n from workspace_member
      where role = 'owner' and status = 'active' group by identity_id having count(*) > 1`;
  }
  if (tables.includes("daily_statement")) {
    dups.daily_statement =
      await sql`select driver_profile_id, requester_identity_id, statement_date, count(*)::int as n
      from daily_statement where status = 'awaiting_confirmation'
      group by 1, 2, 3 having count(*) > 1`;
  }
  return { tables, columns, indexes, constraints, triggers, dups };
}

/* ── مقارنة اللقطة بحالة متوقعة → قائمة مشاكل (فارغة = مطابقة تامة) ───── */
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
    const included = state.marks.includes(`${name}|${mark}`);
    if (included && !definition.includes(mark)) problems.push(`القيد ${name} بصيغة لا تتضمن «${mark}»`);
    if (!included && definition.includes(mark))
      problems.push(`القيد ${name} يتضمن «${mark}» قبل أوانه (هجرة معلقة مطبقة جزئيًا؟)`);
  }
  const wantedTriggers = EXPECTED_TRIGGERS.map(([name, table, type]) => `${name}|${table}|${type}`);
  for (const trigger of wantedTriggers)
    if (!actual.triggers.includes(trigger))
      problems.push(`مشغّل مفقود أو مختلف: ${trigger.replace(/\|/g, " على ")}`);
  for (const trigger of actual.triggers)
    if (!wantedTriggers.includes(trigger))
      problems.push(`مشغّل زائد غير متوقع: ${trigger.replace(/\|/g, " على ")}`);
  for (const [table, rows] of Object.entries(actual.dups))
    if (rows.length > 0)
      problems.push(
        `تكرارات في ${table} كانت ستكسر فهرسًا فريدًا (${rows.length}): ${rows
          .slice(0, 5)
          .map(row => JSON.stringify(row))
          .join(" / ")}`,
      );
  return problems;
}

/* ── فحص النشر (اختياري): وسم micro-app-identity مقابل الالتزام المتوقع ── */
async function publishCheck(env) {
  if (!env[REPAIR_SITE_ENV]) return { skipped: true };
  const out = { published: null, expected: env[REPAIR_EXPECTED_COMMIT_ENV] ?? null };
  if (!out.expected) {
    try {
      out.expected = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    } catch {
      /* يبقى null ويُبلّغ أدناه */
    }
  }
  try {
    const response = await fetch(env[REPAIR_SITE_ENV], {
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
    return { ...out, error: "تعذر معرفة الالتزام المتوقع (لا MICRO_EXPECTED_COMMIT ولا git)" };
  return { ...out, ok: out.published.toLowerCase() === out.expected.toLowerCase() };
}

function sayPublish(publish) {
  if (publish.skipped) {
    say("فحص النشر: لم يُطلب (MICRO_SITE_URL غير مضبوط) — تم التخطي.");
    return null;
  }
  say(`فحص النشر: الالتزام المنشور على الموقع = ${publish.published ?? "غير موجود"}`);
  say(`فحص النشر: الالتزام المتوقع = ${publish.expected ?? "غير معروف"}`);
  if (publish.error !== undefined) {
    say(`فحص النشر: ❌ ${publish.error}`);
    return publish.error;
  }
  if (publish.ok) {
    say("فحص النشر: متطابقان ✅");
    return null;
  }
  const reason =
    "المنشور على الموقع يخالف الالتزام المتوقع (انتظر اكتمال نشر Cloudflare Pages ثم أعد التشغيل)";
  say(`فحص النشر: ❌ ${reason}`);
  return reason;
}

/** جوهر السكربت — يعيد كود الخروج (0 نجاح/جاهزة مسبقاً، 1 رفض/فشل). */
export async function main() {
  const env = process.env;
  if (env[REPAIR_GUARD_ENV] !== "1") {
    say(`رفض: ${REPAIR_GUARD_ENV} ليست 1 — هذا سكربت إصلاح يدوي لقاعدة الإنتاج، ولا يعمل إلا بضبطها صراحةً.`);
    return 1;
  }
  const url = env[REPAIR_URL_ENV];
  if (url === undefined || url.length === 0) {
    say(
      `رفض: ${REPAIR_URL_ENV} غير مضبوط — مرّر رابط قاعدة Neon الكامل في متغير البيئة، لا في المستودع أبدًا.`,
    );
    return 1;
  }
  collectSecrets(url);
  const migrationsDir = env[REPAIR_MIGRATIONS_DIR_ENV] ?? DEFAULT_MIGRATIONS_DIR;
  say("===== سكربت إصلاح قاعدة بيانات Neon — Micro =====");
  say(`الوقت (UTC): ${new Date().toISOString()}`);
  let sql = null;
  try {
    const files = readdirSync(migrationsDir)
      .filter(file => file.endsWith(".sql"))
      .sort();
    const known = [...ALREADY_APPLIED, ...PENDING_FILES].sort();
    if (JSON.stringify(files) !== JSON.stringify(known)) {
      const fileSet = new Set(files);
      const missing = known.filter(file => !fileSet.has(file));
      const unknown = files.filter(file => !known.includes(file));
      say(`فشل: مجلد الهجرات ليس المجموعة المعروفة (20 ملفًا): ${migrationsDir}`);
      if (missing.length > 0) say(`  - ملفات ناقصة: ${missing.join("، ")}`);
      if (unknown.length > 0) say(`  - ملفات زائدة غير متوقعة: ${unknown.join("، ")}`);
      say("النتيجة: فشل ❌ — مجلد هجرات غير معروف؛ شغّل السكربت من جذر مستودع Micro محدّثًا");
      return 1;
    }
    sql = postgres(url, { max: 1, connect_timeout: 10 });
    const versionRow = (
      await sql`select version() as v, current_setting('server_version_num')::int as num`
    )[0];
    say(`الاتصال: ناجح (${versionRow.v.split(" ").slice(0, 2).join(" ")}).`);
    const major = Math.floor(versionRow.num / 10000);
    if (major !== 17 && major !== 18)
      say(
        `تحذير: نسخة الخادم PostgreSQL ${major} خارج النسختين المفحوصتين (17 و18) — نتائج المقارنة غير مضمونة.`,
      );
    const before = await snapshot(sql);
    say(`الحالة الحالية: ${before.tables.length} جدولًا في المخطط العام (public).`);
    const problemsB = compare(before, STATE_B);
    if (problemsB.length === 0) {
      say("الحالة: كل الهجرات مطبقة بالفعل (النتيجة النهائية B) — القاعدة جاهزة، ما في داعي لأي إشي.");
      const publishReason = sayPublish(await publishCheck(env));
      say(
        publishReason === null
          ? "النتيجة: جاهزة مسبقاً ✅"
          : `النتيجة: جاهزة مسبقاً ✅ — لكن فحص النشر فشل: ${publishReason}`,
      );
      return 0;
    }
    const problemsA = compare(before, STATE_A);
    const problemsA2 = compare(before, STATE_A2);
    if (problemsA.length > 0 && problemsA2.length > 0) {
      say(
        "الحالة: غير متوقعة — القاعدة ليست الحالة A (0001 + 0018 + 0019) ولا الحالة A2 " +
          "(0001 + 0002 + 0018 + 0019) ولا النتيجة النهائية B.",
      );
      say("الفروق عن الحالة A المتوقعة:");
      for (const problem of problemsA) say(`  - ${problem}`);
      say("الفروق عن الحالة A2 المتوقعة:");
      for (const problem of problemsA2) say(`  - ${problem}`);
      say("الفروق عن الحالة B النهائية:");
      for (const problem of problemsB) say(`  - ${problem}`);
      say("لم يغيّر السكربت أي شيء وتوقف — حسم الفروق أعلاه يدويًا أولًا ثم أعد التشغيل.");
      say("النتيجة: فشل ❌ — حالة قاعدة غير متوقعة (التفاصيل أعلاه)");
      return 1;
    }
    const isA2 = problemsA.length > 0; // مطابقة A2 حصرًا: 0002 مطبق والباقي لا
    const pending = isA2 ? PENDING_FILES_A2 : PENDING_FILES;
    say(
      isA2
        ? "الحالة: A2 — مطابقة تمامًا (0001 + 0002 + 0018 + 0019 فقط؛ 45 جدولًا، و0002 مطبّق " +
            "بالفعل فلا يُعاد تطبيقه أبدًا). فحوص ما قبل التطبيق كلها خضراء (الجداول والأعمدة والفهارس " +
            "والقيود والمشغّلات والتكرارات)."
        : "الحالة: A — مطابقة تمامًا (0001 + 0018 + 0019 فقط؛ 45 جدولًا). فحوص ما قبل التطبيق كلها خضراء " +
          "(الجداول والأعمدة والفهارس والقيود والمشغّلات والتكرارات).",
    );
    say(
      `التطبيق: ${pending.length} ملفًا بالترتيب الحرفي، كل ملف في معاملة واحدة (فشل ملف = تراجعه الكامل والتوقف الفوري):`,
    );
    const applied = [];
    for (const file of pending) {
      const content = readFileSync(path.join(migrationsDir, file), "utf8");
      try {
        await sql.begin(tx => tx.unsafe(content));
        applied.push(file);
        say(`  - ${file} ✅`);
      } catch (error) {
        say(`  - ${file} ❌`);
        say(`الخطأ الكامل من ${file}:`);
        say(describeError(error));
        say("لم يُطبَّق من هذا الملف أي شيء (معاملته الواحدة تراجعت بالكامل).");
        say(`الملفات التي طبُّقت قبله وبقيت مطبقة (${applied.length}): ${applied.join("، ") || "لا شيء"}.`);
        say(
          `النتيجة: فشل ❌ — توقف عند ${file} (الخطأ الكامل أعلاه) — لا تُصلح شيئًا يدويًا؛ أرسل المخرجات كما هي`,
        );
        return 1;
      }
    }
    const after = await snapshot(sql);
    const problems = compare(after, STATE_B);
    if (problems.length > 0) {
      say("التحقق بعد التطبيق: فشل — الفروق عن المتوقع:");
      for (const problem of problems) say(`  - ${problem}`);
      say("النتيجة: فشل ❌ — التطبيق تم لكن التحقق كشف فروقًا (أعلاه)");
      return 1;
    }
    const alterTotal = Object.values(ALTER_ADDED_COLUMNS).reduce((sum, cols) => sum + cols.length, 0);
    const v2Indexes = after.indexes.filter(index => index.startsWith("idx_manage_v2")).length;
    say("التحقق بعد التطبيق — كل فحص مقابل المتوقع:");
    say(`  - عدد الجداول: ${after.tables.length}/56 ✅`);
    say(`  - الجداول الـ 11 الجديدة موجودة: ${NEW_TABLES.join("، ")} ✅`);
    say("  - manage_record غير موجود ✅ (أنشأه 0004 ثم أسقطه 0020 — النتيجة النهائية لا تحتاجه)");
    say(`  - الأعمدة الـ 19 الجديدة على الجداول القائمة: ${alterTotal}/19 ✅`);
    say("  - أعمدة الجداول الـ 11 الجديدة كاملة (بينها identity_suspension.lift_reason من 0015) ✅");
    say(
      "  - القيود الثلاثة بالصيغة الجديدة: market_moderation_event_object_type_check تتضمن market_report، " +
        "وsupplier_profile_status_check تتضمن active وremoved، وdriver_profile_status_check تتضمن removed ✅ " +
        "(مع delivery_request_need_type_check تتضمن period_booking)",
    );
    say("  - driver_profile_identity_id_key غير موجود (أسقطه 0014) ✅");
    say(`  - فهارس idx_manage_v2%: ${v2Indexes}/15 ✅`);
    say(
      "  - المشغّلات: اثنان فقط — manage_ledger_entry_append_only على ledger_entry " +
        "وmanage_ledger_posting_append_only على ledger_posting، كل واحد BEFORE UPDATE+DELETE ✅",
    );
    say("  - التكرارات: workspace_member صفر وdaily_statement صفر ✅");
    say(
      `  - المطابقة الحرفية الكاملة للمخطط: ${Object.keys(after.constraints).length} قيدًا و` +
        `${after.indexes.length} فهرسًا كما هو متوقع تمامًا ✅`,
    );
    const publishReason = sayPublish(await publishCheck(env));
    if (publishReason !== null) {
      say(`النتيجة: فشل ❌ — القاعدة أُصلحت وتحققت بالكامل، لكن فحص النشر فشل: ${publishReason}`);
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
