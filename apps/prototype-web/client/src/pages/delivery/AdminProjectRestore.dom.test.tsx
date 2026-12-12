/** @vitest-environment jsdom */
/**
 * أ.14 قرار 3 (لوحة الإدارة — D-009): إعادة حجز التوصيل للمشروع بسببه
 * الإلزامي — الحقل بجانب زر الإعادة في شاشة المشروع الحالية (A-15)،
 * والزر مقفول حتى 3 أحرف كنمط الإيقاف نفسه. الخادم يحرس الإلزام
 * (worker/tests/adminConsole.step2.test.ts)؛ هذا الفحص للواجهة.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminProjectPage } from "@/pages/delivery/AdminProjectPage";

vi.mock("wouter", () => ({
  useLocation: () => ["/v2/admin/project/p-step2", vi.fn()],
  useParams: () => ({ projectId: "p-step2" }),
  useSearch: () => "",
}));

const serviceMocks = vi.hoisted(() => ({
  fetchAdminProject: vi.fn(),
  restoreProjectDeliveryApi: vi.fn(),
  adminNotify: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchAdminProject: serviceMocks.fetchAdminProject,
    restoreProjectDeliveryApi: serviceMocks.restoreProjectDeliveryApi,
    adminNotify: serviceMocks.adminNotify,
  };
});

function suspendedView() {
  return {
    projectId: "p-step2",
    projectName: "مشروع الفحص",
    suspended: true,
    suspensionReason: "سبب الإيقاف القائم",
    bookings: [],
    flags: [],
    log: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAdminProject.mockResolvedValue(suspendedView());
});

afterEach(() => cleanup());

describe("أ.14 — إعادة حجز التوصيل للمشروع بسببه الإلزامي", () => {
  it("الحقل بجانب زر الإعادة، مقفول دونه، وبسببه تُرسل الإعادة", async () => {
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    /* شريط الإيقاف ظاهر، ومعه صندوق الإعادة: الحقل بجانب زر الإعادة. */
    expect(screen.getByTestId("a15-suspended")).toBeTruthy();
    const restoreBox = await waitFor(() => screen.getByTestId("a15-restore-box"));
    expect(restoreBox).toBeTruthy();
    const reasonField = screen.getByTestId("a15-restore-reason");
    const restoreButton = screen.getByTestId("a15-restore-btn");
    expect((restoreButton as HTMLButtonElement).disabled).toBe(true);
    /* سبب أقصر من 3 أحرف لا يفتح الزر. */
    fireEvent.change(reasonField, { target: { value: "غر" } });
    expect((restoreButton as HTMLButtonElement).disabled).toBe(true);
    /* سبب كامل: الإعادة تُرسل بمعرف المشروع وسببه. */
    serviceMocks.restoreProjectDeliveryApi.mockResolvedValue(undefined);
    serviceMocks.fetchAdminProject.mockResolvedValue({ ...suspendedView(), suspended: false });
    fireEvent.change(reasonField, { target: { value: "عاد الالتزام فأعيد الحجز" } });
    expect((restoreButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(restoreButton);
    await waitFor(() =>
      expect(serviceMocks.restoreProjectDeliveryApi).toHaveBeenCalledWith(
        "p-step2",
        "عاد الالتزام فأعيد الحجز",
      ),
    );
    await waitFor(() => expect(screen.getByTestId("a15-restore-done")).toBeTruthy());
  });

  it("مشروع غير موقوف لا يعرض صندوق الإعادة أصلاً", async () => {
    serviceMocks.fetchAdminProject.mockResolvedValue({ ...suspendedView(), suspended: false });
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    expect(screen.queryByTestId("a15-restore-box")).toBeNull();
  });
});
