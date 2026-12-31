/**
 * 4ج — بيانات الحالة المتوقعة للهجرة 0028_delivery_v2_part4c.sql (شواهد قبر
 * المشروع الموحد — عمود «حذف الحساب» الطبقة الأولى). بنمط manage.v2.schema
 * (0018) وmanage.dropRecord (0020): قاعدة مخصّصة فارغة فوق PostgreSQL
 * الحقيقية، بدلالات عدّاء المستودع الحرفية (harness.ts applyMigrations:
 * إسقاط أسطر «--» والفصل على «؛»). ما يُختبر:
 *
 *  1. الشكل الحرفي: network_project بعد كل الهجرات يحمل أعمدته التسعة
 *     القائمة (0021 + عمودا إيقاف التوصيل من 0023) زائد عمودي 0028 فقط —
 *     deleted_at BIGINT NULL وdeleted_by TEXT NULL — مجموعات ضيقة: أي عمود
 *     زائد يفشل كما يفشل الناقص.
 *  2. فهرس التفرد صار جزئيًا: (owner_identity_id, ordinal) WHERE deleted_at
 *     IS NULL — والفهرس الأدنى غير الفريد (idx_network_project_owner) باقٍ
 *     كما هو.
 *  3. السلوك: مشروعان نشطان بنفس (المالك، الترتيب) يتعارضان (القيد نفسه
 *     الذي كان قبل 0028)؛ قبر أحدهما (deleted_at/deleted_by) يحرّر الترتيب
 *     لمشروع العائد الجديد (لا 409 كاذبة على حساب عاد)؛ والصف المدفون
 *     يبقى في الجدول (القبر سطر، لا حذف).
 *  4. مسار الترقية: قاعدة معمّرة بـ0001–0027 (مشروع نشط وآخر مدفون سلفًا
 *     غير ممكن — لا عمود قبر قبل 0028؛ مشروع نشط فقط) ثم 0028 وحدها —
 *     الصف القائم يبقى بلا قبر (NULL) والفهرس الكامل القديم ذهب وحل
 *     الجزئي محله.
 *  5. D-003 (إضافة محضة): كل عبارات الملف من أربعة أنواع فقط — ADD COLUMN
 *     ×2 وDROP INDEX IF EXISTS وCREATE UNIQUE INDEX جزئي — لا DROP TABLE
 *     ولا ALTER لعمود قائم ولا DELETE ولا UPDATE (لا مساس بيانات).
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

interface ColumnSpec {
  name: string;
  type: string;
  nullable: boolean;
}

function col(name: string, type: string, nullable = false): ColumnSpec {
  return { name, type, nullable };
}

/** أعمدة network_project الم Expected — بالمجموعة الضيقة.
 * 0021 (التسعة الأساسية) + 0023 (عمودا الإيقاف) + 0028 (عمودا القبر).
 * phase3-general (أمر المالك 27/12/2026 — DOC-054): عمودا الإضافة المحضة
 * 0046 (manage_project_id — ربط المشروع الواحد للهوية والاسم، ON DELETE
 * SET NULL) و0048 (photo_media_id — صورة المشروع) دخلا القائمة لأن
 * التشغيل الكامل يطبق كل الترحيلات. */
const EXPECTED_COLUMNS: ColumnSpec[] = [
  col("id", "text"),
  col("owner_identity_id", "text"),
  col("name", "text"),
  col("manage_enabled", "boolean"),
  col("ordinal", "integer"),
  col("created_at", "bigint"),
  col("updated_at", "bigint"),
  col("delivery_suspended_reason", "text", true),
  col("delivery_suspended_at", "bigint", true),
  col("deleted_at", "bigint", true),
  col("deleted_by", "text", true),
  col("manage_project_id", "uuid", true),
  col("photo_media_id", "text", true),
];
/* الترقية وحدها (0001–0027 ثم 0028): مجموعة الأحد عشر كما كانت قبل
 * phase3-general — عمودا 0046 و0048 يصلان بالتطبيق الكامل لا بالترقية
 * المنفردة. */
