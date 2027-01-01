/**
 * استعادة نسخة القاعدة إلى قاعدة **فارغة ومهجّرة** — بند 1 (الاختبار) وبند 6
 * (سكربت الشخص) من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * كل شيء في **معاملة واحدة**: أي خطأ يرجع القاعدة كما كانت.
 * القيم تعود بنصّها كما قُرئت (dbSnapshot.ts) وتُصبّ إلى نوع عمود الهدف:
 * `s::<type>`، فلا يمرّ أي رقم أو تاريخ على حساب العميل.
 *
 * «قاعدة فيها بيانات»: قاعدة مهاجرة تحتوي أصلاً صفوفاً مرجعية زرعتها
 * الترحيلات (المناطق والتصنيفات والإعدادات…)، فليست خالية من الصفوف.
 * القاعدة الفارغة إذن هي التي **لا صف في أي جدول لا تزرعه الترحيلات**؛
 * أي صف في جدول آخر = بيانات حقيقية، والاستعادة ترفض قبل أي كتابة.
 * جداول الزرع تُستبدل صفوفها بنسخة البيان (UPSERT بالمفتاح الأساسي)،
 * فالحال بعد الاستعادة يساوي البيان في كل بيانات الأعمال.
 *
 * قيود المفاتيح الأجنبية: مخطط Micro فيه حلقات (network_identity ↔
 * media_object، workspace ↔ network_identity) وإشارة ذاتية (mk_category)،
 * فلا يوجد ترتيب إدراج يُرضيها. داخل المعاملة الواحدة تُصبح القيود كلها
 * مؤجلة (DEFERRABLE INITIALLY DEFERRED — امتياز مالك الجدول لا superuser)،
 * ثم تُفحص فوراً بعد آخر إدراج (SET CONSTRAINTS ALL IMMEDIATE) لا عند
 * الالتزام، ثم تعود كل قيد إلى حالته المسجلة. فشل أي شيء يرجع حتى هذا.
 *
 * المتتاليات: تُعاد حالتها المسجلة بالضبط (last_value/is_called)، إلا إذا كان
 * أكبر قيمة في عمودها يتجاوزها فتُرفع إليه — فلا يتكرر مفتاح بعد الاستعادة.
 *
 * مدخل نقي فوق postgres.js — بلا ملفات ولا شبكة؛ سكربت الاستعادة يقرأ
 * المجلد ويفك التشفير ثم يمرر الصفحات هنا.
 */

import type postgres from "postgres";
import {
  isDataCopied,
  quoteIdent,
  readBoxTotals,
  readCatalog,
  readNumericTotals,
  type BoxTotal,
  type NumericTotal,
  type SnapshotCatalog,
  type SnapshotColumn,
  type SnapshotTable,
} from "./dbSnapshot.ts";

/** رفض صريح قبل أي كتابة — السبب رمز والتفصيل بلا قيمة. */
export type RestoreRefusalReason =
  | "database_not_empty"
  | "target_missing_migrations"
  | "migration_checksum_mismatch"
  | "target_missing_table"
  | "target_missing_column"
  | "column_type_mismatch"
  | "column_without_value"
  | "page_table_unknown"
  | "page_column_count";

export class RestoreRefused extends Error {
  // حقول معلنة صراحة (لا خصائص معاملات) حتى تعمل الوحدة بإزالة الأنواع في Node.
  readonly reason: RestoreRefusalReason;
  readonly detail: string;

  constructor(reason: RestoreRefusalReason, detail: string) {
    super(`restore refused: ${reason} (${detail})`);
    this.name = "RestoreRefused";
    this.reason = reason;
    this.detail = detail;
  }
}

/** صفحة واحدة من البيانات المفكوكة: سطور جدول واحد. */
export interface RestorePage {
  table: string;
  lines: string[];
}

export interface RestoreTableReport {
  name: string;
  manifestRows: number;
  restoredRows: number;
  equal: boolean;
}

