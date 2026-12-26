/**
 * Server-side authorization (contract 18 §4 / ROLE-ACCESS-MATRIX).
 * One identity may hold multiple capabilities; every check resolves state
 * from the database (one PostgreSQL target, EX-D20) at request time — never
 * from client-supplied roles.
 *
 * Capability model for v1:
 *  - guest: browse approved public listings, listing contact channel.
 *  - authenticated: start vendor path, create delivery requests, save
 *    drivers, rate delivered+confirmed bookings.
 *  - vendor (of their own records): drafts/submissions of supplier profile
 *    and listings; direct numeric updates with verification+log (OD-09).
 *  - driver (approved person + approved vehicle + non-expired required
 *    evidence): receive/accept directed requests, declare, submit statements.
 *  - admin (reviewer): review queues, approve/reject/request-changes,
 *    settings, reports — administrative decisions only, never on behalf of a
 *    party's money/receipt (contract 22).
 */

import { HttpError } from "./http.ts";
import type { Db } from "./db/db.ts";

export interface AuthContext {
  identityId: string | null;
  isAdmin: boolean;
}

export const GUEST: AuthContext = { identityId: null, isAdmin: false };

export function requireIdentity(auth: AuthContext): string {
  if (!auth.identityId) throw new HttpError(401, "unauthorized");
  return auth.identityId;
}

/* أ.1 (لوحة الإدارة — D-008): فحص المدير انتقل إلى نقطته الواحدة في
 * worker/auth/admin.ts (requireAdmin)؛ لا نسخة ثانية هنا. */

export interface VendorStatus {
  status: string;
  supplierProfileId: string;
}

/** ملف مورد الهوية في السوق الجديد (سوق Micro — الموجة 8 الخطوة 2:
 * التبديل — أمر wave-8.md: «المورد» صار من mk_vendor).
 *
 * mk_vendor بلا عمود دورة حياة: الصف نفسه هو ملف S-03 المكتمل (بالموافقة
 * على الشروط)، ولا يوجد مفهوم موافقة مورد في المواصفة الجديدة — الثقة
 * تبدأ «جديد» وتنمو بالإعلانات (§17.3). حالة الدور تُشتق من إعلاناته:
 *  - لا صف ← null (لا دور مورد)؛
 *  - صف وكل إعلاناته مسودات (أو لا إعلانات) ← 'draft' — رحلة S-03/S-05
 *    في الطريق، لم يترك السوقَ شيءٌ بعد (سلوك مسودة المورد القديم نفسه:
 *    «إلغاء المسودة» يمسحه)؛
 *  - صف وله إعلان تجاوز المسودة يوماً (pending أو published أو deleted…) ←
 *    'active' — الدور مفعّل.
 * supplierProfileId يحتفظ باسمه في الاتفاق (العميل يقرأ vendor.status
 * من الجلسة) ويحمل معرّف mk_vendor. */
