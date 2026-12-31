/**
 * توثيق المورد للإدارة (سوق Micro — الموجة 7، أمر docs/market/orders/wave-7.md
 * الخطوة 1؛ الكونسبت §14.4 و§23.14): قائمة التوثيق قيد المراجعة (الاسم
 * والنوع ونوع الوثيقة والتاريخ)، وتفاصيل المورد ونوع وثيقته مع صورة الوثيقة
 * برابط موقّع قصير (5 دقائق) يُنشأ عند الطلب للمدير وحده — ولا يُحفظ ولا
 * يُسجل في السجلات (دالة التوليد والتحقق أدناه بلا أي تخزين ولا سطر تدقيق)،
 * وقرار التوثيق ({decision: verify | reject} — السبب إلزامي في الرفض) يكتب
 * verified_status ثم notifyVendorFileDecision بنصّي 9.1 الحرفيين.
 *
 * التوقيع: مفتاح HMAC الطبيعي هنا مفتاح التخزين العشوائي نفسه (r2_key —
 * مقطع 24 بايت غير قابل للتخمين لا يظهر في أي استجابة) — لا بنية أسرار
 * جديدة: الرابط يحمل mediaId وexp وsig = SHA-256(r2_key|mediaId|exp)،
 * والتحقق يعيد اشتقاقه من صف الوسائط نفسه الذي يقرأ البايتات أصلاً، ولا
 * شيء يُخزَّن (عديم الحالة) ولا يُسجل (بلا سطر تدقيق على القراءة — §23.14).
 *
 * أمر دفعة السيرفر 30/12/2026 (س4 — SYS-08): مفتاح توقيع مستقل اختياري
 * `MARKET_DOC_SIGNING_KEY`. إن وُجد فالتوقيع HMAC-SHA256 به على
 * `mediaId|exp` والتحقق به **وحده** (فلا يمكن تبديله بمفتاح التخزين ولا
 * بسر آخر)؛ وإن غاب فالطريقة القائمة كما هي ويُكتب تحذير واحد بلا أي
 * قيمة. شرط المدير ومدة الخمس دقائق كما هما. القيمة لا تُسجَّل ولا تُطبع.
 *
 * مدخل نقي بلا HTTP — الاستدعاء من api/marketAdminV2.ts (المدير وحده)
 * والاختبارات.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { ADMIN_REASON_MIN } from "../auth/admin.ts";
import { sha256Hex, safeEqual } from "../crypto.ts";
import { findMedia } from "../media.ts";
import { hmacSha256Hex } from "./docSigningKey.js";
import { notifyVendorFileDecision, type VendorFileDecision } from "./marketReportResult.ts";
import type { MarketPushNotice } from "../application/market/noticePush.ts";

/** عمر الرابط الموقّع — 5 دقائق (أمر الخطوة 1 حرفياً). */
export const VERIFICATION_DOC_LINK_MS = 5 * 60 * 1000;

/** صف قائمة التوثيق — الاسم والنوع ونوع الوثيقة والتاريخ. */
export interface AdminVerificationRow {
  vendorId: string;
  displayName: string;
  vendorType: string;
  docType: "commercial_registry" | "trade_license" | null;
  submittedAt: number;
  status: "none" | "pending" | "verified" | "rejected";
}

/** تفاصيل توثيق المورد — مع الرابط الموقّع القصير للوثيقة. */
export interface AdminVerificationDetail extends AdminVerificationRow {
  identityId: string;
  memberSince: number;
  trustLevel: "new" | "trusted";
  verifiedReason: string | null;
  /** الرابط الموقّع (5 دقائق) — null حين لا وثيقة. */
  documentUrl: string | null;
}

/** GET /verification — المورد قيد المراجعة أولاً ثم المحسومون حديثاً. */
export async function adminVerificationList(db: Db): Promise<AdminVerificationRow[]> {
  const rows = await db
    .prepare(
      "SELECT id, display_name, vendor_type, verified_doc_type, verified_status, updated_at FROM mk_vendor " +
        "WHERE verified_status IN ('pending', 'verified', 'rejected') " +
        "ORDER BY (verified_status = 'pending') DESC, updated_at DESC LIMIT 100",
    )
    .all<{
      id: string;
      display_name: string;
      vendor_type: string;
      verified_doc_type: "commercial_registry" | "trade_license" | null;
      verified_status: "none" | "pending" | "verified" | "rejected";
      updated_at: number;
    }>();
  return rows.results.map(row => ({
    vendorId: String(row.id),
    displayName: row.display_name,
    vendorType: row.vendor_type,
    docType: row.verified_doc_type,
    submittedAt: Number(row.updated_at),
    status: row.verified_status,
  }));
}

/** الرابط الموقّع القصير للوثيقة — يُنشأ عند الطلب ولا يُخزَّن ولا يُسجَّل.
 * س4 (SYS-08): مع مفتاح التوقيع المستقل يُوقّع HMAC-SHA256 على
 * `mediaId|exp` وحده؛ وبدونه الطريقة القائمة (مشتقة من r2_key). */
