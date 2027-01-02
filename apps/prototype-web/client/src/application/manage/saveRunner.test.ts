/** @vitest-environment jsdom */
/**
 * أمر أساس القالب 2/1/2027 — البند 2: حقيقة الشبكة عند الحفظ.
 *
 * القبول (نص الأمر): اختبارات لقطع قبل الإرسال، وقطع بعد حفظ الخادم، ومهلة،
 * وضغط مزدوج. والقاعدة: «لم يُحفظ» لا يظهر إلا حيث هو مؤكد، والإعادة لا
 * تحفظ مرتين (الفحص يرسل الطلب نفسه بالرقم نفسه).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network";
import { manageErrorText } from "@/application/manage/presentation";
import { SaveRunner } from "./saveRunner";

function setOnline(value: boolean): void {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => value });
}

beforeEach(() => {
  setOnline(true);
});

afterEach(() => {
  vi.useRealTimers();
});

function sender(
  status: "ok" | "cut" | "refuse" | "server-error" | "hang" | "in-progress",
): () => Promise<unknown> {
  return () => {
    if (status === "cut") return Promise.reject(new TypeError("Failed to fetch"));
    if (status === "refuse")
      return Promise.reject(
        new ApiError(400, { code: "e-amount", message: "x", details: { code: "E-AMOUNT" } }),
      );
    if (status === "server-error")
      return Promise.reject(new ApiError(503, { code: "unavailable", message: "x" }));
    if (status === "in-progress") {
      return Promise.reject(
        new ApiError(409, {
          code: "conflict",
          message: "x",
          details: { code: "idempotency_key_in_progress" },
        }),
      );
    }
    if (status === "hang") return new Promise(() => undefined);
    return Promise.resolve({ outcome: "applied", result: { operationId: "op-1" } });
  };
}

describe("أمر أساس القالب — البند 2: حقيقة الشبكة", () => {
  it("قطع قبل الإرسال: الجهاز بلا اتصال فلا يُرسل شيء ويقال «لم يُرسل»", async () => {
    setOnline(false);
    const send = vi.fn(sender("ok"));
    const outcome = await new SaveRunner().run(send);
    expect(outcome).toEqual({ phase: "not-sent" });
    expect(send).not.toHaveBeenCalled();
  });

  it("قطع بعد حفظ الخادم: يُفحص بالطلب نفسه فيعاد الجواب المخزون، ولا يُحفظ مرتين", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        outcome: "replay",
        result: { operationId: "op-1" },
      });
    const outcome = await new SaveRunner().run(send);
    expect(outcome).toEqual({
      phase: "saved",
      result: { outcome: "replay", result: { operationId: "op-1" } },
    });
    /* الإرسالتان بالدالة نفسها: الرقم نفسه والجسم نفسه حرفياً. */
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("انقطاع لم يصل فيه الطلب: الفحص بالرقم نفسه يحفظ مرة واحدة (applied)", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        outcome: "applied",
        result: { operationId: "op-1" },
      });
    const outcome = await new SaveRunner().run(send);
    expect(outcome).toEqual({
      phase: "saved",
      result: { outcome: "applied", result: { operationId: "op-1" } },
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("مهلة بلا جواب: النتيجة مجهولة ثم الفحص يعرفها", async () => {
    vi.useFakeTimers();
    const send = vi
      .fn()
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({
        outcome: "replay",
        result: { operationId: "op-1" },
      });
    const runner = new SaveRunner();
    const running = runner.run(send, 1_000);
    await vi.advanceTimersByTimeAsync(1_001);
    const outcome = await running;
    expect(outcome).toEqual({
      phase: "saved",
      result: { outcome: "replay", result: { operationId: "op-1" } },
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("ضغط مزدوج: إرسال واحد ونتيجة واحدة للضغطةين", async () => {
    const send = vi.fn(sender("ok"));
    const runner = new SaveRunner();
    const [first, second] = await Promise.all([runner.run(send), runner.run(send)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(first.phase).toBe("saved");
  });

  it("الفحص تعذّر: «لم يُعرف بعد» والطلب معلَّق، و«تحقّق الآن» يعيد الجسم نفسه", async () => {
    /* الإرسال ثم الفحص التلقائي يقطعان؛ ثم «تحقّق الآن» يُقطع مرة وينجح بعدها. */
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ outcome: "replay", result: { operationId: "op-1" } });
    const runner = new SaveRunner();
    expect(await runner.run(send)).toEqual({ phase: "unconfirmed" });
    expect(runner.hasPending()).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    /* بلا اتصال: «تحقّق الآن» لا يرسل ويبقى الطلب معلَّقاً. */
    setOnline(false);
    expect(await runner.check()).toEqual({ phase: "unconfirmed" });
    expect(send).toHaveBeenCalledTimes(2);
    setOnline(true);
    /* «تحقّق الآن»: يُقطع مرة ثم ينجح فحصه التلقائي — بالدالة نفسها (لا جسم جديد). */
    expect(await runner.check()).toEqual({
      phase: "saved",
      result: { outcome: "replay", result: { operationId: "op-1" } },
    });
    expect(runner.hasPending()).toBe(false);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("رفض موصوف من الخادم: رفض مؤكد لا يحتاج فحصاً، ولا يبقى طلب معلَّق", async () => {
    const send = vi.fn(sender("refuse"));
    const runner = new SaveRunner();
    const outcome = await runner.run(send);
    expect(outcome.phase).toBe("refused");
    expect(runner.hasPending()).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("خطأ خادم (5xx): مجهول لا رفض — يُفحص", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(503, { code: "unavailable", message: "x" }))
      .mockResolvedValueOnce({
        outcome: "replay",
        result: { operationId: "op-1" },
      });
    const outcome = await new SaveRunner().run(send);
    expect(outcome.phase).toBe("saved");
    expect(send).toHaveBeenCalledTimes(2);
  });

  /* أمر البيع والطلبات 2/1/2027 — البند 1: الصيانة رفض مؤكد. */
  it("الصيانة (503 maintenance_mode): رفض مؤكد لم يُحفظ فيه شيء، بلا فحص، والطلب غير معلَّق", async () => {
    const send = vi.fn().mockRejectedValue(
      new ApiError(503, {
        code: "maintenance_mode",
        message: "نحن في صيانة حتى الساعة 11.",
        details: { code: "maintenance_mode", message: "نحن في صيانة حتى الساعة 11." },
      }),
    );
    const runner = new SaveRunner();
    const outcome = await runner.run(send);
    expect(outcome.phase).toBe("refused");
    /* نص الخادم نفسه هو ما يُعرض، لا نص «لم نتأكد بعد». */
    expect(manageErrorText(outcome.error)).toBe("نحن في صيانة حتى الساعة 11.");
    expect(runner.hasPending()).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("كل 5xx آخر يبقى مجهولاً ويُفحص بالطلب نفسه (500)", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(500, { code: "internal", message: "x" }))
      .mockResolvedValueOnce({
        outcome: "replay",
        result: { operationId: "op-1" },
      });
    const outcome = await new SaveRunner().run(send);
    expect(outcome.phase).toBe("saved");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("«مفتاح التكرار قيد التنفيذ»: النتيجة مجهولة بعد، لا رفض", async () => {
    const send = vi.fn(sender("in-progress"));
    const runner = new SaveRunner();
    expect(await runner.run(send)).toEqual({ phase: "unconfirmed" });
    expect(runner.hasPending()).toBe(true);
  });

  it("لا فحص بلا طلب معلَّق: «تحقّق الآن» لا يرسل شيئاً", async () => {
    const runner = new SaveRunner();
    expect(await runner.check()).toEqual({ phase: "not-sent" });
  });
});
