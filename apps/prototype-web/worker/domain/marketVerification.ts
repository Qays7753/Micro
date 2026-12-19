/**
 * توثيق النشاط (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوتان 0 و1؛ المواصفة S-04 والكونسبت §14.4): إرسال وثيقة التوثيق —
 * نوع الوثيقة (السجل التجاري/رخصة المهن — verified_doc_type بترحيل 0036)
 * وصورة مرفوعة بقواعد الرفع القائمة (media_object بغرض market_vendor_document
 * — النوع والحجم محكومان في /api/media نفسها) للمالك حصراً. الحالة
 * verified_status=pending بعد الإرسال؛ المورد الموثّق (verified) لا يعيد
 * الإرسال إلا بعد رفض (يُعاد برفض سبب جديد)؛ الوثيقة نفسها لا تُعاد من أي
 * قراءة (§23.14 — لا رابط بعد الإرسال). القبول/الرفض لمسار الإدارة
 * (الموجة 7 — notifyVendorFileDecision هناك). مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";

/** نوعا الوثيقة (S-04) — القيم الكانونية المخزنة (ترحيل 0036). */
export type VerificationDocType = "commercial_registry" | "trade_license";

export interface VendorVerificationInput {
  docType: unknown;
  mediaId: unknown;
}

export interface VendorVerificationRow {
  docType: VerificationDocType | null;
  status: "none" | "pending" | "verified" | "rejected";
  /** سبب الرفض كما كتبته الإدارة — يعرض كما هو في S-04. */
  reason: string | null;
}

/** القراءة الحالية — تُعاد ضمن قراءة ملف المورد (نوع الوثيقة والحالة والسبب). */
export async function readVendorVerification(db: Db, vendorId: string): Promise<VendorVerificationRow> {
  const row = await db
    .prepare("SELECT verified_doc_type, verified_status, verified_reason FROM mk_vendor WHERE id = ?")
    .bind(vendorId)
    .first<{
      verified_doc_type: VerificationDocType | null;
      verified_status: "none" | "pending" | "verified" | "rejected";
      verified_reason: string | null;
    }>();
  if (row === null) {
    throw new HttpError(404, "not_found", { reason: "vendor_not_found" });
  }
  return {
    docType: row.verified_doc_type,
    status: row.verified_status,
    reason: row.verified_reason,
  };
}

/** إرسال وثيقة التوثيق — الحالة pending ولا رابط يُعاد أبداً (§23.14). */
export async function submitVendorVerification(
  db: Db,
  vendorId: string,
  input: VendorVerificationInput,
  now: number,
): Promise<VendorVerificationRow> {
  const docType =
    input.docType === "commercial_registry" || input.docType === "trade_license"
      ? (input.docType as VerificationDocType)
      : null;
  if (docType === null) {
    throw new HttpError(400, "verification_invalid", { field: "docType", code: "invalid" });
  }
  if (typeof input.mediaId !== "string" || input.mediaId.trim() === "") {
    throw new HttpError(400, "verification_invalid", { field: "mediaId", code: "required" });
  }
  const mediaId = input.mediaId.trim();
  const vendor = await db
    .prepare("SELECT identity_id, verified_status FROM mk_vendor WHERE id = ?")
    .bind(vendorId)
    .first<{ identity_id: string; verified_status: "none" | "pending" | "verified" | "rejected" }>();
  if (vendor === null) {
    throw new HttpError(404, "not_found", { reason: "vendor_not_found" });
  }
  /* المورد الموثّق لا يعيد الإرسال — الإرسال مرة أخرى بعد الرفض وحده
   * (المواصفة: «أعد الرفع» بعد الرفض؛ pending ينتظر قرار الإدارة). */
  if (vendor.verified_status === "verified" || vendor.verified_status === "pending") {
    throw new HttpError(409, "verification_already_submitted", {
      field: "verifiedStatus",
      code: "invalid_state",
    });
  }
  /* الصورة ملك الحساب نفسه وبغرض وثيقة المورد — وثيقة غير مملوكة أو
   * بغرض آخر لا تُقبل. الرفع نفسه (النوع والحجم) محكوم في /api/media قبل
   * الوصول هنا (قواعد الرفع الملحق 2.3). */
  const media = await db
    .prepare("SELECT id, owner_identity_id, purpose FROM media_object WHERE id = ?")
    .bind(mediaId)
    .first<{ id: string; owner_identity_id: string; purpose: string }>();
  if (media === null) {
    throw new HttpError(400, "verification_invalid", { field: "mediaId", code: "not_found" });
  }
  if (media.owner_identity_id !== vendor.identity_id || media.purpose !== "market_vendor_document") {
    throw new HttpError(400, "verification_invalid", { field: "mediaId", code: "not_owned" });
  }
  await db
    .prepare(
      "UPDATE mk_vendor SET verified_status = 'pending', verified_doc_type = ?, " +
        "verified_media_id = ?, verified_reason = NULL, updated_at = ? WHERE id = ?",
    )
    .bind(docType, mediaId, now, vendorId)
    .run();
  return readVendorVerification(db, vendorId);
}
