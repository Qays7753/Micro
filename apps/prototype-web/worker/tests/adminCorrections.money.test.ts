/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ1: استجابتا عرض الحجز
 * (GET /api/admin/booking-view/:ref) وشاشة الحالة A-09
 * (GET /api/admin/delivery-v2/cases/:id) تحملان «من يدفع الأجرة»
 * (codFareMode) بجانب المبالغ ليقرأ المدير «الأجرة ومن يدفعها» — حقل
 * قراءة واحد من صف الحجز نفسه، بلا معادلة ولا تغيير في أي رقم مخزّن.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";

let worker: WorkerInstance;
let refs: WorkerRefs;
let ownerCookie: string;

beforeAll(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "adm-money-admin", email: "adm-money-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("adm-money-admin@example.test")
    .run();
  refs = { worker, adminCookie: admin.cookieHeader };
  const owner = await signInAs(worker, { sub: "adm-money-owner", email: "adm-money-owner@example.test" });
  ownerCookie = owner.cookieHeader;
}, 60_000);

afterAll(async () => {
  await worker.close();
});

describe("إ1 — «من يدفع الأجرة» في استجابتي عرض الحجز وشاشة الحالة", () => {
  it("حجز بتحصيل 20 وأجرة يدفعها المشروع: codFareMode = owner_pays في الاستجابتين، والمبالغ كما كانت", async () => {
    const driver = await createApprovedDriver(refs, "adm-money-driver@example.test", "adm-money-driver");
    const bookingId = await setupExecutionPair(
      worker,
      ownerCookie,
      driver.cookie,
      driver.driverProfileId,
      undefined,
      {
        collectionMinor: "20000",
      },
    );
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT booking_no FROM delivery_booking WHERE id = ?")
      .bind(bookingId)
      .first<{ booking_no: number }>();
    const bookingNo = Number(row!.booking_no);

    const view = await apiGet(worker, refs.adminCookie, `/api/admin/booking-view/${bookingNo}`);
    expect(view.status).toBe(200);
    const viewBody = (await view.json()) as {
      booking: {
        codAmountMinor: string | null;
        codReceivedMinor: string | null;
        codFareMode: string | null;
        agreedFareMinor: string | null;
        netMinor: string | null;
      };
    };
    expect(viewBody.booking.codFareMode).toBe("owner_pays");
    expect(viewBody.booking.codAmountMinor).toBe("20000");
    expect(viewBody.booking.netMinor).toBeNull();

    const caseId = `cse-adm-money-${bookingNo}`;
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_side, reason, opened_at, created_at) " +
          "VALUES (?, ?, 'report', 'owner', 'سبب اختبار', ?, ?)",
      )
      .bind(caseId, bookingId, now, now)
      .run();
    const caseView = await apiGet(worker, refs.adminCookie, `/api/admin/delivery-v2/cases/${caseId}`);
    expect(caseView.status).toBe(200);
    const caseBody = (await caseView.json()) as {
      booking: { codFareMode: string | null; codAmountMinor: string | null };
    };
    expect(caseBody.booking.codFareMode).toBe("owner_pays");
    expect(caseBody.booking.codAmountMinor).toBe("20000");
  });
});
