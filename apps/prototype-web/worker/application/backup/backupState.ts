/**
 * حالة النسخ — بند 3 من الأمر الثاني للنسخ الليلي المشفّر (2/1/2027).
 *
 * الصف `backup.state` في `network_settings` هو ما يتبادل به أمر النسخ (على آلة
 * GitHub Actions) والعامل (التحذير وبطاقة الإدارة): أمر النسخ يسجّل فيه آخر
 * نسخة جيدة وتقدّم الصور، والعامل يقرأه ويحدّث «آخر يوم تحذير» فقط. هذا
 * الملف هو الجزء الخفيف الوحيد من النسخ الذي يحمله العامل — قراءة وكتابة
 * الصف تحت قفل معاملة قصير، بلا أي استيراد للقطة أو التشفير أو R2.
 */

import type postgres from "postgres";
import { getSetting, putSetting, sqlOf, type Db } from "../../db/db.ts";
import { BACKUP_STATE_KEY, BACKUP_STATE_LOCK, parseBackupState, type BackupState } from "./backupFormat.ts";

/** يقرأ الحالة من القاعدة — الحالة الفارغة إن لم توجد أو تلف نصها. */
export async function readBackupState(db: Db): Promise<BackupState> {
  return parseBackupState(await getSetting<unknown>(db, BACKUP_STATE_KEY, null));
}

export async function writeBackupState(db: Db, state: BackupState, now: number): Promise<void> {
  await putSetting(db, BACKUP_STATE_KEY, state, "backup", now);
}

/** قراءة الحالة داخل معاملة مفتوحة (على اتصالها نفسه). */
export async function readBackupStateInTx(tx: postgres.Sql): Promise<BackupState> {
  const rows = (await tx.unsafe("SELECT value_json FROM network_settings WHERE key = $1", [
    BACKUP_STATE_KEY,
  ])) as Array<{ value_json: string }>;
  return parseBackupState(rows[0]?.value_json);
}

/** كتابة الحالة داخل معاملة مفتوحة — الأعمدة التي يملك عليها دور النسخ صلاحية فقط. */
export async function writeStateInTx(tx: postgres.Sql, state: BackupState, now: number): Promise<void> {
  await tx.unsafe(
    "INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES ($1, $2, $3, $4) " +
      "ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    [BACKUP_STATE_KEY, JSON.stringify(state), now, "backup"],
  );
}

/**
 * معاملة قصيرة تحت قفل مرحلة الحالة (قفل معاملة: يُحرَّر تلقائياً بالالتزام
 * أو التراجع)، فيعدّل الصف مشغّل واحد في اللحظة من أي جهة. الجسم يستعمل
 * `txDb` وحده — كل استعلاماته على الاتصال نفسه (عميل العامل اتصال واحد: طلب
 * اتصال ثانٍ من المجمّع داخل المعاملة يعلّق). `wait=false` يعيد null إن كان
 * القفل مشغولاً — مشغّل آخر يعدّل الحالة الآن.
 */
export async function withStateLock<T>(
  db: Db,
  wait: boolean,
  work: (txDb: Db) => Promise<T>,
): Promise<T | null> {
  return db.begin(async txDb => {
    const tx = sqlOf(txDb);
    const rows = (await tx.unsafe(
      wait
        ? "SELECT true AS ok, pg_advisory_xact_lock($1::bigint) AS locked"
        : "SELECT pg_try_advisory_xact_lock($1::bigint) AS ok",
      [BACKUP_STATE_LOCK],
    )) as Array<{ ok?: boolean }>;
    if (!wait && rows[0]?.ok !== true) return null;
    return work(txDb);
  });
}
