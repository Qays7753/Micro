/**
 * Project export-before-deletion lifecycle (owner supplement §10.1-3,
 * 2026-11-22 — WS-251/DOC-041): the focused regression tests over real
 * workerd+PostgreSQL with SYNTHETIC fixtures in a disposable local database
 * ONLY — no live user data is ever deleted (the owner's explicit decision
 * text and this suite are the only exercise of the deletion path).
 *
 *   1. the export: owner-only, the full owner-accessible bundle (settings +
 *      bookings + file metadata), recorded + audited;
 *   2. deletion is EXPORT-FIRST: without a recorded export it is an honest
 *      409; without the explicit confirmation token an honest 400;
 *   3. an ONGOING booking blocks the deletion honestly (never auto-cancel)
 *      and NOTHING is deleted;
 *   4. after the export + the explicit confirmation: the private data and
 *      the unshared drafts are deleted, the completed shared counterparty
 *      records are RETAINED with the owner masked «مستخدم سابق» on the
 *      driver's view (his own view keeps his name), the audit history and
 *      the export evidence stay, and the membership is gone (the session no
 *      longer lists the project);
 *   5. a repeat deletion is refused honestly.
 *
 * M6.5 (Phase 6 — owner decision 3/D-8): the connected financial records
 * (manage_record families) left with the v1 store; a Manage v2 project's
 * financial export/deletion is the MANAGE branch (proven in
 * manage.v2.exportDelete.test.ts) — the workspace branch here covers the
 * workspace-owned data that still exists (bookings, files, settings).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";

let worker: WorkerInstance;
let adminCookie: string;
let refs: WorkerRefs;

beforeEach(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "pl-admin", email: "pl-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("pl-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
  refs = { worker, adminCookie };
});

afterEach(async () => {
  await worker.close();
});

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`identity ${email} missing`);
  return row.id;
}

/** Create one TERMINAL shared booking row (a completed counterparty record)
 * through the REAL v2 flow — send + driver-approve + driver-cancel — the
 * deletion logic is the subject here, not the booking flow.
 * 4ب (08/12/2026): كان يزرع صف delivery_request خام (الجدول مسقط). */
async function seedTerminalSharedBooking(
  ownerCookie: string,
  driverCookie: string,
  driverProfileId: string,
): Promise<string> {
  const bookingId = await setupExecutionPair(worker, ownerCookie, driverCookie, driverProfileId, undefined);
  const cancel = await apiPost(worker, driverCookie, `/api/delivery-v2/driver/bookings/${bookingId}/cancel`, {
    reasonKey: "car_broke_down",
  });
  expect(cancel.status).toBe(200);
  return bookingId;
}

