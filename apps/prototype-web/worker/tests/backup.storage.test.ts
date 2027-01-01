/**
 * قواعد التخزين في وحدة النسخ (`runNightlyBackup`) — بند 2/3 من الأمر الثاني
 * للنسخ الليلي المشفّر (2/1/2027). الوحدة يستدعيها أمر Node على آلة GitHub
 * Actions (الاختبار الشامل للعملية الحقيقية في scripts/backup-run.test.mjs)؛
 * وهذه الاختبارات تفحص العقد على مستوى الوحدة فوق PostgreSQL حقيقية:
 *  - بلا وعاء أو بلا مفتاح عام: `not_configured` ولا كتابة.
 *  - نسخة كاملة: الأجزاء أولاً والبيان **آخراً** في وعاء منفصل؛ المفاتيح بلا اسم
 *    جدول ولا بيانات وصفية؛ والبيان والأجزاء يُفكان بالمفتاح الخاص وحده بأرقام
 *    تطابق القاعدة.
 *  - نسخة واحدة في اليوم الأردني مهما تكرر التشغيل؛ ونداءان في اللحظة نفسها
 *    ينتجان نسخة واحدة ولا يفقد أحدهما أثر الآخر.
 *  - التنظيف: ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة (خطة نقية بأيام ثابتة)؛
 *    انقطاع في منتصف النسخ لا يترك بياناً؛ وفشل التنظيف لا يُسقط نسخة تمّت.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/db.ts";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { memoryBucket } from "./backup.helpers.ts";
import {
  generateBackupKeyPair,
  gunzip,
  importBackupPrivateKey,
  openObject,
  utf8,
} from "../application/backup/backupCrypto.ts";
import {
  manifestKey,
  partKey,
  parseBackupKey,
  type BackupManifest,
} from "../application/backup/backupFormat.ts";
import { planRetention } from "../application/backup/backupRetention.ts";
import {
  readBackupState,
  runNightlyBackup,
  type BackupBucket,
  type BackupEnv,
} from "../application/backup/backupRun.ts";

/** الوعاء كما يراه الاختبار. */
type TestBucket = BackupBucket & {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(
    key: string,
  ): Promise<{ httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } | null>;
};
import { ammanDateString } from "../clock.ts";

const NOW = Date.parse("2027-01-01T21:30:00.000Z"); // 00:30 ليلة 2/1/2027 بتوقيت عمّان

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

