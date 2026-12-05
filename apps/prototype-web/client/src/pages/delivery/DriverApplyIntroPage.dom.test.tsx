/** @vitest-environment jsdom */
/**
 * D-01 «قدّم كسائق» (خطة التسليم 3أ): البداية الجديدة بشرحها وقائمتها،
 * والمسودة القائمة تصير «أكمل تقديمك» مع الخطوة التي وصلها، والتقديم
 * قيد المراجعة يفتح D-03 بدل الدخول.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverApplyIntroPage } from "@/pages/delivery/DriverApplyIntroPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/apply",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

const noApplicationState = {
  application: null,
  profile: {
    displayName: null,
    phone: null,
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
};

vi.mock("@/application/delivery", () => ({
  fetchDeliveryDriverState: serviceMocks.fetch,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-01 قدّم كسائق", () => {
  it("البداية الجديدة: الجمل الثلاث والقائمة و«يستغرق نحو 10 دقائق» وزر البدء", async () => {
    serviceMocks.fetch.mockResolvedValue(noApplicationState);
    render(<DriverApplyIntroPage />);
    await waitFor(() => expect(screen.getByText("وصّل لأصحاب المشاريع")).toBeTruthy());
    expect(screen.getByText("لا تأخذ Micro عمولة. الأجرة لك كاملة.")).toBeTruthy();
    expect(screen.getByText("صورة شخصية واضحة لوجهك")).toBeTruthy();
    expect(screen.getByText("يستغرق نحو 10 دقائق. يمكنك التوقف والإكمال لاحقاً.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("d01-start"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply/1");
  });

  it("مع مسودة: «أكمل تقديمك» مع الخطوة التي وصلها", async () => {
    serviceMocks.fetch.mockResolvedValue({
      ...noApplicationState,
      application: {
        status: "draft",
        driverNo: 1042,
        reachedStep: 4,
        draft: null,
        submittedAt: null,
        resubmittedAt: null,
        rejectedReason: null,
        fixSteps: [],
        suspendedReason: null,
      },
    });
    render(<DriverApplyIntroPage />);
    await waitFor(() => expect(screen.getByTestId("d01-resume-step")).toBeTruthy());
    expect(screen.getByText("أكمل تقديمك")).toBeTruthy();
    expect(screen.getByTestId("d01-resume-step").textContent).toContain("الخطوة 4 من 8");
    fireEvent.click(screen.getByTestId("d01-start"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply/4");
  });

  it("قيد المراجعة: يفتح حالة التقديم D-03", async () => {
    serviceMocks.fetch.mockResolvedValue({
      ...noApplicationState,
      application: {
        status: "submitted",
        driverNo: 1042,
        reachedStep: 8,
        draft: null,
        submittedAt: 1,
        resubmittedAt: null,
        rejectedReason: null,
        fixSteps: [],
        suspendedReason: null,
      },
    });
    render(<DriverApplyIntroPage />);
    await waitFor(() => expect(screen.getByTestId("d01-go-status")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d01-go-status"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/status");
  });
});
