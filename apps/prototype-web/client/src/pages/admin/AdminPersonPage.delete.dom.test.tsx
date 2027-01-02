/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — البند 7): فعل «حذف الحساب» في صفحة الشخص.
 * يظهر للحساب الموقوف وحده، ويطلب سبباً وتأكيد البيانات المالية وكلمتي
 * «حذف الحساب» قبل أن يُفعَّل الزر، ويرسلها كلها إلى الخادم، ثم يعود إلى
 * «بانتظارك». ورفض الخادم (بلاغ مفتوح) يظهر بنصه.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network/apiClient";
import { useNetworkSession } from "@/app/useNetworkSession";
import AdminPersonPage from "@/pages/admin/AdminPersonPage";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/admin/people/idn_1", navigate],
  useParams: () => ({ identityId: "idn_1" }),
}));

vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    session: { authenticated: true, isAdmin: true },
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchAdminPerson: vi.fn(),
  adminDeleteIdentity: vi.fn(),
  suspendAdminIdentity: vi.fn(),
  liftAdminIdentitySuspension: vi.fn(),
}));

vi.mock("@/application/admin", () => ({
  ADMIN_DELETE_CONFIRM_WORDS: "حذف الحساب",
  ADMIN_LISTING_STATUS_LABELS: {},
  adminSearchKindOf: () => null,
  adminSearchReady: () => true,
  cancelAdminBooking: vi.fn(),
  fetchAdminBookingView: vi.fn(),
  fetchAdminPerson: serviceMocks.fetchAdminPerson,
  fetchAdminSearch: vi.fn(),
  liftAdminIdentitySuspension: serviceMocks.liftAdminIdentitySuspension,
  suspendAdminIdentity: serviceMocks.suspendAdminIdentity,
  adminDeleteIdentity: serviceMocks.adminDeleteIdentity,
}));

vi.mock("@/application/delivery", () => ({
  reactivateDeliveryDriver: vi.fn(),
}));

function person(suspended: boolean): Record<string, unknown> {
  return {
    isAdmin: false,
    identity: {
      identityId: "idn_1",
      displayName: "مستخدم موقوف",
      email: "suspended@example.test",
      phone: null,
      createdAt: 1_700_000_000_000,
      suspended,
      suspendedAt: suspended ? 1_700_000_000_000 : null,
    },
    projects: [],
    listings: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.adminDeleteIdentity.mockResolvedValue(undefined);
});

afterEach(() => cleanup());

describe("البند 7 — حذف حساب موقوف من صفحة الشخص", () => {
  it("الحساب غير الموقوف: لا زر حذف", async () => {
    serviceMocks.fetchAdminPerson.mockResolvedValue(person(false));
    render(<AdminPersonPage />);
    await waitFor(() => expect(screen.getByTestId("admin-person-page")).toBeTruthy());
    expect(screen.queryByTestId("admin-person-delete-open")).toBeNull();
    expect(screen.getByTestId("admin-person-suspend-open")).toBeTruthy();
  });

  it("الموقوف: الزر يفتح ورقة بسبب وتأكيد البيانات المالية والكلمات المكتوبة، ولا يُفعَّل قبلها", async () => {
    serviceMocks.fetchAdminPerson.mockResolvedValue(person(true));
    render(<AdminPersonPage />);
    await waitFor(() => expect(screen.getByTestId("admin-person-delete-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("admin-person-delete-open"));
    expect(screen.getByTestId("admin-person-sheet").textContent).toContain("حذف الحساب");
    expect(screen.getByTestId("admin-person-delete-financial").closest("label")?.textContent).toContain(
      "أكّد صاحب الحساب أنه لا يريد نسخة من بياناته المالية، أو أنه استلمها.",
    );
    const confirm = screen.getByTestId("admin-person-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-person-reason"), {
      target: { value: "طلب صاحب الحساب بالبريد" },
    });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("admin-person-delete-financial"));
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-person-delete-words"), { target: { value: "حذف حسابي" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-person-delete-words"), { target: { value: "حذف الحساب" } });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(serviceMocks.adminDeleteIdentity).toHaveBeenCalledWith("idn_1", {
        reason: "طلب صاحب الحساب بالبريد",
        confirm: "حذف الحساب",
        financialDataConfirmed: true,
      }),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/admin"));
  });

  it("رفض الخادم (بلاغ مفتوح) يظهر بنصه وتبقى الورقة", async () => {
    serviceMocks.fetchAdminPerson.mockResolvedValue(person(true));
    serviceMocks.adminDeleteIdentity.mockRejectedValue(
      new ApiError(409, {
        code: "conflict",
        message: "تغيّرت البيانات.",
        details: {
          reason: "open_report_blocks_deletion",
          message: "يوجد بلاغ مفتوح عن هذا الحساب في السوق.",
        },
      }),
    );
    render(<AdminPersonPage />);
    await waitFor(() => expect(screen.getByTestId("admin-person-delete-open")).toBeTruthy());
    fireEvent.click(screen.getByTestId("admin-person-delete-open"));
    fireEvent.change(screen.getByTestId("admin-person-reason"), { target: { value: "طلب موثق" } });
    fireEvent.click(screen.getByTestId("admin-person-delete-financial"));
    fireEvent.change(screen.getByTestId("admin-person-delete-words"), { target: { value: "حذف الحساب" } });
    fireEvent.click(screen.getByTestId("admin-person-confirm"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("يوجد بلاغ مفتوح عن هذا الحساب"),
    );
    expect(screen.getByTestId("admin-person-sheet")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalledWith("/admin");
  });
});
