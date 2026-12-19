/**
 * Post-Group 6 W1 acceptance (owner final decisions 2026-11-21 / EX-D24 /
 * WS-251/DOC-041) — real workerd over the real PostgreSQL target:
 *  - G06 multi-device sessions: list + server-side revoke-all;
 *  - G01/AUTHZ-05 explicit project creation (one per account, no implicit
 *    creation on business actions, explicit context verified per request);
 *  - G02 admin separation (bootstrap refuses business identities; the admin
 *    account is refused business paths);
 *  - AUTHZ-05 on the manage surfaces (named cross-account context refused).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

describe("G06 — multi-device sessions and server-side revoke-all", () => {
  it("shows both devices, revokes all from one, and the other device is refused", async () => {
    const first = await signInAs(worker, { sub: "sessions-owner", email: "sessions@example.test" });
    const second = await signInAs(worker, { sub: "sessions-owner", email: "sessions@example.test" });

    const listFromFirst = await apiGet(worker, first.cookieHeader, "/api/auth/sessions");
    expect(listFromFirst.status).toBe(200);
    const firstView = (await listFromFirst.json()) as {
      sessions: { id: string; createdAt: number; expiresAt: number; current: boolean }[];
    };
    expect(firstView.sessions).toHaveLength(2);
    expect(firstView.sessions.filter(s => s.current)).toHaveLength(1);

    const signOutAll = await apiPost(worker, first.cookieHeader, "/api/auth/signout-all", {});
    expect(signOutAll.status).toBe(200);
    const receipt = (await signOutAll.json()) as { ok: boolean; revoked: number };
    expect(receipt.revoked).toBe(2);

    // The OTHER device is refused with its (now revoked) token — and the
    // revoked token of the acting device can never authenticate again.
    const refusedSecond = await apiGet(worker, second.cookieHeader, "/api/auth/session");
    expect(((await refusedSecond.json()) as { authenticated: boolean }).authenticated).toBe(false);
    const refusedFirst = await apiGet(worker, first.cookieHeader, "/api/auth/session");
    expect(((await refusedFirst.json()) as { authenticated: boolean }).authenticated).toBe(false);
    const sessionsAfter = await apiGet(worker, first.cookieHeader, "/api/auth/sessions");
    expect(sessionsAfter.status).toBe(401);
  });

  it("refuses the session list for guests (401) and never returns tokens", async () => {
    const guest = await apiGet(worker, null, "/api/auth/sessions");
    expect(guest.status).toBe(401);
  });
});

describe("G01/AUTHZ-05 — explicit project creation and explicit context", () => {
  it("creates the single project explicitly and refuses a second one", async () => {
    const owner = await signInAs(worker, { sub: "project-owner", email: "project@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروعي الأول");

    const session = (await (await apiGet(worker, owner.cookieHeader, "/api/auth/session")).json()) as {
      workspaces: { id: string; role: string }[];
    };
    expect(session.workspaces).toHaveLength(1);
    expect(session.workspaces[0]!.id).toBe(workspaceId);
    expect(session.workspaces[0]!.role).toBe("owner");

    const second = await apiPost(worker, owner.cookieHeader, "/api/workspaces", {
      displayName: "مشروع ثانٍ",
    });
    expect(second.status).toBe(409);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe("one_project_per_account");
  });

  it("refuses guest project creation (401)", async () => {
    const guest = await apiPost(worker, null, "/api/workspaces", { displayName: "زائر" });
    expect(guest.status).toBe(401);
  });

  it("structurally refuses a second active owner membership at the database level (migration 0007)", async () => {
    const owner = await signInAs(worker, { sub: "db-constraint-owner", email: "dbconstraint@example.test" });
    await createWorkspace(worker, owner.cookieHeader, "المشروع الوحيد");
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dbconstraint@example.test")
      .first<{ id: string }>();
    const otherWorkspace = "ws_constraint_other";
    await db
      .prepare(
        "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, 1, 1, 1)",
      )
      .bind(otherWorkspace, "مساحة أخرى", identity!.id)
      .run();
    await expect(
      db
        .prepare(
          "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) VALUES (?, ?, 'owner', 'active', ?, 1)",
        )
        .bind(otherWorkspace, identity!.id, identity!.id)
        .run(),
    ).rejects.toThrow();
  });

  /* الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3): حالتا
   * السوق القديم هنا (سياق مساحة العمل عند حفظ ملف المورد، والتفعيل
   * التلقائي عند اكتمال ملف supplier_profile) غادرتا مع السوق القديم
   * ومساراته؛ قاعدة السياق الصريح (W1/AUTHZ-05) نفسها تعيش أدناه على
   * أسطح Manage الناجية (requireManageOwner بالسياق المُسمّى) كما وثّق
   * M6.5، وكتابات مورد السوق الجديد شخصية خلف بوابة الوحدة (أمر الموجة
   * 4) لا تنظر مساحة عمل أصلاً. */
});

