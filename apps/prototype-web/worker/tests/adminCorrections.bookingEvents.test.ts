/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ4: تعديل مبلغ الحجز كان يضيّع
 * القديم — modifyBookingRequest يستبدل cod_amount_minor والأجرة المعروضة
 * ويكتب حدث request_modified بلا أي مبلغ. صار الحدث يحمل القديم والجديد
 * لما تغيّر فعلاً فقط (المطلوب من الزبون، والأجرة المعروضة، ومن يدفع
 * الأجرة)، والقيم القديمة تُقرأ داخل القفل نفسه؛ وسجل أحداث الحجز يظهر
 * للمدير في عرض الحجز (events في استجابة GET /api/admin/booking-view/:ref).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { createApprovedDriver, type WorkerRefs } from "./delivery.v2.helpers.ts";
import { putSetting } from "../db/db.ts";

const HOUR = 60 * 60 * 1000;
let worker: WorkerInstance;
let refs: WorkerRefs;
let ownerCookie: string;
let driverProfileId: string;
let projectId: string;

function draftPayload(now: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    needType: "deliver_to_customer",
    from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
    to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
    contactPerson: { name: "سامر", phone: "962790123456" },
    readyFrom: now + 2 * HOUR,
    arrivalStart: now + 2 * HOUR,
    arrivalEnd: now + 6 * HOUR,
    load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
    cod: null,
    notes: null,
    ...overrides,
  };
}

async function sendBooking(cod: { amountMinor: string; fareMode: "owner_pays" | "driver_deducts" } | null) {
  const now = Date.now();
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId: `dft-adm-ev-${now}-${Math.random().toString(16).slice(2, 8)}`,
    draft: draftPayload(now, { cod }),
  });
  expect(send.status).toBe(201);
  return (await send.json()) as { bookingId: string; bookingNo: number };
}

async function modifyEvents(bookingId: string): Promise<Record<string, unknown>[]> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT detail_json FROM delivery_booking_event WHERE booking_id = ? AND event_type = 'request_modified' " +
        "ORDER BY created_at ASC, id ASC",
    )
    .bind(bookingId)
    .all<{ detail_json: string }>();
  return rows.results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
}

beforeAll(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "adm-ev-admin", email: "adm-ev-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("adm-ev-admin@example.test")
    .run();
  refs = { worker, adminCookie: admin.cookieHeader };
  await putSetting(db, "delivery_v2", true, "test", 1);
  const owner = await signInAs(worker, { sub: "adm-ev-owner", email: "adm-ev-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const driver = await createApprovedDriver(refs, "adm-ev-driver@example.test", "adm-ev-driver");
  driverProfileId = driver.driverProfileId;
  const project = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", { name: "مشروع الأحداث" });
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const profile = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "قيس",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(profile.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 للاختبار",
  });
  expect(consent.status).toBe(200);
}, 60_000);

afterAll(async () => {
  await worker.close();
});

describe("إ4 — حدث request_modified يحمل القديم والجديد لما تغيّر فعلاً", () => {
  it("تعديل المطلوب من 20 إلى 15: الحدث يحمل الرقمين وحدهما؛ ثم تعديل العنوان وحده لا يحفظ مبلغاً", async () => {
    const booking = await sendBooking({ amountMinor: "20000", fareMode: "owner_pays" });
    const now = Date.now();
    const modified = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: booking.bookingId,
      draft: draftPayload(now, { cod: { amountMinor: "15000", fareMode: "owner_pays" } }),
    });
    expect(modified.status).toBe(200);
    const [first] = await modifyEvents(booking.bookingId);
    expect(first).toEqual({
      by: "owner",
      changes: { codAmountMinor: { from: "20000", to: "15000" } },
    });

    const addressOnly = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: booking.bookingId,
      draft: draftPayload(now, {
        cod: { amountMinor: "15000", fareMode: "owner_pays" },
        to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 9" },
      }),
    });
    expect(addressOnly.status).toBe(200);
    const [, second] = await modifyEvents(booking.bookingId);
    expect(second).toEqual({ by: "owner" });
  });

  it("تغيير من يدفع الأجرة يُحفظ هو أيضاً؛ والأجرة المعروضة إن تغيّرت", async () => {
    const booking = await sendBooking({ amountMinor: "5000", fareMode: "owner_pays" });
    const now = Date.now();
    const modified = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: booking.bookingId,
      draft: draftPayload(now, { cod: { amountMinor: "5000", fareMode: "driver_deducts" } }),
    });
    expect(modified.status).toBe(200);
    const [event] = await modifyEvents(booking.bookingId);
    expect(event.changes).toEqual({ codFareMode: { from: "owner_pays", to: "driver_deducts" } });
  });

  it("عرض الحجز يعرض سجل أحداثه للمدير: الحدث ومن ومتى وتفاصيله، الأقدم أولاً", async () => {
    const booking = await sendBooking({ amountMinor: "20000", fareMode: "owner_pays" });
    const now = Date.now();
    await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/modify", {
      projectId,
      bookingId: booking.bookingId,
      draft: draftPayload(now, { cod: { amountMinor: "15000", fareMode: "owner_pays" } }),
    });
    const view = await apiGet(worker, refs.adminCookie, `/api/admin/booking-view/${booking.bookingNo}`);
    expect(view.status).toBe(200);
    const body = (await view.json()) as {
      events: { actorKind: string; eventType: string; detailJson: string | null; createdAt: number }[];
    };
    expect(body.events.map(event => event.eventType)).toEqual(["request_sent", "request_modified"]);
    expect(body.events[0].actorKind).toBe("owner");
    expect(typeof body.events[0].createdAt).toBe("number");
    expect(JSON.parse(body.events[1].detailJson ?? "{}")).toEqual({
      by: "owner",
      changes: { codAmountMinor: { from: "20000", to: "15000" } },
    });
  });
});
