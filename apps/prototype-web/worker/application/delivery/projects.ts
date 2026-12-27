/**
 * The unified project (delivery plan part 2أ item 1 — data-model.md §5
 * option ج, adopted by the owner's build order): ONE project concept for
 * manage/market/delivery. M-06 (أمر phase3-general — 27/12/2026، القرار 1
 * المعتمد): مشروع نشط واحد لكل حساب الآن — دعم أكثر من مشروع مؤجل إلى
 * مق9 ولا يُبنى منه شيء هنا؛ الحد في ACCOUNT_ACTIVE_PROJECT_LIMIT وحده.
 *
 * The SQL table is `network_project` (migration 0021): mango v2 already owns
 * the bare name `project` (migration 0018) and option ج keeps that table
 * and its UNIQUE(owner_account_id) constraint completely untouched — the
 * later linking of manage to the unified concept is an owner decision, not
 * this slice. `workspace` (v1) stays in place; it is dropped in part 4ب.
 *
 * Two-per-account is structural, not just checked in code: ordinal ∈ {1,2}
 * plus UNIQUE(owner_identity_id, ordinal) makes a third row impossible even
 * under a race.
 */

import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";

export interface UnifiedProject {
  id: string;
  ownerIdentityId: string;
  name: string;
  manageEnabled: boolean;
  ordinal: number;
  createdAt: number;
}

const NAME_MIN = 2;
const NAME_MAX = 80;

export function validateProjectName(rawName: string): string {
  const name = rawName.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    throw new HttpError(400, "bad_request", { field: "name" });
  }
  return name;
}

/** List the caller's projects (oldest first — ordinal is the switcher's
 * order too). 4ج (الهجرة 0028): projects tombstoned by the account's
 * deletion are not the caller's live projects — they stay as graves for the
 * shared records' keys and never count toward the two-project cap nor the
 * switcher. */
export async function listProjects(db: Db, ownerIdentityId: string): Promise<UnifiedProject[]> {
  const rows = await db
    .prepare(
      "SELECT id, owner_identity_id, name, manage_enabled, ordinal, created_at " +
        "FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL ORDER BY ordinal ASC",
    )
    .bind(ownerIdentityId)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: rowString(row, "id"),
    ownerIdentityId: rowString(row, "owner_identity_id"),
    name: rowString(row, "name"),
    manageEnabled: Boolean(row.manage_enabled),
    ordinal: rowNumber(row, "ordinal"),
    createdAt: rowNumber(row, "created_at"),
  }));
}

/**
 * M-06 (أمر 27/12/2026 — القرار 1 المعتمد): حد المشروع النشط الواحد لكل
 * حساب في مكان واحد يسهل تغييره عند قرار دعم أكثر من مشروع لاحقاً (مق9
 * لا يُبنى منه شيء هنا). البنيوية (ordinal ∈ {1,2} + الفهرس الفريد الجزئي
 * على النشطة) تبقى كما هي فلا يُمس ترحيل قائم ولا يُشدَّد قيد قاعدة
 * إضافي (الخطوة 4 من M-16 ممنوعة بقرار)؛ الحد يطبقه الكود عبر
 * ensureAccountProject حصراً.
 */
export const ACCOUNT_ACTIVE_PROJECT_LIMIT = 1;

export interface EnsuredAccountProject {
  project: UnifiedProject;
  created: boolean;
  manageReady: boolean;
}

function projectOfRow(row: Record<string, unknown>, ownerIdentityId: string): UnifiedProject {
  return {
    id: rowString(row, "id"),
    ownerIdentityId,
    name: rowString(row, "name"),
    manageEnabled: Boolean(row.manage_enabled),
    ordinal: rowNumber(row, "ordinal"),
    createdAt: rowNumber(row, "created_at"),
  };
}

/** وصل الموجود بمانج إن لم يُوصل بعد — الهوية والاسم حصراً (قرار 14).
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 4): المصدر
 * network_project.name — عند الربط يوحَّد project.name عليه (الاسم فقط،
 * بلا أي مبلغ) فلا يبقى اسمان لحساب واحد؛ الترحيل 0046 يفعلها نفسها
 * للموجود قبل الدمج (لم يُطبَّق على الإنتاج). */
async function linkManageProject(
  db: Db,
  row: Record<string, unknown>,
  ownerIdentityId: string,
): Promise<boolean> {
  if (row.manage_project_id != null) return true;
  const manageRow = await db
    .prepare("SELECT id FROM project WHERE owner_account_id = ?")
    .bind(ownerIdentityId)
    .first<Record<string, unknown>>();
  if (manageRow === null) return false;
  try {
    await db
      .prepare("UPDATE network_project SET manage_project_id = ? WHERE id = ? AND manage_project_id IS NULL")
      .bind(rowString(manageRow, "id"), rowString(row, "id"))
      .run();
    await db
      .prepare("UPDATE project SET name = ? WHERE id = ? AND name <> ?")
      .bind(rowString(row, "name"), rowString(manageRow, "id"), rowString(row, "name"))
      .run();
  } catch {
    /* سباق متزامن وصلها قبله — الحقيقة تُقرأ أدناه بلا افتراض. */
  }
  const current = await db
    .prepare("SELECT manage_project_id FROM network_project WHERE id = ?")
    .bind(rowString(row, "id"))
    .first<Record<string, unknown>>();
  return current !== null && current.manage_project_id != null;
}

