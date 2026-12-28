/**
 * أمر ما قبل الإطلاق — الجزء 4.2 (حجز أثناء الحذف): فحص deleted_at للمشروع
 * والهوية داخل الإدراج الذري نفسه. ما يُختبر:
 *  - **مشروع مقبّر → 409**: الإرسال على مشروع عليه شاهد قبر حذف الحساب
 *    يُرفض قبل أي أثر (الفحص المسبق)، ولا صف حجز يُنشأ.
 *  - **السباق المصمم (الحارس الذري)**: الفحص المسبق يعبر والمشروع يُقبّر
 *    قبل وصول عبارة الإدراج (تأخير مصمم للخاسر كما في 3.3) → الحارس داخل
 *    INSERT نفسه يمنع الصف → 409 project_deleted ولا حجز.
 *  - **هوية الطالب محذوفة (خطوة 1 من الحذف) → الحارس الذري يمنع**: علامة
 *    deleted_at على الهوية بين الفحص والإدراج → 409 ولا حجز.
 *  - **التعديل على مشروع مقبّر → 409**: حارس التحديث الذري في
 *    modifyBookingRequest — صفر تغييرات، والحمولة كما كانت.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting, type Db, type DbPreparedStatement } from "../db/db.ts";
import { createApprovedDriver } from "./delivery.v2.helpers.ts";
import { modifyBookingRequest, sendBookingRequest } from "../application/delivery/bookingDraft.ts";
import type { BookingDraft } from "../application/delivery/bookingDraft.ts";

const DAY = 24 * 60 * 60 * 1000;
const INSERT_DELAY_MS = 300;
const INSERT_PREFIX = "INSERT INTO delivery_booking";
let worker: WorkerInstance;
let ownerCookie: string;
let driverCookie: string;
let adminCookie: string;
let driverProfileId: string;
let projectId: string;
let ownerId: string;

/** تأخير عبارة الإدراج فقط (كما في 3.3): قراءات الفحص المسبق تعبر فورًا
 * والإدراج يصل بعد أن يكون القبر/علامة الحذف قد لُزِّما — سباق مصمم حتمي. */
function delayedInsertDb(db: Db, ms = INSERT_DELAY_MS): Db {
  const sleep = (): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
  const delayStmt = (stmt: DbPreparedStatement): DbPreparedStatement =>
    ({
      bind: (...values: unknown[]) => delayStmt(stmt.bind(...values)),
      first: (colName?: string) => stmt.first(colName),
      all: <T>() => stmt.all<T>(),
      run: async () => {
        await sleep();
        return stmt.run();
      },
    }) as unknown as DbPreparedStatement;
  return {
    prepare: (query: string) => {
      const stmt = db.prepare(query);
      return query.startsWith(INSERT_PREFIX) ? delayStmt(stmt) : stmt;
    },
    batch: statements => db.batch(statements),
    /* سوق-7: تفويض المعاملة التفاعلية كما تُفوَّض batch — هذا الغلاف لتأخير
     * عبارة محددة في اختبار السباق، لا لتغيير سلوكها. M-20 (أمر 26/12/2026):
     * الإرسال صار داخل معاملة، فيُمرَّر فرع المعاملة عبر الغلاف نفسه كي يظل
     * تأخير عبارة الإدراج المصمم يعمل داخلها (السباق الحتمي محفوظ). */
    begin: fn => db.begin(async tx => fn(delayedInsertDb(tx, ms))),
  };
}

function draftPayload(now: number): BookingDraft {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر الحجز", phone: "962790123456" },
    readyFrom: now + 2 * DAY,
    arrivalStart: now + 2 * DAY,
    arrivalEnd: now + 2 * DAY + 5 * 60 * 60 * 1000,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
  } as unknown as BookingDraft;
}

async function tombstoneProject(db: Db, id: string): Promise<void> {
  await db
    .prepare("UPDATE network_project SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?")
    .bind(Date.now(), ownerId, Date.now(), id)
    .run();
}

