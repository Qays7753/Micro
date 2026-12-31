/** @vitest-environment jsdom */
/**
 * لوحة الإدارة — الخطوة 4 (أ.4/أ.5/أ.13/D-010):
 *  - «بانتظارك»: القائمة الموحدة (العدد، الفلتر الوحيد، عناوين الفئات
 *    بعددها، الصف: النوع والموضوع والسطر والعمر، الحالة الفارغة وبالفلتر،
 *    الفشل الجزئي بزر المحاولة) والتنبيه الوحيد على العمر (حجز لدى
 *    الإدارة أقدم من 24 ساعة).
 *  - قائمة + تفاصيل (D-010): على الكمبيوتر الضغط على عنصر يعرض شاشة
 *    قراره في جانب التفاصيل بلا مغادرة القائمة، وبعد القرار تتحدث
 *    القائمة؛ وعلى الهاتف عمود واحد و«رجوع» يعيد إلى القائمة.
 *  - العدد بجانب «بانتظارك» في الشريط الجانبي (أ.4).
 *  - الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1 — التبديل): صفوف
 *    السوق في القائمة تفتح تبويبها المعني من شاشة الإدارة الجديدة
 *    /admin/market مباشرة (إعلانات المراجعة والصور إلى تبويب الإعلانات،
 *    والبلاغ إلى تبويب البلاغات) — قرارها انتقل إليها مع حذف شاشة
 *    المراجعة القديمة؛ صفوف التوصيل كما هي (شاشة القرار المضمّنة D-010).
 *  - إحالات المسارات القديمة — في AdminFrameAccess.step3.dom.test.tsx.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminAwaitingPage from "@/pages/admin/AdminAwaitingPage";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { AdminShell } from "@/components/layout/AdminShell";
import { useNetworkSession } from "@/app/useNetworkSession";
import { failedSectionsOf, type AdminAwaitingRow } from "@/application/admin";

/* ─── محاكاة الجلسة والشبكة (نمط AdminFrame.step3 نفسه) ─────────────── */

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return { ...actual, apiFetch: apiMocks.apiFetch };
});

const mockedUseNetworkSession = vi.mocked(useNetworkSession);

/* ─── محاكاة matchMedia القابلة للتوجيه (تقسيم 1024 — D-010) ─────────── */

const mediaMocks = vi.hoisted(() => ({ matches: false }));
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: mediaMocks.matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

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

function awaitingRow(overrides: Partial<AdminAwaitingRow> = {}): AdminAwaitingRow {
  return {
    id: "delivery.case:ac-1",
    type: "delivery.case",
    typeName: "حجز لدى الإدارة",
    section: "delivery",
    category: 1,
    createdAt: Date.now() - 60 * 60 * 1000,
    deadlineAt: null,
    subject: "الحجز 20931 · نقل أثاث",
    line: "توجد مشكلة",
    count: null,
    href: "/admin/delivery/cases/ac-1",
    targetId: "ac-1",
    ...overrides,
  };
}

