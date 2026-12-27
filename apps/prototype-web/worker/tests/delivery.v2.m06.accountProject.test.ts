/**
 * M-06 (أمر phase3-general — 27/12/2026 — DOC-054): المشروع الواحد —
 * إثبات القبول: إنشاء المشروع من التوصيل أو إعداد مانج يعطي مشروعاً
 * واحداً موصولاً يظهر في المكانين وفي الجلسة (project {id, name,
 * manageReady})؛ طلبا إنشاء متزامنان لا ينتجان مشروعين (ON CONFLICT ثم
 * إعادة قراءة الحقيقة)؛ وتغيير الاسم من مانج يحدّث الجدولين (project +
 * network_project) في معاملة واحدة. الربل للهوية والاسم حصراً — لا مبلغ
 * ولا حالة ينقل بين التوصيل ومانج (قرار 14).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
});

afterAll(async () => {
  await worker.close();
});

function setupBody(requestId: string): Record<string, unknown> {
  return {
    requestId,
    projectName: "مشروع مانج",
    boxes: [{ kind: "cash", opening: { openingFils: 30_000 } }],
  };
}

interface SessionProject {
  project?: { id: string; name: string; manageReady: boolean } | null;
}

describe("M-06 — المشروع الواحد: مانج والتوصيل والحساب مشروع واحد موصول", () => {
  it("إنشاء من التوصيل يظهر في الجلسة (manageReady=false)، وإعداد مانج يوصل المشروع نفسه لا ثانياً", async () => {
    const owner = await signInAs(worker, { sub: "m06-a", email: "m06-a@example.test" });

    /* 1) المشروع من التوصيل — 201 والجلسة تحمله (مانج لم يُنشأ بعد). */
    const created = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروعي من التوصيل",
    });
    expect(created.status).toBe(201);
    const createdId = ((await created.json()) as { project: { id: string } }).project.id;

    const session1 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/auth/session")
    ).json()) as SessionProject;
    expect(session1.project?.id).toBe(createdId);
    expect(session1.project?.name).toBe("مشروعي من التوصيل");
    expect(session1.project?.manageReady).toBe(false);

    /* 2) إعداد مانج للحساب نفسه: المشروع المشترك الموصول هو نفسه — لا
     * مشروعاً ثانياً ولا اسماً منقول من دفتر مانج (مصدر الاسم
     * network_project.name — قرار المالك). */
    const setup = await apiPost(worker, owner.cookieHeader, "/api/manage-v2/setup", setupBody("m06-setup-1"));
    expect(setup.status).toBe(200);

    const session2 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/auth/session")
    ).json()) as SessionProject;
    expect(session2.project?.id).toBe(createdId);
    expect(session2.project?.name).toBe("مشروعي من التوصيل");
    expect(session2.project?.manageReady).toBe(true);

    /* قائمة التوصيل: مشروع واحد هو نفسه. */
    const list = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    const projects = ((await list.json()) as { projects: { id: string }[] }).projects;
    expect(projects).toHaveLength(1);
    expect(projects[0]!.id).toBe(createdId);
  });

  it("مراجعة PR #479 (الخطأ 4): توصيل أولاً باسم ثم مانج باسم آخر — الاسم واحد في الجدولين (المصدر network_project.name)", async () => {
    const owner = await signInAs(worker, { sub: "m06-r479name", email: "m06-r479name@example.test" });
    const created = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "اسم التوصيل الموحد",
    });
    expect(created.status).toBe(201);
    const createdId = ((await created.json()) as { project: { id: string } }).project.id;

    /* إعداد مانج باسم مختلف — الوصل يوحّد الاسم على المصدر network_project.name
     * (الاسم فقط، بلا أي مبلغ) فلا يبقى اسمان لحساب واحد. */
    const setup = await apiPost(worker, owner.cookieHeader, "/api/manage-v2/setup", {
      requestId: "r479-4-name",
      projectName: "اسم مانج المختلف",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);

    const db = await rawDb(worker);
    const rows = await db
      .prepare(
        "SELECT (SELECT name FROM network_project WHERE id = ?) AS unified_name, " +
          "(SELECT p.name FROM project p JOIN network_project np ON np.manage_project_id = p.id WHERE np.id = ?) AS manage_name",
      )
      .bind(createdId, createdId)
      .first<{ unified_name: string; manage_name: string }>();
    expect(rows?.unified_name).toBe("اسم التوصيل الموحد");
    expect(rows?.manage_name).toBe("اسم التوصيل الموحد");

    const session = (await (
      await apiGet(worker, owner.cookieHeader, "/api/auth/session")
    ).json()) as SessionProject;
    expect(session.project?.id).toBe(createdId);
    expect(session.project?.name).toBe("اسم التوصيل الموحد");
    expect(session.project?.manageReady).toBe(true);
  });

  it("طلبا إنشاء متزامنان لا ينتجان مشروعين", async () => {
    const owner = await signInAs(worker, { sub: "m06-race", email: "m06-race@example.test" });
    const [a, b] = await Promise.all([
      apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", { name: "مشروع السباق" }),
      apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", { name: "مشروع السباق" }),
    ]);
    /* واحد ينشئ (201) والآخر يعيد الموجود (200) — نفس المشروع وحده. */
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const idA = ((await a.json()) as { project: { id: string } }).project.id;
    const idB = ((await b.json()) as { project: { id: string } }).project.id;
    expect(idB).toBe(idA);
    const list = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    expect(((await list.json()) as { projects: unknown[] }).projects).toHaveLength(1);
  });

  it("تغيير الاسم من مانج يحدّث الجدولين في معاملة واحدة — الجلسة والقائمة تعرضانه", async () => {
    const owner = await signInAs(worker, { sub: "m06-rename", email: "m06-rename@example.test" });
    const setup = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/manage-v2/setup",
      setupBody("m06-setup-rename"),
    );
    expect(setup.status).toBe(200);

    const rename = await apiPost(worker, owner.cookieHeader, "/api/manage-v2/project-name", {
      requestId: "m06-rename-1",
      name: "الاسم الجديد الموصول",
    });
    expect(rename.status).toBe(200);

    const session = (await (
      await apiGet(worker, owner.cookieHeader, "/api/auth/session")
    ).json()) as SessionProject;
    expect(session.project?.name).toBe("الاسم الجديد الموصول");
    const list = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    const projects = ((await list.json()) as { projects: { id: string; name: string }[] }).projects;
    expect(projects).toHaveLength(1);
    expect(projects[0]!.name).toBe("الاسم الجديد الموصول");
  });
});