export async function vendorStatus(db: Db, identityId: string): Promise<VendorStatus | null> {
  const row = await db
    .prepare(
      "SELECT v.id, v.removed_at, EXISTS(SELECT 1 FROM mk_listing l WHERE l.vendor_id = v.id AND l.status != 'draft') AS went_live " +
        "FROM mk_vendor v WHERE v.identity_id = ? LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (!row) return null;
  return {
    /* M-15 (أمر market-part1): الدور المُزال حالة صريحة قبل اشتقاق
     * المسودة/الفعّال — RolesSection جاهزة لعرضها. */
    status:
      row.removed_at !== null && row.removed_at !== undefined
        ? "removed"
        : Number(row.went_live) === 1
          ? "active"
          : "draft",
    supplierProfileId: String(row.id),
  };
}

export interface DriverStatus {
  driverProfileId: string;
  profileStatus: string;
  vehicleApproved: boolean;
  requiredEvidenceValid: boolean;
  acceptingNew: boolean;
  /** Can the driver receive/accept NEW bookings right now (OD22/OD30)? */
  eligibleForNewWork: boolean;
}

const REQUIRED_EVIDENCE_CATEGORIES = ["identity", "license"] as const;

/**
 * Driver capability resolution (OD22 + OD30): approved person AND approved
 * vehicle AND required evidence (identity/license [+ vehicle proof when a
 * vehicle is registered]) not expired. Expiry blocks NEW work only.
 */
export async function driverStatus(db: Db, identityId: string, now: number): Promise<DriverStatus | null> {
  /* Owner supplement §10.1-1: the CURRENT application is the NEWEST row —
   * older removed rows are archived history (their vehicles/evidence stay
   * archived with them; old bookings keep the «مستخدم سابق» mask). */
  const profile = await db
    .prepare(
      "SELECT id, status, accepting_new FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (!profile) return null;
  const driverProfileId = String(profile.id);
  const profileStatus = String(profile.status);
  const vehicle = await db
    .prepare("SELECT status FROM driver_vehicle WHERE driver_profile_id = ? ORDER BY created_at LIMIT 1")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const vehicleApproved = vehicle !== null && String(vehicle.status) === "approved";
  const evidenceRows = await db
    .prepare("SELECT category, status, expires_at FROM driver_evidence WHERE driver_profile_id = ?")
    .bind(driverProfileId)
    .all<Record<string, unknown>>();
  const evidence = evidenceRows.results.map(row => ({
    category: String(row.category),
    status: String(row.status),
    expiresAt: row.expires_at === null ? null : Number(row.expires_at),
  }));
  const required: string[] = [...REQUIRED_EVIDENCE_CATEGORIES];
  if (vehicle !== null) required.push("vehicle_ownership");
  const requiredEvidenceValid = required.every(category => {
    const match = evidence.find(item => item.category === category);
    if (!match) return false;
    if (match.status !== "approved") return false;
    // Expiry recorded only when clear (OD29); expired blocks new only (OD30).
    return match.expiresAt === null || match.expiresAt > now;
  });
  const acceptingNew = Number(profile.accepting_new) === 1;
  return {
    driverProfileId,
    profileStatus,
    vehicleApproved,
    requiredEvidenceValid,
    acceptingNew,
    eligibleForNewWork:
      profileStatus === "approved" && vehicleApproved && requiredEvidenceValid && acceptingNew,
  };
}

/** Requester (project owner) capability — REMOVED (AUTHZ-04, 2026-11-23):
 * the pre-W1 helper asserted "any authenticated identity (OD18)" and was
 * dead code by the time the W1 explicit-context work landed (no production
 * caller — delivery-request creation resolves everything through
 * requireWorkspaceContext). Its documented permissive posture contradicted
 * AUTHZ-04's owner-role requirement (contract 21: the delivery_request
 * creator is the project owner), so the misleading dead function was deleted
 * instead of left to be misused later. */

/* ───────────── Workspace layer (EX-D19, contract 18 §2/§9) ───────────── */

export interface WorkspaceContext {
  workspaceId: string;
  displayName: string;
  role: string;
  marketEnabled: boolean;
  deliveryEnabled: boolean;
}

function toWorkspaceContext(row: Record<string, unknown>): WorkspaceContext {
  return {
    workspaceId: String(row.workspace_id),
    displayName: String(row.display_name),
    role: String(row.role),
    marketEnabled: Number(row.market_enabled) === 1,
    deliveryEnabled: Number(row.delivery_enabled) === 1,
  };
}

/**
 * All active workspace memberships of an identity (display only — the shell
 * renders them so the user can send an explicit context). Server-derived
 * only; the client may render them but never asserts them.
 *
 * Post-Group 6 W1 (owner final decision أ-3/أ-4 / EX-D24): an identity can
 * hold at most ONE active owner membership (migration 0007's partial unique
 * index), so this list is the identity's single project plus — never, by
 * decision — any granted team memberships (no invitation surface exists).
 */
export async function listWorkspaceMemberships(db: Db, identityId: string): Promise<WorkspaceContext[]> {
  const rows = await db
    .prepare(
      "SELECT m.workspace_id, m.role, w.display_name, w.market_enabled, w.delivery_enabled " +
        "FROM workspace_member m JOIN workspace w ON w.id = m.workspace_id " +
        "WHERE m.identity_id = ? AND m.status = 'active' ORDER BY w.created_at",
    )
    .bind(identityId)
    .all<Record<string, unknown>>();
  return rows.results.map(toWorkspaceContext);
}

/** Does the identity hold the server-granted platform-admin membership? */
export async function isAdminIdentity(db: Db, identityId: string): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 AS ok FROM network_membership WHERE identity_id = ? AND role = 'admin' AND status = 'active' LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  return row !== null;
}

/**
 * Does the identity hold ANY business role? The final decision (ب-المشرف)
 * keeps the admin on a SEPARATE Google account that carries none of these —
 * both directions are enforced (bootstrap refuses business identities;
 * business paths refuse admin identities).
 *
 * M-05 (المرحلة 1 — أمر المالك 25/12/2026): الفحص القديم كان يقرأ مساحة
 * العمل والمورد والسائق فقط ويتجاهل مشاريع Manage والتوصيل — فحساب له
 * مشروع Manage حصل على الإدارة عند الدخول. الفحوص الخمسة اليوم في
 * استعلام واحد بـEXISTS: عضوية مساحة عمل نشطة، وملف مورد، وملف سائق،
 * ومشروع Manage (project عبر owner_account_id)، ومشروع توصيل
 * (network_project عبر owner_identity_id بشرط deleted_at IS NULL).
 */
export async function identityHoldsBusinessRole(db: Db, identityId: string): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 AS ok WHERE " +
        "EXISTS (SELECT 1 FROM workspace_member WHERE identity_id = ? AND status = 'active') " +
        "OR EXISTS (SELECT 1 FROM mk_vendor WHERE identity_id = ?) " +
        "OR EXISTS (SELECT 1 FROM driver_profile WHERE identity_id = ?) " +
        "OR EXISTS (SELECT 1 FROM project WHERE owner_account_id = ?) " +
        "OR EXISTS (SELECT 1 FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL) " +
        "LIMIT 1",
    )
    .bind(identityId, identityId, identityId, identityId, identityId)
    .first<Record<string, unknown>>();
  return row !== null;
}

