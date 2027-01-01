/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ3: الحدود.
 *
 * القبول (نص الأمر): 20 طلباً متزامناً عند حافة السقف لا تتجاوزه. ومزوّد
 * يفشل بعد الحجز لا يترك حجزاً عالقاً، وحجز قديم من طلب مات يُنظَّف.
 * والقواعد: الشرح يتوقف عند 90% من السقف والفهم يستمر حتى 100%؛ وعند 80%
 * تنبيه واحد في اليوم للمدير؛ وعدّاد المستخدم يُحرَّر حين يفشل الطلب.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { runAskCall } from "../application/ask/assistant/call.ts";
import {
  ASK_CAPACITY_WARNING_TYPE,
  askReserveLimit,
  askUserCounterOf,
  reserveAskUserCount,
  releaseAskUserCount,
  sweepStaleAskReservations,
  warnAskCapacityIfDue,
} from "../application/ask/assistant/limits.ts";
import { ammanDayStartMs, utcDayStartMs } from "../application/ask/assistant/clock.ts";
import { identityIdOf } from "./askAssistant.helpers.ts";

let worker: WorkerInstance;

beforeEach(async () => {
  worker = await startWorker();
});

afterEach(async () => {
  await worker.close();
});

async function usageTotal(windowStart: number): Promise<{ reserved: number; used: number }> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT neurons_reserved, neurons_used FROM ask_usage_total WHERE window_start = ?")
    .bind(windowStart)
    .first<{ neurons_reserved: number; neurons_used: number }>();
  return { reserved: Number(row?.neurons_reserved ?? 0), used: Number(row?.neurons_used ?? 0) };
}

const callInput = (
  task: "understand" | "explain" | "consult" | "voice",
  estimatedNeurons: number,
  cap: number,
  now: number,
) => ({
  task,
  model: "@cf/ibm-granite/granite-4.0-h-micro",
  promptVersion: "test-1",
  estimatedNeurons,
  dailyNeuronsCap: cap,
  now,
});

