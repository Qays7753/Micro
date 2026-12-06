/**
 * اختبار مهايئ طابور انقطاء خطوات السائق الأربع (G-07 — ديليفري v2
 * الجزء 3ج): الحفظ والقراءة وتصفية الشكل المعطوب والكعب عند غياب
 * التخزين. المهايئ هو المدخل الإنتاجي المسجل الثاني لتخزين المتصفح
 * (سجل الكيانات الدائمة: micro.delivery.outbox.v1).
 */
import { describe, expect, it } from "vitest";
import { browserOfflineOutboxStorage, OUTBOX_STORAGE_KEY, type OutboxEntry } from "./offlineOutboxStorage";

function memoryStorage(): {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    getItem: key => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, value);
    },
    store,
  };
}

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: "outbox-1",
  bookingId: "bkg-1",
  sheet: "pickup",
  pressedAt: 1_000,
  payload: {},
  ...over,
});

describe("offlineOutboxStorage (G-07 — ديليفري v2 3ج)", () => {
  it("يحفظ ويقرأ الإدخالات تحت المفتاح المسجل micro.delivery.outbox.v1", () => {
    const memory = memoryStorage();
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", { value: memory, configurable: true });
    try {
      const adapter = browserOfflineOutboxStorage();
      expect(adapter.read()).toEqual([]);
      adapter.write([
        entry(),
        entry({ id: "outbox-2", sheet: "deliver", payload: { receivedMinor: "25000" } }),
      ]);
      expect(adapter.read()).toHaveLength(2);
      expect(adapter.read()[1].payload.receivedMinor).toBe("25000");
      expect(memory.store.get(OUTBOX_STORAGE_KEY)).toContain("bkg-1");
    } finally {
      Object.defineProperty(globalThis, "localStorage", { value: original, configurable: true });
    }
  });

  it("يتجاهل الشكل المعطوب والمصفوفات غير الصحيحة — قراءة صادقة لا رمي", () => {
    const memory = memoryStorage();
    memory.setItem(OUTBOX_STORAGE_KEY, JSON.stringify([{ id: "x" }, null, "junk", 5]));
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", { value: memory, configurable: true });
    try {
      expect(browserOfflineOutboxStorage().read()).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, "localStorage", { value: original, configurable: true });
    }
  });

  it("بلا تخزين متصفح: كعب يرمي عند القراءة والكتابة (الخطوة تفشل صادقة)", () => {
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      value: undefined,
      configurable: true,
    });
    try {
      const adapter = browserOfflineOutboxStorage();
      expect(() => adapter.read()).toThrow("offline outbox storage unavailable");
      expect(() => adapter.write([])).toThrow("offline outbox storage unavailable");
    } finally {
      Object.defineProperty(globalThis, "localStorage", { value: original, configurable: true });
    }
  });
});
