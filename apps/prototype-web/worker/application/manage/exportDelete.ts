/**
 * M2.12 (Manage v2 phase 2, wave J — spec §14.6, SRV-07): the §14.6 data
 * deletion hook + the v2 export envelope over the NEW §3 tables.
 *
 * THE ONLY PATH ALLOWED TO DELETE LEDGER ROWS (§14.6): the M2.1 migration
 * armed append-only TRIGGERS on ledger_entry/ledger_posting that reject
 * UPDATE and DELETE for every role, and its header documented this exact
 * forward path: the deletion disables the two guards INSIDE its single
 * transaction and re-ARMS them before commit. Nothing else may do so; a
 * failure anywhere rolls the whole transaction back — the DDL included —
 * so the guards can never stay disarmed and a project can never be deleted
 * halfway.
 *
 * The export runs under a locked read (FOR SHARE on the project row): one
 * consistent snapshot, every table's rows ordered by id for a deterministic
 * serialization, and a DATA-ONLY SHA-256 digest (the export timestamp sits
 * outside it, so the same state always digests identically — the deletion
 * requires that digest, which is the export-first rule without a new table:
 * you cannot delete what you have not just exported).
 *
 * The deletion: FOR UPDATE on the project row (two concurrent deletes —
 * exactly one wins; the loser gets the documented project_already_deleted),
 * then every Manage table in FK order — entries and postings included —
 * then the project row itself. Zero orphans by construction.
 */
import type postgres from "postgres";

export const MANAGE_EXPORT_FORMAT = "micro-manage-export";
/* M-30 (أمر حماية البيانات 26/12/2026): جدولا مواعيد الدفع من الترحيل 0040
 * يدخلان المظروف — والنسخة ترتفع إلى 3: النسخة 2 لم تكن تحملهما، فالخادم
 * والاستيراد يرفضان المظروف القديم صراحة (نفس عقد M2.13: لا قارئ للقديم
 * في المسار الجديد).
 * أمر «المكونات المحفوظة» (31/12/2026): عائلة saved_component والأعمدة
 * الثلاثة في product_component تدخلان المظروف — والنسخة ترتفع إلى 4.
 * ملف النسخة 3 (بلا الجدول) يبقى مقبولاً عند الاستيراد بأمر المالك
 * الصريح («ملف قديم بلا الجدول يُستورد كما اليوم») — والهضم للنسخة 3
 * يُحسب على عائلات النسخة 3 نفسها (MANAGE_DATA_TABLES_V3) فلا يختل.
 * أمر «اسأل مايكرو» — خادم المساعد الذكي (31/12/2026): عائلة ask_memory
 * (0060) تدخل المظروف — والنسخة ترتفع إلى 5؛ والنسختان 3 و4 تبقيان
 * مقبولتين، وهضم كل منهما على عائلاتها وحدها. والجدول غائب (الترحيل لم
 * يُطبَّق على الإنتاج) = عائلة فارغة، فالتصدير والمسح يعملان كما كانا. */
export const MANAGE_EXPORT_VERSION = 5;

/** The §3 tables in the envelope (a stable, documented family order) —
 * M-30: payment_schedule وpayment_occurrence (0040) أُضيفا آخر القائمة
 * (ترتيب تسلسل موثّق جديد فوق ترتيب v2 المستقر)؛ أمر «المكونات
 * المحفوظة» (31/12/2026): saved_component (0059) آخر القائمة كذلك —
 * إلحاق آخر القائمة يبقي ترتيب العائلات السابقة حرفياً فلا يتغير هضم
 * مظروف النسخة 3 المشترك. */
export const MANAGE_DATA_TABLES = [
  "box",
  "product",
  "product_component",
  "sale",
  "sale_line",
  "balance_line",
  "operation",
  "ledger_entry",
  "ledger_posting",
  "absence_event",
  "reconciliation",
  "reconciliation_box",
  "manage_v2_idempotency",
  "payment_schedule",
  "payment_occurrence",
  "saved_component",
  /* أمر «اسأل مايكرو» (31/12/2026): ask_memory (0060) آخر القائمة كذلك. */
  "ask_memory",
] as const;

