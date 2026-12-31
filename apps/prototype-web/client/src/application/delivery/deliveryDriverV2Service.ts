/**
 * خدمة ديليفري v2 — السائق (خطة التسليم الجزء 3أ: السائق، التقديم
 * والقبول): باب واحد لأسطح السائق D-01…D-16 ولوحة الإدارة
 * A-01…A-07. عقد الاستخدام كالبقية: لا كتابة تخزين محلي، وكل قراءة
 * وكتابة عبر الخادم حصرًا بـapiFetch، والأخطاء ApiError موحدة، وكل
 * المسارات فاشلة مغلقة خلف مفتاح `delivery_v2` (مغلق حتى 4ج).
 *
 * الثوابت المشتركة (المحافظات الاثنتا عشرة وأنواع المركبات السبعة)
 * هنا حصرًا لأسطح ديليفري v2 في الواجهة — القوائم المغلقة نفسها التي
 * في الخادم (domain/market.ts وملحق م.1).
 */
import { apiFetch, apiUpload, newIdempotencyKey } from "../network";
import type { DeliveryStringKey } from "./strings";
import { t, tf } from "./strings";

export const DELIVERY_GOVERNORATES = [
  "عمان",
  "إربد",
  "الزرقاء",
  "البلقاء",
  "المفرق",
  "العقبة",
  "جرش",
  "عجلون",
  "مادبا",
  "الكرك",
  "الطفيلة",
  "معان",
] as const;

export const DELIVERY_VEHICLE_TYPES = [
  "motorcycle",
  "sedan",
  "suv",
  "small_van",
  "pickup",
  "large_van",
  "small_truck",
] as const;
export type DeliveryVehicleType = (typeof DELIVERY_VEHICLE_TYPES)[number];

export const DELIVERY_ROUTE_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type DeliveryRouteDay = (typeof DELIVERY_ROUTE_DAYS)[number];

/** نوع المركبة → عنوانه من الكتالوج (م.1). */
export function vehicleTypeLabel(type: DeliveryVehicleType): string {
  return t(`vehicle.${type}` as DeliveryStringKey);
}

/** نوع المركبة → «ما تحمله» (م.1). */
export function vehicleTypeCarries(type: DeliveryVehicleType): string {
  return t(`vehicle.${type}.carries` as DeliveryStringKey);
}

/** المدة النسبية «منذ…» بكلمات الكتالوج (0.5.5 مختصرة لدى الإدارة). */
export function relativeSince(fromMs: number, nowMs: number): string {
  const delta = nowMs > fromMs ? nowMs - fromMs : 0;
  const minutes = (delta - (delta % 60_000)) / 60_000;
  if (minutes < 1) return tf("dur.m1", {});
  if (minutes === 1) return tf("dur.m1", {});
  if (minutes === 2) return tf("dur.m2", {});
  if (minutes < 11) return tf("dur.mn", { N: minutes });
  if (minutes < 60) return tf("dur.m11", { N: minutes });
  const hours = (minutes - (minutes % 60)) / 60;
  if (hours === 1) return tf("dur.h1", {});
  if (hours === 2) return tf("dur.h2", {});
  if (hours < 11) return tf("dur.hn", { N: hours });
  if (hours < 24) return tf("dur.h11", { N: hours });
  const days = (hours - (hours % 24)) / 24;
  if (days === 1) return tf("dur.d1", {});
  if (days === 2) return tf("dur.d2", {});
  if (days < 11) return tf("dur.dn", { N: days });
  return tf("dur.d11", { N: days });
}

/* ─── الأشكال (تعكس الخادم حرفيًا) ─────────────────────────────────────── */

export interface DriverDraftStep1 {
  displayName: string;
  phone: string;
  nationalIdNo: string;
  photoMediaId: string;
}

export interface DriverDraftStep2 {
  vehicleType: DeliveryVehicleType;
  plateNo: string;
}

