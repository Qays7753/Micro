/**
 * اختبار القبول لأمر النسخ apps/prototype-web/scripts/backup-run.mjs — البند 2
 * من الأمر الثاني للنسخ الليلي المشفّر (2/1/2027).
 *
 * يُشغَّل الأمر كعملية Node حقيقية (كما على آلة GitHub Actions) على قاعدة
 * الاختبار وخادم S3 محاكى يتحقق من التوقيع:
 *  1) نسخة كاملة تُنزل من الخادم ويستعيدها backup-restore.mjs في قاعدة ثانية
 *     فارغة → كل جدول متساوٍ؛ والبيان كُتب آخراً؛ والصور مشفّرة بمفاتيح بلا أسماء.
 *  2) التشغيل الثاني في اليوم نفسه لا يصنع نسخة جديدة.
 *  3) تشغيلان في اللحظة نفسها يصنعان نسخة واحدة ويخرج كلاهما بـ0.
 *  4) دور بأقل صلاحيات (يقرأ كل الجداول ويكتب حالة النسخ فقط) يكفي، بما فيه
 *     جدول أضافه ترحيل لاحق.
 *  5) التنظيف: ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة.
 * والمخرجات أرقام وأحجام وأوقات فقط: لا عنوان ولا مفتاح.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker } from "../worker/tests/harness.ts";
import { createTargetDatabase, recordMigrations } from "../worker/tests/backup.helpers.ts";
import { fileSqlUrl, scopedClient, setupProject } from "../worker/tests/manage.v2.helpers.ts";
import { generateBackupKeyPair, gunzip, importBackupPrivateKey, openObject } from "../worker/application/backup/backupCrypto.ts";
import { isDataCopied, withSnapshot } from "../worker/application/backup/dbSnapshot.ts";
import { iterateTable } from "../worker/application/backup/dbPaging.ts";
import { readBackupState } from "../worker/application/backup/backupRun.ts";
import { ammanDateString } from "../worker/clock.ts";
import { startFakeS3 } from "./backup-fake-s3.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const command = path.join(here, "backup-run.mjs");
const restore = path.join(here, "backup-restore.mjs");
const ACCESS = { accessKeyId: "test-key-id", secretAccessKey: "test-secret-not-real" };
const SECRET_VALUES = [ACCESS.accessKeyId, ACCESS.secretAccessKey];

/** Buffer في Node قد يكون مقطعاً من مخزن أكبر — يُحوَّل بطوله وإزاحته لا بمخزنه كله. */
const bytesOf = buffer => new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

function settingsFor({ dbUrl, endpoint, publicKey }) {
  return {
    MICRO_BACKUP_DB_URL: dbUrl,
    MICRO_BACKUP_R2_ENDPOINT: endpoint,
    MICRO_BACKUP_R2_ACCESS_KEY_ID: ACCESS.accessKeyId,
    MICRO_BACKUP_R2_SECRET_ACCESS_KEY: ACCESS.secretAccessKey,
    MICRO_BACKUP_MEDIA_BUCKET: "media",
    MICRO_BACKUP_BUCKET: "backups",
    MICRO_BACKUP_PUBLIC_KEY: publicKey,
  };
}

/** يشغّل الأمر ببيئة نظيفة تحتوي الإعدادات المعطاة فقط. */
function runCommand(settings, extraEnv = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [command], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...settings, ...extraEnv },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => (stdout += chunk));
    child.stderr.on("data", chunk => (stderr += chunk));
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

/** قراءة كل جداول القاعدة كصفوف نصية مرتبة — للمقارنة بين قاعدتين. */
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

