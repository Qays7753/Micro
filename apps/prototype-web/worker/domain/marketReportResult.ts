/**
 * نتائج البلاغات وقرارات التوثيق (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 1؛ المواصفة 9.2 والكونسبت §18.1
 * و§14.4): دالتا نطاق نقيتان تكتبان التنبيهين اللذين يكتبهما مسار
 * الإدارة (الموجة 7 — القبول/الرفض الفعلي هناك) وتُختبران هنا مباشرة:
 * - notifyReportResult: تنبيه المبلّغ بنص 9.2 الحرفي (المتغير {الرقم})
 *   وتضبط mk_report.notified_at — idempotent (التنبيه لا يتكرر: notified_at
 *   ومفتاح dedupe_key الحتمي معاً).
 * - notifyVendorFileDecision: تنبيهَي vendor_file_decision بنصّي 9.1
 *   («وُثّق نشاطك…»/«لم يُقبل التوثيق…») — idempotent بمفتاح حتمي لكل
 *   وثيقة (mediaId) فلا تكرر القرار نفسه.
 * مدخل نقي بلا HTTP — الاستدعاء من مسار الإدارة في الموجة 7.
 */

import type { Db } from "../db/db.ts";
import { insertMarketNotification } from "./marketNotification.ts";
import type { MarketPushNotice } from "../application/market/noticePush.ts";

/** قرار البلاغ كما يُسجَّل في mk_report.status (الموجة 7 يكتبه). */
export type ReportDecision = "action_taken" | "no_violation";

export interface ReportResultInput {
  reportId: number;
  decision: ReportDecision;
}

/** نتيجة واحدة — هل كُتب التنبيه الآن أم كان مكتوباً (idempotent). */
export interface NotifyOutcome {
  notified: boolean;
}

/** تنبيه المبلّغ بنتيجة بلاغه (9.2) ويضبط notified_at — idempotent.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified يُستدعى عند الإدراج
 * الفعلي فقط — جسر الدفع أفضل-جهد وفشله لا يفشل القرار. */
export async function notifyReportResult(
  db: Db,
  input: ReportResultInput,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<NotifyOutcome> {
  const report = await db
    .prepare(
      "SELECT reporter_identity_id, listing_id, notified_at, " +
        "(SELECT l.listing_no FROM mk_listing l WHERE l.id = r2.listing_id) AS listing_no " +
        "FROM mk_report r2 WHERE r2.id = ?",
    )
    .bind(input.reportId)
    .first<{
      /* سوق-20 (أمر market-part1): البلاغ الآلي بلا مبلّغ — لا تنبيه له. */
      reporter_identity_id: string | null;
      listing_id: string;
      notified_at: number | null;
      listing_no: number | null;
    }>();
  if (report === null) {
    return { notified: false };
  }
  if (report.notified_at !== null) {
    /* سبق إبلاغ هذا البلاغ — لا تكرار (idempotent على المكالمتين). */
    return { notified: false };
  }
    if (report.reporter_identity_id === null) {
      /* سوق-20: بلاغ آلي بلا مبلّغ — لا تنبيه، وnotified_at يُضبط كالمعتاد. */
      await db.prepare("UPDATE mk_report SET notified_at = ? WHERE id = ?").bind(now, input.reportId).run();
      return { notified: false };
    }
  const inserted = await insertMarketNotification(
    db,
    {
      identityId: report.reporter_identity_id,
      kind: "market_report_result",
      /* متغيرات 9.2: {الرقم} رقم الإعلان والقرار الذي يحسم النص. */
      params: { listingNo: Number(report.listing_no ?? 0), outcome: input.decision },
      listingId: report.listing_id,
      dedupeKey: `mk-report-result:${input.reportId}`,
    },
    now,
  );
  if (inserted && onNotified !== undefined) {
    onNotified({
      identityId: report.reporter_identity_id,
      kind: "market_report_result",
      params: { listingNo: Number(report.listing_no ?? 0), outcome: input.decision },
      listingId: report.listing_id,
    });
  }
  await db.prepare("UPDATE mk_report SET notified_at = ? WHERE id = ?").bind(now, input.reportId).run();
  return { notified: inserted };
}

/** قرار التوثيق الذي يكتبه مسار الإدارة (الموجة 7). */
export type VendorFileDecision = "verified" | "rejected";

/** تنبيه المورد بقرار توثيقه (9.1) — idempotent لكل وثيقة (mediaId).
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند الإدراج الفعلي فقط. */
export async function notifyVendorFileDecision(
  db: Db,
  vendorId: string,
  decision: VendorFileDecision,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<NotifyOutcome> {
  const vendor = await db
    .prepare("SELECT identity_id, verified_media_id FROM mk_vendor WHERE id = ?")
    .bind(vendorId)
    .first<{ identity_id: string; verified_media_id: string | null }>();
  if (vendor === null || vendor.verified_media_id === null) {
    return { notified: false };
  }
  const inserted = await insertMarketNotification(
    db,
    {
      identityId: vendor.identity_id,
      kind: "vendor_file_decision",
      /* متغير 9.1: القرار الذي يحسم النص (موثّق/لم يُقبل). */
      params: { decision },
      listingId: null,
      dedupeKey: `mk-vendor-file:${vendorId}:${vendor.verified_media_id}:${decision}`,
    },
    now,
  );
  if (inserted && onNotified !== undefined) {
    onNotified({
      identityId: vendor.identity_id,
      kind: "vendor_file_decision",
      params: { decision },
      listingId: null,
    });
  }
  return { notified: inserted };
}
