/** @vitest-environment jsdom */
/**
 * D-14 «أسعاري» (خطة التسليم 3أ): سعر المحافظة أولًا، و«احفظ الأسعار»
 * يرسل الأسعار الثواني الدنيا للخادم (دينار 3.5 → 3500)، والسعر المنزلي
 * يرفض بالرسالة المخصصة.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverPricesPage } from "@/pages/delivery/DriverPricesPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/prices",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  save: vi.fn(),
}));

const stateWith = (prices: unknown[]) => ({
  application: {
    status: "approved",
    driverNo: 1042,
    reachedStep: 8,
    draft: null,
    submittedAt: 1,
    resubmittedAt: null,
    rejectedReason: null,
    fixSteps: [],
    suspendedReason: null,
  },
  profile: {
    displayName: "أحمد الخطيب",
    phone: "962790123456",
    photoMediaId: null,
    vehicleType: "sedan",
    plateNo: "12-34567",
    homeGovernorate: "عمان",
    homeArea: "ماركا",
    servingGovernorates: ["عمان"],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    acceptingNew: true,
  },
  evidence: [],
  routes: [],
  prices,
  pendingChange: null,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
    saveDeliveryDriverPrices: serviceMocks.save,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-14 أسعاري", () => {
  it("«كل سعر للاتجاهين» والسعر داخل المحافظة أولًا", async () => {
    serviceMocks.fetch.mockResolvedValue(
      stateWith([
        { id: "p1", fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
        { id: "p2", fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
      ]),
    );
    render(<DriverPricesPage />);
    await waitFor(() => expect(screen.getByText("أسعاري")).toBeTruthy());
    expect(screen.getByText("كل سعر للاتجاهين.")).toBeTruthy();
    expect(screen.getByTestId("d14-home-price")).toHaveProperty("value", "3.500");
    expect(screen.getByText(/عمان ← الزرقاء/)).toBeTruthy();
  });

  it("الحفظ يحول الدينار إلى ثوانٍ دنيا (3.5 → 3500) ويرسل للخادم", async () => {
    serviceMocks.fetch.mockResolvedValue(stateWith([]));
    serviceMocks.save.mockResolvedValue(undefined);
    render(<DriverPricesPage />);
    await waitFor(() => expect(screen.getByTestId("d14-home-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("d14-home-price"), { target: { value: "3.5" } });
    fireEvent.click(screen.getByTestId("d14-save"));
    await waitFor(() =>
      expect(serviceMocks.save).toHaveBeenCalledWith([
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
      ]),
    );
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/profile"));
  });

  it("سعر غير صالح يعرض «حدد سعرك داخل {المحافظة}.» ولا يرسل", async () => {
    serviceMocks.fetch.mockResolvedValue(stateWith([]));
    render(<DriverPricesPage />);
    await waitFor(() => expect(screen.getByTestId("d14-home-price")).toBeTruthy());
    fireEvent.change(screen.getByTestId("d14-home-price"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("d14-save"));
    await waitFor(() => expect(screen.getByTestId("d14-error-notice")).toBeTruthy());
    expect(serviceMocks.save).not.toHaveBeenCalled();
  });
});
