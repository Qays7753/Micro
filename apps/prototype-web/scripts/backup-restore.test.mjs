/**
 * بند 6 من أمر النسخ الليلي المشفّر — اختبار القبول لسكربت الاستعادة
 * (scripts/backup-restore.mjs) على Node نفسه الذي يشغّل الاختبار (النسخة هنا
 * من وحدة النسخ إلى خادم S3 محاكى؛ والعملية الكاملة في backup-run.test.mjs):
 *  1) قاعدة مزروعة (مشروع بصندوقين: نقدي 100.000 وحساب 50.000، عبر التخطيط
 *     الحقيقي) تُنسخ مشفّرة إلى الوعاء، ثم تُنزل ملفاتها إلى مجلد، ثم
 *     يستعيدها السكربت في قاعدة **ثانية فارغة مهاجَرة** → المخرج 0، ويطبع
 *     العدود ومجاميع الصناديق مطابقة للبيان، وكل جدول في القاعدتين متساوٍ
 *     (قراءة جديدة للقاعدتين + مجاميع الصناديق من القاعدة مباشرة).
 *  2) الرفض: قاعدة فيها بيانات؛ مفتاح خاص آخر؛ جزء تغيّر بايت واحد؛ مجلد
 *     بلا متغير البيئة؛ هدف ينقصه ترحيل. وفيها جميعاً القاعدة لا تتغير.
 *  3) عنوان القاعدة لا يظهر في أي مخرج.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker } from "../worker/tests/harness.ts";
import { createTargetDatabase, recordMigrations } from "../worker/tests/backup.helpers.ts";
import { fileSqlUrl, scopedClient, setupProject } from "../worker/tests/manage.v2.helpers.ts";
import { generateBackupKeyPair } from "../worker/application/backup/backupCrypto.ts";
import { isDataCopied, withSnapshot } from "../worker/application/backup/dbSnapshot.ts";
import { iterateTable } from "../worker/application/backup/dbPaging.ts";
import { readBackupState, runNightlyBackup } from "../worker/application/backup/backupRun.ts";
import { ammanDateString } from "../worker/clock.ts";
import { createS3Bucket } from "./backup-s3.mjs";
import { startFakeS3 } from "./backup-fake-s3.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "backup-restore.mjs");
const NOW = Date.parse("2027-01-01T21:30:00.000Z");

/** يعيد زرع الصفوف المرجعية في قاعدة الاختبار (startWorker يفرّغ الجداول)
 *  بتنفيذ عبارات INSERT من ملفات الزرع نفسها — كما تكون في الإنتاج. */
async function reseedReferenceRows(sql) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "worker", "db", "migrations-pg");
  let inserted = 0;
  for (const file of ["0030_market_v2_seed.sql", "0033_market_detail.sql", "0034_market_editor.sql"]) {
    const statements = readFileSync(path.join(dir, file), "utf8")
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map(statement => statement.trim())
      .filter(statement => /^INSERT INTO/i.test(statement));
    for (const statement of statements) {
      await sql.unsafe(statement);
      inserted += 1;
    }
  }
  return inserted;
}

