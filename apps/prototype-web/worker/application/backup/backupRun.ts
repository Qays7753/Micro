/**
 * تشغيل النسخة الليلية — بند 3 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * الترتيب داخل القفل الاستشاري (قفل جلسة واحد في PostgreSQL يمنع نسختين في
 * اللحظة نفسها):
 *  1. لا ربط `BACKUPS` أو لا `BACKUP_PUBLIC_KEY` → الميزة مطفأة: `not_configured`
 *     والتشغيل المجدول ينجح.
 *  2. معاملة واحدة REPEATABLE READ READ ONLY (dbSnapshot.ts) تُفتح، وفيها
 *     القفل وقراءة الحالة: نسخة جيدة اليوم الأردني (من الحالة، ثم من الوعاء
 *     نفسه) → `skipped`، فلا نسخة ثانية في اليوم مهما تكرر المؤقت.
 *  3. كل جزء: صفحات الجدول → JSON lines → gzip → ختم (backupCrypto.ts) →
 *     `BACKUPS.put` بلا أي بيانات وصفية (لا نوع محتوى، لا أسماء).
 *  4. **البيان يُكتب آخراً** — به وحده تُعدّ النسخة جيدة. انقطاع قبله يترك
 *     أجزاء يتيمة لا تُعدّ ويمسحها التنظيف.
 *  5. التنظيف: ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة (backupRetention.ts).
 *  6. الحالة (`backup.state` في network_settings): آخر نسخة جيدة بأرقامها
 *     للصفحة والتحذير — أرقام وأوقات فقط. تُسجَّل **أولاً** في معاملة قصيرة
 *     تحت قفل خاص يُنتظر (فلا يضيع أثر بيان كُتب إن فشل ما بعده)، ثم تعمل
 *     الصور والتحذير تحت القفل نفسه بلا انتظار — فلا يكتب نداء متزامن فوق
 *     حالة آخر.
 *
 * ثم نسخ الصور الجديدة ومسح يتامى الصور (بند 4) في كل تشغيل مُضبَط، بعزل عن
 * نتيجة نسخة القاعدة. مدخل نقي بلا HTTP: الاستدعاء من scheduledRun والمعالج
 * المجدول والاختبارات (بعناصر وعاء قابلة للحقن).
 */

import type postgres from "postgres";
import type { R2Bucket } from "../../env.ts";
import { ammanDateString } from "../../clock.ts";
import { getSetting, putSetting, sqlOf, type Db } from "../../db/db.ts";
import { isDataCopied, withSnapshot, type SnapshotCatalog, type SnapshotOptions } from "./dbSnapshot.ts";
import { encodeRow, iterateTable } from "./dbPaging.ts";
import {
  createDataKey,
  gzip,
  importBackupPublicKey,
  keyIdOf,
  sealObject,
  sha256Hex,
  utf8,
  wrapDataKey,
} from "./backupCrypto.ts";
import { applyRetention } from "./backupRetention.ts";
import {
  copyNewPhotos,
  livePhotoCount,
  photoStats,
  sweepPhotoOrphans,
  type PhotoStats,
} from "./backupPhotos.ts";
import { warnIfBackupStale } from "./backupWarn.ts";
import {
  BACKUP_ADVISORY_LOCK,
  BACKUP_MANIFEST_FORMAT,
  BACKUP_STATE_KEY,
  BACKUP_STATE_LOCK,
  manifestKey,
  newBackupId,
  parseBackupState,
  partKey,
  type BackupManifest,
  type BackupPartInfo,
  type BackupState,
} from "./backupFormat.ts";

/** الشكل الذي يستعمله النسخ من ربط R2 — جزء من R2Bucket الحقيقي. */
export interface BackupBucket {
  put(key: string, value: ArrayBuffer | ArrayBufferView | string): Promise<unknown>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: Array<{ key: string; size: number }>;
    truncated: boolean;
    cursor?: string;
  }>;
  delete(key: string): Promise<void>;
}

export interface BackupEnv {
  MEDIA?: R2Bucket;
  BACKUPS?: R2Bucket;
  BACKUP_PUBLIC_KEY?: string;
}

