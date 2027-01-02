/**
 * نسخ الصور — بند 4 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 *  - **الجديدة تُنسخ بدفعات صغيرة لكل تشغيل حتى اللحاق**: مؤشر على
 *    `media_object` بترتيب (created_at, id) يتقدم مع كل صورة تُعالَج، فلا
 *    تُقرأ إلا الصور الجديدة. حد الدفعة وحد البايتات في الخيارات.
 *  - **صورة تفشل لا تحجب غيرها**: تُسجَّل في `photoFailed` بعدد محاولاتها
 *    وتُعاد محاولتها في التشغيلات التالية (حتى 5) ثم تُترك مذكورة في
 *    الملخّص. المؤشر يتقدم عنها فلا يعلق الطابور.
 *  - **المحذوفة من الأصل تغادر النسخة بعد 30 يوماً** (فلا يبقى في الوعاء
 *    أثر حساب محذوف): مرة يومياً تُعدّ صفحة من مفاتيح الصور في الوعاء،
 *    وكل مفتاح ليس له صف في `media_object` يُسجَّل وقت رؤيته أولاً، وبعد
 *    30 يوماً يُمسح. فلا تُقرأ القاعدة كلها ولا الوعاء كله في مرة.
 *  - **بلا أسماء في R2**: مفتاح النسخة `ph/<معرّف الوسيط>` — معرّف عشوائي،
 *    لا مسار الأصل ولا غرضه ولا نوعه؛ وبلا `httpMetadata` ولا
 *    `customMetadata`. نوع الصورة يعود من قاعدة البيانات المستعادة.
 *  - كل صورة تُشفّر بمفتاح AES-256-GCM **خاص بها** يُغلَّف بالمفتاح العام
 *    (backupCrypto.ts) — فلا يعتمد فكّها على نسخة يومية تبقى أو تغادر.
 */

import type postgres from "postgres";
import type { R2Bucket } from "../../env.ts";
import type { Db } from "../../db/db.ts";
import { createDataKey, importBackupPublicKey, keyIdOf, sealObject, wrapDataKey } from "./backupCrypto.ts";
import { PHOTO_PREFIX, type BackupState } from "./backupFormat.ts";

export const PHOTO_BATCH_LIMIT = 20;
export const PHOTO_BATCH_BYTES = 20 * 1024 * 1024;
export const PHOTO_MAX_ATTEMPTS = 5;
/** مدة بقاء نسخة الصورة بعد حذف أصلها. */
export const PHOTO_ORPHAN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** فاصل مسح اليتامى. */
export const PHOTO_SCAN_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const PHOTO_SCAN_PAGE = 1000;

export interface PhotoBucket {
  put(key: string, value: ArrayBuffer | ArrayBufferView | string): Promise<unknown>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: Array<{ key: string; size: number }>;
    truncated: boolean;
    cursor?: string;
  }>;
  delete(key: string): Promise<void>;
}

export interface PhotoSourceBucket {
  get(key: string): Promise<{ body: ReadableStream } | null>;
}

export interface PhotoEnv {
  MEDIA?: R2Bucket;
  BACKUPS?: R2Bucket;
  BACKUP_PUBLIC_KEY?: string;
}

export interface PhotoStats {
  /** صور حية في media_object الآن. */
  live: number;
  /** نسخ موجودة في الوعاء (عدّاد يزيد بالنسخ وينقص بالمسح). */
  copied: number;
  /** حية لم تُنسخ بعد. */
  pending: number;
  /** فشل نسخها ولم يبلغ حد المحاولات. */
  failed: number;
}

export interface PhotoCopyReport {
  state: BackupState;
  stats: PhotoStats;
  copiedNow: number;
  failedNow: number;
  bytes: number;
}

interface MediaRow {
  id: string;
  r2_key: string;
  size_bytes: number;
  created_at: number;
}

function photoKey(mediaId: string): string {
  return `${PHOTO_PREFIX}${mediaId}`;
}