const EXPECTED_COLUMNS_UP_TO_0028: ColumnSpec[] = [
  col("id", "text"),
  col("owner_identity_id", "text"),
  col("name", "text"),
  col("manage_enabled", "boolean"),
  col("ordinal", "integer"),
  col("created_at", "bigint"),
  col("updated_at", "bigint"),
  col("delivery_suspended_reason", "text", true),
  col("delivery_suspended_at", "bigint", true),
  col("deleted_at", "bigint", true),
  col("deleted_by", "text", true),
];

async function columnsOf(client: postgres.Sql, table: string): Promise<ColumnSpec[]> {
  const rows = await client`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
    ORDER BY ordinal_position`;
  return rows.map(r => ({ name: r.column_name, type: r.data_type, nullable: r.is_nullable === "YES" }));
}

async function indexDef(client: postgres.Sql, index: string): Promise<string | null> {
  const rows = await client`
    SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = ${index}`;
  return rows.length === 1 ? String(rows[0].indexdef) : null;
}

describe("4ج: 0028 — بيانات الحالة المتوقعة لشواهد قبر المشروع الموحد", () => {
  let admin: postgres.Sql | null = null;
  const databases: string[] = [];

  afterAll(async () => {
    if (admin !== null) {
      // الإسقاط بالتوازي لا متتابعاً: تحت حمل CI تجاوز مجموع ثلاث إسقاطات
      // متتابعة فوق اتصال إداري واحد (max: 1) مهلة الهوك الافتراضية
      // (10 ثوانٍ) ففشل الملف كجناح بعد نجاح كل اختباراته — run 48501697389
      // على main بعد دمج PR #429: 1882/1882 اختباراً نجح و«Hook timed out
      // in 10000ms» على هذا الهوك وحده. التوازي فوق تجمّع بعرض كافٍ
      // (newDatabase) يجعل زمن التنظيف أقصى إسقاط واحد لا مجموعها،
      // والمهلة الصريحة 60 ثانية احتياطٌ خلفي موثق. (ثابت pool محلي: تضييق
      // admin !== null لا ينتقل إلى داخل إغلاق callback في TypeScript.)
      const pool = admin;
      await Promise.all(databases.map(name => pool`drop database if exists ${pool(name)}`));
      await pool.end();
    }
  }, 60_000);

  async function newDatabase(tag: string): Promise<postgres.Sql> {
    const base = process.env.MICRO_TEST_PG_CONNECTION;
    if (!base)
      throw new Error("MICRO_TEST_PG_CONNECTION is not set (prototype vitest globalSetup provides it)");
    // تجمّع بعرض كافٍ (لا max: 1) ليصبح إسقاط القواعد في afterAll متوازياً
    // فعلاً: باتصال واحد تتكدّس الاستعلامات على التسلسل نفسه الذي فشل
    // (run 48501697389)؛ العرض 8 يغطي الإسقاطات المتوازية في هذا الملف
    // (3 قواعد) مع فائض رأس.
    admin ??= postgres(base, { max: 8 });
    const name = `micro_p48_${tag}_${Math.random().toString(36).slice(2, 10)}`;
    const existing = await admin`select 1 as ok from pg_database where datname = ${name}`;
    if (existing.length === 0) {
      await admin`create database ${admin(name)}`;
    }
    databases.push(name);
    const withoutDb = base.replace(/\/[^/]*$/, "");
    return postgres(`${withoutDb}/${name}`, { max: 1 });
  }

  /** الترتيب الحرفي لعدّاء المستودع: كل الملفات، بترتيب الأسماء. */
  async function applyAll(client: postgres.Sql): Promise<void> {
    // نفس دلالات harness.ts: قراءة الدليل، ترتيب الأسماء، عبارات العدّاء.
    const names = (await import("node:fs"))
      .readdirSync(migrationsDir)
      .filter(n => n.endsWith(".sql"))
      .sort();
    expect(names[names.length - 1]).toBe(
      "0061_project_wipe_permission.sql" /* أمر المالك 31/12/2026 (صلاحية المسح): الأخير صار 0061. */ /* أمر «المكونات المحفوظة» 31/12/2026 (م1): أضيف 0059_saved_components.sql بعده فآخر ملف صار 0059 (جدول saved_component وثلاثة أعمدة اختيارية في product_component). */ /* دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): 0054 من فرعنا يدخل قبل 0055–0057 فآخر ملف يبقى 0057. */ /* نق1 (أمر manage-batch-a 28/12/2026): وقت الطلب ومدته — آخر ملف صار 0057. */ /* نق12: كان آخر ملف 0056. */ /* سوق-73: كان آخر ملف 0053. */ /* market-part1 (مراجعة PR 477): ترحيلات 0042-0045 بعد 0041 فآخر ملف صار 0045. */ /* دمج فرع العموم (أمر المتابعة 27/12/2026): ترحيلات 0046-0049 دخلت والوهمي في الاختبار تقدم مع آخر حقيقية. */ /* دمج التمويل (أمر المتابعة 27/12/2026): ترحيل 0050_sale_title.sql دخل أيضاً — 52 ملفاً آخرها 0052. */,
    ); /* سوق-5 أمر المرحلة 1-ب (نفس-الـPR 25/12/2026): أضيف 0041_market_contact_hours.sql بعده (ترحيل بيانات ساعات التواصل)، فآخر ملف صار 0041 (وكان 0040 لأمر مواعيد الدفع DOC-046). */ /* أمر ما قبل الإطلاق 4.1 (نفس-الـPR 22/12/2026): أضيف 0039_identity_deleted_at.sql بعده (شاهد قبر الهوية deleted_at على network_identity)، فآخر ملف صار 0039. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 4، نفس-الـPR 20/12/2026): أضيف 0038_market_legacy_drop.sql بعده (إسقاط مخطط السوق القديم بترتيب المفاتيح الأجنبية)، فآخر ملف صار 0038. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): أضيف 0037_market_vendor_phone.sql بعده (أرقام المورد — mk_vendor_phone بتصميم MK-28)، فآخر ملف صار 0037. */ /* الموجة 6 (سوق Micro): أضيف 0036_market_notifications.sql بعده (المحفوظة والتنبيهات — علم S-10 ونوع وثيقة التوثيق)، فآخر ملف صار 0036. */ /* الموجة 5 (سوق Micro): أضيف 0035_market_my_listings.sql بعده (إعلاناتي — مفتاح منع تكرار تنبيهات الحداثة)، فآخر ملف صار 0035. */ /* الموجة 4 (سوق Micro): أضيف 0034_market_editor.sql بعده (محرر السوق — بصمة المحتوى وحد الإعلانات)، فآخر ملف صار 0034. */ /* الموجة 3 (سوق Micro): أضيف 0033_market_detail.sql بعده (تفاصيل السوق — MK-15/16/17)، فآخر ملف صار 0033. */ /* الموجة 2 (سوق Micro): أضيف 0032_market_contact_events.sql بعده (أحداث التواصل — MK-14)، فآخر ملف صار 0032. */ /* الموجة 1 (سوق Micro): أضيف 0031_market_listing_no_start.sql بعده (بداية الترقيم — بلا أي تغيير مخطط)، فآخر ملف صار 0031. */ /* الموجة 0 (سوق Micro): أضيف 0029_market_v2_foundation.sql و0030_market_v2_seed.sql بعده، فآخر ملف صار 0030. */
    for (const file of names) {
      for (const statement of runnerStatements(migrationSql(file))) {
        await client.unsafe(statement);
      }
    }
  }

  // لا حالة مشتركة: كل اختبار يبني قاعدته (نمط manage.v2.schema).

  it("fresh full run: exact expected columns on network_project + the partial unique index", async () => {
    const client = await newDatabase("fresh");
    try {
      await applyAll(client);
      // المجموعة الضيقة: التسعة القائمة + عمودا 0028 فقط.
      expect(await columnsOf(client, "network_project")).toEqual(EXPECTED_COLUMNS);
      // الفهرس الجزئي: تفرد (المالك، الترتيب) على النشطة وحدها.
      const unique = await indexDef(client, "uq_network_project_owner_ordinal");
      expect(unique).not.toBeNull();
      expect(unique as string).toContain("CREATE UNIQUE INDEX");
      expect(unique as string).toContain("owner_identity_id, ordinal");
      expect(unique as string).toContain("deleted_at IS NULL");
      // الفهرس الأدنى غير الفريد باقٍ كما هو (0021 لم يمسه 0028).
      const owner = await indexDef(client, "idx_network_project_owner");
      expect(owner).toContain("CREATE INDEX");
      expect(owner as string).not.toContain("deleted_at");
    } finally {
      await client.end();
    }
  });

  it("behaviour: active duplicates still conflict; a tombstone frees the ordinal and the row stays", async () => {
    const client = await newDatabase("behaviour");
    try {
      await applyAll(client);
      await client.unsafe(
        `INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at)
         VALUES ('p48-owner', 'p48-sub', 'p48@example.test', 1, 'مالك القبر', 1, 1)`,
      );
      await client.unsafe(
        `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
         VALUES ('p48-p1', 'p48-owner', 'مشروع أول', 1, 1, 1)`,
      );
      // القيد نفسه الذي كان قبل 0028: نشطان بنفس (المالك، الترتيب) يتعارضان.
      await expect(
        client.unsafe(
          `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
           VALUES ('p48-p2', 'p48-owner', 'مشروع ثانٍ', 1, 1, 1)`,
        ),
      ).rejects.toThrow(/uq_network_project_owner_ordinal/);
      // القبر: يضبط deleted_at/deleted_by (كما يكتبه حذف الحساب) ويحرر الترتيب.
      await client.unsafe(
        `UPDATE network_project SET deleted_at = 5, deleted_by = 'p48-owner' WHERE id = 'p48-p1'`,
      );
      await client.unsafe(
        `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
         VALUES ('p48-p2', 'p48-owner', 'مشروع العائد', 1, 2, 2)`,
      );
      // الصف المدفون باقٍ في الجدول (القبر سطر، لا حذف — مفاتيح السجلات المشتركة).
      const tombed = await client`SELECT id, deleted_at, deleted_by FROM network_project WHERE id = 'p48-p1'`;
      expect(tombed.length).toBe(1);
      expect(Number(tombed[0].deleted_at)).toBe(5);
      expect(String(tombed[0].deleted_by)).toBe("p48-owner");
      // النشط وحده (مشروع العائد) والمدفون وحده (مشروع الأول): اثنان في الجدول
      // ونشط واحد — القبر حرر الترتيب 1 لمشروع العائد.
      const total = await client`SELECT count(*)::int AS n FROM network_project`;
      const active = await client`SELECT count(*)::int AS n FROM network_project WHERE deleted_at IS NULL`;
      expect(total[0].n).toBe(2);
      expect(active[0].n).toBe(1);
      // والقيد ما زال يحرس النشطة: نشط ثانٍ على ترتيب نشط يتعارض، وعلى
      // الترتيب الحر الثاني يُقبل.
      await expect(
        client.unsafe(
          `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
           VALUES ('p48-p3', 'p48-owner', 'نشط ثالث على ترتيب نشط', 1, 3, 3)`,
        ),
      ).rejects.toThrow(/uq_network_project_owner_ordinal/);
      await client.unsafe(
        `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
         VALUES ('p48-p3', 'p48-owner', 'نشط ثالث على الترتيب الثاني', 2, 3, 3)`,
      );
      const activeAfter =
        await client`SELECT count(*)::int AS n FROM network_project WHERE deleted_at IS NULL`;
      expect(activeAfter[0].n).toBe(2);
    } finally {
      await client.end();
    }
  });

  it("upgrade path: a populated 0001–0027 database upgrades through 0028 alone", async () => {
    const client = await newDatabase("upgrade");
    try {
      // ما قبل 0028: كل ملف حتى 0027 بترتيب الأسماء (دلالات العدّاء نفسها).
      const names = (await import("node:fs"))
        .readdirSync(migrationsDir)
        .filter(n => n.endsWith(".sql"))
        .sort();
      const before = names.filter(n => n < "0028_delivery_v2_part4c.sql");
      expect(before[before.length - 1]).toBe("0027_delivery_v2_removal.sql");
      for (const file of before) {
        for (const statement of runnerStatements(migrationSql(file))) {
          await client.unsafe(statement);
        }
      }
      // قبل 0028: الفهرس كامل غير جزئي، ولا عمود قبر أصلاً.
      const columnsBefore = await columnsOf(client, "network_project");
      expect(columnsBefore.map(c => c.name)).not.toContain("deleted_at");
      const fullIndex = await indexDef(client, "uq_network_project_owner_ordinal");
      expect(fullIndex as string).not.toContain("deleted_at IS NULL");
      // مشروع نشط قائم (لا يمكن أن يكون مدفونًا قبل وجود العمود).
      await client.unsafe(
        `INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at)
         VALUES ('p48-up-owner', 'p48-up-sub', 'p48-up@example.test', 1, 'مالك الترقية', 1, 1)`,
      );
      await client.unsafe(
        `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
         VALUES ('p48-up-p1', 'p48-up-owner', 'مشروع قبل الترقية', 1, 1, 1)`,
      );
      // الترقية: 0028 وحدها، بدلالات العدّاء الحرفية.
      for (const statement of runnerStatements(migrationSql("0028_delivery_v2_part4c.sql"))) {
        await client.unsafe(statement);
      }
      // الصف القائم بلا قبر (NULL) — الترقية لا تكتب قيماً في البيانات.
      const rows = await client`SELECT deleted_at, deleted_by FROM network_project WHERE id = 'p48-up-p1'`;
      expect(rows.length).toBe(1);
      expect(rows[0].deleted_at).toBeNull();
      expect(rows[0].deleted_by).toBeNull();
      // الأعمدة بعد الترقية = المجموعة المتوقعة نفسها (إلى 0028 — عمودا
      // phase3-general 0046/0048 يصلان بالتطبيق الكامل لا بالترقية المنفردة).
      expect(await columnsOf(client, "network_project")).toEqual(EXPECTED_COLUMNS_UP_TO_0028);
      // الفهرس الكامل ذهب وحل الجزئي محله.
      const upgraded = await indexDef(client, "uq_network_project_owner_ordinal");
      expect(upgraded as string).toContain("deleted_at IS NULL");
      // والقيد ما زال يحرس النشطة.
      await expect(
        client.unsafe(
          `INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at)
           VALUES ('p48-up-p2', 'p48-up-owner', 'تعارض بعد الترقية', 1, 2, 2)`,
        ),
      ).rejects.toThrow(/uq_network_project_owner_ordinal/);
    } finally {
      await client.end();
    }
  });

  it("D-003 pure-addition: every statement of 0028 is one of the four authorized kinds", async () => {
    const statements = runnerStatements(migrationSql("0028_delivery_v2_part4c.sql"));
    expect(statements.length).toBe(4);
    for (const statement of statements) {
      // التطبيع: عبارات الملف متعددة الأسطر (CREATE UNIQUE INDEX على
      // سطرين) — التطابق على الفراغات الموحدة.
      const flat = statement.replace(/\s+/g, " ").trim();
      const kind = /^ALTER TABLE network_project ADD COLUMN deleted_(at|by) /i.test(flat)
        ? "add-tombstone-column"
        : flat === "DROP INDEX IF EXISTS uq_network_project_owner_ordinal"
          ? "drop-old-full-index"
          : /^CREATE UNIQUE INDEX uq_network_project_owner_ordinal ON network_project\(owner_identity_id, ordinal\) WHERE deleted_at IS NULL$/i.test(
                flat,
              )
            ? "create-partial-index"
            : "unexpected";
      expect(kind).not.toBe("unexpected");
    }
    // لا مساس بيانات: لا DELETE ولا UPDATE ولا DROP TABLE في الملف.
    for (const forbidden of ["DELETE FROM", "UPDATE ", "DROP TABLE", "TRUNCATE", "DROP COLUMN"]) {
      expect(migrationSql("0028_delivery_v2_part4c.sql")).not.toContain(forbidden);
    }
  });
});
