/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 3): إعداد مانج — الاسم من
 * حرف واحد كان يمر من مخطط OP-SETUP (non-empty فقط) فيُحفظ الإعداد المالي
 * كله (صف المشروع والصناديق ومدخلات Q1 وال.idempotency) قبل أن يرفضه
 * validateProjectName في مسار الربط — فالرفض صار بالقاعدة نفسها قبل أي
 * حفظ (400 E-NAME-READY بلا أي صف خلفه)، وحد الاسم القانوني (حرفان)
 * يمر ويُوصل.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row?.id ?? "");
}

function setupBody(projectName: string, requestId: string): Record<string, unknown> {
  return {
    requestId,
    projectName,
    boxes: [{ kind: "cash", opening: { openingFils: 30_000 } }],
  };
}

describe("مراجعة PR #479 — الخطأ 3: اسم الإعداد يُفحص قبل أي حفظ", () => {
  it("اسم من حرف واحد → 400 E-NAME-REQUIRED ولا صف خلفه إطلاقاً", async () => {
    const owner = await signInAs(worker, { sub: "r479-3a", email: "r479-3a@example.test" });
    const identityId = await identityIdOf(owner.identityEmail);

    const rejected = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/manage-v2/setup",
      setupBody("و", "r479-3a-short"),
    );
    expect(rejected.status).toBe(400);
    const body = (await rejected.json()) as { error: { details?: { code?: string } } };
    expect(body.error.details?.code).toBe("E-NAME-REQUIRED");

    /* لا شيء حُفظ: لا مشروع مانج ولا صناديق ولا مشروع مشترك ولا حجز
     * idempotency — الرفض قبل أي حفظ (قبل الكود القديم كان صف المشروع
     * والصناديق يُحفظان ثم يأتي الرفض 400 متأخراً). */
    const db = await rawDb(worker);
    const counts = await db
      .prepare(
        "SELECT " +
          "(SELECT COUNT(*) FROM project WHERE owner_account_id = ?) AS project_rows, " +
          "(SELECT COUNT(*) FROM box WHERE project_id IN (SELECT id FROM project WHERE owner_account_id = ?)) AS box_rows, " +
          "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ?) AS unified_rows, " +
          "(SELECT COUNT(*) FROM manage_v2_idempotency WHERE project_id IN (SELECT id FROM project WHERE owner_account_id = ?)) AS idempotency_rows",
      )
      .bind(identityId, identityId, identityId, identityId)
      .first<{ project_rows: number; box_rows: number; unified_rows: number; idempotency_rows: number }>();
    expect(Number(counts?.project_rows ?? 0)).toBe(0);
    expect(Number(counts?.box_rows ?? 0)).toBe(0);
    expect(Number(counts?.unified_rows ?? 0)).toBe(0);
    expect(Number(counts?.idempotency_rows ?? 0)).toBe(0);
  });

  it("الحد القانوني (حرفان) يمر ويُحفظ ويُوصل المشروع المشترك", async () => {
    const owner = await signInAs(worker, { sub: "r479-3b", email: "r479-3b@example.test" });
    const setup = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/manage-v2/setup",
      setupBody("عم", "r479-3b-two"),
    );
    expect(setup.status).toBe(200);
    const session = (await (await apiGet(worker, owner.cookieHeader, "/api/auth/session")).json()) as {
      project?: { name: string; manageReady: boolean };
    };
    expect(session.project?.name).toBe("عم");
    expect(session.project?.manageReady).toBe(true);
    const db = await rawDb(worker);
    const identityId = await identityIdOf(owner.identityEmail);
    const rows = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM box WHERE project_id IN (SELECT id FROM project WHERE owner_account_id = ?)",
      )
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(rows?.n ?? 0)).toBe(1);
  });
});
