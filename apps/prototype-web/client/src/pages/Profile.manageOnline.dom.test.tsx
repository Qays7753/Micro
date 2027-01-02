/** @vitest-environment jsdom */
/**
 * EX-D23 (M3): قسم «ربط Manage المتصل» داخل ملف الحساب — كل حالات الصدق:
 * غير مهيأة، القدرة معطلة، غير مربوط (نموذج الربط المزدوج)، بانتظار التأكيد،
 * مربوط (مع وضع العمل المحروس)، وفشل صادق بلا نجاح كاذب.
 *
 * المرحلة ٦ (M6.5): سطر «حالة بيانات الخادم» غادر مع مخزن manage_record
 * وقراءة العائلات — القسم يعرض الربط ووضع العمل فقط.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import { ProfileSections } from "@/pages/Profile";
import type { ManageLinkStartResult, ManageOnlineState } from "@/application/network";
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
    identity: { email: "owner@example.test", displayName: "المالك" } as
      { email: string; displayName: string } | undefined,
    /* W1: المشروع الواحد الصريح موجود — لا بطاقة إنشاء، والسياق متاح. */
    workspaces: [
      {
        id: "ws_dom_test",
        displayName: "مشروع الاختبار",
        role: "owner",
        capabilities: { market: true, delivery: true },
      },
    ] as
      | {
          id: string;
          displayName: string;
          role: string;
          capabilities: { market: boolean; delivery: boolean };
        }[]
      | undefined,
  },
  loading: false,
  failed: false,
}));

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    ...sessionMocks,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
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
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);

function owner() {
  return {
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
  };
}

