/** @vitest-environment jsdom */
/**
 * أمر ما قبل الإطلاق 6.6 (SYS-46/47): حالات التحميل والأخطاء — مكوّن
 * التحميل الواحد بـrole=status ونص ظاهر بدل null الصامت، وإعادة القراءة
 * المشتركة بدل location.reload(): زر «أعد المحاولة» يعيد القراءة وحده
 * فتبقى الحالة في الذاكرة، ويتعافى السطح دون إعادة تحميل الصفحة.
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

/* 6.6: لا إعادة تحميل صفحة إطلاقًا — نحرس location.reload صراحة. */
const reloadMock = vi.fn();
vi.stubGlobal("location", { ...window.location, reload: reloadMock });

const OPEN = {
  enabled: true,
  settings: {
    evidenceExpiryWarnDays: 7,
    maxFareMinor: 10_000_000,
    notifyNoReplyHours: 24,
    notificationsRetentionDays: 30,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  reloadMock.mockClear();
});

describe("أمر ما قبل الإطلاق 6.6 — التحميل وإعادة القراءة بلا إعادة تحميل", () => {
  it("التحميل: role=status ونص ظاهر — لا null صامت", async () => {
    let release: ((value: typeof OPEN) => void) | undefined;
    serviceMocks.fetchState.mockReturnValue(
      new Promise(resolve => {
        release = resolve;
      }),
    );
    render(
      <DeliveryV2Gate>
        <span data-testid="inside">الابن</span>
      </DeliveryV2Gate>,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("جارٍ التحميل…");
    expect(screen.queryByTestId("inside")).toBeNull();
    release?.(OPEN);
    await waitFor(() => expect(screen.getByTestId("inside")).toBeTruthy());
  });

  it("الخطأ ثم «أعد المحاولة»: إعادة قراءة وحده — بلا location.reload والحالة في الذاكرة", async () => {
    serviceMocks.fetchState.mockRejectedValueOnce(new Error("network"));
    render(
      <DeliveryV2Gate>
        <span data-testid="inside">الابن</span>
      </DeliveryV2Gate>,
    );
    await waitFor(() =>
      expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy(),
    );
    /* التعافي: النداء الثاني ينجح. */
    serviceMocks.fetchState.mockResolvedValueOnce(OPEN);
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("inside")).toBeTruthy());
    expect(serviceMocks.fetchState).toHaveBeenCalledTimes(2);
    expect(reloadMock).not.toHaveBeenCalled();
  });
});
