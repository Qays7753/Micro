/**
 * خدمة دعوة الشاشة الرئيسية للعميل (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2؛ S-10 والكونسبت §19.1): هل يجب
 * عرض الدعوة (أول إعلان منشور + لم تُعرض/يُرفض) وتسجيل نتيجتها
 * («عُرض/ليس الآن/أضيف» — القيم الثلاث كلها تسدّ إعادة العرض).
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

/** نتيجة تسجيل الدعوة — القيم الكانونية الثلاث. */
export type InstallInviteOutcome = "shown" | "not_now" | "added";

/** GET /api/market/v2/vendor/install-invite — هل يجب عرض S-10 (الموجة 8
 * الخطوة 5 — §19.1/G-05: الحالة المسجلة تعود معه لإذن الإشعارات بعد
 * الإضافة في أول فتح standalone). */
export function fetchInstallInvite(): Promise<{ show: boolean; state: InstallInviteOutcome | null }> {
  return apiFetch<{ show: boolean; state: InstallInviteOutcome | null }>(
    "/api/market/v2/vendor/install-invite",
  );
}

/** POST /api/market/v2/vendor/install-invite — تسجيل النتيجة (idempotent). */
export function recordInstallInviteOutcome(outcome: InstallInviteOutcome): Promise<{ recorded: boolean }> {
  return apiFetch<{ recorded: boolean }>(
    "/api/market/v2/vendor/install-invite",
    { method: "POST", body: JSON.stringify({ outcome }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}
