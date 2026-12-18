/**
 * خدمة المحفوظة للعميل (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوة 2): نقاط الخطوة 1 للمحفوظة — القائمة (GET /saved: البطاقة المصغرة
 * وحالة unavailable ووسم «تغيّر السعر» والعدد)، والإزالة idempotent
 * (DELETE)، والتعيين الصريح idempotent (POST {saved} — إعادة استخدام نقطة
 * الموجة 3 نفسها بجسم صريح). التبديل القائم (toggleListingSaved) فوق
 * نقطة النقل نفسها كما هو لسلوك M-09.
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

/** صف المحفوظة — البطاقة المصغرة نفسها وخصوصيتا M-11. */
export interface SavedListingDto {
  id: string;
  listingNo: number;
  title: string;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  showFrom: boolean;
  unitId: string | null;
  unitOther: string | null;
  minQty: string | null;
  areaName: string | null;
  cityName: string;
  publishedAt: number;
  verified: boolean;
  badge: string | null;
  stale: boolean;
  hasImage: boolean;
  coverUrl: string | null;
  delivers: boolean;
  /** «لم يعد متاحاً» — يبقى في مكانه وعليه «أزل». */
  state: "default" | "unavailable";
  /** «تغيّر السعر» — سعر ثابت فقط خلال 7 أيام من الحفظ. */
  priceChanged: boolean;
  /** وقت الحفظ — «الأحدث حفظاً أولاً». */
  savedAt: number;
}

export interface SavedListDto {
  items: SavedListingDto[];
  count: number;
}

/** GET /api/market/v2/saved — قائمة المحفوظة (M-11). */
export function fetchSavedListings(): Promise<SavedListDto> {
  return apiFetch<SavedListDto>("/api/market/v2/saved");
}

/** DELETE /api/market/v2/listing/:id/saved — الإزالة idempotent («أزل»). */
export function removeSavedListing(id: string): Promise<{ saved: boolean; count: number }> {
  return apiFetch<{ saved: boolean; count: number }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/saved`,
    { method: "DELETE" },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** POST /api/market/v2/listing/:id/saved بجسم صريح — تعيين idempotent
 * (إعادة الحفظ من البطاقة بعد إلغائه — «يمكن إعادة الحفظ»). */
export function setSavedListingState(id: string, saved: boolean): Promise<{ saved: boolean; count: number }> {
  return apiFetch<{ saved: boolean; count: number }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/saved`,
    { method: "POST", body: JSON.stringify({ saved }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}