/**
 * EXPLICIT personal project creation (final decision أ-3 / EX-D24 — replaces
 * the pre-W1 auto-creation on first business action): registration creates
 * no role and no project; the project is created by one explicit request,
 * one project per owner account, one owner per project. Refuses:
 *  - 409 one_project_per_account — an active owned workspace already exists
 *    (application check first, then the migration-0007 partial unique index
 *    makes a race degrade to the same honest 409, never a silent second
 *    project).
 * أ.2.1 (لوحة الإدارة): رفض حساب الإدارة انتقل إلى الحارس الموحد عند
 * مدخل المسار (worker/auth/admin.ts) — هنا منطق المشروع وحده.
 * Idempotence is NOT provided on purpose: a retried creation must surface
 * the existing project (the caller lists memberships), not create another.
 */
export async function createPersonalWorkspace(
  db: Db,
  identityId: string,
  displayName: string,
  now: number,
  randomToken: (byteLength?: number) => string,
): Promise<WorkspaceContext> {
  const existing = await db
    .prepare(
      "SELECT m.workspace_id FROM workspace_member m " +
        "WHERE m.identity_id = ? AND m.role = 'owner' AND m.status = 'active' LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (existing !== null) {
    throw new HttpError(409, "one_project_per_account", {
      reason: "active_owned_workspace_exists",
      workspaceId: String(existing.workspace_id),
    });
  }
  const workspaceId = `ws_${randomToken(16)}`;
  try {
    /* M-09 (أمر حماية البيانات 26/12/2026): الإدراجان معاً في batch واحد —
     * معاملة واحدة، فلا مساحة بلا صاحب إذا فشل الثاني. */
    await db.batch([
      db
        .prepare(
          "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, 1, ?, ?)",
        )
        .bind(workspaceId, displayName, identityId, now, now),
      db
        .prepare(
          "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) " +
            "VALUES (?, ?, 'owner', 'active', ?, ?)",
        )
        .bind(workspaceId, identityId, identityId, now),
    ]);
  } catch (error) {
    /* M-09: تكرار القيد وحده (PostgreSQL 23505 — الفهرس الجزئي 0007 تحت
     * سباق) هو 409 الصادقة؛ أي عطل آخر يظهر كما هو ولا يُدّعى أن للمستخدم
     * مشروعاً. */
    if (String((error as { code?: unknown }).code) === "23505") {
      throw new HttpError(409, "one_project_per_account", {
        reason: "active_owned_workspace_exists",
      });
    }
    throw error;
  }
  return {
    workspaceId,
    displayName,
    role: "owner",
    marketEnabled: true,
    deliveryEnabled: true,
  };
}

/* الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3): حارس
 * سياق مساحة العمل الصريح (EX-D24/AUTHZ-05) حُذف مع السوق القديم —
 * مستهلكه الوحيد كان مسارات /api/market/vendor/* القديمة التي حُذفت في
 * هذه الخطوة؛ كتابات مورد السوق الجديد شخصية خلف بوابة الوحدة
 * moduleGated (أمر الموجة 4)، والسياق الصريح الناجي على أسطح Manage
 * (requireManageOwner أدناه) يثبته اختبار auth.workspace كما كان. */
