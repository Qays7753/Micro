/**
 * خدمة قراءة مركز الإشعارات الواحد (أمر مركز إشعارات واحد 29/12/2026 — ش4):
 * بوابة العميل الوحيدة لمسارات ش1/ش2 على الخادم — الصفحة المؤشّرة والعدّان
 * والتعليم بالمعرّفات أو upTo — بدل نداءَي السوق والتوصيل المنفصلين. ومعها
 * ناشر عدّين صغير: الصفحة تنشر العدّين الجديدين بعد كل تعليم فيصير الجرس
 * يتغيّر فوراً دون إعادة تحميل، والجرس يُشترك فيه ويُعيد الطلب عند الرجوع
 * إلى التطبيق. لا منطق مجال هنا — مجرد نقل أشكال الخادم الحرفية.
 */
import { apiFetch, newIdempotencyKey } from "@/application/network";

/** صف المركز بالشكل الحرفي الذي يعيده الخادم (ش1). */
export interface NotificationCenterRowDto {
  source: "market" | "network";
  id: number;
  type: string;
  payload: Record<string, unknown> | null;
  listingId: string | null;
  targetPath: string;
  readAt: number | null;
  createdAt: number;
  needsAction: boolean;
}

/** العدّان الموحّدان — غير المقروء الكلي و«يتطلب إجراءك». */
export interface NotificationCenterCountsDto {
  unreadCount: number;
  needsActionCount: number;
}

/** صفحة المركز — 30 صفاً بمؤشر القيم الثلاث. */
export interface NotificationCenterPageDto {
  items: NotificationCenterRowDto[];
  counts: NotificationCenterCountsDto;
  nextCursor: string | null;
}

/** GET /api/notifications/center — القراءة الواحدة من الجدولين. */
export async function fetchNotificationCenter(
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<NotificationCenterPageDto> {
  return apiFetch<NotificationCenterPageDto>(
    cursor === null || cursor === undefined
      ? "/api/notifications/center"
      : `/api/notifications/center?cursor=${encodeURIComponent(cursor)}`,
    {},
    { signal },
  );
}

/** GET /api/notifications/center/counts — العدّان للجرس وحده. */
export async function fetchNotificationCenterCounts(
  signal?: AbortSignal,
): Promise<NotificationCenterCountsDto> {
  return apiFetch<NotificationCenterCountsDto>("/api/notifications/center/counts", {}, { signal });
}

/** شكل التعليم — items (1..100 زوج) أو upTo حصراً (ش2). */
export type NotificationCenterReadInput =
  | { items: Array<{ source: NotificationCenterRowDto["source"]; id: number }> }
  | { upTo: number };

/** POST /api/notifications/center/read — الجواب العدّان الجديدان. */
export async function markNotificationCenterRead(
  input: NotificationCenterReadInput,
): Promise<NotificationCenterCountsDto> {
  return apiFetch<NotificationCenterCountsDto>(
    "/api/notifications/center/read",
    { method: "POST", body: JSON.stringify(input) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/* ─── ناشر العدّين: الجرس يتحدّث فور القراءة في الصفحة (ش4) ─────────── */

type CountsListener = (counts: NotificationCenterCountsDto) => void;
const countsListeners = new Set<CountsListener>();

/** اشتراك الجرس — يعيد دالة إلغاء الاشتراك. */
export function subscribeNotificationCenterCounts(listener: CountsListener): () => void {
  countsListeners.add(listener);
  return () => {
    countsListeners.delete(listener);
  };
}

/** نشر العدّين الجديدين (الصفحة بعد كل تعليم أو تحميل). */
export function publishNotificationCenterCounts(counts: NotificationCenterCountsDto): void {
  for (const listener of countsListeners) listener(counts);
}