async function bookingCountByDraftKey(db: Db, draftId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM delivery_booking WHERE draft_key = ?")
    .bind(draftId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

beforeAll(async () => {
  worker = await startWorker();
  const owner = await signInAs(worker, { sub: "pl4-owner", email: "pl4-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const admin = await signInAs(worker, { sub: "pl4-admin", email: "pl4-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const driver = await signInAs(worker, { sub: "pl4-driver", email: "pl4-driver@example.test" });
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
  const adminRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl4-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(adminRow!.id)
    .run();
  const ownerRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("pl4-owner@example.test")
    .first<{ id: string }>();
  ownerId = String(ownerRow!.id);
  const built = await createApprovedDriver({ worker, adminCookie }, "pl4-driver@example.test", "pl4-driver");
  driverCookie = built.cookie;
  driverProfileId = built.driverProfileId;
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", {
    name: "مشروع حجز أثناء الحذف",
  });
  expect(project.status).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const profile = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "مالك حجز أثناء الحذف",
    ownerPhone: "962790000004",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(profile.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 لحجز أثناء الحذف",
  });
  expect(consent.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 4.2 — حجز أثناء الحذف", () => {
  it("مشروع مقبّر → الإرسال 409 project_deleted ولا صف حجز", async () => {
    const db = await rawDb(worker);
    await tombstoneProject(db, projectId);
    const now = Date.now();
    const draftId = `dft-pl4-tomb-${now}`;
    await expect(
      sendBookingRequest(db, ownerId, projectId, driverProfileId, draftId, draftPayload(now), now),
    ).rejects.toMatchObject({ status: 409, code: "project_deleted" });
    expect(await bookingCountByDraftKey(db, draftId)).toBe(0);
    /* فك القبر حتى لا يتأثر ما بعده (الحالة الأصلية: مشروع حي). */
    await db
      .prepare("UPDATE network_project SET deleted_at = NULL, deleted_by = NULL WHERE id = ?")
      .bind(projectId)
      .run();
  });

  it("السباق المصمم: الفحص يعبر والقبر يسبق الإدراج → الحارس الذري يمنع الصف (409)", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const draftId = `dft-pl4-race-${now}`;
    const delayed = delayedInsertDb(db);
    const attempt = sendBookingRequest(
      delayed,
      ownerId,
      projectId,
      driverProfileId,
      draftId,
      draftPayload(now),
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا قبل التحاق expect به — نمط part3 نفسه. */
    attempt.catch(() => undefined);
    /* الإدراج مؤجَّل — ضع شاهد القبر قبل وصوله. */
    await new Promise(resolve => setTimeout(resolve, INSERT_DELAY_MS / 2));
    await tombstoneProject(db, projectId);
    await expect(attempt).rejects.toMatchObject({ status: 409, code: "project_deleted" });
    expect(await bookingCountByDraftKey(db, draftId)).toBe(0);
    await db
      .prepare("UPDATE network_project SET deleted_at = NULL, deleted_by = NULL WHERE id = ?")
      .bind(projectId)
      .run();
  });

  it("هوية الطالب معلّمة محذوفة (خطوة 1 من الحذف) → الحارس الذري يمنع الصف (409)", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const draftId = `dft-pl4-idn-${now}`;
    const delayed = delayedInsertDb(db);
    const attempt = sendBookingRequest(
      delayed,
      ownerId,
      projectId,
      driverProfileId,
      draftId,
      draftPayload(now),
      now,
    );
    /* تثبيت السباق (أمر live-trial-round1 29/12): معالج فوري يعلّم
     * الرفض متوقعًا قبل التحاق expect به — نمط part3 نفسه. */
    attempt.catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, INSERT_DELAY_MS / 2));
    /* علامة الحذف على الهوية فقط (المشروع ما زال حيًّا) — محاكاة لحظة
     * خطوة (1) من حذف الحساب بين الفحص والإدراج. */
    await db.prepare("UPDATE network_identity SET deleted_at = now() WHERE id = ?").bind(ownerId).run();
    await expect(attempt).rejects.toMatchObject({ status: 409, code: "booking_conflict" });
    expect(await bookingCountByDraftKey(db, draftId)).toBe(0);
    await db.prepare("UPDATE network_identity SET deleted_at = NULL WHERE id = ?").bind(ownerId).run();
  });

  it("التعديل على مشروع مقبّر → 409 والحمولة لم تتغير", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    /* حجز حي أول (المشروع حي الآن). */
    const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
      projectId,
      driverProfileId,
      draftId: `dft-pl4-mod-${now}`,
      draft: draftPayload(now),
    });
    expect(send.status).toBe(201);
    const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
    await tombstoneProject(db, projectId);
    const modifiedDraft = draftPayload(now + DAY);
    await expect(
      modifyBookingRequest(db, ownerId, bookingId, modifiedDraft, Date.now()),
    ).rejects.toMatchObject({ status: 409, code: "project_deleted" });
    const row = await db
      .prepare("SELECT payload_json FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ payload_json: string }>();
    expect(JSON.parse(row!.payload_json).draft.readyFrom).toBe(now + 2 * DAY);
  });
});