/** عائلات النسخة 4 (قبل ask_memory) — هضم ملف النسخة 4 يُحسب عليها وحدها. */
export const MANAGE_DATA_TABLES_V4 = MANAGE_DATA_TABLES.filter(
  table => table !== "ask_memory",
) as readonly Exclude<(typeof MANAGE_DATA_TABLES)[number], "ask_memory">[];

/** عائلات النسخة 3 (قبل saved_component وask_memory) — هضم مظروف النسخة 3
 * يُحسب عليها وحدها فتبقى ملفات اليوم القديمة مستوردة كما هي (أمر المالك
 * 31/12/2026 نصاً). أمر «استرجاع المشروع» (1/1/2027): تصحيح خطأ دخل مع
 * PR #509 — كانت القائمة تضم ask_memory، فكان ملف النسخة 3 الحقيقي (بلا
 * عائلة askMemory) يُرفض بخطأ «family askMemory is not an array»؛ الاختبار
 * project.restore.gap.test.ts يبني ملف النسخة 3 من تصدير حقيقي بإسقاط
 * العائلتين الأحدث ويثبت قبوله. */
export const MANAGE_DATA_TABLES_V3 = MANAGE_DATA_TABLES.filter(
  table => table !== "saved_component" && table !== "ask_memory",
) as readonly Exclude<(typeof MANAGE_DATA_TABLES)[number], "saved_component" | "ask_memory">[];

/** The deletion order — FK-SAFE, every child before the row it references
 * (0018's FK graph: reconciliation_box → reconciliation + box;
 * ledger_posting → ledger_entry → operation; balance_line → operation;
 * sale_line → sale; product_component → product; and every table →
 * project). The project row itself goes last. The columns §3 does NOT
 * mark with FK (operation.box_id/sale_id/balance_line_id/…, sale_line.
 * product_id, balance_line.sale_id, ledger_entry.reverses_entry_id,
 * ledger_posting.ref_id) are plain references with no constraint, so they
 * impose no order. M-30: payment_occurrence أولاً (يشير إلى operation
 * وpayment_schedule)، وpayment_schedule قبل project — نفس قاعدة الأبناء
 * قبل الآباء.) */
export const MANAGE_DELETE_ORDER = [
  "payment_occurrence",
  "reconciliation_box",
  "ledger_posting",
  "ledger_entry",
  "balance_line",
  "sale_line",
  "absence_event",
  "reconciliation",
  "manage_v2_idempotency",
  "operation",
  "sale",
  "product_component",
  /* أمر «المكونات المحفوظة» (31/12/2026): بعد صفوف المنتجات وقبل
   * المشروع — الأبناء قبل الآباء (product_component يشير إليها). */
  "saved_component",
  /* أمر «اسأل مايكرو» (31/12/2026): ذاكرة المساعد قبل المشروع. */
  "ask_memory",
  "product",
  "box",
  "payment_schedule",
  "project",
] as const;

export interface ManageExportEnvelope {
  format: typeof MANAGE_EXPORT_FORMAT;
  version: typeof MANAGE_EXPORT_VERSION;
  exportedAt: string;
  /** SHA-256 of the canonical data serialization (no timestamp in it). */
  digest: string;
  project: Record<string, unknown>;
  boxes: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  productComponents: Array<Record<string, unknown>>;
  sales: Array<Record<string, unknown>>;
  saleLines: Array<Record<string, unknown>>;
  balanceLines: Array<Record<string, unknown>>;
  operations: Array<Record<string, unknown>>;
  entries: Array<Record<string, unknown>>;
  postings: Array<Record<string, unknown>>;
  absences: Array<Record<string, unknown>>;
  reconciliations: Array<Record<string, unknown>>;
  reconciliationBoxes: Array<Record<string, unknown>>;
  idempotency: Array<Record<string, unknown>>;
  /* M-30: عائلتا مواعيد الدفع (0040) داخل المظروف. */
  paymentSchedules: Array<Record<string, unknown>>;
  paymentOccurrences: Array<Record<string, unknown>>;
  /* أمر «المكونات المحفوظة» (31/12/2026): عائلة الجدول الجديد. */
  savedComponents: Array<Record<string, unknown>>;
  /* أمر «اسأل مايكرو» (31/12/2026): سطور ذاكرة المساعد — العائلة المضافة في النسخة 5. */
  askMemory: Array<Record<string, unknown>>;
  /* M-12 (أمر 27/12/2026): إعدادات الحساب (الأدوار والبيانات الأساسية
   * والخطوة — جدول account_setup) داخل مظروف نسخة الحساب — خارج الهضم
   * (هضم المظروف المالي لعائلاته حصراً كما هو). */
  accountSetup?: Record<string, unknown> | null;
}

