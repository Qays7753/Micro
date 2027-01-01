/**
 * أمر «استرجاع المشروع» (1/1/2027): النصف الثاني للنسخة التي ينزّلها المالك
 * قبل مسح بيانات مشروعه — قراءة الملف وفحصه والمعاينة ثم الاسترجاع.
 *
 * الملف هو مغلف التصدير نفسه (micro-manage-export، النسختان 3 و4) كما تنزّله
 * الشاشة من /api/account/mange/export (العائلات في المستوى الأعلى)، أو بشكل
 * مسار /api/account/projects/:id/export (العائلات تحت data). الشكلان
 * يُقرآن بالمحنك نفسه.
 *
 * كل حقل في الملف مدخل غير موثوق. الفحص كله قبل أي كتابة:
 *  1. الشكل: JSON كامل، format وversion معروفان؛ نسخة أحدث تُرفض بصفتها.
 *  2. الهضم: digestOfEnvelopeData (التنفيذ الوحيد المشترك مع التصدير) — أي
 *     تغيير بعد التصدير يُرفض. الهضم سلامة لا أصالة (MNG-LOCAL-03).
 *  3. البنية: كل صف كائن، معرّفه نص فريد، project_id فيه يساوي معرّف مشروع
 *     الملف، وكل إشارة إلى صف آخر تحلّ داخل الملف (لا إشارة إلى مشروع آخر).
 *  4. الأنواع (على أعمدة القاعدة الحقيقية): كل قيمة تطابق نوع عمودها، ونص في
 *     حقل مبلغ يُرفض قبل أن يصل إلى القاعدة؛ وعمود لا يقبل null غائب يُرفض.
 *  5. الدفتر: فحوص INV-1…INV-6 وINV-10 (دوال M2.3 نفسها) — ملف بقيد غير
 *     متوازن يُرفض.
 *
 * الاسترجاع (restoreManageProject): معاملة واحدة للمتصل وحده. الهدف مشروع
 * المتصل بلا عمليات ولا صفوف (ما يتركه المسح)، أو لا مشروع له فيُنشأ.
 * معرّفات الملف تُحفظ كما هي لا تُعاد توليدها، ليعود المشروع نفسه بالضبط
 * (تصدير بعده يعطي الهضم نفسه)؛ واصطدام معرّف مع مشروع آخر موجود يرفضه
 * القيد الأساسي داخل المعاملة فلا يُكتب شيء.
 */
import type postgres from "postgres";
import {
  FAMILY_KEYS,
  MANAGE_DATA_TABLES,
  MANAGE_DATA_TABLES_V3,
  MANAGE_EXPORT_FORMAT,
  MANAGE_EXPORT_VERSION,
  digestOfEnvelopeData,
} from "./exportDelete.js";
import { assertEnvelopeInvariants, type ManageImportEnvelope } from "./importTransfer.js";
import { validateProjectName } from "../delivery/projects.js";

export type RestoreRefusalReason =
  /** ليس ملف نسخة من Micro. */
  | "not_micro_file"
  /** JSON ناقص أو مقطوع. */
  | "file_cut"
  /** قيمة فيه تغيّرت بعد التصدير (الهضم لا يطابق). */
  | "file_changed"
  /** نسخة أحدث مما يقرأه هذا الخادم. */
  | "newer_version"
  /** أكبر من حد الخادم. */
  | "file_too_large"
  /** ملف بهضم صحيح لكن بنيته أو أنواعه أو دفتره غير سليمة. */
  | "file_broken"
  /** معرّفاته مستخدمة في مشروع آخر موجود. */
  | "ids_in_use"
  /** مشروع المتصل فيه بيانات. */
  | "project_not_empty";

export class RestoreRefused extends Error {
  readonly reason: RestoreRefusalReason;
  constructor(reason: RestoreRefusalReason, detail?: string) {
    super(`E-RESTORE-${reason.toUpperCase()}${detail === undefined ? "" : `: ${detail}`}`);
    this.reason = reason;
  }
}

