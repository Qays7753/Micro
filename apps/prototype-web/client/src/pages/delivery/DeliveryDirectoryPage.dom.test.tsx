/** @vitest-environment jsdom */
/**
 * O-01/V-01 «دليل السائقين» (خطة التسليم 3ب): الفلاتر الخمسة وسطر النتيجة
 * وشريط الزائر وحالة إيقاف المشروع (O-16) والمفضلة للمسجل، وبطاقة السائق
 * الجديد بشارة «سائق جديد».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryDirectoryPage } from "@/pages/delivery/DeliveryDirectoryPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/directory",
  search: "",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  directory: vi.fn(),
  favorite: vi.fn(),
  projects: vi.fn(),
  routeRequest: vi.fn(),
}));

/* المرحلة 1 (M-01 — أمر 25/12/2026): الصفحة تستهلك الخطاف القشري بدل
 * fetchSession المباشر — المحاكاة انتقلت إلى الخطاف نفسه كما يأمر الأمر
 * (بمحاكاة الخطاف بلا إضعاف توكيدات). */
const sessionMocks = vi.hoisted(() => ({
  state: {
    session: { authenticated: false } as { authenticated: boolean },
    loading: false,
    failed: false,
    refresh: vi.fn(async () => {}),
  },
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDirectory: serviceMocks.directory,
    toggleDirectoryFavorite: serviceMocks.favorite,
    fetchDeliveryV2Projects: serviceMocks.projects,
    sendRouteRequest: serviceMocks.routeRequest,
  };
});

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks.state,
}));

const card = (overrides: Record<string, unknown> = {}) => ({
  driverProfileId: "d1",
  driverNo: 1042,
  displayName: "أحمد الخطيب",
  photoMediaId: null,
  vehicleType: "sedan",
  homeGovernorate: "عمان",
  homeArea: "ماركا",
  effectiveRating: 5,
  ownRating: 0,
  isNewDriver: false,
  completedCount: 12,
  favorite: false,
  isSelf: false,
  level: "line_that_day",
  linePickupTime: "08:30",
  ...overrides,
});

const result = (overrides: Record<string, unknown> = {}) => ({
  total: 2,
  levels: [
    {
      level: "line_that_day",
      drivers: [card(), card({ driverProfileId: "d2", displayName: "سائق جديد فعلاً", isNewDriver: true })],
    },
  ],
  suspension: { suspended: false, reason: null, suspendedAt: null },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.search = "";
  sessionMocks.state.session = { authenticated: false };
  sessionMocks.state.loading = false;
  sessionMocks.state.failed = false;
});

afterEach(() => cleanup());

