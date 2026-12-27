/**
 * خدمة ديليفري v2 — الدليل والحجز والرد (خطة التسليم الجزء 3ب): باب واحد
 * لأسطح الجزء (V-01/V-02 للزائر، وO-01…O-16، وD-05/D-06/D-08، وG-09).
 * عقد الاستخدام كالبقية: كل قراءة وكتابة عبر الخادم حصرًا بـapiFetch،
 * والأخطاء ApiError موحدة، وكل المسارات فاشلة مغلقة خلف مفتاح delivery_v2.
 * الأشكال تعكس الخادم حرفيًا (worker/api/deliveryV2Booking.ts).
 */
import { apiFetch } from "../network";
import type { OpenProposalView } from "./deliveryPart4aService";

export interface DirectoryCard {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  vehicleType: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  effectiveRating: number;
  ownRating: number;
  isNewDriver: boolean;
  completedCount: number;
  favorite: boolean;
  isSelf: boolean;
  level: string;
  linePickupTime: string | null;
}

export interface DirectoryResult {
  total: number;
  levels: { level: string; drivers: DirectoryCard[] }[];
  suspension: { suspended: boolean; reason: string | null; suspendedAt: number | null } | null;
}

export interface DriverPublicProfile {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  vehicleType: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  servingGovernorates: string[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  availability: "available" | "paused" | "unavailable";
  phone: string | null;
  routes: {
    id: string;
    fromGovernorate: string;
    toGovernorates: string[];
    days: string[];
    pickupTime: string;
    pausedWeek: boolean;
  }[];
  prices: { fromGovernorate: string; toGovernorate: string; priceMinor: string }[];
  favorite: boolean;
  /** 3د — 2.2.9 كتلة السمعة (من الخادم حصرًا؛ null لغير المتاح). */
  reputation: {
    averageText: string | null;
    ratingCount: number;
    projectCount: number;
    isNew: boolean;
    completedCount: number;
    confirmedEverCount: number;
    driverSinceMonth: string;
  } | null;
}

export interface BookingDraftInput {
  needType: "deliver_to_customer" | "fetch_ready_goods" | "full_day";
  from: { governorate: string; area: string; description: string };
  to: { governorate: string; area: string; description: string };
  contactPerson: { name: string; phone: string } | null;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  load: {
    loadClass: string | null;
    weightBand: string | null;
    pieceCount: number | null;
    description: string | null;
  } | null;
  cod: { amountMinor: string; fareMode: "owner_pays" | "driver_deducts" } | null;
  notes: string | null;
}

export interface DraftAnalysis {
  missingInfo: string[];
  firstBooking: boolean;
  consentRecorded: boolean;
  expectedFareMinor: string | null;
  fareSource: "route_pair" | "inside_home" | "full_day" | null;
}

export interface BookingRow {
  bookingId: string;
  bookingNo: number;
  status: string;
  needType: string;
  fullDay: boolean;
  fromGovernorate: string;
  toGovernorate: string;
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  codAmountMinor: string | null;
  modifiedAt: number | null;
  createdAt: number;
  driverName: string | null;
  projectName: string | null;
  /* 3د — التقييم: نجوم التقييم إن قُيّم ونافذة 48 ساعة (O-09 صف «قيّم»). */
  ratedStars: number | null;
  ratingWindowUntil: number | null;
  /* 3ج — أعمدة مسار التنفيذ والمال في صفوف القوائم (تعكس الخادم حرفيًا). */
  effectiveStatus: string;
  pickupRecordedAt: number | null;
  deliveredAt: number | null;
  failedAt: number | null;
  failureReason: string | null;
  returnedAt: number | null;
  codReceivedMinor: string | null;
  codNotReceivedReason: string | null;
  codRecordedBy: string | null;
  codHandedAt: number | null;
  codConfirmedAt: number | null;
  netMinor: string | null;
  notCompletedReason: string | null;
  statusReason: string | null;
  noShowReportedAt: number | null;
  noShowObjectedAt: number | null;
  noShowSettledAt: number | null;
  closedAt: number | null;
  closedKind: string | null;
}

export interface BookingDetail {
  bookingId: string;
  bookingNo: number;
  /* M-16 (أمر 27/12/2026): معرّف المشروع يعود مع بيانات الحجز من الخادم —
   * أزرار التفاصيل تعمل على مشروع ذلك الحجز لا على تخمين أول مشروع. */
  projectId: string;
  status: string;
  needType: string;
  fullDay: boolean;
  /* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): اسما الفاعلين لأسطر السجل الدائم. */
  driverName: string | null;
  projectName: string;
  draft: {
    from: { governorate: string; area: string; description: string };
    to: { governorate: string; area: string; description: string };
    contactPerson: { name: string; phone: string } | null;
    load: {
      loadClass: string | null;
      weightBand: string | null;
      pieceCount: number | null;
      description: string | null;
    } | null;
    cod: { amountMinor: string; fareMode: string } | null;
    notes: string | null;
  };
  readyFrom: number;
  arrivalStart: number;
  arrivalEnd: number;
  pickupAt: number | null;
  offeredFareMinor: string | null;
  agreedFareMinor: string | null;
  codAmountMinor: string | null;
  codFareMode: string | null;
  modifiedAt: number | null;
  apologyReason: string | null;
  createdAt: number;
  /** 3ج — الحالة المعروضة المشتقة (خطة §3.3 قاعدة 2) و«ثبتت» (قرار 18). */
  effectiveStatus: string;
  noShowSettled: boolean;
  /* 3د — التقييم: إن قُيّم (c14) ونافذته (زر «قيّم {السائق}» c13/c15). */
  ratedStars: number | null;
  ratingWindowUntil: number | null;
  execution: {
    pickupRecordedAt: number | null;
    deliveredAt: number | null;
    failedAt: number | null;
    failureReason: string | null;
    returnedAt: number | null;
    notCompletedReason: string | null;
    statusReason: string | null;
    noShowReportedAt: number | null;
    noShowObjectedAt: number | null;
    noShowSettledAt: number | null;
    closedAt: number | null;
    closedKind: string | null;
    adminNote: string | null;
  };
  money: {
    receivedMinor: string | null;
    notReceivedReason: string | null;
    recordedBy: string | null;
    handedAt: number | null;
    confirmedAt: number | null;
    netMinor: string | null;
  };
  counterpart: {
    kind: "driver" | "project";
    displayName: string | null;
    phone: string | null;
    driverProfileId: string | null;
    driverNo: number | null;
    plateNo: string | null;
    projectName: string | null;
  };
  events: {
    id: number;
    actorKind: string;
    eventType: string;
    detailJson: string | null;
    createdAt: number;
  }[];
  /* 4أ/G-08: القسم المفتوح إن وُجد (2.2.6) — يعرضه الطرفان ويجيب المقابل. */
  openProposal: OpenProposalView | null;
  fullDayOverlap: { projectName: string; start: number; end: number } | null;
  driverStatus: string;
}

export interface BookingContext {
  project: { id: string; name: string; ordinal: number };
  projectsCount: number;
  profile: {
    ownerDisplayName: string | null;
    ownerPhone: string | null;
    location: { governorate: string; area: string; description: string } | null;
    bookingConsentAt: number | null;
  };
  firstBooking: boolean;
  driver: DriverPublicProfile;
}

export async function fetchDirectory(params: {
  from?: string | null;
  to?: string | null;
  day?: string | null;
  vehicle?: string | null;
  favorites?: boolean;
  projectId?: string | null;
  exclude?: string | null;
}): Promise<DirectoryResult> {
  const search = new URLSearchParams();
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.day) search.set("day", params.day);
  if (params.vehicle) search.set("vehicle", params.vehicle);
  if (params.favorites) search.set("favorites", "1");
  if (params.projectId) search.set("projectId", params.projectId);
  if (params.exclude) search.set("exclude", params.exclude);
  return apiFetch<DirectoryResult>(`/api/delivery-v2/directory?${search.toString()}`);
}

