/**
 * خدمة ديليفري v2 — التنفيذ والإغلاق والمال (خطة التسليم الجزء 3ج): باب
 * واحد لأسطح الجزء (D-10 أوراق السائق الأربع بوقت الجهاز G-07 والاعتراض
 * وتسليم المبلغ، وO-11 أوراق صاحب المشروع و«كل شيء سليم»، وG-06 البلاغ،
 * وO-15 المبالغ والتسوية، وA-08/A-09/A-16 الإدارية) + طابور الانقطاع
 * للخطوات الأربع: تُحفظ على الهاتف بوقت الضغط وتُرسل وحدها عند عودة
 * الاتصال بوقتها الأصلي، والرفض الخادمي (مثلاً أُلغي الحجز) يُعرض
 * صادقًا ولا يُعاد إرساله.
 */
import { apiFetch, ApiError } from "../network";
import { systemClock } from "@/application/time/clock";
import {
  browserOfflineOutboxStorage,
  type OutboxEntry,
  type OfflineSheetKind,
  type OfflineOutboxStorage,
} from "@/storage/delivery/offlineOutboxStorage";

/* ─── الأشكال (تعكس الخادم حرفيًا — worker/api/deliveryV2Execution.ts) ──── */

export interface ExecutionBookingRow {
  bookingId: string;
  bookingNo: number;
  status: string;
  effectiveStatus: string;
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
  codReceivedMinor: string | null;
  codNotReceivedReason: string | null;
  codRecordedBy: string | null;
  codHandedAt: number | null;
  codConfirmedAt: number | null;
  codFareMode: "owner_pays" | "driver_deducts" | null;
  netMinor: string | null;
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
  driverName: string | null;
  projectName: string | null;
  createdAt: number;
}

export interface ExecutionBookingDetail extends ExecutionBookingRow {
  draft: {
    from: { governorate: string; area: string; description: string };
    to: { governorate: string; area: string; description: string };
    contactPerson: { name: string; phone: string } | null;
    cod: { amountMinor: string; fareMode: string } | null;
    notes: string | null;
  };
  apologyReason: string | null;
  counterpart: {
    kind: "driver" | "project";
    displayName: string | null;
    phone: string | null;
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
}

export interface DriverBalanceSummary {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  netMinor: string;
  bookingsCount: number;
}

export interface OwnerBalances {
  totalMinor: string;
  driversCount: number;
  drivers: DriverBalanceSummary[];
  negativeDrivers: DriverBalanceSummary[];
  recentlySettled: BookingMoneyRow[];
}

export interface BookingMoneyRow {
  bookingId: string;
  bookingNo: number;
  createdAt: number;
  recipientName: string | null;
  fareMinor: string | null;
  fareMode: "owner_pays" | "driver_deducts" | null;
  receivedMinor: string;
  recordedBy: "driver" | "owner";
  notReceivedReason: string | null;
  netMinor: string;
  state: "not_handed" | "handed" | "awaiting_driver" | "settled";
  handedAt: number | null;
  confirmedAt: number | null;
}

export interface DriverBalanceDetail {
  driver: {
    driverProfileId: string;
    driverNo: number | null;
    displayName: string | null;
    phone: string | null;
  };
  netMinor: string;
  bookings: BookingMoneyRow[];
}

export interface AdminCaseRowView {
  caseId: string;
  bookingId: string;
  bookingNo: number;
  bookingStatus: string;
  kind: string;
  reporterSide: string;
  reason: string | null;
  note: string | null;
  openedAt: number;
  projectName: string;
  driverProfileId: string;
  driverNo: number | null;
  driverName: string | null;
}

export interface AdminCaseQueue {
  withAdminCases: number;
  objections: number;
  /* 4أ: اعتراضات التقييم المفتوحة (A-08 رقاقة «اعتراض تقييم»). */
  ratingObjections: number;
  reports: number;
  routeRequests: number;
  oldestCaseAt: number | null;
}

export interface AdminCaseDetailView {
  caseRow: AdminCaseRowView & {
    resolvedAt: number | null;
    resolutionNote: string | null;
    countedOn: string | null;
  };
  booking: {
    id: string;
    projectId: string;
    bookingNo: number;
    status: string;
    needType: string;
    fullDay: boolean;
    agreedFareMinor: string | null;
    offeredFareMinor: string | null;
    codAmountMinor: string | null;
    codReceivedMinor: string | null;
    codNotReceivedReason: string | null;
    codRecordedBy: string | null;
    codHandedAt: number | null;
    codConfirmedAt: number | null;
    /** أمر تصحيحات الإدارة 31/12/2026 (إ1): من يدفع الأجرة — null بلا تحصيل. */
    codFareMode: "owner_pays" | "driver_deducts" | null;
    netMinor: string | null;
    notCompletedReason: string | null;
    adminNote: string | null;
    readyFrom: number;
    arrivalStart: number;
    arrivalEnd: number;
    pickupAt: number | null;
    payloadJson: string;
  };
  owner: { identityId: string; name: string | null; phone: string | null };
  driver: {
    identityId: string;
    profileId: string;
    driverNo: number | null;
    name: string | null;
    phone: string | null;
    flags30d: number;
    bookings30d: number;
  };
  /* 4أ/A-10: بيانات اعتراض التقييم حين نوع الحالة rating_objection حصرًا. */
  ratingObjection: {
    stars: number;
    reasonKey: string | null;
    createdAt: number;
    objectionAt: number | null;
    objectionResolvedAt: number | null;
    objectionRemoved: boolean | null;
    objectionNote: string | null;
  } | null;
}

/* ─── أوراق صاحب المشروع O-11/ص11 + G-06 ─────────────────────────────── */

export async function ownerRecordNoShow(bookingId: string, projectId: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/no-show`, {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
}

export async function ownerConfirmArrival(
  bookingId: string,
  projectId: string,
  amountMinor: string | null,
): Promise<{ netMinor: string | null }> {
  return apiFetch<{ netMinor: string | null }>(`/api/delivery-v2/bookings/${bookingId}/arrived`, {
    method: "POST",
    body: JSON.stringify({ projectId, amountMinor }),
  });
}

export async function ownerReportNotArrived(
  bookingId: string,
  projectId: string,
  reasonKey: string,
): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/not-arrived`, {
    method: "POST",
    body: JSON.stringify({ projectId, reasonKey }),
  });
}

