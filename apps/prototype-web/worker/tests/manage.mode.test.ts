/**
 * Manage Online guarded mode acceptance (EX-D23, wave M6) — the online-only
 * cutover flag is DEFAULT OFF, has NO API to flip it (the operator's direct
 * database action after the owner's final gate), and reads honestly behind
 * the gate. The client guard (app/manageOnlineGuard) proves the honest
 * offline-write refusal when the mode is on and full pass-through when off.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
const PROOF = "manage-mode-proof-0123456789abcdef0123456789abcdef";

interface Linked {
  cookieHeader: string;
  workspaceId: string;
}

async function seedLinkedOwner(worker: WorkerInstance, email: string, workspaceId: string): Promise<Linked> {
  const cookieHeader = (await signInAs(worker, { sub: `sub-${workspaceId}`, email })).cookieHeader;
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, 1, 1, 1)",
    )
    .bind(workspaceId, `مساحة ${workspaceId}`, identity!.id)
    .run();
  await db
    .prepare(
      "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) VALUES (?, ?, 'owner', 'active', ?, 1)",
    )
    .bind(workspaceId, identity!.id, identity!.id)
    .run();
  await db.prepare("UPDATE workspace SET manage_enabled = 1 WHERE id = ?").bind(workspaceId).run();
  const start = await apiPost(worker, cookieHeader, "/api/manage/link/start", { proofSecret: PROOF });
  const started = (await start.json()) as { nonce: string };
  await apiPost(worker, cookieHeader, "/api/manage/link/confirm", { nonce: started.nonce });
  return { cookieHeader, workspaceId };
}

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

describe("manage mode (M6): guarded, default-off, operator-only", () => {
  it("rejects unauthenticated callers (401) and unlinked owners (403)", async () => {
    expect((await apiGet(worker, null, "/api/manage/mode")).status).toBe(401);
    const loner = await signInAs(worker, { sub: "sub-m6-loner", email: "m6-loner@example.test" });
    const refused = await apiGet(worker, loner.cookieHeader, "/api/manage/mode");
    expect(refused.status).toBe(403);
  });

  it("reads onlineOnly=false by default — the cutover flag is OFF for every workspace", async () => {
    const linked = await seedLinkedOwner(worker, "m6-default@example.test", "ws_m6_default");
    const mode = await apiGet(worker, linked.cookieHeader, "/api/manage/mode");
    expect(mode.status).toBe(200);
    expect(await mode.json()).toEqual({ workspaceId: "ws_m6_default", onlineOnly: false });
  });

  it("reflects the operator's direct database flip honestly (test-only; no API exists to flip it)", async () => {
    const linked = await seedLinkedOwner(worker, "m6-flip@example.test", "ws_m6_flip");
    const db = await rawDb(worker);
    await db.prepare("UPDATE workspace SET manage_online_only = 1 WHERE id = ?").bind("ws_m6_flip").run();
    const mode = await apiGet(worker, linked.cookieHeader, "/api/manage/mode");
    const body = (await mode.json()) as { onlineOnly: boolean };
    expect(body.onlineOnly).toBe(true);
    await db.prepare("UPDATE workspace SET manage_online_only = 0 WHERE id = ?").bind("ws_m6_flip").run();
    const back = await apiGet(worker, linked.cookieHeader, "/api/manage/mode");
    expect(((await back.json()) as { onlineOnly: boolean }).onlineOnly).toBe(false);
  });

  /* Ported from manage.reads.test.ts (M6.5 — the families/records reads left
   * with the manage_record store): the audited-gate and capability behaviors
   * are properties of the SURVIVING manage read surface, proven here over the
   * mode route — the only manage read that remains. */
  it("refuses and AUDITS an unlinked owner without leaking content (MO-02)", async () => {
    const cookieHeader = (
      await signInAs(worker, { sub: "sub-m6-unlinked", email: "m6-unlinked@example.test" })
    ).cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m6-unlinked@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES ('ws_m6_unlinked', 'مساحة غير مربوطة', ?, 1, 1, 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) VALUES ('ws_m6_unlinked', ?, 'owner', 'active', ?, 1)",
      )
      .bind(identity!.id, identity!.id)
      .run();
    await db.prepare("UPDATE workspace SET manage_enabled = 1 WHERE id = 'ws_m6_unlinked'").run();
    const mode = await apiGet(worker, cookieHeader, "/api/manage/mode");
    expect(mode.status).toBe(403);
    expect(((await mode.json()) as { error: { code: string } }).error.code).toBe("manage_not_linked");
    const audits = await db
      .prepare(
        "SELECT action, result, object_id FROM network_audit_event WHERE action = 'manage.read.mode' AND actor_identity_id = ?",
      )
      .bind(identity!.id)
      .all<{ action: string; result: string; object_id: string | null }>();
    expect(audits.results.length).toBe(1);
    expect(audits.results[0]!.result).toBe("denied");
    expect(audits.results[0]!.object_id).toBeNull();
  });

  it("refuses an owner while the capability is disabled (MO-08)", async () => {
    const cookieHeader = (
      await signInAs(worker, { sub: "sub-m6-disabled", email: "m6-disabled@example.test" })
    ).cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m6-disabled@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES ('ws_m6_disabled', 'مساحة معطلة', ?, 1, 1, 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) VALUES ('ws_m6_disabled', ?, 'owner', 'active', ?, 1)",
      )
      .bind(identity!.id, identity!.id)
      .run();
    const mode = await apiGet(worker, cookieHeader, "/api/manage/mode");
    expect(mode.status).toBe(403);
    expect(((await mode.json()) as { error: { code: string } }).error.code).toBe(
      "manage_capability_disabled",
    );
  });

  it("AUTHZ-05: accepts the caller's own named context and refuses a foreign one honestly", async () => {
    const linked = await seedLinkedOwner(worker, "m6-ctx@example.test", "ws_m6_ctx");
    const own = await apiGet(
      worker,
      linked.cookieHeader,
      `/api/manage/mode?workspaceId=${encodeURIComponent(linked.workspaceId)}`,
    );
    expect(own.status).toBe(200);
    const foreign = await apiGet(worker, linked.cookieHeader, "/api/manage/mode?workspaceId=ws_someone_else");
    expect(foreign.status).toBe(403);
    expect(((await foreign.json()) as { error: { code: string } }).error.code).toBe("workspace_forbidden");
  });

  /* ─── المرحلة 1 (ع4 — أمر المالك 25/12/2026): سجل الإدارة ─────────── */

  it("ع4: identity with NO workspace is refused honestly but quietly — zero manage.read.mode rows", async () => {
    /* القبول: مستخدم بلا مساحة يفتح الشاشات ← صفر سطر manage.read.mode
     * جديد. الرفض نفسه يبقى 403 صادقاً (والعميل لم يعد يسأل أصلاً —
     * manageOnlineGuard)؛ المسؤولية هنا أن السجل لا يتلقى الضجيج. */
    const loner = await signInAs(worker, { sub: "sub-p1a-quiet", email: "p1a-quiet@example.test" });
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("p1a-quiet@example.test")
      .first<{ id: string }>();
    const before = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'manage.read.mode' AND actor_identity_id = ?",
      )
      .bind(identity!.id)
      .first<{ n: number }>();
    const mode = await apiGet(worker, loner.cookieHeader, "/api/manage/mode");
    expect(mode.status).toBe(403);
    expect(((await mode.json()) as { error: { code: string } }).error.code).toBe("workspace_missing");
    const after = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'manage.read.mode' AND actor_identity_id = ?",
      )
      .bind(identity!.id)
      .first<{ n: number }>();
    expect(after!.n).toBe(before!.n);
    expect(after!.n).toBe(0);
  });

  it("ع4: a user removed from ownership (still a supplier member) keeps the REAL refusal audited", async () => {
    /* القبول: رفض الصلاحيات الحقيقي يبقى مسجلاً كما هو — عضوية نشطة بلا
     * ملكية (أُزيلت منه الملكية وبقي عضواً) رفضُها manage_not_linked
     * إشارة صحيحة تدخل السجل بلا محتوى كما في F-07. */
    const cookieHeader = (await signInAs(worker, { sub: "sub-p1a-member", email: "p1a-member@example.test" }))
      .cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("p1a-member@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO workspace (id, display_name, created_by_identity_id, market_enabled, delivery_enabled, created_at, updated_at) VALUES ('ws_p1a_member', 'مساحة ع4', ?, 1, 1, 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO workspace_member (workspace_id, identity_id, role, status, granted_by_identity_id, granted_at) VALUES ('ws_p1a_member', ?, 'supplier', 'active', ?, 1)",
      )
      .bind(identity!.id, identity!.id)
      .run();
    await db.prepare("UPDATE workspace SET manage_enabled = 1 WHERE id = 'ws_p1a_member'").run();
    const mode = await apiGet(worker, cookieHeader, "/api/manage/mode");
    expect(mode.status).toBe(403);
    expect(((await mode.json()) as { error: { code: string } }).error.code).toBe("manage_not_linked");
    const audits = await db
      .prepare(
        "SELECT action, result, object_id, meta_json FROM network_audit_event WHERE action = 'manage.read.mode' AND actor_identity_id = ?",
      )
      .bind(identity!.id)
      .all<{ action: string; result: string; object_id: string | null; meta_json: string }>();
    expect(audits.results.length).toBe(1);
    expect(audits.results[0]!.result).toBe("denied");
    expect(audits.results[0]!.object_id).toBeNull();
    expect(audits.results[0]!.meta_json).toContain("manage_not_linked");
  });
});