/** أقدم نسخة يقرأها الاسترجاع (أمر المالك 31/12/2026: ملف النسخة 3 يُقبل). */
export const RESTORE_MIN_VERSION = 3;

/** سقف طول النص الواحد في الملف (بمفردات UTF-16). أطول نص صادق متوقع ملاحظة
 * عملية أو اسم؛ عشرون ألفاً أضعاف ما تكتبه الشاشة بكثير، وفوقه رفض صريح. */
export const RESTORE_TEXT_MAX_UNITS = 20_000;

/** حد حجم ملف الاسترجاع على الخادم بالبايتات (يُقاس في البند 4). */
export const RESTORE_FILE_MAX_BYTES = 16 * 1024 * 1024;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ManageTable = (typeof MANAGE_DATA_TABLES)[number];

/** عائلات النسخة 3 وحدها لملف النسخة 3، والعائلات كاملة لما بعدها. */
function tablesOf(version: number): readonly ManageTable[] {
  return version === 3 ? MANAGE_DATA_TABLES_V3 : MANAGE_DATA_TABLES;
}

function rowsOf(data: ManageImportEnvelope["data"], table: ManageTable): Array<Record<string, unknown>> {
  return (data as unknown as Record<string, unknown>)[FAMILY_KEYS[table]] as Array<Record<string, unknown>>;
}

export interface RestoreFile {
  envelope: ManageImportEnvelope;
  /** تاريخ التنزيل كما في الملف (خارج الهضم) أو null إن غاب. */
  exportedAt: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** الشكلان اللذان تنزّلهما الشاشة → شكل data الذي يفهمه محنك الهضم. */
function dataOf(parsed: Record<string, unknown>): ManageImportEnvelope["data"] | null {
  if (isPlainObject(parsed.data)) return parsed.data as ManageImportEnvelope["data"];
  const data: Record<string, unknown> = { project: parsed.project };
  for (const table of MANAGE_DATA_TABLES) {
    data[FAMILY_KEYS[table]] = parsed[FAMILY_KEYS[table]];
  }
  return data as ManageImportEnvelope["data"];
}

/** الأعمدة التي تشير إلى صف في عائلة أخرى. أكثرها بلا قيد أجنبي في القاعدة
 * (§3 لا يعلمها FK)، فحلّها داخل الملف فحص لازم قبل الكتابة. */
const REFERENCES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  product_component: { product_id: "products", saved_component_id: "savedComponents" },
  sale_line: { sale_id: "sales", product_id: "products" },
  balance_line: { sale_id: "sales", origin_operation_id: "operations" },
  operation: {
    corrects_operation_id: "operations",
    reversed_by_operation_id: "operations",
    box_id: "boxes",
    sale_id: "sales",
    balance_line_id: "balanceLines",
  },
  ledger_entry: { operation_id: "operations", reverses_entry_id: "entries" },
  reconciliation_box: { reconciliation_id: "reconciliations", box_id: "boxes" },
  payment_occurrence: { schedule_id: "paymentSchedules", operation_id: "operations" },
};

/** ledger_posting.ref_id عائدة على حساب القيد (§3.8). */
const POSTING_REF_FAMILY: Readonly<Record<string, string>> = {
  BOX: "boxes",
  AR: "balanceLines",
  AP: "balanceLines",
  PRE: "sales",
  REV: "sales",
};

/** الجداول التي مفتاحها ليس عمود id واحداً (§3.10 وال idempotency 0019). */
const TABLES_WITHOUT_ID: ReadonlySet<string> = new Set(["reconciliation_box", "manage_v2_idempotency"]);

/** نص واحد أطول من السقف في أي مكان في الصف → رفض. */
function assertTextWithinLimit(value: unknown): void {
  if (typeof value === "string") {
    if (value.length > RESTORE_TEXT_MAX_UNITS) throw new RestoreRefused("file_broken");
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertTextWithinLimit(item);
    return;
  }
  if (isPlainObject(value)) {
    for (const item of Object.values(value)) assertTextWithinLimit(item);
  }
}

