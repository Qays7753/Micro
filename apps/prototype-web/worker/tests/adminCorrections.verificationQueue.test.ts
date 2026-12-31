/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ7: طلبات توثيق المورد لم تكن
 * تظهر بين الصفوف التي تنتظر قراراً في «بانتظارك». صار لها مصدر مستقل
 * `market_verification` من mk_vendor حيث verified_status = 'pending' —
 * استعلام مستقل بترتيبه (الأقدم أولاً) وحدّه، فلا يحجب مئات الموارد
 * الموثّقة حديثاً طلباً معلّقاً قديماً (قائمة adminVerificationList
 * المختلطة تقص إلى 100 بعد الترتيب بالحالة ثم بالأحدث).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const HOUR = 3_600_000;
let worker: WorkerInstance;
let adminCookie: string;
let pendingVendorId: string;

async function awaitingRows() {
  const response = await apiGet(worker, adminCookie, "/api/admin/awaiting");
  expect(response.status).toBe(200);
  return (await response.json()) as {
    rows: {
      id: string;
      type: string;
      typeName: string;
      section: string;
      category: number;
      createdAt: number | null;
      subject: string;
      line: string | null;
      href: string;
      targetId: string;
    }[];
    failed: string[];
  };
}

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "adm-v-admin", email: "adm-v-admin@example.test" }))
    .cookieHeader;
  const vendorCookie = (await signInAs(worker, { sub: "adm-v-vendor", email: "adm-v-vendor@example.test" }))
    .cookieHeader;
  void vendorCookie;
  const db = await rawDb(worker);
  const vendorIdentityId = String(
    (await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("adm-v-vendor@example.test")
      .first<{ id: string }>())!.id,
  );
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'adm-v-admin@example.test'",
    )
    .run();
  const now = Date.now();
  /* الطلب المعلّق: قديم (3 أيام) وبنوع وثيقة السجل التجاري. */
  pendingVendorId = "vnd_adm_v_pending";
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, verified_doc_type, " +
        "trust_level, terms_version, created_at, updated_at) VALUES (?, ?, 'مورد التوثيق المعلّق', 'shop', 'pending', " +
        "'commercial_registry', 'new', '2026-12-16', ?, ?)",
    )
    .bind(pendingVendorId, vendorIdentityId, now - 4 * 24 * HOUR, now - 3 * 24 * HOUR)
    .run();
  /* 105 موارد وُثّقت حديثاً — أكثر من حدّ 100 للقائمة المختلطة. */
  for (let index = 0; index < 105; index += 1) {
    const identityId = `idt_adm_v_verified_${index}`;
    await db
      .prepare(
        "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at) " +
          "VALUES (?, ?, ?, 1, ?, ?, ?)",
      )
      .bind(
        identityId,
        `sub-${identityId}`,
        `${identityId}@example.test`,
        `مورد موثّق ${index}`,
        now - HOUR,
        now - HOUR,
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, verified_doc_type, " +
          "trust_level, terms_version, created_at, updated_at) VALUES (?, ?, ?, 'shop', 'verified', " +
          "'trade_license', 'new', '2026-12-16', ?, ?)",
      )
      .bind(`vnd_adm_v_verified_${index}`, identityId, `مورد موثّق ${index}`, now - HOUR, now - HOUR / 2)
      .run();
  }
}, 60_000);

afterAll(async () => {
  await worker.close();
});

describe("إ7 — «توثيق مورد» صف في «بانتظارك»", () => {
  it("طلب معلّق قديم يظهر رغم 105 موارد وُثّقت حديثاً: الفئة 2، والموضوع اسم المورد، والسطر نوع الوثيقة بالعربي، والرابط تبويب التوثيق", async () => {
    const body = await awaitingRows();
    expect(body.failed).toEqual([]);
    const rows = body.rows.filter(row => row.type === "market.vendor.verification");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      id: `market.vendor.verification:${pendingVendorId}`,
      type: "market.vendor.verification",
      typeName: "توثيق مورد",
      section: "market",
      category: 2,
      deadlineAt: null,
      createdAt: expect.any(Number),
      subject: "مورد التوثيق المعلّق",
      line: "السجل التجاري",
      count: null,
      href: "/admin/market?tab=verification",
      targetId: pendingVendorId,
    });
  });

  it("الأقدم أولاً داخل المصدر، وبعد القرار (رفض بسبب) يختفي الصف", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at) " +
          "VALUES ('idt_adm_v_newer', 'sub-idt_adm_v_newer', 'idt_adm_v_newer@example.test', 1, 'مورد أحدث طلباً', ?, ?)",
      )
      .bind(now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, verified_doc_type, " +
          "trust_level, terms_version, created_at, updated_at) VALUES ('vnd_adm_v_newer', " +
          "'idt_adm_v_newer', 'مورد أحدث طلباً', 'shop', 'pending', " +
          "'trade_license', 'new', '2026-12-16', ?, ?)",
      )
      .bind(now, now)
      .run();
    let rows = (await awaitingRows()).rows.filter(row => row.type === "market.vendor.verification");
    expect(rows.map(row => row.targetId)).toEqual([pendingVendorId, "vnd_adm_v_newer"]);
    expect(rows[0]!.line).toBe("السجل التجاري");
    expect(rows[1]!.line).toBe("رخصة المهن");

    /* رفض الطلب الأقدم بسبب → يختفي من «بانتظارك» وتبقى الواجهة الأحدث. */
    const rejected = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${pendingVendorId}/decision`,
      { decision: "reject", reason: "الصورة غير واضحة" },
    );
    expect(rejected.status).toBe(200);
    rows = (await awaitingRows()).rows.filter(row => row.type === "market.vendor.verification");
    expect(rows.map(row => row.targetId)).toEqual(["vnd_adm_v_newer"]);
  });
});
