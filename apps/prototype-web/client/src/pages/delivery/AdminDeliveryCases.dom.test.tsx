/** @vitest-environment jsdom */
/**
 * اختبارات Dom لأسطح إدارة 3ج (A-08 الطابور وA-09 التفاصيل وA-15 المشروع
 * وA-16 التنبيه) + عارض نصوص الإشعارات §12: الفلاتر وصفوف الحالات، وورقة
 * «أغلق الحجز» بنتيجتها و«على من يُحتسب؟» وملاحظتها الإلزامية، وقرار
 * اعتراض «لم يحضر»، وأقسام A-15 الثلاثة، وتركيب نص الإشعار من الحمولة.
 */
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminCaseDetailPage } from "./AdminCaseDetailPage";
import { AdminDeliveryCasesPage } from "./AdminDeliveryCasesPage";
import { AdminProjectPage } from "./AdminProjectPage";
import { renderDeliveryNotification, deliveryNotificationInterfaceLine } from "./notificationTexts";
import * as door from "@/application/delivery";

vi.mock("wouter", () => ({
  useLocation: () => ["/", vi.fn()],
  useParams: (params?: { caseId?: string; projectId?: string }) => ({
    caseId: params?.caseId ?? "case-1",
    projectId: params?.projectId ?? "prj-1",
  }),
  Link: ({ children }: { children: unknown }) => children,
}));

const casesView = {
  cases: [
    {
      caseId: "case-1",
      bookingId: "b1",
      bookingNo: 20931,
      bookingStatus: "with_admin",
      kind: "problem",
      reporterSide: "owner",
      reason: "goods_damaged",
      note: null,
      openedAt: Date.now() - 2 * 60 * 60 * 1000,
      projectName: "ورشة النجارة",
      driverProfileId: "d1",
      driverNo: 1042,
      driverName: "أحمد الخطيب",
    },
  ],
  summary: { withAdminCases: 1, objections: 0, reports: 0, routeRequests: 0, oldestCaseAt: Date.now() },
};

const caseDetail = {
  caseRow: { ...casesView.cases[0], resolvedAt: null, resolutionNote: null, countedOn: null },
  booking: {
    id: "b1",
    projectId: "prj-1",
    bookingNo: 20931,
    status: "with_admin",
    needType: "deliver_to_customer",
    fullDay: false,
    agreedFareMinor: "4000",
    offeredFareMinor: null,
    codAmountMinor: "25000",
    codReceivedMinor: "25000",
    codNotReceivedReason: null,
    codRecordedBy: "driver",
    codHandedAt: Date.now(),
    codConfirmedAt: null,
    netMinor: "21000",
    notCompletedReason: null,
    adminNote: null,
    readyFrom: 1,
    arrivalStart: 2,
    arrivalEnd: 3,
    pickupAt: 2,
    payloadJson: "{}",
  },
  owner: { identityId: "i1", name: "قيس", phone: "962790123456" },
  driver: {
    identityId: "i2",
    profileId: "d1",
    driverNo: 1042,
    name: "أحمد الخطيب",
    phone: "962790123456",
    flags30d: 3,
    bookings30d: 11,
  },
  /* 4أ — A-10: لا اعتراض تقييم في الحالة الافتراضية للاختبارات. */
  ratingObjection: null,
};

const projectView = {
  projectId: "prj-1",
  projectName: "ورشة النجارة",
  suspended: false,
  suspensionReason: null,
  bookings: [
    {
      bookingId: "b1",
      bookingNo: 20931,
      status: "completed",
      effectiveStatus: "completed",
      needType: "deliver_to_customer",
      fullDay: false,
      createdAt: 2,
      agreedFareMinor: "4000",
      offeredFareMinor: null,
      driverName: "أحمد الخطيب",
      notCompletedReason: null,
      statusReason: null,
    },
  ],
  flags: [{ kind: "cancellation", reason: "driver_requested", createdAt: 3 }],
  log: [{ at: 4, kind: "admin_closed_booking", bookingNo: 20931, text: "{}" }],
};

