/**
 * المهمة 3 (10/12/2026) — العامل المجدول المنفصل (apps/prototype-web/
 * scheduled-worker): يرسل النبضة إلى باب الإنتاج بالرأس الصحيح، ولا يرسل
 * شيئًا بلا مِسرّ، ولا يضع المِسرّ في أي رسالة خطأ.
 */
import { describe, expect, it } from "vitest";
import { runScheduledTick, SCHEDULED_RUN_PATH } from "../../scheduled-worker/src/index.ts";

const TOKEN = "unit-test-worker-token-not-a-real-secret";
const TARGET = "https://production.example.test";

interface Captured {
  url: string;
  method: string | undefined;
  headers: Headers;
}

function fakeFetch(status = 204): { fetch: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({
      url: String(input),
      method: init?.method,
      headers: new Headers(init?.headers),
    });
    return new Response(null, { status });
  }) as typeof fetch;
  return { fetch: impl, calls };
}

describe("المهمة 3 — العامل المجدول المنفصل", () => {
  it("يرسل النبضة إلى المسار الداخلي بالرأسين الصحيحين ولا شيء غير ذلك", async () => {
    const { fetch, calls } = fakeFetch(204);
    const result = await runScheduledTick(
      { SCHEDULED_RUN_TOKEN: TOKEN, SCHEDULED_TARGET_URL: TARGET },
      fetch,
    );
    expect(result).toEqual({ ok: true, status: 204, reason: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${TARGET}${SCHEDULED_RUN_PATH}`);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.headers.get("x-micro-api")).toBe("1");
    expect(calls[0]?.headers.get("x-scheduled-token")).toBe(TOKEN);
  });

  it("لا يرسل شيئًا حين لا يكون المِسرّ مضبوطًا (فشل مغلق بلا شبكة)", async () => {
    const { fetch, calls } = fakeFetch(204);
    const result = await runScheduledTick({ SCHEDULED_TARGET_URL: TARGET }, fetch);
    expect(result).toEqual({ ok: false, status: null, reason: "not_configured" });
    expect(calls).toHaveLength(0);
  });

  it("حالة HTTP غير الناجحة تُبلَّغ بالسبب والحالة فقط — بلا أي جزء من المِسرّ", async () => {
    const { fetch } = fakeFetch(403);
    const result = await runScheduledTick(
      { SCHEDULED_RUN_TOKEN: TOKEN, SCHEDULED_TARGET_URL: TARGET },
      fetch,
    );
    expect(result).toEqual({ ok: false, status: 403, reason: "http_error" });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });
});
