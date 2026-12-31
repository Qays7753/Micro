/** @vitest-environment jsdom */
/**
 * O-09 «حجوزاتي» (خطة التسليم 3ب): قسم «بانتظار قرارك» بقراريه المباشرين
 * (وافق/اعرض)، وصفوف القادمة والمنتهية، والبحث بنتيجته، وشريط إيقاف
 * المشروع (O-16)، وحالة «لا مشروع» الصادقة.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyBookingsPage } from "@/pages/delivery/MyBookingsPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/bookings",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

/* M-16 (أمر 27/12/2026): الصفحة تقرأ مشروع الجلسة الواحد (M-06) بدل جلب
 * قائمة المشاريع وتخمين الأول — المحاكاة صارت جلسة تحمل project. */
const sessionMocks = vi.hoisted(() => ({
  session: {
    authenticated: true,
    project: { id: "p1", name: "مشروعي", manageReady: false },
  } as Record<string, unknown>,
  loading: false,
  failed: false,
  refresh: vi.fn(),
}));

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks,
}));

const serviceMocks = vi.hoisted(() => ({
  bookings: vi.fn(),
  approve: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchOwnerBookings: serviceMocks.bookings,
    approveBookingPrice: serviceMocks.approve,
  };
});

const row = (overrides: Record<string, unknown> = {}) => ({
  bookingId: "b1",
  bookingNo: 7,
  status: "awaiting_driver",
  needType: "deliver_to_customer",
  fullDay: false,
  fromGovernorate: "عمان",
  toGovernorate: "الزرقاء",
  readyFrom: 1,
  arrivalStart: 2,
  arrivalEnd: 3,
  pickupAt: null,
  offeredFareMinor: "3500",
  agreedFareMinor: null,
  codAmountMinor: null,
  modifiedAt: null,
  createdAt: 1,
  driverName: "أحمد الخطيب",
  projectName: null,
  ...overrides,
});

const view = (overrides: Record<string, unknown> = {}) => ({
  waitingDecision: [],
  upcoming: [],
  ended: [],
  matched: null,
  suspension: { suspended: false, reason: null, suspendedAt: null },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("O-09 حجوزاتي", () => {
  it("«بانتظار قرارك» بقراريه (وافق/اعرض) والصف يحمل الاسم والحالة والمسار والسعر", async () => {
    serviceMocks.bookings.mockResolvedValue(
      view({
        waitingDecision: [row()],
        ended: [row({ bookingId: "b2", status: "cancelled", driverName: "سالم" })],
      }),
    );
    render(<MyBookingsPage />);
    await waitFor(() => expect(screen.getByTestId("o09-waiting").textContent).toContain("بانتظار قرارك (1)"));
    const rows = screen.getAllByTestId("o09-row");
    expect(rows[0].textContent).toContain("أحمد الخطيب · بانتظار رد السائق");
    expect(rows[0].textContent).toContain("عمان ← الزرقاء");
    expect(rows[0].textContent).toContain("3.500 د");
    expect(screen.getByTestId("o09-approve").textContent).toBe("وافق");
    expect(screen.getByTestId("o09-show").textContent).toBe("اعرض");
    expect(screen.getByTestId("o09-ended").textContent).toContain("المنتهية (1)");
    expect(rows[1].textContent).toContain("سالم · ملغى");
  });

  it("«وافق» يستدعي قرار السعر عبر الخادم ثم يعيد التحميل", async () => {
    serviceMocks.bookings.mockResolvedValue(
      view({ waitingDecision: [row({ status: "awaiting_price_approval", agreedFareMinor: "4000" })] }),
    );
    serviceMocks.approve.mockResolvedValue(undefined);
    render(<MyBookingsPage />);
    await waitFor(() => expect(screen.getByTestId("o09-approve")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o09-approve"));
    await waitFor(() => expect(serviceMocks.approve).toHaveBeenCalledWith("b1", "p1"));
    expect(serviceMocks.bookings).toHaveBeenCalledTimes(2);
  });

  it("شريط إيقاف المشروع O-16 يظهر بسببه في الحجوزات", async () => {
    serviceMocks.bookings.mockResolvedValue(
      view({ suspension: { suspended: true, reason: "سفر", suspendedAt: 1 } }),
    );
    render(<MyBookingsPage />);
    await waitFor(() =>
      expect(screen.getByTestId("o09-bookings").textContent).toContain("أُوقف حجز التوصيل"),
    );
    expect(screen.getByTestId("o09-bookings").textContent).toContain("سفر");
  });

  it("البحث يستعلم بالقيمة ويعرض حالة الفراغ بلا نتائج", async () => {
    serviceMocks.bookings.mockResolvedValue(view({ matched: [] }));
    render(<MyBookingsPage />);
    await waitFor(() => expect(screen.getByTestId("o09-search")).toBeTruthy());
    fireEvent.change(screen.getByTestId("o09-search"), { target: { value: "99" } });
    await waitFor(() => expect(serviceMocks.bookings).toHaveBeenLastCalledWith("p1", "99"));
    await waitFor(() => expect(screen.getByText(/لا توجد حجوزات تطابق/)).toBeTruthy());
  });

  it("لا مشروع للمتصل: حالة «لا توجد حجوزات…» الصادقة", async () => {
    sessionMocks.session = { authenticated: true, project: null };
    render(<MyBookingsPage />);
    await waitFor(() => expect(screen.getByTestId("o09-empty")).toBeTruthy());
    expect(screen.getByText("لا توجد حجوزات. اختر سائقاً واحجز أول توصيلة.")).toBeTruthy();
  });
});

describe("O-09 حجوزاتي — حالات M-23 (أمر phase4-final)", () => {
  /* الاختبار السابق (لا مشروع) يفرّغ الجلسة ولا يعيدها — أعِدها هنا. */
  beforeEach(() => {
    sessionMocks.session = {
      authenticated: true,
      project: { id: "p1", name: "مشروعي", manageReady: false },
    };
  });

  it("أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة المحاولة تظهر البيانات", async () => {
    /* الطلب الأول معلّق بيدنا — التحميل يظهر ويبقى حتى نرفض اليد. */
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    serviceMocks.bookings
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(view({ waitingDecision: [row()] }));
    render(<MyBookingsPage />);
    /* التحميل: مكوّن التحميل ولا رسالة خطأ بعد الفتح مباشرة. */
    expect(screen.getByTestId("o09-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل: خطأ بالكتالوج مع إعادة المحاولة. */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("o09-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("o09-bookings")).toBeTruthy());
    expect(screen.getByTestId("o09-row").textContent).toContain("أحمد الخطيب");
  });

  it("فشل القبول يظهر خطأً — لا نجاحاً صامتاً ولا مسح للقائمة", async () => {
    serviceMocks.bookings.mockResolvedValue(view({ waitingDecision: [row()] }));
    serviceMocks.approve.mockRejectedValueOnce(new Error("boom"));
    render(<MyBookingsPage />);
    await waitFor(() => expect(screen.getByTestId("o09-bookings")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o09-approve"));
    await waitFor(() => expect(screen.getByTestId("o09-approve-error")).toBeTruthy());
    /* القائمة الظاهرة باقية عند فشل الفعل. */
    expect(screen.getByTestId("o09-bookings")).toBeTruthy();
    expect(screen.getByTestId("o09-row").textContent).toContain("أحمد الخطيب");
  });
});
