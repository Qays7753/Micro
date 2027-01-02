/**
 * بند 4 من أمر النسخ الليلي المشفّر — اختبار القبول لنسخ الصور:
 *  - الصور الجديدة تُنسخ إلى الوعاء المنفصل **بدفعات صغيرة لكل تشغيل حتى
 *    اللحاق** (7 صور بحد 3: 3 ثم 3 ثم 1 ثم 0).
 *  - النسخة مشفّرة بمفتاح خاص بكل صورة وتُفك بالمفتاح الخاص إلى بايتات
 *    الأصل نفسها؛ والمفتاح `ph/<معرّف>` بلا مسار الأصل ولا غرضه ولا نوعه،
 *    وبلا أي بيانات وصفية في R2.
 *  - الصورة التي يفشل نسخها لا تحجب غيرها: تُسجَّل وتُعاد محاولتها (حتى 5)
 *    والطابور يمضي.
 *  - الصورة المحذوفة من الأصل تغادر النسخة بعد 30 يوماً لا قبلها.
 *  - بلا وعاء النسخ أو بلا المفتاح لا يُنسخ شيء (not_configured).
 *
 * فوق عامل workerd حقيقي بوعاءَي R2 محليين وPostgreSQL حقيقية.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/db.ts";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { memoryBucket } from "./backup.helpers.ts";
import {
  generateBackupKeyPair,
  importBackupPrivateKey,
  openObject,
} from "../application/backup/backupCrypto.ts";
import { PHOTO_PREFIX } from "../application/backup/backupFormat.ts";
import { copyNewPhotos, photoStats, type PhotoStats } from "../application/backup/backupPhotos.ts";
import type { R2Bucket } from "../env.ts";
import {
  readBackupState,
  runNightlyBackup,
  writeBackupState,
  type BackupEnv,
  type NightlyBackupResult,
} from "../application/backup/backupRun.ts";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2027-01-01T21:30:00.000Z");

type TestBucket = {
  put(key: string, value: ArrayBuffer | ArrayBufferView | string): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(
    key: string,
  ): Promise<{ httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } | null>;
  list(options?: {
    prefix?: string;
    limit?: number;
  }): Promise<{ objects: Array<{ key: string }>; truncated: boolean }>;
  delete(key: string): Promise<void>;
};

interface SeededPhoto {
  id: string;
  bytes: Uint8Array;
}

/** إحصاءات الصور من نتيجة التشغيل (الحقل اختياري في النتيجة). */
function photosOf(result: NightlyBackupResult) {
  const photos = (result as { photos?: unknown }).photos;
  expect(photos).toBeDefined();
  return photos as PhotoStats;
}