/**
 * M-06: الدالة الواحدة — تنشئ المشروع المشترك للحساب أو تعيد الموجود،
 * وتربطه بـمانج (لا تنشئ دفتر مانج — الإعداد المالي خطوة مانج نفسها
 * بمخططها). آمنة عند التكرار والتزامن: الإدخال ON CONFLICT DO NOTHING ثم
 * إعادة قراءة الحقيقة، فطلبا متزامنين لا ينتجان مشروعين (يقولهما الفهرس
 * الفريد (owner, ordinal) الجزئي على النشطة). اسم مشروع مانج القائم هو
 * اسم المشروع الموصول عند الإنشاء؛ وطلب إنشاء ثانٍ من التوصيل يعيد
 * المشروع الموجود نفسه (القرار 1: مشروع واحد الآن).
 */
export async function ensureAccountProject(
  db: Db,
  ownerIdentityId: string,
  fallbackName: string,
  now: number,
  randomToken: (byteLength?: number) => string,
): Promise<EnsuredAccountProject> {
  const activeRows = await db
    .prepare(
      "SELECT id, name, manage_enabled, ordinal, created_at, manage_project_id " +
        "FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL ORDER BY ordinal ASC",
    )
    .bind(ownerIdentityId)
    .all<Record<string, unknown>>();
  if (activeRows.results.length >= ACCOUNT_ACTIVE_PROJECT_LIMIT) {
    const row = activeRows.results[0]!;
    const manageReady = await linkManageProject(db, row, ownerIdentityId);
    return { project: projectOfRow(row, ownerIdentityId), created: false, manageReady };
  }
  /* لا مشروع توصيل نشط: من له دفتر مانج يُنشأ مشروعه الموصول باسمه
   * (الترحيل 0046 يفعلها للموجود؛ هنا للحساب الجاري). */
  const name = validateProjectName(fallbackName);
  const manageRow = await db
    .prepare("SELECT id, name FROM project WHERE owner_account_id = ?")
    .bind(ownerIdentityId)
    .first<Record<string, unknown>>();
  const projectName = manageRow === null ? name : rowString(manageRow, "name");
  const id = newId("prj", randomToken);
  await db
    .prepare(
      "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at, manage_project_id) " +
        "VALUES (?, ?, ?, TRUE, 1, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .bind(id, ownerIdentityId, projectName, now, now, manageRow === null ? null : rowString(manageRow, "id"))
    .run();
  /* الحقيقة بعد التسابق: الفائز وحده في الصف؛ طلب المتزامن يعيد نفسه. */
  const currentRows = await db
    .prepare(
      "SELECT id, name, manage_enabled, ordinal, created_at, manage_project_id " +
        "FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL ORDER BY ordinal ASC LIMIT 1",
    )
    .bind(ownerIdentityId)
    .all<Record<string, unknown>>();
  const row = currentRows.results[0]!;
  const created = rowString(row, "id") === id;
  if (created) {
    return {
      project: projectOfRow(row, ownerIdentityId),
      created: true,
      manageReady: row.manage_project_id != null,
    };
  }
  const manageReady = await linkManageProject(db, row, ownerIdentityId);
  return { project: projectOfRow(row, ownerIdentityId), created: false, manageReady };
}

/** M-06: مشروع الجلسة (الأقدم النشط) — {id, name, manageReady} للقراءة فقط. */
export async function readAccountProject(
  db: Db,
  ownerIdentityId: string,
): Promise<{ id: string; name: string; manageReady: boolean } | null> {
  const row = await db
    .prepare(
      "SELECT id, name, manage_project_id FROM network_project " +
        "WHERE owner_identity_id = ? AND deleted_at IS NULL ORDER BY ordinal ASC LIMIT 1",
    )
    .bind(ownerIdentityId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  return {
    id: rowString(row, "id"),
    name: rowString(row, "name"),
    manageReady: row.manage_project_id != null,
  };
}

/** The caller's own project by id — authorization shape for every later
 * v2 read/write (R-24 posture: foreign/unknown ids are one 404). 4ج: a
 * project tombstoned by the account deletion is nobody's live project —
 * the same honest 404 for the returned owner (they can create a fresh one
 * — the cap counts live projects only). */
export async function findOwnProject(
  db: Db,
  ownerIdentityId: string,
  projectId: string,
): Promise<UnifiedProject> {
  const row = await db
    .prepare(
      "SELECT id, owner_identity_id, name, manage_enabled, ordinal, created_at " +
        "FROM network_project WHERE id = ? AND owner_identity_id = ? AND deleted_at IS NULL",
    )
    .bind(projectId, ownerIdentityId)
    .first<Record<string, unknown>>();
  if (row === null) {
    throw new HttpError(404, "not_found", { reason: "project_not_found" });
  }
  return {
    id: rowString(row, "id"),
    ownerIdentityId: rowString(row, "owner_identity_id"),
    name: rowString(row, "name"),
    manageEnabled: Boolean(row.manage_enabled),
    ordinal: rowNumber(row, "ordinal"),
    createdAt: rowNumber(row, "created_at"),
  };
}
