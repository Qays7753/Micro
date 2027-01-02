/** @vitest-environment jsdom */
/**
 * Post-Group 6 continuous completion (قرار ب/Q5 — G01): قسم «أدوارك» في ملف
 * الحساب — إلغاء المسودة الفوري، إزالة الدور المفعّل بتأكيد صريح، رفض
 * الحجز الجارئ بسببه الخادم، الحالة المُزالة الصادقة بلا زر عودة، ودور
 * صاحب المشروع بلا زر حذف (الحد غير معرّف — عند المالك).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { UnsavedChangesProvider } from "@/components/forms/UnsavedChangesGuard";
import { ProfileSections } from "@/pages/Profile";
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
    identity: { email: "roles@example.test", displayName: "صاحب الأدوار" } as
      { email: string; displayName: string } | undefined,
    /* M-06 (أمر 27/12/2026): المشروع الواحد في شكل الجلسة — يُدرَج في
     * نوع الـmock (كما في sessionService) وإلا رفض tsc إسناده في beforeEach. */
    project: null as { id: string; name: string; manageReady: boolean } | null | undefined,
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
    identity: { email: "roles@example.test", displayName: "صاحب الأدوار" },
    /* M-06 (أمر 27/12/2026): الجلسة تحمل المشروع الواحد — project بدل
     * الاعتماد على workspaces في الواجهة (workspaces تبقى في الشكل). */
    project: { id: "prj_roles", name: "مشروع الأدوار", manageReady: true },
    workspaces: [
      {
        id: "ws_roles",
        displayName: "مشروع الأدوار",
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

describe("Profile roles section (G01 — دورة الدور)", () => {
  it("shows the honest empty state for an account with no roles and no project", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "roles@example.test", displayName: "بلا أدوار" },
      /* M-06: بلا مشروع — project: null في شكل الجلسة الموحد. */
      project: null,
      workspaces: [],
      vendor: null,
      driver: null,
    };
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section).toBeDefined();
    expect(section.textContent).toContain("لا توجد أدوار في حسابك بعد");
  });

  it("an ACTIVE supplier removal asks for explicit confirmation, then calls the command and refreshes", async () => {
    sessionMocks.session.vendor = { status: "active", supplierProfileId: "sp1" };
    serviceMocks.removeSupplierRole.mockResolvedValue({ ok: true, removed: "supplier" });
    renderProfile();
    const removeButton = await screen.findByRole("button", { name: "إزالة دور المورد" });
    fireEvent.click(removeButton);
    const confirmBox = await screen.findByRole("alertdialog", { name: "تأكيد إزالة دور المورد" });
    expect(confirmBox.textContent).toContain("عند إزالة دور المورد، تُخفى إعلاناتك فوراً وتُنقل إلى الأرشيف");
    expect(confirmBox.textContent).toContain("دون حذف أي سجل");
    /* لا استدعاء قبل التأكيد الصريح */
    expect(serviceMocks.removeSupplierRole).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "أزل الدور" }));
    await waitFor(() => expect(serviceMocks.removeSupplierRole).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("أُزيل دور المورد — إعلاناتك مخفية ومؤرشفة.")).toBeDefined();
    expect(sessionMocks.refresh).toHaveBeenCalled();
  });

  it("a DRAFT supplier cancels immediately after the confirm (draft-only deletion)", async () => {
    sessionMocks.session.vendor = { status: "draft", supplierProfileId: "sp2" };
    serviceMocks.cancelSupplierDraft.mockResolvedValue({ ok: true, cancelled: "supplier_draft" });
    renderProfile();
    fireEvent.click(await screen.findByRole("button", { name: "إلغاء مسودة المورد" }));
    fireEvent.click(await screen.findByRole("button", { name: "ألغِ المسودة" }));
    await waitFor(() => expect(serviceMocks.cancelSupplierDraft).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("أُلغيت مسودة المورد.")).toBeDefined();
  });

  it("the ongoing-booking refusal shows the server's Arabic reason (no silent success)", async () => {
    sessionMocks.session.driver = { status: "approved" };
    serviceMocks.removeDriverRole.mockRejectedValue(
      new ApiError(409, {
        code: "conflict",
        message: "لا يمكن إزالة دور السائق الآن: لديك حجز جارٍ. أكمل الحجز أولًا.",
      }),
    );
    renderProfile();
    fireEvent.click(await screen.findByRole("button", { name: "إزالة دور السائق" }));
    fireEvent.click(await screen.findByRole("button", { name: "أزل الدور" }));
    await waitFor(() => expect(serviceMocks.removeDriverRole).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("لا يمكن إزالة دور السائق الآن: لديك حجز جارٍ. أكمل الحجز أولًا."),
    ).toBeDefined();
  });

  it("a REMOVED role keeps the honest archived note and offers the NEW-application entry (no silent revival)", async () => {
    sessionMocks.session.vendor = { status: "removed", supplierProfileId: "sp3" };
    sessionMocks.session.driver = { status: "removed" };
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section.textContent).toContain("أُزيل بطلبك");
    /* الملحق §10.1-1: إعادة الدور طلب جديد يبدأ من البداية ولا يستعيد شيئًا. */
    expect(section.textContent).toContain(
      "لا تُحذف سجلاتك عند إزالة الدور. وإن أردت استعادته لاحقاً، قدّم طلباً جديداً",
    );
    expect(section.textContent).not.toContain("ولا يُستعاد شيء تلقائيًا");
    expect(screen.queryByRole("button", { name: "إزالة دور المورد" })).toBeNull();
    expect(screen.queryByRole("button", { name: "إزالة دور السائق" })).toBeNull();
    /* مداخل إعادة التقديم الصريحة موجودة وتنقل إلى سطحي التقديم. */
    expect(screen.getByRole("button", { name: "قدّم طلب مورد جديد" })).toBeDefined();
    expect(screen.getByRole("button", { name: "قدّم طلب سائق جديد" })).toBeDefined();
  });

  it("Q5: an account without a role gets add entry points FROM My Account that navigate to the application surfaces", async () => {
    /* حساب له مشروع لكن بلا دور مورد ولا سائق — مدخلا الإضافة من «حسابي». */
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    const entryPoints = section.querySelector('[data-testid="roles-add-entry-points"]');
    expect(entryPoints).not.toBeNull();
    /* له مشروع فلا مدخل إنشاء مشروع، وله مدخلا المورد والسائق. */
    expect(screen.queryByRole("button", { name: "أنشئ مشروعك (دور صاحب المشروع)" })).toBeNull();
    const addVendor = screen.getByRole("button", { name: "أضف دور المورد" });
    const addDriver = screen.getByRole("button", { name: "أضف دور السائق" });
    expect(addVendor).toBeDefined();
    expect(addDriver).toBeDefined();
    fireEvent.click(addVendor);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/market/vendor");
    fireEvent.click(addDriver);
    /* الجزء 4ب (08/12/2026 — ملحق م.2): بوابة السائق v1 أُزيلت — إضافة
     * دور السائق يفتح معالج التقديم v2 الحي (D-02) مباشرة. */
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply");
  });

  it("Q5: an account with NO project gets the explicit project-creation entry from My Account", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "roles@example.test", displayName: "بلا مشروع" },
      /* M-06: بلا مشروع — project: null في شكل الجلسة الموحد. */
      project: null,
      workspaces: [],
      vendor: null,
      driver: null,
    };
    renderProfile();
    const createProject = await screen.findByRole("button", { name: "أنشئ مشروعك (دور صاحب المشروع)" });
    fireEvent.click(createProject);
    /* قرار المالك (2026-12-01 — إزالة شاشة /setup): إنشاء المشروع يفتح
     * البداية ("/") — بوابة الدخول ثم P-01؛ لا شاشة إعداد قديمة. */
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/");
  });

  it("the project-owner row never offers a delete button (the destructive boundary is undecided)", async () => {
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section.textContent).toContain("صاحب المشروع");
    expect(section.textContent).toContain("لا يمكن إزالة هذا الدور حالياً");
    const buttons = section.querySelectorAll("button");
    for (const button of buttons) {
      expect(button.textContent).not.toContain("حذف");
    }
  });
});

