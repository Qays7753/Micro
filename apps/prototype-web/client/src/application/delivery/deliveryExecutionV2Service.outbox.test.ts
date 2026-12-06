/**
 * اختبار طابور انقطاء خطوات السائق الأربع في خدمة التنفيذ (G-07 — ديليفري
 * v2 الجزء 3ج): الخطوة تُحفظ بوقت الضغط عند انقطاع الشبكة وتُرسل وحدها
 * عند عودة الاتصال بوقتها الأصلي (occurredAt = وقت الضغط لا وقت الإرسال)،
 * والرفض الخادمي (4xx — مثلاً أُلغي الحجز في الأثناء) يُزيل الإدخال ويعيد
 * سببه للعرض الصادق، وفشل الشبكة المستمر يُبقيه في الطابور.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  flushOutbox,
  queueDriverSheet,
  readOutbox,
  setOfflineOutboxStorage,
} from "./deliveryExecutionV2Service";
import type { OfflineOutboxStorage, OutboxEntry } from "@/storage/delivery/offlineOutboxStorage";

let entries: OutboxEntry[] = [];

const memoryOutbox: OfflineOutboxStorage = {
  read: () => entries,
  write: (next: OutboxEntry[]) => {
    entries = [...next];
  },
};

/** رد شبكة: 200 بمحمل JSON أو رفض fetch (انقطاع) أو 4xx بمحمل خطأ. */
function stubFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return vi.stubGlobal("fetch", vi.fn(handler));
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  entries = [];
  setOfflineOutboxStorage(memoryOutbox);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("طابور انقطاء G-07 — خدمة التنفيذ 3ج", () => {
  it("الشبكة مقطوعة: تُحفظ الخطوة بوقت الضغط وترجع queued، ثم تُرسل وحدها بوقتها الأصلي عند عودة الاتصال", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    const before = Date.now();
    const outcome = await queueDriverSheet("bkg-1", "pickup");
    expect(outcome.queued).toBe(true);
    expect(outcome.sent).toBe(false);
    expect(readOutbox()).toHaveLength(1);
    expect(readOutbox()[0].bookingId).toBe("bkg-1");
    expect(readOutbox()[0].pressedAt).toBeGreaterThanOrEqual(before);

    // عودة الاتصال: الإرسال وحده بوقته الأصلي — occurredAt = وقت الضغط.
    const pressedAt = readOutbox()[0].pressedAt;
    let seenBody: Record<string, unknown> | null = null;
    stubFetch((_input, init) => {
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Promise.resolve(jsonResponse({ duplicate: false }));
    });
    const flush = await flushOutbox();
    expect(flush.sent).toHaveLength(1);
    expect(flush.rejected).toHaveLength(0);
    expect(readOutbox()).toHaveLength(0);
    expect((seenBody as Record<string, unknown> | null)?.occurredAt).toBe(pressedAt);
  });

  it("الرفض الخادمي (أُلغي الحجز في الأثناء): الإدخال يُزال ويعود سببه — ولا إرسال ثانٍ", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    await queueDriverSheet("bkg-2", "deliver", { receivedMinor: "25000" });
    expect(readOutbox()).toHaveLength(1);
    stubFetch(() =>
      Promise.resolve(
        jsonResponse({ error: { code: "wrong_status", message: "الحجز ملغى" } }, 409),
      ),
    );
    const flush = await flushOutbox();
    expect(flush.sent).toHaveLength(0);
    expect(flush.rejected).toHaveLength(1);
    expect(flush.rejected[0].reason).toContain("ملغى");
    expect(readOutbox()).toHaveLength(0);
  });

  it("فشل الشبكة يستمر بعد التفريغ: الإدخال يبقى في الطابور", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    await queueDriverSheet("bkg-3", "fail", { reasonKey: "customer_did_not_answer" });
    const flush = await flushOutbox();
    expect(flush.sent).toHaveLength(0);
    expect(flush.rejected).toHaveLength(0);
    expect(readOutbox()).toHaveLength(1);
  });

  it("الإرسال الفوري الناجح لا يلمس الطابور أصلًا", async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ duplicate: false, netMinor: "18000" })));
    const outcome = await queueDriverSheet("bkg-4", "deliver", { receivedMinor: "25000" });
    expect(outcome.sent).toBe(true);
    expect(outcome.queued).toBe(false);
    expect(outcome.netMinor).toBe("18000");
    expect(readOutbox()).toHaveLength(0);
  });
});