export interface RestoreReport {
  tables: RestoreTableReport[];
  /** عدد الجداول التي كل صفوفها متساوية مع البيان. */
  tablesEqual: number;
  rowsInManifest: number;
  rowsRestored: number;
  /** الصفوف المرجعية التي كانت في الهدف قبل الاستعادة واستُبدلت بنسخة البيان. */
  replacedRows: number;
  totals: {
    equal: boolean;
    checked: number;
    mismatches: Array<{ table: string; column: string; manifest: string | null; restored: string | null }>;
  };
  boxes: {
    equal: boolean;
    rows: Array<{ boxId: string; kind: string | null; manifest: string; restored: string | null }>;
  };
  sequences: Array<{
    name: string;
    action: "restored" | "raised_to_max" | "untouched";
    value: string | null;
  }>;
  migrations: { manifest: number; target: number; extraInTarget: string[] };
}

export interface RestoreOptions {
  /** عدد الصفوف في عبارة الإدراج الواحدة. */
  chunkRows: number;
  /** الجداول التي تزرعها الترحيلات — يُسمح بصفوفها في الهدف الفارغ. */
  seedTables: ReadonlySet<string>;
}

export const DEFAULT_RESTORE_OPTIONS: RestoreOptions = { chunkRows: 1000, seedTables: new Set() };

const SUMMED_TYPES = /^(bigint|integer|smallint|numeric(\(\d+,\d+\))?)$/;

interface BufferedTable {
  table: SnapshotTable;
  columns: SnapshotColumn[];
  lines: string[];
}

/**
 * يستعيد البيان وصفحاته إلى الهدف في معاملة واحدة. `manifestRows` عدد
 * صفوف كل جدول كما كُتب في البيان (وليس عدد ما في الكتالوج).
 */
export async function restoreIntoDatabase(
  target: postgres.Sql,
  catalog: SnapshotCatalog,
  manifestRows: Readonly<Record<string, number>>,
  pages: AsyncIterable<RestorePage>,
  options: RestoreOptions = DEFAULT_RESTORE_OPTIONS,
): Promise<RestoreReport> {
  // الصفحات تُجمع أولاً (آلة الشخص تتسع) لأن فحص «قاعدة فيها بيانات»
  // يحتاج مفاتيح البيان كلها قبل أول كتابة.
  const linesByTable = new Map<string, string[]>();
  for await (const page of pages) {
    if (!catalog.tables.some(table => table.name === page.table && isDataCopied(table.name))) {
      throw new RestoreRefused("page_table_unknown", page.table);
    }
    const existing = linesByTable.get(page.table) ?? [];
    existing.push(...page.lines);
    linesByTable.set(page.table, existing);
  }

  return target.begin(async tx => {
    const targetCatalog = await readCatalog(tx);
    assertMigrations(catalog, targetCatalog);
    const manifestTables = catalog.tables.filter(table => isDataCopied(table.name));
    // فحص التوافق كله قبل أول كتابة: أي نقص أو اختلاف يرفض قبل أن يُدرج صف.
    const buffered: BufferedTable[] = manifestTables.map(table => {
      const columns = insertableColumns(table, targetCatalog);
      if (columns === undefined) throw new RestoreRefused("target_missing_table", table.name);
      return { table, columns, lines: linesByTable.get(table.name) ?? [] };
    });
    const replacedRows = await assertEmptyExceptSeed(tx, buffered, options.seedTables);
    const constraints = await deferForeignKeyChecks(tx);
    try {
      for (const entry of buffered) await insertTable(tx, entry, options);
      // الفحص الآن داخل المعاملة لا عند الالتزام: أي مرجع مفقود يرجع الكل.
      await tx.unsafe("SET CONSTRAINTS ALL IMMEDIATE");
    } finally {
      await restoreConstraintStates(tx, constraints);
    }
    const sequences = await restoreSequences(tx, catalog, targetCatalog, manifestTables);
    const tableReports = await reportTables(tx, manifestTables, manifestRows);
    // المجاميع على الهدف تُحسب بعد الإدراج لا مع الكتالوج الأول (قبل الصفوف).
    const totals = compareTotals(catalog, await readNumericTotals(tx, targetCatalog.tables));
    const boxes = compareBoxes(catalog, await readBoxTotals(tx, targetCatalog.tables));
    return {
      tables: tableReports,
      tablesEqual: tableReports.filter(report => report.equal).length,
      rowsInManifest: tableReports.reduce((sum, report) => sum + report.manifestRows, 0),
      rowsRestored: tableReports.reduce((sum, report) => sum + report.restoredRows, 0),
      replacedRows,
      totals,
      boxes,
      sequences,
      migrations: {
        manifest: catalog.migrations.length,
        target: targetCatalog.migrations.length,
        extraInTarget: targetCatalog.migrations
          .map(migration => migration.name)
          .filter(name => !catalog.migrations.some(migration => migration.name === name)),
      },
    };
  });
}

