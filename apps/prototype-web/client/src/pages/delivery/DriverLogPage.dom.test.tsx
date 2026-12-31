/** @vitest-environment jsdom */
/**
 * إصلاح مراجعة الكود (الوكيل الثاني 27/12/2026) لD-11 «سجلّي»: حالات منفصلة
 * loading/ready/error كما في MyBookingsPage — الفشل بلا بيانات يعرض حالة
 * الخطأ وزرها يعيد الطلب نفسه، وفشل تغيير الفترة لا يعرض سجل الفترة السابقة
 * على أنه سجل الفترة الجديدة، وفشل التحديث بعد فعل لا يمسح الظاهر.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverLogPage } from "@/pages/delivery/DriverLogPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/log",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  log: vi.fn(),
  objectRating: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDriverLog: serviceMocks.log,
    objectRating: serviceMocks.objectRating,
  };
});

const log = (overrides: Record<string, unknown> = {}) => ({
  reputation: {
    averageText: "4.50",
    ratingCount: 3,
    projectCount: 1,
    isNew: false,
    completedCount: 2,
    confirmedEverCount: 5,
    driverSinceMonth: "2026-01",
  },
  earnings: { totalMinor: "7000", period: "month" },
  deliveries: [
    {
      bookingId: "b1",
      bookingNo: 7,
      projectName: "مشروع الزهور",
      status: "completed",
      effectiveStatus: "completed",
      createdAt: Date.now() - 60_000,
      agreedFareMinor: "3500",
    },
  ],
  ratings: [] as unknown[],
  money: { totalMinor: "7000", projects: [] },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-11 سجلّي — إصلاح مراجعة الكود (حالات منفصلة)", () => {
  it("أثناء التحميل لا رسالة خطأ، وبعد الفشل ثم إعادة محاولة ناجحة يظهر السجل", async () => {
    /* الطلب الأول معلّق بيدنا — التحميل يظهر ويبقى حتى نرفض اليد. */
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    serviceMocks.log.mockReturnValueOnce(first).mockResolvedValueOnce(log());
    render(<DriverLogPage />);
    /* التحميل: مكوّن التحميل ولا رسالة خطأ بعد الفتح مباشرة. */
    expect(screen.getByTestId("d11-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل بلا بيانات: حالة الخطأ القائمة بنصّي الكتالوج. */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("d11-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    expect(screen.getByText("حاول مرة أخرى")).toBeTruthy();
    /* «حاول مرة أخرى» يعيد الطلب نفسه (لا window.location.reload) — البيانات تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("d11-log")).toBeTruthy());
    expect(serviceMocks.log).toHaveBeenLastCalledWith("month");
    expect(screen.getByTestId("d11-delivery-row").textContent).toContain("مشروع الزهور");
  });

  it("فشل تغيير الفترة لا يعرض سجل الفترة السابقة على أنه الجديدة، والمحاولة تجلب الجديدة", async () => {
    /* الفترة الأولى (الشهر) تنجح وتعرض سجلها. */
    serviceMocks.log.mockResolvedValueOnce(log());
    render(<DriverLogPage />);
    await waitFor(() => expect(screen.getByTestId("d11-delivery-row").textContent).toContain("مشروع الزهور"));
    /* تغيير الفترة إلى الشهر الماضي يفشل — لا يظهر سجل الشهر على أنه الماضي. */
    serviceMocks.log.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByTestId("d11-period-last_month"));
    await waitFor(() => expect(screen.getByTestId("d11-error")).toBeTruthy());
    expect(screen.queryByTestId("d11-delivery-row")).toBeNull();
    expect(screen.queryByText("مشروع الزهور")).toBeNull();
    /* المحاولة تعيد طلب الفترة الجديدة نفسها وتعرض سجلها. */
    serviceMocks.log.mockResolvedValueOnce(
      log({
        deliveries: [
          {
            bookingId: "b9",
            bookingNo: 12,
            projectName: "مشروع النجوم",
            status: "completed",
            effectiveStatus: "completed",
            createdAt: Date.now() - 60_000,
            agreedFareMinor: "1000",
          },
        ],
      }),
    );
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("d11-delivery-row").textContent).toContain("مشروع النجوم"));
    expect(serviceMocks.log).toHaveBeenLastCalledWith("last_month");
  });

  it("فشل التحديث بعد الاعتراض لا يمسح السجل الظاهر — خطأ أعلاه مع إعادة المحاولة", async () => {
    /* تقييم حديث بلا اعتراض — زر D-12 يظهر. */
    serviceMocks.log.mockResolvedValueOnce(
      log({
        ratings: [
          {
            bookingId: "b1",
            bookingNo: 7,
            projectName: "مشروع الزهور",
            stars: 3,
            reasonKey: null,
            createdAt: Date.now() - 60_000,
            objectionState: "none",
          },
        ],
      }),
    );
    render(<DriverLogPage />);
    await waitFor(() => expect(screen.getByTestId("d11-metrics")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d11-tab-ratings"));
    await waitFor(() => expect(screen.getByTestId("d11-rating-row")).toBeTruthy());
    /* تأكيد الاعتراض ينجح، ثم إعادة التحميل تفشل — السجل باقٍ والخطأ ظاهر. */
    serviceMocks.objectRating.mockResolvedValueOnce({ bookingNo: 7, objectionState: "pending" });
    serviceMocks.log.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByTestId("d12-open-7"));
    fireEvent.click(screen.getByTestId("d12-yes"));
    await waitFor(() => expect(screen.getByTestId("d11-reload-error")).toBeTruthy());
    expect(screen.getByTestId("d11-log")).toBeTruthy();
    expect(screen.getByTestId("d11-rating-row").textContent).toContain("مشروع الزهور");
    /* إعادة المحاولة تصلح العرض. */
    serviceMocks.log.mockResolvedValueOnce(log());
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.queryByTestId("d11-reload-error")).toBeNull());
  });

  it("إصلاح خطأ 2deda92a: فلتر التوصيلات يعمل — «المكتملة» تعرض المكتملة وحدها", async () => {
    /* توصيلتان: مكتملة وغير مكتملة — الفلتر يعرض المكتملة وحدها. */
    serviceMocks.log.mockResolvedValueOnce(
      log({
        deliveries: [
          {
            bookingId: "b1",
            bookingNo: 7,
            projectName: "مشروع الزهور",
            status: "completed",
            effectiveStatus: "completed",
            createdAt: Date.now() - 60_000,
            agreedFareMinor: "3500",
          },
          {
            bookingId: "b2",
            bookingNo: 9,
            projectName: "مشروع النجوم",
            status: "not_completed",
            effectiveStatus: "not_completed",
            createdAt: Date.now() - 60_000,
            agreedFareMinor: "1000",
          },
        ],
      }),
    );
    render(<DriverLogPage />);
    await waitFor(() => expect(screen.getAllByTestId("d11-delivery-row").length).toBe(2));
    /* فلتر «المكتملة»: الصف المكتمل وحده — الخلل كان يعرض shown.deliveries كلها. */
    fireEvent.click(screen.getByText("مكتمل"));
    await waitFor(() => expect(screen.getAllByTestId("d11-delivery-row").length).toBe(1));
    expect(screen.getByTestId("d11-delivery-row").textContent).toContain("مشروع الزهور");
    expect(screen.queryByText("مشروع النجوم")).toBeNull();
  });
});
