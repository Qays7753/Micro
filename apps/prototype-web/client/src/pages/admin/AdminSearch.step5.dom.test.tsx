/** @vitest-environment jsdom */
/**
 * لوحة الإدارة — الخطوة 5 (أ.6/أ.13/أ.11 البند 5):
 *  - حقل البحث في الشريط العلوي: في كل شاشة إدارة (الإطار يقدمه)،
 *    والاختصار «/» يركّز عليه (ولا يخطفه داخل حقل آخر)، والقائمة
 *    المنسدلة بأقسامها الثلاثة، والتنقل بالأسهم، وEnter يفتح الأولى.
 *  - الحالات الصادقة: «اكتب 3 أحرف على الأقل.» و«لا نتائج لـ"{المدخل}".».
 *  - صفحة الشخص: البيانات (الاسم والإيميل والهاتف وتاريخ التسجيل وحالة
 *    الحساب) والصفات الثلاث وروابطها (المشروع، وسجل السائق، وإعلانات
 *    المورد كل صف يفتح عرض الإعلان)، ورابط «سجله»، وأزرار الإيقاف
 *    الثلاثة وورقة السبب (بلا سبب لا زر)، وحساب الإدارة موجز.
 *  - عرض الحجز للقراءة بلا شريط قرار (أ.11 البند 5) وعرض الإعلان
 *    المركز من مراجعة السوق مع «أوقف الإعلان»/«أعد الإعلان».
 *  - الروابط المباشرة داخل الإطار (أ.13): /admin/people/:id و
 *    /admin/delivery/bookings/:bookingNo و/admin/market/review/listing/:id.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { AdminRouter } from "@/app/AdminRouter";
import AdminPersonPage from "@/pages/admin/AdminPersonPage";
import AdminBookingViewPage from "@/pages/admin/AdminBookingViewPage";
import { useNetworkSession } from "@/app/useNetworkSession";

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

function navigateTo(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/* شخص بصفاته الثلاث — كما تعيده نقطة الشخص. */
const FULL_PERSON = {
  identity: {
    identityId: "idt-person-1",
    displayName: "شخص الصفات الثلاث",
    email: "person@example.test",
    phone: "962790000010",
    createdAt: 1_760_000_000_000,
    suspended: false,
    suspendedAt: null,
  },
  driver: { profileId: "drv-1", driverNo: 1042, status: "approved" },
  supplier: { profileId: "sup-1", status: "active" },
  projects: [{ id: "prj-1", name: "مشروع الشخص", deliverySuspended: false }],
  listings: [{ id: "lst_read_1", title: "إعلان الشخص", status: "approved_for_publish" }],
};

const SEARCH_RESPONSE = {
  query: "بحث",
  parsed: { kind: "name" },
  people: [
    {
      identityId: "idt-person-1",
      displayName: "شخص الصفات الثلاث",
      email: "person@example.test",
      isAdmin: false,
      suspended: false,
      line: "سائق 1042 · مورد",
      exact: false,
    },
  ],
  bookings: [
    {
      bookingNo: 20931,
      bookingId: "bkg_1",
      status: "with_driver",
      projectName: "مشروع الشخص",
      driverName: "سائق التوصيل",
      openCaseId: null,
    },
  ],
  listings: [{ listingId: "lst_read_1", title: "إعلان الشخص", status: "approved_for_publish" }],
  computedAt: 1_760_000_100_000,
};

const BOOKING_VIEW = {
  booking: {
    bookingId: "bkg_1",
    bookingNo: 20931,
    status: "with_driver",
    needType: "deliver_to_customer",
    fullDay: false,
    projectName: "مشروع الشخص",
    agreedFareMinor: "3000",
    offeredFareMinor: "3000",
    codAmountMinor: null,
    codReceivedMinor: null,
    codHandedAt: null,
    codConfirmedAt: null,
    netMinor: null,
    notCompletedReason: null,
    readyFrom: 1_760_100_000_000,
    arrivalStart: 1_760_100_000_000,
    arrivalEnd: 1_760_100_000_000,
    pickupAt: null,
    payloadJson: JSON.stringify({
      draft: {
        from: { governorate: "عمان", area: "ماركا", description: null },
        to: { governorate: "الزرقاء", area: "وسط البلد", description: null },
        load: { loadClass: "small", pieceCount: 2, description: "كراتين" },
      },
    }),
    adminNote: null,
  },
  owner: { identityId: "idt-owner", name: "صاحب المشروع", phone: "962790000002" },
  driver: {
    identityId: "idt-person-1",
    profileId: "drv-1",
    driverNo: 1042,
    name: "شخص الصفات الثلاث",
    phone: "962790000010",
  },
  openCase: null,
};

