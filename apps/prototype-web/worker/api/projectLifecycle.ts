/**
 * Project export-before-deletion lifecycle (owner supplement §10.1-3,
 * 2026-11-22 — WS-251/DOC-041): the owner-confirmed flow for a project's
 * data end-of-life.
 *
 * The order is EXPLICIT and enforced: EXPORT FIRST (only data the owner owns
 * or may access — settings, financial records, bookings, file metadata),
 * then — after the export is recorded and the user EXPLICITLY confirms — the
 * deletion of the PRIVATE project data and the unshared drafts. The
 * completed shared counterparty records stay exactly as they are with the
 * owner masked «مستخدم سابق» on the counterparty's view (the tombstone
 * drives the mask — the same honest pattern the removed-driver lifecycle
 * uses), plus the minimal audit/security records. An ONGOING booking blocks
 * the deletion honestly (the same protection the owner set for role
 * removal: never auto-cancel; finish or resolve first).
 *
 * Boundaries: NO live user data is ever deleted by Z AI — this endpoint is
 * exercised ONLY on synthetic fixtures in disposable local tests. Backups
 * follow the existing declared retention policy (repository-declared only;
 * no live backup job is configured or run here). Every state change commits
 * atomically with its audit row (§10.3-10).
 */
import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { newId, type Db } from "../db/db.ts";
import { rawSqlOf } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { deleteManageProject, exportManageProject } from "../application/manage/exportDelete.js";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** The MANAGE branch (M2.12 — §14.6/SRV-07): the same lifecycle endpoints
 * serve a Manage v2 project when the path id is the caller's own `project`
 * row (R-24: owner-scoped, one project per app account). Returns the id
 * when the branch applies, null when the v1 workspace path must run.
 * The UUID shape gate comes FIRST: v1 workspace ids are prefixed tokens
 * (`ws_…`), and a non-UUID against `project.id` (UUID) is a PostgreSQL
 * syntax error, not an empty result — the v1 path must never see it. */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function manageProjectIdOf(ctx: RouteContext, auth: AuthenticatedContext): Promise<string | null> {
  const pathId = ctx.params.id ?? "";
  if (!UUID_SHAPE.test(pathId)) {
    return null;
  }
  const sql = rawSqlOf(ctx.env);
  const rows =
    await sql`SELECT id FROM project WHERE id = ${pathId} AND owner_account_id = ${auth.identityId}`;
  return rows.length === 0 ? null : String(rows[0]!.id);
}

export const PROJECT_EXPORT_FORMAT = "micro-project-export";
export const PROJECT_EXPORT_VERSION = 1;

/** The explicit confirmation token the deletion requires (no accidental
 * confirmations — the user types the word the UI shows). */
export const PROJECT_DELETE_CONFIRM_TOKEN = "حذف";

interface WorkspaceRow {
  id: string;
  display_name: string;
  market_enabled: number;
  delivery_enabled: number;
  created_at: number;
  deleted_at: number | null;
}

/** The account-owner gate for the project lifecycle: the caller must hold
 * the ACTIVE owner membership of the named workspace. Fails closed with the
 * honest codes (a stranger or a non-owner gets 403/404 — never data). */
async function requireProjectOwner(ctx: RouteContext, auth: AuthenticatedContext): Promise<WorkspaceRow> {
  const workspaceId = ctx.params.id!;
  const row = await db(ctx)
    .prepare(
      "SELECT w.id, w.display_name, w.market_enabled, w.delivery_enabled, w.created_at, w.deleted_at " +
        "FROM workspace w JOIN workspace_member m ON m.workspace_id = w.id " +
        "WHERE w.id = ? AND m.identity_id = ? AND m.role = 'owner' AND m.status = 'active' LIMIT 1",
    )
    .bind(workspaceId, auth.identityId)
    .first<WorkspaceRow>();
  if (row === null) {
    throw new HttpError(404, "not_found", { reason: "project_not_found" });
  }
  return row;
}

