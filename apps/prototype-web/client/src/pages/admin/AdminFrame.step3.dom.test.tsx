/** @vitest-environment jsdom */
/**
 * لوحة الإدارة — الخطوة 3 (أ.3/أ.2.4/أ.7): الإطار الإداري يظهر لحساب
 * الإدارة وبلا شريط مستخدم، وقائمة الحساب فيها «اخرج»، والحساب العادي
 * يرى رسالة الرفض، والشريط الجانبي يفتح ويُغلق تحت 1024، وصفحة السجل
 * تعرض القائمة والفلاتر وفتح السطر والحالة الفارغة والفشل الصادق، وفرع
 * الموجّه يعرض /admin/audit داخل الإطار.
 *
 * تحديث الغلاف وحده في الخطوة 5 (أ.6): حقل البحث أُضيف في الشريط العلوي
 * مع وظيفته فأصبح الفحص يثبت وجوده (كان يثبت غيابه في الخطوة 3 — لا حقل
 * بلا وظيفة).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/layout/AdminShell";
import { AdminRouter } from "@/app/AdminRouter";
import AdminAuditPage from "@/pages/admin/AdminAuditPage";
import { useNetworkSession } from "@/app/useNetworkSession";

/* ─── الحزمة أ: الإطار مباشرة (جلسة مُحاكاة عند حد الخدمة) ─────────────── */

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

/* apiFetch مُحاكاة لصفحة السجل (تُقرأ من باب الشبكة). */
const networkMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    apiFetch: networkMocks.apiFetch,
  };
});

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

function sessionState(overrides: Record<string, unknown> = {}) {
  return {
    session: {
      authenticated: true,
      isAdmin: true,
      identity: { email: "admin@example.test", displayName: "قيس" },
    },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useNetworkSession>;
}

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseNetworkSession.mockReturnValue(sessionState());
  window.history.pushState({}, "", "/admin/audit");
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  window.history.pushState({}, "", "/");
});

