/**
 * لوحة الإدارة — الخطوة 5 (أ.6): خدمة البحث الخدمية العميلية — قراءة
 * الأقسام الثلاثة من نقطة البحث الواحدة GET /api/admin/search، ونقطة
 * الشخص، وعرض الحجز للقراءة، وعرض الإعلان؛ وفي آخرها قرارات صفحة الشخص
 * الثلاثة (الهوية والمورد في السوق) عبر النقاط الخادمية القائمة نفسها
 * بسبب إلزامي. وحدة في بيت application/admin: لا تقرأ ولا تكتب أي سجل
 * مالي، والمسار محمي خادمياً (المدير وحده).
 */

import { apiFetch } from "@/application/network";

/** صف شخص واحد من قسم «أشخاص» في القائمة المنسدلة. */
export interface AdminSearchPersonRow {
  identityId: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
  suspended: boolean;
  /** سطر الصفات: «سائق 1042 · مورد» — أو null. */
  line: string | null;
  exact: boolean;
}

/** صف حجز واحد من قسم «حجوزات». */
export interface AdminSearchBookingRow {
  bookingNo: number;
  bookingId: string;
  status: string;
  projectName: string;
  driverName: string | null;
  /** الحالة الإدارية المفتوحة — تفتح A-09، وإلا عرض الحجز بلا شريط قرار. */
  openCaseId: string | null;
}

/** صف إعلان واحد من قسم «إعلانات». */
export interface AdminSearchListingRow {
  listingId: string;
  title: string;
  status: string;
}

/** استجابة نقطة البحث — الأقسام الثلاثة بحد 5 لكل قسم. */
export interface AdminSearchResponse {
  query: string;
  parsed: { kind: string };
  people: AdminSearchPersonRow[];
  bookings: AdminSearchBookingRow[];
  listings: AdminSearchListingRow[];
  computedAt: number;
}

/** تفسير المدخل كما تراه الواجهة (جدول أ.6) — يطابق تفسير الخادم. */
export function adminSearchKindOf(query: string): "short" | "email" | "phone" | "number" | "name" | "other" {
  const q = query.trim();
  if (q.length < 3) return "short";
  if (q.includes("@")) return "email";
  if (/^07\d+$/.test(q) || /^\+?9627\d+$/.test(q)) return "phone";
  if (/^\d+$/.test(q)) {
    if (q.length === 10 && q.startsWith("07")) return "phone";
    return "number";
  }
  if (/^B-\d+$/i.test(q) || /^lst_[A-Za-z0-9_-]+$/.test(q)) return "number";
  if (/^[\u0600-\u06FF\s\p{L}]+$/u.test(q)) return "name";
  return "other";
}

/** هل يستحق المدخل إرسال بحث؟ (القصير لنص الاسم يُعرض نصه فقط). */
export function adminSearchReady(query: string): boolean {
  const kind = adminSearchKindOf(query);
  return kind !== "short";
}

export async function fetchAdminSearch(query: string, signal?: AbortSignal): Promise<AdminSearchResponse> {
  return apiFetch<AdminSearchResponse>(`/api/admin/search?q=${encodeURIComponent(query)}`, { signal });
}

/** بيانات صفحة الشخص (أ.6). */
export interface AdminPersonResponse {
  isAdmin?: boolean;
  displayName?: string;
  identity?: {
    identityId: string;
    displayName: string;
    email: string;
    phone: string | null;
    createdAt: number;
    suspended: boolean;
    suspendedAt: number | null;
  };
  driver?: { profileId: string; driverNo: number | null; status: string } | null;
  supplier?: { profileId: string; status: string } | null;
  projects?: { id: string; name: string; deliverySuspended: boolean }[];
  listings?: { id: string; title: string; status: string }[];
}

export async function fetchAdminPerson(identityId: string): Promise<AdminPersonResponse> {
  return apiFetch<AdminPersonResponse>(`/api/admin/people/${encodeURIComponent(identityId)}`);
}