describe("قواعد التخزين في وحدة النسخ", () => {
  let worker: WorkerInstance;
  let db: Db;
  let privateKey: CryptoKey;
  let publicPem: string;
  let bucket: TestBucket;
  let env: BackupEnv;

  beforeAll(async () => {
    const pair = await generateBackupKeyPair(3072);
    publicPem = pair.publicPem;
    privateKey = await importBackupPrivateKey(pair.privatePem);
    // العامل بلا أي ربط نسخ: الوحدة تُختبر بوعاء في الذاكرة كما يراه أمر Node.
    worker = await startWorker();
    db = await rawDb(worker);
    await signInAs(worker, { sub: "backup-owner", email: "backup-owner@example.test" });
    bucket = memoryBucket() as unknown as TestBucket;
    env = {
      MEDIA: memoryBucket() as unknown as TestBucket,
      BACKUPS: bucket,
      BACKUP_PUBLIC_KEY: publicPem,
    } as unknown as BackupEnv;
  });
  afterAll(async () => {
    await worker.close();
  });

  it("بلا وعاء أو بلا مفتاح عام: not_configured ولا كتابة", async () => {
    expect(await runNightlyBackup({ BACKUP_PUBLIC_KEY: publicPem }, db, NOW)).toEqual({
      status: "not_configured",
    });
    const bare = memoryBucket();
    expect(await runNightlyBackup({ BACKUPS: bare } as unknown as BackupEnv, db, NOW)).toEqual({
      status: "not_configured",
    });
    expect(await bare.list({})).toEqual({ objects: [], truncated: false, cursor: undefined });
  });

  it("نسخة كاملة: الأجزاء أولاً والبيان آخراً، في وعاء منفصل، بمفاتيح بلا أسماء، تُفك بالمفتاح الخاص بأرقام مطابقة", async () => {
    const result = await runNightlyBackup(env as never, db, NOW);
    expect(result.status).toBe("done");
    const { backupId, parts, rows } = result as { backupId: string; parts: number; rows: number };
    expect(backupId).toMatch(/^[0-9a-f]{32}$/);
    // قاعدة هذا العامل مفرَّغة (startWorker تفرّغ الجداول) وفيها صفوف دخول
    // المالك فقط: جدول واحد بلا صفوف لا يكتب جزءًا.
    expect(parts).toBeGreaterThanOrEqual(2);
    expect(rows).toBeGreaterThanOrEqual(2);

    const keys = await keysOf(bucket);
    // وعاء الصور لم يُلمس: النسخ في الوعاء المنفصل فقط.
    expect((await keysOf(env.MEDIA as unknown as TestBucket)).filter(key => key.startsWith("b/"))).toEqual(
      [],
    );
    const state = await readBackupState(db);
    expect(state.lastGood?.backupId).toBe(backupId);
    const day = state.lastGood!.day;
    const manifestPath = manifestKey(day, backupId);
    expect(keys.filter(key => parseBackupKey(key)?.kind === "manifest")).toEqual([manifestPath]);
    const partKeys = keys.filter(key => parseBackupKey(key)?.kind === "part");
    expect(partKeys).toHaveLength(parts);
    // كل المفاتيح: بادئة ويوم ومعرّف ورقم فقط — لا اسم جدول ولا نوع محتوى.
    for (const key of keys) {
      expect(key).toMatch(/^b\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\/(m|p\/\d{4})$/);
      expect(key).not.toMatch(/identity|media|sale|box|network|mk_/);
    }
    const firstPart = await bucket.head(partKeys[0]!);
    expect(firstPart?.httpMetadata?.contentType).toBeUndefined();
    expect(Object.keys(firstPart?.customMetadata ?? {})).toHaveLength(0);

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
    expect(manifest.photos.live).toBe(0);
    // كل جزء يُفك ويطابق بصمته وعدد صفوفه في البيان.
    for (const part of manifest.parts) {
      const bytes = new Uint8Array(await (await bucket.get(partKey(day, backupId, part.n))!)!.arrayBuffer());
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
    const before = await keysOf(bucket);
    const second = await runNightlyBackup(env as never, db, NOW + 60_000);
    expect(second).toMatchObject({ status: "skipped", reason: "already_done_today" });
    expect(await keysOf(bucket)).toEqual(before);
  });

  it("نداءان في اللحظة نفسها ينتجان نسخة واحدة (قفل جلسة في PostgreSQL) ولا يفقد أحدهما أثر الآخر", async () => {
    if (db instanceof Object) {
      await db.prepare("DELETE FROM network_settings WHERE key = ?").bind("backup.state").run();
    }
    const fresh = memoryBucket() as unknown as TestBucket;
    const freshEnv = { ...env, BACKUPS: fresh } as BackupEnv;
    const [first, second] = await Promise.all([
      runNightlyBackup(freshEnv as never, db, NOW),
      runNightlyBackup(freshEnv as never, db, NOW),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual(["done", "skipped"]);
    const skipped = [first, second].find(run => run.status === "skipped") as { reason: string };
    // السبب أيٌّ من ثلاثة: القفل مشغول، أو الحالة سجّلت، أو البيان كُتب ولم تُكتب حالته بعد.
    expect(["already_running", "already_done_today", "manifest_without_state"]).toContain(skipped.reason);
    expect((await keysOf(fresh)).filter(key => parseBackupKey(key)?.kind === "manifest")).toHaveLength(1);
    // الحالة بعد النداءين تسجّل النسخة الجديدة: النداء المتخطى لا يكتب فوقها بحالة أقدم.
    const state = await readBackupState(db);
    expect(state.lastGood?.day).toBe(ammanDateString(NOW));
    expect(state.lastGood?.parts).toBeGreaterThan(0);
  });
  describe("التنظيف والانقطاع (نواة نقية ووعاء محاكى)", () => {
    let solo: WorkerInstance;
    let soloDb: Db;
    let pair: { publicPem: string };
    beforeAll(async () => {
      pair = await generateBackupKeyPair(3072);
      solo = await startWorker();
      soloDb = await rawDb(solo);
    });
    afterAll(async () => {
      await solo.close();
    });
    const newWorker = async () => ({ db: soloDb, pair: pair as { publicPem: string } });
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
      {
        const { db, pair } = await newWorker();
        await db.prepare("DELETE FROM network_settings WHERE key = ?").bind("backup.state").run();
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
      }
    });

    it("فشل التنظيف لا يُسقط نسخة تمّ بيانها: البيان موجود والحالة تسجّلها", async () => {
      {
        const { db, pair } = await newWorker();
        await db.prepare("DELETE FROM network_settings WHERE key = ?").bind("backup.state").run();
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
      }
    });
  });
});
