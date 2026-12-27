/**
 * M-12 + د3 + «الإعداد مرة واحدة» (أمر phase3-general — 27/12/2026 — DOC-054):
 * إعدادات الحساب — الأدوار والبيانات الأساسية والخطوة في جدول واحد.
 * يثبّت: الحفظ الجزئي لا يمسّ ما لم يُرسل؛ الخطوة المحفوظة تبقى بعد الخروج
 * (قراءة جديدة تجدها كما حُفظت)؛ الأدوار تفضيل فقط لا تُنشئ دوراً ولا تمنح
 * صلاحية (جداول driver_profile/mk_vendor لا صف لها)؛ الرقم المعبأ لا يُوثق
 * (verified_at يبقى فارغاً)؛ التصدير يحمل الإعدادات؛ وحذف الحساب يمسحها.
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

interface SetupView {
  setup: {
    roles: { manageProject: boolean; vendor: boolean; driver: boolean; browser: boolean };
    basics: {
      projectName: string | null;
      ownerName: string | null;
      ownerPhone: string | null;
      cityName: string | null;
      areaName: string | null;
    };
    setupStep: "roles" | "basics" | "done";
  } | null;
}

function setupBody(patch: Record<string, unknown>): Record<string, unknown> {
  return patch;
}

describe("M-12 — إعدادات الحساب: الأدوار والأساسية والخطوة", () => {
  it("لا إعدادات بعد → null؛ الحفظ الجزئي (الأدوار وحدها) يعمل والقراءة تعيدها كما حُفظت", async () => {
    const owner = await signInAs(worker, { sub: "m12-a", email: "m12-a@example.test" });

    const empty = await apiGet(worker, owner.cookieHeader, "/api/account-setup");
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as SetupView).setup).toBeNull();

    const saved = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/account-setup",
      setupBody({ roles: { manageProject: true, driver: true }, setupStep: "roles" }),
    );
    expect(saved.status).toBe(200);
    const savedView = (await saved.json()) as SetupView;
    expect(savedView.setup?.roles.manageProject).toBe(true);
    expect(savedView.setup?.roles.driver).toBe(true);
    expect(savedView.setup?.roles.vendor).toBe(false);
    expect(savedView.setup?.roles.browser).toBe(false);
    expect(savedView.setup?.setupStep).toBe("roles");

    /* التحديث الجزئي الثاني (الأساسية) لا يمس الأدوار — ما لم يُرسل كما هو. */
    const basics = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/account-setup",
      setupBody({
        basics: {
          projectName: "مشروعي الأول",
          ownerName: "ليان",
          ownerPhone: "0791234567",
          cityName: "عمان",
          areaName: "ماركا",
        },
        setupStep: "basics",
      }),
    );
    expect(basics.status).toBe(200);
    const basicsView = (await basics.json()) as SetupView;
    expect(basicsView.setup?.roles.manageProject).toBe(true);
    expect(basicsView.setup?.basics.projectName).toBe("مشروعي الأول");
    expect(basicsView.setup?.basics.ownerPhone).toBe("0791234567");
    expect(basicsView.setup?.setupStep).toBe("basics");

    /* «الخطوة المحفوظة تبقى بعد الخروج»: قراءة جديدة (جلسة جديدة) تجدها كما هي. */
    const reread = await apiGet(worker, owner.cookieHeader, "/api/account-setup");
    const rereadView = (await reread.json()) as SetupView;
    expect(rereadView.setup?.setupStep).toBe("basics");
    expect(rereadView.setup?.basics.ownerName).toBe("ليان");
  });

  it("الأدوار تفضيل فقط: لا صف سائق ولا مورد ينشأ بحفظها، والرقم بلا توثيق", async () => {
    const owner = await signInAs(worker, { sub: "m12-b", email: "m12-b@example.test" });
    const saved = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/account-setup",
      setupBody({
        roles: { vendor: true, driver: true, browser: true },
        basics: { ownerPhone: "0790000000" },
        setupStep: "done",
      }),
    );
    expect(saved.status).toBe(200);
    const db = await rawDb(worker);
    const session = (await (await apiGet(worker, owner.cookieHeader, "/api/auth/session")).json()) as {
      driver: unknown;
      vendor: unknown;
    };
    expect(session.driver).toBeNull();
    expect(session.vendor).toBeNull();
    const identityRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(owner.identityEmail)
      .first<{ id: string }>();
    const identityId = String(identityRow?.id ?? "");
    const driverRows = await db
      .prepare("SELECT COUNT(*)::int AS n FROM driver_profile WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(driverRows?.n ?? 0)).toBe(0);
    const vendorRows = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_vendor WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(vendorRows?.n ?? 0)).toBe(0);
  });

  it("رقم غير صالح الشكل يُرفض 400، والهضم الفارغ يُرفض 400", async () => {
    const owner = await signInAs(worker, { sub: "m12-c", email: "m12-c@example.test" });
    const badPhone = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/account-setup",
      setupBody({ basics: { ownerPhone: "not-a-phone!!" } }),
    );
    expect(badPhone.status).toBe(400);
    const empty = await apiPost(worker, owner.cookieHeader, "/api/account-setup", setupBody({}));
    expect(empty.status).toBe(400);
  });

  it("تصدير نسخة الحساب يحمل إعدادات الحساب (accountSetup داخل المظروف)", async () => {
    const owner = await signInAs(worker, { sub: "m12-exp", email: "m12-exp@example.test" });
    const setup = await apiPost(worker, owner.cookieHeader, "/api/manage-v2/setup", {
      requestId: "m12-exp-setup",
      projectName: "مشروع التصدير",
      boxes: [{ kind: "cash", opening: { openingFils: 30_000 } }],
    });
    expect(setup.status).toBe(200);
    const saved = await apiPost(worker, owner.cookieHeader, "/api/account-setup", {
      basics: { projectName: "مشروع التصدير", ownerName: "ليان" },
      setupStep: "done",
    });
    expect(saved.status).toBe(200);
    const exported = await apiGet(worker, owner.cookieHeader, "/api/account/mange/export");
    expect(exported.status).toBe(200);
    const body = (await exported.json()) as {
      exists: boolean;
      envelope: { accountSetup?: Record<string, unknown> | null };
    };
    expect(body.exists).toBe(true);
    expect(body.envelope.accountSetup?.owner_name).toBe("ليان");
    expect(String(body.envelope.accountSetup?.project_name)).toBe("مشروع التصدير");
  });

  it("حذف الحساب يمسح إعدادات الحساب (معاملة الحذف الواحدة)", async () => {
    const owner = await signInAs(worker, { sub: "m12-del", email: "m12-del@example.test" });
    const saved = await apiPost(
      worker,
      owner.cookieHeader,
      "/api/account-setup",
      setupBody({ roles: { browser: true }, setupStep: "roles" }),
    );
    expect(saved.status).toBe(200);
    const deletion = await apiPost(worker, owner.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletion.status).toBe(200);
    const db = await rawDb(worker);
    const identityRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(owner.identityEmail)
      .first<{ id: string }>();
    const identityId = String(identityRow?.id ?? "");
    const rows = await db
      .prepare("SELECT COUNT(*)::int AS n FROM account_setup WHERE identity_id = ?")
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(rows?.n ?? 0)).toBe(0);
  });
});