describe("الخطوة 3 — الإطار الإداري (أ.3)", () => {
  it("يظهر لحساب الإدارة: الشريط العلوي والجانبي وبلا شريط مستخدم ولا حقل بحث", async () => {
    render(
      <AdminShell>
        <p>محتوى الشاشة</p>
      </AdminShell>,
    );
    expect(screen.getByText("Micro · الإدارة")).toBeTruthy();
    expect(screen.getByTestId("admin-sidebar")).toBeTruthy();
    expect(screen.getByTestId("admin-account-name").textContent).toBe("قيس");
    /* بنود الشريط الجانبي بترتيب أ.3 — بلا عدد بجانب «بانتظارك» بعد. */
    expect(screen.getByTestId("admin-nav-awaiting").textContent).toBe("بانتظارك");
    expect(screen.getByTestId("admin-nav-market-review").textContent).toBe("مراجعة السوق");
    expect(screen.getByTestId("admin-nav-delivery-tasks").textContent).toBe("المهام والبحث");
    expect(screen.getByTestId("admin-nav-delivery-cases").textContent).toBe("لدى الإدارة");
    expect(screen.getByTestId("admin-nav-delivery-requests").textContent).toBe("طلبات السائقين");
    expect(screen.getByTestId("admin-nav-delivery-drivers").textContent).toBe("السائقون");
    expect(screen.getByTestId("admin-nav-delivery-flags").textContent).toBe("الإشارات المتكررة");
    expect(screen.getByTestId("admin-nav-delivery-documents").textContent).toBe("الوثائق");
    expect(screen.getByTestId("admin-nav-delivery-routes").textContent).toBe("طلبات الطرق والدعوات");
    expect(screen.getByTestId("admin-nav-audit").textContent).toBe("السجل");
    expect(screen.getByTestId("admin-nav-settings").textContent).toBe("الإعدادات");
    /* لا شريط مستخدم: لا ترويسة التطبيق العامة ولا تنقله السفلي ولا عناصرها. */
    expect(document.querySelector(".micro-app-header")).toBeNull();
    expect(document.querySelector(".micro-bottom-nav")).toBeNull();
    expect(screen.queryByText("اسأل Micro")).toBeNull();
    expect(screen.queryByTestId("micro-logo-menu-button")).toBeNull();
    /* الخطوة 5 (أ.6): حقل البحث في الشريط العلوي مع وظيفته — كان مؤجلاً
     * في الخطوة 3 (لا حقل بلا وظيفة)، وأضيفته الخطوة 5 بوظيفته الكاملة. */
    expect(document.querySelector(".admin-frame-topbar input")).not.toBeNull();
    expect(screen.queryByPlaceholderText(/بحث/)).not.toBeNull();
    await waitFor(() => expect(document.title).toContain("السجل"));
  });

  /* ص11 (أمر 29/12/2026): لافتة الانقطاع الموجودة في السوق تظهر في إطار
   * الإدارة — بطاقة «أنت غير متصل الآن» نفسها بrole=status، وتزول عند
   * عودة الاتصال. */
  it("ص11: لافتة الانقطاع تظهر في إطار الإدارة وتزول عند عودة الاتصال", async () => {
    render(
      <AdminShell>
        <p>محتوى الشاشة</p>
      </AdminShell>,
    );
    expect(screen.queryByText("أنت غير متصل الآن")).toBeNull();
    fireEvent(window, new Event("offline"));
    expect(screen.getByText("أنت غير متصل الآن")).toBeTruthy();
    expect(
      screen.getByText("لا يوجد اتصال بالإنترنت. لن يُحفظ أي تسجيل جديد حتى يعود الاتصال."),
    ).toBeTruthy();
    fireEvent(window, new Event("online"));
    expect(screen.queryByText("أنت غير متصل الآن")).toBeNull();
  });

  it("قائمة الحساب فيها «اخرج» وهي تسجيل الخروج القائم", async () => {
    const signOutAndRefresh = vi.fn();
    mockedUseNetworkSession.mockReturnValue(sessionState({ signOutAndRefresh }));
    const { container } = render(
      <AdminShell>
        <p>محتوى</p>
      </AdminShell>,
    );
    expect(screen.queryByTestId("admin-account-menu")).toBeNull();
    fireEvent.click(screen.getByTestId("admin-account-button"));
    expect(screen.getByTestId("admin-account-menu")).toBeTruthy();
    fireEvent.click(screen.getByText("اخرج"));
    await waitFor(() => expect(signOutAndRefresh).toHaveBeenCalledTimes(1));
    expect(container).toBeTruthy();
  });

  it("الحساب العادي يرى رسالة الرفض وزر «ارجع إلى Micro» (أ.2.4)", () => {
    mockedUseNetworkSession.mockReturnValue(
      sessionState({ session: { authenticated: true, isAdmin: false } }),
    );
    render(
      <AdminShell>
        <p>محتوى</p>
      </AdminShell>,
    );
    expect(screen.getByTestId("admin-access-refusal")).toBeTruthy();
    expect(screen.getByText("هذا الحساب ليس حساب إدارة.")).toBeTruthy();
    expect(screen.getByTestId("admin-back-to-micro")).toBeTruthy();
    /* لا إطار إداري خلف الرفض. */
    expect(screen.queryByTestId("admin-sidebar")).toBeNull();
    expect(screen.queryByText("Micro · الإدارة")).toBeNull();
  });

  it("الشريط الجانبي يفتح ويُغلق تحت 1024 بزر القائمة وبالغطاء", () => {
    const { container } = render(
      <AdminShell>
        <p>محتوى</p>
      </AdminShell>,
    );
    const frame = container.querySelector(".admin-frame") as HTMLElement;
    expect(frame.getAttribute("data-sidebar-open")).toBe("false");
    fireEvent.click(screen.getByTestId("admin-sidebar-toggle"));
    expect(frame.getAttribute("data-sidebar-open")).toBe("true");
    expect(screen.getByTestId("admin-sidebar-backdrop")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-sidebar-backdrop"));
    expect(frame.getAttribute("data-sidebar-open")).toBe("false");
    /* الضغط على بند يغلق القائمة ويفتح شاشته. */
    fireEvent.click(screen.getByTestId("admin-sidebar-toggle"));
    fireEvent.click(screen.getByTestId("admin-nav-settings"));
    expect(frame.getAttribute("data-sidebar-open")).toBe("false");
    expect(window.location.pathname).toBe("/admin/settings");
  });
});

/* ─── الحزمة ج: صفحة السجل (أ.7) ─────────────────────────────────────── */

describe("الخطوة 3 — صفحة السجل /admin/audit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseNetworkSession.mockReturnValue(sessionState());
    window.history.pushState({}, "", "/admin/audit");
  });

  it("الحساب العادي يرى الرفض الصادق داخل صفحة السجل", () => {
    mockedUseNetworkSession.mockReturnValue(
      sessionState({ session: { authenticated: true, isAdmin: false } }),
    );
    render(<AdminAuditPage />);
    expect(screen.getByTestId("admin-audit-refused")).toBeTruthy();
    expect(networkMocks.apiFetch).not.toHaveBeenCalled();
  });

  it("القائمة: الأحدث أولاً بتسميات الأفعال الماضية، والرابط للمتوفر منه فقط", async () => {
    networkMocks.apiFetch.mockResolvedValue({
      events: [
        {
          id: 2,
          createdAt: new Date("2026-12-12T10:30:00Z").getTime(),
          actorName: "قيس",
          action: "delivery_v2_application_rejected",
          objectType: "driver_profile",
          objectId: "dp-9",
          result: "success",
          reason: "الوثائق غير واضحة",
          before: null,
          after: null,
          section: "delivery",
        },
        {
          id: 1,
          createdAt: new Date("2026-12-11T08:00:00Z").getTime(),
          actorName: "قيس",
          action: "admin_setting_update",
          objectType: "network_settings",
          objectId: "delivery_v2_testers",
          result: "success",
          reason: "ضبط قائمة المختبِرين",
          before: ["a@example.test"],
          after: ["b@example.test"],
          section: "settings",
        },
      ],
      page: 1,
      hasMore: false,
      pageSize: 50,
    });
    render(<AdminAuditPage />);
    await waitFor(() => expect(screen.getByTestId("admin-audit-list")).toBeTruthy());
    const rows = screen.getAllByTestId("admin-audit-row");
    expect(rows).toHaveLength(2);
    expect(screen.getByText("رفض تقديم سائق")).toBeTruthy();
    expect(screen.getByText("تغيير إعداد")).toBeTruthy();
    /* الموضوع ذو الشاشة اليوم يُعرض برابط، والإعداد برابطه، ولا روابط ميتة لغيره. */
    const subjectLinks = screen.getAllByTestId("admin-audit-subject-link");
    expect(subjectLinks.map(link => link.getAttribute("href"))).toEqual([
      /* الخطوة 4 (أ.13): الروابط إلى المسارات الجديدة داخل الإطار. */
      "/admin/delivery/drivers/dp-9",
      "/admin/settings",
    ]);
    /* الضغط على السطر يفتح السبب كاملاً وقيمتي قبل/بعد. */
    fireEvent.click(rows[1]);
    expect(screen.getByTestId("admin-audit-detail")).toBeTruthy();
    expect(screen.getByTestId("admin-audit-full-reason").textContent).toBe("ضبط قائمة المختبِرين");
    expect(screen.getByTestId("admin-audit-before-after").textContent).toContain("a@example.test");
    expect(screen.getByTestId("admin-audit-before-after").textContent).toContain("b@example.test");
    /* أزرار التنقل: الأول معطلة في الصفحة الأولى، والتالي معطل بلا المزيد. */
    expect((screen.getByTestId("admin-audit-prev") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("admin-audit-next") as HTMLButtonElement).disabled).toBe(true);
  });

  it("الإجراء غير المعروف يُعرض برمزه مع «إجراء إداري» — لا نص مختلق", async () => {
    networkMocks.apiFetch.mockResolvedValue({
      events: [
        {
          id: 3,
          createdAt: new Date("2026-12-12T10:30:00Z").getTime(),
          actorName: null,
          action: "some_future_action",
          objectType: "workspace",
          objectId: "w-1",
          result: "success",
          reason: null,
          before: null,
          after: null,
          section: "accounts",
        },
      ],
      page: 1,
      hasMore: true,
      pageSize: 50,
    });
    render(<AdminAuditPage />);
    await waitFor(() => expect(screen.getByText("إجراء إداري (some_future_action)")).toBeTruthy());
    expect((screen.getByTestId("admin-audit-next") as HTMLButtonElement).disabled).toBe(false);
  });

  it("الفلتر بالقسم يُرسل إلى النقطة، والفارغ الصادق عند لا نتائج", async () => {
    networkMocks.apiFetch.mockResolvedValue({ events: [], page: 1, hasMore: false, pageSize: 50 });
    render(<AdminAuditPage />);
    await waitFor(() => expect(screen.getByTestId("admin-audit-empty")).toBeTruthy());
    expect(screen.getByText("لا شيء في السجل بهذا الفلتر.")).toBeTruthy();
    expect(networkMocks.apiFetch).toHaveBeenCalledWith("/api/admin/audit?page=1");
    /* اختيار قسم السوق ثم التصفية يرسل القسم. */
    fireEvent.change(screen.getByTestId("admin-audit-section"), { target: { value: "market" } });
    fireEvent.click(screen.getByTestId("admin-audit-apply"));
    await waitFor(() =>
      expect(networkMocks.apiFetch).toHaveBeenCalledWith("/api/admin/audit?section=market&page=1"),
    );
  });

  it("فشل التحميل حالة صادقة بلا قائمة", async () => {
    networkMocks.apiFetch.mockRejectedValue(new Error("network"));
    render(<AdminAuditPage />);
    await waitFor(() => expect(screen.getByTestId("admin-audit-error")).toBeTruthy());
    expect(screen.queryByTestId("admin-audit-list")).toBeNull();
  });
});

/* ─── الحزمة د: فرع الموجّه — مسارات /admin داخل الإطار وحده ───────────── */

describe("الخطوة 3 — فرع الإدارة في الموجّه", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseNetworkSession.mockReturnValue(sessionState());
    window.history.pushState({}, "", "/admin/audit");
  });

  it("AdminRouter يعرض صفحة السجل داخل الإطار عند /admin/audit", async () => {
    networkMocks.apiFetch.mockResolvedValue({ events: [], page: 1, hasMore: false, pageSize: 50 });
    render(<AdminRouter />);
    expect(await screen.findByText("Micro · الإدارة")).toBeTruthy();
    expect(await screen.findByTestId("admin-audit-page")).toBeTruthy();
  });
});