export async function ownerReportProblem(
  bookingId: string,
  projectId: string,
  reasonKey: string,
): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/problem`, {
    method: "POST",
    body: JSON.stringify({ projectId, reasonKey }),
  });
}

export async function ownerConfirmCompletion(bookingId: string, projectId: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${bookingId}/confirm`, {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
}

export async function fileDeliveryReport(input: {
  bookingId: string;
  reasonKey: string;
  note: string | null;
  projectId?: string | null;
}): Promise<void> {
  await apiFetch(`/api/delivery-v2/bookings/${input.bookingId}/report`, {
    method: "POST",
    body: JSON.stringify({
      reasonKey: input.reasonKey,
      note: input.note,
      ...(input.projectId === null || input.projectId === undefined ? {} : { projectId: input.projectId }),
    }),
  });
}

/* ─── O-15/O-11.6: المبالغ لدى السائقين ──────────────────────────────── */

export async function fetchOwnerBalances(projectId: string): Promise<OwnerBalances> {
  return apiFetch<OwnerBalances>(`/api/delivery-v2/money/balances?projectId=${projectId}`);
}

export async function fetchDriverBalance(
  projectId: string,
  driverProfileId: string,
): Promise<DriverBalanceDetail> {
  return apiFetch<DriverBalanceDetail>(
    `/api/delivery-v2/money/balances/${driverProfileId}?projectId=${projectId}`,
  );
}

export async function ownerConfirmMoneyReceipt(
  projectId: string,
  bookingIds: string[],
): Promise<{ confirmed: number; settled: number; totalMinor: string }> {
  return apiFetch<{ confirmed: number; settled: number; totalMinor: string }>(
    "/api/delivery-v2/money/received",
    { method: "POST", body: JSON.stringify({ projectId, bookingIds }) },
  );
}

/** سطر النتيجة من الخادم (D-10.2/O-11.3) لصافي مبلغ قبل تسجيله. */
export async function fetchMoneyPreview(
  bookingId: string,
  amountMinor: string,
): Promise<{ netMinor: string }> {
  return apiFetch<{ netMinor: string }>(
    `/api/delivery-v2/bookings/${bookingId}/money-preview?amountMinor=${encodeURIComponent(amountMinor)}`,
  );
}

/* ─── الإدارة: A-08/A-09/A-16 ─────────────────────────────────────────── */