/** The envelope's family key per table (camelCase plural). أمر «استرجاع
 * المشروع» (1/1/2027): صُدِّرت لقارئ الاسترجاع ليحول شكل الملف المنزَّل
 * إلى شكل الهضم بالمفاتيح نفسها. */
export const FAMILY_KEYS: Record<(typeof MANAGE_DATA_TABLES)[number], keyof ManageExportEnvelope> = {
  box: "boxes",
  product: "products",
  product_component: "productComponents",
  sale: "sales",
  sale_line: "saleLines",
  balance_line: "balanceLines",
  operation: "operations",
  ledger_entry: "entries",
  ledger_posting: "postings",
  absence_event: "absences",
  reconciliation: "reconciliations",
  reconciliation_box: "reconciliationBoxes",
  manage_v2_idempotency: "idempotency",
  payment_schedule: "paymentSchedules",
  payment_occurrence: "paymentOccurrences",
  saved_component: "savedComponents",
  ask_memory: "askMemory",
};

/** جدول قد يكون غائباً قبل تطبيق ترحيله على الإنتاج (0060): يُقرأ فارغاً
 * ولا يُحذف منه — فالتصدير والمسح يعملان قبل الترحيل وبعده. */
const OPTIONAL_TABLES: ReadonlySet<string> = new Set(["ask_memory"]);

/** SHA-256 hex of a UTF-8 serialization. */
async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The stable row order per table for the export serialization: the §3 PK
 * (every table has `id` EXCEPT reconciliation_box — §3.10 gives it the
 * composite natural key (reconciliation_id, box_id) — and
 * manage_v2_idempotency — its PK is (project_id, request_id), and the
 * export is scoped to ONE project, so request_id alone is a total order). */
const ORDER_BY: Record<string, string> = {
  ledger_entry: "id",
  ledger_posting: "id",
  reconciliation_box: "reconciliation_id, box_id",
  manage_v2_idempotency: "request_id",
};

/** One consistent read of every §3 table's rows for the project — the
 * shared body of the export snapshot and the in-transaction digest check
 * (same serialization, same order, so the digests are comparable). */
async function tableExists(tx: postgres.TransactionSql, table: string): Promise<boolean> {
  /* بلا اسم مخطط: يُحلّ بمسار البحث كبقية جمل الملف (مراجعة الإغلاق 01/01/2027). */
  const rows = (await tx`SELECT to_regclass(${table}) IS NOT NULL AS present`) as Array<{
    present: boolean;
  }>;
  return rows[0]?.present === true;
}

async function readProjectSnapshot(
  tx: postgres.TransactionSql,
  projectId: string,
): Promise<Record<string, Array<Record<string, unknown>>>> {
  const families: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of MANAGE_DATA_TABLES) {
    /* الجدول الاختياري الغائب (قبل ترحيله): عائلة فارغة. */
    if (OPTIONAL_TABLES.has(table) && !(await tableExists(tx, table))) {
      families[table] = [];
      continue;
    }
    const order = ORDER_BY[table] ?? "id";
    const rows = (await tx.unsafe(`SELECT * FROM ${table} WHERE project_id = $1 ORDER BY ${order}`, [
      projectId,
    ])) as Array<Record<string, unknown>>;
    families[table] = rows;
  }
  return families;
}

