/**
 * ح3 (أمر المالك pre-trial-hardening — 28/12/2026): خدمة قائمة أعطال
 * الشاشات لصفحة الإدارة /admin/errors — قراءة واحدة أحدث أولاً من نقطة
 * الخادم الواحدة GET /api/admin/errors (الإدارة وحدها خادمياً).
 *
 * وحدة منفصلة في بيت application/admin كبقية أبواب الإدارة: لا تقرأ ولا
 * تكتب أي سجل مالي، وما يعود من الحقول هو الخمسة المهيكلة حصراً.
 */

import { apiFetch } from "@/application/network";

/** سطر عطل واحد — الحقول المهيكلة الخمسة وعدد المرات وأول/آخر مرة فقط. */
export interface AdminCrashRow {
  code: string;
  errorType: string;
  screen: string;
  appVersion: string;
  location: string;
  occurrences: number;
  firstSeenAt: number;
  lastSeenAt: number;
}

export interface AdminCrashesResponse {
  rows: AdminCrashRow[];
  computedAt: number;
}

/** قراءة القائمة أحدث أولاً (ترتيب الخادم). */
export async function fetchAdminCrashes(signal?: AbortSignal): Promise<AdminCrashesResponse> {
  return apiFetch<AdminCrashesResponse>("/api/admin/errors", { signal });
}
