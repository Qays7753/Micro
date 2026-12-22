/** @vitest-environment jsdom */
/* 4ج — قبول شرط الإطلاق (خطة التنفيذ §الجزء 4ج): قسم «حذف الحساب» في ملف
 * الحساب — الكلمة المكتوبة حرفياً «حذف حسابي» تقفل الزر الهدام (لا حذف
 * بالخطأ)، والتصدير الخادمي لبيانات مانج يُنزَّل قبل الحذف (التصدير
 * أولاً)، والنداء يحمل الكلمة والهضم معاً، وبعده الجلسة تُعاد تقييمها
 * والعودة للبداية؛ ورفض الخادم الصادق (حجز جارٍ) يظهر برسالة الخادم
 * نفسها دون ملاحة ولا مسح. */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import Profile from "@/pages/Profile";
import { ApiError } from "@/application/network";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: "",
  location: "/profile",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => ({}),
}));

const sessionMocks = vi.hoisted(() => ({
  session: {
    authenticated: true as boolean,
    identity: { email: "del@example.test", displayName: "صاحب الحذف" } as
      { email: string; displayName: string } | undefined,
    workspaces: [] as
      | {
          id: string;
          displayName: string;
          role: string;
          capabilities: { market: boolean; delivery: boolean };
        }[]
      | undefined,
    vendor: null as { status: string; supplierProfileId: string } | null,
    driver: null as { status: string } | null,
  },
  loading: false,
  failed: false,
  refresh: vi.fn(),
}));

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks,
}));

const serviceMocks = vi.hoisted(() => ({
  fetchManageOnlineState: vi.fn(),
  startManageLink: vi.fn(),
  confirmManageLink: vi.fn(),
  unlinkManage: vi.fn(),
  fetchDeviceSessions: vi.fn(),
  /* أمر ما قبل الإطلاق 4.6: السجل الأمني الشخصي — يُهذَّى في هذه الاختبارات
   * حتى لا يضيف قسمٌ حقيقي فاشل (بلا خادم في jsdom) تنبيهًا/زرًا ثانيًا
   * يكسر getByRole الأحادي لأسطح أخرى في نفس الصفحة. */
  fetchSecurityLog: vi.fn(),
  signOutAllDevices: vi.fn(),
  registerPushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  cancelSupplierDraft: vi.fn(),
  cancelDriverDraft: vi.fn(),
  removeSupplierRole: vi.fn(),
  removeDriverRole: vi.fn(),
  exportAccountMange: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    ApiError: actual.ApiError,
    fetchManageOnlineState: serviceMocks.fetchManageOnlineState,
    startManageLink: serviceMocks.startManageLink,
    confirmManageLink: serviceMocks.confirmManageLink,
    unlinkManage: serviceMocks.unlinkManage,
    fetchDeviceSessions: serviceMocks.fetchDeviceSessions,
    fetchSecurityLog: serviceMocks.fetchSecurityLog,
    signOutAllDevices: serviceMocks.signOutAllDevices,
    registerPushSubscription: serviceMocks.registerPushSubscription,
    removePushSubscription: serviceMocks.removePushSubscription,
    cancelSupplierDraft: serviceMocks.cancelSupplierDraft,
    cancelDriverDraft: serviceMocks.cancelDriverDraft,
    removeSupplierRole: serviceMocks.removeSupplierRole,
    removeDriverRole: serviceMocks.removeDriverRole,
    exportAccountMange: serviceMocks.exportAccountMange,
    deleteAccount: serviceMocks.deleteAccount,
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);

function mockServices() {
  return {
    ownerProfile: {
      ensureLocal: vi.fn().mockResolvedValue({
        ok: true,
        value: {
          id: "local-owner-profile",
          provider: null,
          externalAccountId: null,
          createdAt: "2026-09-01T00:00:00.000Z",
          updatedAt: "2026-09-01T00:00:00.000Z",
          ownerId: "owner-abc123",
          displayName: null,
          email: null,
        },
      }),
      read: vi.fn(),
      save: vi.fn(),
    },
    profiles: {
      load: vi.fn().mockResolvedValue({
        ok: true,
        value: {
          id: "local-profile",
          activityName: "مشغل ليان",
          currency: "JOD",
          activityType: "custom_craft",
          createdAt: "2026-09-01T00:00:00.000Z",
          updatedAt: "2026-09-01T00:00:00.000Z",
        },
      }),
    },
    cashContinuity: {
      overview: vi.fn().mockResolvedValue({
        ok: true,
        value: { wallets: [], unknownOpeningCount: 0 },
      }),
    },
    preferences: {
      readLastVerifiedExport: vi.fn().mockResolvedValue({ ok: true, exportedAt: null }),
    },
    dataVersion: 1,
    notifyDataChanged: vi.fn(),
  };
}

const MANGE_DIGEST = "d1g3st".padEnd(64, "0");
let anchorClickSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  wouterMocks.navigate.mockReset();
  mockedUsePrototypeServices.mockReturnValue(
    mockServices() as unknown as ReturnType<typeof usePrototypeServices>,
  );
  sessionMocks.loading = false;
  sessionMocks.failed = false;
  sessionMocks.refresh.mockReset();
  sessionMocks.session = {
    authenticated: true,
    identity: { email: "del@example.test", displayName: "صاحب الحذف" },
    workspaces: [
      {
        id: "ws_del",
        displayName: "مشروع الحذف",
        role: "owner",
        capabilities: { market: true, delivery: true },
      },
    ],
    vendor: null,
    driver: null,
  };
  serviceMocks.fetchManageOnlineState.mockReset().mockResolvedValue({ configured: true, workspaces: [] });
  serviceMocks.fetchDeviceSessions
    .mockReset()
    .mockResolvedValue([{ id: "s1", createdAt: Date.now(), expiresAt: Date.now() + 1000, current: true }]);
  serviceMocks.fetchSecurityLog.mockReset().mockResolvedValue([]);
  serviceMocks.signOutAllDevices.mockReset();
  serviceMocks.cancelSupplierDraft.mockReset();
  serviceMocks.cancelDriverDraft.mockReset();
  serviceMocks.removeSupplierRole.mockReset();
  serviceMocks.removeDriverRole.mockReset();
  serviceMocks.exportAccountMange
    .mockReset()
    .mockResolvedValue({ exists: true, digest: MANGE_DIGEST, envelope: { format: "micro-manage-export" } });
  serviceMocks.deleteAccount
    .mockReset()
    .mockResolvedValue({ ok: true, deleted: {}, retained: {}, deletedAt: Date.now() });
  vi.stubGlobal(
    "URL",
    Object.assign(class MockURL extends URL {}, {
      createObjectURL: vi.fn(() => "blob:mock"),
      revokeObjectURL: vi.fn(),
    }),
  );
  anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  anchorClickSpy.mockRestore();
  vi.unstubAllGlobals();
  cleanup();
});

