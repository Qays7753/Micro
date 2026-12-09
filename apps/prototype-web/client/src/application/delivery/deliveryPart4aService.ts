/**
 * خدمة ديليفري v2 — الجزء 4أ (الدفعة الثانية): باب واحد لأسطح العميل
 * فوق باب الخادم deliveryV2Part4a.ts — G-08 اقتراح تغيير الاتفاق للطرفين
 * (إنشاء + رد + نسخة أجرة الإرجاع قرار 19)، وD-07 «وافق على الكل»،
 * وO-14 «من يوصّل الطلب؟»، والإدارة: A-10 قرار اعتراض التقييم وA-11
 * الإشارات المتكررة وA-12 الوثائق وA-13 طلبات الطرق.
 *
 * عقد الاستخدام كالبقية: كل قراءة وكتابة عبر الخادم حصرًا بـapiFetch،
 * والأخطاء ApiError موحدة، وكل المسارات فاشلة مغلقة خلف مفتاح delivery_v2
 * (الخادم يرفض 503 عند الإغلاق). الأشكال تعكس الخادم حرفيًا.
 */
import { apiFetch } from "../network";

/* ─── G-08: قسم الاقتراح المفتوح (قراءة تفاصيل الحجز تُرجعه) ─────────── */

export interface OpenProposalView {
  fromSide: "owner" | "driver";
  kind: "price" | "schedule" | "price_schedule" | "return_fare";
  proposedFareMinor: string | null;
  proposedArrivalStart: number | null;
  proposedArrivalEnd: number | null;
  proposedPickupAt: number | null;
  createdAt: number;
  expiresAt: number | null;
}

export interface ProposalReceipt {
  bookingId: string;
  fromSide: "owner" | "driver";
  kind: "price" | "schedule" | "price_schedule" | "return_fare";
  proposedFareMinor: string | null;
  proposedArrivalStart: number | null;
  proposedArrivalEnd: number | null;
  proposedPickupAt: number | null;
  expiresAt: number | null;
}

/** G-08: أرسل الاقتراح — السلك نصًا (unitsMinor)، والمواعيد epoch ms. */
export async function createProposal(
  bookingId: string,
  input: {
    fareMinor?: string;
    arrivalStart?: number;
    arrivalEnd?: number;
    pickupAt?: number;
    returnFare?: boolean;
  },
): Promise<ProposalReceipt> {
  const body = await apiFetch<{ proposal: ProposalReceipt }>(
    `/api/delivery-v2/bookings/${bookingId}/proposal`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return body.proposal;
}

/** G-08: الرد — «وافق» يطبّق فورًا وتُحسب المهل من جديد، و«ارفض» يبقي الأول. */
export async function answerProposal(
  bookingId: string,
  decision: "accept" | "reject",
): Promise<{ kind: string; fromSide: string }> {
  return apiFetch<{ kind: string; fromSide: string }>(
    `/api/delivery-v2/bookings/${bookingId}/proposal-answer`,
    { method: "POST", body: JSON.stringify({ decision }) },
  );
}

/* ─── D-07: «وافق على الكل» — وقت جلب واحد وكل طلب بسعره ─────────────── */

export interface ApproveAllResult {
  results: { bookingId: string; state: string; bookingNo?: number }[];
}

export async function driverApproveAll(
  items: { bookingId: string; priceMinor: string }[],
  pickupAt: number,
): Promise<ApproveAllResult> {
  return apiFetch<ApproveAllResult>("/api/delivery-v2/driver/requests/approve-all", {
    method: "POST",
    body: JSON.stringify({ items, pickupAt }),
  });
}

/* ─── O-14: «من يوصّل الطلب؟» — المفضلون واستعملتهم مؤخراً ───────────── */

export interface DriverPickRow {
  driverProfileId: string;
  displayName: string;
  driverNo: number | null;
  photoMediaId: string | null;
  routePriceMinor: string | null;
}

export interface DriverPickList {
  favorites: DriverPickRow[];
  recent: DriverPickRow[];
}

/** O-14 — بلا غير المتاحين وبلا المستخدم نفسه إن كان سائقًا (الخادم يحرس). */
export async function fetchDriverPickList(projectId: string): Promise<DriverPickList> {
  const body = await apiFetch<DriverPickList>(
    `/api/delivery-v2/driver-picker?projectId=${encodeURIComponent(projectId)}`,
  );
  return body;
}

/* ─── A-10: قرار الإدارة على اعتراض التقييم ───────────────────────────── */

export async function adminRatingDecision(
  caseId: string,
  decision: "remove" | "keep",
  note: string,
): Promise<{ bookingNo: number; removed: boolean }> {
  const body = await apiFetch<{ bookingNo: number; removed: boolean }>(
    `/api/admin/delivery-v2/cases/${caseId}/rating-decision`,
    {
      method: "POST",
      body: JSON.stringify({ decision, note }),
    },
    { idempotencyKey: `admin-rating-decision-${caseId}` },
  );
  return body;
}

/* ─── A-11: الإشارات المتكررة (السائقون والمشاريع) ────────────────────── */

export interface RepeatFlagRow {
  side: "driver" | "project";
  driverProfileId: string | null;
  projectId: string | null;
  name: string;
  driverNo: number | null;
  flags: number;
  bookings: number;
  lastKind: string;
  lastReason: string | null;
  lastAt: number;
}

export async function fetchAdminFlags(): Promise<RepeatFlagRow[]> {
  const body = await apiFetch<{ flags: RepeatFlagRow[] }>("/api/admin/delivery-v2/flags");
  return body.flags;
}

/** A-11 «⋯» → «تجاهل»: يخفي حتى إشارة جديدة. */
export async function adminIgnoreFlags(
  side: "driver" | "project",
  target: { driverProfileId?: string; projectId?: string },
): Promise<{ ignored: number }> {
  return apiFetch<{ ignored: number }>("/api/admin/delivery-v2/flags/ignore", {
    method: "POST",
    body: JSON.stringify({ side, ...target }),
  });
}

/* ─── A-12: الوثائق (المنتهية وتنتهي خلال 30 يوماً) ───────────────────── */

export interface DriverDocumentRow {
  evidenceId: string;
  driverProfileId: string;
  driverNo: number | null;
  driverName: string;
  category: string;
  expiresAt: number;
  expired: boolean;
}

export async function fetchAdminDocuments(): Promise<DriverDocumentRow[]> {
  const body = await apiFetch<{ documents: DriverDocumentRow[] }>("/api/admin/delivery-v2/documents");
  return body.documents;
}

/* ─── A-13: طلبات سائق لطريق (O-03 مجمّعة بالطريق) ───────────────────── */

export interface RouteRequestRow {
  fromGovernorate: string;
  toGovernorate: string;
  requests: number;
  projects: number;
  days: { day: string | null; count: number }[];
  lastRequestAt: number;
  driversOnRoute: number;
}

export async function fetchAdminRouteRequests(): Promise<RouteRequestRow[]> {
  const body = await apiFetch<{ routeRequests: RouteRequestRow[] }>("/api/admin/delivery-v2/route-requests");
  return body.routeRequests;
}
