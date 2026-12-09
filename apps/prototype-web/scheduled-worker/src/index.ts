/**
 * Micro — العامل المجدول المنفصل (المهمة 3، 10/12/2026).
 *
 * عامل Cloudflare صغير ومستقل عن عامل التطبيق: يشغّله Cron Trigger كل
 * عشر دقائق، ويستدعي باب التشغيل الداخلي في عامل الإنتاج:
 *
 *   POST {SCHEDULED_TARGET_URL}/api/internal/delivery-v2/scheduled/run
 *
 * بالمِسرّ نفسه الذي يضبطه المنسق (Manus) في Cloudflare secret storage
 * للعاملين: `SCHEDULED_RUN_TOKEN`. لا جلسة ولا مفتاح idempotency — الباب
 * نفسه idempotent، والتكرار لا يكرر أي أثر. لا يُطبع المِسرّ ولا أي جزء
 * منه في أي سجل أبدًا؛ رسائل الخطأ تحمل السبب وحالة HTTP فقط.
 */

export interface ScheduledWorkerEnv {
  /** Cloudflare secret — same value as the main worker's SCHEDULED_RUN_TOKEN. */
  SCHEDULED_RUN_TOKEN?: string;
  /** Plain var — the production worker origin (no path, no trailing slash). */
  SCHEDULED_TARGET_URL?: string;
}

export interface ScheduledRunResult {
  ok: boolean;
  status: number | null;
  reason: "not_configured" | "no_target" | "http_error" | null;
}

/** The internal endpoint path on the production worker. */
export const SCHEDULED_RUN_PATH = "/api/internal/delivery-v2/scheduled/run";

/**
 * One heartbeat: POST the internal scheduled-run endpoint with the shared
 * token. `fetchImpl` is injectable so the unit test never touches the network.
 */
export async function runScheduledTick(
  env: ScheduledWorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<ScheduledRunResult> {
  if (typeof env.SCHEDULED_RUN_TOKEN !== "string" || env.SCHEDULED_RUN_TOKEN.length === 0) {
    return { ok: false, status: null, reason: "not_configured" };
  }
  if (typeof env.SCHEDULED_TARGET_URL !== "string" || env.SCHEDULED_TARGET_URL.length === 0) {
    return { ok: false, status: null, reason: "no_target" };
  }
  const endpoint = new URL(SCHEDULED_RUN_PATH, env.SCHEDULED_TARGET_URL);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      // The API's CSRF custom header (no Origin is sent server-to-server).
      "x-micro-api": "1",
      "x-scheduled-token": env.SCHEDULED_RUN_TOKEN,
    },
  });
  if (!response.ok) {
    return { ok: false, status: response.status, reason: "http_error" };
  }
  return { ok: true, status: response.status, reason: null };
}

export default {
  async scheduled(
    _controller: unknown,
    env: ScheduledWorkerEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<void> {
    ctx.waitUntil(
      runScheduledTick(env).then(result => {
        if (result.ok) return;
        // The message carries the reason and HTTP status only — never the token.
        const status = result.status === null ? "" : ` (HTTP ${result.status})`;
        throw new Error(`micro-scheduled-worker: run failed — ${result.reason}${status}`);
      }),
    );
  },
};