function run(folder, keyFile, url, env = {}) {
  const result = spawnSync(process.execPath, [script, "--folder", folder, "--key", keyFile], {
    encoding: "utf8",
    env: {
      ...process.env,
      MICRO_RESTORE_CONFIRM: "1",
      ...(url ? { MICRO_RESTORE_DB_URL: url } : {}),
      ...env,
    },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** قراءة كل جداول قاعدة كصفوف نصية مرتبة — للمقارنة بين القاعدتين. */
async function snapshotTables(client) {
  return withSnapshot(client, async (tx, catalog) => {
    const tables = {};
    for (const table of catalog.tables) {
      if (!isDataCopied(table.name)) continue;
      const rows = [];
      for await (const page of iterateTable(tx, table, { pageRows: 500, pageBytes: 1024 * 1024 })) {
        for (const row of page) rows.push(JSON.stringify(row));
      }
      tables[table.name] = rows.sort();
    }
    return tables;
  });
}

describe("بند 6 — سكربت الاستعادة على آلة الشخص", () => {
  let worker;
  let dir;
  let folder;
  let keyFile;
  let strangerKeyFile;
  let target;
  let sourceUrl;
  let bucket;
  let fakeS3;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "micro-restore-"));
    const pair = await generateBackupKeyPair(3072);
    keyFile = path.join(dir, "owner-private.pem");
    writeFileSync(keyFile, pair.privatePem, { mode: 0o600 });
    strangerKeyFile = path.join(dir, "stranger-private.pem");
    writeFileSync(strangerKeyFile, (await generateBackupKeyPair(3072)).privatePem, { mode: 0o600 });
    // العامل بلا وعاء نسخ: النسخة تُصنع إلى خادم S3 محاكى كما يفعل أمر Node.
    worker = await startWorker();
    const fake = await startFakeS3();
    fakeS3 = fake;
    bucket = createS3Bucket({
      endpoint: fake.endpoint,
      accessKeyId: "test-key-id",
      secretAccessKey: "test-secret",
      bucket: "backups",
    });
    const db = await rawDb(worker);
    await signInAs(worker, { sub: "restore-owner", email: "restore-owner@example.test" });
    sourceUrl = await fileSqlUrl(worker);
    const sql = scopedClient(sourceUrl);
    await recordMigrations(sql);
    expect(await reseedReferenceRows(sql)).toBeGreaterThan(800);
    // مشروع بصندوقين عبر التخطيط الحقيقي: رصيد نقدي 100.000 وحساب 50.000 دينار.
    const projectId = crypto.randomUUID();
    await setupProject(sql, {
      projectId,
      owner: `restore-${projectId.slice(0, 8)}`,
      today: "2026-12-01",
      boxes: [
        { kind: "cash", opening: { openingFils: 100_000 } },
        { kind: "account", opening: { openingFils: 50_000 } },
      ],
    });
    await sql.end();
    const media = {
      put: async (key, value) => fake.store.set(`media/${key}`, Buffer.from(value)),
    };
    const result = await runNightlyBackup(
      { MEDIA: media, BACKUPS: bucket, BACKUP_PUBLIC_KEY: pair.publicPem },
      db,
      NOW,
    );
    expect(result.status).toBe("done");
    // تنزيل النسخة من الوعاء إلى مجلد كما يفعل الشخص (m وp/NNNN).
    const state = await readBackupState(db);
    folder = path.join(dir, `backup-${state.lastGood.backupId}`);
    mkdirSync(path.join(folder, "p"), { recursive: true });
    const keys = (
      await bucket.list({ prefix: `b/${ammanDateString(NOW)}/${state.lastGood.backupId}/`, limit: 1000 })
    ).objects;
    expect(keys.map(object => object.key).some(key => key.endsWith("/m"))).toBe(true);
    for (const object of keys) {
      const name = object.key.slice(object.key.lastIndexOf("/") + 1);
      const bytes = Buffer.from(await new Response((await bucket.get(object.key)).body).arrayBuffer());
      writeFileSync(path.join(folder, name === "m" ? "m" : path.join("p", name)), bytes);
    }
    target = await createTargetDatabase();
  });

  afterAll(async () => {
    await target.drop();
    await fakeS3?.close();
    await worker.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("يستعيد نسخة قاعدة مزروعة في قاعدة ثانية فارغة: مخرج 0، عدود ومجاميع صناديق مطابقة، وكل جدول متساوٍ", async () => {
    const outcome = run(folder, keyFile, target.url);
    expect(outcome.code, `${outcome.stderr}\n${outcome.stdout}`).toBe(0);
    // مجاميع الصناديق كما حُسبت يدوياً من الزرع: 100.000 و50.000 دينار.
    expect(outcome.stdout).toContain("✓ صندوق الحساب: البيان 50.000 — القاعدة 50.000");
    expect(outcome.stdout).toContain("✓ الصندوق النقدي: البيان 100.000 — القاعدة 100.000");
    expect(outcome.stdout).toContain("النتيجة: القاعدة المستعادة تطابق البيان بالكامل. ✅");
    expect(outcome.stdout).toMatch(/الصفوف: في البيان (\d+) — في القاعدة \1\./);
    expect(outcome.stdout).toMatch(/الجداول: \d+ — المتطابقة \d+\./);
    // 61 = عدد ترحيلات الشجرة المدموجة مع main (0061 جاء مع دمج PR #509 في 1/1/2027).
    expect(outcome.stdout).toContain("الترحيلات: في البيان 61 — في الهدف 61");
    expect(outcome.stdout).not.toContain(target.url);
    expect(outcome.stderr).not.toContain(target.url);
    expect(outcome.stderr).not.toContain("postgres://");
    // كل جدول: قراءة جديدة للأصل = قراءة المستعادة.
    const source = scopedClient(sourceUrl);
    const restored = scopedClient(target.url);
    try {
      const [a, b] = await Promise.all([snapshotTables(source), snapshotTables(restored)]);
      expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
      for (const table of Object.keys(a)) {
        // network_settings يكسب بعد اللقطة صف حالة النسخ نفسه — خارج المقارنة.
        const drop = rows => rows.filter(row => !row.includes('"backup.state"'));
        expect(drop(b[table] ?? []), table).toEqual(drop(a[table]));
      }
      // مجاميع الصناديق من القاعدة المستعادة مباشرة (وليس من مخرجات السكربت).
      const boxes = await restored`
        SELECT b.kind, sum(p.delta_minor)::text AS total
        FROM ledger_posting p JOIN box b ON b.id = p.ref_id WHERE p.account = 'BOX'
        GROUP BY b.kind ORDER BY b.kind`;
      expect(boxes.map(row => [row.kind, row.total])).toEqual([
        ["account", "50000"],
        ["cash", "100000"],
      ]);
      // المتتاليات: التالية بعد أكبر قيمة مستعادة، فلا يتكرر مفتاح.
      const next = await restored`SELECT nextval('network_notification_id_seq')::text AS n`;
      const max = await restored`SELECT max(id)::text AS m FROM network_notification`;
      expect(BigInt(next[0].n)).toBeGreaterThanOrEqual(BigInt(max[0].m ?? "0"));
    } finally {
      await source.end();
      await restored.end();
    }
  });

  it("يرفض قاعدة فيها بيانات (تشغيل ثانٍ على الهدف نفسه) ولا يغيّرها", () => {
    const outcome = run(folder, keyFile, target.url);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("database_not_empty");
    expect(outcome.stderr).toContain("لم تتغير القاعدة");
    expect(outcome.stdout).not.toContain("✅");
  });

  it("يرفض مفتاحاً خاصاً آخر بصمة", () => {
    const outcome = run(folder, strangerKeyFile, target.url);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("المفتاح الخاص لا يطابق هذه النسخة");
  });

  it("يرفض جزءاً تغيّر فيه بايت واحد قبل لمس القاعدة", () => {
    const tampered = path.join(dir, "tampered");
    cpSync(folder, tampered, { recursive: true });
    const part = path.join(tampered, "p", "0000");
    const bytes = readFileSync(part);
    bytes[bytes.length - 1] = bytes[bytes.length - 1] ^ 0x01;
    writeFileSync(part, bytes);
    const outcome = run(tampered, keyFile, target.url);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("ناقص أو تالف");
  });

  it("يرفض هدفًا ينقصه ترحيل من البيان", async () => {
    const fresh = await createTargetDatabase();
    try {
      await fresh.sql`DELETE FROM schema_migrations WHERE filename = '0061_project_wipe_permission.sql'`;
      const outcome = run(folder, keyFile, fresh.url);
      expect(outcome.code).toBe(1);
      expect(outcome.stderr).toContain("target_missing_migrations");
      const rows = await fresh.sql`SELECT count(*)::int AS n FROM network_identity`;
      expect(rows[0].n).toBe(0);
    } finally {
      await fresh.drop();
    }
  });

  it("بلا متغير التأكيد أو بلا عنوان لا يعمل ولا يطبع شيئاً من العنوان", () => {
    const noConfirm = run(folder, keyFile, target.url, { MICRO_RESTORE_CONFIRM: "0" });
    expect(noConfirm.code).toBe(2);
    expect(noConfirm.stderr).toContain("MICRO_RESTORE_CONFIRM=1");
    const noUrl = run(folder, keyFile, null);
    expect(noUrl.code).toBe(2);
    expect(noUrl.stdout + noUrl.stderr).not.toContain("postgres://");
  });

  it("تنسيق الفلس إلى دينار", async () => {
    const { filsToText } = await import("./backup-restore.mjs");
    expect(filsToText("10000")).toBe("10.000");
    expect(filsToText("123456")).toBe("123.456");
    expect(filsToText("-5")).toBe("-0.005");
    expect(filsToText("0")).toBe("0.000");
  });
});