describe("O-01/V-01 دليل السائقين", () => {
  it("الزائر: شريط التوصيل ورابط الدخول وسطر النتيجة وبطاقتان بلا أزرار مفضلة", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("2 سائقاً"));
    expect(screen.getByTestId("v01-banner").textContent).toContain("التوصيل لأصحاب المشاريع.");
    expect(screen.getByText("سجّل الدخول")).toBeTruthy();
    expect(screen.getByTestId("v01-driver-cta").textContent).toContain("هل أنت سائق؟");
    expect(screen.getAllByTestId("o01-card").length).toBe(2);
    expect(screen.getByText("أحمد الخطيب")).toBeTruthy();
    expect(screen.getByText("سائق جديد فعلاً").parentNode?.textContent).toContain("سائق جديد");
    expect(screen.queryByTestId("o01-favorite")).toBeNull();
    expect(screen.queryByTestId("o01-filter-favorites")).toBeNull();
  });

  it("المسجل: زر المفضلة يبدّلها عبر الخادم ثم يعيد التحميل، ورابط «حجوزاتي» ظاهر", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.directory.mockResolvedValue(result());
    serviceMocks.favorite.mockResolvedValue(undefined);
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-filter-favorites")).toBeTruthy());
    await waitFor(() =>
      expect(serviceMocks.directory).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1" })),
    );
    fireEvent.click(screen.getAllByTestId("o01-favorite")[0]);
    await waitFor(() => expect(serviceMocks.favorite).toHaveBeenCalledWith("p1", "d1", true));
    expect(screen.getByText("حجوزاتي")).toBeTruthy();
    expect(screen.queryByTestId("v01-driver-cta")).toBeNull();
  });

  it("بطاقة السائق نفسه تحمل «أنت» وتستثنى من المفضلة", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.directory.mockResolvedValue(
      result({ levels: [{ level: "line_that_day", drivers: [card({ isSelf: true })] }], total: 1 }),
    );
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-card").textContent).toContain("أنت"));
    expect(screen.queryByTestId("o01-favorite")).toBeNull();
  });

  it("شريط إيقاف المشروع O-16 يظهر بسببه", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.directory.mockResolvedValue(
      result({ suspension: { suspended: true, reason: "سفر", suspendedAt: 1 } }),
    );
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o16-banner").textContent).toContain("أُوقف حجز التوصيل"));
    expect(screen.getByTestId("o16-banner").textContent).toContain("سفر");
  });

  it("أمر ما قبل الإطلاق 3.2 (SYS-10): مشروع الرحلة الواصل يُحترم — الدليل له والبطاقة تفتح الملف به", async () => {
    wouterMocks.search = "?project=p2";
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
      { id: "p2", name: "مشروع المتجر", ordinal: 2, manageEnabled: false, createdAt: 2 },
    ]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    await waitFor(() =>
      expect(serviceMocks.directory).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p2" })),
    );
    /* فتح البطاقة يحمل المشروع إلى ملف السائق — الرحلة لا تفقده. */
    fireEvent.click(screen.getAllByTestId("o01-card")[0].querySelector("button")!);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory/driver/d1?project=p2");
  });

  /* المرحلة 1 (البند 0 — أمر 25/12/2026): تثبيت هذا الاختبار المتذبذب.
   * الجذر بدليل من الكود مزدوج:
   * (1) سباق استقرار: عرض العدد يسبق اكتمال استدعاءَي الإقلاع — التركيب
   * ثم انتقال authed من null إلى false يعيد إطلاق load (وprojectId يبقى
   * null فلا استدعاء ثالثاً)، فيمكن رؤية «2 سائقاً» والاستدعاء الثاني
   * معلّق، فيستهلك mockResolvedValueOnce قبل تغيير الفلتر ويُظهر الفراغ
   * مبكراً، ثم يعيد الاستدعاء الثالث (بعد الفلتر) النتيجة الممتلئة فيفشل
   * الانتظار الثاني بمهلة. الحل بنمط إصلاح #466: انتظار الاستدعاء نفسه
   * (استقرار العدّاد عند 2) بدل الاكتفاء بوسيط الـDOM العابر.
   * (2) حساب المهلة الكلية: انتظاران مشروعان متتاليان بمهلة 5 ثوانٍ لكل
   * منهما لا يتسعان لمهلة الاختبار الكلية الافتراضية (5 ثوانٍ) تحت حمل
   * الـCI — فشل PR #466 عند رأس 95db9eb3 والفشل الموثق سابقاً 50482184876
   * من هذا النوع. تُرفع مهلة هذا الاختبار وحده (الوسيط الثالث 11000ms)
   * لتسع الانتظارين مع هامش — لا تغيير سلوك ولا تخفيف توكيدات. */
  it("الفلتر يعيد التحميل ويعرض حالة الفراغ بالفلاتر", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    /* مهلة مرفوعة إلى 5 ثوانٍ (كان فشل CI 50482184876 طفيفاً هنا: مهلة
     * waitFor الافتراضية ثانية واحدة لا تكفي تحت حمل الـCI — لا تغيير سلوك). */
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("2 سائقاً"), {
      timeout: 5000,
    });
    /* استقرار الاستدعاءات: استدعاء الإقلاع يكتمل قبل زرع رد الفراغ —
     * وإلا استهلكه أي استدعاء معلق وخان الانتظار الثاني (جذر التذبذب
     * الموثق في التعليق الأعلى). وبعد M-01: الجلسة من الخطاف المحاكى
     * متزامنة (loading=false وauthenticated=false منذ أول عرض) فلا انتقال
     * authed ولا استدعاء ثانياً — الاستدعاء الأول وحده. */
    await waitFor(() => expect(serviceMocks.directory).toHaveBeenCalledTimes(1), { timeout: 5000 });
    serviceMocks.directory.mockResolvedValueOnce(result({ total: 0, levels: [] }));
    fireEvent.change(screen.getByTestId("o01-filter-from"), { target: { value: "عمان" } });
    await waitFor(() => expect(screen.getByText("لا يوجد سائقون بهذه الفلاتر.")).toBeTruthy(), {
      timeout: 5000,
    });
    expect(serviceMocks.directory).toHaveBeenLastCalledWith(expect.objectContaining({ from: "عمان" }));
  }, 11000);
});

