/** @vitest-environment jsdom */
/**
 * O-10 «تفاصيل الحجز» + O-11.1 + G-09 (خطة التسليم 3ب): بطاقات الحالات،
 * وقسم السائق بلوحته (قرار 17)، وقرار السعر وافق/رفض، والإلغاء بوضعيّه —
 * قبل الرد بلا سبب وبعده بسبب (قرار 11)، والسجل الدائم.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingDetailPage } from "@/pages/delivery/BookingDetailPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/bookings/b1",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  booking: vi.fn(),
  projects: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchBooking: serviceMocks.booking,
    fetchDeliveryV2Projects: serviceMocks.projects,
    approveBookingPrice: serviceMocks.approve,
    rejectBookingPrice: serviceMocks.reject,
    cancelBooking: serviceMocks.cancel,
  };
});

const booking = (overrides: Record<string, unknown> = {}) => ({
  bookingId: "b1",
  bookingNo: 7,
  status: "awaiting_price_approval",
  needType: "deliver_to_customer",
  fullDay: false,
  draft: {
    from: { governorate: "عمان", area: "ماركا", description: "" },
    to: { governorate: "الزرقاء", area: "الهاشمية", description: "" },
    contactPerson: { name: "أحمد", phone: "0791234567" },
    load: { loadClass: null, weightBand: null, pieceCount: 2, description: null },
    cod: null,
    notes: "غرض حساس",
  },
  readyFrom: 1,
  arrivalStart: 2,
  arrivalEnd: 3,
  pickupAt: null,
  offeredFareMinor: "4000",
  agreedFareMinor: null,
  codAmountMinor: null,
  codFareMode: null,
  modifiedAt: null,
  apologyReason: null,
  createdAt: 1,
  /* ديليفري v2 — الجزء 3ج: أشكال التنفيذ والمال والحالة المشتقة وصلت
   * السلك مع الطبقة الثانية — القالب هنا يتبع العقد الجديد. */
  noShowSettled: false,
  execution: {
    pickupRecordedAt: null,
    deliveredAt: null,
    failedAt: null,
    failureReason: null,
    returnedAt: null,
    notCompletedReason: null,
    statusReason: null,
    noShowReportedAt: null,
    noShowObjectedAt: null,
    noShowSettledAt: null,
    closedAt: null,
    closedKind: null,
    adminNote: null,
  },
  money: {
    receivedMinor: null,
    notReceivedReason: null,
    recordedBy: null,
    handedAt: null,
    confirmedAt: null,
    netMinor: null,
  },
  counterpart: {
    kind: "driver",
    displayName: "أحمد الخطيب",
    phone: "962790123456",
    driverProfileId: "drv-1",
    driverNo: 1042,
    plateNo: "12-34567",
    projectName: null,
  },
  events: [
    { id: 1, actorKind: "owner", eventType: "created", detailJson: null, createdAt: 1 },
    { id: 2, actorKind: "driver", eventType: "offered_price", detailJson: null, createdAt: 2 },
  ],
  fullDayOverlap: null,
  /* 4أ — G-08: لا اقتراح مفتوح في العقد الافتراضي للاختبارات. */
  openProposal: null,
  driverStatus: "approved",
  ...overrides,
  // الحالة المشتقة تتبع المخزنة ما لم يُتجاوزها الاختبار (الخادم يحسبها).
  effectiveStatus:
    (overrides.effectiveStatus as string | undefined) ??
    (overrides.status as string | undefined) ??
    "awaiting_price_approval",
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("O-10 تفاصيل الحجز", () => {
  it("بانتظار موافقة السعر: بطاقة «يطلب … 4000 د» بقراري وافق/ارفض، والسجل الدائم والملاحظة والسعر", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.booking.mockResolvedValue({ booking: booking() });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() =>
      expect(screen.getByTestId("o10-card-price").textContent).toContain("يطلب أحمد الخطيب 4.000 د"),
    );
    expect(screen.getByTestId("o10-price-approve").textContent).toBe("وافق");
    expect(screen.getByTestId("o10-price-reject").textContent).toBe("ارفض السعر");
    expect(screen.getByText("الحجز 7")).toBeTruthy();
    expect(screen.getByTestId("o10-fare").textContent).toBe("4.000 د");
    expect(screen.getByTestId("o10-route").textContent).toContain("عمان ← الزرقاء");
    expect(screen.getByTestId("o10-log").textContent).toContain("offered_price");
    expect(screen.getByTestId("o10-detail").textContent).toContain("غرض حساس");
  });

  it("«وافق» على السعر يستدعي الخادم ثم يعيد التحميل", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.booking.mockResolvedValue({ booking: booking() });
    serviceMocks.approve.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-price-approve")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o10-price-approve"));
    await waitFor(() => expect(serviceMocks.approve).toHaveBeenCalledWith("b1", "p1"));
  });

  it("«ارفض السعر» يفتح ورقة O-11.1 بنصها ويؤكد الرفض عبر الخادم", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.booking.mockResolvedValue({ booking: booking() });
    serviceMocks.reject.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-price-reject")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o10-price-reject"));
    await waitFor(() => expect(screen.getByTestId("o11-sheet")).toBeTruthy());
    expect(screen.getByText("هل ترفض السعر؟")).toBeTruthy();
    expect(screen.getByTestId("o11-sheet").textContent).toContain("سيُلغى الطلب، ويصل أحمد الخطيب إشعار.");
    fireEvent.click(screen.getByTestId("o11-confirm"));
    await waitFor(() => expect(serviceMocks.reject).toHaveBeenCalledWith("b1", "p1"));
  });

  it("بانتظار السائق: بطاقة الطلب والغاء بوضع «قبل الرد» بلا سبب (قرار 11)", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.booking.mockResolvedValue({ booking: booking({ status: "awaiting_driver" }) });
    serviceMocks.cancel.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() =>
      expect(screen.getByTestId("o10-card-awaiting").textContent).toContain("طلبك لدى أحمد الخطيب"),
    );
    expect(screen.getByTestId("o10-card-awaiting").textContent).toContain("ينتهي الطلب");
    expect(screen.getByTestId("o10-modify").textContent).toBe("عدّل الطلب");
    fireEvent.click(screen.getByTestId("o10-modify"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/booking/new?project=p1&booking=b1");
    fireEvent.click(screen.getByTestId("o10-cancel"));
    await waitFor(() => expect(screen.getByTestId("g09-sheet")).toBeTruthy());
    expect(screen.getByText("هل تلغي الطلب؟")).toBeTruthy();
    expect(screen.getByTestId("g09-sheet").textContent).toContain("سيُلغى الطلب، ويصل أحمد الخطيب إشعار.");
    fireEvent.click(screen.getByTestId("g09-confirm"));
    await waitFor(() =>
      expect(serviceMocks.cancel).toHaveBeenCalledWith("b1", "p1", "before_reply", undefined),
    );
  });

  it("مؤكد: لوحة السائق بلوحتها و«ألغِ الحجز» بوضع «بعد التأكيد» بسبب (G-09)", async () => {
    /* ديليفري v2 — الجزء 3ج: السبب بعد التأكيد اختيار من قائمة 11.2
     * (reasonKey) — العقد الجديد للورقة. */
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.booking.mockResolvedValue({
      booking: booking({
        status: "confirmed",
        agreedFareMinor: "4000",
        pickupAt: Date.now() + 24 * 60 * 60 * 1000,
      }),
    });
    serviceMocks.cancel.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-plate").textContent).toContain("12-34567"));
    fireEvent.click(screen.getByTestId("o10-cancel"));
    await waitFor(() => expect(screen.getByTestId("g09-sheet")).toBeTruthy());
    fireEvent.click(screen.getByTestId("reason-schedule_changed").querySelector("input")!);
    fireEvent.click(screen.getByTestId("g09-confirm"));
    await waitFor(() =>
      expect(serviceMocks.cancel).toHaveBeenCalledWith("b1", "p1", "after_confirm", "schedule_changed"),
    );
  });
});