const LISTING_VIEW = {
  listing: {
    id: "lst_read_1",
    title: "إعلان الشخص",
    status: "approved_for_publish",
    revisionStatus: "none",
    publishedAt: 1_759_000_000_000,
    workCopyJson: JSON.stringify({
      title: "إعلان الشخص",
      category: "packaging",
      governorate: "عمان",
      description: "وصف الإعلان للقراءة.",
      contactType: "phone",
      pricing: { mode: "fixed", priceMicroJod: "1500000" },
      quantity: { unit: "حبة", minQuantityMilli: "1000" },
    }),
    supplierProfileId: "sup-1",
    supplierStatus: "active",
  },
};

function mockApi() {
  apiMocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/admin/search?")) return SEARCH_RESPONSE;
    if (path.startsWith("/api/admin/people/")) return FULL_PERSON;
    if (path.startsWith("/api/admin/booking-view/")) return BOOKING_VIEW;
    if (path.startsWith("/api/admin/listing-view/")) return LISTING_VIEW;
    if (path.startsWith("/api/admin/awaiting")) return { rows: [], failed: [] };
    if (path.startsWith("/api/market/review/queue")) {
      return { profiles: [], listings: [], media: [], reports: [] };
    }
    if (path.startsWith("/api/market/review/listing/") && init?.method === "POST") {
      return { ok: true };
    }
    if (path.startsWith("/api/market/")) return { categories: [], opsCounts: null };
    if (path.startsWith("/api/admin/panel/") && init?.method === "POST") {
      return { ok: true };
    }
    throw new Error(`unexpected api path in test: ${path}`);
  });
}

async function mountRouter(path = "/admin") {
  navigateTo(path);
  render(
    <React.Fragment>
      <AdminRouter />
    </React.Fragment>,
  );
  await screen.findByTestId("admin-search-input");
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseNetworkSession.mockReturnValue(sessionState());
  mockApi();
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  window.history.pushState({}, "", "/");
});

