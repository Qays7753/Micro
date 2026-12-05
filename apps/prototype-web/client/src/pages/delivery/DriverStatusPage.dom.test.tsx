/** @vitest-environment jsdom */
/**
 * D-03 «حالة التقديم» (خطة التسليم 3أ): قيد المراجعة برقم السائق
 * و«اعرض ما أرسلت»، ومرفوض بالسبب الحرفي و«صحّح وأعد التقديم» يفتح أول
 * خطوة حددتها الإدارة، وموقوف بسببه.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverStatusPage } from "@/pages/delivery/DriverStatusPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/status",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

const stateFor = (application: Record<string, unknown> | null) => ({
  application,
  profile: {
    displayName: "أحمد الخطيب",
    phone: "962790123456",
    photoMediaId: null,
    vehicleType: null,
    plateNo: null,
    homeGovernorate: null,
    homeArea: null,
    servingGovernorates: [],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    acceptingNew: false,
  },
  evidence: [],
  routes: [],
  prices: [],
  pendingChange: null,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", () => ({
  fetchDeliveryDriverState: serviceMocks.fetch,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-03 حالة التقديم", () => {
  it("قيد المراجعة: الرأس والهاتف ورقم السائق وزر «اعرض ما أرسلت»", async () => {
    serviceMocks.fetch.mockResolvedValue(
      stateFor({
        status: "submitted",
        driverNo: 1042,
        reachedStep: 8,
        draft: null,
        submittedAt: 1,
        resubmittedAt: null,
        rejectedReason: null,
        fixSteps: [],
        suspendedReason: null,
      }),
    );
    render(<DriverStatusPage />);
    await waitFor(() => expect(screen.getByText("طلبك لدى الإدارة")).toBeTruthy());
    expect(screen.getByText(/نراجع معلوماتك ووثائقك، ونتصل بك على/)).toBeTruthy();
    expect(screen.getByText(/رقمك كسائق: 1042/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("d03-show-sent"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply/8");
  });

  it("مرفوض: السبب داخل البئر حرفيًا و«صحّح وأعد التقديم» يفتح أول خطوة محددة", async () => {
    serviceMocks.fetch.mockResolvedValue(
      stateFor({
        status: "rejected",
        driverNo: 1042,
        reachedStep: 8,
        draft: null,
        submittedAt: 1,
        resubmittedAt: null,
        rejectedReason: "الصورة غير واضحة.",
        fixSteps: [1, 3],
        suspendedReason: null,
      }),
    );
    render(<DriverStatusPage />);
    await waitFor(() => expect(screen.getByText("لم يُقبل طلبك")).toBeTruthy());
    expect(screen.getByTestId("d03-reject-reason").textContent).toBe("الصورة غير واضحة.");
    fireEvent.click(screen.getByTestId("d03-fix-resend"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply/1");
  });

  it("موقوف: السبب وجملة «لا تظهر في الدليل، ولا تصلك طلبات جديدة.»", async () => {
    serviceMocks.fetch.mockResolvedValue(
      stateFor({
        status: "suspended_new",
        driverNo: 1042,
        reachedStep: 8,
        draft: null,
        submittedAt: 1,
        resubmittedAt: null,
        rejectedReason: null,
        fixSteps: [],
        suspendedReason: "بلاغات متكررة.",
      }),
    );
    render(<DriverStatusPage />);
    await waitFor(() => expect(screen.getByText("حسابك كسائق موقوف")).toBeTruthy());
    expect(screen.getByText("لا تظهر في الدليل، ولا تصلك طلبات جديدة.")).toBeTruthy();
    expect(screen.getByTestId("d03-suspend-reason").textContent).toBe("بلاغات متكررة.");
  });
});
