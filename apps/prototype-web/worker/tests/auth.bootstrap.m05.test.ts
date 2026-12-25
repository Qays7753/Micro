/**
 * M-05 (المرحلة 1 — أمر المالك 25/12/2026): صاحب مشروع مالي يمكن أن يصير
 * مديراً — الجذر: فحص «هل للحساب عمل تجاري؟» (identityHoldsBusinessRole)
 * كان يقرأ مساحة العمل والمورد والسائق فقط ويتجاهل مشاريع Manage
 * والتوصيل، فحساب له مشروع Manage حصل على الإدارة عند الدخول.
 *
 * القبول كما في الأمر: حساب له مشروع Manage فقط، أو مشروع توصيل فقط،
 * لا يُمنح الإدارة (business_role_present)؛ ومشروع التوصيل المحذوف
 * (deleted_at) لا يمنعها؛ وحساب بلا أي عمل يُمنحها كما اليوم؛ ولا
 * يستطيع أي مستخدم عادي (بريد لا يطابق الإقلاع) استغلالها.
 *
 * الترتيب مقصود: حالتا الرفض أولاً (لا مدير نشط بعد — المنح لم يحدث
 * قط)، ثم المنح (المحذوف/النظيف)، وتعطيل العضوية الإدارية قبل حالة
 * المنح الثانية لأن وجود مدير نشط يوقف المحاولة (نفس نمط اختبار
 * auth.workspace القائم).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
const bootstrapEmail = "m05-owner@example.test";

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: bootstrapEmail } });
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** هوية جديدة بلا أي دخول سابق — لِيُفحص منح الإدارة عند أول دخول فعلي. */
async function insertBootstrapIdentity(): Promise<{ identityId: string; sub: string }> {
  const db = await rawDb(worker);
  const identityId = `id-m05-${suffix()}`;
  const sub = `sub-m05-${suffix()}`;
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) " +
        "VALUES (?, ?, ?, 'مالك', ?, ?)",
    )
    .bind(identityId, sub, bootstrapEmail, Date.now(), Date.now())
    .run();
  return { identityId, sub };
}

async function isAdminNow(cookieHeader: string): Promise<boolean> {
  const response = await apiGet(worker, cookieHeader, "/api/auth/session");
  return ((await response.json()) as { authenticated: boolean; isAdmin?: boolean }).isAdmin === true;
}

/** أسطر رفض الإقلاع لهوية بعينها. */
async function bootstrapRefusalsOf(identityId: string): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'signin_bootstrap_admin_refused' AND actor_identity_id = ?",
    )
    .bind(identityId)
    .first<{ n: number | string }>();
  return Number(row?.n ?? 0);
}

async function deactivateAdmins(): Promise<void> {
  const db = await rawDb(worker);
  await db.prepare("UPDATE network_membership SET status = 'inactive' WHERE role = 'admin'").run();
}

describe("M-05 — حساب الأعمال لا يُمنح الإدارة عند الإقلاع", () => {
  it("حساب له مشروع Manage فقط لا يُمنح الإدارة (business_role_present)", async () => {
    const { identityId, sub } = await insertBootstrapIdentity();
    const db = await rawDb(worker);
    await db
      .prepare("INSERT INTO project (id, name, owner_account_id, created_at) VALUES (?, ?, ?, now())")
      .bind(crypto.randomUUID(), "مشروع مالي للاختبار", identityId)
      .run();
    const session = await signInAs(worker, { sub, email: bootstrapEmail });
    expect(await isAdminNow(session.cookieHeader)).toBe(false);
    expect(await bootstrapRefusalsOf(identityId)).toBeGreaterThan(0);
  });

  it("حساب له مشروع توصيل فقط لا يُمنح الإدارة", async () => {
    const { identityId, sub } = await insertBootstrapIdentity();
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
      )
      .bind(`np-m05-${suffix()}`, identityId, "مشروع توصيل للاختبار", Date.now(), Date.now())
      .run();
    const session = await signInAs(worker, { sub, email: bootstrapEmail });
    expect(await isAdminNow(session.cookieHeader)).toBe(false);
    expect(await bootstrapRefusalsOf(identityId)).toBeGreaterThan(0);
  });

  it("مشروع التوصيل المحذوف (deleted_at) لا يمنع المنح", async () => {
    const { identityId, sub } = await insertBootstrapIdentity();
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, ordinal, created_at, updated_at, deleted_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
      )
      .bind(`np-m05-${suffix()}`, identityId, "مشروع توصيل محذوف", Date.now(), Date.now(), Date.now())
      .run();
    const session = await signInAs(worker, { sub, email: bootstrapEmail });
    expect(await isAdminNow(session.cookieHeader)).toBe(true);
    expect(await bootstrapRefusalsOf(identityId)).toBe(0);
  });

  it("حساب بلا أي عمل يُمنحها كما اليوم — وبريد لا يطابق الإقلاع لا يُمنحها أبداً", async () => {
    /* تعطيل المدير النشط من الحالة السابقة: وجود مدير نشط يوقف المحاولة. */
    await deactivateAdmins();
    const { identityId, sub } = await insertBootstrapIdentity();
    const session = await signInAs(worker, { sub, email: bootstrapEmail });
    expect(await isAdminNow(session.cookieHeader)).toBe(true);
    expect(await bootstrapRefusalsOf(identityId)).toBe(0);

    const ordinarySub = `sub-m05-ordinary-${suffix()}`;
    const ordinary = await signInAs(worker, {
      sub: ordinarySub,
      email: `m05-ordinary-${suffix()}@example.test`,
    });
    expect(await isAdminNow(ordinary.cookieHeader)).toBe(false);
  });
});
