/** @vitest-environment jsdom */
/**
 * D-04 «مرحباً بك» (خطة التسليم 3أ): الرقم وقائمة المهام الثلاث، وزر
 * المتابعة معطل قبل إنجاز الإشعارات (إلزامية قبل المتابعة)، ومهمتها تفتح
 * G-05، والعودة منها تُنجزها فيتفعل الزر.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverWelcomePage } from "@/pages/delivery/DriverWelcomePage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/welcome",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

const approvedState = (routes: unknown[] = []) => ({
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
  routes,
  prices: [],
  pendingChange: null,
  rejectedChangeReason: null,
});

/* 6.2: باب البيت صار يحمل shareDriverProfile أيضاً — ننشر الوحدة الحقيقية
 * (المساعد يُختبر عبر كعب navigator.share/clipboard نفسه) ونحجب الشبكة فقط. */
vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-04 مرحباً بك", () => {
  it("الرقم والمهام الثلاث وزر المتابعة معطل قبل الإشعارات", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByText("أنت سائق في Micro")).toBeTruthy());
    expect(screen.getByTestId("d04-driver-no").textContent).toBe("1042");
    expect(screen.getByText("فعّل الإشعارات وجرّبها")).toBeTruthy();
    expect(screen.getByText("شارك ملفك")).toBeTruthy();
    expect(screen.getByText("أضف خطاً ثابتاً")).toBeTruthy();
    expect(screen.getByTestId("d04-go")).toHaveProperty("disabled", true);
  });

  it("مهمة الإشعارات تفتح G-05، والعودة منها تُنجزها فيتفعل الزر", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByTestId("d04-task-notifications")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d04-task-notifications").querySelector("button")!);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/notifications/setup"));

    // العودة من G-05 إلى صفحة الترحيب (المسار نفسه مع العلم المضيوط)
    cleanup();
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByTestId("d04-go")).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByTestId("d04-go"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/profile");
  });

  /* 6.2 (SYS-91): الإنجاز بعد نجاح مؤكد فقط — المشاركة برابط ‎/d/1042،
   * والإلغاء (AbortError) لا ينجز (كان الزر ينجز المهمة فورًا قبل 6.2). */
  it("مشاركة الملف تنجح ⇒ المهمة تكتمل بعد نجاح مؤكد", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByTestId("d04-task-share")).toBeTruthy());
    expect(screen.getByTestId("d04-task-share").getAttribute("data-done")).toBe("false");
    fireEvent.click(screen.getByTestId("d04-task-share").querySelector("button")!);
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        title: "ملف السائق على Micro",
        url: `${window.location.origin}/d/1042`,
      }),
    );
    await waitFor(() => expect(screen.getByTestId("d04-task-share").getAttribute("data-done")).toBe("true"));
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });

  it("إلغاء المستخدم للمشاركة (AbortError) ⇒ لا إنجاز", async () => {
    const share = vi
      .fn<(data?: ShareData) => Promise<void>>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByTestId("d04-task-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d04-task-share").querySelector("button")!);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("d04-task-share").getAttribute("data-done")).toBe("false");
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });

  it("المشاركة غائبة ⇒ النسخ الاحتياطي ينجز المهمة", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverWelcomePage />);
    await waitFor(() => expect(screen.getByTestId("d04-task-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d04-task-share").querySelector("button")!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/d/1042`));
    await waitFor(() => expect(screen.getByTestId("d04-task-share").getAttribute("data-done")).toBe("true"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
});