/** هل نسخ الصور ممكن؟ (الوعاءان والمفتاح). */
export function photosConfigured(env: PhotoEnv): env is PhotoEnv & {
  MEDIA: R2Bucket;
  BACKUPS: R2Bucket;
  BACKUP_PUBLIC_KEY: string;
} {
  return (
    typeof env.MEDIA === "object" &&
    env.MEDIA !== null &&
    typeof env.BACKUPS === "object" &&
    env.BACKUPS !== null &&
    typeof env.BACKUP_PUBLIC_KEY === "string" &&
    env.BACKUP_PUBLIC_KEY.length > 0
  );
}

/**
 * ينسخ دفعة من الصور الجديدة (ثم يعيد المحاولة لما فشل قريباً). يعيد
 * الحالة المحدَّثة — يستدعيها المشغّل ثم يكتب الحالة مرة واحدة.
 */
export async function copyNewPhotos(
  env: PhotoEnv,
  db: Db,
  state: BackupState,
  now: number,
  options: { batchLimit?: number; batchBytes?: number } = {},
): Promise<PhotoCopyReport | null> {
  if (!photosConfigured(env)) return null;
  const bucket = env.BACKUPS as unknown as PhotoBucket;
  const source = env.MEDIA as unknown as PhotoSourceBucket;
  const publicKey = await importBackupPublicKey(env.BACKUP_PUBLIC_KEY);
  const kid = await keyIdOf(publicKey);
  const limit = options.batchLimit ?? PHOTO_BATCH_LIMIT;
  const budget = options.batchBytes ?? PHOTO_BATCH_BYTES;
  let copied = 0;
  let failed = 0;
  let bytes = 0;

  // 1) إعادة المحاولة لما فشل قبل الجديد.
  const retry = state.photoFailed.slice(0, limit);
  for (const entry of retry) {
    const row = await db
      .prepare("SELECT id, r2_key, size_bytes, created_at FROM media_object WHERE id = ?")
      .bind(entry.id)
      .first<MediaRow>();
    if (!row) {
      state.photoFailed = state.photoFailed.filter(candidate => candidate.id !== entry.id);
      continue;
    }
    // عنصر واحد على الأقل في كل تشغيل: لا يعلق الطابور خلف صورة كبيرة.
    if (bytes + Number(row.size_bytes) > budget && copied + failed > 0) break;
    try {
      bytes += await copyOne(source, bucket, row, publicKey, kid);
      copied += 1;
      state.photoFailed = state.photoFailed.filter(candidate => candidate.id !== entry.id);
    } catch {
      failed += 1;
      entry.fails += 1;
    }
  }

  // 2) الجديد بعد المؤشر.
  const cursor = state.photoCursor;
  const rows = (
    cursor === null
      ? await db
          .prepare(
            "SELECT id, r2_key, size_bytes, created_at FROM media_object ORDER BY created_at, id LIMIT ?",
          )
          .bind(limit - copied - failed)
          .all<MediaRow>()
      : await db
          .prepare(
            "SELECT id, r2_key, size_bytes, created_at FROM media_object " +
              "WHERE (created_at, id) > (?, ?) ORDER BY created_at, id LIMIT ?",
          )
          .bind(cursor.createdAt, cursor.id, limit - copied - failed)
          .all<MediaRow>()
  ).results;
  for (const row of rows) {
    if (bytes + Number(row.size_bytes) > budget && copied + failed > 0) break;
    try {
      bytes += await copyOne(source, bucket, row, publicKey, kid);
      copied += 1;
      state.photoCopied = (state.photoCopied ?? 0) + 1;
    } catch {
      failed += 1;
      state.photoFailed = upsertFailed(state.photoFailed, row.id);
    }
    state.photoCursor = { createdAt: Number(row.created_at), id: String(row.id) };
  }
  // من تجاوز حد المحاولات يُترك (يُذكر في الملخص كمتروك).
  state.photoFailed = state.photoFailed.filter(entry => entry.fails < PHOTO_MAX_ATTEMPTS);
  return { state, stats: await photoStats(db, state), copiedNow: copied, failedNow: failed, bytes };
}

function upsertFailed(list: BackupState["photoFailed"], id: string): BackupState["photoFailed"] {
  const existing = list.find(entry => entry.id === id);
  if (existing) {
    existing.fails += 1;
    return list;
  }
  return [...list, { id, fails: 1 }];
}

