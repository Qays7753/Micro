/**
 * خدمات إعلاناتي للعميل (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 3): كل نقاط الخطوة 1 تحت
 * /api/market/v2/vendor/ — قائمة S-01 (التبويب والبحث) والتحويلات
 * («أكّد التوفر» و«أعد النشر» و«أوقف» و«أعد الإظهار» و«احذف») والتحديث
 * السريع S-02. تقرأ ما يعيده الخادم حصراً؛ مشتقات العرض النقية في
 * marketMyListingsView.ts.
 */

import { newIdempotencyKey } from "@/application/network";

/** صف إعلاناتي كما يعيده الخادم (الحقول الخام — الاشتقاق في ملف العرض). */
export interface MyListingRowDto {
  id: string;
  listingNo: number;
  title: string;
  status: string;
  revisionStatus: "none" | "pending";
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  showFrom: boolean;
  unitId: string | null;
  unitOther: string | null;
  coverUrl: string | null;
  reason: string | null;
  hiddenAt: number | null;
  hideInDays: number | null;
  updatedAt: number;
  stats30: { views: number; contacts: number };
}

export interface MyListingsViewDto {
  vendor: {
    displayName: string;
    vendorType: string;
    verifiedStatus: "none" | "pending" | "verified" | "rejected";
    verifiedReason: string | null;
  };
  activeListings: number;
  activeListingsLimit: number;
  stats30: { published: number; views: number; contacts: number };
  tabs: { published: number; needsAction: number; review: number; drafts: number; paused: number };
  rows: MyListingRowDto[];
}

export interface FieldErrorDto {
  field: string;
  code: string;
}

/** خطأ نقاط إعلاناتي — الأخطاء بالحقول أو رمز واحد. */
export class MyListingsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly errors: FieldErrorDto[],
  ) {
    super(code);
  }
}

async function myListingsFetch<T>(path: string, init: RequestInit, idempotency: boolean): Promise<T> {
  /* سوق-1 (أمر المرحلة 1-ب): ترويسة حارس CSRF الخادمي x-micro-api في كل
   * فعل من «إعلاناتي» (أكّد التوفر، التحديث السريع، أوقف، أعد الإظهار،
   * أعد النشر، احذف) — كانت غائبة فتعود 403 missing_api_header صامتة.
   * التحويل إلى MyListingsApiError باقٍ كما يعتمد عليه محرر الصفحة. */
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      ...(init.headers ?? {}),
      ...(idempotency ? { "idempotency-key": newIdempotencyKey() } : {}),
      "x-micro-api": "1",
    },
  });
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const parsed = body as { error?: { code?: string; details?: { errors?: FieldErrorDto[] } } };
    throw new MyListingsApiError(
      response.status,
      parsed?.error?.code ?? "unknown",
      parsed?.error?.details?.errors ?? [],
    );
  }
  return (await response.json()) as T;
}

/** معرّف التبويب القانوني (المشتق النقي يختار الافتراضي بحسب الأعداد). */
export type MyListingsTabId = "published" | "action" | "review" | "drafts" | "paused";

/** GET /api/market/v2/vendor/listings — قائمة S-01 (التبويب والبحث). يمر عبر
 * myListingsFetch حصراً (لا apiFetch العام) فأخطاؤه MyListingsApiError
 * نفسها — بما فيها 409 vendor_profile_required التي تقف عندها الصفحة
 * على حالة «ابدأ البيع» (خطوة 5: فحوص الواجهة كشفت أن مسار apiFetch
 * العام كان يرمي ApiError فلا يطابق فحص instanceof في الصفحة). */
export function fetchMyListings(tab: MyListingsTabId, query: string | null): Promise<MyListingsViewDto> {
  const params = new URLSearchParams({ tab });
  if (query !== null && query.trim() !== "") params.set("q", query.trim());
  return myListingsFetch(`/api/market/v2/vendor/listings?${params.toString()}`, {}, false);
}

/** نتيجة تحويل واحد كما يعيده الخادم. */
export interface LifecycleResultDto {
  status: string;
  revisionStatus: "none" | "pending";
}

/** POST .../listings/:id/confirm — «أكّد التوفر» (فوري بلا إعادة ترتيب). */
export function confirmListing(id: string): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/confirm`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** POST .../listings/:id/republish — «أعد النشر» (موثوق/غيره). */
export function republishListing(id: string): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/republish`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** POST .../listings/:id/pause — «أوقف» (بعد S-09). */
export function pauseListing(id: string): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/pause`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** POST .../listings/:id/restore — «أعد الإظهار». */
export function restoreListing(id: string): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/restore`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** POST .../listings/:id/delete — «احذف» نهائي بلا تراجع (بعد S-09). */
export function deleteListing(id: string): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/delete`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** جسم التحديث السريع — الحقول المسموحة وحدها (S-02). */
export interface QuickUpdateBody {
  price?: string;
  minQty?: string;
  multiplier?: string;
  availability?: string;
  tiers?: { fromQty: string; unitPrice: string }[];
  options?: { id: string; price: string | null; minQty: string | null; availability: string | null }[];
}

/** POST .../listings/:id/quick-update — التحديث السريع (يسري فوراً). */
export function quickUpdateListing(id: string, body: QuickUpdateBody): Promise<LifecycleResultDto> {
  return myListingsFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/quick-update`,
    { method: "POST", body: JSON.stringify(body) },
    true,
  );
}