describe("G02 — admin separation (server-granted, no business roles)", () => {
  it("refuses the admin bootstrap for an identity that already owns a project, then grants the clean separate account", async () => {
    const adminWorker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: "admin@example.test" } });
    try {
      // (1) The clean account signs in first — no business role — and is
      // granted the (first) admin membership server-side.
      const clean = await signInAs(adminWorker, { sub: "admin-clean", email: "admin@example.test" });
      const cleanSession = (await (
        await apiGet(adminWorker, clean.cookieHeader, "/api/auth/session")
      ).json()) as { isAdmin: boolean };
      expect(cleanSession.isAdmin).toBe(true);

      // (2) A DIFFERENT identity (same configured email, other Google
      // account) signs in while an admin exists: no bootstrap, so it can
      // create its project — it is a business identity now.
      const business = await signInAs(adminWorker, { sub: "admin-business", email: "admin@example.test" });
      const businessWorkspace = await apiPost(adminWorker, business.cookieHeader, "/api/workspaces", {
        displayName: "مشروع صاحب الأعمال",
      });
      expect(businessWorkspace.status).toBe(201);

      // (3) The admin membership is deactivated (operator action) — the
      // bootstrap becomes eligible again, and the business identity signs
      // in with the matching email: the grant MUST be refused.
      const db = await rawDb(adminWorker);
      await db.prepare("UPDATE network_membership SET status = 'inactive' WHERE role = 'admin'").run();
      const businessAgain = await signInAs(adminWorker, {
        sub: "admin-business",
        email: "admin@example.test",
      });
      const refusedSession = (await (
        await apiGet(adminWorker, businessAgain.cookieHeader, "/api/auth/session")
      ).json()) as { isAdmin: boolean };
      expect(refusedSession.isAdmin).toBe(false);

      const refusedAudit = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'signin_bootstrap_admin_refused'",
        )
        .first<{ n: number }>();
      expect(Number(refusedAudit!.n)).toBe(1);

      // (4) The clean separate account signs in again and the grant succeeds
      // (it holds no business role) — the admin is always a dedicated
      // account, never a business identity.
      const cleanAgain = await signInAs(adminWorker, { sub: "admin-clean", email: "admin@example.test" });
      const reGranted = (await (
        await apiGet(adminWorker, cleanAgain.cookieHeader, "/api/auth/session")
      ).json()) as { isAdmin: boolean };
      expect(reGranted.isAdmin).toBe(true);

      // (5) The admin account is refused business paths: project creation is
      // an honest 403 (it holds no business roles by design).
      const refusedWorkspace = await apiPost(adminWorker, cleanAgain.cookieHeader, "/api/workspaces", {
        displayName: "مشروع الإدارة",
      });
      expect(refusedWorkspace.status).toBe(403);
      /* أ.2.1 (لوحة الإدارة — D-008): الحارس الموحد — الرمز الموحد
       * admin_account_no_business مع سطر تدقيق denied. */
      expect(((await refusedWorkspace.json()) as { error: { code: string } }).error.code).toBe(
        "admin_account_no_business",
      );
    } finally {
      await adminWorker.close();
    }
  });
});

describe("AUTHZ-05 — explicit context on the manage surfaces", () => {
  const PROOF = "w1-manage-proof-secret-0123456789abcdef012345";
  let linked: { cookieHeader: string; workspaceId: string };

  async function linkOwner(cookie: string, workspaceId: string): Promise<void> {
    const db = await rawDb(worker);
    await db.prepare("UPDATE workspace SET manage_enabled = 1 WHERE id = ?").bind(workspaceId).run();
    const start = await apiPost(worker, cookie, "/api/manage/link/start", { proofSecret: PROOF });
    expect(start.status).toBe(200);
    const { nonce } = (await start.json()) as { nonce: string };
    const confirm = await apiPost(worker, cookie, "/api/manage/link/confirm", { nonce });
    expect(confirm.status).toBe(200);
  }

  beforeAll(async () => {
    const owner = await signInAs(worker, { sub: "manage-ctx-owner", email: "managectx@example.test" });
    const workspaceId = await createWorkspace(worker, owner.cookieHeader, "مشروع Manage");
    await linkOwner(owner.cookieHeader, workspaceId);
    linked = { cookieHeader: owner.cookieHeader, workspaceId };
  });

  /* M6.5: the v1 manage record routes (families/records reads and the record
   * CAS write) left with the manage_record store; the explicit-context rule
   * (W1/AUTHZ-05) is proven here over the surviving manage read — the guarded
   * mode route. The v2 surfaces carry their own project-scoped context proof
   * (R-24, manage.v2.projectState). */
  it("accepts the caller's own named context", async () => {
    const mode = await apiGet(
      worker,
      linked.cookieHeader,
      `/api/manage/mode?workspaceId=${encodeURIComponent(linked.workspaceId)}`,
    );
    expect(mode.status).toBe(200);
  });

  it("refuses a named context the caller does not own (cross-account)", async () => {
    const foreign = await apiGet(worker, linked.cookieHeader, "/api/manage/mode?workspaceId=ws_someone_else");
    expect(foreign.status).toBe(403);
    expect(((await foreign.json()) as { error: { code: string } }).error.code).toBe("workspace_forbidden");
  });
});
