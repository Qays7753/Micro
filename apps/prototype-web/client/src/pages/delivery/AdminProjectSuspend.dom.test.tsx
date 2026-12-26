/** @vitest-environment jsdom */
/**
 * M-17 (أمر حماية البيانات والتوصيل 26/12/2026): إيقاف حجز التوصيل
 * للمشروع داخل شاشة المشروع الإدارية نفسها — بجانب «إعادة التوصيل»
 * بسببه الإلزامي (3 أحرف على الأقل) وخطوة تأكيد ورسالة عند الفشل.
 *
 * الاختباران نُقلا من QuickProjectPages.dom.test.tsx حيث كانا يفحصان
 * الشاشة المستقلة المحذوفة (كانت تسرد «مشاريعي» — مشاريع المدير نفسه —
 * فتكون فارغة دائماً لأن المدير لا يملك مشاريع): تعديل موثّق لا حذف؛
 * الحالتان نفسيهما (السبب ثم الإيقاف يعرض أثر الإلغاء، والزر معطل دون
 * سبب) زائد حالة الفشل التي أمر البند بمعالجتها. الخادم يحرس
 * الإلزامية والصلاحيات (adminConsole.step2)؛ هذا الفحص للواجهة.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminProjectPage } from "@/pages/delivery/AdminProjectPage";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/delivery/projects/p-m17", vi.fn()],
  useParams: () => ({ projectId: "p-m17" }),
  useSearch: () => "",
}));

const serviceMocks = vi.hoisted(() => ({
  fetchAdminProject: vi.fn(),
  suspendProjectDeliveryApi: vi.fn(),
  restoreProjectDeliveryApi: vi.fn(),
  adminNotify: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchAdminProject: serviceMocks.fetchAdminProject,
    suspendProjectDeliveryApi: serviceMocks.suspendProjectDeliveryApi,
    restoreProjectDeliveryApi: serviceMocks.restoreProjectDeliveryApi,
    adminNotify: serviceMocks.adminNotify,
  };
});

function activeView() {
  return {
    projectId: "p-m17",
    projectName: "مشروع مستخدم آخر",
    suspended: false,
    suspensionReason: null,
    bookings: [],
    flags: [],
    log: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAdminProject.mockResolvedValue(activeView());
});

afterEach(() => cleanup());

describe("M-17 — إيقاف حجز التوصيل داخل شاشة المشروع", () => {
  it("السبب ثم زر الإيقاف يفتح التأكيد، و«نعم، أوقف» وحدها ترسل وتعرض أثر الإلغاء (ر-أ7/ر-ص12)", async () => {
    serviceMocks.suspendProjectDeliveryApi.mockResolvedValue({ cancelledOpenRequests: 2 });
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    const reasonField = screen.getByTestId("a15-suspend-reason");
    const suspendButton = screen.getByTestId("a15-suspend-btn");
    /* الزر مقفول دون سبب — الإيقاف لا يُرسل من الضغطة الأولى. */
    expect((suspendButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(reasonField, { target: { value: "سفر طويل" } });
    expect((suspendButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(suspendButton);
    await waitFor(() => expect(screen.getByTestId("a15-suspend-confirm")).toBeTruthy());
    /* داخل التأكيد وحده يُرسل الإيقاف بمعرف المشروع وسببه. */
    expect(serviceMocks.suspendProjectDeliveryApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("a15-suspend-confirm-btn"));
    await waitFor(() =>
      expect(serviceMocks.suspendProjectDeliveryApi).toHaveBeenCalledWith("p-m17", "سفر طويل"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("a15-suspend-done").textContent).toBe("أُلغيت 2 طلبات مفتوحة."),
    );
  });

  it("الرجوع من التأكيد يبقي المشروع كما هو — لا إرسال", async () => {
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-suspend-box")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a15-suspend-reason"), { target: { value: "سبب كافٍ" } });
    fireEvent.click(screen.getByTestId("a15-suspend-btn"));
    await waitFor(() => expect(screen.getByTestId("a15-suspend-confirm")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a15-suspend-cancel"));
    await waitFor(() => expect(screen.queryByTestId("a15-suspend-confirm")).toBeNull());
    expect(serviceMocks.suspendProjectDeliveryApi).not.toHaveBeenCalled();
  });

  it("فشل الإيقاف يعرض رسالة ولا يُبتلع صمتاً (الشاشة القديمة لم تكن تعالجه)", async () => {
    serviceMocks.suspendProjectDeliveryApi.mockRejectedValue(new Error("network"));
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-suspend-box")).toBeTruthy());
    fireEvent.change(screen.getByTestId("a15-suspend-reason"), { target: { value: "سبب كافٍ" } });
    fireEvent.click(screen.getByTestId("a15-suspend-btn"));
    await waitFor(() => expect(screen.getByTestId("a15-suspend-confirm")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a15-suspend-confirm-btn"));
    await waitFor(() => expect(screen.getByTestId("a15-suspend-error")).toBeTruthy());
    expect(screen.queryByTestId("a15-suspend-done")).toBeNull();
  });

  it("مشروع موقوف لا يعرض صندوق الإيقاف (يعرض الإعادة بدلاً منه)", async () => {
    serviceMocks.fetchAdminProject.mockResolvedValue({
      ...activeView(),
      suspended: true,
      suspensionReason: "السبب القائم",
    });
    render(<AdminProjectPage />);
    await waitFor(() => expect(screen.getByTestId("a15-restore-box")).toBeTruthy());
    expect(screen.queryByTestId("a15-suspend-box")).toBeNull();
  });
});
