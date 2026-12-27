/**
 * خدمات محرر السوق للعميل (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2): كل نقاط الخطوة 1 تحت
 * /api/market/v2/vendor/ — ملف المورد (قراءة وحفظ)، إنشاء المسودة وحفظها
 * وقراءتها للتعديل، إلحاق الصور وحذفها وترتيبها، الإرسال، والسحب إلى
 * المسودات. تقرأ ما يعيده الخادم حصراً؛ قواعد الحقول في marketValidation
 * والتصغير على الجهاز في marketImageResize والمسودة المحلية عند الانقطاع
 * في marketEditorDraftLocal (S-06).
 */

import { apiFetch, newIdempotencyKey } from "@/application/network";

/** ساعات التواصل كما يعيدها الخادم (بنية المحرر القانونية). */
export interface EditorContactHours {
  always: boolean;
  days: string[] | null;
  from: string | null;
  to: string | null;
}

/** جسم المحرر كما يُرسل في حفظ المسودة والإرسال — النقص مقبول. */
export interface ListingEditorInput {
  title?: string | null;
  description?: string | null;
  categoryId?: number | null;
  subcategoryId?: number | null;
  kind?: "product" | "service" | null;
  condition?: "new" | "used" | null;
  madeInJordan?: boolean | null;
  propertyValueIds?: number[] | null;
  priceMode?: "fixed" | "tiered" | "from" | "contact" | null;
  price?: string | null;
  priceNote?: string | null;
  unitId?: string | null;
  unitOther?: string | null;
  minQty?: string | null;
  multiplier?: string | null;
  tiers?: { fromQty: string; unitPrice: string }[] | null;
  availability?: string | null;
  options?:
    { name: string; price: string | null; minQty: string | null; availability: string | null }[] | null;
  cityId?: number | null;
  areaId?: number | null;
  deliveryMode?: "deliver" | "pickup" | null;
  deliverCityIds?: number[] | null;
  servesCityIds?: number[] | null;
  paymentMethods?: string[] | null;
  contactPhone?: string | null;
  whatsappMode?: "same" | "other" | "none" | null;
  whatsappPhone?: string | null;
  preferredChannel?: "call" | "whatsapp" | null;
  contactHours?: { always: boolean; days?: string[] | null; from?: string | null; to?: string | null } | null;
}

export interface EditorListingDraft {
  id: string;
  listingNo: number;
  status: string;
  revisionStatus: "none" | "pending";
  rejectionReason: string | null;
  publishedAt: number | null;
  hasPendingRevision: boolean;
  title: string | null;
  description: string | null;
  categoryId: number | null;
  subcategoryId: number | null;
  kind: "product" | "service" | null;
  condition: "new" | "used" | null;
  madeInJordan: boolean;
  propertyValueIds: number[];
  priceMode: "fixed" | "tiered" | "from" | "contact" | null;
  price: string | null;
  priceNote: string | null;
  unitId: string | null;
  unitOther: string | null;
  minQty: string | null;
  multiplier: string | null;
  tiers: { fromQty: string; unitPrice: string }[];
  availability: string | null;
  options: { name: string; price: string | null; minQty: string | null; availability: string | null }[];
  cityId: number | null;
  areaId: number | null;
  deliveryMode: "deliver" | "pickup" | null;
  deliverCityIds: number[];
  servesCityIds: number[];
  paymentMethods: string[];
  contactPhone: string | null;
  whatsappMode: "same" | "other" | "none" | null;
  whatsappPhone: string | null;
  preferredChannel: "call" | "whatsapp" | null;
  contactHours: EditorContactHours;
}

export interface EditorGalleryItem {
  mediaId: string;
  sort: number;
  kind: "cover" | "gallery";
  url: string;
}

export interface EditorDraftResponse {
  listing: EditorListingDraft;
  gallery: EditorGalleryItem[];
}

export interface VendorProfileDto {
  displayName: string;
  vendorType: string;
  termsVersion: string | null;
  /** M-15: شاهد الإزالة — null للمورد الحي (اختياري للتوافق مع الردود القديمة). */
  removedAt?: number | null;
  verifiedStatus: "none" | "pending" | "verified" | "rejected";
  /** الموجة 6 (S-04): نوع وثيقة التوثيق المرسلة — null قبل الإرسال. */
  verifiedDocType: "commercial_registry" | "trade_license" | null;
  verifiedReason: string | null;
  trustLevel: "new" | "trusted";
  memberSince: number;
}

export interface VendorProfileViewDto {
  vendor: VendorProfileDto | null;
  suggestedDisplayName: string | null;
  terms: { version: string; sections: { title: string; body: string }[] };
  activeListings: number;
  activeListingsLimit: number;
  /** أرقام المورد المتحققة أحدثها أولاً (سوق-14) — زر «انشر» مقابل
   * «أرسل للمراجعة» (المواصفة 3.3). */
  verifiedPhones: string[];
  lastListingTemplate: {
    cityId: number | null;
    areaId: number | null;
    deliveryMode: "deliver" | "pickup" | null;
    deliverCityIds: number[];
    servesCityIds: number[];
    paymentMethods: string[];
    contactPhone: string | null;
    whatsappMode: "same" | "other" | "none" | null;
    whatsappPhone: string | null;
    preferredChannel: "call" | "whatsapp" | null;
    contactHours: EditorContactHours | null;
  } | null;
}

