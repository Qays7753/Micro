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
  // الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 2): نبضة حداثة السوق تُشغّل
  // بعد نبضة التوصيل مباشرة — نفس التوكن والباب بلا بنية أو سر جديد،
  // وبلا مساس بمنطق التوصيل (عزل النبضتين مسألة ترتيب لا اعتماد).
  const now = nowMs();
  const summary = await runDeliveryScheduledTick(ctx.env.DB, now);
  /* الموجة 5: نبضة حداثة السوق بعد نبضة التوصيل — العقد القديم (summary
   * = ملخص التوصيل) محفوظ حرفياً، وملخص السوق أخٌ جديد بجواره.
   * أمر ما قبل الإطلاق 5.2 (SYS-02 — جسر السوق): بعد كل إدراج إشعار حداثة
   * فعلي، محاولة دفع أفضل-جهد للمستلم — فشلها لا يفشل النبضة أبدًا
   * (allSettled والنتيجة تُهمل)؛ دفعة واحدة لكل هوية في النبضة (لا إزعاج
   * بلا داعٍ) وحمولتها من نصوص الكتالوج الحالي بلا بيانات مستلم/مبالغ. */
  const freshnessNotices: FreshnessNotice[] = [];
  const marketFreshness = await processMarketFreshness(ctx.env.DB, now, notice => {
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
        attemptWebPush(ctx.env.DB, ctx.env, notice.identityId, freshnessPushPayloadOf(notice)).catch(
          () => undefined,
        ),
      ),
  );
  /* أمر ما قبل الإطلاق 2.2 (SYS-66): تنظيف وسائط الإعلانات المحذوفة بعد
   * 30 يومًا بلا أي مرجع آخر — دفعة محدودة كل نبضة، لا معاملات طويلة. */
  const mediaSweep = await sweepDeletedListingMedia(ctx.env, ctx.env.DB, now);
  /* أمر ما قبل الإطلاق 4.4 (SYS-78): تنظيف وسائط الحساب المحذوف غير
   * المشتركة بعد 30 يومًا من deleted_at — دفعة محدودة كل نبضة. */
  const accountMediaSweep = await sweepDeletedAccountMedia(ctx.env, ctx.env.DB, now);
  /* أمر ما قبل الإطلاق 4.6 (SYS-81): الجلسات المنتهية/الملغاة بعد 90
   * يومًا تغادر — دفعة محدودة كل نبضة. */
  const sessionSweep = await sweepDeadSessions(ctx.env.DB, now);
  return jsonResponse({ ok: true, summary, marketFreshness, mediaSweep, accountMediaSweep, sessionSweep });
}
