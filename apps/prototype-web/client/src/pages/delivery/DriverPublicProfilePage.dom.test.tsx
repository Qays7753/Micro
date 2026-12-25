/** @vitest-environment jsdom */
/**
 * O-04/V-02 «ملف السائق» (خطة التسليم 3ب): السمعة صفر صادقة، والهاتف
 * للمسجل فقط (الزائر بوابة الدخول)، والخطوط والأسعار واليوم الكامل، وزر
 * «احجز توصيلاً» بوجهيه، وحالات غير المتاح/الموقف، والرابط المشارك
 * /d/{رقم} يفتح الملف مباشرة (ر-ز1).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverPublicProfilePage, SharedDriverEntryPage } from "@/pages/delivery/DriverPublicProfilePage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/directory/driver/d1",
  search: "",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  profile: vi.fn(),
  entry: vi.fn(),
  projects: vi.fn(),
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
    fetchDriverProfile: serviceMocks.profile,
    fetchDriverEntry: serviceMocks.entry,
    fetchDeliveryV2Projects: serviceMocks.projects,
  };
});

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks.state,
}));

const profile = (overrides: Record<string, unknown> = {}) => ({
  driverProfileId: "d1",
  driverNo: 1042,
  displayName: "أحمد الخطيب",
  photoMediaId: null,
  vehicleType: "sedan",
  homeGovernorate: "عمان",
  homeArea: "ماركا",
  servingGovernorates: ["عمان", "الزرقاء"],
  fullDayEnabled: true,
  fullDayPriceMinor: "25000",
  availability: "available",
  phone: "962790123456",
  routes: [
    {
      id: "r1",
      fromGovernorate: "عمان",
      toGovernorates: ["الزرقاء"],
      days: ["sat"],
      pickupTime: "08:30",
      pausedWeek: false,
    },
  ],
  prices: [
    { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
    { fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
  ],
  favorite: false,
  /* 3د — كتلة السمعة (2.2.9) في ثابت الاختبار: سائق جديد صادق. */
  reputation: {
    averageText: null,
    ratingCount: 2,
    projectCount: 2,
    isNew: true,
    completedCount: 4,
    confirmedEverCount: 5,
    driverSinceMonth: "03/2026",
  },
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

