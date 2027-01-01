/**
 * أمر «استرجاع المشروع» (1/1/2027) — البند 1: فحص الفجوة بين ملف نسخة بيانات
 * المشروع وبين كل جدول يخزن بيانات مشروع في القاعدة.
 *
 * الملف (مغلف التصدير) يحمل عائلات MANAGE_DATA_TABLES من exportDelete.ts. لو
 * أُضيف جدول جديد يحمل project_id ولم يدخل الملف، لبقي بيانات المشروع خارج
 * نسخة المالك: تنمسح بلا نسخة ولا تعود بالاسترجاع. هذا الاختبار يفشل يومها
 * حتى يدخل الجدول الملف أو يُكتب على قائمة الاستثناءات أدناه بسببه — فتبقى
 * القائمة قصيرة وصادقة، ولا يمرّ جدول جديد بصمت.
 *
 * وملفا النسختين 3 و4 يبقيان مقبولين (أمر المالك 31/12/2026): الاختبار يبني
 * ملف النسخة 3 من تصدير حقيقي بإسقاط عائلة saved_component وإعادة حساب
 * الهضم على عائلات النسخة 3، ثم يستورد النسختين.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import {
  MANAGE_DATA_TABLES,
  MANAGE_DATA_TABLES_V3,
  MANAGE_DATA_TABLES_V4,
  MANAGE_EXPORT_VERSION,
  digestOfEnvelopeData,
} from "../application/manage/exportDelete.js";
import { importManageProject, type ManageImportEnvelope } from "../application/manage/importTransfer.js";
import { RESTORE_INSERT_ORDER } from "../application/manage/restoreWrite.js";
import { parseRestoreFile } from "../application/manage/restoreTransfer.js";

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

/**
 * الجداول التي تحمل عمود project_id ولا تدخل ملف النسخة، وسبب مكتوب لكل
 * منها. تُعدَّل بإضافة اسم جدول وسببه فقط حين يظهر جدول جديد في الاختبار
 * أدناه ويكون خارج بيانات مشروع مانج فعلاً.
 *
 * جداول التوصيل الستة: عمود project_id فيها يشير إلى network_project (المشروع
 * الموحد، نص) لا إلى جدول project، وهي بيانات التوصيل لا بيانات مانج
 * المالية؛ والمسح بقرار المالك (س1) «لا يشمل السوق ولا التوصيل»، فلا تُمسح
 * ولا تحتاج نسخة مانج.
 */
export const PROJECT_TABLES_NOT_IN_FILE: Record<string, string> = {
  delivery_booking:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
  delivery_favorite_driver:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
  delivery_flag:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
  delivery_project_profile:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
  delivery_rating:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
  delivery_route_request:
    "بيانات التوصيل: project_id يشير إلى network_project لا إلى project؛ خارج نطاق المسح والنسخة بقرار المالك (س1).",
};

/**
 * الجداول التي تربطها قيد أجنبي بجدول project باسم عمود آخر (لا project_id)
 * ولا تدخل الملف، وسبب مكتوب. شبكة المشروع الموحد تحمل manage_project_id
 * (الترحيل 0046): ربط هوية واسم فقط (قرار 14) لا مال، يبقى بعد مسح بيانات
 * المشروع لأن صف project نفسه يبقى (س1)، ويُصفَّر بحذف المشروع كاملاً.
 */
export const PROJECT_FK_TABLES_NOT_IN_FILE: Record<string, string> = {
  network_project:
    "المشروع الموحد (0046): عمود manage_project_id ربط هوية واسم فقط لا بيانات مالية؛ يبقى مع صف project ويُصفَّر عند حذفه (ON DELETE SET NULL).",
};