export async function fetchAdminCases(
  kind: string | null,
): Promise<{ cases: AdminCaseRowView[]; summary: AdminCaseQueue }> {
  const suffix = kind === null || kind === "all" ? "" : `?kind=${encodeURIComponent(kind)}`;
  return apiFetch<{ cases: AdminCaseRowView[]; summary: AdminCaseQueue }>(
    `/api/admin/delivery-v2/cases${suffix}`,
  );
}

export async function fetchAdminCase(caseId: string): Promise<AdminCaseDetailView> {
  return apiFetch<AdminCaseDetailView>(`/api/admin/delivery-v2/cases/${caseId}`);
}

export async function adminCloseCase(caseId: string, note: string): Promise<void> {
  await apiFetch(`/api/admin/delivery-v2/cases/${caseId}/close`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export async function adminNoShowDecision(
  caseId: string,
  decision: "uphold" | "cancel",
  note: string,
): Promise<void> {
  await apiFetch(`/api/admin/delivery-v2/cases/${caseId}/no-show-decision`, {
    method: "POST",
    body: JSON.stringify({ decision, note }),
  });
}

export async function adminCloseBooking(
  bookingId: string,
  input: { result: "completed" | "not_completed"; countedOn: "driver" | "project" | "none"; note: string },
): Promise<void> {
  await apiFetch(`/api/admin/delivery-v2/bookings/${bookingId}/close`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface AdminProjectBookingRowView {
  bookingId: string;
  bookingNo: number;
  status: string;
  effectiveStatus: string;
  needType: string;
  fullDay: boolean;
  createdAt: number;
  agreedFareMinor: string | null;
  offeredFareMinor: string | null;
  driverName: string | null;
  notCompletedReason: string | null;
  statusReason: string | null;
}

export interface AdminProjectView {
  projectId: string;
  projectName: string;
  suspended: boolean;
  suspensionReason: string | null;
  bookings: AdminProjectBookingRowView[];
  flags: { kind: string; reason: string | null; createdAt: number }[];
  log: { at: number; kind: string; bookingNo: number | null; text: string }[];
}

/** A-15 — المشروع للإدارة (الحجوزات/الإشارات/السجل). */
export async function fetchAdminProject(projectId: string): Promise<AdminProjectView> {
  return apiFetch<AdminProjectView>(`/api/admin/delivery-v2/projects/${projectId}`);
}

export async function adminNotify(
  target: "driver" | "project",
  targetId: string,
  text: string,
): Promise<void> {
  await apiFetch("/api/admin/delivery-v2/notify", {
    method: "POST",
    body: JSON.stringify({ target, targetId, text }),
  });
}

/* ─── G-07: أوراق السائق + طابور الانقطاء للخطوات الأربع ─────────────── */

interface DriverSheetCall {
  path: string;
  body: Record<string, unknown>;
}

function sheetCall(
  bookingId: string,
  sheet: OfflineSheetKind,
  pressedAt: number,
  payload: OutboxEntry["payload"],
): DriverSheetCall {
  const path = `/api/delivery-v2/driver/bookings/${bookingId}/${sheet}`;
  const body: Record<string, unknown> = { occurredAt: pressedAt };
  if (payload.receivedMinor !== undefined) body.receivedMinor = payload.receivedMinor;
  if (payload.notReceivedReasonKey !== undefined) body.notReceivedReasonKey = payload.notReceivedReasonKey;
  if (payload.reasonKey !== undefined) body.reasonKey = payload.reasonKey;
  return { path, body };
}

export interface SheetOutcome {
  /** أُرسلت الآن (أو كانت مكررة idempotent). */
  sent: boolean;
  /** حُفظت في طابور الانقطاع — تُرسل وحدها عند عودة الاتصال. */
  queued: boolean;
  netMinor?: string;
}

let outboxStorage: OfflineOutboxStorage = browserOfflineOutboxStorage();

/** حقن منفذ الطابور (الاختبارات) — الإنتاج localStorage المسجل حصرًا. */
export function setOfflineOutboxStorage(storage: OfflineOutboxStorage): void {
  outboxStorage = storage;
}

export function readOutbox(): OutboxEntry[] {
  try {
    return outboxStorage.read();
  } catch {
    return [];
  }
}

/** المرحلة 1 (خ2 — أمر المالك 25/12/2026): تفريغ طابور خطوات السائق —
 * نسخ بيانات حساب محفوظة على الخادم (الخطوات تُرسل إليه) تُمسح عند الخروج
 * بعد التحذير، وعند الدخول بحساب آخر (خ3) قبل بيانات الحساب الجديد. */
export function clearOutbox(): void {
  try {
    outboxStorage.write([]);
  } catch {
    /* بلا طابور قابل للكتابة — لا شيء كان محفوظاً أصلاً. */
  }
}

function appendOutbox(entry: OutboxEntry): void {
  try {
    outboxStorage.write([...outboxStorage.read(), entry]);
  } catch {
    /* التخزين غير متاح — الخطوة تفشل صادقة (E-OFFLINE من المسار الأصلي) */
  }
}

function removeOutboxEntry(id: string): void {
  try {
    outboxStorage.write(outboxStorage.read().filter(entry => entry.id !== id));
  } catch {
    /* بلا طابور قابل للكتابة — الإدخال لم يُحفظ أصلًا */
  }
}

function isNetworkFailure(error: unknown): boolean {
  return !(error instanceof ApiError);
}

/** تنفيذ ورقة سائق: الإرسال الفوري بوقت الضغط، وعند انقطاع الشبكة تُحفظ
 * في الطابور وتُرسل وحدها عند عودة الاتصال بوقتها الأصلي (G-07). */
export async function queueDriverSheet(
  bookingId: string,
  sheet: OfflineSheetKind,
  payload: OutboxEntry["payload"] = {},
): Promise<SheetOutcome> {
  // OD-TIME: قراءة اللحظة عبر منفذ الساعة الموثق حصرًا (STR-618) — التحليل
  // الصريح لطابع ISO ليس زمنًا محيطيًا؛ وقت الضغط يُسلك بوقته الأصلي (G-07).
  const pressedAt = Date.parse(systemClock());
  const call = sheetCall(bookingId, sheet, pressedAt, payload);
  try {
    const result = await apiFetch<{ duplicate?: boolean; netMinor?: string }>(call.path, {
      method: "POST",
      body: JSON.stringify(call.body),
    });
    return {
      sent: true,
      queued: false,
      ...(result.netMinor === undefined ? {} : { netMinor: result.netMinor }),
    };
  } catch (error) {
    if (isNetworkFailure(error)) {
      const entry: OutboxEntry = {
        id: `outbox-${pressedAt}-${Math.random().toString(16).slice(2, 8)}`,
        bookingId,
        sheet,
        pressedAt,
        payload,
      };
      appendOutbox(entry);
      return { sent: false, queued: true };
    }
    throw error;
  }
}

export interface OutboxFlushResult {
  sent: OutboxEntry[];
  rejected: { entry: OutboxEntry; reason: string }[];
}

/** إرسال كل طابور الانقطاع عند عودة الاتصال — الرفض الخادمي (4xx) يُزيل
 * الإدخال ويُعرض سببه («لم تُسجَّل خطوة ... لأن ...»)، وفشل الشبكة يُبقيه. */
export async function flushOutbox(): Promise<OutboxFlushResult> {
  const entries = readOutbox();
  const sent: OutboxEntry[] = [];
  const rejected: { entry: OutboxEntry; reason: string }[] = [];
  for (const entry of entries) {
    const call = sheetCall(entry.bookingId, entry.sheet, entry.pressedAt, entry.payload);
    try {
      await apiFetch(call.path, { method: "POST", body: JSON.stringify(call.body) });
      removeOutboxEntry(entry.id);
      sent.push(entry);
    } catch (error) {
      if (isNetworkFailure(error)) continue; /* الشبكة ما زالت مقطوعة — يبقى */
      removeOutboxEntry(entry.id);
      rejected.push({
        entry,
        reason: error instanceof ApiError ? error.message : "unknown",
      });
    }
  }
  return { sent, rejected };
}

export async function driverObjectNoShow(bookingId: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/driver/bookings/${bookingId}/object-no-show`, { method: "POST" });
}

export async function driverHandOverMoney(
  bookingId: string,
): Promise<{ netMinor?: string; settled: boolean }> {
  return apiFetch<{ netMinor?: string; settled: boolean }>(
    `/api/delivery-v2/driver/bookings/${bookingId}/hand-over-money`,
    { method: "POST" },
  );
}

export async function driverCancelAfterConfirm(bookingId: string, reasonKey: string): Promise<void> {
  await apiFetch(`/api/delivery-v2/driver/bookings/${bookingId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reasonKey }),
  });
}
