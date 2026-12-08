/** @vitest-environment jsdom */
/**
 * O-05 «نموذج الحجز» + O-06 + G-02 + O-07 (خطة التسليم 3ب): الأقسام
 * الستة وسطر السعر المتوقع من الخادم، و«راجع الطلب» يظهر الأخطاء تحت
 * حقولها، والناقص يفتح O-06، وأول حجز يفتح G-02 بنص المسؤولية، والإرسال
 * idempotent بمعرّف المسودة G-07.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DL_STRINGS_AR } from "@/application/delivery/strings";
import { BookingFormPage } from "@/pages/delivery/BookingFormPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/booking/new?driver=d1&project=p1",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  context: vi.fn(),
  analyze: vi.fn(),
  send: vi.fn(),
  saveProfile: vi.fn(),
  consent: vi.fn(),
  modify: vi.fn(),
  fetchBooking: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchBookingContext: serviceMocks.context,
    analyzeBookingDraft: serviceMocks.analyze,
    sendBookingRequest: serviceMocks.send,
    saveBookingProfile: serviceMocks.saveProfile,
    recordBookingConsent: serviceMocks.consent,
    modifyBookingRequest: serviceMocks.modify,
    fetchBooking: serviceMocks.fetchBooking,
  };
});

const context = (overrides: Record<string, unknown> = {}) => ({
  project: { id: "p1", name: "مشروعي", ordinal: 1 },
  projectsCount: 1,
  profile: {
    ownerDisplayName: "قيس",
    ownerPhone: "0790000000",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجامع" },
    bookingConsentAt: 1,
  },
  firstBooking: false,
  driver: {
    driverProfileId: "d1",
    driverNo: 1042,
    displayName: "أحمد الخطيب",
    photoMediaId: null,
    vehicleType: "sedan",
    homeGovernorate: "عمان",
    homeArea: "ماركا",
    servingGovernorates: ["عمان"],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    availability: "available",
    phone: "962790123456",
    routes: [],
    prices: [],
    favorite: false,
  },
  ...overrides,
});

const analysis = (overrides: Record<string, unknown> = {}) => ({
  missingInfo: [],
  firstBooking: false,
  consentRecorded: true,
  expectedFareMinor: "3500",
  fareSource: "route_pair",
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, "", "/v2/booking/new?driver=d1&project=p1");
});

afterEach(() => cleanup());

describe("O-05 نموذج الحجز", () => {
  it("الأقسام الستة كاملة وسطر السعر المتوقف على اختيار المحافظتين وزر «راجع الطلب»", async () => {
    serviceMocks.context.mockResolvedValue(context());
    render(<BookingFormPage />);
    await waitFor(() => expect(screen.getByText("نوع الطلب")).toBeTruthy());
    expect(screen.getByText("المسار")).toBeTruthy();
    expect(screen.getByText("المواعيد")).toBeTruthy();
    expect(screen.getByText("الحمولة")).toBeTruthy();
    expect(screen.getByText("المبلغ عند التسليم")).toBeTruthy();
    expect(screen.getByText("ملاحظات")).toBeTruthy();
    expect(screen.getByTestId("o05-actionbar").textContent).toContain("اختر المحافظتين لترى السعر.");
    expect(screen.getByTestId("o05-review").textContent).toBe("راجع الطلب");
    expect(screen.getByTestId("o05-from-gov").textContent).toContain("عمان");
  });

  it("«راجع الطلب» بأحقول فارغة يعرض الأخطاء تحت الحقول ولا يتقدم ولا يستدعي التحليل", async () => {
    serviceMocks.context.mockResolvedValue(context());
    serviceMocks.analyze.mockResolvedValue({ analysis: analysis() });
    render(<BookingFormPage />);
    await waitFor(() => expect(screen.getByText("نوع الطلب")).toBeTruthy());
    fireEvent.change(screen.getByTestId("o05-arrival"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("o05-review"));
    await waitFor(() => expect(screen.getByTestId("o05-errors")).toBeTruthy());
    expect(screen.getByTestId("o05-errors").textContent).toContain("اكتب الاسم.");
    expect(screen.getByTestId("o05-errors").textContent).toContain("اكتب رقماً أردنياً صحيحاً");
    expect(serviceMocks.analyze).not.toHaveBeenCalled();
    expect(screen.queryByTestId("o07-review")).toBeNull();
  });

  it("دورة كاملة: تعبئة صحيحة → O-07 «راجع الطلب» بالسعر المتوقع → الإرسال idempotent بمعرّف مسودة ثابت", async () => {
    serviceMocks.context.mockResolvedValue(context());
    serviceMocks.analyze.mockResolvedValue({ analysis: analysis() });
    serviceMocks.send.mockResolvedValue({ bookingId: "b7", bookingNo: 7, duplicate: false });
    render(<BookingFormPage />);
    await waitFor(() => expect(screen.getByTestId("o05-person-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("o05-person-name"), { target: { value: "أحمد" } });
    fireEvent.change(screen.getByTestId("o05-person-phone"), { target: { value: "0791234567" } });
    fireEvent.change(screen.getByTestId("o05-to-gov"), { target: { value: "الزرقاء" } });
    fireEvent.change(screen.getByTestId("o05-arrival"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("o05-review"));
    await waitFor(() => expect(screen.getByTestId("o07-review")).toBeTruthy());
    expect(screen.getByText("راجع الطلب")).toBeTruthy();
    expect(screen.getByTestId("o07-fare").textContent).toContain("السعر المتوقع");
    expect(screen.getByTestId("o07-fare").textContent).toContain("3.500 د");
    expect(screen.getByTestId("o07-fare").textContent).toContain("يُثبَّت عند الإرسال.");
    fireEvent.click(screen.getByTestId("o07-send"));
    await waitFor(() => expect(serviceMocks.send).toHaveBeenCalledTimes(1));
    const call = serviceMocks.send.mock.calls[0][0] as Record<string, unknown>;
    expect(call.projectId).toBe("p1");
    expect(call.driverProfileId).toBe("d1");
    expect(String(call.draftId)).toMatch(/^dft-/);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/bookings/b7");
  });

  it("الناقص O-06: ورقة «نحتاج بعض المعلومات» تحفظ الاسم ثم تتابع", async () => {
    serviceMocks.context.mockResolvedValue(context());
    serviceMocks.analyze
      .mockResolvedValueOnce({ analysis: analysis({ missingInfo: ["owner_name"] }) })
      .mockResolvedValueOnce({ analysis: analysis() });
    serviceMocks.saveProfile.mockResolvedValue(undefined);
    render(<BookingFormPage />);
    await waitFor(() => expect(screen.getByTestId("o05-person-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("o05-person-name"), { target: { value: "قيس" } });
    fireEvent.change(screen.getByTestId("o05-person-phone"), { target: { value: "0791234567" } });
    fireEvent.change(screen.getByTestId("o05-to-gov"), { target: { value: "الزرقاء" } });
    fireEvent.change(screen.getByTestId("o05-arrival"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("o05-review"));
    await waitFor(() => expect(screen.getByTestId("o06-sheet")).toBeTruthy());
    expect(screen.getByText("نحتاج بعض المعلومات")).toBeTruthy();
    fireEvent.change(screen.getByTestId("o06-name"), { target: { value: "قيس" } });
    fireEvent.click(screen.getByTestId("o06-save"));
    await waitFor(() =>
      expect(serviceMocks.saveProfile).toHaveBeenCalledWith({ projectId: "p1", ownerDisplayName: "قيس" }),
    );
    await waitFor(() => expect(screen.getByTestId("o07-review")).toBeTruthy());
  });

  it("أول حجز G-02: ورقة «قبل أول حجز» بنص المسؤولية والموافقة تسجل النص الحرفي", async () => {
    serviceMocks.context.mockResolvedValue(
      context({
        firstBooking: true,
        profile: {
          ownerDisplayName: "قيس",
          ownerPhone: "0790000000",
          location: { governorate: "عمان", area: "ماركا", description: "قرب الجامع" },
          bookingConsentAt: null,
        },
      }),
    );
    serviceMocks.analyze.mockResolvedValue({
      analysis: analysis({ firstBooking: true, consentRecorded: false }),
    });
    serviceMocks.consent.mockResolvedValue(undefined);
    render(<BookingFormPage />);
    await waitFor(() => expect(screen.getByTestId("o05-person-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("o05-person-name"), { target: { value: "أحمد" } });
    fireEvent.change(screen.getByTestId("o05-person-phone"), { target: { value: "0791234567" } });
    fireEvent.change(screen.getByTestId("o05-to-gov"), { target: { value: "الزرقاء" } });
    fireEvent.change(screen.getByTestId("o05-arrival"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("o05-review"));
    await waitFor(() => expect(screen.getByTestId("g02-sheet")).toBeTruthy());
    expect(screen.getByText("قبل أول حجز")).toBeTruthy();
    /* 4ج — شرط الإطلاق: نص مسؤولية Micro (13.1) يظهر في G-02 فعلاً.
     * المقارنة بالنص المعتمد كاملاً (قيمة المفتاح نفسه الذي يعرضه المقطع،
     * وحرفيته بالمواصفة يثبتها اختبار الكتالوج) — لا مقتطف جزئي. */
    expect(screen.getByTestId("g02-sheet").textContent).toContain(DL_STRINGS_AR["d02.s8.responsibility"]);
    expect(screen.getByTestId("g02-sheet").textContent).toContain(
      "الاتفاق والتعويض بين صاحب المشروع والسائق.",
    );
    fireEvent.click(screen.getByTestId("g02-agree"));
    await waitFor(() =>
      expect(serviceMocks.consent).toHaveBeenCalledWith(
        "p1",
        DL_STRINGS_AR["d02.s8.responsibility"],
      ),
    );
    await waitFor(() => expect(screen.getByTestId("o07-review")).toBeTruthy());
  });

  it("وضع التعديل: التعبئة من الحجز القائم و«احفظ التعديل» يعدّل قبل الرد", async () => {
    window.history.pushState({}, "", "/v2/booking/new?project=p1&booking=b9");
    serviceMocks.fetchBooking.mockResolvedValue({
      booking: {
        bookingId: "b9",
        bookingNo: 9,
        status: "awaiting_driver",
        needType: "deliver_to_customer",
        fullDay: false,
        draft: {
          from: { governorate: "عمان", area: "ماركا", description: "قرب الجامع" },
          to: { governorate: "الزرقاء", area: "الهاشمية", description: "" },
          contactPerson: { name: "أحمد", phone: "0791234567" },
          load: { loadClass: "fragile", weightBand: null, pieceCount: 3, description: null },
          cod: { amountMinor: "5000", fareMode: "owner_pays" },
          notes: "غرض حساس",
        },
        readyFrom: 4,
        arrivalStart: 5,
        arrivalEnd: 8,
        pickupAt: null,
        offeredFareMinor: "3500",
        agreedFareMinor: null,
        codAmountMinor: "5000",
        codFareMode: "owner_pays",
        modifiedAt: null,
        apologyReason: null,
        createdAt: 1,
        counterpart: {
          kind: "driver",
          displayName: "أحمد الخطيب",
          phone: "962790123456",
          driverNo: 1042,
          plateNo: null,
          projectName: null,
        },
        events: [],
        fullDayOverlap: null,
        driverStatus: "approved",
      },
    });
    serviceMocks.modify.mockResolvedValue(undefined);
    render(<BookingFormPage />);
    await waitFor(() =>
      expect((screen.getByTestId("o05-person-name") as HTMLInputElement).value).toBe("أحمد"),
    );
    expect((screen.getByTestId("o05-from-area") as HTMLInputElement).value).toBe("ماركا");
    expect((screen.getByTestId("o05-to-gov") as HTMLSelectElement).value).toBe("الزرقاء");
    expect((screen.getByTestId("o05-notes") as HTMLTextAreaElement).value).toBe("غرض حساس");
    expect(serviceMocks.context).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("o05-review"));
    await waitFor(() => expect(screen.getByTestId("o07-review")).toBeTruthy());
    expect(screen.getByTestId("o07-send").textContent).toBe("احفظ التعديل");
    fireEvent.click(screen.getByTestId("o07-send"));
    await waitFor(() => expect(serviceMocks.modify).toHaveBeenCalledTimes(1));
    const call = serviceMocks.modify.mock.calls[0][0] as Record<string, unknown>;
    expect(call.bookingId).toBe("b9");
    expect(call.projectId).toBe("p1");
    expect(serviceMocks.send).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/bookings/b9");
  });
});