/** ينسخ صورة واحدة: يقرأ الأصل، يشفّره بمفتاح خاص به، ويكتبه بلا بيانات وصفية. */
async function copyOne(
  source: PhotoSourceBucket,
  bucket: PhotoBucket,
  row: MediaRow,
  publicKey: CryptoKey,
  kid: string,
): Promise<number> {
  const object = await source.get(row.r2_key);
  if (!object) throw new Error("media object missing");
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  const dataKey = await createDataKey();
  const sealed = await sealObject({
    dataKey,
    wrapped: await wrapDataKey(publicKey, dataKey),
    kid,
    plaintext: bytes,
  });
  await bucket.put(photoKey(String(row.id)), sealed);
  return sealed.length;
}

/** مسح نسخ الصور التي حُذف أصلها ومضى عليها 30 يوماً — صفحة واحدة يومياً. */
export async function sweepPhotoOrphans(
  env: PhotoEnv,
  db: Db,
  state: BackupState,
  now: number,
): Promise<{ state: BackupState; scanned: number; deleted: number } | null> {
  if (!photosConfigured(env)) return null;
  const bucket = env.BACKUPS as unknown as PhotoBucket;
  // المسح مرة يومياً؛ المسح نفسه لا يتجاوز صفحة واحدة لكل تشغيل.
  if (
    state.photoScanAt !== null &&
    now - state.photoScanAt < PHOTO_SCAN_INTERVAL_MS &&
    state.photoScanCursor === null
  ) {
    return { state, scanned: 0, deleted: 0 };
  }
  let scanned = 0;
  let deleted = 0;
  const page = await bucket.list({
    prefix: PHOTO_PREFIX,
    limit: PHOTO_SCAN_PAGE,
    ...(state.photoScanCursor ? { cursor: state.photoScanCursor } : {}),
  });
  const listed = page.objects
    .map(object => object.key.slice(PHOTO_PREFIX.length))
    .filter(id => id.length > 0);
  if (listed.length > 0) {
    const live = new Set(
      (
        await db
          .prepare("SELECT id FROM media_object WHERE id IN (?" + ", ?".repeat(listed.length - 1) + ")")
          .bind(...listed)
          .all<{ id: string }>()
      ).results.map(row => String(row.id)),
    );
    scanned = listed.length;
    for (const id of listed) {
      if (live.has(id)) {
        if (state.photoOrphans[id] !== undefined) delete state.photoOrphans[id];
        continue;
      }
      if (state.photoOrphans[id] === undefined) state.photoOrphans[id] = now;
    }
  }
  // ما مضى على رؤيته يتيماً 30 يوماً يغادر.
  for (const [id, firstSeen] of Object.entries(state.photoOrphans)) {
    if (now - firstSeen >= PHOTO_ORPHAN_RETENTION_MS) {
      await bucket.delete(photoKey(id));
      delete state.photoOrphans[id];
      deleted += 1;
      state.photoCopied = Math.max(0, (state.photoCopied ?? 0) - 1);
    }
  }
  state.photoScanCursor = page.truncated ? (page.cursor ?? null) : null;
  state.photoScanAt = now;
  return { state, scanned, deleted };
}

/** أرقام الصور للحالة: الحية من القاعدة، والباقي من عدّادات الحالة. */
export async function photoStats(db: Db, state: BackupState): Promise<PhotoStats> {
  const live = await db.prepare("SELECT count(*) AS n FROM media_object").first<{ n: number }>();
  const liveCount = Number(live?.n ?? 0);
  const copied = state.photoCopied ?? 0;
  const failed = state.photoFailed.length;
  return {
    live: liveCount,
    copied,
    pending: Math.max(0, liveCount - copied - failed),
    failed,
  };
}

/** يقرأ عدد الصور الحية داخل معاملة اللقطة (للبيان). */
export async function livePhotoCount(tx: postgres.TransactionSql): Promise<number> {
  const rows = (await tx.unsafe("SELECT count(*)::int AS n FROM media_object")) as Array<{ n: number }>;
  return Number(rows[0]?.n ?? 0);
}
