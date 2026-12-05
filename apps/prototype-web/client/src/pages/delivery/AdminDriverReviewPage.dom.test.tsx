/** @vitest-environment jsdom */
/**
 * A-03 «مراجعة تقديم سائق» (خطة التسليم 3أ): تنبيه التكرار أولًا بسطره
 * («الرقم الوطني مسجّل على السائق … (مرفوض).»)، وسبب الرفض السابق مع «ما
 * تغيّر»، والوثائق بمقولة مقبولة/مرفوضة وتاريخ الانتهاء، و«اقبل السائق»
 * معطل حتى تكتمل القرارات («راجع كل الوثائق أولاً.»)، ومربع «اتصلت به
 * وتأكدت منه» قبل التأكيد، و«ارفض» بسببه وخطواته.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDriverReviewPage } from "@/pages/delivery/AdminDriverReviewPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/admin/delivery/requests/d1",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({ id: "d1" }),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  accept: vi.fn(),
  reject: vi.fn(),
}));

const detail = (overrides: Record<string, unknown> = {}) => ({
  driverProfileId: "d1",
  driverNo: 1042,
  status: "submitted",
  displayName: "أحمد الخطيب",
  phone: "962790123456",
  photoMediaId: "m1",
  nationalIdNo: "9876543210",
  homeGovernorate: "عمان",
  homeArea: "ماركا",
  servingGovernorates: ["عمان", "الزرقاء"],
  vehicleType: "sedan",
  plateNo: "12-34567",
  evidence: [
    { id: "e1", category: "identity", status: "pending", mediaId: "m1", expiresAt: null },
    { id: "e2", category: "license", status: "pending", mediaId: "m2", expiresAt: null },
    { id: "e3", category: "vehicle_ownership", status: "pending", mediaId: "m3", expiresAt: null },
  ],
  prices: [{ id: "p1", fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" }],
  routes: [],
  fullDayEnabled: true,
  fullDayPriceMinor: "25000",
  duplicates: [
    { kind: "national_id_no" as const, driverNo: 871, status: "rejected" as const },
    { kind: "phone" as const, driverNo: 655, status: "suspended_new" as const },
  ],
  changedFields: ["about"],
  previousRejectReason: "الصورة غير واضحة.",
  resubmitted: true,
  submittedAt: Date.now() - 3600_000,
  ...overrides,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryApplication: serviceMocks.fetch,
    acceptDeliveryApplication: serviceMocks.accept,
    rejectDeliveryApplication: serviceMocks.reject,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("A-03 مراجعة تقديم سائق", () => {
  it("تنبيه التكرار أولًا بسطوره وسبب الرفض السابق و«ما تغيّر»", async () => {
    serviceMocks.fetch.mockResolvedValue(detail());
    render(<AdminDriverReviewPage />);
    await waitFor(() => expect(screen.getAllByText("أحمد الخطيب").length).toBeGreaterThanOrEqual(1));
    const duplicates = screen.getByTestId("a03-duplicates");
    expect(duplicates.textContent).toContain("الرقم الوطني مسجّل على السائق 871 (مرفوض).");
    expect(duplicates.textContent).toContain("رقم الهاتف مسجّل على السائق 655 (موقوف).");
    const prev = screen.getByTestId("a03-prev-reject");
    expect(prev.textContent).toContain("سبب الرفض السابق: الصورة غير واضحة.");
    expect(prev.textContent).toContain("ما تغيّر: about");
    expect(screen.getByText("المعلومات")).toBeTruthy();
    expect(screen.getByText("الأسعار والخطوط واليوم الكامل")).toBeTruthy();
  });

  it("«اقبل السائق» معطل حتى تكتمل قرارات الوثائق بتواريخها", async () => {
    serviceMocks.fetch.mockResolvedValue(detail());
    render(<AdminDriverReviewPage />);
    await waitFor(() => expect(screen.getByTestId("a03-accept-open")).toBeTruthy());
    expect(screen.getByTestId("a03-accept-open")).toHaveProperty("disabled", true);
    expect(screen.getByText("راجع كل الوثائق أولاً.")).toBeTruthy();
  });

  it("قبول كامل الوثائق يفعل القبول، ومربع الاتصال إلزامي قبل التأكيد", async () => {
    serviceMocks.fetch.mockResolvedValue(detail());
    serviceMocks.accept.mockResolvedValue(undefined);
    render(<AdminDriverReviewPage />);
    await waitFor(() => expect(screen.getByTestId("a03-doc-identity")).toBeTruthy());
    for (const category of ["identity", "license", "vehicle_ownership"] as const) {
      const radios = screen.getByTestId(`a03-doc-${category}`).querySelectorAll("input[type=radio]");
      fireEvent.click(radios[0]);
      const expiry = await screen.findByTestId(`a03-expiry-${category}`);
      fireEvent.change(expiry, { target: { value: "2027-01-01" } });
    }
    await waitFor(() => expect(screen.getByTestId("a03-accept-open")).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByTestId("a03-accept-open"));
    await waitFor(() => expect(screen.getByTestId("a03-accept")).toBeTruthy());
    expect(screen.getByText(/اتصلت به على 962790123456 وتأكدت منه./)).toBeTruthy();
    expect(screen.getByTestId("a03-accept")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByTestId("a03-phone-confirmed"));
    fireEvent.click(screen.getByTestId("a03-accept"));
    await waitFor(() => expect(serviceMocks.accept).toHaveBeenCalled());
  });

  it("«ارفض»: سبب إلزامي وخطوات الإصلاح تصل مع الطلب", async () => {
    serviceMocks.fetch.mockResolvedValue(detail());
    serviceMocks.reject.mockResolvedValue(undefined);
    render(<AdminDriverReviewPage />);
    await waitFor(() => expect(screen.getByTestId("a03-reject-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a03-reject-open"));
    await waitFor(() => expect(screen.getByTestId("a03-reject-sheet")).toBeTruthy());
    expect(screen.getByText("ماذا يجب أن يصحّح؟")).toBeTruthy();
    fireEvent.change(screen.getByTestId("a03-reject-reason"), {
      target: { value: "الصورة غير واضحة والوثائق قديمة." },
    });
    fireEvent.click(screen.getByTestId("a03-reject-send"));
    await waitFor(() =>
      expect(serviceMocks.reject).toHaveBeenCalledWith("d1", "الصورة غير واضحة والوثائق قديمة.", []),
    );
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/requests"));
  });
});