describe("ذ3: الحدود", () => {
  it("بداية اليوم: عمّان وUTC محسوبتان بالمحور لا بإزاحة يدوية", () => {
    // الحساب: عمّان = UTC+3. 2026-12-31T21:47:00Z = 00:47 فجر 1/1 في عمّان
    // → بداية يوم عمّان = 1/1 00:00 عمّان = 2026-12-31T21:00:00Z.
    expect(ammanDayStartMs(Date.parse("2026-12-31T21:47:00Z"))).toBe(Date.parse("2026-12-31T21:00:00Z"));
    // 2027-01-01T00:30:00Z = 03:30 فجر 1/1 في عمّان → البداية نفسها.
    expect(ammanDayStartMs(Date.parse("2027-01-01T00:30:00Z"))).toBe(Date.parse("2026-12-31T21:00:00Z"));
    // 2026-12-31T20:59:59Z = 23:59:59 ليلة 31/12 في عمّان → بداية يوم 31/12 = 2026-12-30T21:00:00Z.
    expect(ammanDayStartMs(Date.parse("2026-12-31T20:59:59Z"))).toBe(Date.parse("2026-12-30T21:00:00Z"));
    expect(utcDayStartMs(Date.parse("2026-12-31T21:47:00Z"))).toBe(Date.parse("2026-12-31T00:00:00Z"));
  });

  it("20 طلباً متزامناً عند حافة السقف لا تتجاوزه: 10 تنجح و10 تتعذّر، والمجموع = السقف", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = utcDayStartMs(now);
    // السقف 10، وكل طلب يحجز 1 ويستهلك 1 فعلياً — فيدخل 10 فقط.
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        runAskCall(db, callInput("understand", 1, 10, now), async () => ({
          value: "ok",
          outcome: "ok",
          neurons: 1,
          tokensIn: 10,
          tokensOut: 5,
        })),
      ),
    );
    const succeeded = results.filter(result => result.ok).length;
    // الحساب: 10 (السقف) ÷ 1 (كل طلب) = 10 ناجحة، و20 − 10 = 10 مرفوضة.
    expect(succeeded).toBe(10);
    expect(results.filter(result => !result.ok)).toEqual(
      Array.from({ length: 10 }, () => ({ ok: false, reason: "capacity" })),
    );
    const total = await usageTotal(windowStart);
    expect(total.reserved).toBe(0);
    expect(total.used).toBe(10);
    const log = await db
      .prepare("SELECT outcome, neurons FROM ask_call_log")
      .all<{ outcome: string; neurons: number }>();
    expect(log.results.filter(row => row.outcome === "ok")).toHaveLength(10);
    expect(log.results.every(row => row.outcome === "ok")).toBe(true);
  });

  it("مزوّد يفشل بعد الحجز لا يترك حجزاً عالقاً: الحجز يُصحَّق ويُحسب التقدير، والسجل failed", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = utcDayStartMs(now);
    await expect(
      runAskCall(db, callInput("explain", 7, 1000, now), async () => {
        throw new Error("provider_down");
      }),
    ).rejects.toThrow("provider_down");
    const total = await usageTotal(windowStart);
    expect(total.reserved).toBe(0);
    expect(total.used).toBe(7);
    const log = await db.prepare("SELECT outcome, neurons, tokens_in FROM ask_call_log").first<{
      outcome: string;
      neurons: number;
      tokens_in: number | null;
    }>();
    expect(log?.outcome).toBe("failed");
    expect(Number(log?.neurons)).toBe(7);
    expect(log?.tokens_in).toBeNull();
  });

  it("حجز قديم من طلب مات يُنظَّف: الحجز يرجع صفراً والسجل failed، والحجز الحديث يُترك", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = utcDayStartMs(now);
    // طلب مات قبل دقيقتين: حجز 30 بلا تصحيح. وطلب حي بدأ الآن: حجز 5.
    await db
      .prepare(
        "INSERT INTO ask_usage_total (window_start, neurons_reserved, neurons_used) VALUES (?, 35, 0) " +
          "ON CONFLICT (window_start) DO UPDATE SET neurons_reserved = 35",
      )
      .bind(windowStart)
      .run();
    const deadId = "11111111-1111-4111-8111-111111111111";
    const liveId = "22222222-2222-4222-8222-222222222222";
    await db
      .prepare(
        "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms, neurons) VALUES (?, ?, 'explain', 'm', 'v', 'reserved', 0, 30)",
      )
      .bind(deadId, now - 120_000)
      .run();
    await db
      .prepare(
        "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms, neurons) VALUES (?, ?, 'explain', 'm', 'v', 'reserved', 0, 5)",
      )
      .bind(liveId, now)
      .run();
    const swept = await sweepStaleAskReservations(db, now);
    expect(swept).toBe(30);
    expect(await usageTotal(windowStart)).toEqual({ reserved: 5, used: 0 });
    const outcomes = await db
      .prepare("SELECT id, outcome, neurons FROM ask_call_log ORDER BY id")
      .all<{ id: string; outcome: string; neurons: number }>();
    // الطلب الميت استهلاكه صفر: ما حُجز أُحرِّر ولا يُعدّ مستهلكاً في السقف
    // ولا في اللوحة (مراجعة الإغلاق 01/01/2027).
    expect(outcomes.results).toEqual([
      { id: deadId, outcome: "failed", neurons: 0 },
      { id: liveId, outcome: "reserved", neurons: 5 },
    ]);
  });

  it("الشرح يتوقف عند 90% من السقف والفهم يستمر حتى 100%", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = utcDayStartMs(now);
    // السقف 100: المستهلك 90. الشرح يُرفض (90 + 1 > 90 أي 90% من السقف)، والفهم
    // يُقبل (90 + 1 ≤ 100).
    await db
      .prepare("INSERT INTO ask_usage_total (window_start, neurons_reserved, neurons_used) VALUES (?, 0, 90)")
      .bind(windowStart)
      .run();
    expect(askReserveLimit("explain", 100)).toBe(90);
    expect(askReserveLimit("consult", 100)).toBe(90);
    expect(askReserveLimit("understand", 100)).toBe(100);
    const explain = await runAskCall(db, callInput("explain", 1, 100, now), async () => ({
      value: "x",
      outcome: "ok",
      neurons: 1,
      tokensIn: null,
      tokensOut: null,
    }));
    expect(explain).toEqual({ ok: false, reason: "capacity" });
    const understand = await runAskCall(db, callInput("understand", 1, 100, now), async () => ({
      value: "y",
      outcome: "ok",
      neurons: 1,
      tokensIn: null,
      tokensOut: null,
    }));
    expect(understand.ok).toBe(true);
    // الفهم حتى 100%: بعد 100 لا يدخل واحد آخر.
    await db
      .prepare("UPDATE ask_usage_total SET neurons_used = 100 WHERE window_start = ?")
      .bind(windowStart)
      .run();
    expect(
      await runAskCall(db, callInput("understand", 1, 100, now), async () => ({
        value: "z",
        outcome: "ok",
        neurons: 1,
        tokensIn: null,
        tokensOut: null,
      })),
    ).toEqual({ ok: false, reason: "capacity" });
  });

  it("عند 80% من السقف تنبيه واحد في اليوم لكل مدير، وتكراره لا يكرر", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = utcDayStartMs(now);
    const admin = await signInAs(worker, { sub: "ask-l-admin", email: "ask-l-admin@example.test" });
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
          "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
      )
      .bind("ask-l-admin@example.test")
      .run();
    // 79 من 100: لا تنبيه.
    expect(await warnAskCapacityIfDue(db, windowStart, 79, 100, now)).toBe(false);
    // 80 من 100: تنبيه. مرة ثانية في اليوم نفسه: لا شيء جديد.
    expect(await warnAskCapacityIfDue(db, windowStart, 80, 100, now)).toBe(true);
    expect(await warnAskCapacityIfDue(db, windowStart, 95, 100, now)).toBe(false);
    const rows = await db
      .prepare("SELECT type, target_path, payload_json FROM network_notification WHERE type = ?")
      .bind(ASK_CAPACITY_WARNING_TYPE)
      .all<{ type: string; target_path: string; payload_json: string | null }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]?.target_path).toBe("/admin/ask");
    expect(JSON.parse(rows.results[0]?.payload_json ?? "{}")).toEqual({ used: 80, cap: 100 });
    // ويُقرأ من مركز الإشعارات الموجود.
    const center = await worker.fetch("/api/notifications/center", {
      headers: { cookie: admin.cookieHeader },
    });
    const body = (await center.json()) as { items: Array<{ type: string }> };
    expect(body.items.map(item => item.type)).toContain(ASK_CAPACITY_WARNING_TYPE);
    void admin;
  });

  it("عدّاد المستخدم: الحجز بشرط الحد، والتحرير عند الفشل، والصوت من عموده لا من العشرين", async () => {
    const db = await rawDb(worker);
    const now = Date.now();
    const windowStart = ammanDayStartMs(now);
    await signInAs(worker, { sub: "ask-l-user", email: "ask-l-user@example.test" });
    const identityId = await identityIdOf(worker, "ask-l-user@example.test");
    expect(askUserCounterOf("explain")).toBe("question_count");
    expect(askUserCounterOf("consult")).toBe("question_count");
    expect(askUserCounterOf("understand")).toBe("understand_count");
    expect(askUserCounterOf("voice")).toBe("voice_count");
    // الحد 2: الثالث يُرفض.
    expect(await reserveAskUserCount(db, identityId, windowStart, "question_count", 2)).toBe(true);
    expect(await reserveAskUserCount(db, identityId, windowStart, "question_count", 2)).toBe(true);
    expect(await reserveAskUserCount(db, identityId, windowStart, "question_count", 2)).toBe(false);
    // الصوت من عموده.
    expect(await reserveAskUserCount(db, identityId, windowStart, "voice_count", 60)).toBe(true);
    // طلب فاشل: يُحرَّر عدّداه ولا يبقى 0 تحت الصفر.
    await releaseAskUserCount(db, identityId, windowStart, "question_count");
    await releaseAskUserCount(db, identityId, windowStart, "question_count");
    await releaseAskUserCount(db, identityId, windowStart, "question_count");
    const row = await db
      .prepare(
        "SELECT question_count, understand_count, voice_count FROM ask_daily_usage WHERE identity_id = ? AND window_start = ?",
      )
      .bind(identityId, windowStart)
      .first<{ question_count: number; understand_count: number; voice_count: number }>();
    expect(row).toEqual({ question_count: 0, understand_count: 0, voice_count: 1 });
  });
});
