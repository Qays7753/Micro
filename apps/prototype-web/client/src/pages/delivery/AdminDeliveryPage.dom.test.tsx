/** @vitest-environment jsdom */
/**
 * A-01 «التوصيل: المهام والبحث» (خطة التسليم 3أ): هيكل المهام بعداداتها
 * و«أقدمها منذ {المدة}»، و«لا شيء ينتظرك.» عند الفراغ، والبحث (A-14)
 * بنتائجه الثلاثة، ورابطا «كل السائقين» و«دعوات السائقين».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDeliveryPage } from "@/pages/delivery/AdminDeliveryPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/admin/delivery",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  queue: vi.fn(),
  search: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryAdminQueue: serviceMocks.queue,
    deliveryAdminSearch: serviceMocks.search,
  };
});

const EMPTY_QUEUE = {
  applicationsNew: 0,
  applicationsResubmitted: 0,
  profileEditsPending: 0,
  documentsExpiring: 0,
  documentsExpired: 0,
  withAdminBookings: 0,
  oldestApplicationAt: null,
  oldestProfileEditAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("A-01 التوصيل: المهام والبحث", () => {
  it("الفراغ الصادق: «لا شيء ينتظرك.» مع صفوف المهام بأصفارها", async () => {
    serviceMocks.queue.mockResolvedValue(EMPTY_QUEUE);
    render(<AdminDeliveryPage />);
    await waitFor(() => expect(screen.getByText("لا شيء ينتظرك.")).toBeTruthy());
    expect(screen.getByText("طلبات السائقين")).toBeTruthy();
    expect(screen.getByText("تعديلات الملفات")).toBeTruthy();
    expect(screen.getByText("الإشارات المتكررة")).toBeTruthy();
    expect(screen.getByTestId("a01-task-applications").textContent).toContain("0");
  });

  it("مهام غير فارغة: العدادات و«أقدمها منذ…» والضغط يفتح الطابور", async () => {
    serviceMocks.queue.mockResolvedValue({
      ...EMPTY_QUEUE,
      applicationsNew: 2,
      oldestApplicationAt: Date.now() - 3 * 3600_000,
    });
    render(<AdminDeliveryPage />);
    await waitFor(() =>
      expect(screen.getByTestId("a01-task-applications").textContent).toContain("طلبات السائقين"),
    );
    expect(screen.getByTestId("a01-task-applications").textContent).toContain("2");
    expect(screen.getByTestId("a01-task-applications").textContent).toContain("منذ 3 ساعات");
    fireEvent.click(screen.getByTestId("a01-task-applications"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/requests");
  });

  it("البحث يعرض نتائجه الثلاثة وفراغها الصادق", async () => {
    serviceMocks.queue.mockResolvedValue(EMPTY_QUEUE);
    serviceMocks.search.mockResolvedValue({
      drivers: [
        {
          driverProfileId: "d1",
          driverNo: 1042,
          displayName: "أحمد الخطيب",
          phone: "962790123456",
          status: "approved",
        },
      ],
      bookings: [],
      projects: [],
    });
    render(<AdminDeliveryPage />);
    await waitFor(() => expect(screen.getByTestId("a01-search-input")).toBeTruthy());
    /* 4أ — A-14: البحث بالاسم يظهر صفحة النتائج بأقسامها الثلاثة. */
    fireEvent.change(screen.getByTestId("a01-search-input"), { target: { value: "أحمد" } });
    fireEvent.submit(screen.getByTestId("a01-search-input").closest("form")!);
    await waitFor(() => expect(screen.getByText("السائقون")).toBeTruthy());
    expect(screen.getByText(/السائق 1042 — أحمد الخطيب/)).toBeTruthy();

    /* 4أ — A-14 الفتح المباشر: رقم السائق الكامل المطابق يفتح سجله بلا
     * صفحة نتائج (المواصفة §10/A-14). */
    fireEvent.change(screen.getByTestId("a01-search-input"), { target: { value: "1042" } });
    fireEvent.submit(screen.getByTestId("a01-search-input").closest("form")!);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/drivers/d1"));

    serviceMocks.search.mockResolvedValue({ drivers: [], bookings: [], projects: [] });
    fireEvent.change(screen.getByTestId("a01-search-input"), { target: { value: "لاشيء" } });
    fireEvent.submit(screen.getByTestId("a01-search-input").closest("form")!);
    await waitFor(() => expect(screen.getByText(/لا توجد نتائج لـ/)).toBeTruthy());
  });
});