/** The DATA-ONLY digest of a snapshot (deterministic order, no timestamp):
 * the same state always digests identically — the export-first rule and the
 * in-transaction deletion check both compare THIS value. */
async function digestSnapshot(
  project: Record<string, unknown>,
  families: Record<string, Array<Record<string, unknown>>>,
): Promise<string> {
  return sha256Hex(JSON.stringify({ project, families }));
}

/** M2.13 (the import half): recompute the canonical data digest over a
 * ROUTE-SHAPE data object (the camelCase families the export response
 * carries) — the ONE implementation of the envelope digest, shared by the
 * export and the import so the two can never drift. The families are
 * rebuilt in MANAGE_DATA_TABLES order (the canonical serialization). */
export async function digestOfEnvelopeData(
  data: {
    project: Record<string, unknown>;
    [family: string]: unknown;
  },
  /** عائلات الهضم — الكاملة (النسخة 4) أو عائلات النسخة 3 وحدها
   * (ملف قديم يُستورد كما اليوم — أمر المالك 31/12/2026). */
  tables: readonly (keyof typeof FAMILY_KEYS)[] = MANAGE_DATA_TABLES,
): Promise<string> {
  const families: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of tables) {
    const key = FAMILY_KEYS[table];
    const rows = data[key];
    if (!Array.isArray(rows)) {
      throw new Error(`E-IMPORT-MALFORMED: family ${key} is not an array`);
    }
    families[table] = rows as Array<Record<string, unknown>>;
  }
  return digestSnapshot(data.project, families);
}

/**
 * Export one Manage project as the v2 envelope — ONE locked read
 * transaction (FOR SHARE on the project row blocks a concurrent deletion;
 * the reads all see the same snapshot).
 */
export async function exportManageProject(
  sql: postgres.Sql,
  projectId: string,
): Promise<{ envelope: ManageExportEnvelope; digest: string }> {
  return sql.begin(async tx => {
    const locked = await tx`SELECT * FROM project WHERE id = ${projectId} FOR SHARE`;
    const project = locked[0] as Record<string, unknown> | undefined;
    if (project === undefined) {
      throw new Error("not_found: no such manage project");
    }
    const families = await readProjectSnapshot(tx, projectId);
    const exportedAt = new Date().toISOString();
    const digest = await digestSnapshot(project, families);
    /* M-12 (أمر 27/12/2026): إعدادات الحساب تحملها نسخة الحساب — قراءة
     * صف account_setup لمالك المشروع داخل المعاملة نفسها؛ لا صف = null
     * صادق. خارج الهضم: الهضم المالي لعائلات المشروع حصراً. */
    const setupRows = (await tx`SELECT * FROM account_setup WHERE identity_id = ${String(
      project.owner_account_id,
    )} LIMIT 1`) as Array<Record<string, unknown>>;
    const envelope = {
      format: MANAGE_EXPORT_FORMAT,
      version: MANAGE_EXPORT_VERSION,
      exportedAt,
      digest,
      project,
      boxes: families.box!,
      products: families.product!,
      productComponents: families.product_component!,
      sales: families.sale!,
      saleLines: families.sale_line!,
      balanceLines: families.balance_line!,
      operations: families.operation!,
      entries: families.ledger_entry!,
      postings: families.ledger_posting!,
      absences: families.absence_event!,
      reconciliations: families.reconciliation!,
      reconciliationBoxes: families.reconciliation_box!,
      idempotency: families.manage_v2_idempotency!,
      paymentSchedules: families.payment_schedule!,
      paymentOccurrences: families.payment_occurrence!,
      savedComponents: families.saved_component!,
      askMemory: families.ask_memory ?? [],
      accountSetup: setupRows[0] ?? null,
    } as ManageExportEnvelope;
    return { envelope, digest };
  });
}

/** The deletion's per-table counts (the honest report of what went). */
export interface ManageDeleteResult {
  deleted: Record<string, number>;
  /** س1 (أمر دفعة السيرفر 30/12/2026): مسح بيانات المشروع وجد كل جداوله
   * فارغة أصلاً — لا حذف ولا حاجة لبصمة (مشروع بلا أي صف يُعدّ نظيفاً). */
  alreadyClean?: boolean;
}