export interface DriverDraftStep3 {
  evidence: Record<"identity" | "license" | "vehicle_ownership", string>;
}

export interface DriverDraftStep4 {
  homeGovernorate: string;
  homeArea: string;
  servingGovernorates: string[];
}

export interface DriverDraftPrice {
  fromGovernorate: string;
  toGovernorate: string;
  priceMinor: string;
}

export interface DriverDraftRoute {
  fromGovernorate: string;
  toGovernorates: string[];
  days: DeliveryRouteDay[];
  pickupTime: string;
}

export interface DriverDraftStep7 {
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
}

export interface DriverDraft {
  v: 1;
  reached: number;
  s1?: DriverDraftStep1;
  s2?: DriverDraftStep2;
  s3?: DriverDraftStep3;
  s4?: DriverDraftStep4;
  s5?: DriverDraftPrice[];
  s6?: DriverDraftRoute[];
  s7?: DriverDraftStep7;
}

export type DriverApplicationStatus =
  "draft" | "submitted" | "under_review" | "rejected" | "suspended_new" | "approved";

export interface DriverEvidenceView {
  id: string;
  category: "identity" | "license" | "vehicle_ownership";
  status: string;
  mediaId: string;
  expiresAt: number | null;
}

export interface DriverRouteView {
  id: string;
  fromGovernorate: string;
  toGovernorates: string[];
  days: DeliveryRouteDay[];
  pickupTime: string;
  pausedWeek: boolean;
}

export interface DriverPriceView {
  id: string;
  fromGovernorate: string;
  toGovernorate: string;
  priceMinor: string;
}

export interface DriverStateView {
  application: {
    status: DriverApplicationStatus;
    driverNo: number | null;
    reachedStep: number;
    draft: DriverDraft | null;
    submittedAt: number | null;
    resubmittedAt: number | null;
    rejectedReason: string | null;
    fixSteps: number[];
    suspendedReason: string | null;
  } | null;
  profile: {
    displayName: string | null;
    phone: string | null;
    photoMediaId: string | null;
    vehicleType: DeliveryVehicleType | null;
    plateNo: string | null;
    homeGovernorate: string | null;
    homeArea: string | null;
    servingGovernorates: string[];
    fullDayEnabled: boolean;
    fullDayPriceMinor: string | null;
    acceptingNew: boolean;
  };
  evidence: DriverEvidenceView[];
  routes: DriverRouteView[];
  prices: DriverPriceView[];
  pendingChange: {
    id: string;
    fields: Record<string, { before: unknown; after: unknown }>;
    createdAt: number;
  } | null;
  rejectedChangeReason: string | null;
}

/* ─── السائق: التقديم والملف ───────────────────────────────────────────── */

/** D-01/D-02/D-03/D-13 — الحالة الواحدة الكاملة للسائق. */
export async function fetchDeliveryDriverState(signal?: AbortSignal): Promise<DriverStateView> {
  const body = await apiFetch<{ state: DriverStateView }>("/api/delivery-v2/driver", { signal });
  return body.state;
}

