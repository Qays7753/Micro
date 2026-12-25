/** @vitest-environment jsdom */
/**
 * EX-D23 (M6): حارس الوضع المتصل-فقط — الفتح نحو المحلي عند أي فشل (الواقع
 * الحالي)، الرفض الصادق للكتابة المالية المحلية عند تفعيل الوضع (اختبارًا
 * فقط)، ومرور كل شيء كما هو عند الإطفاء (سلوك اليوم)، مع بقاء التصدير
 * والاستبدال المحمي والقراءة غير معترضة إطلاقًا (مصدر الاسترداد باقٍ).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertLocalFinancialWriteAllowed,
  currentManageOnlineMode,
  guardLocalStoreForOnlineMode,
  ManageOnlineOnlyError,
  refreshManageOnlineMode,
  resetManageOnlineModeForTest,
  setManageOnlineModeForTest,
} from "@/app/manageOnlineGuard";
import { fetchManageMode, fetchSession, type NetworkSession } from "@/application/network";
import type { PrototypeLocalStore } from "@/storage/local/types";

vi.mock("@/application/network", () => ({
  fetchManageMode: vi.fn(),
  fetchSession: vi.fn(),
}));

const mockedFetchMode = vi.mocked(fetchManageMode);
const mockedFetchSession = vi.mocked(fetchSession);

/* المرحلة 1 (ع4): الحارس يعرف الجلسة قبل سؤال الوضع — جلسة مساحة هي شرط
 * الوصول لقراءة الوضع. الاختبارات القائمة أعلاه (فشل القراءة واللزوجة)
 * تُغذّى الآن بجلسة مساحة صالحة ليبقى موضوع اختبارها الأصلي كما هو بلا
 * تخفيف — التغيير سببه تدفق ع4 وحده. */
const linkedSession: NetworkSession = {
  authenticated: true,
  identity: { email: "owner@example.test", displayName: "مالك" },
  workspaces: [
    {
      id: "ws-1",
      displayName: "مساحة الاختبار",
      role: "owner",
      capabilities: { market: true, delivery: true },
    },
  ],
};

beforeEach(() => {
  mockedFetchSession.mockResolvedValue(linkedSession);
});

afterEach(() => {
  resetManageOnlineModeForTest();
  vi.clearAllMocks();
});