export type NightlyBackupResult =
  | { status: "not_configured" }
  | { status: "skipped"; reason: "already_running" | "already_done_today"; day: string; photos?: PhotoStats }
  | {
      status: "done";
      backupId: string;
      day: string;
      parts: number;
      rows: number;
      bytes: number;
      seconds: number;
      photos?: PhotoStats;
    };

export const DEFAULT_BACKUP_SNAPSHOT: SnapshotOptions = { pageRows: 1000, pageBytes: 1024 * 1024 };

/** خطأ تشغيل النسخ برمز صريح — المستدعي (أمر Node) يترجمه إلى مخرج غير صفري. */
export type BackupRunErrorCode = "manifest_without_state";
export class BackupRunError extends Error {
  readonly code: BackupRunErrorCode;
  constructor(code: BackupRunErrorCode) {
    super(`backup run failed: ${code}`);
    this.name = "BackupRunError";
    this.code = code;
  }
}

type SnapshotOutcome =
  | { kind: "skipped"; reason: "already_running" | "already_done_today" }
  | { kind: "done"; backupId: string; parts: number; rows: number; bytes: number; finishedAt: number };

/** الميزة مفعلة فقط بربط الوعاء والمفتاح العام معاً. */
export function backupConfigured(
  env: BackupEnv,
): env is BackupEnv & { BACKUPS: R2Bucket; BACKUP_PUBLIC_KEY: string } {
  return (
    typeof env.BACKUPS === "object" &&
    env.BACKUPS !== null &&
    typeof env.BACKUP_PUBLIC_KEY === "string" &&
    env.BACKUP_PUBLIC_KEY.length > 0
  );
}

/** يقرأ الحالة من القاعدة — الحالة الفارغة إن لم توجد أو تلف نصها. */
export async function readBackupState(db: Db): Promise<BackupState> {
  return parseBackupState(await getSetting<unknown>(db, BACKUP_STATE_KEY, null));
}

export async function writeBackupState(db: Db, state: BackupState, now: number): Promise<void> {
  await putSetting(db, BACKUP_STATE_KEY, state, "backup", now);
}

async function readBackupStateInTx(tx: postgres.Sql): Promise<BackupState> {
  const rows = (await tx.unsafe("SELECT value_json FROM network_settings WHERE key = $1", [
    BACKUP_STATE_KEY,
  ])) as Array<{ value_json: string }>;
  return parseBackupState(rows[0]?.value_json);
}

async function writeStateInTx(tx: postgres.Sql, state: BackupState, now: number): Promise<void> {
  await tx.unsafe(
    "INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES ($1, $2, $3, $4) " +
      "ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    [BACKUP_STATE_KEY, JSON.stringify(state), now, "backup"],
  );
}

/**
 * معاملة قصيرة تحت قفل مرحلة الحالة (قفل معاملة: يُحرَّر تلقائياً بالالتزام
 * أو التراجع). الجسم يستعمل `txDb` وحده — كل استعلاماته على الاتصال نفسه
 * (عميل العامل اتصال واحد: طلب اتصال ثانٍ من المجمّع داخل المعاملة يعلّق).
 * `wait=false` يعيد null إن كان القفل مشغولاً — تشغيل آخر يعدّل الحالة الآن.
 */