/** يفك سطراً ويتحقق أنه مصفوفة نص/فراغ بطول أعمدة الجدول. */
export function decodeLine(line: string, expected: number): (string | null)[] {
  const values = JSON.parse(line) as unknown;
  if (!Array.isArray(values) || values.length !== expected) {
    throw new RestoreRefused("page_column_count", String(expected));
  }
  return values.map(value => {
    if (value === null) return null;
    if (typeof value !== "string") throw new Error("backup row value is not text");
    return value;
  });
}

/**
 * «قاعدة فيها بيانات»: أي صف في جدول لا تزرعه الترحيلات. جداول الزرع
 * (المرجعية) يُسمح بصفوفها في الهدف لأن الترحيل نفسه يزرعها، وتُستبدل
 * نسخة البيان فوقها عند الاستعادة. يعيد عدد صفوف الزرع الموجودة.
 */
async function assertEmptyExceptSeed(
  tx: postgres.TransactionSql,
  buffered: BufferedTable[],
  seedTables: ReadonlySet<string>,
): Promise<number> {
  let seeded = 0;
  for (const entry of buffered) {
    const { table } = entry;
    const rows = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${quoteIdent(table.name)}`)) as Array<{
      n: number;
    }>;
    const count = Number(rows[0]?.n ?? 0);
    if (count === 0) continue;
    if (!seedTables.has(table.name) || table.primaryKey.length === 0) {
      throw new RestoreRefused("database_not_empty", table.name);
    }
    seeded += count;
  }
  return seeded;
}

/**
 * الجداول التي تزرعها الترحيلات: كل جدول يظهر بعد INSERT INTO في نص
 * الترحيلات (بعد إزالة التعليقات). تحليل نصي متحفظ: ما لم يُعرف أنه
 * زرع يُعامل كبيانات.
 */
export function seedTablesIn(migrationSql: Iterable<string>): Set<string> {
  const tables = new Set<string>();
  const pattern = /\binsert\s+into\s+(?:public\.)?([a-z_][a-z0-9_]*)/gi;
  for (const sql of migrationSql) {
    const withoutComments = sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of withoutComments.matchAll(pattern)) {
      const name = match[1];
      if (name !== undefined) tables.add(name.toLowerCase());
    }
  }
  return tables;
}

/** كل ترحيل في البيان يجب أن يكون في الهدف بالبصمة نفسها. */
function assertMigrations(manifest: SnapshotCatalog, target: SnapshotCatalog): void {
  for (const migration of manifest.migrations) {
    const applied = target.migrations.find(candidate => candidate.name === migration.name);
    if (!applied) throw new RestoreRefused("target_missing_migrations", migration.name);
    if (migration.checksum !== null && applied.checksum !== migration.checksum) {
      throw new RestoreRefused("migration_checksum_mismatch", migration.name);
    }
  }
}

/** أعمدة الإدراج للجدول بعد فحص التوافق مع الهدف — أو undefined إن غاب الجدول. */
function insertableColumns(table: SnapshotTable, target: SnapshotCatalog): SnapshotColumn[] | undefined {
  const targetTable = target.tables.find(candidate => candidate.name === table.name);
  if (!targetTable) return undefined;
  for (const column of table.columns) {
    const targetColumn = targetTable.columns.find(candidate => candidate.name === column.name);
    if (!targetColumn) throw new RestoreRefused("target_missing_column", `${table.name}.${column.name}`);
    if (targetColumn.type !== column.type) {
      throw new RestoreRefused(
        "column_type_mismatch",
        `${table.name}.${column.name}:${column.type}->${targetColumn.type}`,
      );
    }
  }
  for (const column of targetTable.columns) {
    if (table.columns.some(candidate => candidate.name === column.name)) continue;
    if (column.generated) continue;
    if (column.notNull && column.defaultValue === null && column.identity === null) {
      throw new RestoreRefused("column_without_value", `${table.name}.${column.name}`);
    }
  }
  return table.columns.filter(column => {
    const targetColumn = targetTable.columns.find(candidate => candidate.name === column.name);
    return targetColumn !== undefined && !targetColumn.generated;
  });
}

/** عبارة إدراج واحدة: أعمدة نصية تُصبّ إلى أنواعها فوق unnest، واستبدال عند تكرار المفتاح. */
export function insertChunkSql(table: SnapshotTable, columns: SnapshotColumn[]): string {
  const names = columns.map(column => quoteIdent(column.name)).join(", ");
  const casts = columns.map((column, index) => `s${index + 1}::${column.type}`).join(", ");
  const arrays = columns.map((_, index) => `$${index + 1}::text[]`).join(", ");
  const aliases = columns.map((_, index) => `s${index + 1}`).join(", ");
  // عمود الهوية GENERATED ALWAYS لا يقبل تحديثاً إلا إلى DEFAULT — يُترك
  // للصف الموجود (مفتاحه هو نفسه) ولا يدخل في SET.
  const updatable = columns.filter(column => column.identity !== "a");
  const conflict =
    table.primaryKey.length === 0 || updatable.length === 0
      ? ""
      : ` ON CONFLICT (${table.primaryKey.map(name => quoteIdent(name)).join(", ")}) DO UPDATE SET ` +
        updatable
          .map(column => `${quoteIdent(column.name)} = EXCLUDED.${quoteIdent(column.name)}`)
          .join(", ");
  return (
    `INSERT INTO ${quoteIdent(table.name)} (${names}) OVERRIDING SYSTEM VALUE ` +
    `SELECT ${casts} FROM unnest(${arrays}) AS u(${aliases})${conflict}`
  );
}

async function insertTable(
  tx: postgres.TransactionSql,
  entry: BufferedTable,
  options: RestoreOptions,
): Promise<void> {
  const width = entry.table.columns.length;
  for (let start = 0; start < entry.lines.length; start += options.chunkRows) {
    const chunk = entry.lines.slice(start, start + options.chunkRows).map(line => decodeLine(line, width));
    const parameters = entry.columns.map((_, column) => chunk.map(row => row[column] ?? null));
    await tx.unsafe(insertChunkSql(entry.table, entry.columns), parameters as never[]);
  }
}

interface ConstraintState {
  table_name: string;
  name: string;
  deferrable: boolean;
  deferred: boolean;
}

/** يجعل كل قيد مفتاح أجنبي في المخطط مؤجلاً، ويسجل حالته ليعيدها. */
async function deferForeignKeyChecks(tx: postgres.TransactionSql): Promise<ConstraintState[]> {
  const rows = (await tx`
    SELECT c.relname AS table_name, k.conname AS name, k.condeferrable AS deferrable, k.condeferred AS deferred
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND k.contype = 'f'
    ORDER BY c.relname, k.conname`) as unknown as ConstraintState[];
  for (const row of rows) {
    if (row.deferrable && row.deferred) continue;
    await tx.unsafe(
      `ALTER TABLE ${quoteIdent(row.table_name)} ALTER CONSTRAINT ${quoteIdent(row.name)} DEFERRABLE INITIALLY DEFERRED`,
    );
  }
  await tx.unsafe("SET CONSTRAINTS ALL DEFERRED");
  return rows;
}

/** يعيد كل قيد إلى حالته قبل الاستعادة (داخل المعاملة نفسها). */
async function restoreConstraintStates(
  tx: postgres.TransactionSql,
  constraints: ConstraintState[],
): Promise<void> {
  for (const row of constraints) {
    if (row.deferrable && row.deferred) continue;
    const state = row.deferrable
      ? `DEFERRABLE INITIALLY ${row.deferred ? "DEFERRED" : "IMMEDIATE"}`
      : "NOT DEFERRABLE";
    await tx.unsafe(
      `ALTER TABLE ${quoteIdent(row.table_name)} ALTER CONSTRAINT ${quoteIdent(row.name)} ${state}`,
    );
  }
}

/** يعيد المتتاليات: الحالة المسجلة، أو مرفوعة إلى أكبر قيمة في عمودها. */
async function restoreSequences(
  tx: postgres.TransactionSql,
  manifest: SnapshotCatalog,
  target: SnapshotCatalog,
  manifestTables: SnapshotTable[],
): Promise<RestoreReport["sequences"]> {
  const report: RestoreReport["sequences"] = [];
  for (const sequence of manifest.sequences) {
    const targetSequence = target.sequences.find(candidate => candidate.name === sequence.name);
    if (!targetSequence) continue;
    const qualified = `public.${quoteIdent(sequence.name)}`;
    let action: RestoreReport["sequences"][number]["action"] = "untouched";
    let value = sequence.lastValue;
    if (sequence.tableName !== null && sequence.columnName !== null && isDataCopied(sequence.tableName)) {
      const table = manifestTables.find(candidate => candidate.name === sequence.tableName);
      const column = table?.columns.find(candidate => candidate.name === sequence.columnName);
      if (table && column && SUMMED_TYPES.test(column.type)) {
        const rows = (await tx.unsafe(
          `SELECT max(${quoteIdent(column.name)})::text AS m FROM ${quoteIdent(table.name)}`,
        )) as Array<{ m: string | null }>;
        const max = rows[0]?.m ?? null;
        if (max !== null && (sequence.lastValue === null || BigInt(max) > BigInt(sequence.lastValue))) {
          await tx.unsafe(`SELECT setval('${qualified}'::regclass, $1::bigint, true)`, [max]);
          action = "raised_to_max";
          value = max;
        }
      }
    }
    if (action === "untouched" && sequence.lastValue !== null && sequence.isCalled !== null) {
      await tx.unsafe(`SELECT setval('${qualified}'::regclass, $1::bigint, $2)`, [
        sequence.lastValue,
        sequence.isCalled,
      ]);
      action = "restored";
    }
    report.push({ name: sequence.name, action, value });
  }
  return report;
}

/** عدّ كل جدول في الهدف ومقارنته بعدد البيان. */
async function reportTables(
  tx: postgres.TransactionSql,
  manifestTables: SnapshotTable[],
  manifestRows: Readonly<Record<string, number>>,
): Promise<RestoreTableReport[]> {
  const reports: RestoreTableReport[] = [];
  for (const table of manifestTables) {
    const rows = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${quoteIdent(table.name)}`)) as Array<{
      n: number;
    }>;
    const count = Number(rows[0]?.n ?? 0);
    const expected = manifestRows[table.name] ?? 0;
    reports.push({
      name: table.name,
      manifestRows: expected,
      restoredRows: count,
      equal: count === expected,
    });
  }
  return reports;
}

function compareTotals(manifest: SnapshotCatalog, restoredTotals: NumericTotal[]): RestoreReport["totals"] {
  const mismatches: RestoreReport["totals"]["mismatches"] = [];
  for (const total of manifest.totals) {
    const restored = restoredTotals.find(
      candidate => candidate.table === total.table && candidate.column === total.column,
    );
    if (!restored || restored.sum !== total.sum || restored.count !== total.count) {
      mismatches.push({
        table: total.table,
        column: total.column,
        manifest: total.sum,
        restored: restored?.sum ?? null,
      });
    }
  }
  return { equal: mismatches.length === 0, checked: manifest.totals.length, mismatches };
}

function compareBoxes(manifest: SnapshotCatalog, restoredBoxes: BoxTotal[]): RestoreReport["boxes"] {
  const rows = manifest.boxes.map(box => {
    const restored = restoredBoxes.find(candidate => candidate.boxId === box.boxId);
    return {
      boxId: box.boxId,
      kind: box.kind,
      manifest: box.deltaMinor,
      restored: restored?.deltaMinor ?? null,
    };
  });
  const equal = rows.length === restoredBoxes.length && rows.every(row => row.manifest === row.restored);
  return { equal, rows };
}
