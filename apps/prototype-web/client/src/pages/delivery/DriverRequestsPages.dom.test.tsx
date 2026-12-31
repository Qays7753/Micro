/** @vitest-environment jsdom */
/**
 * D-05 «الطلبات» + D-06 «تفاصيل الطلب» بورقتيه + D-08 «عملي»
 * (خطة التسليم 3ب): أجندة الطلبات الجديدة وقسم بانتظار موافقتهم، وورقة
 * الموافقة بالسعر ووقت الجلب (قرار 16)، وورقة الاعتذار بسببها، وشارة
 * «عُدّل» وتنبيه تقاطع اليوم الكامل (قرار 7)، وعمل اليوم مؤكداً.
 * 4أ: D-07 «وافق على الكل» بوقت جلب واحد وكل طلب بسعره والمجموع، وG-08
 * للسائق (إنشاء بمربعات السعر والموعد ووقت الجلب، وردّ على اقتراح
 * المشروع، ونسخة أجرة الإرجاع قرار 19 بعد «أرجعت الغرض”).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DriverRequestDetailPage,
  DriverRequestsPage,
  DriverWorkPage,
} from "@/pages/delivery/DriverRequestsPages";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/requests",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  requests: vi.fn(),
  detail: vi.fn(),
  approve: vi.fn(),
  apologize: vi.fn(),
  work: vi.fn(),
  approveAll: vi.fn(),
  createProposal: vi.fn(),
  answerProposal: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryV2DriverRequests: serviceMocks.requests,
    fetchDriverRequestDetail: serviceMocks.detail,
    driverApproveRequest: serviceMocks.approve,
    driverApologizeRequest: serviceMocks.apologize,
    fetchDriverWork: serviceMocks.work,
    driverApproveAll: serviceMocks.approveAll,
    createProposal: serviceMocks.createProposal,
    answerProposal: serviceMocks.answerProposal,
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
  projectName: "ورشة النجارة",
  ...overrides,
  effectiveStatus:
    (overrides.effectiveStatus as string | undefined) ??
    (overrides.status as string | undefined) ??
    "awaiting_driver",
});

const detailBooking = (overrides: Record<string, unknown> = {}) => ({
  bookingId: "b1",
  bookingNo: 7,
  status: "awaiting_driver",
  needType: "deliver_to_customer",
  fullDay: false,
  draft: {
    from: { governorate: "عمان", area: "ماركا", description: "" },
    to: { governorate: "الزرقاء", area: "الهاشمية", description: "" },
    contactPerson: { name: "قيس", phone: "0790000000" },
    load: { loadClass: null, weightBand: null, pieceCount: 2, description: null },
    cod: null,
    notes: null,
  },
  readyFrom: 4,
  arrivalStart: 5,
  arrivalEnd: 6,
  pickupAt: null,
  offeredFareMinor: "3500",
  agreedFareMinor: null,
  codAmountMinor: null,
  codFareMode: null,
  modifiedAt: null,
  apologyReason: null,
  /* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): اسما الفاعلين لأسطر السجل الدائم. */
  driverName: "أحمد الخطيب",
  projectName: "ورشة النجارة",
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
  createdAt: 1,
  counterpart: {
    kind: "project",
    displayName: "قيس",
    phone: "962790123456",
    driverNo: null,
    plateNo: null,
    projectName: "ورشة النجارة",
  },
  events: [
    {
      id: 1,
      actorKind: "driver",
      eventType: "driver_approved",
      detailJson: JSON.stringify({ priceMinor: "3500", pickupAt: 4, confirmedDirectly: true }),
      createdAt: 2,
    },
  ],
  fullDayOverlap: null,
  /* 4أ — G-08: لا اقتراح مفتوح في العقد الافتراضي للاختبارات. */
  openProposal: null,
  driverStatus: "approved",
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-05 الطلبات", () => {
  it("قائمة الطلبات الجديدة بمسارها وسعرها وقسم «بانتظار موافقتهم على السعر»", async () => {
    serviceMocks.requests.mockResolvedValue({
      newRequests: [row()],
      awaitingOwnerPrice: [
        row({
          bookingId: "b2",
          status: "awaiting_price_approval",
          agreedFareMinor: "4000",
          projectName: "المخبز",
        }),
      ],
    });
    render(<DriverRequestsPage />);
    await waitFor(() => expect(screen.getAllByTestId("d05-row").length).toBe(1));
    expect(screen.getByTestId("d05-row").textContent).toContain("ورشة النجارة · عمان ← الزرقاء");
    expect(screen.getByTestId("d05-row").textContent).toContain("3.500 د");
    expect(screen.getByTestId("d05-awaiting-row").textContent).toContain("المخبز · 4.000 د");
    expect(screen.getByTestId("d05-requests").textContent).toContain("بانتظار موافقتهم على السعر (1)");
  });

  it("M-23: أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة المحاولة تظهر البيانات", async () => {
    serviceMocks.requests
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ newRequests: [row()], awaitingOwnerPrice: [] });
    render(<DriverRequestsPage />);
    /* التحميل: مكوّن التحميل ولا رسالة خطأ بعد الفتح مباشرة. */
    expect(screen.getByTestId("d05-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل: خطأ بالكتالوج مع إعادة المحاولة. */
    await waitFor(() => expect(screen.getByTestId("d05-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("d05-requests")).toBeTruthy());
    expect(screen.getByTestId("d05-row").textContent).toContain("ورشة النجارة");
  });

  it("الفراغ: «لا توجد طلبات جديدة.» الصادقة", async () => {
    serviceMocks.requests.mockResolvedValue({ newRequests: [], awaitingOwnerPrice: [] });
    render(<DriverRequestsPage />);
    await waitFor(() => expect(screen.getByText("لا توجد طلبات جديدة.")).toBeTruthy());
  });
});

describe("D-06 تفاصيل الطلب", () => {
  it("الطلب بلا عرض سعر يظهر «حدد السعر» وشخص المشروع باتصاله وواتسابه", async () => {
    serviceMocks.detail.mockResolvedValue({ booking: detailBooking({ offeredFareMinor: null }) });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d06-detail")).toBeTruthy());
    expect(screen.getByText("طلب من ورشة النجارة")).toBeTruthy();
    expect(screen.getByTestId("d06-project").innerHTML).toContain("tel:962790123456");
    expect(screen.getByTestId("d06-project").innerHTML).toContain("wa.me/962790123456");
    expect(screen.queryByTestId("d06-fare")).toBeNull();
    expect(screen.getByTestId("d06-route").textContent).toContain("عمان ← الزرقاء");
    expect(screen.getByTestId("d06-times").textContent).toContain("الجلب: تحدده أنت");
    /* 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): السجل الدائم بسطور الكتالوج
     * لا رموز الخام — {السائق} اسم السائق نفسه في D-09. */
    expect(screen.getByTestId("d09-log").textContent).toContain("وافق أحمد الخطيب مقابل 3.500 د");
  });

  it("ورقة الموافقة: السعر بأسعارك وزر «وافق بـ … د» يستدعي الموافقة بالسعر ووقت الجلب (قرار 16)", async () => {
    serviceMocks.detail.mockResolvedValue({ booking: detailBooking() });
    serviceMocks.approve.mockResolvedValue({ confirmedDirectly: true });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d06-fare").textContent).toBe("حسب أسعارك: 3.500 د"));
    fireEvent.click(screen.getByTestId("d06-approve-open"));
    await waitFor(() => expect(screen.getByTestId("d06-approve-sheet")).toBeTruthy());
    expect(screen.getByText("وافق على الطلب")).toBeTruthy();
    expect(screen.getByTestId("d06-approve").textContent).toBe("وافق مقابل 3.500 د");
    fireEvent.click(screen.getByTestId("d06-approve"));
    await waitFor(() => expect(serviceMocks.approve).toHaveBeenCalledWith("b1", "3500", 4));
    /* تحديث موثّق (M-10، أمر 26/12/2026): بعد قبول الطلب وتأكيده يوجّه
     * السائق إلى «عملي» — الحجز المؤكد يظهر هناك (كان الرد إلى الطلبات)؛
     * المحاكاة ترجع confirmedDirectly: true فالحجز مؤكد مباشرة. */
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/work");
  });

  it("ورقة الاعتذار: السبب إلزامي ويوصل للخادم ثم عودة إلى القائمة", async () => {
    serviceMocks.detail.mockResolvedValue({ booking: detailBooking() });
    serviceMocks.apologize.mockResolvedValue(undefined);
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d06-detail")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d06-apologize-open"));
    await waitFor(() => expect(screen.getByTestId("d06-apologize-sheet")).toBeTruthy());
    expect(screen.getByText("سبب الاعتذار")).toBeTruthy();
    fireEvent.change(screen.getByTestId("d06-apologize-reason"), { target: { value: "مشغول بخط ثابت" } });
    fireEvent.click(screen.getByTestId("d06-apologize"));
    await waitFor(() => expect(serviceMocks.apologize).toHaveBeenCalledWith("b1", "مشغول بخط ثابت"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/requests");
  });

  it("شارة «عُدّل» وتنبيه تقاطع اليوم الكامل (قرار 7 — تنبيه لا منع)", async () => {
    serviceMocks.detail.mockResolvedValue({
      booking: detailBooking({ modifiedAt: 9, fullDayOverlap: { projectName: "المخبز", start: 8, end: 16 } }),
    });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d06-modified").textContent).toBe("عُدّل"));
    expect(screen.getByTestId("d06-overlap")).toBeTruthy();
    expect(screen.getByTestId("d06-overlap").textContent).toContain("المخبز");
  });
});

describe("D-08 عملي", () => {
  it("عمل اليوم مؤكداً بمساره ووقت جلبه، والفراغ صادق", async () => {
    /* قيمة مطلقة (7/12/2026 08:00) كانت قنبلة تاريخ: بمجرد تجاوز الساعة 9 من
     * يوم الالتقاط يصنّف الصف «مضى وقتها» فيفشل الاختبار بلا أي تغيير في الكود —
     * غدًا 8:00 محسوبة من «الآن» تبقي الصف طازجًا والشارة «جلب 8» كما هي.
     * المهمة 8 (10/12/2026): تجميد القاعدة الزمنية — لحظة واحدة تُلتقط مرة
     * واحدة ويُشتق منها غدًا 8:00، فلا قراءة ثانية للساعة الحقيقية داخل
     * الاختبار (نفس أسلوب تجميد التذكيرات في اختبارات العامل). */
    const frozenNow = Date.now();
    const tomorrowAt8 = (() => {
      const d = new Date(frozenNow);
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
      return d.getTime();
    })();
    serviceMocks.work.mockResolvedValue({
      work: [
        row({
          status: "confirmed",
          pickupAt: tomorrowAt8,
          projectName: "ورشة النجارة",
        }),
      ],
    });
    render(<DriverWorkPage />);
    await waitFor(() => expect(screen.getAllByTestId("d08-row").length).toBe(1));
    /* ديليفري v2 — الجزء 3ج: صف D-08 صار بشارات الجلب والتسليم وزر الإجراء
     * داخل الصف (ر-س2) بدل اسم الحالة. 4ج (الجزء 15 «النصوص»/§0.5): شارتا
     * الجلب والتسليم وقتا نهار بص/م عبر النواة الكنونية لا ساعات 24 بلا فترة. */
    expect(screen.getByTestId("d08-row").textContent).toContain("ورشة النجارة");
    expect(screen.getByTestId("d08-row").textContent).toContain("جلب 08:00 ص");
  });

  it("لا عمل مؤكد: الحالة الصادقة", async () => {
    serviceMocks.work.mockResolvedValue({ work: [] });
    render(<DriverWorkPage />);
    await waitFor(() => expect(screen.getByText("لا توجد لديك مهام مؤكدة.")).toBeTruthy());
  });
});

/* ─── 4أ — D-07 «وافق على الكل» + G-08 للسائق ──────────────────────── */

describe("4أ — D-07 وافق على الكل + G-08 للسائق", () => {
  it("D-07 طلبان للمشروع نفسه في اليوم نفسه: زر المجموعة يفتح الورقة بصفوفها وأسعارها ومجموعها، و«وافق على 2» يرسل عبر الخادم", async () => {
    /* مطلق 2/1/1970 (طلبا الوصول نفسه) — بتاريخ أعمال ثابت لا قنبلة تاريخ. */
    serviceMocks.requests.mockResolvedValue({
      newRequests: [
        row({ bookingId: "b1", bookingNo: 7, offeredFareMinor: "3500" }),
        row({
          bookingId: "b2",
          bookingNo: 8,
          offeredFareMinor: "2000",
          fromGovernorate: "عمان",
          toGovernorate: "إربد",
        }),
      ],
      awaitingOwnerPrice: [],
    });
    serviceMocks.approveAll.mockResolvedValue({
      results: [
        { bookingId: "b1", state: "confirmed", bookingNo: 7 },
        { bookingId: "b2", state: "awaiting_price_approval", bookingNo: 8 },
      ],
    });
    render(<DriverRequestsPage />);
    await waitFor(() => expect(screen.getByTestId("d05-approve-all-open")).toBeTruthy());
    expect(screen.getByTestId("d05-approve-all-open").textContent).toBe("وافق على الكل");
    fireEvent.click(screen.getByTestId("d05-approve-all-open"));
    await waitFor(() => expect(screen.getByTestId("d07-sheet")).toBeTruthy());
    expect(screen.getByText("وافق على طلبات ورشة النجارة")).toBeTruthy();
    expect(screen.getByTestId("d07-sheet").textContent).toContain("2 طلبات");
    expect(screen.getAllByTestId("d07-row").length).toBe(2);
    /* المجموع = 3500 + 2000 = 5.5 د (compact بلا أصفار زائدة). */
    expect(screen.getByTestId("d07-total").textContent).toContain("المجموع");
    expect(screen.getByTestId("d07-total").textContent).toContain("5.5");
    expect(screen.getByTestId("d07-send").textContent).toBe("وافق على 2");
    fireEvent.click(screen.getByTestId("d07-send"));
    await waitFor(() =>
      expect(serviceMocks.approveAll).toHaveBeenCalledWith(
        [
          { bookingId: "b1", priceMinor: "3500" },
          { bookingId: "b2", priceMinor: "2000" },
        ],
        expect.any(Number),
      ),
    );
  });

  it("D-07 طلب واحد بلا مجموعة: لا زر «وافق على الكل»", async () => {
    serviceMocks.requests.mockResolvedValue({ newRequests: [row()], awaitingOwnerPrice: [] });
    render(<DriverRequestsPage />);
    await waitFor(() => expect(screen.getAllByTestId("d05-row").length).toBe(1));
    expect(screen.queryByTestId("d05-approve-all-open")).toBeNull();
  });

  it("G-08 السائق في مؤكد: إنشاء اقتراح سعر والموعد مع وقت الجلب (حقله للسائق دون تسجيل استلام)", async () => {
    serviceMocks.detail.mockResolvedValue({
      booking: detailBooking({
        status: "confirmed",
        agreedFareMinor: "3500",
        pickupAt: null,
      }),
    });
    serviceMocks.createProposal.mockResolvedValue({
      bookingId: "b1",
      fromSide: "driver",
      kind: "price_schedule",
      proposedFareMinor: "4000",
      proposedArrivalStart: 5,
      proposedArrivalEnd: 6,
      proposedPickupAt: 4,
      expiresAt: null,
    });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-proposal-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d09-proposal-open"));
    await waitFor(() => expect(screen.getByTestId("g08-sheet")).toBeTruthy());
    /* مربعا «السعر» و«الموعد»، ووقت الجلب للسائق بلا استلام مسجل. */
    fireEvent.click(screen.getByTestId("g08-price-toggle").querySelector("input")!);
    fireEvent.change(screen.getByTestId("g08-new-price"), { target: { value: "4" } });
    fireEvent.click(screen.getByTestId("g08-schedule-toggle").querySelector("input")!);
    expect(screen.getByTestId("g08-pickup")).toBeTruthy();
    fireEvent.change(screen.getByTestId("g08-date"), { target: { value: "2030-06-01" } });
    fireEvent.change(screen.getByTestId("g08-arrival-from"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByTestId("g08-arrival-to"), { target: { value: "13:00" } });
    fireEvent.change(screen.getByTestId("g08-pickup"), { target: { value: "09:30" } });
    fireEvent.click(screen.getByTestId("g08-send"));
    await waitFor(() =>
      expect(serviceMocks.createProposal).toHaveBeenCalledWith(
        "b1",
        expect.objectContaining({
          fareMinor: "4000",
          arrivalStart: expect.any(Number),
          arrivalEnd: expect.any(Number),
          pickupAt: expect.any(Number),
        }),
      ),
    );
  });

  it("G-08 السائق يرد على اقتراح المشروع: القسم بجملته و«وافق» يرسل الرد", async () => {
    serviceMocks.detail.mockResolvedValue({
      booking: detailBooking({
        status: "confirmed",
        agreedFareMinor: "3500",
        openProposal: {
          fromSide: "owner",
          kind: "price",
          proposedFareMinor: "4000",
          proposedArrivalStart: null,
          proposedArrivalEnd: null,
          proposedPickupAt: null,
          createdAt: 5,
          expiresAt: null,
        },
      }),
    });
    serviceMocks.answerProposal.mockResolvedValue({ kind: "price", fromSide: "owner" });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("prop-open")).toBeTruthy());
    expect(screen.getByTestId("prop-sentence").textContent).toContain("اقترح ورشة النجارة تغيير السعر");
    fireEvent.click(screen.getByTestId("prop-accept"));
    await waitFor(() => expect(serviceMocks.answerProposal).toHaveBeenCalledWith("b1", "accept"));
  });

  it("قرار 19 — أجرة الإرجاع: الحجز المرجوع المغلق داخل 48 ساعة يظهر زر النسخة بحقلها الوحيد المعبّأ", async () => {
    const closedAt = Date.now() - 2 * 60 * 60 * 1000; /* أُغلق قبل ساعتين — داخل النافذة. */
    serviceMocks.detail.mockResolvedValue({
      booking: detailBooking({
        status: "not_completed",
        agreedFareMinor: "3500",
        execution: {
          pickupRecordedAt: null,
          deliveredAt: null,
          failedAt: null,
          failureReason: null,
          returnedAt: 1,
          notCompletedReason: "returned",
          statusReason: null,
          noShowReportedAt: null,
          noShowObjectedAt: null,
          noShowSettledAt: null,
          closedAt,
          closedKind: null,
          adminNote: null,
        },
      }),
    });
    serviceMocks.createProposal.mockResolvedValue({
      bookingId: "b1",
      fromSide: "driver",
      kind: "return_fare",
      proposedFareMinor: "4000",
      proposedArrivalStart: null,
      proposedArrivalEnd: null,
      proposedPickupAt: null,
      expiresAt: null,
    });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-return-fare-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d09-return-fare-open"));
    await waitFor(() => expect(screen.getByTestId("g08-return-sheet")).toBeTruthy());
    expect(screen.getByTestId("g08-return-sheet").textContent).toContain("اقترح أجرة الإرجاع");
    expect(screen.getByTestId("g08-return-fare")).toBeTruthy();
    fireEvent.change(screen.getByTestId("g08-return-fare"), { target: { value: "4" } });
    fireEvent.click(screen.getByTestId("g08-send"));
    await waitFor(() =>
      expect(serviceMocks.createProposal).toHaveBeenCalledWith("b1", {
        fareMinor: "4000",
        returnFare: true,
      }),
    );
  });
});

