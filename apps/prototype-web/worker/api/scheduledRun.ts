/**
 * Internal scheduled-run endpoint (المهمة 3 — 10/12/2026): the ONE
 * machine-to-machine door the separate cron Worker uses to run the delivery
 * v2 scheduled tick against production.
 *
 * Contract (deliberately narrower than the admin manual fallback):
 *  - POST /api/internal/delivery-v2/scheduled/run
 *  - NO session, NO idempotency key: the caller is the scheduled Worker, not
 *    a browser. The tick itself is idempotent, so a repeated heartbeat never
 *    duplicates a transition or a notification (proved by the tests).
 *  - Protected by the `X-Scheduled-Token` header compared to the
 *    `SCHEDULED_RUN_TOKEN` environment secret in CONSTANT TIME (a plain `===`
 *    would leak the matching prefix through response timing).
 *  - The same CSRF custom header (`x-micro-api: 1`) still applies — the
 *    scheduled Worker sends it explicitly; no origin header is sent
 *    server-to-server, so the same-origin check passes.
 *  - Fail closed: an unconfigured secret answers 503 (the endpoint is not
 *    usable until the coordinator sets it), a missing header 401, a wrong
 *    token 403. Nothing about the expected value is revealed.
 *
 * Secrets and deployment are the coordinator's (Manus) responsibility: the
 * token is set in Cloudflare secret storage for BOTH workers and never lives
 * in this repository.
 */

import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { enforceRate, minuteBucket } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import { runDeliveryScheduledTick } from "../application/delivery/scheduledTask.ts";
import {
  freshnessPushPayloadOf,
  processMarketFreshness,
  type FreshnessNotice,
} from "../application/market/freshness.ts";
import { attemptWebPush } from "../webPush.ts";
import { sweepDeletedListingMedia } from "../application/market/mediaSweep.ts";
import { sweepDeletedAccountMedia } from "../application/account/mediaSweep.ts";
import { sweepDeadSessions } from "../application/account/sessionCleanup.ts";
import { sweepMarketLogsWithSettings } from "../application/market/marketLogSweep.js";
import { runBackupWatch } from "../application/backup/backupWarn.ts";
import { sweepStaleAskReservations } from "../application/ask/assistant/limits.ts";
import { sweepAskRetention } from "../application/ask/assistant/improve.ts";

/** The exact header name (lowercase on the wire). */
export const SCHEDULED_TOKEN_HEADER = "x-scheduled-token";

/** The exact environment variable name — documented, never a value. */
export const SCHEDULED_TOKEN_ENV = "SCHEDULED_RUN_TOKEN";

export type ScheduledTokenCheck = "ok" | "not_configured" | "missing" | "invalid";

/**
 * Constant-time string equality: the comparison walks the maximum of both
 * lengths and folds every byte difference into one accumulator, so the
 * running time does not depend on where the two values first differ. The
 * length itself is public (a header length is observable anyway).
 */
function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

/** Pure token decision — unit-tested separately from the HTTP surface. */
export function checkScheduledToken(
  env: { SCHEDULED_RUN_TOKEN?: string },
  header: string | null,
): ScheduledTokenCheck {
  const expected = env.SCHEDULED_RUN_TOKEN;
  if (typeof expected !== "string" || expected.length === 0) return "not_configured";
  if (header === null || header.length === 0) return "missing";
  return constantTimeEqual(header, expected) ? "ok" : "invalid";
}

/** POST /api/internal/delivery-v2/scheduled/run — the cron Worker's door. */

/**
 * أمر ما قبل الإطلاق 5.3 (امتداد SYS-34): كل مهمة في try/catch مستقل —
 * فشل السوق لا يحوّل نجاح التوصيل إلى 500؛ سطر خطأ واحد بمعرّف عشوائي
 * واسم الخطأ حصرًا (لا رسالة خام ولا حمولة)، والملخّص لكل مهمة ok/error.
 */
export type ScheduledTaskOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

export async function runScheduledTask<T>(
  name: string,
  task: () => Promise<T>,
): Promise<ScheduledTaskOutcome<T>> {
  try {
    const value = await task();
    return { ok: true, value };
  } catch (error) {
    const errorId = randomToken();
    const errorName = error instanceof Error ? error.name : typeof error;
    console.error(`scheduled task ${name} failed id=${errorId} name=${errorName}`);
    return { ok: false, error: `scheduled_task_failed:${name}:${errorId}` };
  }
}