async function signedDocumentLink(
  db: Db,
  mediaId: string,
  now: number,
  signingKey: string | null,
): Promise<string | null> {
  const media = await findMedia(db, mediaId);
  if (media === null) return null;
  const exp = now + VERIFICATION_DOC_LINK_MS;
  const sig =
    signingKey === null
      ? await sha256Hex(`${media.r2_key}|${mediaId}|${exp}`)
      : await hmacSha256Hex(signingKey, `${mediaId}|${exp}`);
  return `/api/admin/market-v2/verification/document/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`;
}

/** GET /verification/:vendorId — التفاصيل مع الرابط الموقّع. */
export async function adminVerificationDetail(
  db: Db,
  vendorId: string,
  now: number,
  signingKey: string | null = null,
): Promise<AdminVerificationDetail> {
  const vendor = await db
    .prepare(
      "SELECT id, identity_id, display_name, vendor_type, verified_doc_type, verified_status, " +
        "verified_reason, verified_media_id, trust_level, created_at, updated_at FROM mk_vendor WHERE id = ?",
    )
    .bind(vendorId)
    .first<{
      id: string;
      identity_id: string;
      display_name: string;
      vendor_type: string;
      verified_doc_type: "commercial_registry" | "trade_license" | null;
      verified_status: "none" | "pending" | "verified" | "rejected";
      verified_reason: string | null;
      verified_media_id: string | null;
      trust_level: "new" | "trusted";
      created_at: number;
      updated_at: number;
    }>();
  if (vendor === null) throw new HttpError(404, "not_found", { reason: "vendor_not_found" });
  const documentUrl =
    vendor.verified_media_id === null
      ? null
      : await signedDocumentLink(db, vendor.verified_media_id, now, signingKey);
  return {
    vendorId: String(vendor.id),
    displayName: vendor.display_name,
    vendorType: vendor.vendor_type,
    docType: vendor.verified_doc_type,
    submittedAt: Number(vendor.updated_at),
    status: vendor.verified_status,
    identityId: String(vendor.identity_id),
    memberSince: Number(vendor.created_at),
    trustLevel: vendor.trust_level === "trusted" ? "trusted" : "new",
    verifiedReason: vendor.verified_reason,
    documentUrl,
  };
}

/** التحقق من الرابط الموقّع — عديم الحالة (يشتق التوقيع من صف الوسائط نفسه).
 * س4 (SYS-08): مع مفتاح التوقيع المستقل يُتحقق به **وحده** — فتوقيع
 * الطريقة القديمة (r2_key) وتوقيع بسر آخر يُرفضان؛ وبدونه الطريقة القائمة. */
export async function verifyDocumentLink(
  db: Db,
  mediaId: string,
  exp: number,
  sig: string,
  now: number,
  signingKey: string | null = null,
): Promise<boolean> {
  if (!Number.isSafeInteger(exp) || exp < now) return false;
  if (typeof sig !== "string" || sig.length === 0) return false;
  const media = await findMedia(db, mediaId);
  if (media === null) return false;
  const expected =
    signingKey === null
      ? await sha256Hex(`${media.r2_key}|${mediaId}|${exp}`)
      : await hmacSha256Hex(signingKey, `${mediaId}|${exp}`);
  return safeEqual(expected, sig);
}

/** POST /verification/:vendorId/decision — verify | reject (السبب إلزامي في الرفض). */
export async function decideVendorVerification(
  db: Db,
  vendorId: string,
  decision: "verify" | "reject",
  reason: string | null,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<{ status: "verified" | "rejected"; notified: boolean; reason: string | null }> {
  const vendor = await db
    .prepare("SELECT id, verified_status FROM mk_vendor WHERE id = ?")
    .bind(vendorId)
    .first<{ id: string; verified_status: "none" | "pending" | "verified" | "rejected" }>();
  if (vendor === null) throw new HttpError(404, "not_found", { reason: "vendor_not_found" });
  if (vendor.verified_status !== "pending") {
    /* idempotent: القرار على توثيق ليس قيد المراجعة ← 409 ولا تغيير. */
    throw new HttpError(409, "conflict", { reason: `verified_status_${vendor.verified_status}` });
  }
  let trimmed: string | null = null;
  if (decision === "reject") {
    trimmed = (reason ?? "").trim();
    if (trimmed.length < ADMIN_REASON_MIN) {
      throw new HttpError(400, "bad_request", { field: "reason", code: "required" });
    }
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'rejected', verified_reason = ?, updated_at = ? WHERE id = ?",
      )
      .bind(trimmed, now, vendorId)
      .run();
  } else {
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'verified', verified_reason = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(now, vendorId)
      .run();
  }
  const outcome = await notifyVendorFileDecision(
    db,
    vendorId,
    decision === "verify" ? "verified" : "rejected",
    now,
    onNotified,
  );
  /* أمر تصحيحات الإدارة 31/12/2026 (إ5): السبب الذي حُفظ فعلاً بعد التشذيب —
   * رفض فقط؛ القبول لا يحفظ سبباً. */
  return {
    status: decision === "verify" ? "verified" : "rejected",
    notified: outcome.notified,
    reason: decision === "reject" ? trimmed : null,
  };
}