export interface FieldErrorDto {
  field: string;
  code: string;
}

/** خطأ الخادم الشكلي — الأخطاء بالحقول أو رمز واحد. */
export class MarketEditorApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly errors: FieldErrorDto[],
    readonly duplicateOf: { id: string; listingNo: number; title: string } | null,
  ) {
    super(code);
  }
}

function throwEditorApiError(status: number, body: unknown): never {
  const parsed = body as {
    error?: {
      code?: string;
      details?: { errors?: FieldErrorDto[]; listing?: { id: string; listingNo: number; title: string } };
    };
  };
  const code = parsed?.error?.code ?? "unknown";
  const errors = parsed?.error?.details?.errors ?? [];
  const duplicateOf = parsed?.error?.details?.listing ?? null;
  throw new MarketEditorApiError(status, code, errors, duplicateOf);
}

async function editorFetch<T>(path: string, init: RequestInit, idempotency: boolean): Promise<T> {
  /* سوق-1 (أمر المرحلة 1-ب): ترويسة حارس CSRF الخادمي x-micro-api في كل
   * كتابة المحرر — كانت غائبة فيعود الخادم 403 missing_api_header بلا أي
   * رسالة على الشاشة. الترويسة آخر المداخل كي لا يستطيع استدعاءٌ إلغاءها. */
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
    throwEditorApiError(response.status, body);
  }
  return (await response.json()) as T;
}

/** GET /api/market/v2/vendor/profile — الملف والحد وقالب آخر إعلان (S-03/S-08). */
export function fetchVendorProfile(): Promise<VendorProfileViewDto> {
  return apiFetch<VendorProfileViewDto>("/api/market/v2/vendor/profile");
}

/** POST /api/market/v2/vendor/profile — حفظ الملف (S-03). */
export function putVendorProfile(input: {
  displayName: string;
  vendorType: string;
  termsAccepted?: boolean;
}): Promise<{ vendor: VendorProfileDto; termsVersion: string }> {
  return editorFetch("/api/market/v2/vendor/profile", { method: "POST", body: JSON.stringify(input) }, true);
}

/** POST /api/market/v2/vendor/listings — إنشاء المسودة (تقبل النقص). */
export function createEditorDraft(input: ListingEditorInput): Promise<EditorDraftResponse> {
  return editorFetch("/api/market/v2/vendor/listings", { method: "POST", body: JSON.stringify(input) }, true);
}

/** GET /api/market/v2/vendor/listings/:id — المسودة للتعديل. */
export function fetchListingDraft(id: string): Promise<EditorDraftResponse> {
  return apiFetch<EditorDraftResponse>(`/api/market/v2/vendor/listings/${encodeURIComponent(id)}`);
}

/** POST /api/market/v2/vendor/listings/:id — حفظ المسودة (تقبل النقص). */
export function putListingDraft(id: string, input: ListingEditorInput): Promise<EditorDraftResponse> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}`,
    { method: "POST", body: JSON.stringify(input) },
    true,
  );
}

/** POST /api/market/v2/vendor/listings/:id/media — إلحاق صورة مرفوعة. */
export function attachListingPhoto(id: string, mediaId: string): Promise<{ gallery: EditorGalleryItem[] }> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/media`,
    { method: "POST", body: JSON.stringify({ mediaId }) },
    true,
  );
}

/** POST /api/market/v2/vendor/listings/:id/media — حذف صورة. */
export function removeListingPhoto(id: string, mediaId: string): Promise<{ gallery: EditorGalleryItem[] }> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/media`,
    { method: "POST", body: JSON.stringify({ remove: mediaId }) },
    true,
  );
}

/** POST /api/market/v2/vendor/listings/:id/media — ترتيب كامل بالسحب. */
export function reorderListingPhotos(id: string, order: string[]): Promise<{ gallery: EditorGalleryItem[] }> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/media`,
    { method: "POST", body: JSON.stringify({ order }) },
    true,
  );
}

/** رفع بايتات الصورة عبر مسار الوسائط القائم (النوع والحجم في الخادم). */
export async function uploadEditorImage(bytes: Blob, contentType: string): Promise<{ mediaId: string }> {
  /* سوق-1: نفس ترويسة الكتابة وsame-origin — الرفع كتابة تحويلية أيضاً. */
  const response = await fetch("/api/media?purpose=market_listing_media", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": contentType, "x-micro-api": "1" },
    body: bytes,
  });
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throwEditorApiError(response.status, body);
  }
  const body = (await response.json()) as { media: { id: string } };
  return { mediaId: body.media.id };
}

/** POST /api/market/v2/vendor/listings/:id/submit — الإرسال (S-06). */
export function submitListingEditor(id: string): Promise<{
  listing: {
    id: string;
    listingNo: number;
    status: string;
    revisionStatus: "none" | "pending";
    publishedAt: number | null;
  };
}> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/submit`,
    { method: "POST", body: "{}" },
    true,
  );
}

/** POST /api/market/v2/vendor/listings/:id/withdraw — السحب إلى المسودات. */
export function withdrawListingEditor(
  id: string,
): Promise<{ status: string; revisionStatus: "none" | "pending" }> {
  return editorFetch(
    `/api/market/v2/vendor/listings/${encodeURIComponent(id)}/withdraw`,
    { method: "POST", body: "{}" },
    true,
  );
}
