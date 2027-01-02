/**
 * ف37 (أمر «أقسام خارج نماذج المال» 2/1/2027 — البند 7): قبول الاسترجاع على
 * مستوى القاعدة بالمسارات القائمة وحدها (التصدير، المسح، المعاينة،
 * الاسترجاع) — لا مسار جديد ولا ترحيل:
 *  1. الاسترجاع إلى مشروع فارغ يعيد بيانات الملف كاملة.
 *  2. الاسترجاع فوق مشروع فيه بيانات: مباشرةً يُرفض ولا يتغير شيء؛ وبالترتيب
 *     الصحيح (نسخة من البيانات الحالية → مسح → استرجاع) تعود بيانات الملف.
 *  3. ملف مكسور لا يغيّر شيئاً — قبل المسح وبعده.
 *  4. فشل الاسترجاع بعد المسح: لا صفوف ناقصة، والمشروع فارغ، ونسخة البيانات
 *     التي أُخذت قبل المسح تعيدها كما كانت (طريق العودة بالنسخة).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl } from "./manage.v2.helpers.ts";
import {
  databaseFingerprint,
  type Owner,
  previewJson,
  restoreWorker,
  suffix,
  useRestoreDatabase,
  withSql,
} from "./project.restore.helpers.ts";
import { digestOfEnvelopeData } from "../application/manage/exportDelete.js";

let dbUrl = "";

beforeAll(async () => {
  const worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
  useRestoreDatabase(worker, dbUrl);
});

afterAll(async () => {
  await restoreWorker().close();
});

type File = Record<string, unknown> & { digest: string };
type Family = Array<Record<string, unknown>>;

/** مشروع بالطريق الحقيقية: OP-SETUP فقط (صندوقان وفتح احتياطي) — بلا عمليات بعده. */
async function ownerWithSetupOnly(): Promise<Owner> {
  const sub = `f37-${suffix()}`;
  const session = await signInAs(restoreWorker(), { sub, email: `${sub}@example.test` });
  const setup = await apiPost(restoreWorker(), session.cookieHeader, "/api/manage-v2/setup", {
    requestId: `f37-setup-${suffix()}`,
    projectName: "مشروع الاسترجاع",
    boxes: [
      { kind: "cash", opening: { openingFils: 100_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  expect(setup.status).toBe(200);
  const projectId = String(((await setup.json()) as { projectId: string }).projectId);
  const ownerRow = await withSql(sql => sql`SELECT owner_account_id FROM project WHERE id = ${projectId}`);
  return { sub, cookie: session.cookieHeader, projectId, accountId: String(ownerRow[0]!.owner_account_id) };
}

/** مصروف واحد 30_000 فلس من النقدي — فوق مشروع قائم. */
async function addExpense(cookie: string): Promise<void> {
  const expense = await apiPost(restoreWorker(), cookie, "/api/manage-v2/expense", {
    requestId: `f37-expense-${suffix()}`,
    amountFils: 30_000,
    category: "materials_packaging",
    payment: { type: "full" },
    source: "cash",
    supplierName: "مكتب الأدوات",
  });
  expect(expense.status).toBe(200);
}

/** الملف كما تنزّله الشاشة: مغلف التصدير مع هضمه. */
async function exportFile(cookie: string): Promise<File> {
  const response = await restoreWorker().fetch("/api/account/mange/export", { headers: { cookie } });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    exists: boolean;
    digest?: string;
    envelope: Record<string, unknown>;
  };
  expect(body.exists).toBe(true);
  return { ...body.envelope, digest: String(body.digest) } as File;
}

/** مسح بيانات المشروع بالطريق الحقيقي (اسم المشروع + هضم نسخة البيانات). */
async function wipe(owner: Owner, copy: File): Promise<void> {
  const response = await apiPost(restoreWorker(), owner.cookie, "/api/account/mange/reset", {
    confirmName: "مشروع الاسترجاع",
    exportDigest: copy.digest,
  });
  expect(response.status).toBe(200);
}

async function restoreText(cookie: string, file: File): Promise<Response> {
  return restoreWorker().fetch("/api/account/mange/restore", {
    method: "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      "x-micro-api": "1",
      "idempotency-key": `f37-restore-${suffix()}`,
    },
    body: JSON.stringify(file),
  });
}

async function reasonOf(response: Response): Promise<string | undefined> {
  return ((await response.json()) as { error: { details?: { reason?: string } } }).error.details?.reason;
}

function familiesOf(file: File): Record<string, Family> {
  const data: Record<string, Family> = {};
  for (const [key, value] of Object.entries(file)) {
    if (Array.isArray(value)) data[key] = structuredClone(value) as Family;
  }
  return data;
}

/** ملف معدَّل بهضم صحيح لكن قيده غير متوازن — كما في اختبار الأمان القائم. */
async function brokenFile(file: File): Promise<string> {
  const families = familiesOf(file);
  const posting = families.postings!.find(p => p.account === "EXP" && p.delta_minor === 30_000)!;
  posting.delta_minor = 34_000;
  const digest = await digestOfEnvelopeData({
    project: file.project as Record<string, unknown>,
    ...families,
  } as never);
  return JSON.stringify({ ...file, ...families, digest });
}

async function operationCount(projectId: string): Promise<number> {
  const rows = await withSql(
    sql => sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${projectId}`,
  );
  return Number(rows[0]!.n);
}

describe("ف37 — الاسترجاع فوق بيانات، والفشل بعد المسح (مسارات قائمة فقط)", () => {
  it("1. الاسترجاع إلى مشروع فارغ يعيد بيانات الملف كاملة", async () => {
    const owner = await ownerWithSetupOnly();
    await addExpense(owner.cookie);
    const file = await exportFile(owner.cookie);
    await wipe(owner, file);
    expect(await operationCount(owner.projectId)).toBe(0);
    const preview = await previewJson(owner.cookie, file);
    expect(preview.status).toBe(200);
    expect(preview.body.preview).toMatchObject({ canRestore: true, reason: null });
    const response = await restoreText(owner.cookie, file);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { counts: Record<string, number> }).counts).toMatchObject({
      box: 2,
      operation: 2,
    });
    /* نفس بيانات الملف: تصدير جديد يعطي الهضم نفسه. */
    expect((await exportFile(owner.cookie)).digest).toBe(file.digest);
  });

  it("2. فوق مشروع فيه بيانات: مباشرةً مرفوض بلا تغيير؛ وبالترتيب (نسخة → مسح → استرجاع) تعود بيانات الملف", async () => {
    const owner = await ownerWithSetupOnly();
    const earlierFile = await exportFile(owner.cookie); // نسخة أقدم: المشروع بلا عمليات.
    await addExpense(owner.cookie);
    expect(await operationCount(owner.projectId)).toBe(2);
    /* الاسترجاع المباشر فوق بيانات: رفض 409 ولا تغيير في القاعدة. */
    const before = await withSql(sql => databaseFingerprint(sql));
    const direct = await restoreText(owner.cookie, earlierFile);
    expect(direct.status).toBe(409);
    expect(await reasonOf(direct)).toBe("project_not_empty");
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
    /* الترتيب الصحيح: نسخة من البيانات الحالية (التصدير) → مسح → استرجاع. */
    const savedCopy = await exportFile(owner.cookie);
    await wipe(owner, savedCopy);
    const restored = await restoreText(owner.cookie, earlierFile);
    expect(restored.status).toBe(200);
    /* النسخة الأقدم بلا مصروف: عملية البداية وحدها. */
    expect(await operationCount(owner.projectId)).toBe(1);
    /* بيانات الملف وحدها: تصدير جديد يعطي هضم النسخة الأقدم نفسها. */
    expect((await exportFile(owner.cookie)).digest).toBe(earlierFile.digest);
  });

  it("3. ملف مكسور لا يغيّر شيئاً — قبل المسح وبعده", async () => {
    const owner = await ownerWithSetupOnly();
    await addExpense(owner.cookie);
    const file = await exportFile(owner.cookie);
    const broken = await brokenFile(file);
    /* قبل المسح: المعاينة والاسترجاع يرفضانه ولا تغيير. */
    const before = await withSql(sql => databaseFingerprint(sql));
    const previewBefore = await restoreWorker().fetch("/api/account/mange/restore/preview", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json", "x-micro-api": "1" },
      body: broken,
    });
    expect(previewBefore.status).toBe(400);
    expect(await reasonOf(previewBefore)).toBe("file_broken");
    const restoreBefore = await restoreText(owner.cookie, JSON.parse(broken) as File);
    expect(restoreBefore.status).toBe(400);
    expect(await reasonOf(restoreBefore)).toBe("file_broken");
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
    /* وبعد المسح: المشروع الفارغ يبقى فارغاً. */
    await wipe(owner, file);
    const emptyBefore = await withSql(sql => databaseFingerprint(sql));
    const restoreAfter = await restoreText(owner.cookie, JSON.parse(broken) as File);
    expect(restoreAfter.status).toBe(400);
    expect(await reasonOf(restoreAfter)).toBe("file_broken");
    expect(await operationCount(owner.projectId)).toBe(0);
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(emptyBefore);
  });

  it("4. فشل الاسترجاع بعد المسح: لا صفوف ناقصة، ونسخة ما قبل المسح تعيد المشروع كما كان", async () => {
    const owner = await ownerWithSetupOnly();
    await addExpense(owner.cookie);
    /* نسخة من البيانات الحالية أولاً (كما يفعل الترتيب في الشاشة). */
    const savedCopy = await exportFile(owner.cookie);
    const beforeWipe = savedCopy.digest;
    /* ملف آخر يمرّ في المعاينة لكن كتابته تُرفض: معرّفاته لمشروع قائم آخر. */
    const other = await ownerWithSetupOnly();
    await addExpense(other.cookie);
    const foreignFile = await exportFile(other.cookie);
    await wipe(owner, savedCopy);
    const preview = await previewJson(owner.cookie, foreignFile);
    expect(preview.status).toBe(200);
    expect(preview.body.preview).toMatchObject({ canRestore: true });
    const emptyBefore = await withSql(sql => databaseFingerprint(sql));
    const failed = await restoreText(owner.cookie, foreignFile);
    expect(failed.status).toBe(409);
    expect(await reasonOf(failed)).toBe("ids_in_use");
    /* المشروع فارغ بلا صفوف ناقصة، والمشروع الآخر كما هو. */
    expect(await operationCount(owner.projectId)).toBe(0);
    expect(await operationCount(other.projectId)).toBe(2);
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(emptyBefore);
    /* طريق العودة: نسخة ما قبل المسح تُسترجع إلى المشروع الفارغ فيعود كما كان. */
    const back = await restoreText(owner.cookie, savedCopy);
    expect(back.status).toBe(200);
    expect(await operationCount(owner.projectId)).toBe(2);
    expect((await exportFile(owner.cookie)).digest).toBe(beforeWipe);
  });
});
