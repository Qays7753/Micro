/** @vitest-environment jsdom */
/**
 * O-10 «تفاصيل الحجز» + O-11.1 + G-09 (خطة التسليم 3ب): بطاقات الحالات،
 * وقسم السائق بلوحته (قرار 17)، وقرار السعر وافق/رفض، والإلغاء بوضعيّه —
 * قبل الرد بلا سبب وبعده بسبب (قرار 11)، والسجل الدائم.
 * 4أ: G-08 إنشاء الاقتراح وقسم المفتوح بردّه (وافق يطبّق/ارفض بتأكيد)،
 * وسطر «اقترح {الطرف} {المبلغ} د.» تحت الأجرة، وO-13 «للسائق نفسه أم
 * لسائق آخر؟» من بطاقة «احجز الطلب نفسه» للحالات النهائية.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  approve: vi.fn(),
  reject: vi.fn(),
  cancel: vi.fn(),
  createProposal: vi.fn(),
  answerProposal: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchBooking: serviceMocks.booking,
    approveBookingPrice: serviceMocks.approve,
    rejectBookingPrice: serviceMocks.reject,
    cancelBooking: serviceMocks.cancel,
    createProposal: serviceMocks.createProposal,
    answerProposal: serviceMocks.answerProposal,
  };
});

/* M-16 (أمر 27/12/2026): معرّف المشروع يعود مع بيانات الحجز (projectId)
 * — الأزرار تعمل على مشروع ذلك الحجز. */
const booking = (overrides: Record<string, unknown> = {}) => ({
  bookingId: "b1",
  bookingNo: 7,
  projectId: "p1",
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
  /* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): اسما الفاعلين لأسطر السجل. */
  driverName: "أحمد الخطيب",
  projectName: "مشروع قيس",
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
    { id: 1, actorKind: "owner", eventType: "request_sent", detailJson: null, createdAt: 1 },
    {
      id: 2,
      actorKind: "driver",
      eventType: "driver_approved",
      detailJson: JSON.stringify({ priceMinor: "4500", pickupAt: 3, confirmedDirectly: false }),
      createdAt: 2,
    },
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
    expect(screen.getByTestId("o10-log").textContent).toContain("أُرسل الطلب");
    expect(screen.getByTestId("o10-log").textContent).toContain("وافق أحمد الخطيب مقابل 4.500 د");
    expect(screen.getByTestId("o10-detail").textContent).toContain("غرض حساس");
  });

  it("«وافق» على السعر يستدعي الخادم ثم يعيد التحميل", async () => {
    serviceMocks.booking.mockResolvedValue({ booking: booking() });
    serviceMocks.approve.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-price-approve")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o10-price-approve"));
    await waitFor(() => expect(serviceMocks.approve).toHaveBeenCalledWith("b1", "p1"));
  });

  it("«ارفض السعر» يفتح ورقة O-11.1 بنصها ويؤكد الرفض عبر الخادم", async () => {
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
    serviceMocks.booking.mockResolvedValue({ booking: booking({ status: "awaiting_driver" }) });
    serviceMocks.cancel.mockResolvedValue(undefined);
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() =>
      expect(screen.getByTestId("o10-card-awaiting").textContent).toContain("أُرسل طلبك إلى أحمد الخطيب"),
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

/* ─── 4أ — G-08 + O-13 ─────────────────────────────────────────────── */

describe("4أ — G-08 اقترح تغيير السعر أو الموعد + O-13", () => {
  it("G-08 مؤكد: زر الدخول يفتح الورقة، و«السعر» مربع + السعر الجديد يرسل اقتراح السعر عبر الخادم", async () => {
    serviceMocks.booking.mockResolvedValue({
      booking: booking({ status: "confirmed", agreedFareMinor: "4000" }),
    });
    serviceMocks.createProposal.mockResolvedValue({
      bookingId: "b1",
      fromSide: "owner",
      kind: "price",
      proposedFareMinor: "5000",
      proposedArrivalStart: null,
      proposedArrivalEnd: null,
      proposedPickupAt: null,
      expiresAt: null,
    });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-proposal-open")).toBeTruthy());
    expect(screen.getByTestId("o10-proposal-open").textContent).toBe("اقترح تغيير السعر أو الموعد");
    fireEvent.click(screen.getByTestId("o10-proposal-open"));
    await waitFor(() => expect(screen.getByTestId("g08-sheet")).toBeTruthy());
    expect(screen.getByText("اقترح تغييراً")).toBeTruthy();
    /* مربع «السعر» ثم السعر الجديد — صاحب المشروع بلا وقت جلب. */
    fireEvent.click(screen.getByTestId("g08-price-toggle").querySelector("input")!);
    fireEvent.change(screen.getByTestId("g08-new-price"), { target: { value: "5" } });
    expect(screen.getByTestId("g08-sheet").textContent).toContain("الخلاف على السعر لا يوقف التسليم");
    fireEvent.click(screen.getByTestId("g08-send"));
    await waitFor(() =>
      expect(serviceMocks.createProposal).toHaveBeenCalledWith("b1", { fareMinor: "5000" }),
    );
  });

  it("G-08 قسم الاقتراح المفتوح من السائق: الجملة والصفوف وسطر الأجرة، و«وافق» يرد عبر الخادم", async () => {
    serviceMocks.booking.mockResolvedValue({
      booking: booking({
        status: "confirmed",
        agreedFareMinor: "4000",
        openProposal: {
          fromSide: "driver",
          kind: "price",
          proposedFareMinor: "5000",
          proposedArrivalStart: null,
          proposedArrivalEnd: null,
          proposedPickupAt: null,
          createdAt: 5,
          expiresAt: null,
        },
      }),
    });
    serviceMocks.answerProposal.mockResolvedValue({ kind: "price", fromSide: "driver" });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("prop-open")).toBeTruthy());
    expect(screen.getByTestId("prop-sentence").textContent).toContain("اقترح أحمد الخطيب تغيير السعر");
    expect(screen.getByTestId("prop-rows").textContent).toContain("5 د");
    /* 2.2.2: «اقترح {الطرف} 5 د.» تحت الأجرة. */
    expect(screen.getByTestId("o10-fare-hint").textContent).toContain("اقترح أحمد الخطيب 5 د.");
    fireEvent.click(screen.getByTestId("prop-accept"));
    await waitFor(() => expect(serviceMocks.answerProposal).toHaveBeenCalledWith("b1", "accept"));
  });

  it("G-08 «ارفض» يفتح تأكيد «يبقى الاتفاق الحالي.» ثم يرد بالرفض", async () => {
    serviceMocks.booking.mockResolvedValue({
      booking: booking({
        status: "confirmed",
        agreedFareMinor: "4000",
        openProposal: {
          fromSide: "driver",
          kind: "price",
          proposedFareMinor: "5000",
          proposedArrivalStart: null,
          proposedArrivalEnd: null,
          proposedPickupAt: null,
          createdAt: 5,
          expiresAt: null,
        },
      }),
    });
    serviceMocks.answerProposal.mockResolvedValue({ kind: "price", fromSide: "driver" });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("prop-reject")).toBeTruthy());
    fireEvent.click(screen.getByTestId("prop-reject"));
    await waitFor(() => expect(screen.getByTestId("prop-reject-confirm")).toBeTruthy());
    expect(screen.getByTestId("prop-reject-confirm").textContent).toContain("يبقى الاتفاق الحالي.");
    fireEvent.click(screen.getByTestId("prop-reject-yes"));
    await waitFor(() => expect(serviceMocks.answerProposal).toHaveBeenCalledWith("b1", "reject"));
  });

  it("O-13 «احجز الطلب نفسه» من الحالة المكتملة: الورقة بخياريها، و«للسائق نفسه» يفتح O-05 معبّأ", async () => {
    serviceMocks.booking.mockResolvedValue({
      booking: booking({ status: "completed", agreedFareMinor: "4000" }),
    });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-btn-book_again")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o10-btn-book_again"));
    await waitFor(() => expect(screen.getByTestId("o13-sheet")).toBeTruthy());
    expect(screen.getByTestId("o13-same-driver").textContent).toContain("للسائق نفسه: أحمد الخطيب");
    expect(screen.getByTestId("o13-other-driver").textContent).toContain("لسائق آخر");
    fireEvent.click(screen.getByTestId("o13-same-driver"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith(
      "/v2/booking/new?driver=drv-1&booking=b1&rebook=1&project=p1",
    );
    fireEvent.click(screen.getByTestId("o13-other-driver"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory");
  });
});

