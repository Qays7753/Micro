/**
 * سوق Micro v2 — الموجة 6 (أمر docs/market/orders/wave-6.md الخطوة 1):
 * اختبارا الدالتين النقيتين اللتين يكتبهما مسار الإدارة في الموجة 7 —
 * notifyReportResult (تنبيه المبلّغ بنص 9.2 وتعيين notified_at) و
 * notifyVendorFileDecision (تنبيهَي 9.1) — على قاعدة حقيقية مباشرة (بلا
 * HTTP: مسار الإدارة غير موجود بعد)، مع الدالة النقية
 * notificationTargetPath (وجهات فتح 9.1/9.2) جدولاً.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { notifyReportResult, notifyVendorFileDecision } from "../domain/marketReportResult.ts";
import { notificationTargetPath } from "../domain/marketNotifications.ts";

let worker: WorkerInstance;
let reporterIdentityId: string;
let vendorIdentityId: string;

const NOW = Date.now();

beforeAll(async () => {
  worker = await startWorker();
  await signInAs(worker, { sub: "w6-reporter", email: "w6-reporter@example.test" });
  await signInAs(worker, { sub: "w6-reporter2", email: "w6-reporter2@example.test" });
  await signInAs(worker, { sub: "w6-vendor", email: "w6-vendor@example.test" });
  const db = await rawDb(worker);
  const reporter = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'w6-reporter@example.test'")
    .first<{ id: string }>();
  const vendor = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'w6-vendor@example.test'")
    .first<{ id: string }>();
  reporterIdentityId = reporter!.id;
  vendorIdentityId = vendor!.id;
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES (?, ?, 'مؤسسة النور', 'shop', 'none', 'new', 1, 1)",
    )
    .bind("vnd_w6", vendorIdentityId)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w6_r', 'vnd_w6', 'أكياس نايبون', 'أكياس نايبون', 'published', 'fixed', '2.000', 'kg', ?, ?, ?, ?)",
    )
    .bind(NOW - 2 * 86_400_000, NOW - 2 * 86_400_000, NOW, NOW - 3 * 86_400_000)
    .run();
  /* وثيقة توثيق مرفوعة (بغرض الموجة 6) — لقرار التوثيق. */
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        "('med_w6_doc', 'r2/med_w6_doc', ?, 'market_vendor_document', 'image/jpeg', 4, 'pending', 1)",
    )
    .bind(vendorIdentityId)
    .run();
  await db.prepare("UPDATE mk_vendor SET verified_media_id = 'med_w6_doc' WHERE id = 'vnd_w6'").run();
});

afterAll(async () => {
  await worker.close();
});

async function notifications(): Promise<
  { kind: string; params: string | null; listing_id: string | null; dedupe_key: string | null }[]
> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT kind, params, listing_id, dedupe_key FROM mk_notification ORDER BY id")
    .all<{ kind: string; params: string | null; listing_id: string | null; dedupe_key: string | null }>();
  return rows.results;
}