/** The M2.4-pattern test hook (prove the deletion never lands halfway), and
 * the export-first digest the app-level lifecycle surface passes: when
 * `expectedDigest` is present it is checked INSIDE the deletion transaction
 * (under the FOR UPDATE lock — SRV-07's lock-inside-the-transaction rule),
 * so a write that lands between the caller's export and this call makes the
 * digest mismatch and the deletion refuses: nothing is deleted that the
 * owner did not see and confirm. */
export interface ManageDeleteOptions {
  expectedDigest?: string;
  injectFailureAfterFirstTable?: boolean;
  /** س1 (أمر دفعة السيرفر 30/12/2026 — قرار المالك: المشروع واسمه يبقيان):
   * مسح بيانات المشروع لا حذفه — يحذف كل جداول المشروع ويُبقي صف project
   * بمعرّفه واسمه، ويعيد next_order_no إلى 1001 (رقم الطلب الأول). حذف
   * الحساب يبقى يحذف الصف كاملاً (بلا هذا الخيار). */
  keepProjectRow?: boolean;
  /** س1: اسم المشروع المكتوب — يُقارن باسم المشروع المحفوظ **داخل قفل
   * الصف** بعد توحيد NFC وحذف المسافات الزائدة، قبل أي حذف. الاختلاف (أو
   * الفراغ) رفض `name_mismatch` ولا يُمسح شيء — لا مقارنة في الواجهة وحدها. */
  expectedName?: string;
  /** س1: يشترط بصمة نسخة — غيابها رفض `export_required` (بعد فحص النظافة:
   * المشروع الفارغ نظيف بلا بصمة). */
  requireDigest?: boolean;
}

/** توحيد اسم المشروع للمقارنة: NFC ثم حذف المسافات الزائدة (الأطراف
 * والتكرار الداخلي) — س1: الاسم المكتوب بمسافات زائدة يُقبل. */
function normalizeProjectName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** س1: هل كل جداول بيانات المشروع فارغة؟ (صف المشروع نفسه لا يُعدّ
 * بيانات — المشروع واسمه يبقيان بعد المسح.) */
async function projectDataEmpty(tx: postgres.TransactionSql, projectId: string): Promise<boolean> {
  for (const table of MANAGE_DATA_TABLES) {
    if (OPTIONAL_TABLES.has(table) && !(await tableExists(tx, table))) continue;
    const rows = (await tx.unsafe(`SELECT 1 FROM ${table} WHERE project_id = $1 LIMIT 1`, [
      projectId,
    ])) as unknown[];
    if (rows.length > 0) return false;
  }
  return true;
}

/**
 * The deletion's body over an OPEN transaction — M-31: جسم deleteManageProject
 * نفسه دون أن يفتح المعاملة، ليستدعيه حذف الحساب داخل معاملته الكلية
 * (الخطوات الثلاث معاملة واحدة: أي فشل يتراجع بالكامل). الغلاف
 * deleteManageProject تحت العالم الجديد.
 */
