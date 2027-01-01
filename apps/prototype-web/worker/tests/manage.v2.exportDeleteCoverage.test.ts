/**
 * M-30 (أمر حماية البيانات والتوصيل 26/12/2026): حارس تغطية التصدير
 * والحذف فوق جداول القاعدة — كل جدول بمفتاح أجنبي إلى project (مصدر
 * الحقيقة: كتالوج PostgreSQL نفسه بعد تطبيق كل الترحيلات) يجب أن يكون
 * في قائمة التصدير MANAGE_DATA_TABLES وفي قائمة الحذف MANAGE_DELETE_ORDER
 * معاً؛ جدول يغيب عن إحداهما يعيد إنتاج عطل 0040 نفسه (تصدير بلا
 * المواعيد، أو مسح/حذف حساب بـ500 على FK) — الحارس يفشل صريحاً.
 *
 * ومعه قبول البند على العامل الحقيقي وPostgreSQL: التصدير يحمل المواعيد
 * ودفعاتها، والمسح ينجح بوجودها ويُصفّر الجدولين، وحذف الحساب كله
 * (POST /api/account/delete) ينجح بوجودها — كان 500 قبل البند لأن الحذف
 * يترك payment_schedule يشير إلى project محذوف.
 *
 * Posture: Miniflare فوق قاعدة الملف المعزولة (كل الترحيلات مُطبّقة
 * عبر harness.ts)؛ كتالوج FK يُقرأ عبر scopedClient مباشرة.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import {
  deleteManageProject,
  exportManageProject,
  MANAGE_DATA_TABLES,
  MANAGE_DELETE_ORDER,
  MANAGE_EXPORT_VERSION,
} from "../application/manage/exportDelete.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** مصدر الحقيقة الوحيد للحارس: كل الجداول التي تحمل FK إلى project —
 * يُقرأ من كتالوج القاعدة نفسها، لا من قائمة يدوية.
 *
 * M-06 (أمر phase3-general — 27/12/2026، DOC-054): روابط الهوية فقط
 * (ON DELETE SET NULL) مستثناة بتوثيق — عطل 0040 الذي يصطاده هذا الحارس
 * (500 على FK عند حذف/مسح project) مستحيل عليها بالتعريف، وصفوفها لا
 * تُفقد عند حذف الدفتر بل تبقى (مشروع التوصيل وحجوزاته كما أمر المالك:
 * «حذف دفتر Manage وحده يُبقي مشروع التوصيل» — القرار 14: الربط للهوية
 * والاسم حصراً)، وحذفها مع الحساب يعالجه سير حذف الحساب (M-31) لا مسح
 * دفتر مانج. CASCADE ('c') يحذف الصف فيبقى داخل التغطية (بيانات تُفقد)،
 * وNO ACTION/RESTRICT ('a'/'r') هي عطل 0040 نفسه. */
async function tablesWithProjectFk(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql`
    SELECT conrelid::regclass::text AS table_name
    FROM pg_constraint
    WHERE contype = 'f' AND confrelid = 'project'::regclass
      AND confdeltype NOT IN ('n', 'd')
    ORDER BY table_name`;
  return rows.map(row => String(row.table_name));
}

/* ── 1. الحارس: التغطية من كتالوج القاعدة ──────────────────────────── */

