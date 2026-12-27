/**
 * خدمة توثيق النشاط للعميل (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2؛ S-04 والكونسبت §14.4): رفع صورة
 * الوثيقة بقواعد الرفع نفسها (بغرض market_vendor_document — النوع والحجم
 * محكومان في /api/media) وإرسالها (نوع + صورة → verified_status=pending).
 * القراءة «نوع الوثيقة والحالة والسبب» تُعاد ضمن قراءة الملف
 * (fetchVendorProfile — verifiedDocType/verifiedStatus/verifiedReason)؛ لا
 * رابط للوثيقة يُعاد أبداً بعد الإرسال (§23.14).
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

/** نوعا الوثيقة (S-04) — القيم الكانونية. */
export type VerificationDocType = "commercial_registry" | "trade_license";

/** POST /api/media?purpose=market_vendor_document — رفع صورة الوثيقة. */
export async function uploadVendorDocument(bytes: Blob, contentType: string): Promise<{ mediaId: string }> {
  /* سوق-1 (أمر المرحلة 1-ب): ترويسة x-micro-api — الرفع كتابة تحويلية
   * يرفضها حارس CSRF الخادمي بلاها (403 missing_api_header). */
  const response = await fetch("/api/media?purpose=market_vendor_document", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": contentType, "x-micro-api": "1" },
    body: bytes,
  });
  if (!response.ok) {
    throw new Error(`vendor_document_upload_failed:${response.status}`);
  }
  const body = (await response.json()) as { media: { id: string } };
  return { mediaId: body.media.id };
}

/** POST /api/market/v2/vendor/verification — الإرسال (S-04). */
export function submitVendorVerification(input: { docType: VerificationDocType; mediaId: string }): Promise<{
  verification: { docType: VerificationDocType | null; status: string; reason: string | null };
}> {
  return apiFetch(
    "/api/market/v2/vendor/verification",
    { method: "POST", body: JSON.stringify(input) },
    { idempotencyKey: newIdempotencyKey() },
  );
}
