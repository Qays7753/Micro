/** @vitest-environment jsdom */
/** أمر ما قبل الإطلاق 6.4 (SYS-51): مدخل لوحة الإدارة في شاشة الحساب —
 * للمدير حصراً بعد تحميل الجلسة؛ التحميل والفشل والزائر وغير المدير لا
 * يرونه إطلاقًا (لا وميض أثناء التحميل). */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import { ProfileSections } from "@/pages/Profile";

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
    isAdmin: undefined as boolean | undefined,
    identity: { email: "admin@example.test", displayName: "المدير" } as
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
  fetchSecurityLog: vi.fn(),
  signOutAllDevices: vi.fn(),
  registerPushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  cancelSupplierDraft: vi.fn(),
  cancelDriverDraft: vi.fn(),
  removeSupplierRole: vi.fn(),
  removeDriverRole: vi.fn(),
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
    preferences: {
      readLastVerifiedExport: vi.fn().mockResolvedValue({ ok: true, exportedAt: null }),
    },
    dataVersion: 1,
    notifyDataChanged: vi.fn(),
  };
}

function setSession(kind: "admin" | "nonAdmin" | "guest" | "loading" | "failed") {
  sessionMocks.loading = kind === "loading";
  sessionMocks.failed = kind === "failed";
  sessionMocks.session = {
    authenticated: kind !== "guest",
    isAdmin: kind === "admin" ? true : undefined,
    identity:
      kind === "guest"
        ? undefined
        : { email: "admin@example.test", displayName: kind === "admin" ? "المدير" : "المستخدم" },
    workspaces: [],
    vendor: null,
    driver: null,
  };
}

beforeEach(() => {
  wouterMocks.navigate.mockReset();
  mockedUsePrototypeServices.mockReturnValue(
    mockServices() as unknown as ReturnType<typeof usePrototypeServices>,
  );
  sessionMocks.refresh.mockReset();
  serviceMocks.fetchManageOnlineState.mockReset().mockResolvedValue({ configured: true, workspaces: [] });
  serviceMocks.fetchDeviceSessions
    .mockReset()
    .mockResolvedValue([{ id: "s1", createdAt: 1, expiresAt: 2, current: true }]);
  serviceMocks.fetchSecurityLog.mockReset().mockResolvedValue([]);
  serviceMocks.signOutAllDevices.mockReset();
  serviceMocks.registerPushSubscription.mockReset();
  serviceMocks.removePushSubscription.mockReset();
  serviceMocks.cancelSupplierDraft.mockReset();
  serviceMocks.cancelDriverDraft.mockReset();
  serviceMocks.removeSupplierRole.mockReset();
  serviceMocks.removeDriverRole.mockReset();
});

afterEach(() => {
  cleanup();
});

function renderProfile() {
  return render(
    <UnsavedChangesProvider navigate={() => undefined}>
      <ProfileSections />
    </UnsavedChangesProvider>,
  );
}

describe("أمر ما قبل الإطلاق 6.4 — مدخل لوحة الإدارة في الحساب (SYS-51)", () => {
  it("المدير بعد تحميل الجلسة يرى المدخل وينقل إلى /admin برجوع إلى الحساب", async () => {
    setSession("admin");
    renderProfile();
    /* انتظار جاهزية الصفحة (خدمات الملف تحلًّ أولاً) ثم المدخل. */
    const entry = await screen.findByTestId("profile-admin-entry");
    expect(entry.textContent).toBe("لوحة الإدارة");
    fireEvent.click(entry);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/admin?returnTo=%2Fprofile");
  });

  it("أثناء التحميل أو الفشل أو الزائر أو غير المدير: لا مدخل إطلاقًا (لا وميض)", async () => {
    for (const kind of ["loading", "failed", "guest", "nonAdmin"] as const) {
      setSession(kind);
      const { unmount } = renderProfile();
      /* انتظار جاهزية الصفحة أولاً حتى لا يكون الغياب مجرد عدم اكتمال الرسم. */
      await screen.findByText("حساب Micro");
      expect(screen.queryByTestId("profile-admin-entry")).toBeNull();
      unmount();
    }
    /* وعودته إثر التحميل: المدير يراه بعدها. */
    setSession("admin");
    renderProfile();
    expect(await screen.findByTestId("profile-admin-entry")).toBeTruthy();
  });
});