async function withStateLock<T>(db: Db, wait: boolean, work: (txDb: Db) => Promise<T>): Promise<T | null> {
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

/** هل يوجد بيان لليوم الأردني في الوعاء؟ (مصدر الحقيقة: البيان المكتوب.) */
export async function hasManifestOnDay(bucket: Pick<BackupBucket, "list">, day: string): Promise<boolean> {
  let cursor: string | undefined;
  for (;;) {
    const page = await bucket.list({ prefix: `b/${day}/`, limit: 1000, ...(cursor ? { cursor } : {}) });
    if (page.objects.some(object => object.key.endsWith("/m"))) return true;
    if (!page.truncated || page.cursor === undefined) return false;
    cursor = page.cursor;
  }
}

/**
 * التشغيل الكامل للنسخة الليلية. يعيد النتيجة بلا أي قيمة سرّية. الفشل
 * يرمي استثناءً ليحوّله المستدعي إلى ملخّص خطأ بمعرّف عشوائي (نمط
 * runScheduledTask) — لا رسالة خام في السجلات.
 */
export async function runNightlyBackup(env: BackupEnv, db: Db, now: number): Promise<NightlyBackupResult> {
  if (!backupConfigured(env)) return { status: "not_configured" };
  const bucket = env.BACKUPS as unknown as BackupBucket;
  const publicKey = await importBackupPublicKey(env.BACKUP_PUBLIC_KEY);
  const kid = await keyIdOf(publicKey);
  const day = ammanDateString(now);
  const startedAt = Date.now();
  // فشل نسخة القاعدة لا يمنع فحص الصور وتحذير الإدارة بعده — فيُلتقط
  // الخطأ هنا ويُعاد رميه بعد الفحصين، فيبقى التحذير صادقاً حين تتعذر النسخ.
  let outcome: SnapshotOutcome | null = null;
  let snapshotError: unknown;
  try {
    outcome = await withSnapshot(sqlOf(db), async (tx, catalog) => {
      // قفل جلسة: نسخة واحدة في اللحظة. فشل أخذه = نسخة أخرى جارية الآن.
      const locked = (await tx.unsafe("SELECT pg_try_advisory_lock($1::bigint) AS ok", [
        BACKUP_ADVISORY_LOCK,
      ])) as Array<{ ok: boolean }>;
      if (locked[0]?.ok !== true) return { kind: "skipped" as const, reason: "already_running" as const };
      try {
        const state = await readBackupStateInTx(tx);
        const live = await livePhotoCount(tx);
        const photosNow: PhotoStats = {
          live,
          copied: state.photoCopied,
          pending: Math.max(0, live - state.photoCopied - state.photoFailed.length),
          failed: state.photoFailed.length,
        };
        if (state.lastGood?.day === day) {
          return { kind: "skipped" as const, reason: "already_done_today" as const };
        }
        // بيان على الوعاء لليوم دون أن تسجّله الحالة = نتيجة رفع غير واضحة في
        // تشغيل سابق: نسخة «مشكوك فيها» فشل صريح لا تخطٍّ يُقرأ كنجاح (والخادم
        // لا يملك المفتاح الخاص ليقرأ البيان ويستعيد أرقامه).
        if (await hasManifestOnDay(bucket, day)) throw new BackupRunError("manifest_without_state");
        // مفتاح بيانات جديد لهذه النسخة وحدها، مغلف بالمفتاح العام مرة واحدة.
        const backupId = newBackupId();
        const dataKey = await createDataKey();
        const wrapped = await wrapDataKey(publicKey, dataKey);
        const parts: BackupPartInfo[] = [];
        for (const table of catalog.tables) {
          if (!isDataCopied(table.name)) continue;
          for await (const page of iterateTable(tx, table, DEFAULT_BACKUP_SNAPSHOT)) {
            if (page.length === 0) continue;
            const plain = utf8(page.map(row => `${encodeRow(row)}\n`).join(""));
            const sealed = await sealObject({ dataKey, wrapped, kid, plaintext: await gzip(plain) });
            const n = parts.length;
            await bucket.put(partKey(day, backupId, n), sealed);
            parts.push({
              n,
              table: table.name,
              rows: page.length,
              plainBytes: plain.length,
              sha256: await sha256Hex(plain),
              cipherBytes: sealed.length,
            });
          }
        }
        // البيان آخراً: به وحده تُعدّ النسخة.
        const manifest: BackupManifest = {
          format: BACKUP_MANIFEST_FORMAT,
          backupId,
          day,
          startedAt,
          finishedAt: Date.now(),
          catalog,
          parts,
          tables: tableRows(catalog, parts),
          photos: photosNow,
        };
        const sealedManifest = await sealObject({
          dataKey,
          wrapped,
          kid,
          plaintext: await gzip(utf8(JSON.stringify(manifest))),
        });
        await bucket.put(manifestKey(day, backupId), sealedManifest);
        // التنظيف داخل القفل: لا يُمسح جزء تشغيل جارٍ في لحظة أخرى. فشله لا
        // يُسقط نسخة تمّ بيانها — يُذكر باسم الخطأ فقط.
        try {
          await applyRetention(bucket, day);
        } catch (error) {
          console.error(`nightly backup retention failed name=${errorName(error)}`);
        }
        return {
          kind: "done" as const,
          backupId,
          parts: parts.length,
          rows: parts.reduce((sum, part) => sum + part.rows, 0),
          bytes: parts.reduce((sum, part) => sum + part.cipherBytes, 0) + sealedManifest.length,
          finishedAt: Date.now(),
        };
      } finally {
        // يُفتح القفل على الجلسة نفسها قبل إغلاق المعاملة (وفي الإنتاج يغلق
        // الاتصال بالطلب على أي حال). إن كان الاتصال قد سقط فالقفل سقط معه،
        // ولا يُترك خطأ الفتح يحجب الخطأ الأصلي.
        try {
          await tx.unsafe("SELECT pg_advisory_unlock($1::bigint)", [BACKUP_ADVISORY_LOCK]);
        } catch {
          /* القفل انتهى مع الجلسة. */
        }
      }
    });
  } catch (error) {
    snapshotError = error;
  }
  // (أ) تسجيل آخر نسخة جيدة **أولاً** — قبل الصور والتحذير — في معاملة قصيرة
  // تحت قفل يُنتظر: تُقرأ الحالة الحية وتُدمج مع نتيجة هذا التشغيل، فلا يكتب
  // نداء متزامن فوق أثر نسخة تمّت (لا كتابة عمياء).
  await withStateLock(db, true, async txDb => {
    const tx = sqlOf(txDb);
    const live = await readBackupStateInTx(tx);
    await writeStateInTx(
      tx,
      {
        ...live,
        enabledAt: live.enabledAt ?? now,
        lastGood:
          outcome?.kind === "done"
            ? {
                backupId: outcome.backupId,
                day,
                finishedAt: outcome.finishedAt,
                bytes: outcome.bytes,
                rows: outcome.rows,
                parts: outcome.parts,
                photos: live.photoCopied ?? 0,
              }
            : live.lastGood,
        lastAttemptAt: now,
      },
      now,
    );
  });
  // (ب) الصور (بند 4) ثم تحذير الإدارة (بند 5) تحت القفل نفسه بلا انتظار:
  // إن كان نداء آخر يعمل الآن يُتخطى الجانب في هذا النداء — النسخة نفسها تمّت
  // وسُجلت — فلا تُعدّ صورة مرتين ولا تُفقد نتيجة آخر.
  let photos: PhotoStats | undefined;
  await withStateLock(db, false, async txDb => {
    const tx = sqlOf(txDb);
    let state = await readBackupStateInTx(tx);
    try {
      const copy = await copyNewPhotos(env, txDb, state, now);
      const afterCopy = copy?.state ?? state;
      const sweep = await sweepPhotoOrphans(env, txDb, afterCopy, now);
      state = sweep?.state ?? afterCopy;
      photos = await photoStats(txDb, state);
    } catch (error) {
      console.error(`nightly backup photos failed name=${errorName(error)}`);
    }
    try {
      state = (await warnIfBackupStale(txDb, state, now)).state;
    } catch (error) {
      console.error(`nightly backup warning failed name=${errorName(error)}`);
    }
    await writeStateInTx(tx, state, now);
  });
  if (snapshotError !== undefined) throw snapshotError;
  if (outcome === null) throw new Error("backup snapshot produced no outcome");
  if (outcome.kind === "skipped") return { status: "skipped", reason: outcome.reason, day, photos };
  return {
    status: "done",
    backupId: outcome.backupId,
    day,
    parts: outcome.parts,
    rows: outcome.rows,
    bytes: outcome.bytes,
    seconds: Math.round((Date.now() - startedAt) / 100) / 10,
    photos,
  };
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

function tableRows(catalog: SnapshotCatalog, parts: BackupPartInfo[]): BackupManifest["tables"] {
  return catalog.tables
    .filter(table => isDataCopied(table.name))
    .map(table => ({
      name: table.name,
      rows: parts.filter(part => part.table === table.name).reduce((sum, part) => sum + part.rows, 0),
    }));
}
