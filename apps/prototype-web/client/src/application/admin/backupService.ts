/**
 * أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): قراءة حالة النسخ
 * لبطاقة صفحة إعدادات الإدارة — نقطة الخادم الواحدة
 * GET /api/admin/backup-status (الإدارة وحدها خادمياً). أرقام وأوقات فقط.
 */

import { apiFetch } from "@/application/network";

/** آخر نسخة جيدة كما يخزنها الخادم (أرقام لا قيم). */
export interface AdminBackupLastGood {
  day: string;
  finishedAt: number;
  bytes: number;
  rows: number;
  parts: number;
  photos: number;
}

export interface AdminBackupStatus {
  configured: boolean;
  lastGood: AdminBackupLastGood | null;
  stale: boolean;
  checkedAt: number;
}

export async function fetchAdminBackupStatus(signal?: AbortSignal): Promise<AdminBackupStatus> {
  return apiFetch<AdminBackupStatus>("/api/admin/backup-status", { signal });
}