describe("D-06 إصلاح مراجعة الكود 2 (الوكيل الثاني 27/12/2026) — التحديث الدوري", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("فشل التحديث الدوري (كل 30 ثانية) لا يمسح الحجز الظاهر، ونجاح التحديث التالي يحدّثه كالمعتاد", async () => {
    /* المؤقتات الزائفة قبل الفتح — مؤقت الـ30 ثانية يُسجَّل على الساعة الزائفة. */
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    serviceMocks.detail.mockResolvedValueOnce({ booking: detailBooking() });
    render(<DriverRequestDetailPage bookingId="b1" />);
    /* الجلب الأولي ينجح — الحجز ظاهر بسعره. */
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId("d06-fare").textContent).toBe("حسب أسعارك: 3.500 د");
    /* التحديث الدوري يفشل — الحجز الظاهر يبقى ولا يعود التحميل إلى الأبد. */
    serviceMocks.detail.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByTestId("d06-fare").textContent).toBe("حسب أسعارك: 3.500 د");
    expect(screen.queryByTestId("d09-loading")).toBeNull();
    /* نجاح التحديث الدوري التالي يحدّث الحجز كالمعتاد. */
    serviceMocks.detail.mockResolvedValueOnce({ booking: detailBooking({ offeredFareMinor: "4100" }) });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByTestId("d06-fare").textContent).toBe("حسب أسعارك: 4.100 د");
  });
});
