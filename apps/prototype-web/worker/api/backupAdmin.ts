/**
 * حالة النسخ لصفحة الإدارة — بند 5 من أمر النسخ الليلي المشفّر (الوكيل 2،
 * 1/1/2027): GET /api/admin/backup-status — الإدارة وحدها خادمياً. يعيد أرقام
 * الحالة فقط (آخر نسخة جيدة: الوقت والحجم والصفوف والصور، وهل هي متأخرة).
 */

import { requireAdmin } from "../auth/admin.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { nowMs } from "../clock.ts";
import { jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import { backupConfigured, readBackupState } from "../application/backup/backupRun.ts";
import { backupIsStale } from "../application/backup/backupWarn.ts";

export async function adminBackupStatus(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  void auth;
  requireAdmin(auth);
  const state = await readBackupState(ctx.env.DB);
  const now = nowMs();
  return jsonResponse({
    configured: backupConfigured(ctx.env),
    lastGood: state.lastGood,
    stale: backupIsStale(state, now),
    checkedAt: now,
  });
}