/* ─── 4أ — O-03 «أريد سائقاً لهذا الطريق» ─────────────────────────── */

describe("4أ — O-03 أريد سائقاً لهذا الطريق", () => {
  it("المسجل والفراغ بالفلاتر: زر الدخول يفتح الورقة معبّأة من الفلاتر، و«أرسل الطلب» يوصل للخادم ثم سطر النتيجة", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    /* فراغ بالفلاتر «من» و«إلى» — المكان الطبيعي للزر (§8/O-01). */
    serviceMocks.directory.mockResolvedValue(result({ total: 0, levels: [] }));
    serviceMocks.routeRequest.mockResolvedValue({ recentDuplicate: false });
    render(<DeliveryDirectoryPage />);
    /* الفراغ بلا فلاتر: «لا يوجد سائقون معتمدون بعد.» — والزر ظاهر (§8/O-01). */
    await waitFor(() => expect(screen.getByText("لا يوجد سائقون معتمدون بعد.")).toBeTruthy());
    expect(screen.getByTestId("o01-route-request-open")).toBeTruthy();
    fireEvent.change(screen.getByTestId("o01-filter-from"), { target: { value: "عمان" } });
    fireEvent.change(screen.getByTestId("o01-filter-to"), { target: { value: "الزرقاء" } });
    await waitFor(() =>
      expect(screen.getByTestId("o01-route-request-open").textContent).toBe("طلب سائق لهذا الطريق"),
    );
    fireEvent.click(screen.getByTestId("o01-route-request-open"));
    await waitFor(() => expect(screen.getByTestId("o03-sheet")).toBeTruthy());
    expect(screen.getByText("هل تحتاج سائقاً لهذا الطريق؟")).toBeTruthy();
    expect(screen.getByTestId("o03-sheet").textContent).toContain("نرسل طلبك إلى الإدارة");
    /* «من» و«إلى» معبآن من الفلاتر — الورقة تعكس الفلترين. */
    expect((screen.getByTestId("o03-from") as HTMLSelectElement).value).toBe("عمان");
    expect((screen.getByTestId("o03-to") as HTMLSelectElement).value).toBe("الزرقاء");
    fireEvent.click(screen.getByTestId("o03-send"));
    await waitFor(() =>
      expect(serviceMocks.routeRequest).toHaveBeenCalledWith({
        projectId: "p1",
        fromGovernorate: "عمان",
        toGovernorate: "الزرقاء",
        day: null,
      }),
    );
    await waitFor(() => expect(screen.getByTestId("o03-sent")).toBeTruthy());
    expect(screen.getByTestId("o03-sent").textContent).toContain("أرسل الطلب");
  });

  it("التكرار خلال النافذة: سطر caption «سبق أن طلبت هذا الطريق» بعد الإرسال", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.directory.mockResolvedValue(result({ total: 0, levels: [] }));
    serviceMocks.routeRequest.mockResolvedValue({ recentDuplicate: true });
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-route-request-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o01-route-request-open"));
    await waitFor(() => expect(screen.getByTestId("o03-sheet")).toBeTruthy());
    /* تعبئة يدوية داخل الورقة نفسها (لا فلاتر). */
    fireEvent.change(screen.getByTestId("o03-from"), { target: { value: "عمان" } });
    fireEvent.change(screen.getByTestId("o03-to"), { target: { value: "إربد" } });
    fireEvent.change(screen.getByTestId("o03-day"), { target: { value: "sat" } });
    fireEvent.click(screen.getByTestId("o03-send"));
    await waitFor(() =>
      expect(serviceMocks.routeRequest).toHaveBeenCalledWith({
        projectId: "p1",
        fromGovernorate: "عمان",
        toGovernorate: "إربد",
        day: "sat",
      }),
    );
    await waitFor(() => expect(screen.getByTestId("o03-sent")).toBeTruthy());
    expect(screen.getByTestId("o03-sent").textContent).toContain(
      "سبق أن أرسلت طلباً لهذا الطريق، وهو لدى الإدارة.",
    );
  });
});

