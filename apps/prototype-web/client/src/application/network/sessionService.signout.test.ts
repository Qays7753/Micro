/** @vitest-environment jsdom */
/**
 * المرحلة 1 (خ1 — أمر المالك 25/12/2026): اختبارات وحدة لخروج العميل —
 * الخروج يقرأ اشتراك هذا الجهاز من المتصفح ويرسل endpoint مع طلب signout
 * (ليحذفه الخادم في العملية نفسها قبل إبطال الجلسة)، وفشل قراءة المتصفح
 * لا يمنع الخروج (الطلب يُرسل بلا endpoint)، وبعد النجاح يُلغى اشتراك
 * المتصفح محلياً بلا فشل ظاهر.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOut, signOutAllDevices } from "@/application/network/sessionService";
import { ApiError, apiFetch } from "@/application/network/apiClient";

vi.mock("@/application/network/apiClient", () => ({
  apiFetch: vi.fn(),
  ApiError: class extends Error {},
}));

const mockedFetch = vi.mocked(apiFetch);

interface FakeSubscription {
  endpoint: string;
  unsubscribe: ReturnType<typeof vi.fn>;
}

/** متصفح مزيف باشتراك واحد — يتحكم فيه كل اختبار. */
let browserSubscription: FakeSubscription | null = null;
let getSubscriptionThrows = false;

const pushManager = {
  getSubscription: vi.fn(async () => {
    if (getSubscriptionThrows) throw new Error("push manager down");
    return browserSubscription === null ? undefined : browserSubscription;
  }),
};

beforeEach(() => {
  vi.clearAllMocks();
  browserSubscription = null;
  getSubscriptionThrows = false;
  (globalThis as { serviceWorker?: unknown }).serviceWorker = {
    getRegistration: vi.fn(async () => ({ pushManager })),
  };
});

afterEach(() => {
  delete (globalThis as { serviceWorker?: unknown }).serviceWorker;
});

describe("خ1 — خروج العميل وإشعارات هذا الجهاز", () => {
  it("الخروج يرسل endpoint هذا الجهاز مع الطلب ثم يلغي اشتراك المتصفح محلياً", async () => {
    browserSubscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-x",
      unsubscribe: vi.fn(async () => true),
    };
    mockedFetch.mockResolvedValue({ ok: true });
    await signOut();
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const [path, init] = mockedFetch.mock.calls[0]!;
    expect(path).toBe("/api/auth/signout");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-x",
    });
    expect(browserSubscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("فشل قراءة الاشتراك من المتصفح لا يمنع الخروج — الطلب يُرسل بلا endpoint", async () => {
    getSubscriptionThrows = true;
    mockedFetch.mockResolvedValue({ ok: true });
    await signOut();
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const [path, init] = mockedFetch.mock.calls[0]!;
    expect(path).toBe("/api/auth/signout");
    expect(JSON.parse(init?.body as string)).toEqual({});
  });

  it("لا اشتراك في المتصفح (زر الإشعارات لم يُفعّل): خروج عادي بلا endpoint", async () => {
    mockedFetch.mockResolvedValue({ ok: true });
    await signOut();
    expect(JSON.parse(mockedFetch.mock.calls[0]![1]?.body as string)).toEqual({});
  });

  it("فشل إلغاء اشتراك المتصفح محلياً لا يظهر فشلاً — الخروج نجح أصلاً", async () => {
    browserSubscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-y",
      unsubscribe: vi.fn(async () => {
        throw new Error("browser refused");
      }),
    };
    mockedFetch.mockResolvedValue({ ok: true });
    await expect(signOut()).resolves.toBeUndefined();
    expect(browserSubscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("signout-all يلغي اشتراك متصفح هذا الجهاز محلياً أيضاً بعد نجاح الطلب", async () => {
    browserSubscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-z",
      unsubscribe: vi.fn(async () => true),
    };
    mockedFetch.mockResolvedValue({ ok: true, revoked: 3 });
    await expect(signOutAllDevices()).resolves.toBe(3);
    expect(mockedFetch).toHaveBeenCalledWith(
      "/api/auth/signout-all",
      expect.objectContaining({ method: "POST" }),
    );
    expect(browserSubscription.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