describe("O-10 إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026) — التحميل ليس خطأ", () => {
  it("أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة محاولة ناجحة تظهر البيانات", async () => {
    /* الطلب الأول معلّق بيدنا — التحميل يظهر ولا رسالة خطأ. */
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    serviceMocks.booking.mockReturnValueOnce(first).mockResolvedValueOnce({ booking: booking() });
    render(<BookingDetailPage bookingId="b1" />);
    expect(screen.getByTestId("o10-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل بلا بيانات: حالة الخطأ بنصّي الكتالوج. */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("o10-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    expect(screen.getByText("حاول مرة أخرى")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("o10-detail")).toBeTruthy());
    expect(screen.getByTestId("o10-route").textContent).toContain("عمان ← الزرقاء");
  });

  it("فشل التحديث لا يمسح الحجز الظاهر — خطأ أعلاه مع إعادة المحاولة", async () => {
    serviceMocks.booking.mockResolvedValueOnce({ booking: booking() });
    render(<BookingDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("o10-detail")).toBeTruthy());
    /* دفعة العودة إلى الشاشة (visibilitychange) تفشل — الحجز باقٍ والخطأ ظاهر. */
    serviceMocks.booking.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(screen.getByTestId("o10-reload-error")).toBeTruthy());
    expect(screen.getByTestId("o10-detail")).toBeTruthy();
    expect(screen.getByTestId("o10-route").textContent).toContain("عمان ← الزرقاء");
    /* إعادة المحاولة تصلح العرض. */
    serviceMocks.booking.mockResolvedValueOnce({ booking: booking() });
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.queryByTestId("o10-reload-error")).toBeNull());
    expect(screen.getByTestId("o10-detail")).toBeTruthy();
  });
});