export async function deleteManageProjectInTransaction(
  tx: postgres.TransactionSql,
  projectId: string,
  options: ManageDeleteOptions = {},
): Promise<ManageDeleteResult> {
  const locked = await tx`SELECT * FROM project WHERE id = ${projectId} FOR UPDATE`;
  const project = locked[0] as Record<string, unknown> | undefined;
  if (project === undefined) {
    throw new Error("project_already_deleted: no such manage project");
  }
  /* س1 (أمر دفعة السيرفر): اسم المشروع المكتوب يُقارن باسمه المحفوظ داخل
   * القفل نفسه — لا مقارنة في الواجهة وحدها. الفراغ أو الاختلاف رفض
   * name_mismatch ولا يُمسح شيء. */
  if (options.expectedName !== undefined) {
    const expected = normalizeProjectName(String(options.expectedName));
    const actual = normalizeProjectName(String(project.name ?? ""));
    if (expected.length === 0 || expected !== actual) {
      throw new Error(
        "name_mismatch: the typed project name does not match the stored project name — nothing is wiped",
      );
    }
  }
  /* س1: مشروع بلا أي صف في جداول بياناته يُعدّ نظيفاً — لا حذف ولا حاجة
   * إلى بصمة نسخة (إعادة الطلب بعد مسح ناجح تعيد alreadyClean). */
  if (options.keepProjectRow === true && (await projectDataEmpty(tx, projectId))) {
    return { deleted: {}, alreadyClean: true };
  }
  /* س1: بصمة النسخة إلزامية للمسح — غيابها رفض export_required ولا يُمسح شيء. */
  if (
    options.requireDigest === true &&
    (options.expectedDigest === undefined || options.expectedDigest.length === 0)
  ) {
    throw new Error("export_required: no export digest — export the project data first, then wipe");
  }
  // SRV-07: the export-first check runs UNDER the row lock, inside this
  // transaction — the state the digest describes is the exact state the
  // transaction deletes (no gap between check and delete).
  if (options.expectedDigest !== undefined) {
    const families = await readProjectSnapshot(tx, projectId);
    const digest = await digestSnapshot(project, families);
    if (digest !== options.expectedDigest) {
      throw new Error(
        "export_digest_mismatch: the project changed since the exported digest — export again, then delete",
      );
    }
  }
  const deleted: Record<string, number> = {};
  // Children first (the FK-safe order above); the project row last.
  for (const table of MANAGE_DELETE_ORDER) {
    /* س1 (قرار المالك: المشروع واسمه يبقيان): مسح البيانات يتخطى صف
     * المشروع — لا مسار حذف ثانٍ، نفس الجسم بخيار. */
    if (table === "project" && options.keepProjectRow === true) continue;
    if (OPTIONAL_TABLES.has(table) && !(await tableExists(tx, table))) continue;
    /* الترحيل 0061: قيود المشروع تُحذف بدالة القاعدة manage_purge_ledger
     * وحدها. دور التطبيق في الإنتاج لا يملك الجداول، فلا يستطيع تعطيل حارسي
     * الإلحاق بنفسه. الدالة تحذف القيود وحركاتها معاً، والحارسان يبقيان
     * فعّالين على كل ما عداها. */
    if (table === "ledger_entry") continue;
    if (table === "ledger_posting") {
      const [purged] = await tx`SELECT postings::int, entries::int FROM manage_purge_ledger(${projectId})`;
      deleted.ledger_posting = Number(purged!.postings);
      deleted.ledger_entry = Number(purged!.entries);
      continue;
    }
    const result =
      table === "project"
        ? await tx`DELETE FROM project WHERE id = ${projectId}`
        : await tx.unsafe(`DELETE FROM ${table} WHERE project_id = $1`, [projectId]);
    deleted[table] = result.count;
    if (options.injectFailureAfterFirstTable === true) {
      throw new Error("M2.12 injected failure after the first table — the deletion must roll back");
    }
  }
  /* س1: رقم الطلب التالي يعود إلى 1001 — البدء النظيف على المشروع نفسه. */
  if (options.keepProjectRow === true) {
    await tx`UPDATE project SET next_order_no = 1001 WHERE id = ${projectId}`;
  }
  return { deleted };
}

/**
 * Delete ALL data of one Manage project (§14.6) — the only path allowed to
 * delete ledger rows. ONE transaction: lock the project row FOR UPDATE
 * (a concurrent deletion loses and gets project_already_deleted), delete
 * every Manage table in FK order (children first, the project row last), with
 * the ledger rows going through manage_purge_ledger (0061), commit. Any
 * failure rolls back everything, so nothing is half-deleted. The append-only
 * guards are never disabled.
 */
export async function deleteManageProject(
  sql: postgres.Sql,
  projectId: string,
  options: ManageDeleteOptions = {},
): Promise<ManageDeleteResult> {
  return sql.begin(tx => deleteManageProjectInTransaction(tx, projectId, options));
}
