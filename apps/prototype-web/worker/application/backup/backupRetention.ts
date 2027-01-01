/**
 * تنظيف النسخ القديمة — بند 3 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * القاعدة (نقية، بلا وعاء ولا شبكة — تُختبر بأيام ثابتة):
 *  - النسخة **الجيدة** هي التي لها بيان (`m`). ما ليس له بيان (أجزاء يتيمة
 *    من تشغيل انقطع) لا يُعدّ نسخة، ويُمسح إن كان من يوم سابق (تشغيل اليوم
 *    قد يكون جارياً).
 *  - ما تجاوز 30 يوماً (يومه قبل today − 30) يغادر، **إلا إذا كان من آخر 7
 *    نسخ جيدة** فتبقى دائماً.
 * يعيد قائمة المفاتيح المطلوب مسحها فقط.
 */

import { BACKUP_KEEP_LAST, BACKUP_PREFIX, BACKUP_RETENTION_DAYS, parseBackupKey } from "./backupFormat.ts";
import { parseDateOnly, utcDatePlusDays } from "../../clock.ts";

export interface ListedObject {
  key: string;
  size: number;
}

export interface RetentionPlan {
  /** مفاتيح تُمسح. */
  delete: string[];
  /** النسخ الجيدة الباقية «اليوم/المعرف». */
  keptGood: string[];
  /** النسخ الجيدة التي مسحت (تجاوزت المدة ولم تكن من آخر 7). */
  deletedGood: string[];
  /** الأجزاء اليتيمة التي مسحت. */
  deletedOrphans: string[];
}

interface BackupGroup {
  day: string;
  keys: string[];
  hasManifest: boolean;
}

export function planRetention(objects: ListedObject[], today: string): RetentionPlan {
  const todayMs = parseDateOnly(today);
  const cutoff = todayMs === null ? null : utcDatePlusDays(today, -BACKUP_RETENTION_DAYS);
  const groups = new Map<string, BackupGroup>();
  for (const object of objects) {
    const parsed = parseBackupKey(object.key);
    if (!parsed) continue;
    const mapKey = `${parsed.day}/${parsed.id}`;
    const group = groups.get(mapKey) ?? { day: parsed.day, keys: [], hasManifest: false };
    group.keys.push(object.key);
    if (parsed.kind === "manifest") group.hasManifest = true;
    groups.set(mapKey, group);
  }
  // الأحدث أولاً: اليوم ثم المعرّف.
  const ordered = [...groups.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0));
  const keepIds = new Set(
    ordered
      .filter(([, group]) => group.hasManifest)
      .slice(0, BACKUP_KEEP_LAST)
      .map(([key]) => key),
  );
  const plan: RetentionPlan = { delete: [], keptGood: [], deletedGood: [], deletedOrphans: [] };
  for (const [mapKey, group] of ordered) {
    if (group.hasManifest) {
      const tooOld = cutoff !== null && group.day < cutoff;
      if (tooOld && !keepIds.has(mapKey)) {
        plan.delete.push(...group.keys);
        plan.deletedGood.push(mapKey);
      } else {
        plan.keptGood.push(mapKey);
      }
      continue;
    }
    if (group.day < today) {
      plan.delete.push(...group.keys);
      plan.deletedOrphans.push(mapKey);
    }
  }
  return plan;
}

/** الشكل الذي يلزم من ربط R2 للتنظيف (مجموعة جزئية من R2Bucket). */
export interface ListableBucket {
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: Array<{ key: string; size: number }>;
    truncated: boolean;
    cursor?: string;
  }>;
}

/** يقرأ كل عناصر النسخ في الوعاء صفحة صفحة (لا الصور — لها بادئة أخرى). */
export async function listBackupObjects(bucket: ListableBucket): Promise<ListedObject[]> {
  const out: ListedObject[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await bucket.list({ prefix: BACKUP_PREFIX, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) out.push({ key: object.key, size: object.size });
    if (!page.truncated || page.cursor === undefined) return out;
    cursor = page.cursor;
  }
}

/** يمسح في الوعاء ما قررته الخطة ويعيد عدد العناصر الممسوحة. */
export async function applyRetention(
  bucket: ListableBucket & { delete(key: string): Promise<void> },
  today: string,
): Promise<number> {
  const plan = planRetention(await listBackupObjects(bucket), today);
  for (const key of plan.delete) await bucket.delete(key);
  return plan.delete.length;
}
