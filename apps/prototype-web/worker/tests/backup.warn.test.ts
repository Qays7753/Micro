/**
 * بند 5 من أمر النسخ الليلي المشفّر — اختبار القبول للتحذير وحالة الإدارة:
 *  - الميزة مُضبوطة ولا نسخة جيدة منذ 27 ساعة → كل عضو إدارة نشيط يصله
 *    إشعار **واحد** في اليوم عبر مركز الإشعارات (`network_notification`)،
 *    بنوع `ops_backup_stale`؛ وتشغيل آخر في اليوم نفسه لا يكرره؛ وفي اليوم
 *    التالي يصل واحد آخر.
 *  - نسخة جيدة قبل 10 ساعات → لا إشعار.
 *  - الميزة مطفأة → لا إشعار ولو مرّت أيام.
 *  - GET /api/admin/backup-status: الإدارة ترى آخر نسخة جيدة بأرقامها
 *    (الوقت والحجم والصفوف والصور) وحالة التأخر؛ وغير الإدارة 403؛ والضيف 401.
 *  - نص الإشعار موجود في كتالوج العميل (اختبار المراجعة يمرّ على النوع).
 *
 * فوق عامل workerd حقيقي بوعاء R2 محلي وPostgreSQL حقيقية.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/db.ts";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { generateBackupKeyPair } from "../application/backup/backupCrypto.ts";
import { BACKUP_STALE_AFTER_MS } from "../application/backup/backupWarn.ts";
import { readBackupState, runNightlyBackup, writeBackupState } from "../application/backup/backupRun.ts";
import type { BackupState } from "../application/backup/backupFormat.ts";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2027-01-01T21:30:00.000Z"); // 00:30 بتوقيت عمّان 2/1/2027

async function makeAdmin(db: Db, email: string): Promise<string> {
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind(email)
    .run();
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row!.id);
}

async function staleNotifications(
  db: Db,
): Promise<Array<{ identity_id: string; type: string; key: string }>> {
  return (
    await db
      .prepare("SELECT identity_id, type, idempotency_key AS key FROM network_notification WHERE type = ?")
      .bind("ops_backup_stale")
      .all<{ identity_id: string; type: string; key: string }>()
  ).results;
}

describe("بند 5 — تحذير الإدارة وحالة النسخ في صفحة الإدارة", () => {
  let worker: WorkerInstance;
  let db: Db;
  let env: Record<string, unknown>;
  let adminA: string;
  let adminB: string;
  let userCookie: string;

  beforeAll(async () => {
    const pair = await generateBackupKeyPair(3072);
    worker = await startWorker({
      r2Buckets: ["BACKUPS"],
      bindings: { BACKUP_PUBLIC_KEY: pair.publicPem },
    });
    db = await rawDb(worker);
    await signInAs(worker, { sub: "warn-a", email: "warn-a@example.test" });
    await signInAs(worker, { sub: "warn-b", email: "warn-b@example.test" });
    const user = await signInAs(worker, { sub: "warn-user", email: "warn-user@example.test" });
    adminA = await makeAdmin(db, "warn-a@example.test");
    adminB = await makeAdmin(db, "warn-b@example.test");
    userCookie = user.cookieHeader;
    const backups = await worker.mf.getR2Bucket("BACKUPS");
    const media = await worker.mf.getR2Bucket("MEDIA");
    env = { MEDIA: media, BACKUPS: backups, BACKUP_PUBLIC_KEY: pair.publicPem };
  });

  afterAll(async () => {
    await worker.close();
  });

  it("الميزة مُضبوطة ونسخة جيدة قبل 10 ساعات: لا إشعار، وبطاقة الإدارة تعرض أرقامها", async () => {
    await runNightlyBackup(env as never, db, T0);
    const fresh = await runNightlyBackup(env as never, db, T0 + 10 * 3600_000);
    expect(fresh.status).toBe("skipped");
    expect(await staleNotifications(db)).toEqual([]);
    const admin = await signInAs(worker, { sub: "warn-a", email: "warn-a@example.test" });
    const response = await apiGet(worker, admin.cookieHeader, "/api/admin/backup-status");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      configured: boolean;
      lastGood: Record<string, unknown>;
      stale: boolean;
    };
    expect(body.configured).toBe(true);
    expect(body.stale).toBe(false);
    expect(body.lastGood.day).toBe("2027-01-02");
    expect(body.lastGood.rows).toBeGreaterThan(0);
    expect(typeof body.lastGood.finishedAt).toBe("number");
    expect(typeof body.lastGood.bytes).toBe("number");
    expect(typeof body.lastGood.photos).toBe("number");
    expect(JSON.stringify(body)).not.toMatch(/BEGIN|KEY|postgres:\/\//);
  });

  it("غير الإدارة 403 والضيف 401 على حالة النسخ", async () => {
    expect((await apiGet(worker, userCookie, "/api/admin/backup-status")).status).toBe(403);
    expect((await apiGet(worker, null, "/api/admin/backup-status")).status).toBe(401);
  });

  it("لا نسخة جيدة منذ 27 ساعة والنسخ تتعذر: إشعار واحد لكل عضو إدارة في اليوم، ولا تكرار في اليوم نفسه، وواحد في اليوم التالي", async () => {
    // آخر نسخة جيدة قبل 27 ساعة، والنسخ اليومي يفشل (وعاء معطّل) — التحذير يجب أن يصل رغم فشل النسخ.
    const state = await readBackupState(db);
    const staleState: BackupState = {
      ...state,
      lastGood: state.lastGood === null ? null : { ...state.lastGood, finishedAt: T0 + DAY - 27 * 3600_000 },
    };
    await writeBackupState(db, staleState, T0 + DAY);
    const broken = {
      MEDIA: env.MEDIA,
      BACKUPS: {
        put: async () => {
          throw new Error("simulated outage");
        },
        list: async () => ({ objects: [], truncated: false }),
        delete: async () => undefined,
      },
      BACKUP_PUBLIC_KEY: env.BACKUP_PUBLIC_KEY,
    };
    await expect(runNightlyBackup(broken as never, db, T0 + DAY)).rejects.toThrow("simulated outage");
    const afterFirst = await staleNotifications(db);
    expect(afterFirst).toHaveLength(2);
    expect(new Set(afterFirst.map(row => row.identity_id))).toEqual(new Set([adminA, adminB]));
    for (const row of afterFirst) {
      expect(row.type).toBe("ops_backup_stale");
      expect(row.key).toBe(`ops_backup_stale:2027-01-03:${row.identity_id}`);
    }
    // تشغيل آخر في اليوم نفسه: لا تكرار.
    await expect(runNightlyBackup(broken as never, db, T0 + DAY + 60_000)).rejects.toThrow(
      "simulated outage",
    );
    expect(await staleNotifications(db)).toHaveLength(2);
    expect((await readBackupState(db)).lastWarnedDay).toBe("2027-01-03");
    // اليوم التالي ما زالت الحالة متأخرة: إشعار جديد واحد لكل عضو.
    await expect(runNightlyBackup(broken as never, db, T0 + 2 * DAY)).rejects.toThrow("simulated outage");
    expect(await staleNotifications(db)).toHaveLength(4);
    expect((await readBackupState(db)).lastWarnedDay).toBe("2027-01-04");
    expect(BACKUP_STALE_AFTER_MS).toBe(26 * 3600_000);
  });

  it("الميزة مطفأة: لا تحذير ولو مرّت أيام بلا نسخة", async () => {
    const state = await readBackupState(db);
    await writeBackupState(
      db,
      {
        ...state,
        lastGood: state.lastGood ? { ...state.lastGood, finishedAt: T0 - 10 * DAY } : null,
        lastWarnedDay: null,
      },
      T0 + 3 * DAY,
    );
    const off = await runNightlyBackup({ BACKUP_PUBLIC_KEY: "x" }, db, T0 + 3 * DAY);
    expect(off).toEqual({ status: "not_configured" });
    expect(await staleNotifications(db)).toHaveLength(4);
  });
});