/** يعيد زرع الصفوف المرجعية (startWorker يفرّغ الجداول) بتنفيذ عبارات الزرع نفسها. */
async function reseedReferenceRows(sql) {
  const dir = path.join(here, "..", "worker", "db", "migrations-pg");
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

const KEY_PATTERN = /^b\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\/(m|p\/\d{4})$/;

describe("بند 2 — أمر النسخ على Node (القبول)", () => {
  let worker;
  let db;
  let dir;
  let keyFile;
  let publicKey;
  let privateKey;
  let sourceUrl;
  let sourceSql;
  let fake;
  let target;
  let photoIds;
  let firstRun;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "micro-backup-run-"));
    const pair = await generateBackupKeyPair(3072);
    keyFile = path.join(dir, "owner-private.pem");
    writeFileSync(keyFile, pair.privatePem, { mode: 0o600 });
    publicKey = pair.publicPem;
    privateKey = await importBackupPrivateKey(pair.privatePem);
    worker = await startWorker();
    await signInAs(worker, { sub: "backup-owner", email: "backup-owner@example.test" });
    db = await rawDb(worker);
    sourceUrl = await fileSqlUrl(worker);
    sourceSql = scopedClient(sourceUrl);
    await recordMigrations(sourceSql);
    SECRET_VALUES.push(sourceUrl);
    expect(await reseedReferenceRows(sourceSql)).toBeGreaterThan(800);
    const projectId = crypto.randomUUID();
    await setupProject(sourceSql, {
      projectId,
      owner: `backup-${projectId.slice(0, 8)}`,
      today: "2026-12-01",
      boxes: [
        { kind: "cash", opening: { openingFils: 100_000 } },
        { kind: "account", opening: { openingFils: 50_000 } },
      ],
    });
    fake = await startFakeS3({ ...ACCESS, pageSize: 3 });
    SECRET_VALUES.push(fake.endpoint);
    // صورتان في وعاء الأصل وصفّاهما في القاعدة.
    const identity = (await sourceSql`SELECT id FROM network_identity LIMIT 1`)[0];
    photoIds = [];
    for (const index of [1, 2]) {
      const id = `med_${index.toString(16).padStart(32, "0")}`;
      const r2Key = `media/project_photo/secret-segment-${index}`;
      const bytes = Buffer.from({ length: 64 + index }, (_, position) => (position * 7 + index) % 256);
      await sourceSql`INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at)
        VALUES (${id}, ${r2Key}, ${identity.id}, 'project_photo', 'image/jpeg', ${bytes.length}, 'pending', ${Date.now() - 10_000 + index})`;
      fake.store.set(`media/${r2Key}`, bytes);
      photoIds.push(id);
    }
  }, 120_000);

  afterAll(async () => {
    await sourceSql?.end();
    await target?.drop();
    await fake?.close();
    await worker?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("نسخة كاملة من الأمر تُستعاد في قاعدة ثانية فارغة: كل جدول متساوٍ، البيان آخراً، والصور مشفّرة بلا أسماء", async () => {
    firstRun = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey }));
    expect(firstRun.code, firstRun.stderr).toBe(0);
    expect(firstRun.stdout).toContain("النتيجة: توجد نسخة جيدة لهذا اليوم");
    expect(firstRun.stdout).toMatch(/اليوم الأردني \d{4}-\d{2}-\d{2}/);
    expect(firstRun.stdout).toMatch(/الصفوف \d+/);
    expect(firstRun.stdout).toMatch(/الصور: الحية 2 — المنسوخة 2 — المتبقية 0 — الفاشلة 0/);

    const backupKeys = [...fake.store.keys()].filter(name => name.startsWith("backups/b/")).map(name => name.slice("backups/".length));
    expect(backupKeys.length).toBeGreaterThan(1);
    for (const key of backupKeys) expect(key).toMatch(KEY_PATTERN);
    expect(fake.manifests()).toHaveLength(1);
    const manifestKey = fake.manifests()[0];
    const day = manifestKey.split("/")[2];
    expect([ammanDateString(Date.now() - 60_000), ammanDateString(Date.now() + 60_000)]).toContain(day);
    // البيان آخراً: آخر رفع على بادئة النسخ هو البيان نفسه.
    const puts = fake.requests.filter(request => request.method === "PUT" && request.key.startsWith("b/"));
    expect(puts.at(-1).key).toBe(manifestKey.slice("backups/".length));
    // بلا أي بيانات وصفية: لا x-amz-meta-* ولا content-type من عندنا.
    for (const request of puts) {
      expect(Object.keys(request.headers).filter(name => /^x-amz-meta-|content-type$/i.test(name))).toEqual([]);
    }
    // الصور: مفتاح هو معرّف الوسيط فقط، والمحتوى يُفتح بالمفتاح الخاص ويساوي الأصل.
    const photoKeys = [...fake.store.keys()].filter(name => name.startsWith("backups/ph/")).sort();
    expect(photoKeys).toEqual(photoIds.map(id => `backups/ph/${id}`).sort());
    for (const [index, id] of photoIds.entries()) {
      const opened = await openObject(bytesOf(fake.store.get(`backups/ph/${id}`)), privateKey);
      const original = fake.store.get(`media/media/project_photo/secret-segment-${index + 1}`);
      expect(Buffer.from(opened.plaintext)).toEqual(original);
    }
    // البيان يُفتح بالمفتاح الخاص ويحمل أعداد الصفوف.
    const manifest = JSON.parse(
      new TextDecoder().decode(
        await gunzip((await openObject(bytesOf(fake.store.get(manifestKey)), privateKey)).plaintext),
      ),
    );
    expect(manifest.day).toBe(day);
    expect(manifest.parts.length).toBeGreaterThan(0);
    expect(manifest.tables.length).toBeGreaterThan(80);
    expect(manifest.photos.live).toBe(2);

    // الحالة: آخر نسخة جيدة مسجّلة بأرقامها.
    const state = await readBackupState(db);
    expect(state.lastGood?.day).toBe(day);
    expect(state.lastGood?.rows).toBeGreaterThan(800);
    // عدد الصور المسجّل مع النسخة هو المنسوخ **قبل** دفعة هذا التشغيل (0 هنا)؛ ومجاميع هذا التشغيل في المخرج.
    expect(state.lastGood?.photos).toBe(0);

    // التنزيل كما يفعل الشخص (m وp/NNNN) ثم الاستعادة في قاعدة ثانية فارغة.
    target = await createTargetDatabase();
    const folder = path.join(dir, "backup-copy");
    mkdirSync(path.join(folder, "p"), { recursive: true });
    for (const key of backupKeys) {
      const name = key.slice(key.lastIndexOf("/") + 1);
      const bytes = fake.store.get(`backups/${key}`);
      writeFileSync(path.join(folder, name === "m" ? "m" : path.join("p", name)), bytes);
    }
    const restored = await new Promise(resolve => {
      const child = spawn(process.execPath, [restore, "--folder", folder, "--key", keyFile], {
        env: { PATH: process.env.PATH, HOME: process.env.HOME, MICRO_RESTORE_CONFIRM: "1", MICRO_RESTORE_DB_URL: target.url },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", chunk => (stdout += chunk));
      child.stderr.on("data", chunk => (stderr += chunk));
      child.on("close", code => resolve({ code, stdout, stderr }));
    });
    expect(restored.code, restored.stdout + restored.stderr).toBe(0);
    expect(restored.stdout).toContain("النتيجة: القاعدة المستعادة تطابق البيان بالكامل");
    expect(restored.stdout).toContain("✓ صندوق الحساب: البيان 50.000 — القاعدة 50.000");
    expect(restored.stdout).toContain("✓ الصندوق النقدي: البيان 100.000 — القاعدة 100.000");
    // كل جدول: قراءة جديدة للأصل = قراءة المستعادة (سطر حالة النسخ يُكتب بعد اللقطة فخارج المقارنة).
    const restoredSql = scopedClient(target.url);
    try {
      const [before, after] = await Promise.all([snapshotTables(sourceSql), snapshotTables(restoredSql)]);
      const drop = rows => rows.filter(row => !row.includes('"backup.state"'));
      expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
      let equal = 0;
      for (const table of Object.keys(before)) {
        expect(drop(after[table] ?? []), table).toEqual(drop(before[table]));
        equal += 1;
      }
      expect(equal).toBeGreaterThan(80);
    } finally {
      await restoredSql.end();
    }
    // المخرجات أرقام وأوقات فقط: لا عنوان قاعدة ولا خادم ولا مفتاح.
    for (const secret of SECRET_VALUES) {
      expect(firstRun.stdout).not.toContain(secret);
      expect(firstRun.stderr).not.toContain(secret);
    }
    expect(firstRun.stdout).not.toMatch(/postgres(ql)?:\/\//);
    expect(firstRun.stderr).not.toMatch(/postgres(ql)?:\/\//);
  }, 120_000);

  it("التشغيل الثاني في اليوم نفسه لا يصنع نسخة جديدة ويخرج بـ0", async () => {
    const before = [...fake.store.keys()].sort();
    const putCount = fake.requests.filter(request => request.method === "PUT").length;
    const second = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey }));
    expect(second.code, second.stderr).toBe(0);
    expect(second.stdout).toContain("توجد نسخة جيدة لهذا اليوم");
    expect([...fake.store.keys()].sort()).toEqual(before);
    expect(fake.requests.filter(request => request.method === "PUT").length).toBe(putCount);
    expect(fake.manifests()).toHaveLength(1);
  }, 60_000);

  it("تشغيلان في اللحظة نفسها يصنعان نسخة واحدة ويخرج كلاهما بـ0 (قفل جلسة في PostgreSQL)", async () => {
    const day = fake.manifests()[0].split("/")[1];
    // نبدأ يوماً جديداً: نحذف الحالة والوعاء كأن الليلة بدأت.
    await sourceSql`DELETE FROM network_settings WHERE key = 'backup.state'`;
    for (const key of [...fake.store.keys()]) fake.store.delete(key);
    const settings = settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey });
    const [a, b] = await Promise.all([runCommand(settings), runCommand(settings)]);
    expect([a.code, b.code], `${a.stderr}\n${b.stderr}`).toEqual([0, 0]);
    expect(fake.manifests()).toHaveLength(1);
    expect(fake.manifests()[0].split("/")[1]).toBe(day);
    const done = [a, b].filter(run => run.stdout.includes("النتيجة: توجد نسخة جيدة"));
    expect(done).toHaveLength(2);
    const made = [a, b].filter(run => !run.stdout.includes("تُخطّي"));
    expect(made).toHaveLength(1);
  }, 90_000);

  it("دور بأقل صلاحيات (يقرأ كل الجداول ويكتب حالة النسخ فقط) يكفي للأمر، ويعجز عن غير ذلك، ويشمل جدولاً أضافه ترحيل لاحق", async () => {
    const admin = postgres(process.env.MICRO_TEST_PG_CONNECTION, { max: 1 });
    const role = `micro_backup_${Math.random().toString(36).slice(2, 8)}`;
    // كلمة المرور تُبنى وقت الاختبار ولا تُكتب في الملف.
    const password = ["pw", Math.random().toString(36).slice(2)].join("-").replace(/[^a-z0-9-]/g, "");
    try {
      // جدول يضيفه ترحيل لاحق — قبل منح الصلاحيات الافتراضية.
      await sourceSql`CREATE TABLE backup_later_added (id bigint PRIMARY KEY, note text NOT NULL, amount numeric(12,3))`;
      await sourceSql`INSERT INTO backup_later_added VALUES (1, 'أُضيف لاحقاً', 12.5)`;
      // كلمة المرور من أحرف وأرقام وشرطة فقط (لا تحتاج تهريباً) — PASSWORD لا يقبل معاملاً.
      await admin.unsafe(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);
      // المنح تُنفَّذ على قاعدة الاختبار نفسها (اتصال المالك) لا على قاعدة إدارة العنقود.
      await sourceSql`GRANT USAGE ON SCHEMA public TO ${sourceSql(role)}`;
      await sourceSql`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${sourceSql(role)}`;
      await sourceSql`GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${sourceSql(role)}`;
      await sourceSql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${sourceSql(role)}`;
      await sourceSql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO ${sourceSql(role)}`;
      await sourceSql`GRANT SELECT (key, value_json), INSERT (key, value_json, updated_at, updated_by), UPDATE (value_json, updated_at, updated_by)
        ON public.network_settings TO ${sourceSql(role)}`;
    } finally {
      await admin.end();
    }
    const base = new URL(sourceUrl);
    const roleUrl = `${base.protocol}//${role}:${password}@${base.host}${base.pathname}`;
    // التشغيل التالي: يوم جديد (الحالة والوعاء صفرناها في الاختبار السابق) — نحذف الحالة لنبدأ.
    await sourceSql`DELETE FROM network_settings WHERE key = 'backup.state'`;
    for (const key of [...fake.store.keys()]) if (key.startsWith("backups/")) fake.store.delete(key);
    const run = await runCommand(settingsFor({ dbUrl: roleUrl, endpoint: fake.endpoint, publicKey }));
    expect(run.code, run.stderr).toBe(0);
    expect(fake.manifests()).toHaveLength(1);
    const manifestKey = fake.manifests()[0];
    const manifest = JSON.parse(
      new TextDecoder().decode(
        await gunzip((await openObject(bytesOf(fake.store.get(manifestKey)), privateKey)).plaintext),
      ),
    );
    expect(manifest.tables.find(table => table.name === "backup_later_added")?.rows).toBe(1);
    expect(run.stdout).not.toContain(password);
    expect(run.stdout).not.toContain(role);

    // الدور لا يستطيع شيئاً فوق ذلك: تعديل بيانات، حذف إعداد، أو إدراج في جدول بيانات.
    const limited = scopedClient(roleUrl);
    try {
      await expect(limited`UPDATE backup_later_added SET amount = 999`).rejects.toMatchObject({ code: "42501" });
      await expect(limited`INSERT INTO backup_later_added VALUES (2, 'x', 1)`).rejects.toMatchObject({ code: "42501" });
      await expect(limited`DELETE FROM network_settings WHERE key <> 'backup.state'`).rejects.toMatchObject({ code: "42501" });
      await expect(limited`UPDATE mk_area SET name_ar = name_ar`).rejects.toMatchObject({ code: "42501" });
      await expect(limited`SELECT value_json FROM network_settings WHERE key = 'backup.state'`).resolves.toBeTruthy();
    } finally {
      await limited.end();
      // المنح الافتراضية خاصة بقاعدة الاختبار: DROP OWNED يُنفَّذ عليها لا على قاعدة الإدارة.
      await sourceSql`DROP OWNED BY ${sourceSql(role)}`;
      await sourceSql`DROP TABLE backup_later_added`;
      const cleanup = postgres(process.env.MICRO_TEST_PG_CONNECTION, { max: 1 });
      await cleanup`DROP ROLE ${cleanup(role)}`;
      await cleanup.end();
    }
  }, 120_000);

  it("التنظيف بعد النسخة: ما تجاوز 30 يوماً يغادر إلا آخر 7 جيدة، واليتيمة من يوم سابق تُمسح، ومن اليوم تبقى", async () => {
    const old = await startFakeS3({ ...ACCESS, pageSize: 3 });
    try {
      const put = (day, n, withManifest = true) => {
        const id = n.toString(16).padStart(32, "0");
        if (withManifest) old.store.set(`backups/b/${day}/${id}/m`, Buffer.from("m"));
        old.store.set(`backups/b/${day}/${id}/p/0000`, Buffer.from("p"));
      };
      // 10 نسخ جيدة قديمة + يتيمة من أمس (بالنسبة لليوم الجاري).
      for (const [index, date] of ["2026-10-01", "2026-10-15", "2026-11-01", "2026-11-15", "2026-11-25", "2026-11-28", "2026-11-30", "2026-12-02", "2026-12-04", "2026-12-06"].entries()) {
        put(date, index + 1);
      }
      put("2026-12-31", 99, false);
      await sourceSql`DELETE FROM network_settings WHERE key = 'backup.state'`;
      const run = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: old.endpoint, publicKey }));
      expect(run.code, run.stderr).toBe(0);
      const keys = [...old.store.keys()].map(name => name.slice("backups/".length));
      const goodDays = [...new Set(keys.filter(key => key.endsWith("/m")).map(key => key.split("/")[1]))].sort();
      // آخر 7 جيدة تشمل نسخة اليوم، فتبقى 6 قديمة (منها 4 تجاوزت 30 يوماً)؛ والقديمة الأربع الباقية غادرت.
      expect(goodDays).toEqual(["2026-11-25", "2026-11-28", "2026-11-30", "2026-12-02", "2026-12-04", "2026-12-06", ammanDateString(Date.now())]);
      expect(keys.some(key => key.startsWith("b/2026-12-31/"))).toBe(false);
      for (const gone of ["2026-10-01", "2026-10-15", "2026-11-01", "2026-11-15"]) expect(keys.some(key => key.startsWith(`b/${gone}/`))).toBe(false);
    } finally {
      await old.close();
    }
  }, 60_000);
});