export async function runScheduledInternal(ctx: RouteContext): Promise<Response> {
  const check = checkScheduledToken(ctx.env, ctx.request.headers.get(SCHEDULED_TOKEN_HEADER));
  if (check === "not_configured") {
    throw new HttpError(503, "scheduled_run_not_configured");
  }
  if (check === "missing") {
    throw new HttpError(401, "unauthorized", { reason: "missing_scheduled_token" });
  }
  if (check === "invalid") {
    throw new HttpError(403, "forbidden", { reason: "invalid_scheduled_token" });
  }
  // The SAME tick the admin manual fallback and the in-process `scheduled`
  // handler run — no second implementation, no drift.
  /* أمر ما قبل الإطلاق 5.3 (امتداد SYS-34): حد معدل خفيف
   * على المسار (مثلًا 60/دقيقة) فوق فحص التوكن حصرًا — 429 عند التجاوز. */
  const rateNow = nowMs();
  await enforceRate(
    ctx.env.DB,
    minuteBucket("scheduled-internal", "global", rateNow),
    60,
    60 * 1000,
    rateNow,
  );
  /* أمر ما قبل الإطلاق 5.3: كل مهمة في try/catch مستقل والملخّص
   * لكل مهمة ok/error عند الختم (الجسم الرئيسي حقل القيمة الحية
   * بلا خرق العقد القديم) وtaskStatus إضافية تحمل الحالة.
   * نبضة السوق بعد نبضة التوصيل (الموجة 5) وجسر الدفع (أمر 5.2) داخلها. */
  const taskStatus: Record<string, "ok" | "error"> = {};
  const delivery = await runScheduledTask("delivery", () => runDeliveryScheduledTick(ctx.env.DB, nowMs()));
  taskStatus.delivery = delivery.ok ? "ok" : "error";
  const summary = delivery.ok ? delivery.value : { error: delivery.error };
  /* الموجة 5: نبضة حداثة السوق بعد نبضة التوصيل — العقد القديم (summary
   * = ملخص التوصيل) محفوظ حرفياً، وملخص السوق أخٌ جديد بجواره.
   * أمر ما قبل الإطلاق 5.2 (SYS-02 — جسر السوق): بعد كل إدراج إشعار حداثة
   * فعلي، محاولة دفع أفضل-جهد للمستلم — فشلها لا يفشل النبضة أبدًا
   * (allSettled والنتيجة تُهمل)؛ دفعة واحدة لكل هوية في النبضة (لا إزعاج
   * بلا داعٍ) وحمولتها من نصوص الكتالوج الحالي بلا بيانات مستلم/مبالغ. */
  const freshnessNotices: FreshnessNotice[] = [];
  const market = await runScheduledTask("market-freshness", async () => {
    const fresh = await processMarketFreshness(ctx.env.DB, nowMs(), notice => {
      freshnessNotices.push(notice);
    });
    const pushedIdentities = new Set<string>();
    await Promise.allSettled(
      freshnessNotices
        .filter(notice => {
          if (pushedIdentities.has(notice.identityId)) return false;
          pushedIdentities.add(notice.identityId);
          return true;
        })
        .map(notice =>
          /* د5 (أمر 27/12/2026): إشعارات حداثة السوق — تفضيل النوع عند الإرسال. */
          attemptWebPush(
            ctx.env.DB,
            ctx.env,
            notice.identityId,
            freshnessPushPayloadOf(notice),
            {},
            "market",
          ).catch(() => undefined),
        ),
    );
    return fresh;
  });
  taskStatus["market-freshness"] = market.ok ? "ok" : "error";
  const marketFreshness = market.ok ? market.value : { error: market.error };
  /* أمر ما قبل الإطلاق 2.2 (SYS-66): تنظيف وسائط الإعلانات المحذوفة بعد
   * 30 يومًا بلا أي مرجع آخر — دفعة محدودة كل نبضة، لا معاملات طويلة. */
  const listingMedia = await runScheduledTask("listing-media-sweep", () =>
    sweepDeletedListingMedia(ctx.env, ctx.env.DB, nowMs()),
  );
  taskStatus["listing-media-sweep"] = listingMedia.ok ? "ok" : "error";
  const mediaSweep = listingMedia.ok ? listingMedia.value : { error: listingMedia.error };
  /* أمر ما قبل الإطلاق 4.4 (SYS-78): تنظيف وسائط الحساب المحذوف غير
   * المشتركة بعد 30 يومًا من deleted_at — دفعة محدودة كل نبضة. */
  const accountMedia = await runScheduledTask("account-media-sweep", () =>
    sweepDeletedAccountMedia(ctx.env, ctx.env.DB, nowMs()),
  );
  taskStatus["account-media-sweep"] = accountMedia.ok ? "ok" : "error";
  const accountMediaSweep = accountMedia.ok ? accountMedia.value : { error: accountMedia.error };
  /* أمر ما قبل الإطلاق 4.6 (SYS-81): الجلسات المنتهية/الملغاة بعد 90
   * يومًا تغادر — دفعة محدودة كل نبضة. */
  const sessionClean = await runScheduledTask("session-sweep", () => sweepDeadSessions(ctx.env.DB, nowMs()));
  taskStatus["session-sweep"] = sessionClean.ok ? "ok" : "error";
  const sessionSweep = sessionClean.ok ? sessionClean.value : { error: sessionClean.error };
  /* أمر دفعة السيرفر 30/12/2026 (س6 — SYS-65): سجلات السوق بعد 90 يوماً
   * تغادر — دفعة محدودة كل نبضة، وفشلها لا يوقف غيرها (runScheduledTask
   * يعزلها كسائر المهام). */
  /* تصحيح ت3 (31/12/2026): نافذة عدّ المشاهدات تُقرأ من قارئ إعدادات السوق
   * نفسه — وإن فشلت القراءة حُفظ جدولا المشاهدات هذه الدورة ونُظّف الباقي. */
  const marketLogs = await runScheduledTask("market-log-sweep", () =>
    sweepMarketLogsWithSettings(ctx.env.DB, nowMs()),
  );
  taskStatus["market-log-sweep"] = marketLogs.ok ? "ok" : "error";
  const marketLogSweepSummary = marketLogs.ok ? marketLogs.value : { error: marketLogs.error };
  /* أمر «اسأل مايكرو» — خادم المساعد الذكي (31/12/2026، ذ3 وذ7): تنظيف
   * حجوزات الطلبات الميتة، واستبقاء سجل الطلبات والعدّاد اليومي 90 يوماً،
   * وأسئلة التحسين 90 يوماً بعد معالجتها (القسم 3 من 5-DATABASE.md). كل
   * جدول غائب قبل ترحيل 0060 يُتخطى بلا فشل. */
  const askSweep = await runScheduledTask("ask-sweep", async () => {
    const now = nowMs();
    return {
      staleReservations: await sweepStaleAskReservations(ctx.env.DB, now),
      ...(await sweepAskRetention(ctx.env.DB, now)),
    };
  });
  taskStatus["ask-sweep"] = askSweep.ok ? "ok" : "error";
  const askSweepSummary = askSweep.ok ? askSweep.value : { error: askSweep.error };
  /* أمر النسخ الليلي المشفّر (WS-279 — الأمر الثاني بند 3، 2/1/2027): العامل
   * يقرأ حالة النسخ ويرسل تحذير الـ26 ساعة فقط؛ النسخ نفسه بأمر Node خارج
   * العامل. قبل أول نسخة جيدة مسجّلة ينجح التشغيل قائلاً not_configured. */
  const nightlyBackup = await runScheduledTask("nightly-backup", () =>
    runBackupWatch(ctx.env.DB, nowMs()),
  );
  taskStatus["nightly-backup"] = nightlyBackup.ok ? "ok" : "error";
  const nightlyBackupSummary = nightlyBackup.ok
    ? nightlyBackup.value
    : { status: "failed", error: nightlyBackup.error };
  return jsonResponse({
    ok: true,
    taskStatus,
    summary,
    marketFreshness,
    mediaSweep,
    accountMediaSweep,
    sessionSweep,
    marketLogSweep: marketLogSweepSummary,
    nightlyBackup: nightlyBackupSummary,
    askSweep: askSweepSummary,
  });
}
