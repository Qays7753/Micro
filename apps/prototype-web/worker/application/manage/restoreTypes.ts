/**
 * أمر «استرجاع المشروع» (1/1/2027) — فحص أنواع الملف على أعمدة القاعدة
 * الحقيقية. كل حقل في الملف مدخل غير موثوق: قيمة لا تطابق نوع عمودها (نص في
 * حقل مبلغ، تاريخ بلا معنى، عمود لا وجود له، null في عمود إلزامي) تُرفض قبل
 * أي كتابة. تُقرأ الأنواع من information_schema وحدها، فلا تُحدَّث يدوياً
 * عند إضافة عمود: عمود جديد يعامل بقاعدته العامة هذه.
 */
import type postgres from "postgres";
import { FAMILY_KEYS, MANAGE_DATA_TABLES } from "./exportDelete.js";
import {
  OPTIONAL_RESTORE_TABLES,
  RestoreRefused,
  rowsOf,
  tablesOf,
  type RestoreFile,
} from "./restoreTransfer.js";

type ManageTable = (typeof MANAGE_DATA_TABLES)[number];

export interface ColumnType {
  dataType: string;
  nullable: boolean;
  hasDefault: boolean;
}

export type ManageColumnTypes = Map<string, Map<string, ColumnType>>;

/** أنواع أعمدة جداول الملف من القاعدة (قراءة من information_schema فقط). */
export async function manageColumnTypes(sql: postgres.Sql): Promise<ManageColumnTypes> {
  const rows = (await sql`
    SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ANY(${[...MANAGE_DATA_TABLES, "project"]}::text[])
    ORDER BY table_name, ordinal_position
  `) as Array<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>;
  const types: ManageColumnTypes = new Map();
  for (const row of rows) {
    let columns = types.get(row.table_name);
    if (columns === undefined) {
      columns = new Map();
      types.set(row.table_name, columns);
    }
    columns.set(row.column_name, {
      dataType: row.data_type,
      nullable: row.is_nullable === "YES",
      hasDefault: row.column_default !== null,
    });
  }
  return types;
}

function valueMatchesColumn(value: unknown, column: ColumnType): boolean {
  if (column.dataType === "json" || column.dataType === "jsonb") return true;
  switch (column.dataType) {
    case "bigint":
    case "integer":
    case "smallint":
    case "numeric":
      return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
    case "text":
    case "character varying":
    case "uuid":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "date":
      // التصدير يكتب التاريخ بصيغة ISO كاملة (2027-01-01T00:00:00.000Z)؛ والشكلان مقبولان.
      return (
        typeof value === "string" && (/^\d{4}-\d{2}-\d{2}$/.test(value) || /^\d{4}-\d{2}-\d{2}T/.test(value))
      );
    case "timestamp with time zone":
    case "timestamp without time zone":
      return typeof value === "string" && !Number.isNaN(Date.parse(value));
    default:
      return false;
  }
}

/** كل قيمة تطابق نوع عمودها؛ لا عمود مجهول؛ وعمود إلزامي بلا قيمة افتراضية
 * لا يغيب. رفض بصمت مستحيل: أي شك file_broken ولا يُكتب شيء. */
export function assertRestoreTypes(file: RestoreFile, types: ManageColumnTypes): void {
  const tables = tablesOf(file.envelope.version);
  for (const table of tables) {
    const columns = types.get(table);
    const rows = rowsOf(file.envelope.data, table);
    // الجدول الاختياري الغائب (قبل ترحيله): عائلة فارغة كما في التصدير.
    if (columns === undefined && OPTIONAL_RESTORE_TABLES.has(table)) continue;
    if (columns === undefined) throw new RestoreRefused("file_broken", `${table}: no columns`);
    if (!Array.isArray(rows)) throw new RestoreRefused("file_broken", `${table}: not an array`);
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        const column = columns.get(key);
        if (column === undefined) throw new RestoreRefused("file_broken", `${table}.${key}: unknown column`);
        if (value === null || value === undefined) {
          if (!column.nullable) throw new RestoreRefused("file_broken", `${table}.${key}: null`);
          continue;
        }
        if (!valueMatchesColumn(value, column)) {
          throw new RestoreRefused("file_broken", `${table}.${key}: ${column.dataType}`);
        }
      }
      for (const [name, column] of columns) {
        if (name === "project_id") continue;
        if (!column.nullable && !column.hasDefault && !(name in row)) {
          throw new RestoreRefused("file_broken", `${table}.${name}: missing`);
        }
      }
    }
  }
  // صف المشروع نفسه.
  const projectColumns = types.get("project");
  if (projectColumns === undefined) throw new RestoreRefused("file_broken", "project: no columns");
  for (const [key, value] of Object.entries(file.envelope.data.project)) {
    const column = projectColumns.get(key);
    if (column === undefined) throw new RestoreRefused("file_broken", `project.${key}: unknown column`);
    if (value === null) {
      if (!column.nullable) throw new RestoreRefused("file_broken", `project.${key}: null`);
    } else if (!valueMatchesColumn(value, column)) {
      throw new RestoreRefused("file_broken", `project.${key}: ${column.dataType}`);
    }
  }
}