describe("الموجة 6 — الخطوة 1: notifyReportResult وnotifyVendorFileDecision (دالتان نقيتان)", () => {
  it("notifyReportResult يكتب تنبيه المبلّغ بمعاملات 9.2 ({الرقم} والقرار) ويضبط notified_at — ولا يكرر", async () => {
    const db = await rawDb(worker);
    const inserted = await db
      .prepare(
        "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
          "VALUES (?, 'lst_w6_r', 'misleading', 'action_taken', ?) RETURNING id",
      )
      .bind(reporterIdentityId, NOW)
      .first<{ id: number }>();
    expect(inserted).not.toBeNull();
    const reportId = Number(inserted!.id);

    const first = await notifyReportResult(db, { reportId, decision: "action_taken" }, NOW);
    expect(first.notified).toBe(true);
    /* المكالمتان لا تكرران: notified_at يحكم والتنبيه لا يتكرر. */
    const second = await notifyReportResult(db, { reportId, decision: "action_taken" }, NOW);
    expect(second.notified).toBe(false);

    const rows = await notifications();
    const market = rows.filter(row => row.kind === "market_report_result");
    expect(market).toHaveLength(1);
    const params = JSON.parse(market[0]!.params!) as { listingNo: number; outcome: string };
    /* {الرقم} = رقم الإعلان (listing_no — يبدأ من 20000 بترحيل 0031). */
    expect(params.listingNo).toBe(
      1,
    ); /* القيمة الحية: البذرة تعيد الترقيم بTRUNCATE RESTART IDENTITY بين الاختبارات. */
    expect(params.outcome).toBe("action_taken");
    expect(market[0]!.listing_id).toBe("lst_w6_r");
    expect(market[0]!.dedupe_key).toBe(`mk-report-result:${reportId}`);

    const report = await db
      .prepare("SELECT notified_at, status FROM mk_report WHERE id = ?")
      .bind(reportId)
      .first<{ notified_at: number | null; status: string }>();
    expect(report!.notified_at).not.toBeNull();
    expect(report!.status).toBe("action_taken");
  });

  it("notifyReportResult بقرار no_violation يحمل القرار الآخر (نص 9.2 الثاني)", async () => {
    const db = await rawDb(worker);
    /* بلاغ المبلّغ الثاني — البلاغ واحد لكل إعلان لكل حساب (uq_mk_report_reporter_listing). */
    const secondReporter = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'w6-reporter2@example.test'")
      .first<{ id: string }>();
    const inserted = await db
      .prepare(
        "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
          "VALUES (?, 'lst_w6_r', 'spam', 'no_violation', ?) RETURNING id",
      )
      .bind(secondReporter!.id, NOW)
      .first<{ id: number }>();
    const result = await notifyReportResult(
      db,
      { reportId: Number(inserted!.id), decision: "no_violation" },
      NOW,
    );
    expect(result.notified).toBe(true);
    const rows = (await notifications()).filter(row => row.kind === "market_report_result");
    expect(rows).toHaveLength(2);
    const params = JSON.parse(rows[1]!.params!) as { outcome: string };
    expect(params.outcome).toBe("no_violation");
  });

  it("notifyVendorFileDecision يكتب تنبيهَي 9.1 (القرار في المعاملات) — ولا يكرر للقرار نفسه", async () => {
    const db = await rawDb(worker);
    const rejected = await notifyVendorFileDecision(db, "vnd_w6", "rejected", NOW);
    expect(rejected.notified).toBe(true);
    const again = await notifyVendorFileDecision(db, "vnd_w6", "rejected", NOW);
    expect(again.notified).toBe(false);

    const verified = await notifyVendorFileDecision(db, "vnd_w6", "verified", NOW);
    expect(verified.notified).toBe(true);

    const rows = (await notifications()).filter(row => row.kind === "vendor_file_decision");
    expect(rows).toHaveLength(2);
    expect(JSON.parse(rows[0]!.params!)).toEqual({ decision: "rejected" });
    expect(JSON.parse(rows[1]!.params!)).toEqual({ decision: "verified" });
    expect(rows[0]!.dedupe_key).toContain("vnd_w6");
  });

  it("notificationTargetPath — وجهات فتح 9.1/9.2 بالجدول", () => {
    expect(notificationTargetPath("market_report_result", {}, "lst_w6_r")).toBe("/market/listing/lst_w6_r");
    expect(notificationTargetPath("market_report_result", {}, null)).toBe("/market");
    expect(notificationTargetPath("attention_promotion", {}, null)).toBe("/market/vendor");
    /* سوق-76 (أمر phase4-final): الخادم مثل العميل والدفع — القبول الورقة
     * نفسها، وغيره (رفض/مجهول) مع طلب التوثيق من جديد. */
    expect(notificationTargetPath("vendor_file_decision", { decision: "verified" }, null)).toBe(
      "/market/vendor",
    );
    expect(notificationTargetPath("vendor_file_decision", { decision: "rejected" }, null)).toBe(
      "/market/vendor?verify=1",
    );
    expect(notificationTargetPath("vendor_file_decision", {}, null)).toBe("/market/vendor?verify=1");
    expect(notificationTargetPath("listing_expired", {}, "lst_w6_r")).toBe("/market/vendor?tab=action");
    expect(notificationTargetPath("listing_freshness_reminder", { stage: "day25" }, "lst_w6_r")).toBe(
      "/market/vendor?tab=published",
    );
    expect(notificationTargetPath("listing_freshness_reminder", { stage: "day55" }, "lst_w6_r")).toBe(
      "/market/vendor?tab=action",
    );
    expect(notificationTargetPath("moderation_decision", { decision: "published" }, "lst_w6_r")).toBe(
      "/market/listing/lst_w6_r",
    );
    expect(notificationTargetPath("moderation_decision", { decision: "needs_edit" }, "lst_w6_r")).toBe(
      "/market/vendor?tab=action",
    );
    expect(notificationTargetPath("moderation_decision", { decision: "suspended" }, "lst_w6_r")).toBe(
      "/market/vendor?tab=paused",
    );
  });
});
