/**
 * بند 3 من أمر النسخ الليلي المشفّر — اختبار القبول للتخزين:
 *  - بلا ربط BACKUPS أو بلا المفتاح العام: الميزة مطفأة، والتشغيل المجدول
 *    ينجح (200) ويقول `not_configured`.
 *  - بالربط والمفتاح: نسخة تُكتب في وعاء **منفصل** عن MEDIA؛ الأجزاء أولاً
 *    والبيان **آخراً**؛ المفاتيح بلا أي اسم جدول ولا بيانات وصفية؛ والبيان
 *    والأجزاء يُفكان بالمفتاح الخاص وحده بأرقام مطابقة للقاعدة.
 *  - نسخة واحدة في اليوم الأردني مهما تكرر التشغيل؛ ونداءان في اللحظة
 *    نفسها ينتجان نسخة واحدة.
 *  - التنظيف: ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة (خطة نقية بأيام ثابتة).
 *  - انقطاع في منتصف النسخ لا يترك بياناً (لا نسخة تُعدّ) ويعود التشغيل بعده.
 *  - فشل التنظيف بعد كتابة البيان لا يُسقط النسخة؛ والحالة تسجّل آخر نسخة
 *    جيدة ولا يفقدها نداء متزامن.
 *
 * فوق PostgreSQL حقيقية وعامل workerd حقيقي بوعاء R2 محلي (Miniflare).
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/db.ts";
import { PgDb } from "../db/pg.ts";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import {
  generateBackupKeyPair,
  gunzip,
  importBackupPrivateKey,
  openObject,
  utf8,
} from "../application/backup/backupCrypto.ts";
import {
  manifestKey,
  parseBackupKey,
  partKey,
  type BackupManifest,
} from "../application/backup/backupFormat.ts";
import { planRetention } from "../application/backup/backupRetention.ts";
import { readBackupState, runNightlyBackup, type BackupBucket } from "../application/backup/backupRun.ts";

/** الوعاء كما يراه الاختبار: قائمة النواة + قراءة ورؤوس من Miniflare. */
type TestBucket = BackupBucket & {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(
    key: string,
  ): Promise<{ httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } | null>;
};
import { ammanDateString } from "../clock.ts";

const TOKEN = "unit-test-scheduled-token-not-a-real-secret";
const PATH = "/api/internal/delivery-v2/scheduled/run";
const NOW = Date.parse("2027-01-01T21:30:00.000Z"); // 00:30 ليلة 2/1/2027 بتوقيت عمّان

function postHeaders(headers: Record<string, string>): Record<string, string> {
  return { "x-micro-api": "1", "x-scheduled-token": TOKEN, ...headers };
}

interface DoorBody {
  ok: boolean;
  taskStatus: Record<string, "ok" | "error">;
  nightlyBackup: Record<string, unknown>;
}

async function runDoor(worker: WorkerInstance): Promise<{ status: number; body: DoorBody }> {
  const response = await worker.fetch(PATH, { method: "POST", headers: postHeaders({}) });
  return { status: response.status, body: (await response.json()) as DoorBody };
}

async function bucketOf(worker: WorkerInstance): Promise<TestBucket> {
  return (await worker.mf.getR2Bucket("BACKUPS")) as unknown as TestBucket;
}

async function keysOf(bucket: Pick<BackupBucket, "list">): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await bucket.list({ limit: 1000, ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects.map(object => object.key));
    if (!page.truncated || page.cursor === undefined) return keys.sort();
    cursor = page.cursor;
  }
}

/** وعاء في الذاكرة يفشل عند العنصر رقم failAt (محاكاة انقطاع)، ويمكنه رفض المسح. */
function fakeBucket(
  failAt: number | null = null,
  failDelete = false,
): BackupBucket & { puts: string[]; deletes: number } {
  const store = new Map<string, ArrayBuffer | ArrayBufferView | string>();
  const puts: string[] = [];
  let deletes = 0;
  const sizeOf = (value: ArrayBuffer | ArrayBufferView | string): number =>
    typeof value === "string" ? value.length : value.byteLength;
  return {
    puts,
    async put(key, value) {
      if (puts.length === failAt) throw new Error("simulated outage");
      puts.push(key);
      store.set(key, value);
      return {};
    },
    async list(options) {
      const objects = [...store.keys()]
        .filter(key => options?.prefix === undefined || key.startsWith(options.prefix))
        .map(key => ({ key, size: sizeOf(store.get(key)!) }));
      return { objects, truncated: false };
    },
    async delete(key) {
      deletes += 1;
      if (failDelete) throw new Error("simulated delete outage");
      store.delete(key);
    },
    get deletes() {
      return deletes;
    },
  };
}

