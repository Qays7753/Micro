/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ2: تبويب «المبالغ» في سجل السائق
 * (getDriverLog → metrics.owesByProject) كان يجمع المستلم قبل خصم الأجرة
 * (SUM(cod_received_minor))، وصاحب المشروع يرى الصافي. صار يجمع بصف
 * الحجز نفسه عبر codNetMinor التي تستعملها شاشة صاحب المشروع
 * (listOwnerDriverBalances) — لا معادلة ثانية: ما للمشروع على السائق وما
 * للسائق على المشروع منفصلان بلا رقم سالب، وصافي المدير = صافي صاحب
 * المشروع بالفلس.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";
import { getDriverLog } from "../application/delivery/driverAdminDrivers.ts";
import { listOwnerDriverBalances } from "../application/delivery/executionMoney.ts";

let worker: WorkerInstance;
let refs: WorkerRefs;
let ownerCookie: string;
let driverProfileId: string;
let projectId: string;
let bookingIds: string[];

/** يضبط مال حجز مباشرة في صفه: المستلم والأجرة ومن يدفعها (في المسودة
 * كما يقرأه عرض صاحب المشروع) — حجز غير مسوّى (لم يُسلَّم ولم يُؤَد). */
async function setMoney(
  bookingId: string,
  received: string,
  fare: string,
  fareMode: "owner_pays" | "driver_deducts",
): Promise<void> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT payload_json FROM delivery_booking WHERE id = ?")
    .bind(bookingId)
    .first<{ payload_json: string }>();
  const payload = JSON.parse(String(row!.payload_json)) as { draft?: { cod?: unknown } };
  payload.draft = { ...(payload.draft ?? {}), cod: { amountMinor: received, fareMode } };
  await db
    .prepare(
      "UPDATE delivery_booking SET cod_received_minor = ?, agreed_fare_minor = ?, cod_handed_at = NULL, " +
        "cod_confirmed_at = NULL, payload_json = ? WHERE id = ?",
    )
    .bind(received, fare, JSON.stringify(payload), bookingId)
    .run();
}

beforeAll(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "adm-bal-admin", email: "adm-bal-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("adm-bal-admin@example.test")
    .run();
  refs = { worker, adminCookie: admin.cookieHeader };
  const owner = await signInAs(worker, { sub: "adm-bal-owner", email: "adm-bal-owner@example.test" });
  ownerCookie = owner.cookieHeader;
  const driver = await createApprovedDriver(refs, "adm-bal-driver@example.test", "adm-bal-driver");
  driverProfileId = driver.driverProfileId;
  bookingIds = [];
  for (let index = 0; index < 3; index += 1) {
    bookingIds.push(
      await setupExecutionPair(worker, ownerCookie, driver.cookie, driverProfileId, undefined, {
        collectionMinor: "1000",
      }),
    );
  }
  const project = await db
    .prepare("SELECT project_id FROM delivery_booking WHERE id = ?")
    .bind(bookingIds[0])
    .first<{ project_id: string }>();
  projectId = String(project!.project_id);
  /* حجز أ: استلم 20 وأجرته 5 مخصومة → صافي 15 للمشروع.
   * حجز ب: استلم 10 وأجرته 4 يدفعها المشروع → صافي 10 للمشروع.
   * حجز ج: استلم 3 وأجرته 5 مخصومة → صافٍ سالب 2: على المشروع للسائق. */
  await setMoney(bookingIds[0], "20000", "5000", "driver_deducts");
  await setMoney(bookingIds[1], "10000", "4000", "owner_pays");
  await setMoney(bookingIds[2], "3000", "5000", "driver_deducts");
}, 60_000);

afterAll(async () => {
  await worker.close();
});

describe("إ2 — سجل السائق يجمع بـcodNetMinor نفسها التييراها صاحب المشروع", () => {
  it("حجزان موجبان وحجز سالب لمشروع واحد: 25 للمشروع على السائق و2 على المشروع للسائق منفصلين، والصافي 23 = صافي صاحب المشروع بالفلس", async () => {
    const db = await rawDb(worker);
    const log = await getDriverLog(db, driverProfileId);
    expect(log.metrics.owesByProject).toHaveLength(1);
    const entry = log.metrics.owesByProject[0];
    expect(entry.projectIsOwedMinor).toBe("25000");
    expect(entry.driverIsOwedMinor).toBe("2000");
    expect(entry.netMinor).toBe("23000");
    /* لا رقم سالب يصل المدير. */
    expect(entry.projectIsOwedMinor.startsWith("-")).toBe(false);
    expect(entry.driverIsOwedMinor.startsWith("-")).toBe(false);

    const owner = await listOwnerDriverBalances(db, projectId);
    const driverRow = [...owner.drivers, ...owner.negativeDrivers].find(
      row => row.driverProfileId === driverProfileId,
    );
    expect(driverRow?.netMinor).toBe("23000");
    expect(BigInt(entry.netMinor)).toBe(BigInt(driverRow!.netMinor));
  });

  it("بلا معادلة ثانية: صافي المدير لكل مشروع يمرّ من codNetMinor نفسها — أجرة بلا خصم لا تُخصم", async () => {
    const db = await rawDb(worker);
    const { bookingNetMinorOfRow } = await import("../application/delivery/executionMoney.ts");
    const row = await db
      .prepare(
        "SELECT id, booking_no, created_at, payload_json, agreed_fare_minor, cod_received_minor, " +
          "cod_not_received_reason, cod_recorded_by, cod_handed_at, cod_confirmed_at " +
          "FROM delivery_booking WHERE id = ?",
      )
      .bind(bookingIds[1])
      .first<Record<string, unknown>>();
    /* حجز ب: أجرته يدفعها المشروع فلا تُخصم — الصافي هو المستلم 10. */
    expect(bookingNetMinorOfRow(row!)).toBe("10000");
  });
});
