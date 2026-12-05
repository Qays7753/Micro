/** @vitest-environment jsdom */
/**
 * D-16 «عدّل معلوماتي» (خطة التسليم 3أ): الشريط «حتى توافق الإدارة، يبقى
 * ملفك بالمعلومات الحالية»، و«أرسل للمراجعة» معطل حتى يتغير شيء، ومع
 * التغيير يرسل الحقول المتغيرة فقط، ومع تعديل معلق يظهر «إن أرسلت هذا،
 * يحل محله».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverEditInfoPage } from "@/pages/delivery/DriverEditInfoPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/edit",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  submit: vi.fn(),
  upload: vi.fn(),
}));

const approvedState = (pendingChange: unknown) => ({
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
    photoMediaId: "m1",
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
  prices: [],
  pendingChange,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
    submitDeliveryProfileEdit: serviceMocks.submit,
    uploadDeliveryMedia: serviceMocks.upload,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-16 عدّل معلوماتي", () => {
  it("الشريط والحقول و«أرسل للمراجعة» معطل قبل أي تغيير", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState(null));
    render(<DriverEditInfoPage />);
    await waitFor(() => expect(screen.getByText("عدّل معلوماتي")).toBeTruthy());
    expect(screen.getByText("حتى توافق الإدارة، يبقى ملفك بالمعلومات الحالية.")).toBeTruthy();
    expect(screen.getByText("يصير الرقم الجديد رقم حسابك بعد القبول.")).toBeTruthy();
    expect(screen.getByTestId("d16-send")).toHaveProperty("disabled", true);
  });

  it("تغيير الاسم يفعل الإرسال ويرسل الحقل المتغير وحده", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState(null));
    serviceMocks.submit.mockResolvedValue({ changeId: "c1" });
    render(<DriverEditInfoPage />);
    await waitFor(() => expect(screen.getByTestId("d16-name")).toBeTruthy());
    fireEvent.change(screen.getByTestId("d16-name"), { target: { value: "أحمد عبد الخطيب" } });
    expect(screen.getByTestId("d16-send")).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByTestId("d16-send"));
    await waitFor(() => expect(serviceMocks.submit).toHaveBeenCalledWith({ displayName: "أحمد عبد الخطيب" }));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/profile"));
  });

  it("تعديل معلق: «لديك تعديل بانتظار المراجعة. إن أرسلت هذا، يحل محله.»", async () => {
    serviceMocks.fetch.mockResolvedValue(
      approvedState({ id: "c0", fields: { displayName: { before: "أ", after: "ب" } }, createdAt: 1 }),
    );
    render(<DriverEditInfoPage />);
    await waitFor(() =>
      expect(screen.getByTestId("d16-pending").textContent).toContain(
        "لديك تعديل بانتظار المراجعة. إن أرسلت هذا، يحل محله.",
      ),
    );
  });
});