describe("حقل البحث في الشريط العلوي (أ.6)", () => {
  it("الحقل في كل شاشة إدارة، والاختصار «/» يركّز عليه ولا يخطفه من حقل آخر", async () => {
    await mountRouter("/admin");
    /* الحقل ظاهر في شاشة «بانتظارك». */
    expect(screen.getByTestId("admin-search-input")).toBeTruthy();
    /* «/» يركّز الحقل. */
    fireEvent.keyDown(document.body, { key: "/" });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("admin-search-input"));
    });
    /* داخل حقل آخر لا يُخطف التركيز. */
    const searchInput = screen.getByTestId("admin-search-input") as HTMLInputElement;
    searchInput.blur();
    const other = document.createElement("input");
    document.body.appendChild(other);
    other.focus();
    fireEvent.keyDown(other, { key: "/" });
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("القائمة المنسدلة بأقسامها الثلاثة، والتنقل بالأسهم، وEnter يفتح الأولى", async () => {
    await mountRouter("/admin");
    const input = screen.getByTestId("admin-search-input");
    fireEvent.change(input, { target: { value: "شخص الصفات" } });
    /* الأقسام الثلاثة بأسمائها وصفوفها (بعد تهدئة 250 مللي). */
    expect(await screen.findByText("أشخاص", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText("حجوزات")).toBeTruthy();
    expect(screen.getByText("إعلانات")).toBeTruthy();
    const options = await screen.findAllByTestId("admin-search-option");
    expect(options).toHaveLength(3);
    /* التنفيذ بالأسهم: الصف الأول مفعّل، والسهم ينتقل للثاني. */
    expect(options[0].getAttribute("data-active")).toBe("true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() => {
      const refreshed = screen.getAllByTestId("admin-search-option");
      expect(refreshed[1].getAttribute("data-active")).toBe("true");
    });
    /* Enter يفتح المفعّل — عدنا بالسهم إلى الصف الأول: صفحة الشخص. */
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/people/idt-person-1");
    });
    expect(await screen.findByTestId("admin-person-page")).toBeTruthy();
  });

  it("الحجوزات والإعلانات تفتح شاشاتها: عرض الحجز بلا حالة إدارية، وعرض الإعلان المركز", async () => {
    await mountRouter("/admin");
    const input = screen.getByTestId("admin-search-input");
    fireEvent.change(input, { target: { value: "شخص الصفات" } });
    await screen.findAllByTestId("admin-search-option", {}, { timeout: 3000 });
    /* السهم إلى قسم الحجوزات ثم Enter: الحجز بلا حالة إدارية → عرض
     * الحجز للقراءة (لا شاشة A-09). */
    const inputAgain = screen.getByTestId("admin-search-input");
    fireEvent.keyDown(inputAgain, { key: "ArrowDown" });
    fireEvent.keyDown(inputAgain, { key: "Enter" });
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/delivery/bookings/20931");
    });
    expect(await screen.findByTestId("admin-booking-view")).toBeTruthy();
    /* الإعلان: العرض المركز من مراجعة السوق. */
    const searchAfter = screen.getByTestId("admin-search-input");
    fireEvent.change(searchAfter, { target: { value: "إعلان" } });
    const listingOptions = await screen.findAllByTestId("admin-search-option", {}, { timeout: 3000 });
    fireEvent.click(listingOptions[listingOptions.length - 1]);
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/market/review/listing/lst_read_1");
    });
    expect(await screen.findByTestId("admin-listing-read")).toBeTruthy();
  });

  it("الحالات الصادقة: المدخل القصير ولا نتائج", async () => {
    await mountRouter("/admin");
    const input = screen.getByTestId("admin-search-input");
    /* نص أقصر من 3 أحرف: نص الحالة وحده — لا طلب. */
    fireEvent.change(input, { target: { value: "قس" } });
    expect(await screen.findByTestId("admin-search-short", {}, { timeout: 3000 })).toBeTruthy();
    /* لا نتائج: أقسام فارغة → نص الحالة. */
    apiMocks.apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/admin/search?")) {
        return { ...SEARCH_RESPONSE, people: [], bookings: [], listings: [] };
      }
      if (path.startsWith("/api/admin/awaiting")) return { rows: [], failed: [] };
      if (path.startsWith("/api/market/review/queue")) {
        return { profiles: [], listings: [], media: [], reports: [] };
      }
      if (path.startsWith("/api/market/")) return { categories: [], opsCounts: null };
      throw new Error(`unexpected api path in test: ${path}`);
    });
    fireEvent.change(input, { target: { value: "لا شيء يطابق هذا إطلاقاً" } });
    expect(await screen.findByTestId("admin-search-empty", {}, { timeout: 3000 })).toBeTruthy();
  });
});

