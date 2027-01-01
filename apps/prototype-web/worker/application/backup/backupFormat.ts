/**
 * صيغة النسخة المخزّنة — بند 3 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * تخطيط الوعاء `BACKUPS` (منفصل عن `MEDIA`) — **لا اسم فيه إطلاقاً**، فبيانات
 * R2 الظاهرة (المفاتيح والحجم والوقت ونوع المحتوى) لا تكشف لا جدولاً ولا
 * صورة ولا شخصاً:
 *
 *   b/<اليوم الأردني>/<معرّف النسخة>/p/<رقم الجزء>   جزء مشفّر (JSON lines مضغوط)
 *   b/<اليوم الأردني>/<معرّف النسخة>/m               البيان المشفّر — **يُكتب آخراً**
 *   ph/<بصمة الصورة>                                  نسخة صورة مشفّرة (بند 4)
 *
 * المعرّف عشوائي (16 بايت سداسية)، واليوم تاريخ فقط (من «الأحجام والأوقات»
 * المسموح بروزها). النسخة **لا تُعدّ** إلا بوجود بيانها؛ والأجزاء اليتيمة
 * (بلا بيان) لا تُعدّ وتُمسح في التنظيف.
 */

import type { SnapshotCatalog } from "./dbSnapshot.ts";

/** أساسات تشفير صغيرة يحتاجها الملف الخفيف والعامل (WebCrypto متاح في workerd وNode). */
const encoder = new TextEncoder();

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await sha256(bytes);
  let hex = "";
  for (const byte of digest) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
export const BACKUP_MANIFEST_FORMAT = "micro-backup/1";
/** ما تبقى النسخة أياماً — بعد ذلك تغادر إلا أن كانت من آخر 7 جيدة. */
export const BACKUP_RETENTION_DAYS = 30;
/** آخر نسخ جيدة تبقى دائماً مهما تقدّم يومها. */
export const BACKUP_KEEP_LAST = 7;
/** مفتاح الحالة في network_settings — أرقام وأوقات فقط، لا أسرار. */
export const BACKUP_STATE_KEY = "backup.state";
/** قفل استشاري ثابت في PostgreSQL يمنع نسختين في اللحظة نفسها. */
export const BACKUP_ADVISORY_LOCK = "2027010103";
/** قفل مرحلة الحالة (بعد اللقطة): تسجيل آخر نسخة جيدة، الصور، التحذير، وكتابة
 * الحالة — تشغيل واحد في اللحظة يعدّل الحالة (قفل معاملة يُحرَّر بالالتزام). */
export const BACKUP_STATE_LOCK = "2027010104";
export const BACKUP_PREFIX = "b/";
export const PHOTO_PREFIX = "ph/";

export interface BackupPartInfo {
  n: number;
  table: string;
  rows: number;
  /** طول النص غير المضغوط. */
  plainBytes: number;
  /** بصمة SHA-256 للنص غير المضغوط — تُفحص عند الاستعادة بعد فك الضغط. */
  sha256: string;
  /** طول العنصر المخزّن المشفّر. */
  cipherBytes: number;
}

export interface BackupManifest {
  format: typeof BACKUP_MANIFEST_FORMAT;
  backupId: string;
  /** اليوم الأردني للنسخة. */
  day: string;
  startedAt: number;
  finishedAt: number;
  catalog: SnapshotCatalog;
  parts: BackupPartInfo[];
  tables: Array<{ name: string; rows: number }>;
  photos: { live: number; copied: number; pending: number; failed: number };
}

export interface LastGoodBackup {
  backupId: string;
  day: string;
  finishedAt: number;
  /** مجموع ما خُزّن مشفّراً (أجزاء + بيان). */
  bytes: number;
  rows: number;
  parts: number;
  photos: number;
}

