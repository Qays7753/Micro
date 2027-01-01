/**
 * حالة النسخ لصفحة الإدارة — بند 5 من أمر النسخ الليلي المشفّر (الوكيل 2،
 * 1/1/2027؛ الأمر الثاني بند 3، 2/1/2027): GET /api/admin/backup-status — الإدارة
 * وحدها خادمياً. يعيد أرقام الحالة فقط (آخر نسخة جيدة: الوقت والحجم والصفوف
 * والصور، وهل هي متأخرة) من `backup.state` الذي يكتبه أمر النسخ.
 */

import { requireAdmin } from "../auth/admin.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { nowMs } from "../clock.ts";
import { jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import { readBackupState } from "../application/backup/backupState.ts";
import { backupConfigured, backupIsStale } from "../application/backup/backupWarn.ts";

export async function adminBackupStatus(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
    requireAdmin(auth);
  const state = await readBackupState(ctx.env.DB);
  const now = nowMs();
  return jsonResponse({
    // «مضبوطة» = سُجّلت نسخة جيدة واحدة على الأقل (العامل بلا ربط ولا مفتاح).
    configured: backupConfigured(state),
    lastGood: state.lastGood,
    stale: backupIsStale(state, now),
    checkedAt: now,
  });
}