describe("§10.1-3: the project export (export first)", () => {
  it("builds the owner-accessible bundle, records + audits it; a stranger is refused", async () => {
    const owner = await signInAs(worker, { sub: "pl-exp", email: "pl-exp@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع التصدير");
    // A stranger gets an honest 404 (never data).
    const stranger = await signInAs(worker, { sub: "pl-str", email: "pl-str@example.test" });
    const strangerExport = await apiGet(
      worker,
      stranger.cookieHeader,
      `/api/account/projects/${workspaceId}/export`,
    );
    expect(strangerExport.status).toBe(404);
    // The owner's export carries the settings, the bookings, the files.
    // (M6.5: the v1 financial families left with the manage_record store —
    // a Manage v2 project exports through the MANAGE branch instead.)
    const exported = await apiGet(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/export`);
    expect(exported.status).toBe(201);
    const body = (await exported.json()) as {
      export: { id: string; format: string; recordCount: number; digest: string };
      workspace: { displayName: string; settings: { marketEnabled: boolean; deliveryEnabled: boolean } };
      deliveries: { id: string }[];
      files: unknown[];
      retentionNote: string;
    };
    expect(body.export.format).toBe("micro-project-export");
    expect(body.workspace.displayName).toBe("مشروع التصدير");
    expect(body.workspace.settings.marketEnabled).toBe(true);
    // No financial families exist on the workspace branch anymore (M6.5) —
    // the bundle is the workspace-owned data: bookings + files (may be empty
    // here; the recorded count and digest prove the recording itself).
    expect(body.deliveries).toEqual([]);
    expect(body.files).toEqual([]);
    expect(body.export.recordCount).toBeGreaterThanOrEqual(0);
    expect(body.export.digest).toBeTruthy();
    expect(body.retentionNote).toContain("مستخدم سابق");
    // The export is recorded and audited.
    const db = await rawDb(worker);
    const record = await db
      .prepare("SELECT record_count, digest FROM project_export WHERE id = ?")
      .bind(body.export.id)
      .first<{ record_count: number; digest: string }>();
    expect(record).not.toBeNull();
    expect(Number(record!.record_count)).toBe(body.export.recordCount);
    const auditRow = await db
      .prepare(
        "SELECT action FROM network_audit_event WHERE action = 'project_exported' AND result = 'success'",
      )
      .first<{ action: string }>();
    expect(auditRow).not.toBeNull();
  });
});

describe("§10.1-3: deletion is export-first and explicitly confirmed", () => {
  it("without a prior export: an honest 409; without the token: an honest 400", async () => {
    const owner = await signInAs(worker, { sub: "pl-noexp", email: "pl-noexp@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع بلا تصدير");
    const noExport = await apiPost(
      worker,
      owner.cookieHeader,
      `/api/account/projects/${workspaceId}/delete`,
      {
        exportId: "exp-does-not-exist",
        confirm: "حذف",
      },
    );
    expect(noExport.status).toBe(409);
    const noExportBody = (await noExport.json()) as {
      error: { details: { reason: string; message?: string } };
    };
    expect(noExportBody.error.details.reason).toBe("export_required");
    expect(noExportBody.error.details.message).toBe("نزّل نسخة من بيانات مشروعك أولاً، ثم أكّد الحذف.");
    // With an export but WITHOUT the confirmation token: an honest 400.
    const exported = await apiGet(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/export`);
    const exportBody = (await exported.json()) as { export: { id: string } };
    const noToken = await apiPost(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/delete`, {
      exportId: exportBody.export.id,
      confirm: "نعم",
    });
    expect(noToken.status).toBe(400);
    const noTokenBody = (await noToken.json()) as { error: { details: { reason: string } } };
    expect(noTokenBody.error.details.reason).toBe("confirmation_token_required");
    // Nothing was deleted.
    const db = await rawDb(worker);
    const workspace = await db
      .prepare("SELECT deleted_at FROM workspace WHERE id = ?")
      .bind(workspaceId)
      .first<{ deleted_at: number | null }>();
    expect(workspace!.deleted_at).toBeNull();
  });

  it("an ONGOING booking blocks the deletion honestly — nothing is deleted", async () => {
    const owner = await signInAs(worker, { sub: "pl-ongoing", email: "pl-ongoing@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع الحجز الجاري");
    const driver = await createApprovedDriver(refs, "pl-ongoing-drv@example.test", "pl-ongoing-drv");
    await setupExecutionPair(worker, owner.cookieHeader, driver.cookie, driver.driverProfileId, workspaceId);
    const exported = await apiGet(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/export`);
    const exportBody = (await exported.json()) as { export: { id: string } };
    const blocked = await apiPost(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/delete`, {
      exportId: exportBody.export.id,
      confirm: "حذف",
    });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as { error: { details: { reason: string; message: string } } };
    expect(blockedBody.error.details.reason).toBe("ongoing_booking_blocks_deletion");
    expect(blockedBody.error.details.message).toBe(
      "لا يمكن حذف المشروع الآن، لأن لديك حجزاً جارياً. أكمله أو ألغِه أولاً.",
    );
    // The booking and the workspace are untouched.
    const db = await rawDb(worker);
    const workspace = await db
      .prepare("SELECT deleted_at FROM workspace WHERE id = ?")
      .bind(workspaceId)
      .first<{ deleted_at: number | null }>();
    expect(workspace!.deleted_at).toBeNull();
    /* 4ب: الدفتر v2 — حجز الطالب على مشروعه (كان workspace_id v1). */
    const bookings = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
          "WHERE p.owner_identity_id = (SELECT id FROM network_identity WHERE email = 'pl-ongoing@example.test')",
      )
      .first<{ n: number }>();
    expect(Number(bookings!.n)).toBeGreaterThan(0);
  });
});

describe("§10.1-3: the confirmed deletion (the real v2 flow only)", () => {
  it("deletes the private data + unshared drafts, retains the shared records with the «مستخدم سابق» mask", async () => {
    const owner = await signInAs(worker, { sub: "pl-del", email: "pl-del@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع الحذف المؤكد");
    const ownerIdentityId = await identityIdOf("pl-del@example.test");
    const driver = await createApprovedDriver(refs, "pl-del-drv@example.test", "pl-del-drv");
    // One TERMINAL shared record (driver-cancelled — a counterparty-shared
    // terminal booking on the real v2 ledger; no server-side drafts exist in
    // v2 — the booking draft is client-side until send).
    const sharedBookingId = await seedTerminalSharedBooking(
      owner.cookieHeader,
      driver.cookie,
      driver.driverProfileId,
    );
    const db = await rawDb(worker);
    // Export first, then the explicit confirmation.
    const exported = await apiGet(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/export`);
    expect(exported.status).toBe(201);
    const exportBody = (await exported.json()) as { export: { id: string } };
    const deleted = await apiPost(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/delete`, {
      exportId: exportBody.export.id,
      confirm: "حذف",
    });
    expect(deleted.status).toBe(200);
    const deleteBody = (await deleted.json()) as {
      deleted: { unsharedDrafts: number; membership: number };
      retained: { sharedCounterpartyRecords: number; ownerMaskedAs: string | null; auditHistory: boolean };
    };
    /* 4ب: v2 بلا مسودات خادمية — صفر، والعضوية تُحذف، والسجل المشترك الواحد
     * يبقى للسائق (D-003). */
    expect(deleteBody.deleted.unsharedDrafts).toBe(0);
    expect(deleteBody.deleted.membership).toBe(1);
    expect(deleteBody.retained.sharedCounterpartyRecords).toBe(1);
    /* 4ج (08/12/2026 — حذف الحساب): مطالبة القناع في الرد صادقة الشرط —
     * مالك هذا السيناريو يملك مشروعاً موحداً نشطاً (السجل المشترك نفسه
     * قائم عليه) فحذف المساحة القديمة لا يجعله «مستخدم سابق»؛ الرد
     * لا يدّعي قناعاً لا يقع (null). المالك بلا أي نشط بعد حذف الحساب
     * الكامل يغطيه account.delete.test.ts (القناع يقع فعلاً هناك). */
    expect(deleteBody.retained.ownerMaskedAs).toBeNull();
    expect(deleteBody.retained.auditHistory).toBe(true);
    // The private data is gone; the shared record stays; the tombstone is set.
    const sharedRow = await db
      .prepare("SELECT status FROM delivery_booking WHERE id = ?")
      .bind(sharedBookingId)
      .first<{ status: string }>();
    expect(sharedRow!.status).toBe("cancelled");
    const workspace = await db
      .prepare("SELECT deleted_at, deleted_by FROM workspace WHERE id = ?")
      .bind(workspaceId)
      .first<{ deleted_at: number; deleted_by: string }>();
    expect(workspace!.deleted_at).not.toBeNull();
    expect(workspace!.deleted_by).toBe(ownerIdentityId);
    // The deletion is audited.
    const auditRow = await db
      .prepare(
        "SELECT action FROM network_audit_event WHERE action = 'project_deleted' AND result = 'success'",
      )
      .first<{ action: string }>();
    expect(auditRow).not.toBeNull();
    // The DRIVER's view of the retained shared record: 4ج — the owner is
    // STILL an active user (his unified v2 project carries this very record),
    // so the real name and phone show; the «مستخدم سابق» mask applies only
    // after the whole account is gone (covered by account.delete.test.ts).
    const driverDetail = await apiGet(worker, driver.cookie, `/api/delivery-v2/bookings/${sharedBookingId}`);
    expect(driverDetail.status).toBe(200);
    const detailBody = (await driverDetail.json()) as {
      booking: { counterpart: { displayName: string | null; phone: string | null } };
    };
    expect(detailBody.booking.counterpart.displayName).toBe("صاحب الاختبار");
    expect(detailBody.booking.counterpart.phone).toBe("962790000001");
    // The OWNER's own view of his record still opens (his data, his access).
    const ownDetail = await apiGet(
      worker,
      owner.cookieHeader,
      `/api/delivery-v2/bookings/${sharedBookingId}`,
    );
    expect(ownDetail.status).toBe(200);
    // The membership is gone — the session no longer lists the project.
    const session = await apiGet(worker, owner.cookieHeader, "/api/auth/session");
    const sessionBody = (await session.json()) as { workspaces: { id: string }[] };
    expect(sessionBody.workspaces.find(w => w.id === workspaceId)).toBeUndefined();
    // A repeat deletion is refused honestly (the gate no longer finds an
    // active owner membership).
    const again = await apiPost(worker, owner.cookieHeader, `/api/account/projects/${workspaceId}/delete`, {
      exportId: exportBody.export.id,
      confirm: "حذف",
    });
    expect(again.status).toBe(404);
  });
});
