/** @vitest-environment jsdom */
/**
 * أ.14 قرار 3 (لوحة الإدارة — D-009): سبب رفض صورة السوق إلزامي في شاشة
 * مراجعة السوق الحالية — الحقل في موضع قرار الصورة نفسه، وزر الرفض مقفول
 * دونه، والقرار يرسل السبب معه. الخادم يحرس الإلزام (worker/tests/
 * adminConsole.step2.test.ts)؛ هذا الفحص للواجهة عند حد النقل.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarketReview from "@/pages/MarketReview";

const wouterMocks = vi.hoisted(() => ({ location: "/market/review" }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, vi.fn()],
  useParams: () => ({}),
  useSearch: () => "",
}));

const sessionMocks = vi.hoisted(() => ({
  session: { authenticated: true },
  signIn: vi.fn(),
  refresh: vi.fn(),
  loading: false,
  failed: false,
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => sessionMocks,
}));

const marketMocks = vi.hoisted(() => ({
  opsCounts: vi.fn(),
  meta: vi.fn(),
}));
vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return {
    ...actual,
    fetchMarketOpsCounts: marketMocks.opsCounts,
    fetchMarketMeta: marketMocks.meta,
  };
});

const apiMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));
vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return {
    ...actual,
    apiFetch: apiMocks.apiFetch,
  };
});

const MEDIA_ID = "md_step2_1";

function queuePayload() {
  return {
    profiles: [],
    listings: [],
    media: [{ id: MEDIA_ID, listing_id: null }],
    reports: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.apiFetch.mockImplementation(async (path: string) => {
    if (path === "/api/market/review/queue") return queuePayload();
    return { ok: true };
  });
  marketMocks.opsCounts.mockResolvedValue({
    activeSuppliers: 0,
    activeDrivers: 0,
    weeklyBookings: 0,
    launchThreshold: { suppliers: 10, drivers: 5, governorates: 12 },
  });
  marketMocks.meta.mockResolvedValue({ categories: [] });
});

afterEach(() => cleanup());

describe("أ.14 — سبب رفض الصورة إلزامي في مراجعة السوق", () => {
  it("الحقل في موضع الصورة وزر الرفض مقفول دونه، وبسببه يرسل القرار بالسبب", async () => {
    render(<MarketReview />);
    await waitFor(() => expect(screen.getByTestId("market-review-page")).toBeTruthy());
    /* الحقل ظهر في موضع قرار الصورة نفسه. */
    const reasonField = await waitFor(() => screen.getByTestId(`media-reason-${MEDIA_ID}`));
    expect(reasonField).toBeTruthy();
    /* زر الرفض مقفول قبل كتابة السبب. */
    const rejectButton = screen.getByRole("button", { name: "رفض الصورة" });
    expect((rejectButton as HTMLButtonElement).disabled).toBe(true);
    /* سبب أقصر من 3 أحرف لا يفتح الزر. */
    fireEvent.change(reasonField, { target: { value: "غ" } });
    expect((rejectButton as HTMLButtonElement).disabled).toBe(true);
    /* سبب كامل: الزر يفتح، والقرار يرسل السبب معه. */
    fireEvent.change(reasonField, { target: { value: "الصورة غير واضحة المعالم" } });
    expect((rejectButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(rejectButton);
    await waitFor(() =>
      expect(apiMocks.apiFetch).toHaveBeenCalledWith(
        `/api/market/review/media/${MEDIA_ID}`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "reject", reason: "الصورة غير واضحة المعالم" }),
        }),
        expect.anything(),
      ),
    );
  });

  it("قبول الصورة يبقى بلا سبب كما كان — الحقل للرفض وحده", async () => {
    render(<MarketReview />);
    await waitFor(() => expect(screen.getByTestId("market-review-page")).toBeTruthy());
    const approveButton = await waitFor(() => screen.getByRole("button", { name: "قبول الصورة" }));
    expect((approveButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(approveButton);
    await waitFor(() =>
      expect(apiMocks.apiFetch).toHaveBeenCalledWith(
        `/api/market/review/media/${MEDIA_ID}`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "approve", reason: undefined }),
        }),
        expect.anything(),
      ),
    );
  });
});
