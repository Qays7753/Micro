/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): خدمات «ابدأ من جديد» لوجه
 * الخادم — تصدير بيانات مانج الخادمية للحساب ثم مسحها بكلمة التأكيد
 * المكتوبة نفسها وهضم التصدير (التصدير أولاً — النمط الصادق نفسه الذي
 * يمشي عليه حذف المشروع — وأمر دفعة السيرفر 30/12/2026 غيّر التأكيد إلى
 * اسم المشروع المكتوب وأبقى صف المشروع واسمه بعد المسح). عقد الاستخدام
 * كعقد الطبقة: لا تخزين محلي
 * هنا إطلاقاً، والنداءان تحويليان (ترويسة x-micro-api + مفتاح تكرار
 * قابل للتمرير عند الحاجة)، والأخطاء تعاد ApiError موحدة — لا نجاح
 * قبل رد الخادم.
 */

import { apiFetch, newIdempotencyKey, type ApiCallOptions } from "./apiClient";

/** مغلف تصدير بيانات مانج على الخادم — القيم كما أعادها الخادم. */
export interface AccountMangeExport {
  exists: boolean;
  digest?: string;
  envelope?: Record<string, unknown>;
}

/** نتيجة مسح بيانات مانج على الخادم — المقادير صادقة من الخادم. */
export interface AccountMangeReset {
  ok: boolean;
  alreadyClean?: boolean;
  deleted?: Record<string, number>;
  deletedAt?: number;
}

/** GET /api/account/mange/export — مغلف بيانات الحساب الخادمية وهضمه. */
export async function exportAccountMange(options: ApiCallOptions = {}): Promise<AccountMangeExport> {
  return apiFetch<AccountMangeExport>("/api/account/mange/export", { method: "GET" }, options);
}

/** POST /api/account/mange/reset — «امسح بيانات المشروع» (أمر دفعة السيرفر
 * 30/12/2026 — س1): التأكيد باسم المشروع المكتوب (يتحقق منه الخادم داخل
 * قفل الصف) + هضم نسخة البيانات؛ المشروع واسمه يبقيان بعد المسح. */
export async function resetAccountMange(
  input: { confirmName: string; exportDigest: string | null },
  options: ApiCallOptions = {},
): Promise<AccountMangeReset> {
  return apiFetch<AccountMangeReset>(
    "/api/account/mange/reset",
    {
      method: "POST",
      body: JSON.stringify({
        confirmName: input.confirmName,
        ...(input.exportDigest === null ? {} : { exportDigest: input.exportDigest }),
      }),
    },
    { ...options, idempotencyKey: options.idempotencyKey ?? newIdempotencyKey() },
  );
}

/* ─── 4ج — حذف الحساب ──────────────────────────────────────────────── */

/** نتيجة حذف الحساب — العدّ الصادق لما حُذف وما بقي ولمن. */
export interface AccountDeleteResult {
  ok: boolean;
  deleted: Record<string, number>;
  retained: Record<string, unknown>;
  deletedAt: number;
}

/** POST /api/account/delete — كلمة «حذف حسابي» الحرفية + هضم تصدير مانج
 * الحالي (مطلوب فقط إن وُجدت بيانات مانج خادمية — تُجلب من
 * exportAccountMange نفسها قبل النداء). */
export async function deleteAccount(
  confirm: string,
  mangeExportDigest: string | null,
  options: ApiCallOptions = {},
): Promise<AccountDeleteResult> {
  return apiFetch<AccountDeleteResult>(
    "/api/account/delete",
    {
      method: "POST",
      body: JSON.stringify({ confirm, ...(mangeExportDigest === null ? {} : { mangeExportDigest }) }),
    },
    { ...options, idempotencyKey: options.idempotencyKey ?? newIdempotencyKey() },
  );
}
