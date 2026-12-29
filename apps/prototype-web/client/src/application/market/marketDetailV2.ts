/**
 * Market v2 detail services (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوتان 1 و3): خدمات التفاصيل والتواصل
 * للعميل فوق نقاط /api/market/v2/listing/* — التفاصيل العامة (بلا رقم في
 * أي حقل — الرقم من نقطة التواصل وحدها بعد الضغط MK-17)، والمشابهة،
 * وعرض المالك بإحصاءاته، والحفظ، والمشاهدات، والتواصل (بإرسال الكمية
 * اختيارياً)، والبلاغ، ونصيحة الأمان، والوصول. تقرأ ما يعيده الخادم
 * حصراً؛ التخزين المحلي الوحيد في وحدة الرقم المحفوظ المستقلة
 * (marketContactPhone.ts — بنطاق موثق).
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";
import type { BrowseListingCardDto } from "./marketBrowseV2.ts";

/** ساعات التواصل كما يعيدها الخادم (بنية المحرر القانونية). */
export interface ContactHoursDto {
  always: boolean;
  days: string[] | null;
  from: string | null;
  to: string | null;
}

export interface ListingDetailDto {
  id: string;
  listingNo: number;
  title: string;
  subcategoryName: string | null;
  mainCategoryIcon: string | null;
  condition: "new" | "used" | null;
  madeInJordan: boolean;
  publishedAt: number;
  views: number;
  freshness: "needs_confirm" | "temporarily_unavailable" | "busy" | null;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  priceNote: string | null;
  tiers: { fromQty: string; unitPrice: string }[];
  unitId: string | null;
  unitOther: string | null;
  minQty: string | null;
  multiplier: string | null;
  areaName: string | null;
  cityName: string | null; /* سوق-79: قد تغيب المدينة. */
  availability: string | null;
  deliveryMode: string | null;
  deliverCities: { id: number; name: string }[];
  servesCities: { id: number; name: string }[];
  paymentMethods: string[];
  contactHours: ContactHoursDto;
  availableNow: boolean;
  /** ص9: هل المشاهد نفسه أبلغ؟ من الخادم بهوية الجلسة — لا من ذاكرة مشتركة. */
  viewerReported: boolean;
  hasWhatsapp: boolean;
  preferredChannel: "call" | "whatsapp";
  vendor: {
    id: string;
    displayName: string;
    verified: boolean;
    vendorType: string;
    memberSince: number;
    otherPublishedCount: number;
  };
  gallery: { mediaId: string; url: string }[];
  options: {
    id: string;
    name: string;
    price: string | null;
    minQty: string | null;
    availability: string | null;
  }[];
  description: string | null;
  properties: { name: string; value: string }[];
}

export interface OwnerListingDetailDto {
  listing: ListingDetailDto;
  status: string;
  statusReason: string | null;
  stats: {
    days7: { views: number; calls: number; whatsapp: number; saves: number };
    days30: { views: number; calls: number; whatsapp: number; saves: number };
  };
}

export interface ContactResultDto {
  phone: string;
  whatsappPhone: string | null;
  preferredChannel: "call" | "whatsapp";
  message: string;
  /** مهلة «هل وصلت للمورد؟» بالمللي من الإعدادات (M-15 — §12.7). */
  reachabilityAfterMs: number;
}

export type ReportReasonDto = "misleading" | "out_of_scope" | "spam" | "phone_dead" | "fraud" | "other";
export type ReachabilityReasonDto = "no_answer" | "wrong_number" | "unavailable" | "other";

/** التفاصيل العامة — 410 يعني «لم يعد متاحاً» (يُعالج في الصفحة). */
export async function fetchListingDetail(id: string): Promise<ListingDetailDto> {
  return apiFetch<ListingDetailDto>(`/api/market/v2/listing/${encodeURIComponent(id)}`);
}

export async function fetchSimilarListings(id: string): Promise<{ items: BrowseListingCardDto[] }> {
  return apiFetch<{ items: BrowseListingCardDto[] }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/similar`,
  );
}

export async function fetchOwnerListingDetail(id: string): Promise<OwnerListingDetailDto> {
  return apiFetch<OwnerListingDetailDto>(`/api/market/v2/listing/${encodeURIComponent(id)}/owner`);
}

export async function fetchSavedState(id: string): Promise<{ saved: boolean; count: number }> {
  return apiFetch<{ saved: boolean; count: number }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/saved`,
  );
}

export async function toggleListingSaved(id: string): Promise<{ saved: boolean; count: number }> {
  return apiFetch<{ saved: boolean; count: number }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/saved`,
    { method: "POST", body: JSON.stringify({}) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function registerListingView(id: string): Promise<{ views: number }> {
  return apiFetch<{ views: number }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/view`,
    { method: "POST", body: JSON.stringify({}) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function contactListingVendor(
  id: string,
  input: { channel: "call" | "whatsapp"; qty?: number },
): Promise<ContactResultDto> {
  return apiFetch<ContactResultDto>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/contact`,
    { method: "POST", body: JSON.stringify(input) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function reportListingV2(
  id: string,
  input: { reason: ReportReasonDto; details?: string },
): Promise<{ submitted: boolean }> {
  return apiFetch<{ submitted: boolean }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/report`,
    { method: "POST", body: JSON.stringify(input) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function fetchSafetyState(): Promise<{ acknowledgedAt: number | null }> {
  return apiFetch<{ acknowledgedAt: number | null }>("/api/market/v2/safety");
}

export async function acknowledgeSafetyV2(): Promise<{ acknowledgedAt: number | null }> {
  return apiFetch<{ acknowledgedAt: number | null }>(
    "/api/market/v2/safety/ack",
    { method: "POST", body: JSON.stringify({}) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function submitReachabilityV2(
  id: string,
  input: { answer: "yes" | "no"; reason?: ReachabilityReasonDto },
): Promise<{ submitted: boolean }> {
  return apiFetch<{ submitted: boolean }>(
    `/api/market/v2/listing/${encodeURIComponent(id)}/reachability`,
    { method: "POST", body: JSON.stringify(input) },
    { idempotencyKey: newIdempotencyKey() },
  );
}
