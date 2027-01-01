/**
 * أمر «استرجاع المشروع» (1/1/2027) — كتابة الاسترجاع: معاملة واحدة.
 *
 * الهدف مشروع المتصل وحده (R-24): صفه مقفول FOR UPDATE داخل المعاملة. لا
 * صف → يُنشأ بمعرّف الملف واسمه وتاريخه ومالكه المتصل. صف قائم → يجب ألا
 * يحمل أي صف في جداول بيانات مانج (ما يتركه المسح) وإلا رفض
 * `project_not_empty` بلا دمج ولا كتابة فوق بيانات؛ ويُعاد عداد رقم الطلب
 * إلى قيمته في الملف.
 *
 * كل صف يُدرج بمعرّفاته كما في الملف (لا إعادة توليد) وproject_id = مشروع
 * المتصل. المعرّفات محفوظة فيعود المشروع نفسه بالضبط (الهضم نفسه بعد
 * التصدير)؛ واصطدام معرّف مع مشروع آخر موجود يرفضه القيد الأساسي داخل
 * المعاملة فترجع كلها (`ids_in_use`). الإدراج لا يمس حارسي الإلحاق: لا
 * تحديث ولا حذف للقيود.
 *
 * أي فشل في أي خطوة يرجع المعاملة كاملة: المشروع كله أو لا شيء.
 */
import type postgres from "postgres";
import { nowMs } from "../../clock.ts";
import { MANAGE_DATA_TABLES } from "./exportDelete.js";
import {
  optionalTableMissing,
  rowsOf,
  tablesOf,
  RestoreRefused,
  type RestoreFile,
} from "./restoreTransfer.js";
import { type ColumnType, type ManageColumnTypes } from "./restoreTypes.js";

type ManageTable = (typeof MANAGE_DATA_TABLES)[number];

/** ترتيب الإدراج: كل أب قبل أبنائه (القيد الأجنبي) — ترتيب importTransfer.ts
 * نفسه. يجب أن يظل تقليباً لجداول الملف كاملة (اختبار البند 1 يفحصه). */
export const RESTORE_INSERT_ORDER: readonly ManageTable[] = [
  "box",
  "product",
  /* أمر «اسأل مايكرو» (PR #509): ذاكرة المساعد تشير إلى project وحده. */
  "ask_memory",
  "saved_component",
  "product_component",
  "sale",
  "operation",
  "sale_line",
  "balance_line",
  "ledger_entry",
  "ledger_posting",
  "absence_event",
  "reconciliation",
  "reconciliation_box",
  "payment_schedule",
  "payment_occurrence",
  "manage_v2_idempotency",
];

/** أقصى عدد معاملات في جملة إدراج واحدة (حد PostgreSQL 65535، بهامش). */
const MAX_PARAMETERS_PER_INSERT = 20_000;

export interface RestoreResult {
  projectId: string;
  /** عدد الصفوف المدرجة لكل جدول. */
  counts: Record<string, number>;
}

