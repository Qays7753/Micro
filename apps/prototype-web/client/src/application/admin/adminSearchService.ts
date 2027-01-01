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
    /** أمر تصحيحات الإدارة 31/12/2026 (إ1): من يدفع الأجرة — null بلا تحصيل. */
    codFareMode: "owner_pays" | "driver_deducts" | null;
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
  /** أمر تصحيحات الإدارة 31/12/2026 (إ4): سجل أحداث الحجز للأقدم أولاً. */
  events: {
    id: number;
    actorKind: string;
    eventType: string;
    detailJson: string | null;
    createdAt: number;
  }[];
}

export async function fetchAdminBookingView(ref: string): Promise<AdminBookingViewResponse> {
  return apiFetch<AdminBookingViewResponse>(`/api/admin/booking-view/${encodeURIComponent(ref)}`);
}

/** تسميات حالات الإعلان كما في شاشة مراجعة السوق نفسها — الموجة 8
 * (سوق Micro — أمر wave-8.md الخطوة 1): عرض الإعلان القديم حُذفت مع
 * شاشتها فالشاشة الجديدة /admin/market هي سطح القرار، ويُحدّث التابع في
 * الخطوة 2 مع تحويل بيانات صفحة الشخص إلى mk_*. */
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
 * إيقاف الهوية ورفعه عبر /api/admin/panel. «أوقف السائق» تدفق A-07 نفسه
 * بشاشته. الموجة 8 (الخطوة 1): إيقاف المورد في السوق القديم زال مع
 * نقطة المراجعة القديمة — قرار الإعلان من الشاشة الجديدة /admin/market. */
export async function suspendAdminIdentity(identityId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/panel/identities/${encodeURIComponent(identityId)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** كلمتا التأكيد المكتوبتان لحذف الإدارة (غير كلمتي صاحب الحساب). */
export const ADMIN_DELETE_CONFIRM_WORDS = "حذف الحساب";

/**
 * مركز التحكم (أمر 2/1/2027 — البند 7): حذف حساب موقوف بطلب من صاحبه —
 * المدير وحده، بسبب، وبكلمة «حذف الحساب»، وبالتأكيد الصريح أن صاحب الحساب
 * لا يريد نسخة من بياناته المالية أو استلمها. المدير لا يرى ولا ينزّل
 * تلك البيانات أبداً؛ الخادم يحذف بالكود والعوائق نفسها.
 */
export async function adminDeleteIdentity(
  identityId: string,
  input: { reason: string; confirm: string; financialDataConfirmed: boolean },
): Promise<void> {
  await apiFetch(`/api/admin/panel/identities/${encodeURIComponent(identityId)}/delete`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function liftAdminIdentitySuspension(identityId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/panel/identities/${encodeURIComponent(identityId)}/lift-suspension`, {
    method: "POST",
    body: JSON.stringify({ reason }),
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
