/**
 * بلاغ الإعلان (سوق Micro — الموجة 3، أمر docs/market/orders/wave-3.md
 * الخطوة 1؛ الكونسبت §18.1 / مواصفة M-14): نقطة كتابة مسجلة.
 *
 * - الأسباب الستة المغلقة (8.1) — قيم عمود mk_report.reason الكانونية
 *   نفسها؛ «سبب آخر» (other) يُلزم التفاصيل (400 عند غيابها).
 * - مرة واحدة لكل حساب لكل إعلان (§18.1) — الفهرس الفريد في المخطط؛
 *   التكرار يُعاد بلطف 409 لا خطأ خام (نمط «أبلغت عن هذا الإعلان»).
 * - البلاغ لا يغيّر الإعلان بنفسه — صف في mk_report وحسب؛ القرار للإدارة
 *   (موجة 7)، والبلاغ على غير العام يُرفض 410.
 *
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/marketDetailV2.ts.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";

/** الأسباب الستة المغلقة (8.1) — قيم CHECK عمود mk_report.reason. */
export const REPORT_REASONS = ["misleading", "out_of_scope", "spam", "phone_dead", "fraud", "other"] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** التفاصيل الحد الأقصى — سطرا واحداً معقولاً للنص الإضافي. */
const DETAILS_MAX_LENGTH = 2000;

export interface ReportSubmission {
  reason: ReportReason;
  details: string | null;
}

/** تحقق الجسم: السبب من المغلق، و«سبب آخر» يُلزم التفاصيل غير الفارغة. */
export function parseReportSubmission(raw: { reason?: unknown; details?: unknown }): ReportSubmission {
  if (typeof raw.reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(raw.reason)) {
    throw new HttpError(400, "bad_request", { field: "reason" });
  }
  const reason = raw.reason as ReportReason;
  let details: string | null = null;
  if (typeof raw.details === "string" && raw.details.trim() !== "") {
    details = raw.details.trim().slice(0, DETAILS_MAX_LENGTH);
  }
  if (reason === "other" && details === null) {
    throw new HttpError(400, "bad_request", { field: "details", reason: "details_required_for_other" });
  }
  return { reason, details };
}

/** يقدّم البلاغ — 409 بلطف عند تكرار البلاغ نفسه من الحساب نفسه. */
export async function submitListingReport(
  db: Db,
  identityId: string,
  listingId: string,
  submission: ReportSubmission,
  now: number,
): Promise<void> {
  const listing = await db
    .prepare("SELECT l.status, l.vendor_id FROM mk_listing l WHERE l.id = ?")
    .bind(listingId)
    .first<{ status: string; vendor_id: string }>();
  if (listing === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (listing.status !== "published" && listing.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  /* سوق-32 (أمر market-part1): المورد لا يبلّغ عن إعلانه نفسه. */
  const ownRow = await db
    .prepare("SELECT 1 AS ok FROM mk_vendor WHERE id = ? AND identity_id = ?")
    .bind(listing.vendor_id, identityId)
    .first();
  if (ownRow !== null) throw new HttpError(409, "conflict", { reason: "own_listing" });
  const existing = await db
    .prepare("SELECT 1 AS ok FROM mk_report WHERE reporter_identity_id = ? AND listing_id = ?")
    .bind(identityId, listingId)
    .first();
  if (existing !== null) {
    throw new HttpError(409, "conflict", { reason: "already_reported" });
  }
  await db
    .prepare(
      "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(identityId, listingId, submission.reason, submission.details, now)
    .run();
}
