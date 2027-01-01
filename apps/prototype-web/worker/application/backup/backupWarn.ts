/**
 * تحذير الإدارة — بند 5 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * الميزة «مضبوطة» منذ أن سُجّلت أول نسخة جيدة (يسجّلها أمر النسخ على آلة
 * GitHub Actions — الأمر الثاني، بند 3). حين تكون مضبوطة ولا توجد نسخة جيدة
 * منذ 26 ساعة يصل كل عضو إدارة نشيط **إشعار واحد في اليوم**
 * عبر مركز الإشعارات القائم (`network_notification`) بنصّه من كتالوج النصوص
 * (نوع `ops_backup_stale`). المفتاح الثابت `ops_backup_stale:<اليوم>:<معرّف>`
 * يمنع التكرار ولو تكرر التشغيل في اليوم نفسه. آخر يوم أُرسل فيه التحذير
 * يُحفظ في الحالة.
 */

import type { Db } from "../../db/db.ts";
import { sqlOf } from "../../db/db.ts";
import { notify } from "../../audit.ts";
import { ammanDateString } from "../../clock.ts";
import type { BackupState } from "./backupFormat.ts";
import { readBackupStateInTx, withStateLock, writeStateInTx } from "./backupState.ts";

/** مدة اعتبار النسخة متأخرة. */
export const BACKUP_STALE_AFTER_MS = 26 * 60 * 60 * 1000;
export const BACKUP_STALE_NOTIFICATION_TYPE = "ops_backup_stale" as const;
/** وجهة فتح الإشعار: صفحة الإعدادات فيها بطاقة النسخ. */
export const BACKUP_ADMIN_PATH = "/admin/settings";

/** الميزة «مضبوطة» إذا سُجّلت نسخة جيدة واحدة على الأقل؛ ومتأخرة إن مرّ على آخرها 26 ساعة. */
export function backupConfigured(state: Pick<BackupState, "lastGood">): boolean {
  return state.lastGood !== null;
}

export function backupIsStale(state: BackupState, now: number): boolean {
  return state.lastGood !== null && now - state.lastGood.finishedAt >= BACKUP_STALE_AFTER_MS;
}

export type BackupWatchResult =
  /** لم تُسجَّل نسخة جيدة قط: الميزة لم تُضبط بعد — لا تحذير. */
  | { status: "not_configured" }
  /** مضبوطة وآخر نسخة جيدة حديثة. */
  | { status: "ok" }
  /** مضبوطة ومتأخرة: أُرسل تحذير اليوم لعدد `admins`. */
  | { status: "warned"; admins: number }
  /** أمر النسخ يمسك قفل الحالة الآن: تُترك الحالة له وتُعيد النبضة التالية الفحص. */
  | { status: "skipped"; reason: "state_busy" };

/**
 * نبضة المراقبة في العامل — بند 3 من الأمر الثاني: تقرأ الحالة وتكتب «آخر يوم
 * تحذير» فقط، ولا تلمس القاعدة ولا الأوعية ولا الصور. تُستدعى من التشغيل
 * المجدول (الباب والمعالج) وتقرر وحدها إن كان التحذير مستحقاً.
 */
export async function runBackupWatch(db: Db, now: number): Promise<BackupWatchResult> {
  const outcome = await withStateLock(db, false, async txDb => {
    const state = await readBackupStateInTx(sqlOf(txDb));
    if (!backupConfigured(state)) return { status: "not_configured" as const };
    const sent = await warnIfBackupStale(txDb, state, now);
    if (sent.warned > 0) await writeStateInTx(sqlOf(txDb), sent.state, now);
    return sent.warned > 0 ? { status: "warned" as const, admins: sent.warned } : { status: "ok" as const };
  });
  return outcome ?? { status: "skipped", reason: "state_busy" };
}

/** يرسل تحذير اليوم إن لزم، ويعيد الحالة بعد تحديث آخر يوم تحذير (دون كتابتها). */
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