const closeBooking = vi.fn().mockResolvedValue({ resolvedCases: 1 });
const decision = vi.fn().mockResolvedValue(undefined);
const notify = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  closeBooking.mockClear();
  decision.mockClear();
  notify.mockClear();
  vi.spyOn(door, "fetchAdminCases").mockResolvedValue(casesView as never);
  vi.spyOn(door, "fetchAdminCase").mockResolvedValue(caseDetail as never);
  vi.spyOn(door, "fetchAdminProject").mockResolvedValue(projectView as never);
  vi.spyOn(door, "adminCloseBooking").mockImplementation(closeBooking as never);
  vi.spyOn(door, "adminNoShowDecision").mockImplementation(decision as never);
  vi.spyOn(door, "adminNotify").mockImplementation(notify as never);
});

afterEach(() => cleanup());

describe("A-08 لدى الإدارة (ديليفري v2 — 3ج)", () => {
  it("الفلاتر الستة وصف الحالة يفتح التفاصيل", async () => {
    render(<AdminDeliveryCasesPage />);
    await waitFor(() => expect(screen.getByTestId("a08-row")).toBeTruthy());
    for (const key of ["all", "problem", "not_arrived", "stuck", "no_show_objection", "report"]) {
      expect(screen.getByTestId(`a08-filter-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId("a08-row").textContent).toContain("20931");
  });
});

describe("A-09 حجز لدى الإدارة (ديليفري v2 — 3ج)", () => {
  it("«ما حدث» والطرفان وعدد الإشارات وكتلة المال", async () => {
    render(<AdminCaseDetailPage />);
    await waitFor(() => expect(screen.getByTestId("a09-what")).toBeTruthy());
    expect(screen.getByTestId("a09-what").textContent).toContain("مشكلة");
    expect(screen.getByTestId("a09-driver").textContent).toContain("أحمد الخطيب");
    expect(screen.getByTestId("a09-flags").textContent).toContain("3");
    expect(screen.getByTestId("a09-money").textContent).toContain("21");
  });

  it("ورقة «أغلق الحجز»: النتيجة و«على من يُحتسب؟» والملاحظة الإلزامية ثم الخادم", async () => {
    render(<AdminCaseDetailPage />);
    await waitFor(() => expect(screen.getByTestId("a09-close-booking-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a09-close-booking-open"));
    await waitFor(() => expect(screen.getByTestId("a09-close-sheet")).toBeTruthy());
    expect(screen.getByTestId("a09-close-yes").getAttribute("disabled")).not.toBeNull();
    fireEvent.change(screen.getByTestId("a09-close-result"), { target: { value: "not_completed" } });
    fireEvent.change(screen.getByTestId("a09-close-counted"), { target: { value: "driver" } });
    fireEvent.change(screen.getByTestId("a09-close-note"), {
      target: { value: "ثبّت التعذّر بعد الاتصال بالطرفين" },
    });
    await waitFor(() => expect(screen.getByTestId("a09-close-yes").getAttribute("disabled")).toBeNull());
    fireEvent.click(screen.getByTestId("a09-close-yes"));
    await waitFor(() =>
      expect(closeBooking).toHaveBeenCalledWith("b1", {
        result: "not_completed",
        countedOn: "driver",
        note: "ثبّت التعذّر بعد الاتصال بالطرفين",
      }),
    );
  });

  it("«نبّه» A-16: النص الإلزامي والإرسال إلى المشروع", async () => {
    render(<AdminCaseDetailPage />);
    await waitFor(() => expect(screen.getByTestId("a09-notify-project")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a09-notify-project"));
    await waitFor(() => expect(screen.getByTestId("a16-sheet")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a16-text"), { target: { value: "راجع تفاصيل الحجز مع السائق" } });
    fireEvent.click(screen.getByTestId("a16-send"));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith("project", "prj-1", "راجع تفاصيل الحجز مع السائق"),
    );
  });

  it("إصلاح مراجعة الكود 3: أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة المحاولة تظهر البيانات", async () => {
    /* الطلب الأول معلّق بيدنا — التحميل يظهر ولا رسالة خطأ. */
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    vi.spyOn(door, "fetchAdminCase")
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(caseDetail as never);
    render(<AdminCaseDetailPage />);
    expect(screen.getByTestId("a09-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل بلا بيانات: حالة الخطأ بنصّي الكتالوج. */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("a09-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("a09-detail")).toBeTruthy());
    expect(screen.getByTestId("a09-what").textContent).toContain("مشكلة");
  });
});

describe("A-15 المشروع (ديليفري v2 — 3ج)", () => {
  it("الأقسام الثلاثة وعدد الإشارات وورقة التنبيه", async () => {
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    expect(screen.getByTestId("a15-flags-count").textContent).toContain("1");
    expect(screen.getByTestId("a15-booking-row").textContent).toContain("20931");
    fireEvent.click(screen.getByTestId("a15-segment-flags"));
    await waitFor(() => expect(screen.getByTestId("a15-flag-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a15-segment-log"));
    await waitFor(() => expect(screen.getByTestId("a15-log-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a15-notify"));
    await waitFor(() => expect(screen.getByTestId("a15-notify-sheet")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a15-notify-text"), { target: { value: "تذكير بالتسوية" } });
    fireEvent.click(screen.getByTestId("a15-notify-send"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("project", "prj-1", "تذكير بالتسوية"));
  });

  it("إصلاح مراجعة الكود 3: أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة المحاولة تظهر البيانات", async () => {
    /* الطلب الأول معلّق بيدنا — التحميل يظهر ولا رسالة خطأ. */
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    vi.spyOn(door, "fetchAdminProject")
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(projectView as never);
    render(<AdminProjectPage />);
    expect(screen.getByTestId("a15-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل بلا بيانات: حالة الخطأ بنصّي الكتالوج. */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("a15-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    expect(screen.getByTestId("a15-booking-row").textContent).toContain("20931");
  });
});

describe("عارض نصوص الإشعارات §12 (ديليفري v2 — 3ج)", () => {
  it("يركّب النص الحرفي من الحمولة (المال بثلاث منازل مقصوصة)", () => {
    const rendered = renderDeliveryNotification("dv2_o_money_handed", {
      driver: "أحمد الخطيب",
      amountMinor: "21000",
    });
    expect(rendered?.title).toContain("أحمد الخطيب");
    expect(rendered?.title).toContain("21");
  });

  it("سطر الواجهة: سائق/إدارة/مشروع من الحمولة", () => {
    expect(deliveryNotificationInterfaceLine("dv2_d_evening_reminder", null)).toContain("كسائق");
    expect(deliveryNotificationInterfaceLine("dv2_a_report", null)).toContain("إدارة");
    expect(deliveryNotificationInterfaceLine("dv2_o_delivered_recorded", null)).toBeNull();
  });

  /* ش3 (أمر مركز إشعارات واحد 29/12/2026) عدّل هذا الاختبار عمداً: كان
   * يثبّت «النوع الخام الصادق» عند الحمولة الناقصة — والأمر يغيّر السلوك
   * إلى الجملة البديلة الصادقة بدل الرمز الخام في القائمة («لا يظهر أي
   * رمز إنجليزي لأي نوع بحمولة كاملة أو ناقصة أو فارغة»). */
  it("النوع الناقص الحمولة أو البلا نص يُظهر الجملة البديلة الصادقة بدل الرمز الخام", () => {
    expect(renderDeliveryNotification("dv2_o_driver_confirmed", {})!.title).toBe(
      "لديك تحديث من التوصيل. افتحه لترى التفاصيل.",
    );
    expect(renderDeliveryNotification("dv2_unknown_type", null)!.title).toBe(
      "لديك تحديث من التوصيل. افتحه لترى التفاصيل.",
    );
  });
});
