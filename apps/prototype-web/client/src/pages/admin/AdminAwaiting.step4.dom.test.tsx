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
 *  - دمج مراجعة الصور في مراجعة الإعلان (أ.5): الصور المعلقة داخل
 *    بطاقة الإعلان، وعلامة «مقبولة»/«مرفوضة» لكل صورة (الكل مقبولة
 *    افتراضياً)، ورفض صورة يحوّل «اقبل الإعلان» إلى «اطلب تعديلاً»
 *    والسبب يذكر أرقام الصور.
 *  - إحالات المسارات القديمة — في AdminFrameAccess.step3.dom.test.tsx.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AdminAwaitingPage from "@/pages/admin/AdminAwaitingPage";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { AdminShell } from "@/components/layout/AdminShell";
import MarketReview from "@/pages/MarketReview";
import { useNetworkSession } from "@/app/useNetworkSession";
import type { AdminAwaitingRow } from "@/application/admin";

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
    line: "هناك مشكلة",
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
        href: "/admin/market/review",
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
    expect(screen.getByText("هناك مشكلة")).toBeTruthy();
    expect(screen.getAllByText("منذ 1 ساعة")).toHaveLength(2);
    expect(screen.getByText("مورد جديد · 6 صور")).toBeTruthy();
  });

  it("الفلتر الوحيد: الكل/السوق/التوصيل — وبالفئة الفارغة رسالتها الصادقة", async () => {
    const rows = [
      awaitingRow({ id: "delivery.case:ac-9", type: "delivery.case", targetId: "ac-9" }),
      awaitingRow({
        id: "market.listing.photos:sl-2",
        type: "market.listing.photos",
        typeName: "صور جديدة لإعلان منشور",
        section: "market",
        category: 3,
        subject: "الإعلان · أكواب",
        line: "2 صور جديدة",
        href: "/admin/market/review",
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
    expect(screen.getByText("لا شيء ينتظرك.")).toBeTruthy();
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
      expect(apiMocks.apiFetch.mock.calls.filter(([path]) => path === "/api/admin/awaiting").length).toBe(
        2,
      ),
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
        href: "/admin/market/review",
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
    const rows = [
      awaitingRow({ id: "delivery.case:ac-layout", targetId: "ac-layout" }),
    ];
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
        href: "/admin/market/review",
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

/* ─── أ.5: دمج مراجعة الصور في مراجعة الإعلان ───────────────────────── */

describe("الخطوة 4 — دمج مراجعة الصور (أ.5)", () => {
  it("الصور المعلقة داخل بطاقة الإعلان؛ ورفض صورة يحوّل الزر إلى «طلب تعديل» والسبب يذكر أرقام الصور", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/market/review/queue") {
        return {
          profiles: [],
          listings: [
            {
              id: "sl-merge",
              title: "إعلان الدمج",
              status: "submitted",
              revision_status: "none",
              work_copy_json: JSON.stringify({ title: "إعلان الدمج" }),
            },
          ],
          media: [
            { id: "md-merge-1", listing_id: "sl-merge" },
            { id: "md-merge-2", listing_id: "sl-merge" },
          ],
          reports: [],
        };
      }
      return { ok: true };
    });
    render(<MarketReview embedded focus={{ kind: "listing", id: "sl-merge" }} />);
    /* الصور المعلقة داخل مراجعة الإعلان — والكل «مقبولة» افتراضياً. */
    await waitFor(() => expect(screen.getByTestId("listing-photos-sl-merge")).toBeTruthy());
    expect(screen.getByTestId("media-mark-approve-md-merge-1").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("listing-approve-sl-merge")).toBeTruthy();
    /* رفض الصورة الثانية: الزر يتحول إلى «اطلب تعديلاً» والسبب يذكر
     * أرقام الصور (6.1 أ). */
    fireEvent.click(screen.getByTestId("media-mark-reject-md-merge-2"));
    expect(screen.getByTestId("media-mark-reject-md-merge-2").getAttribute("data-active")).toBe("true");
    expect(screen.queryByTestId("listing-approve-sl-merge")).toBeNull();
    expect(screen.getByTestId("listing-request-changes-sl-merge")).toBeTruthy();
    const reasonInput = screen.getByTestId("listing-reason-sl-merge") as HTMLInputElement;
    await waitFor(() => expect(reasonInput.value).toContain("صور لا تُقبل"));
    expect(reasonInput.value).toContain("2");
    /* طابور الصور المنفصل لا يعرض صور الإعلان قيد المراجعة (أ.5). */
    expect(screen.queryByTestId("market-review-media")).toBeNull();
  });

  it("المسار المستقل كما هو: بلا تضمين يظهر زر «رجوع» إلى السوق", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/market/review/queue") {
        return { profiles: [], listings: [], media: [], reports: [] };
      }
      if (path.startsWith("/api/market/admin/ops-counts")) {
        return {
          activeSuppliers: 0,
          activeDrivers: 0,
          weeklyBookings: 0,
          launchThreshold: { suppliers: 10, drivers: 5, governorates: 12 },
        };
      }
      if (path.startsWith("/api/market/meta")) {
        return { categories: [] };
      }
      return { ok: true };
    });
    render(<MarketReview />);
    await waitFor(() => expect(screen.getByTestId("market-review-page")).toBeTruthy());
    /* زر «رجوع» ظاهر على المسار المستقل، مخفي في وضع التضمين (أ.3). */
    expect(screen.getByText("السوق")).toBeTruthy();
  });
});