/* ─── المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ─────────── */

describe("M-01 — فشل فحص الجلسة في دليل السائقين", () => {
  it("فشل الفحص بلا جلسة معروفة: «تعذّر الاتصال» مع زر إعادة المحاولة — لا شريط زائر ولا دليل", async () => {
    sessionMocks.state.failed = true;
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    expect(screen.getByTestId("network-connection-failed")).toBeTruthy();
    expect(screen.getByText("تعذّر الاتصال")).toBeTruthy();
    expect(screen.getByRole("button", { name: "إعادة المحاولة" })).toBeTruthy();
    /* ليس «زائراً»: لا شريط الزائر ولا زر الدخول. */
    expect(screen.queryByTestId("v01-banner")).toBeNull();
    expect(screen.queryByText("سجّل الدخول")).toBeNull();
    expect(screen.queryByTestId("o01-directory")).toBeNull();
    /* زر إعادة المحاولة يستدعي refresh الخطاف. */
    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    expect(sessionMocks.state.refresh).toHaveBeenCalled();
  });

  it("فشل الفحص مع جلسة معروفة: الدليل يبقى والبيانات تعمل — لا شاشة اتصال ولا ضياع للحالة", async () => {
    sessionMocks.state.failed = true;
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("2 سائقاً"));
    expect(screen.queryByTestId("network-connection-failed")).toBeNull();
    expect(screen.queryByTestId("v01-banner")).toBeNull();
    expect(screen.getAllByTestId("o01-card").length).toBe(2);
  });

  it("أثناء تحميل الفحص: لا وميض شريط الزائر (الدلال الثلاثي كما كان)", async () => {
    sessionMocks.state.loading = true;
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("2 سائقاً"));
    expect(screen.queryByTestId("v01-banner")).toBeNull();
    expect(screen.queryByTestId("o01-filter-favorites")).toBeNull();
  });

  it("فشل قراءة المشاريع لا يحول الداخل إلى زائر (فصل خطأ المشاريع عن حالة الدخول)", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockRejectedValue(new Error("projects down"));
    serviceMocks.directory.mockResolvedValue(result());
    render(<DeliveryDirectoryPage />);
    /* الدليل يعمل بلا سياق مشروع، والمستخدم ليس زائراً: لا شريط الزائر. */
    await waitFor(() => expect(screen.getByTestId("o01-count").textContent).toBe("2 سائقاً"));
    expect(screen.queryByTestId("v01-banner")).toBeNull();
    expect(serviceMocks.directory).toHaveBeenCalledWith(expect.objectContaining({ projectId: null }));
  });
});
