/**
 * أمر ما قبل الإطلاق 3.4 — SYS-13: حد كتابات التوصيل لكل هوية (نافذة
 * العشر دقائق): الثلاثون كتابة الأولى تعبر والواحدة والثلاثون 429
 * too_many_requests مع مهلة إعادة المحاولة؛ القراءات بلا حد جديد (تقرأ
 * بعد الـ429)، وهوية ثانية غير متأثرة، والمتصل الإداري لا يُحسب أصلًا
 * (يصل إلى رفض المعالجة لا إلى الـ429)؛ والدلو مجزأ SHA-24 بلا معرف خام.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";

let worker: WorkerInstance;
let ownerCookie: string;
let otherCookie: string;
let adminCookie: string;
let projectId: string;
let ownerIdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  const owner = await signInAs(worker, { sub: "pl3w-owner", email: "pl3w-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const other = await signInAs(worker, { sub: "pl3w-other", email: "pl3w-other@example.test" });
  otherCookie = other.cookieHeader;
  const admin = await signInAs(worker, { sub: "pl3w-admin", email: "pl3w-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const db = await rawDb(worker);
  const adminRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3w-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminRow!.id)
    .run();
  await putSetting(db, "delivery_v2", true, "test", 1);
  const ownerRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl3w-owner@example.test")
    .first<{ id: string }>();
  ownerIdentityId = String(ownerRow!.id);
  /* حد منخفض مركز: الكتابة الثالثة للهوية نفسها داخل نافذة العشر دقائق 429
   * (البذرة الحرة في الحامل 100000 — هنا يُلبى الحد المنخفض صراحة). */
  await putSetting(
    db,
    "rate.limits",
    {
      submissionsPerDay: 1000,
      imagesPerDay: 1000,
      reportsPerDay: 1000,
      guestReadsPerMinute: 100000,
      marketWritesPerMinute: 100000,
      deliveryWritesPer10Min: 2,
      authStartsPerMinute: 100000,
    },
    "test",
    1,
  );
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع الحد" });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
});

afterAll(async () => {
  await worker.close();
});

function profileSave(): Promise<Response> {
  return apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
}

describe("أمر ما قبل الإطلاق 3.4 (SYS-13) — حد كتابات التوصيل", () => {
  it("الكتابتان الأوليان تعبران والثالثة 429 مع مهلة نافذة العشر دقائق، والقراءة بعدها سليمة", async () => {
    expect((await profileSave()).status).toBe(200);
    expect((await profileSave()).status).toBe(200);
    const third = await profileSave();
    expect(third.status).toBe(429);
    const error = (await third.json()) as { error: { code: string; details?: { retryAfterMs?: number } } };
    expect(error.error.code).toBe("too_many_requests");
    expect(error.error.details?.retryAfterMs).toBe(10 * 60 * 1000);
    /* القراءة بلا حد جديد: تقرأ بعد الـ429 مباشرة. */
    const read = await apiGet(worker, ownerCookie, `/api/delivery-v2/bookings?projectId=${projectId}`);
    expect(read.status).toBe(200);
    /* التحليل (POST حسابي خالص لا يُنشئ مفاعيل) خارج الحد. */
    const analyze = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/analyze", {
      projectId,
      driverProfileId: "drv-none",
      draft: {},
    });
    expect(analyze.status).not.toBe(429);
  });

  it("هوية ثانية غير متأثرة، والمتصل الإداري لا يُحسب أصلًا (يصل إلى رفض المعالجة لا إلى 429)", async () => {
    /* صاحب المشروع الأول مشبع من الاختبار السابق (نفس الملف، نفس الهوية). */
    expect((await profileSave()).status).toBe(429);
    /* هوية ثانية: كتابتها تعبر (الحد لكل هوية). */
    const otherProject = await apiPost(worker, otherCookie, "/api/delivery-v2/projects", {
      name: "مشروع آخر",
    });
    expect(otherProject.status).toBe(201);
    const otherProjectId = ((await otherProject.json()) as { project: { id: string } }).project.id;
    const otherWrite = await apiPost(worker, otherCookie, "/api/delivery-v2/booking/profile", {
      projectId: otherProjectId,
      ownerDisplayName: "سامر",
      ownerPhone: "962790000002",
      location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    });
    expect(otherWrite.status).toBe(200);
    /* الإدارة بلا حد جديد: مسار الإدارة يقرأ بعد تشبع صاحب المشروع، ومتصل
     * إداري على مسار كتابة مستخدم لا يُحسب أصلًا — يصل إلى رفض المعالجة
     * (مشروع ليس له) لا إلى 429. */
    const adminRead = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/queue");
    expect(adminRead.status).toBe(200);
    const adminWrite = await apiPost(worker, adminCookie, "/api/delivery-v2/booking/profile", {
      projectId: "prj-not-his",
      ownerDisplayName: "إدارة",
      ownerPhone: "962790000003",
      location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    });
    expect(adminWrite.status).not.toBe(429);
    /* الدلو مجزأ بلا معرف خام (SRV-06): لا دلو يحمل معرف الهوية نصًا. */
    const db = await rawDb(worker);
    const raw = await db
      .prepare("SELECT COUNT(*)::int AS n FROM rate_counter WHERE bucket LIKE '%' || ? || '%'")
      .bind(ownerIdentityId)
      .first<{ n: number }>();
    expect(Number(raw!.n)).toBe(0);
  });
});