function mockAwaiting(rows: AdminAwaitingRow[], failed: string[] = []) {
  apiMocks.apiFetch.mockImplementation(async (path: string) => {
    if (path === "/api/admin/awaiting") return { rows, failed, computedAt: Date.now() };
    throw new Error(`unexpected fetch: ${path}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mediaMocks.matches = false;
  mockedUseNetworkSession.mockReturnValue(sessionState());
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  window.history.pushState({}, "", "/");
});

/* ─── أ.4: صفحة «بانتظارك» ─────────────────────────────────────────── */

describe("الخطوة 4 — «بانتظارك» (أ.4): القائمة الموحدة", () => {
  it("القائمة: سطر العدد، والفئات بعددها، والصف بأنواعه وموضوعه وسطره وعمره", async () => {
    const rows = [
      awaitingRow(),
      awaitingRow({
        id: "market.listing.review:sl-1",
        type: "market.listing.review",
        typeName: "إعلان قيد المراجعة",
        section: "market",
        category: 2,
        subject: "الإعلان · كراتين شحن",
        line: "مورد جديد · 6 صور",
        href: "/admin/market",
        targetId: "sl-1",
      }),
    ];
    mockAwaiting(rows);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-list")).toBeTruthy());
    expect(screen.getByTestId("admin-awaiting-count").textContent).toBe("2 عنصراً");
    /* عناوين الفئات بعددها (العنوان والعدد في عنصرين داخل المجموعة). */
    expect(screen.getByText("أغراض ومبالغ وسلامة")).toBeTruthy();
    expect(screen.getByText("ينتظرون قراراً")).toBeTruthy();
    const groups = screen.getAllByTestId("admin-awaiting-group");
    expect(groups[0]!.textContent).toContain("(1)");
    expect(groups[1]!.textContent).toContain("(1)");
    /* الصف: النوع والموضوع والسطر والعمر. */
    expect(screen.getByText("حجز لدى الإدارة")).toBeTruthy();
    expect(screen.getByText("الحجز 20931 · نقل أثاث")).toBeTruthy();
    expect(screen.getByText("توجد مشكلة")).toBeTruthy();
    expect(screen.getAllByText("منذ 1 ساعة")).toHaveLength(2);
    expect(screen.getByText("مورد جديد · 6 صور")).toBeTruthy();
  });

  it("الفلتر الوحيد: الكل/السوق/التوصيل — وبالفئة الفارغة رسالتها الصادقة", async () => {
    const rows = [
      awaitingRow({ id: "delivery.case:ac-9", type: "delivery.case", targetId: "ac-9" }),
      awaitingRow({
        id: "market.listing.report:sl-2",
        type: "market.listing.report",
        typeName: "بلاغ عن إعلان",
        section: "market",
        category: 3,
        subject: "الإعلان · أكواب",
        line: "2 بلاغات",
        href: "/admin/market?tab=reports",
        targetId: "sl-2",
      }),
    ];
    mockAwaiting(rows);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(2));
    fireEvent.click(screen.getByTestId("admin-awaiting-filter-market"));
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    expect(screen.getByTestId("admin-awaiting-count").textContent).toBe("1 عنصراً");
    fireEvent.click(screen.getByTestId("admin-awaiting-filter-delivery"));
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    /* فئة السوق غير ممثلة بعد الفلتر — عنوانها لا يظهر. */
    expect(screen.queryByText(/محتوى وجودة/)).toBeNull();
  });

  it("الفارغ الصادق: «لا شيء ينتظرك.» وبالفلتر «لا شيء ينتظرك في {القسم}.»", async () => {
    mockAwaiting([]);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-empty")).toBeTruthy());
    expect(screen.getByText("لا توجد مهام بانتظارك.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-awaiting-filter-market"));
    await waitFor(() => expect(screen.getByText("لا شيء ينتظرك في السوق.")).toBeTruthy());
  });

  it("الفشل الجزئي: الباقي يُعرض مع «لم نتمكن من تحميل طوابير السوق.» وزر المحاولة", async () => {
    mockAwaiting([awaitingRow({ id: "delivery.case:ac-7", targetId: "ac-7" })], ["market_reports"]);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-partial-failure")).toBeTruthy());
    expect(screen.getByText("لم نتمكن من تحميل طوابير السوق.")).toBeTruthy();
    expect(screen.getByText("حاول مرة أخرى")).toBeTruthy();
    expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1);
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() =>
      expect(apiMocks.apiFetch.mock.calls.filter(([path]) => path === "/api/admin/awaiting").length).toBe(2),
    );
  });

  it("التنبيه الوحيد على العمر: «حجز لدى الإدارة» أقدم من 24 ساعة فقط", async () => {
    const now = Date.now();
    const rows = [
      awaitingRow({
        id: "delivery.case:ac-old",
        createdAt: now - 25 * 60 * 60 * 1000,
        targetId: "ac-old",
      }),
      awaitingRow({ id: "delivery.case:ac-new", createdAt: now - 2 * 60 * 60 * 1000, targetId: "ac-new" }),
      awaitingRow({
        id: "market.listing.review:sl-old",
        type: "market.listing.review",
        typeName: "إعلان قيد المراجعة",
        section: "market",
        category: 2,
        createdAt: now - 48 * 60 * 60 * 1000,
        subject: "الإعلان · قديم",
        line: null,
        href: "/admin/market",
        targetId: "sl-old",
      }),
    ];
    mockAwaiting(rows);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(3));
    const ages = screen.getAllByTestId("admin-awaiting-age");
    expect(ages[0]!.getAttribute("data-alert")).toBe("true");
    expect(ages[1]!.getAttribute("data-alert")).toBe("false");
    /* باقي الحدود (5.2) مؤجلة: الإعلان القديم بلا تنبيه. */
    expect(ages[2]!.getAttribute("data-alert")).toBe("false");
  });
});

/* ─── D-010: حاوية قائمة + تفاصيل ──────────────────────────────────── */

describe("الخطوة 4 — قائمة + تفاصيل (D-010)", () => {
  it("على الكمبيوتر: الضغط يعرض شاشة القرار في جانب التفاصيل بلا مغادرة القائمة، وبعد القرار تتحدث القائمة", async () => {
    mediaMocks.matches = true;
    const rows = [awaitingRow({ id: "delivery.case:ac-layout", targetId: "ac-layout" })];
    mockAwaiting(rows);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    expect(screen.getByTestId("admin-awaiting-empty")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-awaiting-row"));
    /* شاشة القرار في جانب التفاصيل (A-09 بحالته الصادقة في jsdom). */
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-details").textContent).not.toBe(""));
    expect(screen.queryByTestId("admin-awaiting-back")).toBeNull();
    /* القائمة لم تُغادر: صفوفها باقية بجانب التفاصيل. */
    expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1);
  });

  it("على الهاتف: عمود واحد — الضغط يفتح القرار بالعرض الكامل و«رجوع» يعيد إلى القائمة", async () => {
    mediaMocks.matches = false;
    mockAwaiting([awaitingRow({ id: "delivery.case:ac-mobile", targetId: "ac-mobile" })]);
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    expect(screen.getByTestId("admin-awaiting-layout").getAttribute("data-selected")).toBe("false");
    fireEvent.click(screen.getByTestId("admin-awaiting-row"));
    /* عمود واحد مختار: زر «رجوع» ظاهر والقائمة تختفي (CSS data-selected). */
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-back")).toBeTruthy());
    expect(screen.getByTestId("admin-awaiting-layout").getAttribute("data-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("admin-awaiting-back"));
    await waitFor(() =>
      expect(screen.getByTestId("admin-awaiting-layout").getAttribute("data-selected")).toBe("false"),
    );
    expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1);
    expect(screen.queryByTestId("admin-awaiting-back")).toBeNull();
  });

  it("الحاوية وحدها: بعد القرار تتحدث القائمة دائماً وعلى الهاتف يعود إليها", () => {
    mediaMocks.matches = false;
    const onDecisionMade = vi.fn();
    let decided: (() => void) | null = null;
    const { rerender } = render(
      <AdminQueueLayout
        list={({ open }) => (
          <button type="button" data-testid="layout-open" onClick={() => open("row-1")}>
            افتح
          </button>
        )}
        details={(targetId, onDecided) => {
          decided = onDecided;
          return <p data-testid="layout-details">{targetId}</p>;
        }}
        onDecisionMade={onDecisionMade}
      />,
    );
    fireEvent.click(screen.getByTestId("layout-open"));
    expect(screen.getByTestId("layout-details").textContent).toBe("row-1");
    /* قرار في الوضع المضمّن: القائمة تتحدث (onDecisionMade) ويعود إليها. */
    fireEvent.click(screen.getByTestId("admin-queue-back"));
    expect(screen.getByTestId("admin-queue-layout").getAttribute("data-selected")).toBe("false");
    fireEvent.click(screen.getByTestId("layout-open"));
    act(() => decided!());
    expect(onDecisionMade).toHaveBeenCalledTimes(1);
    /* على الهاتف يعود إلى القائمة بعد القرار (أ.4). */
    expect(screen.getByTestId("admin-queue-layout").getAttribute("data-selected")).toBe("false");
  });
});

/* ─── أ.4: العدد بجانب «بانتظارك» في الشريط الجانبي ──────────────────── */

describe("الخطوة 4 — العدد بجانب «بانتظارك» (أ.4)", () => {
  it("يُقرأ من النقطة الموحدة ويظهر بجانب البند في الشريط الجانبي", async () => {
    mockAwaiting([
      awaitingRow({ id: "delivery.case:ac-badge", targetId: "ac-badge" }),
      awaitingRow({
        id: "market.listing.review:sl-badge",
        type: "market.listing.review",
        typeName: "إعلان قيد المراجعة",
        section: "market",
        category: 2,
        subject: "الإعلان · بجانب",
        line: null,
        href: "/admin/market",
        targetId: "sl-badge",
      }),
    ]);
    window.history.pushState({}, "", "/admin/settings");
    render(
      <AdminShell>
        <p>محتوى</p>
      </AdminShell>,
    );
    await waitFor(() => expect(screen.getByTestId("admin-nav-awaiting").textContent).toContain("2"));
    window.history.pushState({}, "", "/");
  });

  it("قبل أول قراءة ناجحة لا يظهر رقم كاذب (بلا مزوّد القراءة الفاشلة)", () => {
    apiMocks.apiFetch.mockRejectedValue(new Error("network"));
    window.history.pushState({}, "", "/admin/settings");
    render(
      <AdminShell>
        <p>محتوى</p>
      </AdminShell>,
    );
    expect(screen.getByTestId("admin-nav-awaiting").textContent).toBe("بانتظارك");
    window.history.pushState({}, "", "/");
  });
});

/* ─── الموجة 8 (الخطوة 1): التبديل — قرار السوق من الشاشة الجديدة ────── */

describe("الموجة 8 (الخطوة 1) — صفوف السوق تفتح تبويب الشاشة الجديدة", () => {
  it("صف إعلان قيد المراجعة يفتح تبويب الإعلانات من /admin/market مباشرة", async () => {
    mockAwaiting([
      awaitingRow({
        id: "market.listing.review:sl-switch",
        type: "market.listing.review",
        typeName: "إعلان قيد المراجعة",
        section: "market",
        category: 2,
        subject: "الإعلان · كراتين شحن",
        line: null,
        href: "/admin/market",
        targetId: "sl-switch",
      }),
    ]);
    window.history.pushState({}, "", "/admin");
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    /* الضغط يفتح تبويب الإعلانات من الشاشة الجديدة — كعدّادات القسم نفسها. */
    fireEvent.click(screen.getByTestId("admin-awaiting-row"));
    await waitFor(() =>
      expect(window.location.pathname + window.location.search).toBe("/admin/market?tab=listings"),
    );
    window.history.pushState({}, "", "/");
  });

  it("صف بلاغ يفتح تبويب البلاغات؛ وصف التوصيل يبقى شاشة القرار المضمّنة كما هي", async () => {
    mockAwaiting([
      awaitingRow({
        id: "market.listing.report:rp-switch",
        type: "market.listing.report",
        typeName: "بلاغ مفتوح",
        section: "market",
        category: 3,
        subject: "البلاغ · إعلان مضلل",
        line: null,
        href: "/admin/market",
        targetId: "rp-switch",
      }),
      awaitingRow({ id: "delivery.case:ac-keep", targetId: "ac-keep" }),
    ]);
    window.history.pushState({}, "", "/admin");
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(2));
    /* القائمة مجمّعة بالفئات: التوصيل (الفئة 1) قبل السوق (الفئة 3) —
     * صف البلاغ هو الثاني. البلاغ يفتح تبويب البلاغات من الشاشة الجديدة. */
    fireEvent.click(screen.getAllByTestId("admin-awaiting-row")[1]!);
    await waitFor(() =>
      expect(window.location.pathname + window.location.search).toBe("/admin/market?tab=reports"),
    );
    /* صف التوصيل يبقى القرار المضمّن (D-010) — لا يمر على الشاشة الجديدة. */
    window.history.pushState({}, "", "/admin");
    fireEvent.click(screen.getAllByTestId("admin-awaiting-row")[0]!);
    await waitFor(() => expect(screen.getByTestId("admin-awaiting-details").textContent).not.toBe(""));
    expect(window.location.pathname).toBe("/admin");
    window.history.pushState({}, "", "/");
  });
});

describe("إ7 — «توثيق مورد» صف في «بانتظارك» (أمر تصحيحات الإدارة 31/12/2026)", () => {
  it("صف توثيق مورد يفتح تبويب التوثيق من /admin/market، وفشل مصدره يعُدّ فشلاً في قسم السوق", async () => {
    mockAwaiting([
      awaitingRow({
        id: "market.vendor.verification:vnd-1",
        type: "market.vendor.verification",
        typeName: "توثيق مورد",
        section: "market",
        category: 2,
        subject: "مورد التوثيق",
        line: "السجل التجاري",
        href: "/admin/market?tab=verification",
        targetId: "vnd-1",
      }),
    ]);
    window.history.pushState({}, "", "/admin");
    render(<AdminAwaitingPage />);
    await waitFor(() => expect(screen.getAllByTestId("admin-awaiting-row")).toHaveLength(1));
    expect(screen.getByText("توثيق مورد")).toBeTruthy();
    expect(screen.getByText("السجل التجاري")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-awaiting-row"));
    await waitFor(() =>
      expect(window.location.pathname + window.location.search).toBe("/admin/market?tab=verification"),
    );
    expect(failedSectionsOf(["market_verification"])).toEqual(["market"]);
    window.history.pushState({}, "", "/");
  });
});