function renderProfile() {
  return render(
    <UnsavedChangesProvider navigate={() => undefined}>
      <Profile />
    </UnsavedChangesProvider>,
  );
}

describe("4ج — قسم حذف الحساب (Profile)", () => {
  it("الكلمة المكتوبة حرفياً تقفل الزر: لا حذف بكلمة قريبة، وبالحرفية يُنزَّل التصدير ثم النداء بالكلمة والهضم", async () => {
    renderProfile();
    const openButton = await screen.findByRole("button", { name: "احذف حسابي" });
    fireEvent.click(openButton);
    const input = await screen.findByTestId("account-delete-confirm-input");

    /* كلمة قريبة لا تكفي — الزر الهدام مقفل. */
    fireEvent.change(input, { target: { value: "حذف حساب" } });
    const destructive = screen.getByRole("button", { name: "احذف الحساب نهائياً" }) as HTMLButtonElement;
    expect(destructive.disabled).toBe(true);

    /* الحرفية تفتح الزر. */
    fireEvent.change(input, { target: { value: "حذف حسابي" } });
    expect(destructive.disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "احذف الحساب نهائياً" }));

    /* التصدير الخادمي أولاً (يُنزَّل)، ثم الحذف بالكلمة والهضم معاً. */
    await waitFor(() => expect(serviceMocks.exportAccountMange).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(serviceMocks.deleteAccount).toHaveBeenCalledTimes(1));
    expect(serviceMocks.deleteAccount).toHaveBeenCalledWith("حذف حسابي", MANGE_DIGEST);

    /* بعد النجاح: إعادة تقييم الجلسة والعودة للبداية. */
    await waitFor(() => expect(sessionMocks.refresh).toHaveBeenCalled());
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("رفض الخادم الصادق (حجز جارٍ) يظهر برسالته ولا يُمس شيء ولا يُلاح المكان", async () => {
    serviceMocks.deleteAccount.mockReset().mockRejectedValue(
      new ApiError(409, {
        code: "conflict",
        message:
          "لا يمكن حذف الحساب الآن — لديك حجز جارٍ. أكمله أو صفِّه أولًا؛ الحذف لا يلغي حجزًا تلقائيًا أبدًا.",
      }),
    );
    renderProfile();
    fireEvent.click(await screen.findByRole("button", { name: "احذف حسابي" }));
    const input = await screen.findByTestId("account-delete-confirm-input");
    fireEvent.change(input, { target: { value: "حذف حسابي" } });
    fireEvent.click(screen.getByRole("button", { name: "احذف الحساب نهائياً" }));

    await waitFor(() => expect(screen.getByText(/لديك حجز جارٍ/)).toBeTruthy());
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
    expect(sessionMocks.refresh).not.toHaveBeenCalled();
    /* صندوق التراجع باقٍ — الحذف لم يتم والمستخدم يستطيع التراجع. */
    const rollback = screen.getByRole("button", { name: "تراجع — حسابي يبقى" }) as HTMLButtonElement;
    expect(rollback.disabled).toBe(false);
  });
});