describe("صفحة الشخص (أ.6)", () => {
  it("البيانات والصفات الثلاث وروابطها ورابط «سجله»", async () => {
    await mountRouter("/admin/people/idt-person-1");
    expect(await screen.findByTestId("admin-person-page")).toBeTruthy();
    /* البيانات: الاسم والإيميل والهاتف وتاريخ التسجيل وحالة الحساب. */
    expect(screen.getAllByText("شخص الصفات الثلاث").length).toBeGreaterThan(0);
    expect(screen.getByText("person@example.test")).toBeTruthy();
    expect(screen.getByText("962790000010")).toBeTruthy();
    expect(screen.getByTestId("admin-person-account-status").textContent).toBe("نشط");
    /* صاحب مشروع: اسم المشروع ودوره ورابط «حجز التوصيل للمشروع». */
    expect(screen.getByText("مشروع الشخص · صاحب المشروع")).toBeTruthy();
    expect(screen.getByTestId("admin-person-project-link")).toBeTruthy();
    /* سائق: «السائق 1042 · {الحالة}» ورابط «سجل السائق». */
    expect(screen.getByText("السائق 1042 · نشط")).toBeTruthy();
    expect(screen.getByTestId("admin-person-driver-log")).toBeTruthy();
    /* مورد: حالته وإعلاناته — كل صف يفتح عرض الإعلان. */
    expect(screen.getByText("المورد · فعّال")).toBeTruthy();
    const listingRow = screen.getByTestId("admin-person-listing-row");
    fireEvent.click(listingRow);
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/market/review/listing/lst_read_1");
    });
  });

  it("رابط «سجله» يفتح السجل مفلتراً بالشخص، ومؤشر الفلتر ظاهر", async () => {
    navigateTo("/admin/people/idt-person-1");
    render(<AdminPersonPage />);
    expect(await screen.findByTestId("admin-person-log")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-person-log"));
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/audit");
      expect(window.location.search).toContain("person=idt-person-1");
    });
    /* طلب القراءة يحمل الفلتر ومؤشره ظاهر — مع الإطار المصير على المسار الجديد. */
    cleanup();
    await mountRouter("/admin/audit?person=idt-person-1");
    await screen.findByTestId("admin-audit-page");
    await waitFor(() => {
      const call = apiMocks.apiFetch.mock.calls.find(
        args => typeof args[0] === "string" && (args[0] as string).startsWith("/api/admin/audit"),
      );
      expect(call).toBeDefined();
      expect(call![0] as string).toContain("person=idt-person-1");
    });
    expect(await screen.findByTestId("admin-audit-person-filter")).toBeTruthy();
  });

  it("أزرار الإيقاف وورقة السبب: بلا سبب لا زر قرار، وبالسبب القرار يسجل وتتحدث الصفحة", async () => {
    navigateTo("/admin/people/idt-person-1");
    render(<AdminPersonPage />);
    expect(await screen.findByTestId("admin-person-suspend-open")).toBeTruthy();
    /* «أوقف السائق» يفتح تدفق A-07 نفسه بشاشته. */
    fireEvent.click(screen.getByTestId("admin-person-driver-suspend-open"));
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/delivery/drivers/drv-1/suspend");
    });
    cleanup();
    navigateTo("/admin/people/idt-person-1");
    render(<AdminPersonPage />);
    await screen.findByTestId("admin-person-suspend-open");
    /* «أوقفه في السوق» و«أوقف الحساب» ورقة سبب إلزامية. */
    fireEvent.click(screen.getByTestId("admin-person-market-suspend-open"));
    const sheet = await screen.findByTestId("admin-person-sheet");
    expect(sheet).toBeTruthy();
    const confirm = screen.getByTestId("admin-person-confirm") as HTMLButtonElement;
    /* بلا سبب: الزر معطّل وتحت الحقل «اكتب السبب.». */
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText("اكتب السبب.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("admin-person-reason"), { target: { value: "سبب اختبار" } });
    await waitFor(() => {
      expect((screen.getByTestId("admin-person-confirm") as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId("admin-person-confirm"));
    await waitFor(() => {
      const call = apiMocks.apiFetch.mock.calls.find(
        args =>
          typeof args[0] === "string" && (args[0] as string).startsWith("/api/market/review/profile/sup-1"),
      );
      expect(call).toBeDefined();
    });
    /* بعد القرار: الصفحة تتحدث والإشعار ظاهر. */
    expect(await screen.findByTestId("admin-person-decided")).toBeTruthy();
  });

  it("حساب الإدارة: الاسم و«مدير» فقط", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/admin/people/")) return { isAdmin: true, displayName: "قيس الإدارة" };
      if (path.startsWith("/api/admin/awaiting")) return { rows: [], failed: [] };
      throw new Error(`unexpected api path in test: ${path}`);
    });
    await mountRouter("/admin/people/idt-admin");
    expect(await screen.findByTestId("admin-person-admin")).toBeTruthy();
    expect(screen.getByText("مدير")).toBeTruthy();
    expect(screen.queryByTestId("admin-person-facts")).toBeNull();
    expect(screen.queryByTestId("admin-person-suspend-open")).toBeNull();
  });
});

