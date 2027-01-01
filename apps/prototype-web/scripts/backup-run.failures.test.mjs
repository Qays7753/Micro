/**
 * اختبارات الفشل لأمر النسخ scripts/backup-run.mjs — البند 2 من الأمر الثاني
 * (2/1/2027): كل نسخة ناقصة أو مشكوك فيها فشل بمخرج غير صفري، ولا شيء يُقرأ
 * كنجاح، ولا قيمة سرّية ولا عنوان في أي مخرج.
 *  - إعداد ناقص: يسمّي الإعداد وحده (المخرج 2) قبل أي اتصال.
 *  - مفتاح عام غير صالح: اسم الإعداد وحده، ولا رفع.
 *  - مفتاح وصول R2 خاطئ: 403 من خادم يتحقق من التوقيع → لا بيان ومخرج 1.
 *  - قطع الاتصال في منتصف الرفع → لا بيان ومخرج 1.
 *  - فشل التنظيف بعد البيان لا يُسقط النسخة (مخرج 0 وبيان موجود).
 *  - بيان على الوعاء بلا سجل في الحالة (نتيجة رفع غير واضحة) → فشل صريح.
 *  - عنوان القاعدة وكلمة المرور لا يظهران في المخرج حين يفشل الاتصال.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, startWorker } from "../worker/tests/harness.ts";
import { fileSqlUrl, scopedClient } from "../worker/tests/manage.v2.helpers.ts";
import { generateBackupKeyPair } from "../worker/application/backup/backupCrypto.ts";
import { startFakeS3 } from "./backup-fake-s3.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const command = path.join(here, "backup-run.mjs");
const ACCESS = { accessKeyId: "test-key-id", secretAccessKey: "test-secret-not-real" };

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

function runCommand(settings) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [command], { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...settings } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => (stdout += chunk));
    child.stderr.on("data", chunk => (stderr += chunk));
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

describe("بند 2 — أمر النسخ: حالات الفشل", () => {
  let worker;
  let db;
  let publicKey;
  let sourceUrl;
  let sourceSql;
  let fake;

  beforeAll(async () => {
    publicKey = (await generateBackupKeyPair(3072)).publicPem;
    worker = await startWorker();
    db = await rawDb(worker);
    sourceUrl = await fileSqlUrl(worker);
    sourceSql = scopedClient(sourceUrl);
    fake = await startFakeS3(ACCESS);
  }, 60_000);

  afterAll(async () => {
    await sourceSql?.end();
    await fake?.close();
    await worker?.close();
  });

  async function freshDay() {
    await sourceSql`DELETE FROM network_settings WHERE key = 'backup.state'`;
    for (const key of [...fake.store.keys()]) fake.store.delete(key);
    fake.requests.length = 0;
  }

  it("إعداد ناقص: يسمّي الإعداد وحده ويخرج بـ2 قبل أي اتصال", async () => {
    const settings = settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey });
    for (const name of ["MICRO_BACKUP_DB_URL", "MICRO_BACKUP_R2_SECRET_ACCESS_KEY", "MICRO_BACKUP_BUCKET"]) {
      const missing = { ...settings };
      delete missing[name];
      const run = await runCommand(missing);
      expect(run.code, run.stderr).toBe(2);
      expect(run.stderr).toContain(`إعداد ناقص: ${name}`);
      for (const value of Object.values(settings)) {
        expect(run.stdout + run.stderr).not.toContain(value);
      }
    }
    expect(fake.requests).toHaveLength(0);
  }, 30_000);

  it("مفتاح عام غير صالح: اسم الإعداد وحده، ولا رفع ولا بيان", async () => {
    await freshDay();
    const run = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey: "not-a-pem-key" }));
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("إعداد غير صالح: MICRO_BACKUP_PUBLIC_KEY");
    expect(fake.requests).toHaveLength(0);
    expect(fake.manifests()).toHaveLength(0);
  }, 30_000);

  it("مفتاح وصول R2 خاطئ: رفض التوقيع، لا بيان، ومخرج 1 — ولا سرّ ولا عنوان في المخرج", async () => {
    await freshDay();
    const wrong = { ...settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey }), MICRO_BACKUP_R2_SECRET_ACCESS_KEY: "another-secret-value" };
    const run = await runCommand(wrong);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("SignatureDoesNotMatch");
    expect(run.stderr).toContain("النتيجة: لا توجد نسخة جيدة");
    expect(fake.manifests()).toHaveLength(0);
    for (const secret of ["another-secret-value", ACCESS.accessKeyId, fake.endpoint, sourceUrl]) {
      expect(run.stdout + run.stderr).not.toContain(secret);
    }
  }, 60_000);

  it("قطع الاتصال في منتصف الرفع: لا بيان ومخرج 1 (لا نسخة ناقصة تُقرأ كنجاح)", async () => {
    await freshDay();
    const cutting = await startFakeS3({ ...ACCESS, cutPutsFrom: 2 });
    try {
      const run = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: cutting.endpoint, publicKey }));
      expect(run.code).toBe(1);
      expect(run.stderr).toContain("النتيجة: لا توجد نسخة جيدة");
      expect(cutting.manifests()).toHaveLength(0);
      // أُعيدت المحاولة على نفس المفتاح (idempotent) ولم تُنشئ مفاتيح مكرّرة.
      // أول جزء خُزّن، وكل المحاولات بعده على المفتاح نفسه (الجزء الثاني) بلا مفاتيح مكرّرة.
      const putKeys = cutting.requests.filter(request => request.method === "PUT").map(request => request.key);
      expect(putKeys.length).toBeGreaterThan(2);
      expect(new Set(putKeys.slice(1)).size).toBe(1);
      expect(putKeys[0]).not.toBe(putKeys[1]);
    } finally {
      await cutting.close();
    }
  }, 60_000);

  it("فشل التنظيف بعد كتابة البيان لا يُسقط النسخة: مخرج 0 وبيان موجود", async () => {
    await freshDay();
    const refusing = await startFakeS3({ ...ACCESS, failDeletes: true });
    try {
      refusing.store.set("backups/b/2026-12-01/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee/p/0000", Buffer.from("orphan"));
      const run = await runCommand(settingsFor({ dbUrl: sourceUrl, endpoint: refusing.endpoint, publicKey }));
      expect(run.code, run.stderr).toBe(0);
      expect(refusing.manifests()).toHaveLength(1);
      expect(run.stdout).toContain("النتيجة: توجد نسخة جيدة لهذا اليوم");
    } finally {
      await refusing.close();
    }
  }, 60_000);

  it("بيان على الوعاء بلا سجل في الحالة (نتيجة رفع غير واضحة): يُعاد الفحص قليلاً ثم فشل صريح لا تخطٍّ يُقرأ كنجاح", async () => {
    await freshDay();
    const settings = settingsFor({ dbUrl: sourceUrl, endpoint: fake.endpoint, publicKey });
    expect((await runCommand(settings)).code).toBe(0);
    expect(fake.manifests()).toHaveLength(1);
    // نحذف سطر الحالة كما لو انقطع الاتصال بعد كتابة البيان وقبل تسجيل الحالة.
    await sourceSql`DELETE FROM network_settings WHERE key = 'backup.state'`;
    const run = await runCommand(settings);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("بيان لهذا اليوم على الوعاء دون أن تسجّله الحالة");
    expect(run.stderr).toContain("النتيجة: لا تُعدّ نسخة هذا اليوم جيدة");
    expect(fake.manifests()).toHaveLength(1);
  }, 120_000);

  it("عنوان القاعدة وكلمة المرور واسم المستخدم لا يظهران في المخرج حين يفشل الاتصال", async () => {
    // عنوان مبنيّ وقت الاختبار (لا يُكتب حرفياً في الملف) إلى منفذ مغلق.
    const base = new URL(sourceUrl);
    const marker = `Marker${Math.random().toString(36).slice(2, 10)}`;
    const user = `User${Math.random().toString(36).slice(2, 8)}`;
    const name = `DbName${Math.random().toString(36).slice(2, 8)}`;
    base.username = user;
    base.password = marker;
    base.port = "1";
    base.pathname = `/${name}`;
    const run = await runCommand(settingsFor({ dbUrl: base.toString(), endpoint: fake.endpoint, publicKey }));
    expect(run.code).toBe(1);
    const output = run.stdout + run.stderr;
    for (const secret of [marker, user, name, "127.0.0.1", base.host]) expect(output).not.toContain(secret);
    expect(output).not.toMatch(/postgres(ql)?:\/\//);
    expect(output).toContain("النتيجة: لا توجد نسخة جيدة");
  }, 60_000);
});