/**
 * GET /api/account/projects/:id/export — build and record the export bundle
 * (ONLY the data the owner owns or may access): the workspace settings, the
 * owner's delivery bookings in this workspace, and the file metadata he
 * owns. The export row + its audit commit atomically; the response carries
 * the bundle with its record count and content digest.
 *
 * Phase 6 (M6.5 — owner decision 3/D-8): the connected financial records
 * (manage_record families) left with the v1 store — a Manage v2 project is
 * served by the MANAGE branch above (the v2 envelope), and a workspace
 * export now carries exactly the workspace-owned data that still exists.
 */
export async function exportProject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  // The MANAGE branch (M2.12): a Manage v2 project exports the v2 envelope
  // under a locked read — every §3 table's rows with a data-only digest.
  const manageProjectId = await manageProjectIdOf(ctx, auth);
  if (manageProjectId !== null) {
    const sql = rawSqlOf(ctx.env);
    try {
      const { envelope } = await exportManageProject(sql, manageProjectId);
      return jsonResponse({
        format: envelope.format,
        version: envelope.version,
        exportedAt: envelope.exportedAt,
        digest: envelope.digest,
        counts: {
          boxes: envelope.boxes.length,
          products: envelope.products.length,
          sales: envelope.sales.length,
          balanceLines: envelope.balanceLines.length,
          operations: envelope.operations.length,
          entries: envelope.entries.length,
          postings: envelope.postings.length,
          /* M-30: عائلتا مواعيد الدفع داخل العد الصادق للرد. */
          paymentSchedules: envelope.paymentSchedules.length,
          paymentOccurrences: envelope.paymentOccurrences.length,
        },
        data: {
          project: envelope.project,
          boxes: envelope.boxes,
          products: envelope.products,
          productComponents: envelope.productComponents,
          sales: envelope.sales,
          saleLines: envelope.saleLines,
          balanceLines: envelope.balanceLines,
          operations: envelope.operations,
          entries: envelope.entries,
          postings: envelope.postings,
          absences: envelope.absences,
          reconciliations: envelope.reconciliations,
          reconciliationBoxes: envelope.reconciliationBoxes,
          idempotency: envelope.idempotency,
          /* M-30: جدولا مواعيد الدفع (0040) داخل مادة النقل — بدونهما
           * يرفض الاستيراد المظروف كمعطوب (الهضم يمر على العائلات كلها). */
          paymentSchedules: envelope.paymentSchedules,
          paymentOccurrences: envelope.paymentOccurrences,
          /* أمر «المكونات المحفوظة» (31/12/2026): عائلة الجدول الجديد داخل
           * مادة النقل — رحلة التصدير والاستيراد الكاملة تمر عليها. */
          savedComponents: envelope.savedComponents,
          /* أمر «اسأل مايكرو» (31/12/2026): عائلة ذاكرة المساعد (0060) داخل
           * مادة النقل كذلك — نسخة الملف 5. */
          askMemory: envelope.askMemory,
        },
      });
    } catch (error) {
      // Only the honest not-found race maps to 404 — a real failure must
      // surface as itself, never masked (and never leaked as raw text).
      if (/not_found/.test(String(error))) {
        throw new HttpError(404, "not_found", { reason: "project_not_found" });
      }
      throw error;
    }
  }
  const workspace = await requireProjectOwner(ctx, auth);
  if (workspace.deleted_at !== null) {
    throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
  }
  const now = nowMs();
  /* The owner's bookings (his own data — every delivery booking he created
   * across his v2 projects). ديليفري v2 — الجزء 4ب (08/12/2026): الدفتر
   * الحي يقيّد بالطالب/مشروعه (كان workspace_id على delivery_request v1
   * المسقطة)؛ نفس حزمة بيانات المالك بصيغة v2. */
  const bookings = await db(ctx)
    .prepare(
      "SELECT b.id, b.booking_no, b.status, b.need_type, b.offered_fare_minor, b.agreed_fare_minor, b.cod_amount_minor, b.created_at " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE p.owner_identity_id = ? ORDER BY b.created_at, b.id",
    )
    .bind(auth.identityId)
    .all<Record<string, unknown>>();
  /* The file metadata he owns (the binaries stay in object storage under the
   * declared retention policy — the export carries the references). */
  const files = await db(ctx)
    .prepare(
      "SELECT id, r2_key, purpose, content_type, size_bytes, status, created_at FROM media_object " +
        "WHERE owner_identity_id = ? ORDER BY created_at, id",
    )
    .bind(auth.identityId)
    .all<Record<string, unknown>>();
  const recordCount = bookings.results.length + files.results.length;
  const digestInput =
    bookings.results.map(b => `${b.id}\u0000${String(b.status)}`).join("\u0001") +
    "\u0002" +
    files.results.map(f => `${f.id}\u0000${f.r2_key}`).join("\u0001");
  /* A stable, dependency-free digest (FNV-1a 64-bit over the canonical
   * ordering — deterministic across runs for identical content). */
  let hash1 = 0x811c9dc5;
  let hash2 = 0x01000193;
  for (let i = 0; i < digestInput.length; i += 1) {
    const code = digestInput.charCodeAt(i);
    hash1 = Math.imul(hash1 ^ code, 0x01000193) >>> 0;
    hash2 = Math.imul(hash2 ^ ((code + i) & 0xff), 0x85ebca6b) >>> 0;
  }
  const digest = `${hash1.toString(16)}${hash2.toString(16)}`;
  const exportId = newId("exp", randomToken);
  /* Atomic (§10.3-10): the export row + its audit commit together. */
  const results = await db(ctx).batch([
    db(ctx)
      .prepare(
        "INSERT INTO project_export (id, workspace_id, requested_by, requested_at, record_count, digest) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(exportId, workspace.id, auth.identityId, now, recordCount, digest),
    db(ctx)
      .prepare(
        "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
          "SELECT ?, 'project_exported', 'workspace', ?, 'success', ?, ? " +
          "WHERE EXISTS (SELECT 1 FROM project_export WHERE id = ?)",
      )
      .bind(auth.identityId, workspace.id, now, JSON.stringify({ recordCount, digest }), exportId),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new HttpError(500, "internal", { reason: "export_evidence_missing" });
  }
  return jsonResponse(
    {
      export: {
        id: exportId,
        format: PROJECT_EXPORT_FORMAT,
        version: PROJECT_EXPORT_VERSION,
        exportedAt: now,
        recordCount,
        digest,
      },
      workspace: {
        displayName: workspace.display_name,
        settings: {
          marketEnabled: Number(workspace.market_enabled) === 1,
          deliveryEnabled: Number(workspace.delivery_enabled) === 1,
          createdAt: Number(workspace.created_at),
        },
      },
      deliveries: bookings.results.map(row => ({
        id: String(row.id),
        bookingNo: Number(row.booking_no),
        status: String(row.status),
        needType: String(row.need_type),
        offeredFareMinor: row.offered_fare_minor === null ? null : String(row.offered_fare_minor),
        agreedFareMinor: row.agreed_fare_minor === null ? null : String(row.agreed_fare_minor),
        codAmountMinor: row.cod_amount_minor === null ? null : String(row.cod_amount_minor),
        createdAt: Number(row.created_at),
      })),
      files: files.results.map(row => ({
        id: String(row.id),
        key: String(row.r2_key),
        purpose: String(row.purpose),
        contentType: String(row.content_type),
        sizeBytes: Number(row.size_bytes),
        status: String(row.status),
        createdAt: Number(row.created_at),
      })),
      /* الحذف يتبع التصدير — والنسخ الاحتياطية تتبع سياسة الاحتفاظ
       * المعلنة في المستودع (لا مهمة نسخ حية هنا). */
      retentionNote:
        "هذا التصدير بياناتك أنت. حذف المشروع لا يبدأ إلا بعد تأكيدك الصريح، والسجلات المشتركة المكتملة تبقى للطرف الآخر باسم «مستخدم سابق»، والنسخ الاحتياطية تتبع سياسة الاحتفاظ المعلنة.",
    },
    201,
  );
}

/**
 * POST /api/account/projects/:id/delete — the explicit, export-first
 * deletion. Requires: a prior recorded export of THIS workspace, the exact
 * confirmation token, and NO ongoing booking (an honest 409 with the Arabic
 * reason — the deletion never auto-cancels anything). Deletes the PRIVATE
 * project data (the connected financial records, the unshared drafts) and
 * the membership; retains the completed shared counterparty records (the
 * tombstone masks the owner «مستخدم سابق» on the counterparty's view) and
 * the minimal audit/security records. Everything commits atomically.
 */
export async function deleteProject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  // The MANAGE branch (M2.12 — §14.6): the ONLY path allowed to delete
  // ledger rows. Export-first is enforced by the DATA digest: the caller
  // must carry the digest of a CURRENT export and the exact confirmation
  // token; the digest is verified INSIDE the deletion transaction (under the
  // row lock — SRV-07), and the deletion itself is one atomic transaction.
  const manageProjectId = await manageProjectIdOf(ctx, auth);
  if (manageProjectId !== null) {
    const body = (await readJsonBody(ctx.request)) as { confirm?: unknown; exportDigest?: unknown };
    if (body.confirm !== PROJECT_DELETE_CONFIRM_TOKEN) {
      throw new HttpError(400, "bad_request", {
        field: "confirm",
        reason: "confirmation_token_required",
        message: "للتأكيد، اكتب كلمة «حذف».",
      });
    }
    if (typeof body.exportDigest !== "string" || body.exportDigest.length === 0) {
      throw new HttpError(409, "conflict", {
        reason: "export_required",
        message: "نزّل نسخة من بيانات مشروعك أولاً، ثم أكّد الحذف.",
      });
    }
    const sql = rawSqlOf(ctx.env);
    try {
      const result = await deleteManageProject(sql, manageProjectId, {
        expectedDigest: body.exportDigest,
      });
      return jsonResponse({ ok: true, deleted: result.deleted, deletedAt: nowMs() });
    } catch (error) {
      // The closed error list (MNG-LOCAL-05 posture — no raw text out).
      if (/project_already_deleted/.test(String(error))) {
        throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
      }
      if (/export_digest_mismatch/.test(String(error))) {
        throw new HttpError(409, "conflict", {
          reason: "export_required",
          message: "نزّل نسخة من بيانات مشروعك أولاً، ثم أكّد الحذف.",
        });
      }
      throw error;
    }
  }
  const workspace = await requireProjectOwner(ctx, auth);
  if (workspace.deleted_at !== null) {
    throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
  }
  const body = (await readJsonBody(ctx.request)) as { exportId?: unknown; confirm?: unknown };
  const exportId = typeof body.exportId === "string" ? body.exportId : "";
  if (exportId === "") throw new HttpError(400, "bad_request", { field: "exportId" });
  if (body.confirm !== PROJECT_DELETE_CONFIRM_TOKEN) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_token_required",
      message: "للتأكيد، اكتب كلمة «حذف».",
    });
  }
  /* Export FIRST: a recorded export of this workspace must exist (the
   * deletion's evidence trail — never a deletion without an export). */
  const exportRow = await db(ctx)
    .prepare("SELECT id, requested_at, record_count FROM project_export WHERE id = ? AND workspace_id = ?")
    .bind(exportId, workspace.id)
    .first<Record<string, unknown>>();
  if (exportRow === null) {
    throw new HttpError(409, "conflict", {
      reason: "export_required",
      message: "نزّل نسخة من بيانات مشروعك أولاً، ثم أكّد الحذف.",
    });
  }
  /* An ONGOING booking blocks the deletion honestly (the owner's own
   * protection: never auto-cancel; finish or resolve first).
   * ديليفري v2 — الجزء 4ب (08/12/2026): دفتر v2 يقيّد بالمشروع
   * (network_project للهوية نفسها — كان workspace_id على delivery_request
   * v1 المسقطة)؛ حماية الحجز الجاري نفسها بمعيار الحالات الجارية. */
  const ongoing = await db(ctx)
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE p.owner_identity_id = ? AND b.status IN ('awaiting_driver','awaiting_price_approval','confirmed')",
    )
    .bind(auth.identityId)
    .first<{ n: number }>();
  if (Number(ongoing?.n ?? 0) > 0) {
    throw new HttpError(409, "conflict", {
      reason: "ongoing_booking_blocks_deletion",
      message: "لا يمكن حذف المشروع الآن، لأن لديك حجزاً جارياً. أكمله أو ألغِه أولاً.",
    });
  }
  const now = nowMs();
  /* The deletion itself — ONE atomic transaction (§10.3-10): the tombstone
   * + the private-data deletions + the membership removal + the audit row.
   * The completed shared records (deliveries, statements, events,
   * notifications, audit history, the export evidence) are NOT touched —
   * they stay for the counterparties with the mask.
   *
   * ديليفري v2 — الجزء 4ب (08/12/2026): دفتر v2 بلا مسودات خادمية
   * (مسودة الحجز عميلية حتى الإرسال — bookingDraft) فلا صفوف مسودة
   * خاصة تُحذف هنا؛ حجوزات v2 المتبقية سجلات مشتركة محفوظة أبدًا
   * للسائق (D-003) بقناع «مستخدم سابق» على وجهه (bookingViews — بعد
   * حذف مساحات عمل مالكها لا يبقى له مساحة نشطة). */
  const results = await db(ctx).batch([
    db(ctx)
      .prepare("UPDATE workspace SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL")
      .bind(now, auth.identityId, workspace.id),
    db(ctx).prepare("DELETE FROM workspace_member WHERE workspace_id = ?").bind(workspace.id),
    db(ctx)
      .prepare(
        "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
          "SELECT ?, 'project_deleted', 'workspace', ?, 'success', ?, ? " +
          "WHERE EXISTS (SELECT 1 FROM workspace WHERE id = ? AND deleted_at IS NOT NULL)",
      )
      .bind(
        auth.identityId,
        workspace.id,
        now,
        JSON.stringify({ exportId, reason: "owner_confirmed_export_first" }),
        workspace.id,
      ),
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
    throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
  }
  if (Number(results[2]?.meta?.changes ?? 0) !== 1) {
    throw new HttpError(500, "internal", { reason: "deletion_evidence_missing" });
  }
  /* The honest report: what was deleted, what was retained and why. */
  const retainedShared = await db(ctx)
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "WHERE p.owner_identity_id = ?",
    )
    .bind(auth.identityId)
    .first<{ n: number }>();
  /* 4ج (08/12/2026 — حذف الحساب): صدق مطالبة القناع في الرد — «مستخدم
   * سابق» يقع فعلاً على وجه الطرف الآخر فقط حين لا يبقى للمالك أي مساحة
   * عمل أو مشروع موحد نشط مع قبر واحد على الأقل (نفس قاعدة bookingViews
   * منذ 4ج). مالك يملك مشروعاً موحداً نشطاً وحذف مساحة قديمة يبقى
   * مستخدماً نشطاً فلا يُدّعى قناع لا يقع. */
  const ownerState = await db(ctx)
    .prepare(
      "SELECT " +
        "(SELECT COUNT(*) FROM workspace WHERE created_by_identity_id = ? AND deleted_at IS NULL) + " +
        "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL) AS active_n, " +
        "(SELECT COUNT(*) FROM workspace WHERE created_by_identity_id = ? AND deleted_at IS NOT NULL) + " +
        "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NOT NULL) AS deleted_n",
    )
    .bind(auth.identityId, auth.identityId, auth.identityId, auth.identityId)
    .first<{ active_n: number; deleted_n: number }>();
  const ownerMaskedAs =
    ownerState !== null && Number(ownerState.active_n) === 0 && Number(ownerState.deleted_n) > 0
      ? "مستخدم سابق"
      : null;
  return jsonResponse({
    ok: true,
    deleted: {
      workspaceId: workspace.id,
      /* 4ب: بلا مسودات خادمية في v2 — صفر دوماً (كان يحذف صفوف v1). */
      unsharedDrafts: 0,
      membership: Number(results[1]?.meta?.changes ?? 0),
    },
    retained: {
      sharedCounterpartyRecords: Number(retainedShared?.n ?? 0),
      ownerMaskedAs,
      auditHistory: true,
      exportEvidence: exportId,
      backups: "النسخ الاحتياطية تتبع سياسة الاحتفاظ المعلنة في المستودع",
    },
    deletedAt: now,
  });
}
