/**
 * إذن الإشعارات بعد الإضافة (سوق Micro — الموجة 8 الخطوة 5، أمر
 * docs/market/orders/wave-8.md «ما أُجّل» §19.1/G-05): اختبارات وحدة
 * marketInstallNotifications — القرار النقي (بعد «أُضيف» وقبل أي جواب)،
 * والإذن مرة واحدة في الجلسة، و«رفض» المتصفح الدائم يسدّ إعادة السؤال،
 * والإذن وحده بلا اشتراك حين لا يكون المزود مهيأ («الإذن فقط، لا
 * اشتراك» — بنية webPush/VAPID القائمة وحدها).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type NotificationPermissionFake = "default" | "granted" | "denied";

class FakeNotification {
  static permission: NotificationPermissionFake = "default";
  static requestPermissionCalls = 0;
  static nextAnswer: NotificationPermissionFake = "granted";

  static reset(): void {
    FakeNotification.permission = "default";
    FakeNotification.requestPermissionCalls = 0;
    FakeNotification.nextAnswer = "granted";
  }

  static async requestPermission(): Promise<NotificationPermissionFake> {
    FakeNotification.requestPermissionCalls += 1;
    FakeNotification.permission = FakeNotification.nextAnswer;
    return FakeNotification.nextAnswer;
  }
}

const marketDoor = vi.hoisted(() => ({
  push: { config: { configured: false as boolean, publicKey: null as string | null } },
}));

vi.mock("@/application/network", () => ({
  fetchPushConfig: vi.fn(async () => marketDoor.push.config),
  subscribeDeviceForPush: vi.fn(async () => ({
    endpoint: "https://push.example.test/one",
    keys: { p256dh: "k", auth: "a" },
  })),
  registerPushSubscription: vi.fn(async () => undefined),
}));

import {
  askInstallNotificationPermissionOnce,
  currentNotificationPermission,
  resetInstallNotificationAskForTest,
  shouldAskInstallNotificationPermission,
} from "./marketInstallNotifications";

const { fetchPushConfig, subscribeDeviceForPush, registerPushSubscription } =
  await import("@/application/network");

const globalScope = globalThis as unknown as { Notification?: typeof FakeNotification };

beforeEach(() => {
  FakeNotification.reset();
  resetInstallNotificationAskForTest();
  globalScope.Notification = FakeNotification;
  vi.mocked(fetchPushConfig).mockClear();
  vi.mocked(subscribeDeviceForPush).mockClear();
  vi.mocked(registerPushSubscription).mockClear();
});

afterEach(() => {
  delete globalScope.Notification;
});

describe("القرار النقي: بعد «أُضيف» وقبل أي جواب متصفحي", () => {
  it("يسأل بعد added وقبل أي جواب (default) فقط", () => {
    expect(shouldAskInstallNotificationPermission({ installState: "added", permission: "default" })).toBe(
      true,
    );
    expect(shouldAskInstallNotificationPermission({ installState: "added", permission: "granted" })).toBe(
      false,
    );
    /* «رفض» لا يُعاد سؤاله — الحالة الدائمة تسدّ. */
    expect(shouldAskInstallNotificationPermission({ installState: "added", permission: "denied" })).toBe(
      false,
    );
    expect(shouldAskInstallNotificationPermission({ installState: "not_now", permission: "default" })).toBe(
      false,
    );
    expect(shouldAskInstallNotificationPermission({ installState: "shown", permission: "default" })).toBe(
      false,
    );
    expect(shouldAskInstallNotificationPermission({ installState: null, permission: "default" })).toBe(false);
    /* لا Notification في المتصفح أصلاً — لا سؤال. */
    expect(shouldAskInstallNotificationPermission({ installState: "added", permission: "unavailable" })).toBe(
      false,
    );
  });

  it("currentNotificationPermission تقرأ حالة المتصفح أو unavailable", () => {
    FakeNotification.permission = "denied";
    expect(currentNotificationPermission()).toBe("denied");
    delete globalScope.Notification;
    expect(currentNotificationPermission()).toBe("unavailable");
  });
});

describe("مرة واحدة في الجلسة — نمط G-05 نفسه بلا بنية جديدة", () => {
  it("يسأل مرة واحدة ثم already-asked في الجلسة نفسها", async () => {
    const first = await askInstallNotificationPermissionOnce();
    expect(first).toBe("asked");
    expect(FakeNotification.requestPermissionCalls).toBe(1);
    const second = await askInstallNotificationPermissionOnce();
    expect(second).toBe("already-asked");
    expect(FakeNotification.requestPermissionCalls).toBe(1);
  });

  it("المنح مع مزود غير مهيأ: الإذن فقط، لا اشتراك (بنية VAPID القائمة تُقرأ فقط)", async () => {
    FakeNotification.nextAnswer = "granted";
    marketDoor.push.config = { configured: false, publicKey: null };
    const outcome = await askInstallNotificationPermissionOnce();
    expect(outcome).toBe("asked");
    expect(fetchPushConfig).toHaveBeenCalledTimes(1);
    expect(subscribeDeviceForPush).not.toHaveBeenCalled();
    expect(registerPushSubscription).not.toHaveBeenCalled();
  });

  it("المنح مع مزود مهيأ: الاشتراك يُنشأ بمفتاح التطبيق ويُسجل (تخزين الاشتراك في البنية القائمة)", async () => {
    FakeNotification.nextAnswer = "granted";
    marketDoor.push.config = { configured: true, publicKey: "BPublicKey" };
    await askInstallNotificationPermissionOnce();
    expect(subscribeDeviceForPush).toHaveBeenCalledWith("BPublicKey");
    expect(registerPushSubscription).toHaveBeenCalledWith({
      endpoint: "https://push.example.test/one",
      keys: { p256dh: "k", auth: "a" },
    });
  });

  it("الرفض: لا اشتراك ولا قراءة مزود — والسؤال التالي skipped (denied الدائمة)", async () => {
    FakeNotification.nextAnswer = "denied";
    const outcome = await askInstallNotificationPermissionOnce();
    expect(outcome).toBe("asked");
    expect(fetchPushConfig).not.toHaveBeenCalled();
    expect(registerPushSubscription).not.toHaveBeenCalled();
    resetInstallNotificationAskForTest();
    expect(await askInstallNotificationPermissionOnce()).toBe("skipped");
  });

  it("بلا Notification في المتصفح: skipped بلا أي نداء", async () => {
    delete globalScope.Notification;
    expect(await askInstallNotificationPermissionOnce()).toBe("skipped");
  });
});
