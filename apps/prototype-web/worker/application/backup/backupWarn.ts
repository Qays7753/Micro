/**
 * تحذير الإدارة — بند 5 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * حين تكون الميزة مُضبوطة ولا توجد نسخة جيدة منذ 26 ساعة (أو لم توجد نسخة
 * قط ومضى 26 ساعة على تشغيلها) يصل كل عضو إدارة نشيط **إشعار واحد في اليوم**
 * عبر مركز الإشعارات القائم (`network_notification`) بنصّه من كتالوج النصوص
 * (نوع `ops_backup_stale`). المفتاح الثابت `ops_backup_stale:<اليوم>:<معرّف>`
 * يمنع التكرار ولو تكرر التشغيل في اليوم نفسه. آخر يوم أُرسل فيه التحذير
 * يُحفظ في الحالة.
 */

import type { Db } from "../../db/db.ts";
import { notify } from "../../audit.ts";
import { ammanDateString } from "../../clock.ts";
import type { BackupState } from "./backupFormat.ts";

/** مدة اعتبار النسخة متأخرة. */
export const BACKUP_STALE_AFTER_MS = 26 * 60 * 60 * 1000;
export const BACKUP_STALE_NOTIFICATION_TYPE = "ops_backup_stale" as const;
/** وجهة فتح الإشعار: صفحة الإعدادات فيها بطاقة النسخ. */
export const BACKUP_ADMIN_PATH = "/admin/settings";

export function backupIsStale(state: BackupState, now: number): boolean {
  if (state.lastGood !== null) return now - state.lastGood.finishedAt >= BACKUP_STALE_AFTER_MS;
  return state.enabledAt !== null && now - state.enabledAt >= BACKUP_STALE_AFTER_MS;
}

/** يرسل تحذير اليوم إن لزم، ويعيد الحالة بعد تحديث آخر يوم تحذير. */
export async function warnIfBackupStale(
  db: Db,
  state: BackupState,
  now: number,
): Promise<{ state: BackupState; warned: number }> {
  const day = ammanDateString(now);
  if (!backupIsStale(state, now) || state.lastWarnedDay === day) return { state, warned: 0 };
  const admins = await db
    .prepare("SELECT identity_id FROM network_membership WHERE role = 'admin' AND status = 'active'")
    .all<{ identity_id: string }>();
  for (const admin of admins.results) {
    await notify(
      db,
      {
        identityId: String(admin.identity_id),
        type: BACKUP_STALE_NOTIFICATION_TYPE,
        targetPath: BACKUP_ADMIN_PATH,
        idempotencyKey: `${BACKUP_STALE_NOTIFICATION_TYPE}:${day}:${String(admin.identity_id)}`,
      },
      now,
    );
  }
  return { state: { ...state, lastWarnedDay: day }, warned: admins.results.length };
}