describe("عرض الحجز للقراءة وعرض الإعلان المركز (أ.6/أ.11 البند 5)", () => {
  it("الحجز الذي ليس لدى الإدارة: الشاشة نفسها بلا شريط قرار، وللحجز حالة تعود برابطها", async () => {
    navigateTo("/admin/delivery/bookings/20931");
    render(<AdminBookingViewPage />);
    expect(await screen.findByTestId("admin-booking-view")).toBeTruthy();
    /* الطرفان والمسار والغرض — شاشة A-09 نفسها للقراءة. */
    expect(screen.getByText("صاحب المشروع")).toBeTruthy();
    expect(screen.getByTestId("admin-booking-view-driver").textContent).toContain("شخص الصفات الثلاث");
    expect(screen.getByTestId("admin-booking-view-driver").textContent).toContain("السائق 1042");
    expect(screen.getByText("عمان → الزرقاء")).toBeTruthy();
    expect(screen.getByTestId("admin-booking-view-money")).toBeTruthy();
    /* بلا شريط قرار: لا أزرار قرارات A-09. */
    expect(screen.queryByTestId("a09-actions")).toBeNull();
    expect(screen.queryByTestId("a09-close-booking-open")).toBeNull();
    expect(screen.queryByTestId("a09-notify-driver")).toBeNull();
    expect(screen.queryByTestId("admin-booking-view-case")).toBeNull();
    /* ومع حالة إدارية مفتوحة: الرابط إليها يظهر (فتح جديد للشاشة). */
    cleanup();
    apiMocks.apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/admin/booking-view/")) {
        return { ...BOOKING_VIEW, openCase: { caseId: "ac-9", kind: "report" } };
      }
      if (path.startsWith("/api/admin/awaiting")) return { rows: [], failed: [] };
      throw new Error(`unexpected api path in test: ${path}`);
    });
    navigateTo("/admin/delivery/bookings/20931");
    render(<AdminBookingViewPage />);
    expect(await screen.findByTestId("admin-booking-view-case")).toBeTruthy();
    expect(screen.getByTestId("admin-booking-view-case-link")).toBeTruthy();
  });

  it("ثغورة الخطوة 5: «إلغي الحجز» للجاري — ورقة سبب إلزامية والقرار يسجل والصفحة تتحدث", async () => {
    /* الحجز في حالة جارية (موطمأٍ) من الثلاث التي يعمل عليها الإلغاء خادمياً. */
    apiMocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/admin/booking-view/")) {
        return { ...BOOKING_VIEW, booking: { ...BOOKING_VIEW.booking, status: "confirmed" } };
      }
      if (path.startsWith("/api/admin/panel/delivery/requests/") && init?.method === "POST") {
        return { ok: true };
      }
      if (path.startsWith("/api/admin/awaiting")) return { rows: [], failed: [] };
      throw new Error(`unexpected api path in test: ${path}`);
    });
    navigateTo("/admin/delivery/bookings/20931");
    render(<AdminBookingViewPage />);
    expect(await screen.findByTestId("admin-booking-view")).toBeTruthy();
    /* الحجز جارٍ — زر الإلغاء ظاهر. */
    const openButton = await screen.findByTestId("admin-booking-cancel-open");
    fireEvent.click(openButton);
    const sheet = await screen.findByTestId("admin-booking-cancel-sheet");
    expect(sheet).toBeTruthy();
    const confirm = screen.getByTestId("admin-booking-cancel-confirm") as HTMLButtonElement;
    /* بلا سبب: الزر معطلً وتحت الحقل «اكتب السبب.» */
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText("اكتب السبب.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("admin-booking-cancel-reason"), { target: { value: "سبب إلغاء" } });
    await waitFor(() => {
      expect((screen.getByTestId("admin-booking-cancel-confirm") as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId("admin-booking-cancel-confirm"));
    await waitFor(() => {
      const call = apiMocks.apiFetch.mock.calls.find(
        args =>
          typeof args[0] === "string" &&
          (args[0] as string).startsWith("/api/admin/panel/delivery/requests/bkg_1/admin-cancel") &&
          (args[1] as RequestInit | undefined)?.method === "POST",
      );
      expect(call).toBeDefined();
    });
    /* بعد القرار: إشعار النجاح والورقة مغلقة. */
    expect(await screen.findByTestId("admin-booking-view-decided")).toBeTruthy();
    expect(screen.queryByTestId("admin-booking-cancel-sheet")).toBeNull();
  });

  it("عرض الإعلان المركز: للقراءة مع حالته وإجراء «أوقف الإعلان» بسبب إلزامي", async () => {
    await mountRouter("/admin/market/review/listing/lst_read_1");
    /* الإعلان ليس في الطابور — فيُعرض للقراءة مع إجراء الإيقاف. */
    expect(await screen.findByTestId("admin-listing-read")).toBeTruthy();
    expect(screen.getByText("إعلان الشخص")).toBeTruthy();
    expect(screen.getByTestId("admin-listing-read-status").textContent).toContain("منشور");
    const suspend = screen.getByTestId("admin-listing-suspend") as HTMLButtonElement;
    expect(suspend.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-listing-read-reason"), { target: { value: "سبب الإيقاف" } });
    await waitFor(() => {
      expect((screen.getByTestId("admin-listing-suspend") as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId("admin-listing-suspend"));
    await waitFor(() => {
      const call = apiMocks.apiFetch.mock.calls.find(
        args =>
          typeof args[0] === "string" &&
          (args[0] as string).startsWith("/api/market/review/listing/lst_read_1") &&
          (args[1] as RequestInit | undefined)?.method === "POST",
      );
      expect(call).toBeDefined();
    });
  });
});
