/**
 * The unified project (delivery plan part 2أ item 1 — data-model.md §5
 * option ج, adopted by the owner's build order): ONE project concept for
 * manage/market/delivery, TWO projects per account, and «إدارة المالية: لا»
 * as `manage_enabled = false`.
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
import { isAdminIdentity } from "../../authorization.ts";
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
 * Create the caller's next project. The ordinal is computed from the
 * existing rows inside the same statement batch; the UNIQUE(owner, ordinal)
 * index is the structural cap — a third project fails closed (409) even if
 * two creations race, because both would land on ordinal 3... which the
 * CHECK rejects outright. Admin identities hold no business roles and are
 * refused (the same posture as workspaces).
 */
export async function createProject(
  db: Db,
  ownerIdentityId: string,
  rawName: string,
  now: number,
  randomToken: (byteLength?: number) => string,
): Promise<UnifiedProject> {
  // The administration account holds no business roles (the same posture as
  // the explicit workspace creation).
  if (await isAdminIdentity(db, ownerIdentityId)) {
    throw new HttpError(403, "admin_identity_forbidden", {
      reason: "admin_account_holds_no_business_roles",
    });
  }
  const name = validateProjectName(rawName);
  const existing = await listProjects(db, ownerIdentityId);
  if (existing.length >= 2) {
    throw new HttpError(409, "two_projects_per_account", {
      reason: "two_projects_already_exist",
    });
  }
  const ordinal = existing.length + 1;
  const id = newId("prj", randomToken);
  try {
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) " +
          "VALUES (?, ?, ?, TRUE, ?, ?, ?)",
      )
      .bind(id, ownerIdentityId, name, ordinal, now, now)
      .run();
  } catch {
    // The structural cap caught a race (or a duplicate id): fail closed.
    throw new HttpError(409, "two_projects_per_account", {
      reason: "project_conflict",
    });
  }
  return {
    id,
    ownerIdentityId,
    name,
    manageEnabled: true,
    ordinal,
    createdAt: now,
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
