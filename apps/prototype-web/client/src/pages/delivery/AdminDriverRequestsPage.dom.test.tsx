/** @vitest-environment jsdom */
/**
 * A-02 «طلبات السائقين» (خطة التسليم 3أ): الرقائق الثلاث بعداداتها، وصف
 * الطلب بالاسم ورقم السائق ونوع السيارة و«منذ {المدة}» وشارة «تكرار»،
 * والضغط يفتح A-03، والتعديلات تفتح A-04، والفراغ «لا توجد طلبات.».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDriverRequestsPage } from "@/pages/delivery/AdminDriverRequestsPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/admin/delivery/requests",
  search: "",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => wouterMocks.search,
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryApplications: serviceMocks.fetch,
  };
});

const applicationRow = {
  driverProfileId: "d1",
  driverNo: 1042,
  displayName: "أحمد الخطيب",
  phone: "962790123456",
  photoMediaId: null,
  vehicleType: "sedan",
  homeGovernorate: "عمان",
  status: "submitted",
  resubmitted: false,
  submittedAt: Date.now() - 5 * 60_000,
  hasDuplicates: true,
};

const editRow = {
  changeId: "c1",
  driverProfileId: "d1",
  driverNo: 1042,
  displayName: "أحمد الخطيب",
  createdAt: Date.now() - 60_000,
};

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.search = "";
  serviceMocks.fetch.mockImplementation(async (filter: string) =>
    filter === "new"
      ? { applications: [applicationRow], edits: [] }
      : filter === "resubmitted"
        ? { applications: [], edits: [] }
        : { applications: [], edits: [editRow] },
  );
});

afterEach(() => cleanup());

describe("A-02 طلبات السائقين", () => {
  it("الرقائق الثلاث بعداداتها والصف بشارته و«منذ {المدة}»", async () => {
    render(<AdminDriverRequestsPage />);
    await waitFor(() => expect(screen.getByText("طلبات السائقين")).toBeTruthy());
    expect(screen.getByTestId("a02-filter-new").textContent).toContain("جديدة (1)");
    expect(screen.getByTestId("a02-filter-edits").textContent).toContain("تعديلات الملفات (1)");
    const row = screen.getByTestId("a02-application-row");
    expect(row.textContent).toContain("أحمد الخطيب");
    expect(row.textContent).toContain("السائق 1042");
    expect(row.textContent).toContain("تكرار");
    expect(row.textContent).toContain("منذ 5 دقائق");
    fireEvent.click(row);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/requests/d1");
  });

  it("رقاقة التعديلات تعرض صف التعديل وتفتح A-04", async () => {
    render(<AdminDriverRequestsPage />);
    await waitFor(() => expect(screen.getByTestId("a02-filter-edits")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a02-filter-edits"));
    await waitFor(() => expect(screen.getByTestId("a02-edit-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a02-edit-row"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/changes/c1");
  });

  it("الفراغ الصادق «لا توجد طلبات.»", async () => {
    serviceMocks.fetch.mockImplementation(async () => ({ applications: [], edits: [] }));
    render(<AdminDriverRequestsPage />);
    await waitFor(() => expect(screen.getByText("لا توجد طلبات.")).toBeTruthy());
  });
});
