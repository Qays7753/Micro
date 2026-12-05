/** @vitest-environment jsdom */
/**
 * D-15 «خط ثابت» (خطة التسليم 3أ): الأيام من السبت إلى الجمعة (اختيار
 * متعدد)، و«من» و«إلى» بالمحافظات، ووقت الجلب، وصف السعر الإلزامي لكل
 * وجهة، والحفظ يرسل الأسعار مع الخط، ووضع التعديل يعرض «احذف الخط»
 * بتأكيده.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverRoutePage } from "@/pages/delivery/DriverRoutePage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/route",
  search: "",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
}));

const approvedState = (routes: unknown[]) => ({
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
  routes,
  prices: [],
  pendingChange: null,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
    saveDeliveryDriverRoute: serviceMocks.save,
    deleteDeliveryDriverRoute: serviceMocks.remove,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.search = "";
});

afterEach(() => cleanup());

describe("D-15 خط ثابت — خط جديد", () => {
  it("الأيام السبعة والحقول وحفظ الخط بأسعار وجهاته", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState([]));
    serviceMocks.save.mockResolvedValue({ routeId: "r1" });
    render(<DriverRoutePage />);
    await waitFor(() => expect(screen.getByText("خط جديد")).toBeTruthy());
    expect(screen.getByTestId("d15-day-sat")).toBeTruthy();
    expect(screen.getByTestId("d15-day-fri")).toBeTruthy();

    fireEvent.click(screen.getByTestId("d15-day-sat"));
    fireEvent.change(screen.getByTestId("d15-from"), { target: { value: "عمان" } });
    fireEvent.click(screen.getByTestId("d15-to-الزرقاء"));
    fireEvent.change(screen.getByTestId("d15-pickup"), { target: { value: "08:00" } });
    await waitFor(() => expect(screen.getByTestId("d15-price-الزرقاء")).toBeTruthy());
    fireEvent.change(screen.getByTestId("d15-price-الزرقاء").querySelector("input")!, {
      target: { value: "8" },
    });
    fireEvent.click(screen.getByTestId("d15-save"));
    await waitFor(() =>
      expect(serviceMocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          fromGovernorate: "عمان",
          toGovernorates: ["الزرقاء"],
          days: ["sat"],
          pickupTime: "08:00",
          prices: [{ fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" }],
        }),
      ),
    );
  });

  it("بلا أيام: «اختر يوماً واحداً على الأقل.»", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState([]));
    render(<DriverRoutePage />);
    await waitFor(() => expect(screen.getByText("خط جديد")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d15-save"));
    await waitFor(() => expect(screen.getByText("اختر يوماً واحداً على الأقل.")).toBeTruthy());
    expect(serviceMocks.save).not.toHaveBeenCalled();
  });
});

describe("D-15 خط ثابت — وضع التعديل", () => {
  it("يحمل الخط ويظهر «احذف الخط» بتأكيد الحذف", async () => {
    wouterMocks.search = "?id=r1";
    serviceMocks.fetch.mockResolvedValue(
      approvedState([
        {
          id: "r1",
          fromGovernorate: "عمان",
          toGovernorates: ["إربد"],
          days: ["mon"],
          pickupTime: "07:00",
          pausedWeek: false,
        },
      ]),
    );
    serviceMocks.remove.mockResolvedValue(undefined);
    render(<DriverRoutePage />);
    await waitFor(() => expect(screen.getByText("عدّل الخط")).toBeTruthy());
    expect((screen.getByTestId("d15-from") as HTMLSelectElement).value).toBe("عمان");
    fireEvent.click(screen.getByTestId("d15-delete"));
    await waitFor(() => expect(screen.getByText("هل تحذف هذا الخط؟")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d15-delete-sheet").querySelectorAll("button")[0]!);
    await waitFor(() => expect(serviceMocks.remove).toHaveBeenCalledWith("r1"));
  });
});