export async function fetchDriverEntry(
  driverNo: number,
  projectId?: string | null,
): Promise<{ profile: DriverPublicProfile }> {
  const search = new URLSearchParams();
  if (projectId) search.set("projectId", projectId);
  return apiFetch<{ profile: DriverPublicProfile }>(
    `/api/delivery-v2/directory/entry/${driverNo}${projectId ? `?projectId=${projectId}` : ""}`,
  );
}

export async function fetchDriverProfile(
  driverProfileId: string,
  projectId?: string | null,
): Promise<{ profile: DriverPublicProfile }> {
  const suffix = projectId ? `?projectId=${projectId}` : "";
  return apiFetch<{ profile: DriverPublicProfile }>(
    `/api/delivery-v2/directory/profile/${driverProfileId}${suffix}`,
  );
}

export async function toggleDirectoryFavorite(
  projectId: string,
  driverProfileId: string,
  favorite: boolean,
): Promise<void> {
  await apiFetch("/api/delivery-v2/directory/favorite", {
    method: "POST",
    body: JSON.stringify({ projectId, driverProfileId, favorite }),
  });
}

export async function sendRouteRequest(input: {
  projectId: string;
  fromGovernorate: string;
  toGovernorate: string;
  day: string | null;
}): Promise<{ recentDuplicate: boolean }> {
  return apiFetch<{ recentDuplicate: boolean }>("/api/delivery-v2/route-request", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function fetchBookingContext(
  driverProfileId: string,
  projectId: string,
): Promise<BookingContext> {
  return apiFetch<BookingContext>(
    `/api/delivery-v2/booking/context?driverProfileId=${driverProfileId}&projectId=${projectId}`,
  );
}

export async function saveBookingProfile(input: {
  projectId: string;
  ownerDisplayName?: string;
  ownerPhone?: string;
  location?: { governorate: string; area: string; description: string };
}): Promise<void> {
  await apiFetch("/api/delivery-v2/booking/profile", { method: "POST", body: JSON.stringify(input) });
}

export async function recordBookingConsent(projectId: string, consentText: string): Promise<void> {
  await apiFetch("/api/delivery-v2/booking/consent", {
    method: "POST",
    body: JSON.stringify({ projectId, consentText }),
  });
}

export async function analyzeBookingDraft(input: {
  projectId: string;
  driverProfileId: string;
  draft: BookingDraftInput;
}): Promise<{ analysis: DraftAnalysis }> {
  return apiFetch<{ analysis: DraftAnalysis }>("/api/delivery-v2/booking/analyze", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function sendBookingRequest(input: {
  projectId: string;
  driverProfileId: string;
  draftId: string;
  draft: BookingDraftInput;
}): Promise<{ bookingId: string; bookingNo: number; duplicate: boolean }> {
  return apiFetch<{ bookingId: string; bookingNo: number; duplicate: boolean }>(
    "/api/delivery-v2/booking/send",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function modifyBookingRequest(input: {
  projectId: string;
  bookingId: string;
  draft: BookingDraftInput;
}): Promise<void> {
  await apiFetch("/api/delivery-v2/booking/modify", { method: "POST", body: JSON.stringify(input) });
}

export async function fetchOwnerBookings(
  projectId: string,
  query?: string | null,
): Promise<{
  waitingDecision: BookingRow[];
  upcoming: BookingRow[];
  ended: BookingRow[];
  matched: BookingRow[] | null;
  suspension: { suspended: boolean; reason: string | null; suspendedAt: number | null };
}> {
  const search = new URLSearchParams({ projectId });
  if (query) search.set("q", query);
  return apiFetch(`/api/delivery-v2/bookings?${search.toString()}`);
}

export async function fetchBooking(bookingId: string): Promise<{ booking: BookingDetail }> {
  return apiFetch<{ booking: BookingDetail }>(`/api/delivery-v2/bookings/${bookingId}`);
}

export async function approveBookingPrice(bookingId: string, projectId: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/price-approve`, {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
}

export async function rejectBookingPrice(bookingId: string, projectId: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/price-reject`, {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
}

export async function cancelBooking(
  bookingId: string,
  projectId: string,
  mode: "before_reply" | "after_confirm",
  reasonKey?: string,
): Promise<void> {
  // ديليفري v2 — الجزء 3ج: سبب الإلغاء بعد التأكيد مفتاح من قائمة 11.2.
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ projectId, mode, reasonKey }),
  });
}

export async function fetchDriverRequests(): Promise<{
  newRequests: BookingRow[];
  awaitingOwnerPrice: BookingRow[];
}> {
  return apiFetch("/api/delivery-v2/driver/requests");
}

/** M-10 (أمر 26/12/2026): رئيسية واجهة السائق عند الفتح — «الطلبات» إن وُجد
 * طلب جديد لم يُرد عليه، وإلا «عملي» [المواصفة 9.0 «الفتح»]؛ والموقوف
 * يكمل ما معه (M-38) فالقاعدة نفسها، ومن لم يُقبل بعد فرئيسيته صفحة
 * حالته (لا شريط له أصلاً — «اعرض الشريط للسائق المعتمد فقط»). فشل قراءة
 * الطلبات يعيد «الطلبات» الصادقة (الشريط الظاهر من هناك يوصل البقية). */
export async function driverSurfaceHome(driverStatus: string): Promise<string> {
  if (driverStatus !== "approved" && driverStatus !== "suspended_new") {
    return "/v2/driver/status";
  }
  try {
    const view = await fetchDriverRequests();
    return view.newRequests.length > 0 ? "/v2/driver/requests" : "/v2/driver/work";
  } catch {
    return "/v2/driver/requests";
  }
}

export async function fetchDriverRequestDetail(bookingId: string): Promise<{ booking: BookingDetail }> {
  return apiFetch<{ booking: BookingDetail }>(`/api/delivery-v2/driver/requests/${bookingId}`);
}

export async function driverApproveRequest(
  bookingId: string,
  priceMinor: string,
  pickupAt: number,
): Promise<{ confirmedDirectly: boolean }> {
  return apiFetch<{ confirmedDirectly: boolean }>(`/api/delivery-v2/driver/requests/${bookingId}/approve`, {
    method: "POST",
    body: JSON.stringify({ priceMinor, pickupAt }),
  });
}

export async function driverApologizeRequest(bookingId: string, reason: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/driver/requests/${bookingId}/apologize`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function fetchDriverWork(): Promise<{ work: BookingRow[] }> {
  return apiFetch("/api/delivery-v2/driver/work");
}

export async function suspendProjectDeliveryApi(
  projectId: string,
  reason: string,
): Promise<{ cancelledOpenRequests: number }> {
  return apiFetch<{ cancelledOpenRequests: number }>(`/api/admin/delivery-v2/projects/${projectId}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** أ.14 قرار 3 (لوحة الإدارة — D-009): سبب إعادة الحجز إلزامي (3-300). */
export async function restoreProjectDeliveryApi(projectId: string, reason: string): Promise<void> {
  await apiFetch(`/api/admin/delivery-v2/projects/${projectId}/restore`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}