/* ─── المرحلة 1 (M-03 — أمر المالك 25/12/2026): الأدوار غير المتاحة ── */

describe("M-03: تعذّرت قراءة الدور خادمياً — «غير متاح الآن» بلا زر إضافة", () => {
  it("driver unavailable: يظهر «السائق — غير متاح الآن» ولا يظهر زر «أضف دور السائق»", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "roles@example.test", displayName: "سائق معطل جدوله" },
      workspaces: [],
      vendor: null,
      /* driver غائب (تعذّرت قراءته) وrolesUnavailable يضمه — كما يرد الخادم؛
       * الحقل غائب عمداً لا null (أمر M-03: لا تفعل) فالتحويل النوعي عبر
       * unknown — المقصود إبقاء الغياب حرفياً في المحاكاة. */
      rolesUnavailable: ["driver"],
    } as unknown as typeof sessionMocks.session;
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section.textContent).toContain("غير متاح الآن");
    expect(screen.queryByRole("button", { name: "أضف دور السائق" })).toBeNull();
    /* الحالات الأخرى غير منكرة: زر المورد يظهر (قراءته سليمة). */
    expect(screen.getByRole("button", { name: "أضف دور المورد" })).toBeTruthy();
  });

  it("vendor unavailable: زر المورد يختفي وزر السائق يبقى", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "roles@example.test", displayName: "مورد معطل جدوله" },
      workspaces: [],
      rolesUnavailable: ["vendor"],
      driver: null,
    } as unknown as typeof sessionMocks.session;
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section.textContent).toContain("غير متاح الآن");
    expect(screen.queryByRole("button", { name: "أضف دور المورد" })).toBeNull();
    expect(screen.getByRole("button", { name: "أضف دور السائق" })).toBeTruthy();
  });

  it("project read unavailable: لا «لا أدوار بعد» كاذبة ولا زر إنشاء مشروع على حالة مجهولة", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "roles@example.test", displayName: "مشروع معطل القراءة" },
      /* project غائب وvendor وdriver سليمان (null = لا دور) — M-06: تعذر
       * قراءة المشروع يوسم rolesUnavailable بـ"project" لا "workspaces". */
      vendor: null,
      driver: null,
      rolesUnavailable: ["project"],
    } as unknown as typeof sessionMocks.session;
    renderProfile();
    const section = await screen.findByTestId("account-roles");
    expect(section.textContent).toContain("غير متاح الآن");
    /* التوكيد على الصفحة كاملة — كان معطلاً (screen.textContent ليس خاصية
     * في testing-library فكان يمر فارغاً دائماً)؛ الصحيح document.body. */
    expect(document.body.textContent ?? "").not.toContain("لا توجد أدوار في حسابك بعد");
    expect(screen.queryByRole("button", { name: "أنشئ مشروعك (دور صاحب المشروع)" })).toBeNull();
  });
});