function mockServices() {
  return {
    ownerProfile: { ensureLocal: vi.fn().mockResolvedValue(owner()), read: vi.fn(), save: vi.fn() },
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

function stateOfWorkspaces(workspaces: ManageOnlineState["workspaces"]): ManageOnlineState {
  return { configured: true, workspaces };
}

beforeEach(() => {
  mockedUsePrototypeServices.mockReturnValue(
    mockServices() as unknown as ReturnType<typeof usePrototypeServices>,
  );
  sessionMocks.loading = false;
  sessionMocks.failed = false;
  sessionMocks.session = {
    authenticated: true,
    identity: { email: "owner@example.test", displayName: "المالك" },
    workspaces: [
      {
        id: "ws_dom_test",
        displayName: "مشروع الاختبار",
        role: "owner",
        capabilities: { market: true, delivery: true },
      },
    ],
  };
  serviceMocks.fetchManageOnlineState.mockReset();
  serviceMocks.fetchSecurityLog.mockReset().mockResolvedValue([]);
  serviceMocks.fetchDeviceSessions.mockReset();
  serviceMocks.signOutAllDevices.mockReset();
  serviceMocks.fetchDeviceSessions.mockResolvedValue([
    { id: "s1", createdAt: Date.now(), expiresAt: Date.now() + 1000, current: true },
  ]);
  serviceMocks.startManageLink.mockReset();
  serviceMocks.confirmManageLink.mockReset();
  serviceMocks.unlinkManage.mockReset();
});

afterEach(() => {
  cleanup();
});

function renderProfile() {
  return render(
    <UnsavedChangesProvider navigate={wouterMocks.navigate}>
      <ProfileSections />
    </UnsavedChangesProvider>,
  );
}

describe("Profile manage-online section (M3): truthful states", () => {
  it("shows the capability-disabled state honestly when no workspace has manage enabled", async () => {
    serviceMocks.fetchManageOnlineState.mockResolvedValue(
      stateOfWorkspaces([
        { id: "ws-1", displayName: "مساحة", role: "owner", manageEnabled: false, linkStatus: "none" },
      ]),
    );
    renderProfile();
    expect(await screen.findByTestId("manage-capability-disabled")).toBeDefined();
    expect(screen.queryByTestId("manage-proof-input")).toBeNull();
  });

  it("shows the not-linked link form with the local proof generator", async () => {
    serviceMocks.fetchManageOnlineState.mockResolvedValue(
      stateOfWorkspaces([
        { id: "ws-1", displayName: "مساحة", role: "owner", manageEnabled: true, linkStatus: "none" },
      ]),
    );
    renderProfile();
    const input = await screen.findByTestId("manage-proof-input");
    expect(input).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "إنشاء رمز" }));
    await waitFor(() => {
      expect((input as HTMLInputElement).value.length).toBeGreaterThanOrEqual(32);
    });
    // Start stays disabled below the minimum proof length until generated.
    expect((input as HTMLInputElement).value).toMatch(/^[0-9a-f]{64}$/);
  });

  it("completes the double-confirmation flow honestly: start → pending → confirm → linked", async () => {
    serviceMocks.fetchManageOnlineState
      .mockResolvedValueOnce(
        stateOfWorkspaces([
          { id: "ws-1", displayName: "مساحة", role: "owner", manageEnabled: true, linkStatus: "none" },
        ]),
      )
      .mockResolvedValue(
        stateOfWorkspaces([
          { id: "ws-1", displayName: "مساحة", role: "owner", manageEnabled: true, linkStatus: "linked" },
        ]),
      );
    const pending: ManageLinkStartResult = {
      pending: true,
      workspaceId: "ws-1",
      nonce: "nonce-value-123456",
      expiresAt: Date.now() + 900000,
    };
    serviceMocks.startManageLink.mockResolvedValue(pending);
    serviceMocks.confirmManageLink.mockResolvedValue({ linked: true, workspaceId: "ws-1" });
    renderProfile();
    const input = (await screen.findByTestId("manage-proof-input")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "a".repeat(40) } });
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الربط" }));
    expect(await screen.findByTestId("manage-link-pending")).toBeDefined();
    expect(serviceMocks.startManageLink).toHaveBeenCalledWith("a".repeat(40), "ws-1");
    fireEvent.click(screen.getByRole("button", { name: "أكّد الربط" }));
    await waitFor(() => {
      expect(serviceMocks.confirmManageLink).toHaveBeenCalledWith("nonce-value-123456");
    });
    expect(await screen.findByTestId("manage-linked")).toBeDefined();
    // The linked state carries the guarded working-mode line (M6.5: the
    // server-data line left with the manage_record families read).
    expect(await screen.findByTestId("manage-working-mode")).toBeDefined();
  });

  it("surfaces a start failure honestly (no false success)", async () => {
    serviceMocks.fetchManageOnlineState.mockResolvedValue(
      stateOfWorkspaces([
        { id: "ws-1", displayName: "مساحة", role: "owner", manageEnabled: true, linkStatus: "none" },
      ]),
    );
    serviceMocks.startManageLink.mockRejectedValue(
      new ApiError(403, { code: "manage_capability_disabled", message: "رسالة الخادم الصادقة" }),
    );
    renderProfile();
    const input = (await screen.findByTestId("manage-proof-input")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "a".repeat(40) } });
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الربط" }));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("رسالة الخادم الصادقة");
    // The form is back (idle), not a fake pending/linked state.
    expect(screen.getByTestId("manage-proof-input")).toBeDefined();
  });

  it("shows the state-read failure with a retry (network down is not 'not signed in')", async () => {
    serviceMocks.fetchManageOnlineState.mockRejectedValue(new Error("network"));
    renderProfile();
    expect(await screen.findByText(/تعذّر عرض حالة الربط. حاول مرة أخرى. لم تتغير بياناتك/)).toBeDefined();
    expect(screen.getByRole("button", { name: "إعادة المحاولة" })).toBeDefined();
  });

  it("does not render the section for an unauthenticated visitor", async () => {
    sessionMocks.session = { authenticated: false, identity: undefined, workspaces: undefined };
    renderProfile();
    await waitFor(() => {
      expect(screen.getByText(/حساب Micro واحد يكفي لاستخدام السوق والتوصيل/)).toBeDefined();
    });
    expect(screen.queryByTestId("manage-online-section")).toBeNull();
    expect(serviceMocks.fetchManageOnlineState).not.toHaveBeenCalled();
  });
});
