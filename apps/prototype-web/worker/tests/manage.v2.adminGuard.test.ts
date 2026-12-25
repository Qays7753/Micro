/**
 * M-04 (المرحلة 1 — أمر المالك 25/12/2026): حساب الإدارة لا يستطيع إنشاء
 * مشروع مالي — الحارس الموحد refuseAdminBusinessAction على رأس كل كتابة
 * Manage-v2: الإعداد (لا يمر من projectWrite فله حارسه في مساره) وكل
 * كتابة تمر من projectWrite المشترك (كل ملفات manageV2*.ts).
 *
 * القبول كما في الأمر: المدير يحصل على 403 admin_account_no_business مع
 * سطر تدقيق denied في الإعداد وفي كل نوع كتابة، ولا يُنشأ صف؛ والمستخدم
 * العادي لا يتأثر (اختبار لكل نقطة كتابة رئيسية: الإعداد + البوابة
 * المشتركة من ملفين مختلفين).
 *
 * طريقة عدّ المديرين النشطين الذين لديهم صف في project على قاعدة الإنتاج
 * (تُنفَّذ بعد موافقة Manus فقط — لا رابط قاعدة في الأمر؛ لا يُحذف شيء):
 *   SELECT count(*) FROM network_identity i
 *     JOIN network_membership m ON m.identity_id = i.id
 *        AND m.role = 'admin' AND m.status = 'active'
 *     JOIN project p ON p.owner_account_id = i.id;
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** حساب إدارة بلا أي عمل تجاري (عضوية admin نشطة فقط) — نمط fixGuard نفسه. */
async function makeAdmin(email: string): Promise<string> {
  const session = await signInAs(worker, { sub: email, email });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind(email)
    .run();
  return session.cookieHeader;
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`identity ${email} missing`);
  return row.id;
}

async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? "";
}

interface DenialRow {
  objectType: string;
  result: string;
  meta: Record<string, unknown> | null;
}

/** أسطر رفض حارس الإدارة لهذا الحساب تحديداً (عزل الاختبارات بالبريد الفريد). */
async function denialRowsFor(email: string): Promise<DenialRow[]> {
  const actor = await identityIdOf(email);
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT object_type, result, meta_json FROM network_audit_event " +
        "WHERE action = 'admin_business_action_denied' AND actor_identity_id = ? ORDER BY id DESC",
    )
    .bind(actor)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    objectType: String(row.object_type),
    result: String(row.result),
    meta:
      row.meta_json === null || row.meta_json === undefined
        ? null
        : (JSON.parse(String(row.meta_json)) as Record<string, unknown>),
  }));
}

/** صفوف project يملكها حساب بعينه — «ولا يُنشأ صف» في القبول. */
async function projectRowsOf(email: string): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT count(*) AS n FROM project WHERE owner_account_id = (SELECT id FROM network_identity WHERE email = ?)",
    )
    .bind(email)
    .first<{ n: number | string }>();
  return Number(row?.n ?? 0);
}

describe("M-04 — حارس حساب الإدارة على كتابات Manage-v2", () => {
  it("الإعداد: 403 admin_account_no_business + سطر تدقيق denied + لا صف project", async () => {
    const email = `m04-setup-${suffix()}@example.test`;
    const cookie = await makeAdmin(email);
    const refused = await apiPost(worker, cookie, "/api/manage-v2/setup", {
      requestId: `m04-${crypto.randomUUID()}`,
      projectName: "مشروع الإدارة",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");

    const denials = await denialRowsFor(email);
    expect(denials).toHaveLength(1);
    expect(denials[0].result).toBe("denied");
    expect(denials[0].objectType).toBe("project");
    expect(denials[0].meta?.action).toBe("setup");
    expect(denials[0].meta?.route).toBe("/api/manage-v2/setup");

    expect(await projectRowsOf(email)).toBe(0);
  });

  it("كتابة عبر البوابة المشتركة projectWrite (add-box): 403 قبل قراءة الجسم والمشروع", async () => {
    const email = `m04-addbox-${suffix()}@example.test`;
    const cookie = await makeAdmin(email);
    /* جسم صحيح كامل عمداً: الرفض يسبق قراءته أصلاً — ترتيب الحارس جزء من
     * الإثبات (قبل readBody وقبل requireProject، فلا 404 ولا 400). */
    const refused = await apiPost(worker, cookie, "/api/manage-v2/add-box", {
      requestId: `m04-${crypto.randomUUID()}`,
      kind: "account",
      opening: { openingFils: 40_000 },
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");

    const denials = await denialRowsFor(email);
    expect(denials).toHaveLength(1);
    expect(denials[0].result).toBe("denied");
    expect(denials[0].objectType).toBe("manage_project");
    expect(denials[0].meta?.action).toBe("manage_write");
    expect(denials[0].meta?.route).toBe("/api/manage-v2");

    expect(await projectRowsOf(email)).toBe(0);
  });

  it("كتابة من ملف آخر (price-correction من ملف المبيعات): نفس البوابة المشتركة", async () => {
    const email = `m04-sales-${suffix()}@example.test`;
    const cookie = await makeAdmin(email);
    const refused = await apiPost(worker, cookie, "/api/manage-v2/price-correction", {
      requestId: `m04-${crypto.randomUUID()}`,
      boxId: "cash",
      fils: 5_000,
      reason: "تدقيق",
    });
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("admin_account_no_business");

    const denials = await denialRowsFor(email);
    expect(denials).toHaveLength(1);
    expect(denials[0].objectType).toBe("manage_project");
    expect(denials[0].meta?.route).toBe("/api/manage-v2");
    expect(await projectRowsOf(email)).toBe(0);
  });

  it("المستخدم العادي لا يتأثر: الإعداد ثم إضافة صندوق 200 كما كان تماماً", async () => {
    const sub = `m04-user-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const cookie = session.cookieHeader;
    const setup = await apiPost(worker, cookie, "/api/manage-v2/setup", {
      requestId: `m04-${crypto.randomUUID()}`,
      projectName: "مشروع مستخدم عادي",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);

    const add = await apiPost(worker, cookie, "/api/manage-v2/add-box", {
      requestId: `m04-${crypto.randomUUID()}`,
      kind: "account",
      opening: { openingFils: 40_000 },
    });
    expect(add.status).toBe(200);
    const body = (await add.json()) as { outcome: string; result: { kind: string } };
    expect(body.outcome).toBe("applied");
    expect(body.result.kind).toBe("OP-ADD-BOX");
  });
});