/* ───────────── Manage Online (EX-D23, contract 18 §10) ───────────── */

export interface ManageOwnerContext {
  workspaceId: string;
  displayName: string;
}

/**
 * THE Manage owner gate (EX-D23 / decision card §3-د / scenarios MO-06+MO-07):
 * the only doorway to connected Manage surfaces. Resolves everything from the
 * database at request time — session identity + workspace membership + the
 * manage capability + the VERIFIED owner-identity link (migration-gate
 * §2-b). Fails closed with honest codes:
 *  - 403 manage_capability_disabled — the operator has not enabled the
 *    capability for the caller's workspace(s) yet (the default posture);
 *  - 403 manage_not_linked — capability enabled but this identity has no
 *    verified link (an UNLINKED identity — even one sharing the owner's exact
 *    email address — is refused: email matching is never consulted, MO-03).
 * The platform-admin flag is deliberately NOT consulted here: an admin is
 * refused exactly like any other non-owner role (contract 18 §10-4).
 *
 * Post-Group 6 W1 (EX-D24 / AUTHZ-05 — explicit active context): when the
 * caller NAMES a workspace (workspaceId), that exact workspace is verified —
 * a mismatched/cross-account context is an honest 403
 * `workspace_forbidden`, never a silent fall-back to the caller's own
 * project. When absent, resolution relies on migration 0007's structural
 * guarantee that an identity holds AT MOST ONE active owner membership, so
 * there is no "first workspace" selection left to get wrong; the connected
 * client always sends its explicit context.
 */
export async function requireManageOwner(
  db: Db,
  identityId: string,
  workspaceId?: string,
): Promise<ManageOwnerContext> {
  const rows = await db
    .prepare(
      "SELECT m.workspace_id, w.display_name, w.manage_enabled, " +
        "(SELECT l.status FROM manage_owner_link l WHERE l.workspace_id = m.workspace_id AND l.identity_id = m.identity_id LIMIT 1) AS own_link " +
        "FROM workspace_member m JOIN workspace w ON w.id = m.workspace_id " +
        "WHERE m.identity_id = ? AND m.status = 'active' AND m.role = 'owner' ORDER BY w.created_at",
    )
    .bind(identityId)
    .all<Record<string, unknown>>();
  const memberships = rows.results;
  if (workspaceId !== undefined) {
    const named = memberships.find(row => String(row.workspace_id) === workspaceId);
    if (named === undefined) {
      const anyMembership = await db
        .prepare("SELECT 1 AS ok FROM workspace_member WHERE identity_id = ? AND status = 'active' LIMIT 1")
        .bind(identityId)
        .first<Record<string, unknown>>();
      if (anyMembership === null) {
        throw new HttpError(403, "workspace_missing", { reason: "no_active_workspace" });
      }
      throw new HttpError(403, "workspace_forbidden", { reason: "not_a_member_of_workspace" });
    }
    if (Number(named.manage_enabled) !== 1) {
      throw new HttpError(403, "manage_capability_disabled", { reason: "manage_not_enabled_for_workspace" });
    }
    if (named.own_link === null || String(named.own_link) !== "linked") {
      throw new HttpError(403, "manage_not_linked", { reason: "no_verified_manage_owner_link" });
    }
    return { workspaceId: String(named.workspace_id), displayName: String(named.display_name) };
  }
  if (memberships.length === 0) {
    // Distinguish an identity with no workspace at all from a member who is
    // simply not the manage owner (supplier/driver/second owner) — both are
    // refused, but each gets its own honest reason.
    const anyMembership = await db
      .prepare("SELECT 1 AS ok FROM workspace_member WHERE identity_id = ? AND status = 'active' LIMIT 1")
      .bind(identityId)
      .first<Record<string, unknown>>();
    if (anyMembership === null) {
      throw new HttpError(403, "workspace_missing", { reason: "no_active_workspace" });
    }
    throw new HttpError(403, "manage_not_linked", { reason: "not_the_manage_owner" });
  }
  const enabled = memberships.filter(row => Number(row.manage_enabled) === 1);
  if (enabled.length === 0) {
    throw new HttpError(403, "manage_capability_disabled", { reason: "manage_not_enabled_for_workspace" });
  }
  for (const row of enabled) {
    if (row.own_link !== null && String(row.own_link) === "linked") {
      return { workspaceId: String(row.workspace_id), displayName: String(row.display_name) };
    }
  }
  throw new HttpError(403, "manage_not_linked", { reason: "no_verified_manage_owner_link" });
}