describe("manage online mode guard (M6)", () => {
  it("defaults to local — the cutover flag is structurally off until the operator acts", () => {
    expect(currentManageOnlineMode()).toBe("local");
    expect(() => assertLocalFinancialWriteAllowed()).not.toThrow();
  });

  it("fails OPEN to local on any read failure (unauthenticated/unlinked/offline/unconfigured)", async () => {
    mockedFetchMode.mockRejectedValue(new Error("network down"));
    expect(await refreshManageOnlineMode()).toBe("local");
    expect(currentManageOnlineMode()).toBe("local");
  });

  /* ─── المرحلة 1 (ع4 — أمر المالك 25/12/2026) ───────────────────── */

  it("ع4: a session with NO workspace never asks /api/manage/mode at all", async () => {
    /* القبول: مستخدم بلا مساحة يفتح الشاشات ← صفر سطر manage.read.mode
     * جديد — العميل لا يسأل أصلاً (والخادم يسكت workspace_missing أيضاً
     * كما يثبت manage.mode.test.ts). */
    mockedFetchSession.mockResolvedValue({ authenticated: true, workspaces: [] });
    expect(await refreshManageOnlineMode()).toBe("local");
    expect(mockedFetchMode).not.toHaveBeenCalled();
    expect(() => assertLocalFinancialWriteAllowed()).not.toThrow();
  });

  it("ع4: an unauthenticated session never asks the mode endpoint either", async () => {
    mockedFetchSession.mockResolvedValue({ authenticated: false });
    expect(await refreshManageOnlineMode()).toBe("local");
    expect(mockedFetchMode).not.toHaveBeenCalled();
  });

  it("ع4: failing to KNOW the session is a read failure like before — local, no probe", async () => {
    /* فشل معرفة الجلسة فشلُ قراءة كالسابق: المحلي (الفتح نحو الواقع
     * الحالي) — ولا سؤال وضع أعمى بعدها. */
    mockedFetchSession.mockRejectedValue(new Error("session down"));
    expect(await refreshManageOnlineMode()).toBe("local");
    expect(mockedFetchMode).not.toHaveBeenCalled();
  });

  it("ع4: a KNOWN online-only mode stays sticky even when the session later shows no workspace", async () => {
    /* MNG-LOCAL-02 لا يُكسر: قراءة online_only ناجحة سابقاً ثم جلسة بلا
     * مساحة (فُقدت مثلاً) لا تعيد الوضع صامتاً إلى المحلي — لا تذبذب نحو
     * السماح بالكتابة المحلية. */
    mockedFetchSession.mockResolvedValue(linkedSession);
    mockedFetchMode.mockResolvedValue({ workspaceId: "ws-1", onlineOnly: true });
    expect(await refreshManageOnlineMode()).toBe("online_only");
    mockedFetchSession.mockResolvedValue({ authenticated: true, workspaces: [] });
    expect(await refreshManageOnlineMode()).toBe("online_only");
    expect(() => assertLocalFinancialWriteAllowed()).toThrow(ManageOnlineOnlyError);
  });

  /* MNG-LOCAL-02 (Post-Group 6 W1): الوضع المعروف لزج — بعد قراءة ناجحة
   * «online_only»، فشل قراءة لاحق لا يُرجع الوضع بصمت إلى المحلي. */
  it("keeps the KNOWN online-only mode on a later read failure (no silent local fallback)", async () => {
    mockedFetchMode.mockResolvedValue({ workspaceId: "ws-1", onlineOnly: true });
    expect(await refreshManageOnlineMode()).toBe("online_only");
    mockedFetchMode.mockRejectedValue(new Error("network down"));
    expect(await refreshManageOnlineMode()).toBe("online_only");
    expect(currentManageOnlineMode()).toBe("online_only");
    expect(() => assertLocalFinancialWriteAllowed()).toThrow(ManageOnlineOnlyError);
  });

  it("keeps the KNOWN local mode on a later read failure (no flapping either)", async () => {
    mockedFetchMode.mockResolvedValue({ workspaceId: "ws-1", onlineOnly: false });
    expect(await refreshManageOnlineMode()).toBe("local");
    mockedFetchMode.mockRejectedValue(new Error("network down"));
    expect(await refreshManageOnlineMode()).toBe("local");
  });

  it("keeps local when the server reports onlineOnly=false", async () => {
    mockedFetchMode.mockResolvedValue({ workspaceId: "ws-1", onlineOnly: false });
    expect(await refreshManageOnlineMode()).toBe("local");
  });

  it("refuses local financial writes honestly when the operator has enabled online-only (MO-14)", async () => {
    mockedFetchMode.mockResolvedValue({ workspaceId: "ws-1", onlineOnly: true });
    expect(await refreshManageOnlineMode()).toBe("online_only");
    expect(() => assertLocalFinancialWriteAllowed()).toThrow(ManageOnlineOnlyError);
    try {
      assertLocalFinancialWriteAllowed();
    } catch (error) {
      expect((error as ManageOnlineOnlyError).message).toContain("متصلة فقط");
      expect((error as ManageOnlineOnlyError).message).toContain("التصدير المحلي متاح دائمًا");
    }
  });

  it("guards ONLY commit* recipes — reads, replacement, and recovery pass through untouched", () => {
    const fakeStore = {
      /* M6.1 (المرحلة ٦ — جرد الحذف): commitAssetRecord حُذف مع مجاله —
       * المثال الحي الآن حد إنشاء حساب التكلفة المحروس (S10-MR-001). */
      commitCostEstimateCreate: vi.fn(() => "committed"),
      readSnapshot: vi.fn(() => "read"),
      replaceSnapshot: vi.fn(() => "replaced"),
      saveFormDraft: vi.fn(() => "draft"),
    } as unknown as PrototypeLocalStore;
    const guarded = guardLocalStoreForOnlineMode(fakeStore);

    // Mode OFF (today): everything passes through exactly as before.
    expect((guarded.commitCostEstimateCreate as unknown as () => string)()).toBe("committed");
    expect((guarded.readSnapshot as unknown as () => string)()).toBe("read");

    // Mode ON (operator-gated, test-only): the financial commit refuses…
    setManageOnlineModeForTest("online_only");
    expect(() => (guarded.commitCostEstimateCreate as unknown as () => string)()).toThrow(
      ManageOnlineOnlyError,
    );
    // …while reads, the protected replacement (recovery), and drafts stay available.
    expect((guarded.readSnapshot as unknown as () => string)()).toBe("read");
    expect((guarded.replaceSnapshot as unknown as () => string)()).toBe("replaced");
    expect((guarded.saveFormDraft as unknown as () => string)()).toBe("draft");
  });

  /* Post-Group 6 W1 (EX-D24 / MNG-LOCAL-01 — أمر المالك bd242b3e): تعداد
   * كل وصفة كتابة مالية محروسة — كل واحدة تُرفض رفضًا صادقًا في وضع القطع،
   * وكل وصفة غير مالية (مسودة/تفضيلات/هوية/تقديرات/قراءة) تمر كما هي.
   * هذا هو اختبار التعداد الذي يتطلبه إغلاق النتيجة.
   *
   * M6.1 (المرحلة ٦ — جرد الحذف): وصفات الكتابة المالية المحلية القديمة
   * حُذفت مع مخازنها (GUARDED_LOCAL_FINANCIAL_WRITES فارغ بصدق) — المحروس
   * اليوم هو وصفات commit* الباقية على المخزن الوحيد وحدها. */
  it("MNG-LOCAL-01: enumerates EVERY guarded financial mutation — each refuses honestly under online-only", () => {
    const financialRecipes = [
      "commitProfileCreate",
      "commitProfileRename",
      "commitPreferencesUpdate",
      "commitCostEstimateCreate",
      "commitReplacementIntent",
    ];
    const passThroughRecipes = [
      "readSnapshot",
      "replaceSnapshot",
      "beginReplacementIntent",
      "abortReplacementIntent",
      "readRestoreProtection",
      "listCommandReceipts",
      "saveFormDraft",
      "clearFormDrafts",
      "savePreferences",
      "saveProfile",
      "saveOwnerProfile",
      "saveCostEstimate",
      "saveAskHistoryEntry",
      "saveLocalSecurity",
      "deleteCostEstimate",
    ];
    const fakeStore: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const recipe of [...financialRecipes, ...passThroughRecipes]) {
      fakeStore[recipe] = vi.fn(() => `ok:${recipe}`);
    }
    const guarded = guardLocalStoreForOnlineMode(fakeStore as unknown as PrototypeLocalStore);

    // Mode OFF: everything passes (today's behavior, byte-for-byte).
    for (const recipe of [...financialRecipes, ...passThroughRecipes]) {
      expect((guarded[recipe as keyof PrototypeLocalStore] as unknown as () => string)()).toBe(
        `ok:${recipe}`,
      );
    }

    // Mode ON: every FINANCIAL mutation refuses honestly (MNG-LOCAL-01: no
    // local financial write may bypass the guard when online-only is active).
    setManageOnlineModeForTest("online_only");
    for (const recipe of financialRecipes) {
      expect(() => (guarded[recipe as keyof PrototypeLocalStore] as unknown as () => string)()).toThrow(
        ManageOnlineOnlyError,
      );
    }
    // Non-financial local surfaces stay available in every mode.
    for (const recipe of passThroughRecipes) {
      expect((guarded[recipe as keyof PrototypeLocalStore] as unknown as () => string)()).toBe(
        `ok:${recipe}`,
      );
    }
  });
});
