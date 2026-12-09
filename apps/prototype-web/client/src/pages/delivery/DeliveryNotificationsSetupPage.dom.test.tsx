/** @vitest-environment jsdom */
/**
 * G-05 — فعّل الإشعارات وجرّبها (خطة التسليم 2أ بند 6): الخطوة 1 تطلب
 * الإذن (منحًا ورفضًا)، والخطوة 2 ترسل إشعار التجربة وتعرض السؤال بعد
 * الوصول، وإعادة المحاولة تعيد الإرسال، وخطوات iPhone الثلاث تظهر على
 * iOS قبل إضافة التطبيق للشاشة الرئيسية.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryNotificationsSetupPage } from "@/pages/delivery/DeliveryNotificationsSetupPage";

const serviceMocks = vi.hoisted(() => ({
  sendTrial: vi.fn(),
  registerPush: vi.fn(),
  fetchPushConfig: vi.fn(),
  subscribe: vi.fn(),
}));

vi.mock("@/application/delivery", () => ({
  sendDeliveryTestNotification: serviceMocks.sendTrial,
}));

vi.mock("@/application/network", () => ({
  ApiError: class ApiError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  },
  registerPushSubscription: serviceMocks.registerPush,
  fetchPushConfig: serviceMocks.fetchPushConfig,
  subscribeDeviceForPush: serviceMocks.subscribe,
}));

type NotificationShape = {
  permission: NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
};

function stubNotification(permission: NotificationPermission): NotificationShape {
  const notification = {
    permission,
    requestPermission: vi.fn().mockResolvedValue(permission),
  } as unknown as NotificationShape;
  vi.stubGlobal("Notification", notification);
  return notification;
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchPushConfig.mockResolvedValue({ configured: false, publicKey: null });
  serviceMocks.subscribe.mockResolvedValue(null);
  vi.unstubAllGlobals();
  // سطح مكتب افتراضيًا (لا خطوات iPhone) — اختبار iOS يعيد تعريفها.
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux) desktop" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("G-05 فعّل الإشعارات وجرّبها", () => {
  it("الخطوة 1: منح الإذن ينقل للتجربة، ثم الإرسال يعرض السؤال", async () => {
    const notification = stubNotification("default");
    notification.requestPermission = vi.fn().mockResolvedValue("granted");
    render(<DeliveryNotificationsSetupPage />);

    fireEvent.click(screen.getByTestId("notification-enable"));
    await waitFor(() => expect(notification.requestPermission).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("notification-send-trial")).toBeTruthy());

    serviceMocks.sendTrial.mockResolvedValue({ pushStatus: "skipped_not_configured" });
    fireEvent.click(screen.getByTestId("notification-send-trial"));
    await waitFor(() => expect(serviceMocks.sendTrial).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("trial-arrived")).toBeTruthy());
    expect(screen.getByText("هل وصلك الإشعار؟")).toBeTruthy();
    // زر إعادة المحاولة يعيد الإرسال
    fireEvent.click(screen.getByTestId("trial-retry"));
    await waitFor(() => expect(serviceMocks.sendTrial).toHaveBeenCalledTimes(2));
  });

  it("الخطوة 1: رفض الإذن يعرض الحالة الصادقة المغلقة", async () => {
    const notification = stubNotification("default");
    notification.requestPermission = vi.fn().mockResolvedValue("denied");
    render(<DeliveryNotificationsSetupPage />);

    fireEvent.click(screen.getByTestId("notification-enable"));
    await waitFor(() => expect(notification.requestPermission).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        screen.getByText("الإشعارات مغلقة في المتصفح. افتحها من إعدادات المتصفح، ثم الإشعارات، وفعّل Micro."),
      ).toBeTruthy(),
    );
  });

  it("خطوات iPhone الثلاث تظهر على iOS بلا إضافة للشاشة الرئيسية", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" });
    stubNotification("default");
    render(<DeliveryNotificationsSetupPage />);
    expect(screen.getByTestId("ios-steps")).toBeTruthy();
    expect(screen.getByText("اضغط زر المشاركة في أسفل Safari.")).toBeTruthy();
    expect(screen.getByText('اختر "إضافة إلى الشاشة الرئيسية".')).toBeTruthy();
    expect(screen.getByText("افتح Micro من الأيقونة الجديدة.")).toBeTruthy();
  });

  it("الخطوة 1 مع VAPID مهيأ: ينشئ الاشتراك بمفتاح التطبيق ويسجّله خادميًا", async () => {
    const notification = stubNotification("default");
    notification.requestPermission = vi.fn().mockResolvedValue("granted");
    serviceMocks.fetchPushConfig.mockResolvedValue({ configured: true, publicKey: "BPublicKey" });
    serviceMocks.subscribe.mockResolvedValue({
      endpoint: "https://push.example.test/subscription",
      keys: { p256dh: "key", auth: "auth" },
    });
    render(<DeliveryNotificationsSetupPage />);

    fireEvent.click(screen.getByTestId("notification-enable"));
    await waitFor(() => expect(serviceMocks.subscribe).toHaveBeenCalledWith("BPublicKey"));
    await waitFor(() =>
      expect(serviceMocks.registerPush).toHaveBeenCalledWith({
        endpoint: "https://push.example.test/subscription",
        keys: { p256dh: "key", auth: "auth" },
      }),
    );
    await waitFor(() => expect(screen.getByTestId("notification-send-trial")).toBeTruthy());
  });

  it("الإذن ممنوح مسبقًا يبدأ من خطوة التجربة مباشرة", async () => {
    stubNotification("granted");
    render(<DeliveryNotificationsSetupPage />);
    await waitFor(() => expect(screen.getByTestId("notification-send-trial")).toBeTruthy());
    expect(screen.queryByTestId("notification-enable")).toBeNull();
  });
});
