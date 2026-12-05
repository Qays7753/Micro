/** @vitest-environment jsdom */
/**
 * A-04/A-05/A-06/A-07 (خطة التسليم 3أ): قبل وبعد لكل حفل في A-04، ورقائق
 * حالة A-05، وأقسام A-06 بورقة «نبّه» (A-16)، وفحص A-07 بأقسامه
 * وتأكيده.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminProfileChangePage } from "@/pages/delivery/AdminProfileChangePage";
import { AdminDriversPage } from "@/pages/delivery/AdminDriversPage";
import { AdminDriverLogPage } from "@/pages/delivery/AdminDriverLogPage";
import { AdminSuspendDriverPage } from "@/pages/delivery/AdminSuspendDriverPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/admin/delivery",
  search: "",
  params: {} as Record<string, string>,
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => wouterMocks.params,
}));

const serviceMocks = vi.hoisted(() => ({
  fetchChange: vi.fn(),
  acceptChange: vi.fn(),
  rejectChange: vi.fn(),
  fetchDrivers: vi.fn(),
  fetchLog: vi.fn(),
  suspend: vi.fn(),
  reactivate: vi.fn(),
  warn: vi.fn(),
  impact: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryProfileChange: serviceMocks.fetchChange,
    acceptDeliveryProfileChange: serviceMocks.acceptChange,
    rejectDeliveryProfileChange: serviceMocks.rejectChange,
    fetchDeliveryAdminDrivers: serviceMocks.fetchDrivers,
    fetchDeliveryDriverLog: serviceMocks.fetchLog,
    fetchSuspendImpact: serviceMocks.impact,
    suspendDeliveryDriver: serviceMocks.suspend,
    reactivateDeliveryDriver: serviceMocks.reactivate,
    warnDeliveryDriver: serviceMocks.warn,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.params = {};
  wouterMocks.search = "";
});

afterEach(() => cleanup());

describe("A-04 مراجعة تعديل ملف", () => {
  it("قبل وبعد لكل حقل، و«اقبل التعديل» يطبق فورًا، و«ارفض» بسببه", async () => {
    wouterMocks.params = { id: "c1" };
    serviceMocks.fetchChange.mockResolvedValue({
      changeId: "c1",
      driverProfileId: "d1",
      driverNo: 1042,
      displayName: "أحمد الخطيب",
      phone: "962790123456",
      fields: { displayName: { before: "أحمد الخطيب", after: "أحمد عبد الخطيب" } },
      evidence: [],
      createdAt: 1,
    });
    serviceMocks.acceptChange.mockResolvedValue(undefined);
    render(<AdminProfileChangePage />);
    await waitFor(() => expect(screen.getByTestId("a04-field-displayName")).toBeTruthy());
    expect(screen.getByTestId("a04-field-displayName").textContent).toContain("قبل: أحمد الخطيب");
    expect(screen.getByTestId("a04-field-displayName").textContent).toContain("بعد: أحمد عبد الخطيب");
    fireEvent.click(screen.getByTestId("a04-accept"));
    await waitFor(() => expect(serviceMocks.acceptChange).toHaveBeenCalledWith("c1", []));

    serviceMocks.rejectChange.mockResolvedValue(undefined);
    fireEvent.click(screen.getByTestId("a04-reject-open"));
    await waitFor(() => expect(screen.getByTestId("a04-reject-sheet")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a04-reject-reason"), {
      target: { value: "الاسم غير مطابق للهوية." },
    });
    fireEvent.click(screen.getByTestId("a04-reject-send"));
    await waitFor(() =>
      expect(serviceMocks.rejectChange).toHaveBeenCalledWith("c1", "الاسم غير مطابق للهوية."),
    );
  });
});

describe("A-05 كل السائقين", () => {
  it("رقائق الحالة الخمس والصف برقم السائق وشارة الحالة", async () => {
    serviceMocks.fetchDrivers.mockResolvedValue([
      {
        driverProfileId: "d1",
        driverNo: 1042,
        displayName: "أحمد الخطيب",
        photoMediaId: null,
        status: "approved",
        acceptingNew: true,
        ratingAverage: null,
        ratingCount: 0,
        signals30: 0,
      },
    ]);
    render(<AdminDriversPage />);
    await waitFor(() => expect(screen.getByText("كل السائقين")).toBeTruthy());
    expect(screen.getByTestId("a05-filter-suspended").textContent).toBe("موقوف");
    const row = screen.getByTestId("a05-driver-row");
    expect(row.textContent).toContain("أحمد الخطيب");
    expect(row.textContent).toContain("السائق 1042");
    expect(row.textContent).toContain("مقبول");
    fireEvent.click(row);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/drivers/d1");
  });
});

describe("A-06 سجل السائق", () => {
  it("الرأس والمقاييس والأقسام الستة وورقة «نبّه» (A-16) بنصها ومعاينتها", async () => {
    wouterMocks.params = { id: "d1" };
    serviceMocks.fetchLog.mockResolvedValue({
      driverProfileId: "d1",
      driverNo: 1042,
      displayName: "أحمد الخطيب",
      phone: "962790123456",
      photoMediaId: null,
      status: "approved",
      acceptingNew: true,
      suspendedReason: null,
      nationalIdNo: "9876543210",
      homeGovernorate: "عمان",
      homeArea: "ماركا",
      servingGovernorates: ["عمان"],
      vehicleType: "sedan",
      plateNo: "12-34567",
      evidence: [],
      prices: [],
      routes: [],
      fullDayEnabled: false,
      fullDayPriceMinor: null,
      metrics: {
        ratingAverage: null,
        ratingCount: 0,
        completed: 0,
        confirmed: 0,
        signals30: 0,
        bookings30: 0,
        owesByProject: [],
      },
      events: [
        {
          id: 1,
          actorKind: "admin",
          eventType: "application_accepted",
          detailJson: null,
          createdAt: Date.now() - 2 * 3600_000,
        },
      ],
      bookings: [],
    });
    serviceMocks.warn.mockResolvedValue(undefined);
    render(<AdminDriverLogPage />);
    await waitFor(() => expect(screen.getByText("السائق 1042")).toBeTruthy());
    expect(screen.getByText("أكمل 0 من 0")).toBeTruthy();
    expect(screen.getByText("حجزاً مؤكداً")).toBeTruthy();
    expect(screen.getByTestId("a06-tab-log")).toBeTruthy();
    fireEvent.click(screen.getByTestId("a06-tab-log"));
    await waitFor(() =>
      expect(screen.getByTestId("a06-log-row").textContent).toContain("application_accepted"),
    );

    fireEvent.click(screen.getByTestId("a06-warn-open"));
    await waitFor(() => expect(screen.getByTestId("a06-warn-sheet")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a06-warn-text"), { target: { value: "يرجى تحديث الوثائق." } });
    expect(screen.getByTestId("a06-warn-sheet").textContent).toContain(
      "يصل كإشعار: «تنبيه من إدارة Micro: يرجى تحديث الوثائق.»",
    );
    fireEvent.click(screen.getByTestId("a06-warn-send"));
    await waitFor(() => expect(serviceMocks.warn).toHaveBeenCalledWith("d1", "يرجى تحديث الوثائق."));
  });
});

describe("A-07 إيقاف سائق", () => {
  it("أقسام الفحص والسبب الإلزامي وتأكيد الخطوة الثانية", async () => {
    wouterMocks.params = { id: "d1" };
    serviceMocks.impact.mockResolvedValue({
      withDriverBookings: 1,
      confirmedToCancel: 2,
      awaitingToCancel: 1,
    });
    serviceMocks.fetchLog.mockResolvedValue({
      driverProfileId: "d1",
      driverNo: 1042,
      displayName: "أحمد الخطيب",
      phone: "962790123456",
      photoMediaId: null,
      status: "approved",
      acceptingNew: true,
      suspendedReason: null,
      nationalIdNo: null,
      homeGovernorate: null,
      homeArea: null,
      servingGovernorates: [],
      vehicleType: null,
      plateNo: null,
      evidence: [],
      prices: [],
      routes: [],
      fullDayEnabled: false,
      fullDayPriceMinor: null,
      metrics: {
        ratingAverage: null,
        ratingCount: 0,
        completed: 0,
        confirmed: 0,
        signals30: 0,
        bookings30: 0,
        owesByProject: [],
      },
      events: [],
      bookings: [],
    });
    serviceMocks.suspend.mockResolvedValue({
      withDriverBookings: 1,
      confirmedToCancel: 2,
      awaitingToCancel: 1,
    });
    render(<AdminSuspendDriverPage />);
    await waitFor(() => expect(screen.getByText("إيقاف أحمد الخطيب")).toBeTruthy());
    expect(screen.getByText("هذه تستمر، ويصل أصحابها إشعار ليتأكدوا من أغراضهم.")).toBeTruthy();
    expect(
      screen.getByText("يصل أصحابها إشعار ومعه «احجز الطلب نفسه». الإلغاء لا يُحتسب على أحد."),
    ).toBeTruthy();
    expect(screen.getByTestId("a07-open-confirm")).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("a07-reason"), { target: { value: "بلاغات متكررة عن التأخير." } });
    await waitFor(() => expect(screen.getByTestId("a07-open-confirm")).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByTestId("a07-open-confirm"));
    await waitFor(() =>
      expect(screen.getByTestId("a07-confirm-sheet").textContent).toContain(
        "سيُوقف أحمد الخطيب، وتُلغى 3 حجوزات وطلبات.",
      ),
    );
    fireEvent.click(screen.getByTestId("a07-confirm"));
    await waitFor(() => expect(serviceMocks.suspend).toHaveBeenCalledWith("d1", "بلاغات متكررة عن التأخير."));
  });
});