describe("بند 4 — نسخ الصور", () => {
  let worker: WorkerInstance;
  let db: Db;
  let privateKey: CryptoKey;
  let publicPem: string;
  let env: BackupEnv & { MEDIA: R2Bucket; BACKUPS: R2Bucket };
  let media: TestBucket;
  let backups: TestBucket;

  async function seedPhoto(index: number, withObject = true): Promise<SeededPhoto> {
    const identity = await db.prepare("SELECT id FROM network_identity LIMIT 1").first<{ id: string }>();
    const id = `med_${index.toString(16).padStart(32, "0")}`;
    const r2Key = `media/project_photo/secret-segment-${index}`;
    const bytes = Uint8Array.from({ length: 64 + index }, (_, position) => (position * 7 + index) % 256);
    await db
      .prepare(
        "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        id,
        r2Key,
        identity!.id,
        "project_photo",
        "image/jpeg",
        bytes.length,
        "pending",
        T0 - 10_000 + index,
      )
      .run();
    if (withObject) await media.put(r2Key, bytes);
    return { id, bytes };
  }

  async function photoKeys(): Promise<string[]> {
    return (await backups.list({ prefix: PHOTO_PREFIX, limit: 1000 })).objects
      .map(object => object.key)
      .sort();
  }

  beforeAll(async () => {
    const pair = await generateBackupKeyPair(3072);
    publicPem = pair.publicPem;
    privateKey = await importBackupPrivateKey(pair.privatePem);
    // العامل لم يعد يحمل وعاء نسخ ولا مفتاحاً (الأمر الثاني بند 3): وعاء النسخ
    // هنا وعاء في الذاكرة بشكل R2Bucket — كما يراه أمر Node عبر محوّل S3.
    worker = await startWorker();
    db = await rawDb(worker);
    await signInAs(worker, { sub: "photo-owner", email: "photo-owner@example.test" });
    media = (await worker.mf.getR2Bucket("MEDIA")) as unknown as TestBucket;
    backups = memoryBucket() as unknown as TestBucket;
    env = {
      MEDIA: media as unknown as R2Bucket,
      BACKUPS: backups as unknown as R2Bucket,
      BACKUP_PUBLIC_KEY: publicPem,
    };
  });

  afterAll(async () => {
    await worker.close();
  });

  it("الجديدة تُنسخ بدفعات صغيرة حتى اللحاق (حد 3: 3 ثم 3 ثم 1 ثم 0)، مشفّرة بمفتاح خاص بكل صورة، بمفاتيح بلا أسماء", async () => {
    const photos: SeededPhoto[] = [];
    for (let index = 1; index <= 7; index += 1) photos.push(await seedPhoto(index));
    let state = await readBackupState(db);
    const copiedPerRun: number[] = [];
    let report = null;
    for (let run = 0; run < 4; run += 1) {
      report = await copyNewPhotos(env, db, state, T0, { batchLimit: 3 });
      state = report!.state;
      copiedPerRun.push(report!.copiedNow);
    }
    expect(copiedPerRun).toEqual([3, 3, 1, 0]);
    expect(report!.stats).toEqual({ live: 7, copied: 7, pending: 0, failed: 0 });
    await writeBackupState(db, state, T0);

    const keys = await photoKeys();
    expect(keys).toHaveLength(7);
    for (const photo of photos) {
      const key = `${PHOTO_PREFIX}${photo.id}`;
      expect(keys).toContain(key);
      const object = await backups.get(key);
      const opened = await openObject(new Uint8Array(await object!.arrayBuffer()), privateKey);
      expect(Array.from(opened.plaintext)).toEqual(Array.from(photo.bytes));
      const head = await backups.head(key);
      expect(head?.httpMetadata?.contentType).toBeUndefined();
      expect(Object.keys(head?.customMetadata ?? {})).toHaveLength(0);
    }
    for (const key of keys) {
      expect(key).toMatch(/^ph\/med_[0-9a-f]{32}$/);
      expect(key).not.toContain("project_photo");
      expect(key).not.toContain("secret-segment");
      expect(key).not.toContain("image");
    }
  });

  it("التشغيل الكامل ينسخ ما استجد ولا يعيد نسخ القديم؛ وصورة تفشل لا تحجب غيرها وتُعاد محاولتها حتى 5", async () => {
    const broken = await seedPhoto(20, false);
    const good = await seedPhoto(21);
    const run = await runNightlyBackup(env, db, T0 + 60_000);
    expect(run.status).toBe("done");
    expect(photosOf(run)).toEqual({ live: 9, copied: 8, failed: 1, pending: 0 });
    expect(await photoKeys()).toContain(`${PHOTO_PREFIX}${good.id}`);
    expect(await photoKeys()).not.toContain(`${PHOTO_PREFIX}${broken.id}`);
    let state = await readBackupState(db);
    expect(state.photoFailed).toEqual([{ id: broken.id, fails: 1 }]);
    for (let attempt = 2; attempt <= 4; attempt += 1) {
      await runNightlyBackup(env, db, T0 + 60_000 + attempt * 60_000);
      state = await readBackupState(db);
      expect(state.photoFailed).toEqual([{ id: broken.id, fails: attempt }]);
    }
    // المحاولة الخامسة: يبلغ الحد فيُترك (وليس انتظاراً أبدياً)، والطابور يمضي بعده.
    await runNightlyBackup(env, db, T0 + 60_000 + 5 * 60_000);
    expect((await readBackupState(db)).photoFailed).toEqual([]);
    const later = await seedPhoto(22);
    const after = await runNightlyBackup(env, db, T0 + 60_000 + 6 * 60_000);
    state = await readBackupState(db);
    expect(state.photoFailed).toEqual([]);
    expect(await photoKeys()).toContain(`${PHOTO_PREFIX}${later.id}`);
    expect(photosOf(after)).toMatchObject({ live: 10, failed: 0 });
    expect((await photoStats(db, state)).live).toBe(10);
  });

  it("المحذوفة من الأصل تغادر النسخة بعد 30 يوماً لا قبلها", async () => {
    const victim = await seedPhoto(30);
    await runNightlyBackup(env, db, T0 + 2 * DAY);
    expect(await photoKeys()).toContain(`${PHOTO_PREFIX}${victim.id}`);
    const copiedBefore = (await readBackupState(db)).photoCopied;
    await db.prepare("DELETE FROM media_object WHERE id = ?").bind(victim.id).run();
    // اليوم التالي: المسح يراها يتيمة ويسجّل وقت الرؤية — وتبقى في الوعاء.
    await runNightlyBackup(env, db, T0 + 3 * DAY);
    expect(await photoKeys()).toContain(`${PHOTO_PREFIX}${victim.id}`);
    let state = await readBackupState(db);
    expect(state.photoOrphans[victim.id]).toBe(T0 + 3 * DAY);
    // بعد 29 يوماً من رؤيتها: تبقى.
    await runNightlyBackup(env, db, T0 + 3 * DAY + 29 * DAY);
    expect(await photoKeys()).toContain(`${PHOTO_PREFIX}${victim.id}`);
    // بعد 31 يوماً: تغادر، وعدّاد المنسوخ ينقص واحداً.
    const late = await runNightlyBackup(env, db, T0 + 3 * DAY + 31 * DAY);
    expect(await photoKeys()).not.toContain(`${PHOTO_PREFIX}${victim.id}`);
    state = await readBackupState(db);
    expect(state.photoOrphans[victim.id]).toBeUndefined();
    expect(state.photoCopied).toBe(copiedBefore - 1);
    expect(photosOf(late)).toMatchObject({ copied: copiedBefore - 1 });
  });

  it("بلا وعاء النسخ أو بلا المفتاح لا يُنسخ شيء", async () => {
    const before = await photoKeys();
    await seedPhoto(40);
    const mediaBucket = media as unknown as R2Bucket;
    const backupBucket = backups as unknown as R2Bucket;
    expect(
      await runNightlyBackup({ MEDIA: mediaBucket, BACKUP_PUBLIC_KEY: publicPem }, db, T0 + 40 * DAY),
    ).toEqual({
      status: "not_configured",
    });
    expect(await runNightlyBackup({ MEDIA: mediaBucket, BACKUPS: backupBucket }, db, T0 + 40 * DAY)).toEqual({
      status: "not_configured",
    });
    expect(await photoKeys()).toEqual(before);
  });
});