describe("بند 3 — التخزين في ربط BACKUPS منفصلاً عن MEDIA", () => {
  describe("الميزة مطفأة: التشغيل المجدول ينجح ويقول not_configured", () => {
    let worker: WorkerInstance;
    beforeAll(async () => {
      worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
    });
    afterAll(async () => {
      await worker.close();
    });

    it("بلا ربط BACKUPS ولا مفتاح", async () => {
      const { status, body } = await runDoor(worker);
      expect(status).toBe(200);
      expect(body.ok).toBe(true);
      expect(body.taskStatus["nightly-backup"]).toBe("ok");
      expect(body.nightlyBackup).toEqual({ status: "not_configured" });
    });
  });

  describe("الميزة مضبوطة", () => {
    let worker: WorkerInstance;
    let privateKey: CryptoKey;
    let publicPem: string;
    let db: Db;

    beforeAll(async () => {
      const pair = await generateBackupKeyPair(3072);
      publicPem = pair.publicPem;
      privateKey = await importBackupPrivateKey(pair.privatePem);
      worker = await startWorker({
        r2Buckets: ["BACKUPS"],
        bindings: { SCHEDULED_RUN_TOKEN: TOKEN, BACKUP_PUBLIC_KEY: publicPem },
      });
      db = await rawDb(worker);
      await signInAs(worker, { sub: "backup-owner", email: "backup-owner@example.test" });
    });
    afterAll(async () => {
      await worker.close();
    });

    it("بلا المفتاح العام يبقى not_configured (الربط وحده لا يكفي)", async () => {
      const bare = await startWorker({ r2Buckets: ["BACKUPS"], bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
      try {
        const { status, body } = await runDoor(bare);
        expect(status).toBe(200);
        expect(body.nightlyBackup).toEqual({ status: "not_configured" });
        expect(await keysOf(await bucketOf(bare))).toEqual([]);
      } finally {
        await bare.close();
      }
    });

    it("المفتاح وحده بلا ربط يبقى not_configured (استدعاء النواة مباشرة)", async () => {
      const result = await runNightlyBackup({ BACKUP_PUBLIC_KEY: publicPem }, db, NOW);
      expect(result).toEqual({ status: "not_configured" });
    });

    it("نسخة كاملة: الأجزاء أولاً والبيان آخراً، في وعاء منفصل، بمفاتيح بلا أسماء، تُفك بالمفتاح الخاص بأرقام مطابقة", async () => {
      const { status, body } = await runDoor(worker);
      expect(status).toBe(200);
      expect(body.taskStatus["nightly-backup"]).toBe("ok");
      expect(body.nightlyBackup.status).toBe("done");
      const { backupId, parts, rows } = body.nightlyBackup as {
        backupId: string;
        parts: number;
        rows: number;
      };
      expect(backupId).toMatch(/^[0-9a-f]{32}$/);
      // قاعدة هذا العامل مفرَّغة (startWorker تفرّغ الجداول) وفيها صفوف دخول
      // المالك فقط: جدول واحد بلا صفوف لا يكتب جزءًا.
      expect(parts).toBeGreaterThanOrEqual(2);
      expect(rows).toBeGreaterThanOrEqual(2);

      const bucket = await bucketOf(worker);
      const keys = await keysOf(bucket);
      // وعاء الصور لم يُلمس: النسخ في الوعاء المنفصل فقط.
      const media = (await worker.mf.getR2Bucket("MEDIA")) as unknown as TestBucket;
      expect((await media.list({ limit: 10 })).objects).toHaveLength(0);

      const day = ammanDateString(NOW);
      // التشغيل استعمل ساعته الحقيقية؛ نقرأ اليوم من الحالة لا من NOW.
      const state = await readBackupState(db);
      expect(state.lastGood?.backupId).toBe(backupId);
      const manifestPath = manifestKey(state.lastGood!.day, backupId);
      expect(keys.filter(key => parseBackupKey(key)?.kind === "manifest")).toEqual([manifestPath]);
      const partKeys = keys.filter(key => parseBackupKey(key)?.kind === "part");
      expect(partKeys).toHaveLength(parts);
      // كل المفاتيح: بادئة ويوم ومعرّف ورقم فقط — لا اسم جدول ولا نوع محتوى.
      for (const key of keys) {
        expect(key).toMatch(/^b\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\/(m|p\/\d{4})$/);
        expect(key).not.toMatch(/identity|media|sale|box|network|mk_/);
      }
      const mediaObject = await bucket.head(partKeys[0]!);
      expect(mediaObject?.httpMetadata?.contentType).toBeUndefined();
      expect(Object.keys(mediaObject?.customMetadata ?? {})).toHaveLength(0);

      // البيان يُفك بالمفتاح الخاص، وأرقامه تطابق القاعدة والأجزاء.
      const manifestBytes = new Uint8Array(await (await bucket.get(manifestPath)!)!.arrayBuffer());
      const manifest: BackupManifest = JSON.parse(
        new TextDecoder().decode(await gunzip((await openObject(manifestBytes, privateKey)).plaintext)),
      );
      expect(manifest.format).toBe("micro-backup/1");
      expect(manifest.backupId).toBe(backupId);
      // عدد كل جدول في البيان = count(*) في القاعدة مباشرة (وليس من مخرجات الكود).
      for (const table of manifest.tables) {
        const counted = await db.prepare(`SELECT count(*) AS n FROM "${table.name}"`).first<{ n: number }>();
        // network_settings تكسب بعد اللقطة صفاً واحداً هو حالة النسخ نفسها.
        if (table.name === "network_settings") {
          expect(Number(counted?.n ?? 0) - table.rows, table.name).toBeLessThanOrEqual(1);
        } else {
          expect(table.rows, table.name).toBe(Number(counted?.n ?? 0));
        }
      }
      expect(manifest.tables.reduce((sum, table) => sum + table.rows, 0)).toBe(rows);
      expect(manifest.catalog.migrations).toHaveLength(0);
      expect(manifest.photos.live).toBe(0);
      // كل جزء يُفك ويطابق بصمته وعدد صفوفه في البيان.
      for (const part of manifest.parts) {
        const bytes = new Uint8Array(
          await (await bucket.get(partKey(state.lastGood!.day, backupId, part.n))!)!.arrayBuffer(),
        );
        const plain = await gunzip((await openObject(bytes, privateKey)).plaintext);
        const text = new TextDecoder().decode(plain);
        expect(text.split("\n").filter(line => line.length > 0)).toHaveLength(part.rows);
        expect(utf8(text).length).toBe(part.plainBytes);
        expect(part.cipherBytes).toBe(bytes.length);
      }
      // من غير المفتاح الخاص: لا كلمة من المحتوى في عنصر مخزّن.
      const sample = new TextDecoder().decode(manifestBytes);
      expect(sample).not.toContain("mk_area");
      expect(sample).not.toContain("network_identity");
    });

    it("نسخة واحدة في اليوم الأردني: التشغيل الثاني يُتخطى ولا يزيد شيء في الوعاء", async () => {
      const before = await keysOf(await bucketOf(worker));
      const { body } = await runDoor(worker);
      expect(body.taskStatus["nightly-backup"]).toBe("ok");
      expect(body.nightlyBackup.status).toBe("skipped");
      expect(body.nightlyBackup.reason).toBe("already_done_today");
      expect(await keysOf(await bucketOf(worker))).toEqual(before);
    });

    it("نداءان في اللحظة نفسها ينتجان نسخة واحدة (قفل جلسة في PostgreSQL)", async () => {
      // قاعدة نظيفة بلا نسخة اليوم: عامل جديد له قاعدته... نفس القاعدة؛ نمسح الحالة والوعاء.
      const bucket = await bucketOf(worker);
      for (const key of await keysOf(bucket)) await bucket.delete(key);
      if (db instanceof PgDb) {
        await db.sqlClient()`DELETE FROM network_settings WHERE key = 'backup.state'`;
      }
      const [first, second] = await Promise.all([runDoor(worker), runDoor(worker)]);
      const statuses = [first.body.nightlyBackup.status, second.body.nightlyBackup.status].sort();
      expect(statuses).toEqual(["done", "skipped"]);
      const skipped = [first, second].find(run => run.body.nightlyBackup.status === "skipped");
      expect(["already_running", "already_done_today"]).toContain(skipped!.body.nightlyBackup.reason);
      const manifests = (await keysOf(bucket)).filter(key => parseBackupKey(key)?.kind === "manifest");
      expect(manifests).toHaveLength(1);
      // الحالة بعد النداءين تسجّل النسخة الجديدة: النداء المتخطى لا يكتب فوقها
      // بحالة أقدم (كتابة الحالة تحت قفل تُقرأ فيه الحالة الحية).
      const state = await readBackupState(db);
      expect(state.lastGood?.day).toBe(ammanDateString(Date.now()));
      expect(state.lastGood?.parts).toBeGreaterThan(0);
    });
  });

  describe("التنظيف والانقطاع (نواة نقية ووعاء محاكى)", () => {
    it("ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة؛ واليتيمة من يوم سابق تُمسح", () => {
      const objects: Array<{ key: string; size: number }> = [];
      const good = (day: string, n: number) => {
        const id = n.toString(16).padStart(32, "0");
        objects.push({ key: `b/${day}/${id}/m`, size: 10 }, { key: `b/${day}/${id}/p/0000`, size: 10 });
        return `${day}/${id}`;
      };
      const days = [
        "2026-10-01",
        "2026-10-15",
        "2026-11-01",
        "2026-11-15",
        "2026-11-25",
        "2026-11-28",
        "2026-11-30",
        "2026-12-02",
        "2026-12-04",
        "2026-12-06",
      ];
      const ids = days.map((day, index) => good(day, index + 1));
      // يتيمة: بلا بيان، من أمس → تُمسح؛ ومن اليوم → تبقى (قد تكون جارية).
      const orphanOld = `${"f".repeat(31)}1`;
      const orphanToday = `${"f".repeat(31)}2`;
      objects.push({ key: `b/2026-12-31/${orphanOld}/p/0000`, size: 10 });
      objects.push({ key: `b/2027-01-01/${orphanToday}/p/0000`, size: 10 });
      objects.push({ key: "ph/0123456789abcdef", size: 5 }); // صورة: خارج التنظيف
      const plan = planRetention(objects, "2027-01-01");
      // قبل 2026-12-02 سبعة أيام قديمة؛ آخر 7 جيدة تشمل أربعة منها (11-15، 11-25، 11-28، 11-30) فتبقى.
      expect(plan.deletedGood).toEqual([ids[2], ids[1], ids[0]]);
      expect(plan.keptGood).toHaveLength(7);
      expect(plan.deletedOrphans).toEqual([`2026-12-31/${orphanOld}`]);
      expect(plan.delete).toHaveLength(3 * 2 + 1);
      expect(plan.delete).not.toContain("ph/0123456789abcdef");
      expect(plan.delete).not.toContain(`b/2027-01-01/${orphanToday}/p/0000`);
    });

    it("انقطاع في منتصف النسخ: لا بيان يُكتب (لا نسخة تُعدّ) والنواة ترمي الخطأ؛ ثم يعود التشغيل", async () => {
      const worker = await startWorker({ r2Buckets: ["BACKUPS"], bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
      try {
        const pair = await generateBackupKeyPair(3072);
        const db = await rawDb(worker);
        const failing = fakeBucket(1);
        await expect(
          runNightlyBackup(
            { BACKUPS: failing as unknown as never, BACKUP_PUBLIC_KEY: pair.publicPem },
            db,
            NOW,
          ),
        ).rejects.toThrow("simulated outage");
        expect(failing.puts.some(key => key.endsWith("/m"))).toBe(false);
        expect((await readBackupState(db)).lastGood).toBeNull();
        // بعده: وعاء يعمل → نسخة كاملة، والقفل لم يبقى محتجزاً.
        const working = fakeBucket();
        const result = await runNightlyBackup(
          { BACKUPS: working as unknown as never, BACKUP_PUBLIC_KEY: pair.publicPem },
          db,
          NOW,
        );
        expect(result.status).toBe("done");
        expect(working.puts.at(-1)).toMatch(/\/m$/);
        expect(working.puts.filter(key => key.endsWith("/m"))).toHaveLength(1);
        // الحالة تقول إن اليوم الأردني لـNOW (2/1/2027) له نسخة، فلا تُنسخ ثانية في اليوم نفسه.
        const again = await runNightlyBackup(
          { BACKUPS: working as unknown as never, BACKUP_PUBLIC_KEY: pair.publicPem },
          db,
          NOW + 60_000,
        );
        expect(again).toMatchObject({ status: "skipped", reason: "already_done_today", day: "2027-01-02" });
      } finally {
        await worker.close();
      }
    });

    it("فشل التنظيف لا يُسقط نسخة تمّ بيانها: البيان موجود والحالة تسجّلها", async () => {
      const worker = await startWorker({ r2Buckets: ["BACKUPS"], bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
      try {
        const pair = await generateBackupKeyPair(3072);
        const db = await rawDb(worker);
        const bucket = fakeBucket(null, true);
        // يتيمة قديمة تجعل التنظيف يحاول المسح في هذا التشغيل — والمسح مرفوض.
        await bucket.put(`b/2026-12-01/${"e".repeat(32)}/p/0000`, new Uint8Array(4));
        const result = await runNightlyBackup(
          { BACKUPS: bucket as unknown as never, BACKUP_PUBLIC_KEY: pair.publicPem },
          db,
          NOW,
        );
        expect(result.status).toBe("done");
        expect(bucket.deletes).toBeGreaterThan(0); // التنظيف حاول المسح فعلاً وفُشل
        expect(bucket.puts.filter(key => key.endsWith("/m"))).toHaveLength(1);
        const state = await readBackupState(db);
        expect(state.lastGood?.day).toBe("2027-01-02");
        expect(state.lastGood?.backupId).toBe((result as { backupId: string }).backupId);
      } finally {
        await worker.close();
      }
    });
  });
});
