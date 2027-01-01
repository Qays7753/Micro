/**
 * بند 3 من الأمر الثاني للنسخ الليلي المشفّر (2/1/2027) — العامل يقرأ حالة
 * النسخ ويرسل تحذير الـ26 ساعة فقط، ولا ينسخ ولا يلمس الصور:
 *  - لم تُسجَّل نسخة جيدة قط: التشغيل المجدول ينجح ويقول `not_configured`، ولا
 *    إشعار ولو مرّت أيام — والعامل بلا ربط R2 للنسخ وبلا مفتاح عام.
 *  - نسخة جيدة قبل 10 ساعات: لا إشعار (`ok`)، وبطاقة الإدارة تعرض أرقامها.
 *  - نسخة جيدة قبل 27 ساعة: إشعار **واحد** لكل عضو إدارة نشيط في اليوم عبر
 *    مركز الإشعارات (`ops_backup_stale`)، ولا تكرار في اليوم نفسه، وواحد في اليوم
 *    التالي (`warned`).
 *  - قفل الحالة مشغول (أمر النسخ يعمل الآن): لا تحذير في هذه النبضة بلا انتظار
 *    (`skipped`)، حتى لا يكتب العامل فوق حالة يكتبها الأمر.
 *  - GET /api/admin/backup-status: الإدارة ترى آخر نسخة جيدة بأرقامها وحالة
 *    التأخر؛ وغير الإدارة 403؛ والضيف 401.
 *
 * فوق عامل workerd حقيقي وPostgreSQL حقيقية.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/db.ts";
import type postgres from "postgres";
import { sqlOf } from "../db/db.ts";
import { ammanDateString } from "../clock.ts";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { BACKUP_STATE_KEY, BACKUP_STATE_LOCK } from "../application/backup/backupFormat.ts";
import { readBackupState, writeBackupState } from "../application/backup/backupState.ts";
import {
  BACKUP_STALE_AFTER_MS,
  runBackupWatch,
} from "../application/backup/backupWarn.ts";
import type { LastGoodBackup } from "../application/backup/backupFormat.ts";

const DOOR_TOKEN = "unit-test-scheduled-token-not-a-real-secret";
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse("2027-01-02T21:30:00.000Z"); // 00:30 بتوقيت عمّان 3/1/2027

/** حالة كما يسجّلها أمر النسخ بعد نسخة ناجحة انتهت في وقت معيّن. */
function goodState(finishedAt: number) {
  const lastGood: LastGoodBackup = {
    backupId: "a".repeat(32),
    day: "2027-01-03",
    finishedAt,
    bytes: 48_213,
    rows: 899,
    parts: 14,
    photos: 2,
  };
  return {
    lastGood,
    lastAttemptAt: finishedAt,
    photoCursor: null,
    photoFailed: [],
    photoOrphans: {},
    photoCopied: 2,
    photoScanAt: finishedAt,
    photoScanCursor: null,
    lastWarnedDay: null,
  };
}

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