describe("M-30 — حارس تغطية جداول project في التصدير والحذف", () => {
  it("كل جدول بمفتاح أجنبي إلى project موجود في قائمتي التصدير والحذف معاً", async () => {
    const fkTables = await withSql(sql => tablesWithProjectFk(sql));
    expect(fkTables.length).toBeGreaterThanOrEqual(15);
    const exportList = new Set<string>(MANAGE_DATA_TABLES);
    const deleteList = new Set<string>(MANAGE_DELETE_ORDER);
    const missingFromExport = fkTables.filter(table => !exportList.has(table));
    const missingFromDelete = fkTables.filter(table => !deleteList.has(table));
    expect(
      missingFromExport,
      `جداول بمفتاح أجنبي إلى project غابت عن MANAGE_DATA_TABLES (التصدير/الهضم): ${missingFromExport.join(", ")}`,
    ).toEqual([]);
    expect(
      missingFromDelete,
      `جداول بمفتاح أجنبي إلى project غابت عن MANAGE_DELETE_ORDER (الحذف): ${missingFromDelete.join(", ")}`,
    ).toEqual([]);
    // الاتجاه الآخر للحارس: كل جدول في القائمتين موجود فعلاً في القاعدة —
    // اسم يتقادم بعد إزالة جدول من مخطط ما يجب أن يفشل هنا لا في الإنتاج.
    const existing = await withSql(
      sql => sql`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    const existingNames = new Set(existing.map(row => String(row.tablename)));
    for (const table of MANAGE_DATA_TABLES) {
      expect(existingNames.has(table), `MANAGE_DATA_TABLES يذكر جدولاً غير موجود في القاعدة: ${table}`).toBe(
        true,
      );
    }
    for (const table of MANAGE_DELETE_ORDER) {
      expect(existingNames.has(table), `MANAGE_DELETE_ORDER يذكر جدولاً غير موجود في القاعدة: ${table}`).toBe(
        true,
      );
    }
  });
});

/* ── 2. قبول البند: التصدير يحمل المواعيد والمسح ينجح بوجودها ──────── */

describe("M-30 — التصدير والمسح مع مواعيد الدفع", () => {
  it("التصدير يحتوي المواعيد ودفعاتها، والمسح ينجح بوجودها ويُصفّر الجدولين", async () => {
    const projectId = crypto.randomUUID();
    const owner = `m30-owner-${suffix()}`;
    const createdAt = "2026-12-20T10:00:00.000Z";
    await withSql(sql =>
      setupProject(sql, {
        projectId,
        owner,
        today: "2026-12-20",
        boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
      }),
    );
    const scheduleId = crypto.randomUUID();
    await withSql(async sql => {
      await sql`INSERT INTO payment_schedule (id, project_id, name, amount_minor, first_due_on, repeat,
                                              category, stopped_on, created_at, updated_at)
               VALUES (${scheduleId}, ${projectId}, ${"إيجار المعرض"}, ${25_000}, ${"2027-01-05"},
                       ${"monthly"}, ${"rent"}, ${null}, ${createdAt}, ${createdAt})`;
      await sql`INSERT INTO payment_occurrence (id, schedule_id, project_id, due_on, amount_minor, status,
                                               operation_id)
               VALUES (${crypto.randomUUID()}, ${scheduleId}, ${projectId}, ${"2027-01-05"}, ${25_000},
                       ${"open"}, ${null})`;
    });

    const { envelope, digest } = await withSql(sql => exportManageProject(sql, projectId));
    /* أمر «المكونات المحفوظة» 31/12/2026 (م1/النقل والحذف): النسخة 4 — عائلة
     * savedComponents دخلت المظروف (كان الثابت الحرفي 3 قبلها). */
    expect(envelope.version).toBe(MANAGE_EXPORT_VERSION);
    expect(envelope.paymentSchedules).toHaveLength(1);
    expect(envelope.paymentOccurrences).toHaveLength(1);
    expect(String(envelope.paymentSchedules[0]!.name)).toBe("إيجار المعرض");
    // الهضم يغطي العائلتين الجديدتين: أي تغيير عليهما يكسره (سلوك
    // export-first نفسه فوق المواعيد).
    const tampered = JSON.parse(JSON.stringify(envelope)) as {
      paymentSchedules: Array<Record<string, unknown>>;
    };
    tampered.paymentSchedules[0]!.amount_minor = 1;
    const { digestOfEnvelopeData } = await import("../application/manage/exportDelete.js");
    /* M-30: قوس التحويل عبر unknown — JSON.parse يعطي شكلًا أضيق من نوع
     * المغلف الكامل فيرفض tsc التحويل المباشر (خطأ typecheck حقيقي كان
     * سيكسر CI)؛ القيمة نفسها لا تتغير. */
    const tamperedDigest = await digestOfEnvelopeData(
      tampered as unknown as Parameters<typeof digestOfEnvelopeData>[0],
    );
    expect(tamperedDigest).not.toBe(digest);

    const result = await withSql(sql => deleteManageProject(sql, projectId, { expectedDigest: digest }));
    expect(result.deleted.payment_schedule).toBe(1);
    expect(result.deleted.payment_occurrence).toBe(1);
    expect(result.deleted.project).toBe(1);
    const counts = await withSql(async sql => {
      const schedules =
        await sql`SELECT count(*)::int AS n FROM payment_schedule WHERE project_id = ${projectId}`;
      const occurrences =
        await sql`SELECT count(*)::int AS n FROM payment_occurrence WHERE project_id = ${projectId}`;
      return { schedules: Number(schedules[0]!.n), occurrences: Number(occurrences[0]!.n) };
    });
    expect(counts).toEqual({ schedules: 0, occurrences: 0 });
  });
});

/* ── 3. حذف الحساب كله ينجح بوجود المواعيد ──────────────────────────── */

describe("M-30 — حذف الحساب بوجود مواعيد الدفع", () => {
  it("حذف الحساب كامل المسار ينجح ومواعيد الدفع تُمسح مع المشروع", async () => {
    const sub = `m30-acc-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `m30-${suffix()}`,
      projectName: "مشروع المواعيد",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const createdAt = "2026-12-20T10:00:00.000Z";
    await withSql(async sql => {
      const scheduleId = crypto.randomUUID();
      await sql`INSERT INTO payment_schedule (id, project_id, name, amount_minor, first_due_on, repeat,
                                              category, stopped_on, created_at, updated_at)
               VALUES (${scheduleId}, ${projectId}, ${"كهرباء المشغل"}, ${8_000}, ${"2027-01-10"},
                       ${"monthly"}, ${"utilities"}, ${null}, ${createdAt}, ${createdAt})`;
      await sql`INSERT INTO payment_occurrence (id, schedule_id, project_id, due_on, amount_minor, status,
                                               operation_id)
               VALUES (${crypto.randomUUID()}, ${scheduleId}, ${projectId}, ${"2027-01-10"}, ${8_000},
                       ${"open"}, ${null})`;
    });

    const exportResponse = await worker.fetch(`/api/account/projects/${projectId}/export`, {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportResponse.status).toBe(200);
    const envelope = (await exportResponse.json()) as {
      digest: string;
      data: { paymentSchedules: unknown[] };
    };
    expect(envelope.data.paymentSchedules).toHaveLength(1);

    const deleteResponse = await apiPost(worker, session.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
      mangeExportDigest: envelope.digest,
    });
    expect(deleteResponse.status).toBe(200);
    const deleted = (await deleteResponse.json()) as {
      ok: boolean;
      deleted: { manageProjectTables: number };
    };
    expect(deleted.ok).toBe(true);
    expect(deleted.deleted.manageProjectTables).toBe(MANAGE_DELETE_ORDER.length);
    const counts = await withSql(async sql => {
      const schedules =
        await sql`SELECT count(*)::int AS n FROM payment_schedule WHERE project_id = ${projectId}`;
      const occurrences =
        await sql`SELECT count(*)::int AS n FROM payment_occurrence WHERE project_id = ${projectId}`;
      return { schedules: Number(schedules[0]!.n), occurrences: Number(occurrences[0]!.n) };
    });
    expect(counts).toEqual({ schedules: 0, occurrences: 0 });
  });
});