/** البنية: كائنات، معرّفات فريدة، project_id واحد، وإشارات تحلّ داخل الملف. */
function assertRestoreStructure(data: ManageImportEnvelope["data"], tables: readonly ManageTable[]): string {
  const project = data.project;
  const projectId = project.id;
  if (typeof projectId !== "string" || !UUID_PATTERN.test(projectId)) {
    throw new RestoreRefused("file_broken");
  }
  try {
    validateProjectName(String(project.name));
  } catch {
    throw new RestoreRefused("file_broken");
  }
  if (typeof project.created_at !== "string" || Number.isNaN(Date.parse(project.created_at))) {
    throw new RestoreRefused("file_broken");
  }
  // المرور الأول: كائنات ومعرّفات فريدة وproject_id واحد وسقف النص.
  const ids = new Map<string, Set<string>>();
  for (const table of tables) {
    const rows = rowsOf(data, table);
    if (!Array.isArray(rows)) throw new RestoreRefused("file_broken");
    const seen = new Set<string>();
    for (const row of rows) {
      if (!isPlainObject(row) || row.project_id !== projectId) throw new RestoreRefused("file_broken");
      assertTextWithinLimit(row);
      if (!TABLES_WITHOUT_ID.has(table)) {
        if (typeof row.id !== "string" || row.id.length === 0 || seen.has(row.id)) {
          throw new RestoreRefused("file_broken");
        }
        seen.add(row.id);
      } else if (
        table === "manage_v2_idempotency" &&
        (typeof row.request_id !== "string" || row.request_id.length === 0)
      ) {
        throw new RestoreRefused("file_broken");
      }
    }
    ids.set(FAMILY_KEYS[table], seen);
  }
  // المرور الثاني: كل إشارة إلى صف موجود في الملف.
  const resolves = (family: string, value: unknown): boolean =>
    value === null || value === undefined || (ids.get(family)?.has(String(value)) ?? false);
  for (const table of tables) {
    const rows = rowsOf(data, table);
    const references = REFERENCES[table] ?? {};
    for (const row of rows) {
      for (const [column, family] of Object.entries(references)) {
        if (!resolves(family, row[column])) throw new RestoreRefused("file_broken");
      }
    }
  }
  for (const row of data.postings) {
    const family = POSTING_REF_FAMILY[String(row.account)];
    if (family === undefined) {
      // حساب بلا مرجع (EXP، OPEN، OWN_IN…): مرجعه null وجوباً (قيد القاعدة نفسه).
      if (row.ref_id !== null && row.ref_id !== undefined) throw new RestoreRefused("file_broken");
      continue;
    }
    if (!resolves(family, row.ref_id)) throw new RestoreRefused("file_broken");
  }
  return projectId;
}

/**
 * قراءة الملف وفحصه كله بلا قاعدة: JSON، الشكل، النسخة، الهضم، البنية
 * والإشارات، والدفتر. لا يكتب شيئاً.
 */