describe("O-04/V-02 ملف السائق", () => {
  it("الزائر: سمعة صفر صادقة وبوابة الهاتف ورابط المشاركة، والأسعار واليوم الكامل", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("o04-name").textContent).toBe("أحمد الخطيب"));
    expect(screen.getByTestId("o04-no").textContent).toContain("السائق 1042");
    expect(screen.getByTestId("o04-no").textContent).toContain("من ماركا، عمان");
    /* 3د — كتلة السمعة الحقيقية (2.2.9): سائق جديد بدل الصفر الصادق القديم. */
    expect(screen.getByTestId("o04-rep-new").textContent).toContain("سائق جديد");
    expect(screen.getByTestId("o04-rep-metrics").textContent).toContain("أكمل 4 من 5");
    expect(screen.getByTestId("v02-phone-gate").textContent).toContain("سجّل الدخول لترى الرقم");
    expect(screen.getByTestId("o04-lines").textContent).toContain("عمان ← الزرقاء");
    expect(screen.getByTestId("o04-lines").textContent).toContain("الجلب 08:30");
    expect(screen.getByTestId("o04-prices").textContent).toContain("داخل عمان — 3.500 د");
    expect(screen.getByTestId("o04-prices").textContent).toContain("عمان ← الزرقاء — 8.000 د");
    expect(screen.getByTestId("o04-fullday").textContent).toContain("يقبل حجز يوم كامل");
    expect(screen.getByTestId("o04-fullday").textContent).toContain("25.000 د");
    expect(screen.getByTestId("v02-book-guest").textContent).toBe("احجز توصيلاً");
    /* 6.2 (SYS-94): زر مشاركة بنص ظاهر «شارك ملفك» حلّ محل سهم ↗ المجرد
     * (السهم كان يفتح الرابط نفسه لا يشاركه — سلوك وصفي حدّثناه بالأمر). */
    expect(screen.getByTestId("o04-share").textContent).toBe("شارك ملفك");
  });

  it("الزائر يضغط «احجز توصيلاً» فيذهب لبوابة الدخول V-03", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("v02-book-guest")).toBeTruthy());
    fireEvent.click(screen.getByTestId("v02-book-guest"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory/login");
  });

  it("المسجل: هاتف الاتصال وواتساب وزر الحجز يفتح نموذج O-05 بالمشروع", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("o04-phone")).toBeTruthy());
    expect(screen.getByTestId("o04-phone").innerHTML).toContain("tel:962790123456");
    expect(screen.getByTestId("o04-phone").innerHTML).toContain("wa.me/962790123456");
    fireEvent.click(screen.getByTestId("o04-book"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/booking/new?driver=d1&project=p1");
  });

  it("أمر ما قبل الإطلاق 3.2 (SYS-10): مشروع الرحلة الواصل من الدليل يُحترم — الحجز عليه لا على الأول", async () => {
    wouterMocks.search = "?project=p2";
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
      { id: "p2", name: "مشروع المتجر", ordinal: 2, manageEnabled: false, createdAt: 2 },
    ]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("o04-book")).toBeTruthy());
    /* قراءة الملف (المفضلة) وزر الحجز كلاهما على مشروع الرحلة الواصل.
     * الاستدعاء يقع في تأثير سلبي تالٍ لالتزام تحديث projectId — وظهور الزر
     * في الـ DOM لا يضمن تنفيذه بعد (waitFor في RTL 16 يعمل بلا بيئة act
     * وينهي عبر setTimeout(0))، فننتظر الاستدعاء نفسه لا وسيطه المرئي. */
    await waitFor(() => expect(serviceMocks.profile).toHaveBeenCalledWith("d1", "p2"));
    fireEvent.click(screen.getByTestId("o04-book"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/booking/new?driver=d1&project=p2");
  });

  it("السائق الموقف: شريط «لا يستقبل … طلبات الآن» وزر الحجز معطل بنصه", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.profile.mockResolvedValue({ profile: profile({ availability: "paused" }) });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() =>
      expect(screen.getByTestId("o04-paused").textContent).toBe("لا يستقبل أحمد الخطيب طلبات الآن."),
    );
    expect(screen.getByTestId("o04-book-paused").textContent).toBe("لا يستقبل طلبات");
  });

  it("غير المتاح: حالة «هذا السائق غير متاح الآن» وزر «اعرض سائقين آخرين» (قرار 14)", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.profile.mockResolvedValue({ profile: profile({ availability: "unavailable" }) });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("v02-unavailable")).toBeTruthy());
    expect(screen.getByText("هذا السائق غير متاح الآن.")).toBeTruthy();
    expect(screen.getByText("اعرض سائقين آخرين")).toBeTruthy();
  });

  it("الرابط المشارك /d/{رقم}: يحل الرقم عبر الخادم ثم يعرض الملف نفسه", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.entry.mockResolvedValue({ profile: profile() });
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<SharedDriverEntryPage driverNo="1042" />);
    await waitFor(() => expect(screen.getByTestId("o04-name").textContent).toBe("أحمد الخطيب"));
    expect(serviceMocks.entry).toHaveBeenCalledWith(1042);
  });

  it("الرابط المشارك برقم غير موجود: «لم نجد هذا السائق.» الصادقة", async () => {
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.entry.mockRejectedValue(new Error("not found"));
    render(<SharedDriverEntryPage driverNo="9999" />);
    await waitFor(() => expect(screen.getByTestId("v02-notfound")).toBeTruthy());
    expect(screen.getByText("لم نجد هذا السائق.")).toBeTruthy();
  });

  /* 6.2 (SYS-94): الزر الظاهر «شارك ملفك» يفتح مشاركة الجهاز برابط الملف،
   * والنسخ الاحتياطي يؤكد بنص صادق من الكتالوج. */
  it("«شارك ملفك» يفتح مشاركة الجهاز برابط ‎/d/1042", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("o04-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o04-share"));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith({
      title: "ملف السائق على Micro",
      url: `${window.location.origin}/d/1042`,
    });
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });

  it("المشاركة غائبة ⇒ نسخ احتياطي وتأكيد «تم نسخ رابط الملف.»", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.projects.mockResolvedValue([]);
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByTestId("o04-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o04-share"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/d/1042`));
    await waitFor(() => expect(screen.getByText("تم نسخ رابط الملف.")).toBeTruthy());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
});

/* ─── المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ─────────── */

describe("M-01 — فشل فحص الجلسة في ملف السائق العام", () => {
  it("فشل الفحص بلا جلسة معروفة: «تعذّر الاتصال» مع زر إعادة المحاولة — لا ملف ولا حالة notfound", async () => {
    sessionMocks.state.failed = true;
    sessionMocks.state.session = { authenticated: false };
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    serviceMocks.projects.mockResolvedValue([]);
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    expect(screen.getByTestId("network-connection-failed")).toBeTruthy();
    expect(screen.getByText("تعذّر الاتصال")).toBeTruthy();
    expect(screen.getByRole("button", { name: "إعادة المحاولة" })).toBeTruthy();
    expect(screen.queryByTestId("v02-notfound")).toBeNull();
    expect(screen.queryByTestId("v2-public-profile-loading")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    expect(sessionMocks.state.refresh).toHaveBeenCalled();
  });

  it("فشل الفحص مع جلسة معروفة: الملف يبقى كما هو — لا شاشة اتصال", async () => {
    sessionMocks.state.failed = true;
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    serviceMocks.projects.mockResolvedValue([]);
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByText("أحمد الخطيب")).toBeTruthy());
    expect(screen.queryByTestId("network-connection-failed")).toBeNull();
  });

  it("فشل قراءة المشاريع لا يحول الداخل إلى زائر (فصل خطأ المشاريع عن حالة الدخول)", async () => {
    sessionMocks.state.session = { authenticated: true };
    serviceMocks.profile.mockResolvedValue({ profile: profile() });
    serviceMocks.projects.mockRejectedValue(new Error("projects down"));
    render(<DriverPublicProfilePage driverProfileId="d1" />);
    await waitFor(() => expect(screen.getByText("أحمد الخطيب")).toBeTruthy());
    expect(screen.queryByTestId("network-connection-failed")).toBeNull();
    expect(serviceMocks.profile).toHaveBeenCalledWith("d1", null);
  });
});
