/** @vitest-environment jsdom */
/**
 * بوابة ديليفري v2 (خطة التسليم 2أ — خطة §3.2): الحالات الثلاث الصادقة —
 * المفتاح مغلقًا يعرض «التوصيل الجديد غير مفعّل بعد» مع عودة الرئيسية
 * (الجزء 4ب: «التوصيل القائم» v1 أُزيل فلا رابط إلى سطح مزال)، ومفتوحًا
 * يعرض الأبناء، وفشل القراءة يعرض حالة الخطأ وزر إعادة.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryV2Gate } from "@/pages/delivery/DeliveryV2Gate";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/notifications",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchState: vi.fn(),
}));

vi.mock("@/application/delivery", () => ({
  fetchDeliveryV2State: serviceMocks.fetchState,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("بوابة ديليفري v2", () => {
  it("المفتاح مغلق: الحالة الصادقة مع عودة الرئيسية (القائم v1 أُزيل بالجزء 4ب)", async () => {
    serviceMocks.fetchState.mockResolvedValue({
      enabled: false,
      settings: {
        evidenceExpiryWarnDays: 7,
        maxFareMinor: 10_000_000,
        notifyNoReplyHours: 24,
        notificationsRetentionDays: 30,
      },
    });
    render(
      <DeliveryV2Gate>
        <span data-testid="inside">الابن</span>
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByText("التوصيل الجديد غير مفعّل بعد")).toBeTruthy());
    expect(screen.queryByTestId("inside")).toBeNull();
    fireEvent.click(screen.getByText("الرئيسية"));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/"));
  });

  it("المفتاح مفتوح: يعرض الأبناء", async () => {
    serviceMocks.fetchState.mockResolvedValue({
      enabled: true,
      settings: {
        evidenceExpiryWarnDays: 7,
        maxFareMinor: 10_000_000,
        notifyNoReplyHours: 24,
        notificationsRetentionDays: 30,
      },
    });
    render(
      <DeliveryV2Gate>
        <span data-testid="inside">الابن</span>
      </DeliveryV2Gate>,
    );
    await waitFor(() => expect(screen.getByTestId("inside")).toBeTruthy());
  });

  it("فشل القراءة: حالة الخطأ وزر إعادة", async () => {
    serviceMocks.fetchState.mockRejectedValue(new Error("network"));
    render(
      <DeliveryV2Gate>
        <span data-testid="inside">الابن</span>
      </DeliveryV2Gate>,
    );
    await waitFor(() =>
      expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy(),
    );
    expect(screen.getByText("حاول مرة أخرى")).toBeTruthy();
    expect(screen.queryByTestId("inside")).toBeNull();
  });
});