/** عمود JSON: نص التصدير يمر كما هو (القاعدة تصنفه json)؛ وقيمة محللة تُنسَّخ نصاً. */
function jsonColumnValue(value: unknown): unknown {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** صفوف عائلة بجمل إدراج مجمعة (بلا تحضير لكل صف). عمود غائب عن الصف لا
 * يدخل جملته فتطبّق القاعدة قيمتها الافتراضية. */
async function insertFamily(
  tx: postgres.TransactionSql,
  table: string,
  columns: ReadonlyMap<string, ColumnType>,
  rows: ReadonlyArray<Record<string, unknown>>,
  projectId: string,
): Promise<number> {
  const byShape = new Map<string, { names: string[]; rows: Array<Record<string, unknown>> }>();
  for (const row of rows) {
    const names = [...columns.keys()].filter(name => name !== "project_id" && name in row);
    const key = names.join("\u0000");
    let shape = byShape.get(key);
    if (shape === undefined) {
      shape = { names, rows: [] };
      byShape.set(key, shape);
    }
    shape.rows.push(row);
  }
  let inserted = 0;
  for (const { names, rows: shaped } of byShape.values()) {
    const jsonFlags = names.map(name => {
      const dataType = columns.get(name)!.dataType;
      return dataType === "json" || dataType === "jsonb";
    });
    let batch: Array<unknown[]> = [];
    let parameters = 0;
    const flush = async (): Promise<void> => {
      if (batch.length === 0) return;
      const values: unknown[] = [];
      const tuples = batch.map(tuple => {
        const start = values.length;
        values.push(...tuple);
        return `(${tuple.map((_, index) => `$${start + index + 1}`).join(", ")})`;
      });
      await tx.unsafe(
        `INSERT INTO "public"."${table}" ("project_id", ${names.map(name => `"${name}"`).join(", ")}) VALUES ${tuples.join(", ")}`,
        values as never[],
      );
      batch = [];
      parameters = 0;
    };
    for (const row of shaped) {
      const tuple: unknown[] = [
        projectId,
        ...names.map((name, index) => (jsonFlags[index] ? jsonColumnValue(row[name]) : row[name])),
      ];
      batch.push(tuple);
      parameters += tuple.length;
      if (parameters >= MAX_PARAMETERS_PER_INSERT) await flush();
    }
    await flush();
    inserted += shaped.length;
  }
  return inserted;
}

/** خطأ القاعدة → رفض مغلق السبب. لا نص خام يخرج إلى العميل. */
function mapRestoreDbError(error: unknown): never {
  if (error instanceof RestoreRefused) throw error;
  const text = String(error);
  if (/unique constraint|duplicate key/i.test(text)) {
    throw new RestoreRefused(
      /manage_v2_project_owner_unique/.test(text) ? "project_not_empty" : "ids_in_use",
    );
  }
  if (/violates .*constraint|invalid input syntax|invalid text representation|out of range/i.test(text)) {
    throw new RestoreRefused("file_broken");
  }
  throw error;
}

/**
 * استرجاع الملف إلى مشروع المتصل — معاملة واحدة. الفحص الكامل للملف
 * (parseRestoreFile وassertRestoreTypes) شرط سابق لهذه الدالة، وتُعاد هنا
 * قواعد القاعدة نفسها كشبكة أخيرة.
 */
export async function restoreManageProject(
  sql: postgres.Sql,
  file: RestoreFile,
  types: ManageColumnTypes,
  options: { ownerAccountId: string },
): Promise<RestoreResult> {
  const data = file.envelope.data;
  const project = data.project;
  const tables = tablesOf(file.envelope.version);
  return sql
    .begin(async tx => {
      const own =
        await tx`SELECT id FROM project WHERE owner_account_id = ${options.ownerAccountId} FOR UPDATE`;
      let projectId: string;
      if (own.length === 0) {
        projectId = String(project.id);
        const nextOrderNo = typeof project.next_order_no === "number" ? project.next_order_no : 1001;
        await tx`INSERT INTO project (id, name, owner_account_id, created_at, next_order_no)
                 VALUES (${projectId}, ${String(project.name)}, ${options.ownerAccountId},
                         ${project.created_at as string}, ${nextOrderNo})`;
      } else {
        projectId = String((own[0] as { id: string }).id);
        for (const table of MANAGE_DATA_TABLES) {
          if (await optionalTableMissing(tx, table)) continue;
          const rows = (await tx.unsafe(`SELECT 1 FROM ${table} WHERE project_id = $1 LIMIT 1`, [
            projectId,
          ])) as unknown[];
          if (rows.length > 0) throw new RestoreRefused("project_not_empty");
        }
        if (typeof project.next_order_no === "number") {
          await tx`UPDATE project SET next_order_no = ${project.next_order_no} WHERE id = ${projectId}`;
        }
      }
      const counts: Record<string, number> = {};
      for (const table of RESTORE_INSERT_ORDER) {
        if (!tables.includes(table)) continue;
        const columns = types.get(table);
        // الجدول الاختياري الغائب عن القاعدة (قبل ترحيله): لا إدراج فيه.
        if (columns === undefined) continue;
        counts[table] = await insertFamily(tx, table, columns, rowsOf(data, table), projectId);
      }
      // سطر التدقيق داخل المعاملة نفسها: لا استرجاع بلا تدقيق ولا تدقيق بلا استرجاع.
      await tx`INSERT INTO network_audit_event
                 (actor_identity_id, action, object_type, object_id, result, created_at, meta_json)
               VALUES (${options.ownerAccountId}, ${"project_restore"}, ${"project"}, ${projectId},
                       ${"success"}, ${String(nowMs())}, ${JSON.stringify({
                         reason: "owner_restored_project_copy",
                         scope: "project_data_only",
                         tables: Object.keys(counts).length,
                       })})`;
      return { projectId, counts };
    })
    .catch(mapRestoreDbError);
}