describe("استرجاع المشروع — فحص الفجوة بين الملف وجداول المشروع", () => {
  it("كل جدول في القاعدة يحمل project_id داخل الملف أو على قائمة الاستثناءات المكتوبة", async () => {
    const rows = await withSql(
      sql => sql`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'project_id'
      ORDER BY table_name
    `,
    );
    const dbTables = rows.map(row => String(row.table_name));
    const fileTables: ReadonlySet<string> = new Set<string>(MANAGE_DATA_TABLES);
    // 1. لا جدول مشروع خارج الملف بلا سبب مكتوب (يفشل عند إضافة جدول جديد).
    const unexplained = dbTables.filter(
      table => !fileTables.has(table) && !(table in PROJECT_TABLES_NOT_IN_FILE),
    );
    expect(unexplained).toEqual([]);
    // 2. القائمة قصيرة وصادقة: كل استثناء ما زال جدولاً موجوداً، وكل جدول
    //    الملف عموده project_id موجود فعلاً في القاعدة.
    expect(Object.keys(PROJECT_TABLES_NOT_IN_FILE).filter(table => !dbTables.includes(table))).toEqual([]);
    expect([...fileTables].filter(table => !dbTables.includes(table))).toEqual([]);
    // 3. ملف النسخة 3 = ملف النسخة 4 بلا saved_component (عائلات النسخة 3
    //    جزء من عائلات الملف بالترتيب نفسه، فلا يتغير هضم الملفات القديمة).
    expect(MANAGE_DATA_TABLES_V3).toEqual(
      MANAGE_DATA_TABLES.filter(table => table !== "saved_component" && table !== "ask_memory"),
    );
    expect(MANAGE_DATA_TABLES_V4).toEqual(MANAGE_DATA_TABLES.filter(table => table !== "ask_memory"));
    // 4. الاسترجاع يدرج كل جدول من جداول الملف مرة واحدة بالضبط: جدول يدخل
    //    الملف ولا يدخل ترتيب الإدراج يفشل هنا (فيبقى خارج الاسترجاع بصمت).
    expect([...RESTORE_INSERT_ORDER].sort()).toEqual([...MANAGE_DATA_TABLES].sort());
  });

  it("كل جدول تقيدُه قيد أجنبي بجدول project داخل الملف أو على قائمة الاستثناءات", async () => {
    const rows = await withSql(
      sql => sql`
      SELECT DISTINCT conrelid::regclass::text AS table_name
      FROM pg_constraint
      WHERE contype = 'f' AND confrelid = 'public.project'::regclass
      ORDER BY 1
    `,
    );
    const fkTables = rows.map(row => String(row.table_name));
    const fileTables: ReadonlySet<string> = new Set<string>(MANAGE_DATA_TABLES);
    const unexplained = fkTables.filter(
      table => !fileTables.has(table) && !(table in PROJECT_FK_TABLES_NOT_IN_FILE),
    );
    expect(unexplained).toEqual([]);
    expect(Object.keys(PROJECT_FK_TABLES_NOT_IN_FILE).filter(table => !fkTables.includes(table))).toEqual([]);
  });

  it("ملفات النسخ 3 و4 القديمة والنسخة الحالية تبقى مقبولة عند القراءة والاستيراد", async () => {
    // مشروع مصدر بالطريق الحقيقية: دخول ثم OP-SETUP ثم مصروف واحد.
    const sub = `restore-gap-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `gap-${suffix()}`,
      projectName: "مشروع الفجوة",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = String(((await setup.json()) as { projectId: string }).projectId);
    const exported = await worker.fetch(`/api/account/projects/${projectId}/export`, {
      headers: { cookie: session.cookieHeader },
    });
    expect(exported.status).toBe(200);
    const current = (await exported.json()) as ManageImportEnvelope;
    expect(current.version).toBe(MANAGE_EXPORT_VERSION);
    expect(current.version).toBeGreaterThanOrEqual(5);
    // النسخة 4: بلا ذاكرة المساعد (PR #509)، والهضم على عائلات النسخة 4.
    // النسخة 3: بلا ذاكرة المساعد ولا المكونات المحفوظة، والهضم على عائلاتها.
    const { askMemory: _memory, savedComponents: _saved, ...dataV3 } = current.data;
    const { askMemory: _memory4, ...dataV4 } = current.data;
    const legacy: ManageImportEnvelope[] = [
      {
        format: current.format,
        version: 4,
        digest: await digestOfEnvelopeData(dataV4, MANAGE_DATA_TABLES_V4),
        data: dataV4,
      },
      {
        format: current.format,
        version: 3,
        digest: await digestOfEnvelopeData(dataV3, MANAGE_DATA_TABLES_V3),
        data: dataV3,
      },
    ];
    for (const envelope of [current, ...legacy]) {
      // قارئ الاسترجاع يقبل الملفات الثلاثة…
      await expect(parseRestoreFile(JSON.stringify(envelope))).resolves.toBeTruthy();
      // …والاستيراد القائم كذلك: OP-SETUP عملية واحدة تصل كما هي.
      const owner = `restore-gap-dst-${suffix()}`;
      const result = await withSql(sql => importManageProject(sql, envelope, { ownerAccountId: owner }));
      const operations = await withSql(
        sql => sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${result.projectId}`,
      );
      expect(Number(operations[0]!.n)).toBe(1);
    }
  });
});
