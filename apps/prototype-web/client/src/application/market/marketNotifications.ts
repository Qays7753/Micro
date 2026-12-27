/**
 * خدمة تنبيهات السوق للعميل (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2): قراءة القائمة (GET) مع العددين
 * (شارة الجرس بعدد غير المقروء وشارة «إعلاناتي» بعدد «تحتاج إجراء» — §19.1
 * مستقلة عن قراءة التنبيه)، وتعليم الكل أو المحددة (POST idempotent).
 * مشتقات العرض النقية (التجميع والنصوص) في marketNotificationsView.ts.
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

/** نوع التنبيه — المجموعة المغلقة (الخادم). */
export type MarketNotificationKindDto =
  | "moderation_decision"
  | "vendor_file_decision"
  | "attention_promotion"
  | "listing_freshness_reminder"
  | "listing_expired"
  | "market_report_result";

export interface MarketNotificationDto {
  id: number;
  kind: MarketNotificationKindDto;
  params: Record<string, unknown> | null;
  listingId: string | null;
  readAt: number | null;
  createdAt: number;
}

export interface MarketNotificationsDto {
  items: MarketNotificationDto[];
  unreadCount: number;
  needsAction: number;
}

/** GET /api/market/v2/notifications — القائمة والعددان. */
export function fetchMarketNotifications(signal?: AbortSignal): Promise<MarketNotificationsDto> {
  return apiFetch<MarketNotificationsDto>("/api/market/v2/notifications", {}, { signal });
}

/** POST /api/market/v2/notifications/read — الكل أو المحددة idempotent. */
export function markMarketNotificationsRead(ids: number[] | null): Promise<{ marked: number }> {
  return apiFetch<{ marked: number }>(
    "/api/market/v2/notifications/read",
    { method: "POST", body: JSON.stringify(ids === null ? {} : { ids }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}
