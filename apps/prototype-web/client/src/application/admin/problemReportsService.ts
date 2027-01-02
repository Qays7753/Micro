/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): خدمة قائمة بلاغات المستخدمين لصفحة
 * الإدارة /admin/problem-reports — قراءة الصفحات (50 في الصفحة) وتعليم
 * «تمت المعالجة» والتراجع عنه. واجهة القراءة والإدارة للنقطة الخادمية
 * الواحدة GET/POST /api/admin/problem-reports (الإدارة وحدها خادمياً).
 */
import { apiFetch } from "@/application/network";

/** سطر بلاغ واحد — النص كما كتبه المستخدم، واسم صاحبه، والشاشة والنسخة
 * والوقتان (الإرسال والمعالجة). */
export interface AdminProblemReportRow {
  id: string;
  text: string;
  screen: string;
  appVersion: string;
  createdAt: number;
  handledAt: number | null;
  reporterName: string;
  /* رقم البلاغ (ترحيل 0062) — null قبل تطبيقه. */
  reportNo: number | null;
}

export interface AdminProblemReportsResponse {
  rows: AdminProblemReportRow[];
  nextOffset: number | null;
  computedAt: number;
}

export interface AdminProblemReportHandledResponse {
  ok: true;
  handledAt: number | null;
}

/** قراءة الصفحة الأولى (offset=0) أو التالية — ترتيب الخادم: غير المعالج
 * أولاً ثم الأحدث. */
export async function fetchAdminProblemReports(
  offset = 0,
  signal?: AbortSignal,
): Promise<AdminProblemReportsResponse> {
  return apiFetch<AdminProblemReportsResponse>(`/api/admin/problem-reports?offset=${offset}`, {
    signal,
  });
}

/** تعليم «تمت المعالجة» أو التراجع عنه — يعيد وقت المعالجة الجديد. */
export async function setAdminProblemReportHandled(
  id: string,
  handled: boolean,
): Promise<AdminProblemReportHandledResponse> {
  return apiFetch<AdminProblemReportHandledResponse>(
    `/api/admin/problem-reports/${encodeURIComponent(id)}/handled`,
    { method: "POST", body: JSON.stringify({ handled }) },
  );
}
