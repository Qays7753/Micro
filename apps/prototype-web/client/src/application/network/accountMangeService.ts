/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): خدمات «ابدأ من جديد» لوجه
 * الخادم — تصدير بيانات مانج الخادمية للحساب ثم مسحها بكلمة التأكيد
 * المكتوبة نفسها وهضم التصدير (التصدير أولاً — النمط الصادق نفسه الذي
 * يمشي عليه حذف المشروع). عقد الاستخدام كعقد الطبقة: لا تخزين محلي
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

/** POST /api/account/mange/reset — المسح بكلمة «ابدأ من جديد» وهضم التصدير. */
export async function resetAccountMange(
  confirm: string,
  exportDigest: string,
  options: ApiCallOptions = {},
): Promise<AccountMangeReset> {
  return apiFetch<AccountMangeReset>(
    "/api/account/mange/reset",
    {
      method: "POST",
      body: JSON.stringify({ confirm, exportDigest }),
    },
    { ...options, idempotencyKey: options.idempotencyKey ?? newIdempotencyKey() },
  );
}
