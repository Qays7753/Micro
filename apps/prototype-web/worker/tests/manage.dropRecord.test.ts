/**
 * M6.5 acceptance (Phase 6 — owner decision 3, IMPACT §15; TRACKER decision
 * log D-8): the manage_record drop migration `0020_drop_manage_record.sql`.
 *
 * Proven over a DEDICATED EMPTY database (the manage.v2.schema pattern), with
 * the repository runner's exact statement-split semantics (harness.ts
 * applyMigrations: strip `--` lines, split on `;`):
 *
 *   1. ordering: 0004 creates manage_record; 0020 (applied after 0019, in
 *      filename order) drops it — fresh setup (all migrations in order) ends
 *      with NO manage_record;
 *   2. the existing-schema upgrade path: a database holding 0001–0019 (the
 *      table present, with a synthetic row) upgrades through 0020 and the
 *      table is gone afterwards — no data migration (D-1), forward-only;
 *   3. the historical migration 0004 stays untouched in the history;
 *   4. what 0020 must NOT touch: the manage_migration receipts table (only
 *      manage_record is authorized by decision 3/D-8 — it stays, dormant),
 *      the workspace/manage_owner_link foundation, and the Manage v2 §3
 *      tables (0018/0019) with their rows intact.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { workerRoot } from "./harness.ts";

const migrationsDir = path.join(workerRoot, "db", "migrations-pg");

/** Runner semantics — a literal mirror of harness.ts applyMigrations. */
function runnerStatements(sqlText: string): string[] {
  return sqlText
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0);
}

function migrationSql(name: string): string {
  return readFileSync(path.join(migrationsDir, name), "utf8");
}

async function tableExists(client: postgres.Sql, table: string): Promise<boolean> {
  const rows = await client`
    SELECT 1 AS ok FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ${table}`;
  return rows.length === 1;
}

