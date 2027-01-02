/** @vitest-environment jsdom */
/**
 * سوق-34 (أمر باقي السوق 27/12/2026): مخزن الحفظ المشترك — تبديل متفائل
 * فوري، ورجوع مع رسالة عند الفشل، وسلسلة لكل إعلان تضمن أن ضغطتين
 * سريعتين تنفَّذان بالترتيب فتطابق الحالة النهائية الخادم، وترطيب من رد
 * التصفح لا يداس بضغطة جارية، وفعل الحفظ المعلَّق بعد الدخول يُستهلك مرة
 * واحدة مهما تسابقت الشاشات.
 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* محاكاة نقطة الحفظ — الطلبات بالترتيب الذي يستلمه المخزن، والفعل
 * المعلَّق قابل للضبط لكل اختبار. */
const calls: { id: string; saved: boolean }[] = [];
let nextResults: Array<{ saved: boolean } | Error> = [];
let pendingNow: { listingId: string; action: "save" } | null = null;
/* بعد نقل المخزن إلى طبقة المكوّنات (فحوص ما قبل الـPR): المحاكاة تستهدف
 * باب التطبيق الذي يستورده المخزن — لا المسارات النسبية القديمة. */
vi.mock("@/application/market", () => ({
  setSavedListingState: (id: string, saved: boolean) => {
    calls.push({ id, saved });
    const result = nextResults.shift() ?? { saved };
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  },
  readPendingAction: () => pendingNow,
  dismissPendingAction: () => {
    pendingNow = null;
  },
  writePendingAction: vi.fn(),
}));
vi.mock("@/application/market/strings", () => ({ t: (key: string) => `نص-${key}` }));

/* المخزن حالة وحدة (module-level) — نسخة نظيفة لكل اختبار بإعادة تحميل
 * الوحدة ثم استيراد ديناميكي داخل الاختبار نفسه. */
async function freshStore(authenticated = true) {
  const mod = await import("./marketSavedStore");
  const { result } = renderHook(() => mod.useSavedListings({ authenticated }));
  return { result, mod };
}

describe("سوق-34 — مخزن الحفظ المشترك", () => {
  beforeEach(() => {
    vi.resetModules();
    calls.length = 0;
    nextResults = [];
    pendingNow = null;
  });

  it("التبديل متفائل فوراً والحالة النهائية تطابق الخادم", async () => {
    const { result } = await freshStore();
    expect(result.current.isSaved("lst_1")).toBe(false);
    await act(async () => {
      result.current.toggleSave("lst_1");
    });
    expect(result.current.isSaved("lst_1")).toBe(true);
    expect(calls).toEqual([{ id: "lst_1", saved: true }]);
  });

  it("ف32: ما حفظه المستخدم بيده وأكّده الخادم يُعلن على بطاقته، والإلغاء والفشل والترطيب لا تُعلن", async () => {
    const { result, mod } = await freshStore();
    expect(result.current.isJustSaved("lst_1")).toBe(false);
    await act(async () => {
      result.current.toggleSave("lst_1");
    });
    expect(result.current.isJustSaved("lst_1")).toBe(true);
    /* إلغاء الحفظ يزيل الإعلان. */
    await act(async () => {
      result.current.toggleSave("lst_1");
    });
    expect(result.current.isJustSaved("lst_1")).toBe(false);
    /* الترطيب من الخادم (بطاقة محفوظة سابقاً) ليس فعلاً من المستخدم. */
    act(() => {
      mod.applyServerSaved("lst_2", true);
    });
    expect(result.current.isSaved("lst_2")).toBe(true);
    expect(result.current.isJustSaved("lst_2")).toBe(false);
    /* حفظ بيده فشل: لا إعلان. */
    nextResults = [new Error("network")];
    await act(async () => {
      result.current.toggleSave("lst_3");
    });
    expect(result.current.isJustSaved("lst_3")).toBe(false);
    expect(result.current.saveError).toBe("نص-mk.save.error");
  });

  it("فشل الطلب: يرجع الزر كما كان مع رسالة", async () => {
    const { result } = await freshStore();
    nextResults = [new Error("network")];
    await act(async () => {
      result.current.toggleSave("lst_1");
    });
    expect(result.current.isSaved("lst_1")).toBe(false);
    expect(result.current.saveError).toBe("نص-mk.save.error");
    act(() => {
      result.current.clearSaveError();
    });
    expect(result.current.saveError).toBeNull();
  });

  it("ضغطتان سريعتان: الطلبات بالترتيب والحالة النهائية تطابق آخر رد", async () => {
    const { result } = await freshStore();
    let resolveFirst: ((body: { saved: boolean }) => void) | null = null;
    const firstPromise = new Promise<{ saved: boolean }>(resolve => {
      resolveFirst = resolve;
    });
    nextResults = [firstPromise as unknown as { saved: boolean }, { saved: false }];
    await act(async () => {
      result.current.toggleSave("lst_1"); // → true
      result.current.toggleSave("lst_1"); // → false، تنتظر الأولى في السلسلة
    });
    /* الطلب الثاني لم يُرسل بعد — السلسلة تنتظر الأول. */
    expect(calls).toEqual([{ id: "lst_1", saved: true }]);
    await act(async () => {
      resolveFirst?.({ saved: true });
    });
    expect(calls).toEqual([
      { id: "lst_1", saved: true },
      { id: "lst_1", saved: false },
    ]);
    expect(result.current.isSaved("lst_1")).toBe(false);
  });

  it("الترطيب من رد التصفح يطبّق الحقيقة ولا يداس بضغطة جارية", async () => {
    const { result, mod } = await freshStore();
    act(() => {
      mod.hydrateSavedCards([{ id: "lst_1", saved: true }, { id: "lst_2" }]);
    });
    expect(result.current.isSaved("lst_1")).toBe(true);
    expect(result.current.isSaved("lst_2")).toBe(false);
    /* ضغطة جارية على lst_1 (إلغاء الحفظ) — الترطيب الجديد لا يلمسها. */
    nextResults = [{ saved: false }];
    act(() => {
      result.current.toggleSave("lst_1");
    });
    act(() => {
      mod.hydrateSavedCards([{ id: "lst_1", saved: true }]);
    });
    expect(result.current.isSaved("lst_1")).toBe(false);
  });

  it("فعل الحفظ المعلَّق بعد الدخول يُستهلك مرة واحدة مهما تسابقت الشاشات", async () => {
    pendingNow = { listingId: "lst_p", action: "save" };
    const { result, mod } = await freshStore(true);
    expect(result.current.isSaved("lst_p")).toBe(true); // نُفِّذ فور صعود الجلسة
    await act(async () => {
      mod.runPendingSaveOnce(); // الشاشة الثانية — الفعل مُستهلك
      mod.runPendingSaveOnce();
    });
    expect(calls).toEqual([{ id: "lst_p", saved: true }]);
  });
});
