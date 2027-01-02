/**
 * Db seam + typed row access, ID generation, and settings access.
 * All queries go through prepared statements; cross-entity state changes use
 * `batch` (a single PostgreSQL transaction) so failures never leave partial
 * state. The active engine is PostgreSQL via Hyperdrive (EX-D20); the earlier
 * D1 engine and its migrations remain under `db/migrations/` as labelled
 * superseded history.
 */

import postgres from "postgres";
import type { PgDatabaseBinding } from "../env.ts";
import { PgDb } from "./pg.ts";

/** Generic row shape (column name -> value). */
export interface DbRow {
  [column: string]: unknown;
}

/** Run metadata: `changes` is the affected-row count (command tag). */
export interface DbMeta {
  changes: number;
  duration: number;
  last_row_id: number;
  rows_read: number;
  rows_written: number;
}

export interface DbPreparedStatement {
  bind(...values: unknown[]): DbPreparedStatement;
  first<T = DbRow>(colName?: string): Promise<T | null>;
  all<T = DbRow>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta: DbMeta }>;
}

export interface Db {
  prepare(query: string): DbPreparedStatement;
  batch(statements: DbPreparedStatement[]): Promise<Array<{ results: DbRow[]; meta: DbMeta }>>;
  /** سوق-7 (أمر المرحلة 1-ب، 25/12/2026): معاملة تفاعلية واحدة — لعمليات
   * تملك قراءتها وحسابها وكتابتها معاً (قفل صف ثم حساب ثم كتابة) فلا يضيع
   * رفع متزامن. التنفيذ الوحيد PostgreSQL (sql.begin خلف PgDb — النمط
   * نفسه الذي تملك به عمليات Manage معاملاتها)؛ المدخل والمخرجات بواجهة
   * Db نفسها، وفشل الجسم يرجع المعاملة كلها. */
  begin<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

/**
 * Parse a PostgreSQL array literal (`{1,2}`, `{"a,b","c\"d",NULL}`, nested
 * `{{1,2},{3,4}}`) into a JS array — the same walk postgres.js applies to
 * array columns (it hands the parser the text after the opening brace;
 * quoted elements with backslash escapes, comma separator, nested arrays).
 * `item` turns one raw element into its JS value; a NULL element arrives as
 * the text `NULL` exactly as postgres.js hands it over.
 */
function parsePgArray<T>(text: string, item: (raw: string) => T): T[] {
  // One shared cursor across nesting levels — exactly how postgres.js walks
  // (the inner level's last character is what the outer level sees next).
  const s = { index: 0, char: "", str: "", quoted: false, last: 0, previous: "" };
  const walk = (): T[] => {
    const out: T[] = [];
    for (; s.index < text.length; s.index += 1) {
      s.char = text[s.index]!;
      if (s.quoted) {
        if (s.char === "\\") {
          s.index += 1;
          s.str += text[s.index] ?? "";
        } else if (s.char === '"') {
          out.push(item(s.str));
          s.str = "";
          s.quoted = text[s.index + 1] === '"';
          s.last = s.index + 2;
        } else {
          s.str += s.char;
        }
      } else if (s.char === '"') {
        s.quoted = true;
      } else if (s.char === "{") {
        s.index += 1;
        s.last = s.index;
        out.push(walk() as T);
      } else if (s.char === "}") {
        s.quoted = false;
        if (s.last < s.index) out.push(item(text.slice(s.last, s.index)));
        s.last = s.index + 1;
        break;
      } else if (s.char === "," && s.previous !== "}" && s.previous !== '"') {
        out.push(item(text.slice(s.last, s.index)));
        s.last = s.index + 1;
      }
      s.previous = s.char;
    }
    return out;
  };
  const result = walk();
  if (s.last < s.index) result.push(item(text.slice(s.last, s.index + 1)));
  return result;
}

/**
 * أمر «حدود الخطة المجانية» (البند 3): أنواع أعمدة المصفوفات في مخطط مايكرو
 * — INT[] وTEXT[] في الأعمدة (يحرسها freeLimits.dbTypes.test.ts على
 * الترحيلات) وUUID[] في معاملات ANY($n)؛ ومعها مُسلسِل المصفوفة لأن
 * postgres.js كان يعتمد على ما يجلبه لتسلسل معاملات المصفوفات.
 * postgres.js كان يجلب مع كل اتصال جديد كل أنواع المصفوفات من pg_type
 * (استعلام إضافي ونحو 380 صفاً لا يقرأها أحد)، والعامل يفتح اتصالًا لكل
 * طلب، فكان كل طلب يلامس القاعدة يدفعها معالجًا وصفوفًا. يعطَّل الجلب
 * (`fetch_types: false`) ويُعطى النوعان المستعملان فعلًا محلّلهما، فتبقى
 * أجوبة السوق كما هي حرفيًا.
 */
/** Serialize a JS array as a PostgreSQL array literal — the same shape
 * postgres.js produces for array parameters (`{"a","b"}`, `{1,2}`, `null`
 * for a NULL element). `item` turns one element into its text form. */
function serializePgArray<T>(xs: T[], item: (value: T) => string): string {
  if (xs.length === 0) return "{}";
  const quoted = xs.map(x => {
    if (x === null || x === undefined) return "null";
    return `"${item(x).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  });
  return `{${quoted.join(",")}}`;
}

const ARRAY_TYPES = {
  /* int4[] — عمودا INT[] في السوق ومعامل int[] في استعلاماتها. */
  int4Array: {
    to: 1007,
    from: [1007],
    parse: (text: string): number[] => parsePgArray(text.slice(1), Number),
    serialize: (xs: number[]): string => serializePgArray(xs, String),
  },
  /* text[] — عمود payment_methods ومعامل text[] في استعلامات السوق. */
  textArray: {
    to: 1009,
    from: [1009],
    parse: (text: string): string[] => parsePgArray(text.slice(1), raw => raw),
    serialize: (xs: string[]): string => serializePgArray(xs, raw => raw),
  },
  /* uuid[] — معامل ANY($n) في التصحيح ومسودة البيع وتفاصيل الطلب. */
  uuidArray: {
    to: 2951,
    from: [2951],
    parse: (text: string): string[] => parsePgArray(text.slice(1), raw => raw),
    serialize: (xs: string[]): string => serializePgArray(xs, raw => raw),
  },
};

/**
 * Resolve a REQUEST-SCOPED Db from the `DB` binding. Production: a Hyperdrive
 * binding (`.connectionString`). The client is created fresh per request and
 * closed by the worker entry after dispatch — workerd forbids reusing
 * request I/O objects (sockets) across requests, and with Hyperdrive the
 * connect goes to the colo-local pooler (the documented production pattern).
 */
export function dbOf(env: { DB: PgDatabaseBinding | Db }): Db {
  const binding = env.DB as PgDatabaseBinding | Db;
  if (typeof (binding as Db).prepare === "function") return binding as Db;
  if (typeof (binding as PgDatabaseBinding).connectionString === "string") {
    return new PgDb(
      postgres((binding as PgDatabaseBinding).connectionString, {
        max: 1,
        idle_timeout: 20,
        connect_timeout: 10,
        max_lifetime: 60 * 30,
        fetch_types: false,
        types: {
          bigint: {
            to: 20,
            from: [20],
            parse: (value: string): number => Number(value),
            serialize: (value: number | bigint): string => String(value),
          },
          ...ARRAY_TYPES,
        },
      }),
    );
  }
  throw new Error("DB binding is neither a Db nor a Hyperdrive-style binding");
}

/** Close a request-scoped Db (no-op for injected non-PG adapters). */
export async function endDb(db: Db): Promise<void> {
  if (db instanceof PgDb) await db.end();
}

/**
 * M2.5+ (Manage v2 write surface): the RAW postgres.js client behind a
 * request-scoped Db — for domain operations that own their transaction
 * (`sql.begin` — the M2.4 handler). The caller MUST NOT `end()` it: the
 * worker entry's endDb closes the same client after dispatch (one socket
 * per request; workerd forbids cross-request reuse). Throws for injected
 * non-PG adapters (no raw client to share).
 */
export function rawSqlOf(env: { DB: PgDatabaseBinding | Db }): postgres.Sql {
  const db = dbOf(env);
  if (db instanceof PgDb) return db.sqlClient();
  throw new Error("rawSqlOf expects a PostgreSQL-backed Db");
}

/**
 * M-19/M-31 (أمر حماية البيانات والتوصيل 26/12/2026): معاملة تفاعلية باسم
 * صريح لما فوقها — تفتح معاملة على العميل نفسه (sqlClient().begin عبر
 * Db.begin — سوق-7 نفسها) وتعطي الجسم Db جديداً مبنياً على المعاملة،
 * فتعمل الدوال الموجودة (bookingEvent وnotifyDeliveryV2 وdropOpenProposal
 * وأخواتها) داخلها بلا تغيير. فشل الجسم يرجع المعاملة كلها.
 *
 * لا تستدعِ `batch` داخلها: batch يفتح معاملة جديدة بنفسه — استخدم
 * العبارات المتسلسلة على الـDb المعطاة.
 */
export function withDbTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.begin(fn);
}

/**
 * M-31: العميل الخام خلف Db معاملة تفاعلية (PgDb فوق المعاملة ترجع
 * TransactionSql نفسها) — لوحدة تمتلك جسمها على postgres.js الصريح
 * (deleteManageProjectInTransaction ونظراؤها) داخل withDbTransaction.
 */
export function sqlOf(db: Db): postgres.Sql {
  if (db instanceof PgDb) return db.sqlClient();
  throw new Error("sqlOf expects a PostgreSQL-backed Db");
}

/** Env with the raw `DB` binding resolved into a request-scoped `Db`. */
export type RuntimeEnv<T extends { DB: PgDatabaseBinding | Db }> = Omit<T, "DB"> & { DB: Db };

/** Wrap an env so downstream route code sees `env.DB: Db` (fresh per call). */
export function withDbEnv<T extends { DB: PgDatabaseBinding | Db }>(env: T): RuntimeEnv<T> {
  return { ...env, DB: dbOf(env) } as RuntimeEnv<T>;
}

/** Prefixed random record id (e.g. `lst_aBc...`) — non-guessable. */
export function newId(prefix: string, randomToken: (byteLength?: number) => string): string {
  return `${prefix}_${randomToken(16)}`;
}

export function rowString(row: Record<string, unknown>, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`column ${column} missing`);
  return value;
}

export function rowOptionalString(row: Record<string, unknown>, column: string): string | null {
  const value = row[column];
  return typeof value === "string" ? value : null;
}

export function rowNumber(row: Record<string, unknown>, column: string): number {
  const value = row[column];
  if (typeof value !== "number") throw new Error(`column ${column} missing`);
  return value;
}

export function rowOptionalNumber(row: Record<string, unknown>, column: string): number | null {
  const value = row[column];
  return typeof value === "number" ? value : null;
}

export function rowJson<T>(row: Record<string, unknown>, column: string): T {
  const raw = rowString(row, column);
  return JSON.parse(raw) as T;
}

/** Settings: admin-managed JSON values (operational data, not secrets). */
export async function getSetting<T>(db: Db, key: string, fallback: T): Promise<T> {
  const row = await db
    .prepare("SELECT value_json FROM network_settings WHERE key = ?")
    .bind(key)
    .first<Record<string, unknown>>();
  if (!row) return fallback;
  return JSON.parse(rowString(row, "value_json")) as T;
}

export async function putSetting(
  db: Db,
  key: string,
  value: unknown,
  updatedBy: string,
  now: number,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    )
    .bind(key, JSON.stringify(value), now, updatedBy)
    .run();
}

/* أمر ما قبل الإطلاق 3.7 (SYS-12): كتلة الإفصاح القديمة (DisclosureSettings
 * وDEFAULT_DISCLOSURE وgetDisclosureSettings) حُذفت — لا مستهلك لها في v2
 * (بيانات المستلم تصل مع الطلب بمواصفة 2.7 وحذف بوابة الموافقة قرار
 * موثق في 0027؛ قراءة السائق المعيّن تُدقّق delivery_scoped_read).
 * المفتاح نفسه أُزيل من قائمة سماح الإعدادات بسطر legacy هناك. */

/**
 * Global module kill-switch (F-25, S12 scan — operational recovery during an
 * incident): the admin can disable market BUSINESS ACTIONS globally through
 * the allowlisted `market.enabled` setting. The flag never hides the shared
 * shell entry points (EX-D19) — the action fails closed server-side with an
 * honest state, and the client renders that state. Absence of a setting
 * means ENABLED (the default posture); the switch exists to be turned OFF
 * deliberately during an incident.
 * أمر ما قبل الإطلاق 3.7 (SYS-11): فرع التوصيل أُزيل — لا مستهلك له (لا
 * moduleGated("delivery") في الشجرة)؛ مفتاح إيقاف التوصيل الحي هو
 * delivery_v2 وحده. أي صف delivery_enabled مخزّن قبل الآن صار قيمة
 * legacy لا تُقرأ أبدًا.
 */
export interface GlobalModuleFlags {
  market_enabled?: boolean;
}

/** مفتاح الإيقاف العام للمسوق وحده (انظر الكتلة أعلاه — 3.7/SYS-11). */
export async function isGlobalModuleEnabled(db: Db): Promise<boolean> {
  const flags = await getSetting<GlobalModuleFlags>(db, "market.enabled", {});
  return flags.market_enabled !== false;
}
