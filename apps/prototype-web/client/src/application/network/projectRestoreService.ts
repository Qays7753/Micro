/**
 * أمر «استرجاع المشروع» (1/1/2027): خدمات الاسترجاع لوجه الخادم — معاينة
 * ملف نسخة بيانات المشروع ثم استرجاعه. عقد الاستخدام كعقد الطبقة: لا تخزين
 * محلي هنا إطلاقاً، والنداءان تحويليان (ترويسة x-micro-api)، والأخطاء تعاد
 * ApiError موحدة.
 *
 * الأمان: مفتاح التكرار يصنعه المستدعي مرة لكل ملف ويحتفظ به عبر إعادات
 * المحاولة، فيعيد الخادم نتيجة الطلب نفسه ولا يسترجع مرتين. والملف يُرفض
 * على الهاتف قبل رفعه إن كان أكبر من حد الخادم نفسه (الثابت المشترك).
 */
import { ApiError, apiFetch, type ApiCallOptions } from "./apiClient";
import { PROJECT_RESTORE_FILE_MAX_BYTES } from "@micro-domain/shared/index.js";

/** ما يعرضه الخادم عن الملف قبل التأكيد — الأرقام من صفوف الملف نفسها. */
export interface ProjectRestorePreview {
  projectName: string;
  exportedAt: string | null;
  version: number;
  counts: { operations: number; orders: number; products: number; people: number };
  boxes: Array<{ kind: string; balanceFils: number }>;
  canRestore: boolean;
  reason: string | null;
}

/** نتيجة الاسترجاع — المقادير صادقة من الخادم. */
export interface ProjectRestoreResult {
  ok: boolean;
  projectId: string;
  counts: Record<string, number>;
  restoredAt: number;
}

/** أسباب الرفض المغلقة التي يعيدها الخادم في details.reason. */
export type ProjectRestoreRefusal =
  | "not_micro_file"
  | "file_cut"
  | "file_changed"
  | "newer_version"
  | "file_too_large"
  | "file_broken"
  | "ids_in_use"
  | "project_not_empty";

/** POST /api/account/mange/restore/preview — قراءة بلا كتابة. */
export async function previewProjectRestore(
  fileText: string,
  options: ApiCallOptions = {},
): Promise<ProjectRestorePreview> {
  const response = await apiFetch<{ ok: boolean; preview: ProjectRestorePreview }>(
    "/api/account/mange/restore/preview",
    { method: "POST", body: fileText },
    options,
  );
  return response.preview;
}

/** POST /api/account/mange/restore — بمفتاح تكرار واحد لكل ملف. */
export async function restoreProject(
  fileText: string,
  idempotencyKey: string,
  options: ApiCallOptions = {},
): Promise<ProjectRestoreResult> {
  return apiFetch<ProjectRestoreResult>(
    "/api/account/mange/restore",
    { method: "POST", body: fileText },
    { ...options, idempotencyKey },
  );
}

/** هل حجم الملف بالبايتات داخل حد الاسترجاع المشترك؟ */
export function isWithinRestoreFileBytes(sizeInBytes: number): boolean {
  return Number.isFinite(sizeInBytes) && sizeInBytes >= 0 && sizeInBytes <= PROJECT_RESTORE_FILE_MAX_BYTES;
}

/** سبب الرفض من خطأ النداء، أو null إن لم يكن رفضاً معروفاً. */
export function restoreRefusalOf(error: unknown): ProjectRestoreRefusal | "network" | null {
  if (error instanceof ApiError) {
    const details = error.details as { reason?: string } | undefined;
    if (details?.reason !== undefined && isRefusal(details.reason)) return details.reason;
    if (error.code === "network_error") return "network";
  }
  return null;
}

const REFUSALS: ReadonlySet<string> = new Set<ProjectRestoreRefusal>([
  "not_micro_file",
  "file_cut",
  "file_changed",
  "newer_version",
  "file_too_large",
  "file_broken",
  "ids_in_use",
  "project_not_empty",
]);

function isRefusal(value: string): value is ProjectRestoreRefusal {
  return REFUSALS.has(value);
}

const REFUSAL_MESSAGES: Record<ProjectRestoreRefusal | "network" | "unknown", string> = {
  not_micro_file: "هذا ليس ملف نسخة احتياطية من Micro. اختر الملف الصحيح. لم تتغير بياناتك.",
  file_cut: "هذا الملف غير مكتمل، فقد قُطع أثناء حفظه أو نقله. اختر نسخة أخرى. لم تتغير بياناتك.",
  file_changed: "محتوى هذا الملف تغيّر بعد تنزيله، لذلك لا يمكن استخدامه. اختر نسخة أخرى. لم تتغير بياناتك.",
  newer_version: "هذا الملف من نسخة أحدث من هذا التطبيق. حدّث التطبيق ثم أعد المحاولة. لم تتغير بياناتك.",
  file_too_large: `هذا الملف أكبر من الحد المسموح (${PROJECT_RESTORE_FILE_MAX_BYTES / (1024 * 1024)} ميغابايت). لم تتغير بياناتك.`,
  file_broken: "بيانات هذا الملف غير سليمة، لذلك لا يمكن استرجاعه. لم تتغير بياناتك.",
  ids_in_use:
    "هذا الملف يعود إلى مشروع موجود حالياً، لذلك لا يمكن استرجاعه هنا. احفظ نسخة من ذلك المشروع وامسح بياناته أولاً، ثم أعد المحاولة. لم تتغير بياناتك.",
  project_not_empty:
    "مشروعك الحالي فيه بيانات، لذلك لا يمكن الاسترجاع الآن. احفظ نسخة منها وامسح بيانات المشروع أولاً، ثم أعد المحاولة. لم يتغير شيء.",
  network: "تعذّر الاتصال بالخادم. تحقّق من اتصالك وأعد المحاولة.",
  unknown: "تعذّر الاسترجاع. حاول مرة أخرى.",
};

/** جملة الخطأ للاستخدام في الشاشة: سبب معروف بجملته، وإلا رسالة الخادم
 * العربية إن كانت ApiError (مثل «يتطلب هذا الإجراء تسجيل الدخول»)، وإلا
 * جملة عامة صادقة. */
export function restoreErrorMessage(error: unknown): string {
  const reason = restoreRefusalOf(error);
  if (reason !== null) return restoreRefusalMessage(reason);
  if (error instanceof ApiError && error.message.trim().length > 0) return error.message;
  return restoreRefusalMessage("unknown");
}

/** جملة الرفض من سببه — جملة واحدة لكل سبب. */
export function restoreRefusalMessage(reason: ProjectRestoreRefusal | "network" | "unknown"): string {
  return REFUSAL_MESSAGES[reason];
}