describe("M6.5: 0020 drops manage_record — ordering, fresh setup, upgrade path", () => {
  let admin: postgres.Sql | null = null;
  const databases: string[] = [];

  afterAll(async () => {
    if (admin !== null) {
      // الإسقاط بالتوازي لا متتابعاً — عائلة الفشل نفسها التي ضربت
      // migration.0028.part4c.schema.test.ts (run 48501697389 على main:
      // كل الاختبارات نجحت وفشل هوك afterAll وحده بمهلة 10 ثوانٍ
      // لمجموع إسقاطات متتابعة فوق اتصال إداري واحد)؛ هذا الملف نفسه
      // يُسقط قاعدتين بنمط المتتابعة نفسه فطُبّق عليه الإصلاح ذاته:
      // توازٍ فوق تجمّع بعرض كافٍ ثم مهلة صريحة 60 ثانية احتياطاً خلفياً.
      // (ثابت pool محلي: تضييق admin !== null لا ينتقل إلى داخل إغلاق
      // callback في TypeScript.)
      const pool = admin;
      await Promise.all(databases.map(name => pool`drop database if exists ${pool(name)}`));
      await pool.end();
    }
  }, 60_000);

  async function newDatabase(tag: string): Promise<postgres.Sql> {
    const base = process.env.MICRO_TEST_PG_CONNECTION;
    if (!base)
      throw new Error("MICRO_TEST_PG_CONNECTION is not set (prototype vitest globalSetup provides it)");
    // تجمّع بعرض كافٍ (لا max: 1) ليصبح الإسقاط المتوازي في afterAll
    // حقيقياً (قاعدتان هنا) — بنفس مسوّغ migration.0028.part4c.
    admin ??= postgres(base, { max: 8 });
    const name = `micro_m65_${tag}_${Math.random().toString(36).slice(2, 10)}`;
    const existing = await admin`select 1 as ok from pg_database where datname = ${name}`;
    if (existing.length === 0) {
      await admin`create database ${admin(name)}`;
    }
    databases.push(name);
    const withoutDb = base.replace(/\/[^/]*$/, "");
    return postgres(`${withoutDb}/${name}`, { max: 1 });
  }

  it("fresh setup (all migrations in filename order) ends with NO manage_record", async () => {
    const client = await newDatabase("fresh");
    try {
      const names = readFileSync(path.join(migrationsDir, "0020_drop_manage_record.sql"), "utf8");
      expect(names).toContain("DROP TABLE manage_record");
      // Apply EVERY migration in order — the harness's exact semantics.
      const files = [...new Set([...(await import("node:fs")).readdirSync(migrationsDir)])]
        .filter(name => name.endsWith(".sql"))
        .sort();
      expect(files[0]).toBe("0001_init.sql");
      /* ديليفري v2 — الجزء 3ج من خطة التسليم (نفس-الـPR 06/12/2026):
       * آخر ملف هجرة يحدد ترتيب التطبيق (كان 0024 مسار التنفيذ والمال
       * والجدولان الإداريان على القاعدة الفارغة — D-003؛ أعمدة على
       * delivery_booking وجدولان جديدان فلا يمس manage_record ولا أي جدول
       * مانج)؛ هذا الاختبار يبقى على غرضه: الترتيب والقاعدة الناتجة بلا
       * manage_record (نمط تحديث الدبوس 0022→0023 نفسه من إكمال 3ب). */
      /* ديليفري v2 — الجزء 4ج (نفس-الـPR 08/12/2026): آخر ملف صار
       * 0028_delivery_v2_part4c.sql (شواهد قبر المشروع الموحد — عمودا
       * deleted_at/deleted_by على network_project وإعادة فهرس التفرد جزئيًا
       * على النشطة؛ إضافة محضة لا تمس بيانات ولا جدولاً قائماً — D-003)؛
       * هذا الاختبار يبقى على غرضه: الترتيب والقاعدة الناتجة بلا
       * manage_record.
       * ديليفري v2 — الجزء 4ب (نفس-الـPR 08/12/2026): آخر ملف كان
       * 0027_delivery_v2_removal.sql (إزالة القديم — إسقاط مخطط v1
       * الصفري بD-003 وإزالة العمود الميت admin_case_id).
       * ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): آخر ملف كان
       * 0026_delivery_v2_part4a.sql (اقتراحات الاتفاق وقرار اعتراض التقييم)؛
       * 0025 (التقييم والسمعة) سابقًا. */
      expect(files[files.length - 1]).toBe(
        "0061_project_wipe_permission.sql" /* أمر المالك 31/12/2026 (صلاحية المسح): الأخير صار 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026 (م1): أضيف 0059_saved_components.sql بعده فآخر ملف صار 0059 (جدول saved_component وثلاثة أعمدة اختيارية في product_component). */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 0054 من فرعنا يدخل قبل 0055–0057 فآخر ملف يبقى 0057. */ /* نق1 (أمر manage-batch-a 28/12/2026): وقت الطلب ومدته — آخر ملف صار 0057. */ /* نق12: كان آخر ملف 0056. */ /* سوق-73: كان آخر ملف 0053. */ /* أمر باقي السوق (DOC-056، 27/12/2026): أضيف 0051_category_tile_order.sql و0052_market_listing_price_changed_at.sql بعدها فآخر ملف صار 0052. */,
      ); /* market-part1 (مراجعة PR #477، نفس-الـPR 27/12/2026): ترحيلات 0042-0045 (حالة ما قبل الإيقاف الإداري والبلاغ الآلي وremoved_at ومشاهدات المسجل) بعد 0041 فآخر ملف صار 0045. */ /* سوق-5 أمر المرحلة 1-ب (نفس-الـPR 25/12/2026): أضيف 0041 (ترحيل بيانات ساعات التواصل) بعده، فآخر ملف صار 0041 (وكان 0040 لأمر مواعيد الدفع DOC-046). */ /* أمر ما قبل الإطلاق 4.1 (نفس-الـPR 22/12/2026): أضيف 0039 (شاهد قبر الهوية deleted_at على network_identity) بعده، فآخر ملف صار 0039. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 4، نفس-الـPR 20/12/2026): أضيف 0038_market_legacy_drop.sql بعده (إسقاط مخطط السوق القديم)، فآخر ملف صار 0038. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): أضيف 0037 (أرقام المورد — mk_vendor_phone بتصميم MK-28) بعد 0036 فآخر ملف صار 0037. */ /* الموجة 6 (سوق Micro): أضيف 0036 (المحفوظة والتنبيهات — علم S-10 ونوع الوثيقة) بعد 0035 فآخر ملف صار 0036. */ /* الموجة 5 (سوق Micro): أضيف 0035 (إعلاناتي — مفتاح منع تكرار الحداثة) بعد 0034 فآخر ملف صار 0035. */ /* الموجة 4 (سوق Micro): أضيف 0034 (محرر السوق) بعد 0033 فآخر ملف صار 0034. */ /* الموجة 3 (سوق Micro): أضيف 0033 (تفاصيل السوق — MK-15/16/17) بعد 0032 فآخر ملف صار 0033. */ /* الموجة 2 (سوق Micro): أضيف 0032 (أحداث التواصل — MK-14) بعد 0031 فآخر ملف صار 0032. */ /* الموجة 1 (سوق Micro): أضيف 0031 (بداية الترقيم) بعد 0030 فآخر ملف صار 0031. */ /* الموجة 0 (سوق Micro): أضيف 0029/0030 بعد 0028 فآخر ملف صار 0030. */ /* دمج فرع العموم (أمر المتابعة 27/12/2026): ترحيلات 0046-0049 دخلت والوهمي في الاختبار تقدم مع آخر حقيقية. */ /* دمج التمويل (أمر المتابعة 27/12/2026): ترحيل 0050_sale_title.sql دخل أيضاً — 52 ملفاً آخرها 0052. */
      for (const file of files) {
        for (const statement of runnerStatements(migrationSql(file))) {
          await client.unsafe(statement);
        }
      }
      // 0004 created it, 0020 dropped it: the fresh schema has no table.
      expect(await tableExists(client, "manage_record")).toBe(false);
      // The historical creator stays in the history untouched.
      expect(migrationSql("0004_manage_records.sql")).toContain("CREATE TABLE manage_record");
      // What 0020 must NOT touch:
      expect(await tableExists(client, "manage_migration")).toBe(true); // dormant, owner decision pending
      expect(await tableExists(client, "manage_owner_link")).toBe(true);
      expect(await tableExists(client, "workspace")).toBe(true);
      for (const t of [
        "project",
        "box",
        "product",
        "sale",
        "sale_line",
        "balance_line",
        "operation",
        "ledger_entry",
        "ledger_posting",
        "absence_event",
        "reconciliation",
      ]) {
        expect(await tableExists(client, t)).toBe(true);
      }
    } finally {
      await client.end();
    }
  });

  it("existing-schema upgrade path: a populated 0001–0019 database upgrades through 0020", async () => {
    const client = await newDatabase("upgrade");
    try {
      // Build the pre-0020 world: every migration before 0020, in order.
      const files = (await import("node:fs"))
        .readdirSync(migrationsDir)
        .filter((name: string) => name.endsWith(".sql") && name < "0020_drop_manage_record.sql")
        .sort();
      for (const file of files) {
        for (const statement of runnerStatements(migrationSql(file))) {
          await client.unsafe(statement);
        }
      }
      // The table exists and carries a synthetic v1 row.
      expect(await tableExists(client, "manage_record")).toBe(true);
      await client.unsafe(`
        INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at)
        VALUES ('m65-identity', 'm65-sub', 'm65@example.test', 1, 'مالك الترقية', 1, 1)`);
      await client.unsafe(`
        INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at)
        VALUES ('ws_m65', 'مساحة الترقية', 'm65-identity', 1, 1, 1, 1)`);
      await client.unsafe(`
        INSERT INTO manage_record (workspace_id, family, record_id, data_json, updated_at)
        VALUES ('ws_m65', 'financial-events', 'f-1', '{"amountMinor":500}', 1)`);
      // A Manage v2 project row proves 0020 leaves the §3 store alone.
      await client.unsafe(`
        INSERT INTO project (id, name, owner_account_id, created_at)
        VALUES ('11111111-1111-4111-8111-111111111111', 'مشروع v2 قبل الترقية', 'm65-owner', now())`);
      // The upgrade: 0020 alone, on the existing schema.
      for (const statement of runnerStatements(migrationSql("0020_drop_manage_record.sql"))) {
        await client.unsafe(statement);
      }
      // The v1 store is gone (no data migration — D-1: the local export stays
      // the recovery source; the server copy was derived, never primary).
      expect(await tableExists(client, "manage_record")).toBe(false);
      // Everything around it is exactly as it was.
      expect(await tableExists(client, "manage_migration")).toBe(true);
      expect(await tableExists(client, "manage_owner_link")).toBe(true);
      const project =
        await client`SELECT name FROM project WHERE id = '11111111-1111-4111-8111-111111111111'`;
      expect(project.length).toBe(1);
      const workspace = await client`SELECT display_name FROM workspace WHERE id = 'ws_m65'`;
      expect(workspace.length).toBe(1);
    } finally {
      await client.end();
    }
  });

  it("the drop statement set is exactly the single DROP (no orphan references, no other drops)", async () => {
    const statements = runnerStatements(migrationSql("0020_drop_manage_record.sql"));
    expect(statements).toHaveLength(1);
    expect(statements[0]).toBe("DROP TABLE manage_record");
  });
});