describe("بند 3 — العامل يراقب حالة النسخ ويتحذّر فقط", () => {
  let worker: WorkerInstance;
  let db: Db;
  let adminA: string;
  let adminB: string;
  let userCookie: string;

  beforeAll(async () => {
    // بلا أي ربط R2 إضافي ولا مفتاح عام: العامل لم يعد يحتاجهما.
    worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: DOOR_TOKEN } });
    db = await rawDb(worker);
    await signInAs(worker, { sub: "warn-a", email: "warn-a@example.test" });
    await signInAs(worker, { sub: "warn-b", email: "warn-b@example.test" });
    const user = await signInAs(worker, { sub: "warn-user", email: "warn-user@example.test" });
    adminA = await makeAdmin(db, "warn-a@example.test");
    adminB = await makeAdmin(db, "warn-b@example.test");
    userCookie = user.cookieHeader;
  });

  afterAll(async () => {
    await worker.close();
  });

  it("لم تُسجَّل نسخة جيدة قط: التشغيل المجدول ينجح ويقول not_configured، ولا إشعار ولو مرّت أيام", async () => {
    await db.prepare("DELETE FROM network_settings WHERE key = ?").bind(BACKUP_STATE_KEY).run();
    const response = await worker.fetch("/api/internal/delivery-v2/scheduled/run", {
      method: "POST",
      headers: { "x-micro-api": "1", "x-scheduled-token": DOOR_TOKEN },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      taskStatus: Record<string, string>;
      nightlyBackup: Record<string, unknown>;
    };
    expect(body.ok).toBe(true);
    expect(body.taskStatus["nightly-backup"]).toBe("ok");
    expect(body.nightlyBackup).toEqual({ status: "not_configured" });
    for (const days of [1, 5, 40]) {
      expect(await runBackupWatch(db, T0 + days * DAY)).toEqual({ status: "not_configured" });
    }
    expect(await staleNotifications(db)).toEqual([]);
  });

  it("نسخة جيدة قبل 10 ساعات: لا إشعار (ok)، وبطاقة الإدارة تعرض أرقامها", async () => {
    await writeBackupState(db, goodState(T0), T0);
    expect(await runBackupWatch(db, T0 + 10 * HOUR)).toEqual({ status: "ok" });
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
    expect(body.lastGood.day).toBe("2027-01-03");
    expect(body.lastGood.rows).toBe(899);
    expect(body.lastGood.bytes).toBe(48_213);
    expect(body.lastGood.photos).toBe(2);
    expect(typeof body.lastGood.finishedAt).toBe("number");
    expect(JSON.stringify(body)).not.toMatch(/BEGIN|KEY|postgres:\/\//);
  });

  it("نسخة جيدة قبل 27 ساعة: إشعار واحد لكل عضو إدارة في اليوم، ولا تكرار في اليوم نفسه، وواحد في اليوم التالي", async () => {
    const staleAt = T0 + 27 * HOUR;
    expect(await runBackupWatch(db, staleAt)).toEqual({ status: "warned", admins: 2 });
    const afterFirst = await staleNotifications(db);
    expect(afterFirst).toHaveLength(2);
    expect(new Set(afterFirst.map(row => row.identity_id))).toEqual(new Set([adminA, adminB]));
    for (const row of afterFirst) {
      expect(row.type).toBe("ops_backup_stale");
      expect(row.key).toBe(`ops_backup_stale:${ammanDateString(staleAt)}:${row.identity_id}`);
    }
    // تشغيل آخر في اليوم نفسه: لا تكرار.
    expect(await runBackupWatch(db, staleAt + 60_000)).toEqual({ status: "ok" });
    expect(await staleNotifications(db)).toHaveLength(2);
    expect((await readBackupState(db)).lastWarnedDay).toBe(ammanDateString(staleAt));
    // اليوم التالي ما زالت الحالة متأخرة: إشعار جديد واحد لكل عضو.
    expect(await runBackupWatch(db, staleAt + DAY)).toEqual({ status: "warned", admins: 2 });
    expect(await staleNotifications(db)).toHaveLength(4);
    expect((await readBackupState(db)).lastWarnedDay).toBe(ammanDateString(staleAt + DAY));
    expect(BACKUP_STALE_AFTER_MS).toBe(26 * HOUR);
  });

  it("قفل الحالة مشغول (أمر النسخ يعمل): لا تحذير في هذه النبضة ولا انتظار، ولا كتابة فوق الحالة", async () => {
    const before = await readBackupState(db);
    let release: () => void = () => undefined;
    const holding = sqlOf(db).begin(async (tx: postgres.TransactionSql) => {
      await tx`SELECT pg_advisory_xact_lock(${BACKUP_STATE_LOCK}::bigint)`;
      await new Promise<void>(resolve => {
        release = resolve;
      });
    });
    // ننتظر حتى يُمسك القفل فعلاً (المعاملة مفتوحة الآن).
    await new Promise(resolve => setTimeout(resolve, 300));
    try {
      expect(await runBackupWatch(db, T0 + 3 * DAY)).toEqual({ status: "skipped", reason: "state_busy" });
      expect((await readBackupState(db)).lastWarnedDay).toBe(before.lastWarnedDay);
    } finally {
      release();
      await holding;
    }
    // بعد تحرير القفل تعود النبضة إلى عملها.
    expect((await runBackupWatch(db, T0 + 3 * DAY)).status).toBe("warned");
  });

  it("غير الإدارة 403 والضيف 401 على حالة النسخ", async () => {
    expect((await apiGet(worker, userCookie, "/api/admin/backup-status")).status).toBe(403);
    expect((await apiGet(worker, null, "/api/admin/backup-status")).status).toBe(401);
  });
});