/** الحالة التشغيلية للنسخ — تُقرأ وتُكتب في network_settings تحت مفتاح واحد. */
export interface BackupState {
  lastGood: LastGoodBackup | null;
  /** آخر نسخة بدأت ولم تكتمل (للتشخيص فقط). */
  lastAttemptAt: number | null;
  /** مؤشر نسخ الصور (بند 4). */
  photoCursor: { createdAt: number; id: string } | null;
  /** صور فشل نسخها تُعاد المحاولة لها عدّة مرات (بند 4). */
  photoFailed: Array<{ id: string; fails: number }>;
  /** صور حُذف أصلها: معرّف الصورة → أول وقت رُئي فيه يتيمًا (بند 4). */
  photoOrphans: Record<string, number>;
  /** عدّاد نسخ الصور الموجودة في الوعاء (يزيد بالنسخ وينقص بالمسح). */
  photoCopied: number;
  /** آخر مسح ليتامى الصور، ومؤشر الصفحة إن بقي أكثر من صفحة. */
  photoScanAt: number | null;
  photoScanCursor: string | null;
  /** آخر يوم أُرسل فيه تحذير الإدارة (بند 5). */
  lastWarnedDay: string | null;
}

export const EMPTY_BACKUP_STATE: BackupState = {
  lastGood: null,
  lastAttemptAt: null,
  photoCursor: null,
  photoFailed: [],
  photoOrphans: {},
  photoCopied: 0,
  photoScanAt: null,
  photoScanCursor: null,
  lastWarnedDay: null,
};

/** يقرأ الحالة من نص JSON أو كائن مخزّن، ويتحمل التالف أو القديم (الناقص يُكمل). */
export function parseBackupState(stored: unknown): BackupState {
  if (stored === null || stored === undefined) return { ...EMPTY_BACKUP_STATE };
  let raw: Partial<BackupState>;
  if (typeof stored === "string") {
    if (stored.length === 0) return { ...EMPTY_BACKUP_STATE };
    try {
      raw = JSON.parse(stored) as Partial<BackupState>;
    } catch {
      return { ...EMPTY_BACKUP_STATE };
    }
  } else if (typeof stored === "object") {
    raw = stored as Partial<BackupState>;
  } else {
    return { ...EMPTY_BACKUP_STATE };
  }
  return {
    lastGood: raw.lastGood ?? null,
    lastAttemptAt: typeof raw.lastAttemptAt === "number" ? raw.lastAttemptAt : null,
    photoCursor: raw.photoCursor ?? null,
    photoFailed: Array.isArray(raw.photoFailed) ? raw.photoFailed : [],
    photoOrphans: raw.photoOrphans && typeof raw.photoOrphans === "object" ? raw.photoOrphans : {},
    photoCopied: typeof raw.photoCopied === "number" ? raw.photoCopied : 0,
    photoScanAt: typeof raw.photoScanAt === "number" ? raw.photoScanAt : null,
    photoScanCursor: typeof raw.photoScanCursor === "string" ? raw.photoScanCursor : null,
    lastWarnedDay: typeof raw.lastWarnedDay === "string" ? raw.lastWarnedDay : null,
  };
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** معرّف نسخة عشوائي: 16 بايت من مصدر العشوائية سداسية (32 حرفاً). */
export function newBackupId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function partsPrefix(day: string, id: string): string {
  return `${BACKUP_PREFIX}${day}/${id}/p/`;
}

export function partKey(day: string, id: string, n: number): string {
  return `${partsPrefix(day, id)}${String(n).padStart(4, "0")}`;
}

export function manifestKey(day: string, id: string): string {
  return `${BACKUP_PREFIX}${day}/${id}/m`;
}

export interface ParsedBackupKey {
  day: string;
  id: string;
  kind: "manifest" | "part";
  n: number | null;
}

/** يفك مفتاح عنصر نسخة، أو null إن لم يكن من تخطيط النسخ. */
export function parseBackupKey(key: string): ParsedBackupKey | null {
  if (!key.startsWith(BACKUP_PREFIX)) return null;
  const match = /^b\/(\d{4}-\d{2}-\d{2})\/([0-9a-f]{32})\/(m|p\/(\d{4}))$/.exec(key);
  if (!match?.[1] || !match[2]) return null;
  return {
    day: match[1],
    id: match[2],
    kind: match[3] === "m" ? "manifest" : "part",
    n: match[4] === undefined ? null : Number(match[4]),
  };
}

/** مفتاح نسخة الصورة: بصمة SHA-256 لمعرّف الوسيط — لا اسم ولا معرّف مكشوف في الوعاء. */
export function photoKey(mediaId: string): Promise<string> {
  return sha256Hex(utf8(`micro-photo:${mediaId}`)).then(hash => `${PHOTO_PREFIX}${hash}`);
}

export function isValidDay(day: string): boolean {
  return DAY_PATTERN.test(day);
}