/** عرض الحجز للقراءة — الشاشة نفسها بلا شريط قرار (أ.11 البند 5). */
export interface AdminBookingViewResponse {
  booking: {
    bookingId: string;
    bookingNo: number;
    status: string;
    needType: string;
    fullDay: boolean;
    projectName: string;
    agreedFareMinor: string | null;
    offeredFareMinor: string | null;
    codAmountMinor: string | null;
    codReceivedMinor: string | null;
    codHandedAt: number | null;
    codConfirmedAt: number | null;
    netMinor: string | null;
    notCompletedReason: string | null;
    readyFrom: number;
    arrivalStart: number;
    arrivalEnd: number;
    pickupAt: number | null;
    payloadJson: string | null;
    adminNote: string | null;
  };
  owner: { identityId: string; name: string | null; phone: string | null };
  driver: {
    identityId: string;
    profileId: string;
    driverNo: number | null;
    name: string | null;
    phone: string | null;
  };
  openCase: { caseId: string; kind: string } | null;
}

export async function fetchAdminBookingView(ref: string): Promise<AdminBookingViewResponse> {
  return apiFetch<AdminBookingViewResponse>(`/api/admin/booking-view/${encodeURIComponent(ref)}`);
}

/** عرض الإعلان من مراجعة السوق للقراءة (أ.6). */
export interface AdminListingViewResponse {
  listing: {
    id: string;
    title: string;
    status: string;
    revisionStatus: string;
    publishedAt: number | null;
    workCopyJson: string;
    supplierProfileId: string;
    supplierStatus: string | null;
  };
}

export async function fetchAdminListingView(listingId: string): Promise<AdminListingViewResponse> {
  return apiFetch<AdminListingViewResponse>(`/api/admin/listing-view/${encodeURIComponent(listingId)}`);
}

/** تسميات حالات الإعلان كما في شاشة مراجعة السوق نفسها. */
export const ADMIN_LISTING_STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  submitted: "قيد المراجعة",
  changes_requested: "يحتاج تعديلاً",
  rejected: "مرفوض",
  approved_for_publish: "منشور",
  paused: "موقوف من المورد",
  archived: "مؤرشف",
  admin_suspended: "موقوف من الإدارة",
  expired: "منتهي",
};

/** الخطوة 5 (أ.6) — قرارات صفحة الشخص: كلها بالتدفقات الخادمية القائمة
 * نفسها (أ.12) وبسبب إلزامي يتحقق منه الخادم (ADMIN_REASON_MIN = 3):
 * إيقاف الهوية ورفعه عبر /api/admin/panel، وإيقاف المورد في السوق ورفعه
 * عبر نقطة مراجعة السوق القائمة. «أوقف السائق» تدفق A-07 نفسه بشاشته. */
export async function suspendAdminIdentity(identityId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/panel/identities/${encodeURIComponent(identityId)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function liftAdminIdentitySuspension(identityId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/panel/identities/${encodeURIComponent(identityId)}/lift-suspension`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function suspendMarketVendor(
  supplierProfileId: string,
  action: "suspend" | "unsuspend",
  reason: string,
): Promise<void> {
  await apiFetch(`/api/market/review/profile/${encodeURIComponent(supplierProfileId)}`, {
    method: "POST",
    body: JSON.stringify({ action, reason }),
  });
}

/**
 * ثغرة الخطوة 5 (أ.6 — Q129): إلغاء الحجز الإداري — النقطة الخادمية
 * القائمة من الخطوة 2 بنفسها («إلغاء حجز جارٍ بقرار إداري مع سبب») للحجز
 * الجاري حصراً: الخادم يتحقق من السبب (أ.14.4) ويكتب سطر السجل ويبلّغ
 * الطرفين — لا تغيير في منطق الإلغاء الخادمي.
 */
export async function cancelAdminBooking(bookingId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/panel/delivery/requests/${encodeURIComponent(bookingId)}/admin-cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}