export async function parseRestoreFile(text: string): Promise<RestoreFile> {
  const trimmed = text.trimStart();
  if (trimmed.length === 0) throw new RestoreRefused("not_micro_file");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // يبدأ كأنه JSON لكنه لا يكتمل: ملف مقطوع. وما ليس JSON أصلاً ليس ملف Micro.
    throw new RestoreRefused(
      trimmed.startsWith("{") || trimmed.startsWith("[") ? "file_cut" : "not_micro_file",
    );
  }
  if (!isPlainObject(parsed) || parsed.format !== MANAGE_EXPORT_FORMAT) {
    throw new RestoreRefused("not_micro_file");
  }
  const version = parsed.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < RESTORE_MIN_VERSION) {
    throw new RestoreRefused("not_micro_file");
  }
  if (version > MANAGE_EXPORT_VERSION) throw new RestoreRefused("newer_version");
  if (typeof parsed.digest !== "string" || parsed.digest.length === 0) {
    throw new RestoreRefused("not_micro_file");
  }
  const data = dataOf(parsed);
  if (data === null || !isPlainObject(data.project)) throw new RestoreRefused("not_micro_file");
  const exportedAt = typeof parsed.exportedAt === "string" ? parsed.exportedAt : null;

  const tables = tablesOf(version);
  let digest: string;
  try {
    digest = await digestOfEnvelopeData(data, tables);
  } catch (error) {
    if (/E-IMPORT-MALFORMED/.test(String(error))) throw new RestoreRefused("not_micro_file");
    throw error;
  }
  if (digest !== parsed.digest) throw new RestoreRefused("file_changed");
  assertRestoreStructure(data, tables);
  try {
    assertEnvelopeInvariants(data);
  } catch (error) {
    if (/E-IMPORT-(BROKEN-LEDGER|MALFORMED)/.test(String(error))) throw new RestoreRefused("file_broken");
    throw error;
  }
  const envelope = { format: MANAGE_EXPORT_FORMAT, version, digest, data } as ManageImportEnvelope;
  return { envelope, exportedAt };
}

/* ── الأنواع على أعمدة القاعدة الحقيقية ────────────────────────────────── */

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

/* ── المعاينة ──────────────────────────────────────────────────────────── */

export interface RestorePreview {
  projectName: string;
  exportedAt: string | null;
  version: number;
  counts: { operations: number; orders: number; products: number; people: number };
  boxes: Array<{ kind: string; balanceFils: number }>;
  canRestore: boolean;
  reason: RestoreRefusalReason | null;
}

/** هدف الاسترجاع للمتصل: لا مشروع، أو مشروع بلا أي صف (ما يتركه المسح)،
 * أو مشروع فيه بيانات فلا يُستعاد فوقها. */
export async function restoreTarget(
  sql: postgres.Sql | postgres.TransactionSql,
  ownerAccountId: string,
): Promise<{ projectId: string } | { notEmpty: true } | null> {
  const own = await sql`SELECT id FROM project WHERE owner_account_id = ${ownerAccountId}`;
  const row = own[0] as { id: string } | undefined;
  if (row === undefined) return null;
  const projectId = String(row.id);
  for (const table of MANAGE_DATA_TABLES) {
    const rows = (await sql.unsafe(`SELECT 1 FROM ${table} WHERE project_id = $1 LIMIT 1`, [
      projectId,
    ])) as unknown[];
    if (rows.length > 0) return { notEmpty: true };
  }
  return { projectId };
}

/** محتوى الملف كما يُعرض للمالك قبل التأكيد — أرقام من صفوف الملف نفسها.
 * رصيد الصندوق = مجموع حركات BOX التي تشير إليه (الافتتاحي حركة Q1 داخله). */
export function describeRestoreFile(file: RestoreFile): Omit<RestorePreview, "canRestore" | "reason"> {
  const data = file.envelope.data;
  const people = new Set<string>();
  for (const rows of [data.sales, data.operations, data.balanceLines]) {
    for (const row of rows) {
      const name = row.counterparty_name ?? row.customer_name;
      if (typeof name === "string" && name.trim().length > 0) people.add(name.trim());
    }
  }
  const balances = new Map<string, { kind: string; balanceFils: number }>();
  for (const box of data.boxes) {
    balances.set(String(box.id), { kind: String(box.kind), balanceFils: 0 });
  }
  for (const posting of data.postings) {
    if (posting.account !== "BOX") continue;
    const box = balances.get(String(posting.ref_id));
    if (box !== undefined) box.balanceFils += Number(posting.delta_minor);
  }
  return {
    projectName: String(data.project.name),
    exportedAt: file.exportedAt,
    version: file.envelope.version,
    counts: {
      operations: data.operations.length,
      orders: data.sales.length,
      products: data.products.length,
      people: people.size,
    },
    boxes: [...balances.values()].sort((a, b) => a.kind.localeCompare(b.kind)),
  };
}
