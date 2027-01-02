/**
 * ترقيم صفحات الجدول وترميز الصفوف — بند 1 من أمر النسخ الليلي المشفّر
 * (الوكيل 2، 1/1/2027). جزء من وحدة نسخة القاعدة (dbSnapshot.ts يقرأ
 * الكتالوج): مفتاح الترقيم هو المفتاح الأساسي حين يوجد وctid وإلا، وكل
 * استعلام يعيد عدداً محدوداً من الصفوف فالذاكرة محدودة مهما كبر الجدول.
 * سطر الصف مصفوفة JSON من النصوص أو null — لا مفاتيح ولا أسماء.
 */

import type postgres from "postgres";
import {
  quoteIdent,
  type SnapshotOptions,
  type SnapshotTable,
  DEFAULT_SNAPSHOT_OPTIONS,
} from "./dbSnapshot.ts";

/** نوع عمود من الكتالوج — يوجد دائماً للمفتاح الأساسي. */
function columnType(table: SnapshotTable, name: string): string {
  const column = table.columns.find(candidate => candidate.name === name);
  if (!column) throw new Error(`primary key column ${name} missing from catalog`);
  return column.type;
}

/** عدد الصفوف في الصفحة لهذا الجدول: ميزانية البايتات على حجم الصف التقديري. */
export function rowsPerPageFor(table: SnapshotTable, options: SnapshotOptions): number {
  if (table.estimatedRows <= 0 || table.totalBytes <= 0) return options.pageRows;
  const average = table.totalBytes / table.estimatedRows;
  const byBytes = Math.floor(options.pageBytes / Math.max(average, 1));
  return Math.max(1, Math.min(options.pageRows, byBytes));
}

/** استعلام صفحة واحدة — الأعمدة نصّاً (+ مفتاح الصفحة كنص JSON أو ctid). */
export function pageQuery(table: SnapshotTable, rows: number, after: string | null): string {
  const selects = table.columns.map((column, index) => `${quoteIdent(column.name)}::text AS c${index}`);
  const from = `FROM ${quoteIdent(table.name)}`;
  if (table.primaryKey.length > 0) {
    const keyColumns = table.primaryKey.map(name => quoteIdent(name));
    const keySelect = `json_build_array(${keyColumns.map(column => `${column}::text`).join(", ")})::text AS __k`;
    const where =
      after === null
        ? ""
        : `WHERE (${keyColumns.join(", ")}) > (${table.primaryKey
            .map((name, index) => `$${index + 1}::${columnType(table, name)}`)
            .join(", ")})`;
    return `SELECT ${selects.join(", ")}, ${keySelect} ${from} ${where} ORDER BY ${keyColumns.join(", ")} LIMIT ${rows}`;
  }
  const where = after === null ? "" : "WHERE ctid > $1::tid";
  return `SELECT ${selects.join(", ")}, ctid::text AS __k ${from} ${where} ORDER BY ctid LIMIT ${rows}`;
}

/** قيم مفتاح الصفحة السابقة كما تُربط: عناصر مفتاح أساسي، أو نص ctid. */
function keyParams(table: SnapshotTable, after: string): string[] {
  if (table.primaryKey.length === 0) return [after];
  return (JSON.parse(after) as unknown[]).map(value => String(value));
}

/** يمرّ على صفحات جدول واحد ويعيد صفوفها نصوصاً — بلا صف مكرر ولا مفقود. */
export async function* iterateTable(
  tx: postgres.TransactionSql,
  table: SnapshotTable,
  options: SnapshotOptions = DEFAULT_SNAPSHOT_OPTIONS,
): AsyncGenerator<(string | null)[][]> {
  const rows = rowsPerPageFor(table, options);
  let after: string | null = null;
  for (;;) {
    const params = after === null ? [] : keyParams(table, after);
    const page = (await tx.unsafe(pageQuery(table, rows, after), params as never[])) as unknown as Array<
      Record<string, unknown>
    >;
    if (page.length === 0) return;
    yield page.map(row => table.columns.map((_, index) => (row[`c${index}`] as string | null) ?? null));
    const last = page[page.length - 1];
    if (last === undefined || page.length < rows) return;
    after = String(last.__k);
  }
}

/** سطر JSON واحد لصف: مصفوفة القيم بالنص أو null — لا مفاتيح ولا أسماء. */
export function encodeRow(values: ReadonlyArray<string | null>): string {
  return JSON.stringify(values);
}

/** يعيد الصف من سطره — يتحقق أنه مصفوفة نص أو فراغ فقط. */
export function decodeRow(line: string): (string | null)[] {
  const values = JSON.parse(line) as unknown;
  if (!Array.isArray(values)) throw new Error("backup row is not an array");
  return values.map(value => {
    if (value === null) return null;
    if (typeof value !== "string") throw new Error("backup row value is not text");
    return value;
  });
}