/** D-02 — حفظ خطوة (يتحقق ثم يحفظ المسودة في الخادم ثم ينتقل). */
export async function saveDeliveryDriverStep(
  step: number,
  data: Record<string, unknown>,
): Promise<{ driverNo: number; reached: number }> {
  return apiFetch<{ driverNo: number; reached: number }>(
    "/api/delivery-v2/driver/step",
    { method: "POST", body: JSON.stringify({ step, data }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-02.8 — الإرسال النهائي (الموافقتان إلزاميتان). */
export async function submitDeliveryDriverApplication(
  consentMicro: boolean,
  consentPersonal: boolean,
): Promise<{
  driverNo: number;
  resubmitted: boolean;
}> {
  return apiFetch<{ driverNo: number; resubmitted: boolean }>(
    "/api/delivery-v2/driver/submit",
    { method: "POST", body: JSON.stringify({ consentMicro, consentPersonal }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-13 — «أستقبل الطلبات». */
export async function setDeliveryAcceptingNew(accepting: boolean): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/accepting",
    { method: "POST", body: JSON.stringify({ accepting }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-14 — احفظ الأسعار (استبدال كامل، سعر المحافظة إلزامي). */
export async function saveDeliveryDriverPrices(prices: DriverDraftPrice[]): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/prices",
    { method: "POST", body: JSON.stringify({ prices }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-15 — أضف/عدّل خطًا (مع أسعار كل وجهة بلا سعر — إلزامية). */
export async function saveDeliveryDriverRoute(
  route: DriverDraftRoute & {
    routeId?: string;
    prices?: { fromGovernorate: string; toGovernorate: string; priceMinor: string }[];
  },
): Promise<{ routeId: string }> {
  return apiFetch<{ routeId: string }>(
    "/api/delivery-v2/driver/routes",
    { method: "POST", body: JSON.stringify(route) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function deleteDeliveryDriverRoute(routeId: string): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/routes/delete",
    { method: "POST", body: JSON.stringify({ routeId }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-13 — «أخرج هذا الأسبوع» (يعود وحده يوم السبت). */
export async function setDeliveryRouteWeek(routeId: string, paused: boolean): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/routes/week",
    { method: "POST", body: JSON.stringify({ routeId, paused }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-13 — «أين أعمل». */
export async function saveDeliveryWorkArea(patch: DriverDraftStep4): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/area",
    { method: "POST", body: JSON.stringify(patch) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-13 — «يوم كامل». */
export async function saveDeliveryFullDay(enabled: boolean, priceMinor: string | null): Promise<void> {
  await apiFetch(
    "/api/delivery-v2/driver/full-day",
    { method: "POST", body: JSON.stringify({ fullDayEnabled: enabled, fullDayPriceMinor: priceMinor }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** D-16 — «أرسل للمراجعة» (يحل محل أي معلق). */
export async function submitDeliveryProfileEdit(
  fields: Record<string, unknown>,
): Promise<{ changeId: string }> {
  return apiFetch<{ changeId: string }>(
    "/api/delivery-v2/driver/edit",
    { method: "POST", body: JSON.stringify({ fields }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/** رفع صورة/وثيقة بالغرض الصحيح ثم إرجاع معرف الوسائط. */
export async function uploadDeliveryMedia(
  purpose: "driver_photo" | "driver_evidence",
  file: File,
): Promise<{ mediaId: string }> {
  const body = await apiUpload<{ media: { id: string } }>(`/api/media?purpose=${purpose}`, file, {
    idempotencyKey: newIdempotencyKey(),
  });
  return { mediaId: body.media.id };
}

/* ─── الإدارة: A-01…A-07 وA-14 وA-16 ──────────────────────────────────── */

export interface AdminQueueCounts {
  applicationsNew: number;
  applicationsResubmitted: number;
  profileEditsPending: number;
  documentsExpiring: number;
  documentsExpired: number;
  withAdminBookings: number;
  oldestApplicationAt: number | null;
  oldestProfileEditAt: number | null;
}

export async function fetchDeliveryAdminQueue(signal?: AbortSignal): Promise<AdminQueueCounts> {
  const body = await apiFetch<{ queue: AdminQueueCounts }>("/api/admin/delivery-v2/queue", { signal });
  return body.queue;
}

export interface AdminApplicationRow {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  phone: string | null;
  photoMediaId: string | null;
  vehicleType: DeliveryVehicleType | null;
  homeGovernorate: string | null;
  status: DriverApplicationStatus;
  resubmitted: boolean;
  submittedAt: number;
  hasDuplicates: boolean;
}

export interface AdminChangeRow {
  changeId: string;
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  createdAt: number;
}

export async function fetchDeliveryApplications(
  filter: "new" | "resubmitted" | "edits",
  signal?: AbortSignal,
): Promise<{ applications: AdminApplicationRow[]; edits: AdminChangeRow[] }> {
  return apiFetch<{ applications: AdminApplicationRow[]; edits: AdminChangeRow[] }>(
    `/api/admin/delivery-v2/applications?filter=${filter}`,
    { signal },
  );
}

export interface DriverDuplicateDto {
  kind: "national_id_no" | "phone" | "plate_no";
  driverNo: number | null;
  status: DriverApplicationStatus;
}

export interface AdminApplicationDetail {
  driverProfileId: string;
  driverNo: number;
  status: DriverApplicationStatus;
  displayName: string;
  phone: string;
  photoMediaId: string;
  nationalIdNo: string;
  homeGovernorate: string;
  homeArea: string;
  servingGovernorates: string[];
  vehicleType: DeliveryVehicleType;
  plateNo: string;
  evidence: DriverEvidenceView[];
  prices: DriverPriceView[];
  routes: DriverRouteView[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  duplicates: DriverDuplicateDto[];
  changedFields: string[];
  previousRejectReason: string | null;
  resubmitted: boolean;
  submittedAt: number;
}

export async function fetchDeliveryApplication(
  driverProfileId: string,
  signal?: AbortSignal,
): Promise<AdminApplicationDetail> {
  const body = await apiFetch<{ application: AdminApplicationDetail }>(
    `/api/admin/delivery-v2/applications/${driverProfileId}`,
    { signal },
  );
  return body.application;
}

export interface EvidenceDecisionInput {
  evidenceId: string;
  accepted: boolean;
  expiresAt: number | null;
}

export async function acceptDeliveryApplication(
  driverProfileId: string,
  evidence: EvidenceDecisionInput[],
): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/applications/${driverProfileId}/accept`,
    { method: "POST", body: JSON.stringify({ evidence }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function rejectDeliveryApplication(
  driverProfileId: string,
  reason: string,
  fixSteps: number[],
): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/applications/${driverProfileId}/reject`,
    { method: "POST", body: JSON.stringify({ reason, fixSteps }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export interface AdminChangeDetail {
  changeId: string;
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  phone: string | null;
  fields: Record<string, { before: unknown; after: unknown }>;
  evidence: DriverEvidenceView[];
  createdAt: number;
}

export async function fetchDeliveryProfileChange(
  changeId: string,
  signal?: AbortSignal,
): Promise<AdminChangeDetail> {
  const body = await apiFetch<{ change: AdminChangeDetail }>(`/api/admin/delivery-v2/changes/${changeId}`, {
    signal,
  });
  return body.change;
}

export async function acceptDeliveryProfileChange(
  changeId: string,
  evidence: EvidenceDecisionInput[],
): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/changes/${changeId}/accept`,
    { method: "POST", body: JSON.stringify({ evidence }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function rejectDeliveryProfileChange(changeId: string, reason: string): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/changes/${changeId}/reject`,
    { method: "POST", body: JSON.stringify({ reason }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export interface AdminDriverRowDto {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  status: DriverApplicationStatus;
  acceptingNew: boolean;
  ratingAverage: number | null;
  ratingCount: number;
  signals30: number;
}

export async function fetchDeliveryAdminDrivers(
  filter: "approved" | "in_review" | "rejected" | "suspended" | "paused",
  signal?: AbortSignal,
): Promise<AdminDriverRowDto[]> {
  const body = await apiFetch<{ drivers: AdminDriverRowDto[] }>(
    `/api/admin/delivery-v2/drivers?filter=${filter}`,
    { signal },
  );
  return body.drivers;
}

export interface AdminDriverLogDto {
  driverProfileId: string;
  driverNo: number;
  displayName: string;
  phone: string;
  photoMediaId: string | null;
  status: DriverApplicationStatus;
  acceptingNew: boolean;
  suspendedReason: string | null;
  nationalIdNo: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  servingGovernorates: string[];
  vehicleType: DeliveryVehicleType | null;
  plateNo: string | null;
  evidence: DriverEvidenceView[];
  prices: DriverPriceView[];
  routes: DriverRouteView[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  metrics: {
    ratingAverage: number | null;
    ratingCount: number;
    completed: number;
    confirmed: number;
    signals30: number;
    bookings30: number;
    /** أمر تصحيحات الإدارة 31/12/2026 (إ2): الاتجاهان منفصلان بلا رقم سالب،
     * والصافي = صافي شاشة صاحب المشروع (codNetMinor نفسها). */
    owesByProject: {
      projectName: string;
      projectIsOwedMinor: string;
      driverIsOwedMinor: string;
      netMinor: string;
    }[];
  };
  events: {
    id: number;
    actorKind: string;
    eventType: string;
    detailJson: string | null;
    createdAt: number;
  }[];
  bookings: { bookingNo: number; status: string; createdAt: number }[];
  /* 4أ/A-06: التقييمات (مع الاعتراضات ونتائجها)، والإشارات والبلاغات. */
  ratings: {
    bookingNo: number;
    stars: number;
    reasonKey: string | null;
    createdAt: number;
    objectionAt: number | null;
    objectionResolvedAt: number | null;
    removed: boolean;
  }[];
  flags: { kind: string; reason: string | null; bookingNo: number | null; createdAt: number }[];
  reports: {
    bookingNo: number;
    reporterSide: string;
    reason: string | null;
    note: string | null;
    openedAt: number;
    resolvedAt: number | null;
    resolutionNote: string | null;
  }[];
}

export async function fetchDeliveryDriverLog(
  driverProfileId: string,
  signal?: AbortSignal,
): Promise<AdminDriverLogDto> {
  const body = await apiFetch<{ driver: AdminDriverLogDto }>(
    `/api/admin/delivery-v2/drivers/${driverProfileId}`,
    { signal },
  );
  return body.driver;
}

export interface SuspendImpactDto {
  withDriverBookings: number;
  confirmedToCancel: number;
  awaitingToCancel: number;
}

export async function fetchSuspendImpact(
  driverProfileId: string,
  signal?: AbortSignal,
): Promise<SuspendImpactDto> {
  const body = await apiFetch<{ impact: SuspendImpactDto }>(
    `/api/admin/delivery-v2/drivers/${driverProfileId}/suspend-impact`,
    { signal },
  );
  return body.impact;
}

export async function suspendDeliveryDriver(
  driverProfileId: string,
  reason: string,
): Promise<SuspendImpactDto> {
  const body = await apiFetch<{ impact: SuspendImpactDto }>(
    `/api/admin/delivery-v2/drivers/${driverProfileId}/suspend`,
    { method: "POST", body: JSON.stringify({ reason }) },
    { idempotencyKey: newIdempotencyKey() },
  );
  return body.impact;
}

export async function reactivateDeliveryDriver(driverProfileId: string, reason: string): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/drivers/${driverProfileId}/reactivate`,
    { method: "POST", body: JSON.stringify({ reason }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function warnDeliveryDriver(driverProfileId: string, text: string): Promise<void> {
  await apiFetch(
    `/api/admin/delivery-v2/drivers/${driverProfileId}/warn`,
    { method: "POST", body: JSON.stringify({ text }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export interface AdminSearchResultsDto {
  drivers: {
    driverProfileId: string;
    driverNo: number | null;
    displayName: string | null;
    phone: string | null;
    status: DriverApplicationStatus;
  }[];
  bookings: { bookingNo: number; status: string }[];
  projects: { projectId: string; name: string }[];
}

export async function deliveryAdminSearch(
  query: string,
  signal?: AbortSignal,
): Promise<AdminSearchResultsDto> {
  const body = await apiFetch<{ results: AdminSearchResultsDto }>(
    `/api/admin/delivery-v2/search?q=${encodeURIComponent(query)}`,
    { signal },
  );
  return body.results;
}
