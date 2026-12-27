/** @vitest-environment jsdom */
/**
 * 6.3 (SYS-42/45): مركز إشعارات المالك الموحّد — قائمة واحدة تدمج السوق
 * والتوصيل مرتبة زمنياً؛ كل صف يعلّمه مقروءاً في مصدره ويفتح وجهته؛
 * شارة «يتطلب إجراءك» على صفوف الإجراء؛ الخطأ والفارغ الصادقان.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OwnerNotificationsPage } from "@/pages/OwnerNotifications";

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("wouter", () => ({
  useLocation: () => ["", wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const marketMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  markRead: vi.fn<(ids: number[] | null) => Promise<{ marked: number }>>().mockResolvedValue({ marked: 0 }),
}));

const deliveryMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  markRead: vi.fn<(ids: number[]) => Promise<void>>().mockResolvedValue(undefined),
}));

/* الأبواب تنشر الوحدات الحقيقية (بنّاءو النصوص من الكتالوج) — نحجب الشبكة فقط. */
vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return {
    ...actual,
    fetchMarketNotifications: marketMocks.fetch,
    markMarketNotificationsRead: marketMocks.markRead,
  };
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryNotifications: deliveryMocks.fetch,
    markDeliveryNotificationsRead: deliveryMocks.markRead,
  };
});

const NOW = Date.UTC(2026, 11, 23, 10, 0, 0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function marketItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    kind: "moderation_decision",
    params: { decision: "published", title: "صندوق هدايا" },
    listingId: "l1",
    readAt: null,
    createdAt: NOW - 5 * 60_000,
    ...overrides,
  };
}

function deliveryItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    type: "dv2_o_driver_confirmed",
    targetPath: "/v2/bookings/41",
    payload: { driver: "أحمد", pickupAt: Date.UTC(2026, 11, 24, 5, 30) },
    readAt: null,
    createdAt: NOW - 60_000,
    ...overrides,
  };
}

describe("6.3 — مركز إشعارات المالك الموحّد", () => {
  it("يدمج السوق والتوصيل في قائمة واحدة مرتبة بالأحدث أولاً مع مصدر كل صف", async () => {
    marketMocks.fetch.mockResolvedValue({
      items: [marketItem()],
      unreadCount: 1,
      needsAction: 0,
    });
    deliveryMocks.fetch.mockResolvedValue([deliveryItem()]);
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    expect(rows).toHaveLength(2);
    /* الأحدث (التوصيل قبل دقيقة) ثم السوق (قبل خمس دقائق). */
    expect(rows[0]?.getAttribute("data-source")).toBe("delivery");
    expect(rows[1]?.getAttribute("data-source")).toBe("market");
    expect(rows[0]?.textContent).toContain("أحمد");
    expect(rows[1]?.textContent).toContain("صندوق هدايا");
    expect(screen.getByText("الإشعارات")).toBeTruthy();
  });

  it("سوق-77: بعد «عرض المزيد» مرتين كل إشعار توصيل يظهر مرة واحدة (لا تكرار)", async () => {
    /* ثلاث صفحات سوق (الأولى والثانية بمعرّف تالٍ والثالثة بلا مؤشر)
     * وإشعارا توصيل — الدمج يجب أن يبقيهما واحداً لكل منهما. */
    marketMocks.fetch
      .mockResolvedValueOnce({
        items: [marketItem({ id: 11, createdAt: NOW - 50_000 })],
        unreadCount: 3,
        needsAction: 0,
        nextCursor: "c1",
      })
      .mockResolvedValueOnce({
        items: [
          marketItem({ id: 12, params: { decision: "published", title: "أكياس" }, createdAt: NOW - 90_000 }),
        ],
        unreadCount: 3,
        needsAction: 0,
        nextCursor: "c2",
      })
      .mockResolvedValueOnce({
        items: [
          marketItem({ id: 13, params: { decision: "published", title: "فوم" }, createdAt: NOW - 95_000 }),
        ],
        unreadCount: 3,
        needsAction: 0,
        nextCursor: null,
      });
    deliveryMocks.fetch.mockResolvedValue([
      deliveryItem({ id: 41, createdAt: NOW - 60_000 }),
      deliveryItem({
        id: 42,
        type: "dv2_o_booking_cancelled",
        targetPath: "/v2",
        payload: {},
        createdAt: NOW - 70_000,
      }),
    ]);
    render(<OwnerNotificationsPage />);
    await waitFor(() => {
      expect(screen.getAllByTestId("owner-notification-row").length).toBe(3);
    });
    /* «عرض المزيد» مرتين — كل صفحة تجلب صف سوق جديداً. */
    fireEvent.click(screen.getByText("عرض المزيد"));
    await waitFor(() => {
      expect(screen.getAllByTestId("owner-notification-row").length).toBe(4);
    });
    fireEvent.click(screen.getByText("عرض المزيد"));
    await waitFor(() => {
      expect(screen.getAllByTestId("owner-notification-row").length).toBe(5);
    });
    /* كل إشعار توصيل يظهر مرة واحدة بالضبط — مصدره سليم. */
    const deliveryRows = screen
      .getAllByTestId("owner-notification-row")
      .filter(row => row.getAttribute("data-source") === "delivery");
    expect(deliveryRows.length).toBe(2);
    expect(new Set(deliveryRows.map(row => row.textContent)).size).toBe(2);
    /* ولا تكرار في صفوف السوق كذلك. */
    const marketRows = screen
      .getAllByTestId("owner-notification-row")
      .filter(row => row.getAttribute("data-source") === "market");
    expect(marketRows.length).toBe(3);
  });

  it("الضغط يعلّم مقروءاً في مصدره الصحيح ويفتح وجهة الحدث الأصلية", async () => {
    marketMocks.fetch.mockResolvedValue({
      items: [
        marketItem({ kind: "moderation_decision", params: { decision: "published", title: "صندوق هدايا" } }),
      ],
      unreadCount: 1,
      needsAction: 0,
    });
    deliveryMocks.fetch.mockResolvedValue([deliveryItem()]);
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    fireEvent.click(rows[0]!); /* صف التوصيل */
    await waitFor(() => expect(deliveryMocks.markRead).toHaveBeenCalledWith([41]));
    expect(marketMocks.markRead).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/bookings/41");
    /* صف السوق: قرار نشر ⇒ يفتح الإعلان نفسه ويعلّم في مصدر السوق. */
    fireEvent.click(rows[1]!);
    await waitFor(() => expect(marketMocks.markRead).toHaveBeenCalledWith([7]));
  });

  it("شارة «يتطلب إجراءك» على أنواع إجراء التوصيل غير المقروءة فقط", async () => {
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 0, needsAction: 0 });
    deliveryMocks.fetch.mockResolvedValue([
      deliveryItem({
        id: 42,
        type: "dv2_o_money_handed",
        targetPath: "/v2/bookings/42",
        payload: { driver: "أحمد", amountMinor: "3500" },
      }),
      deliveryItem({
        id: 43,
        type: "dv2_o_money_handed",
        targetPath: "/v2/bookings/43",
        payload: { driver: "أحمد", amountMinor: "3500" },
        readAt: NOW - 1000,
      }),
      deliveryItem({ id: 44, type: "dv2_o_driver_confirmed", targetPath: "/v2/bookings/44" }),
    ]);
    render(<OwnerNotificationsPage />);
    const rows = await screen.findAllByTestId("owner-notification-row");
    expect(rows[0]?.querySelector('[data-testid="owner-notification-action"]')).not.toBeNull();
    expect(rows[1]?.querySelector('[data-testid="owner-notification-action"]')).toBeNull();
    expect(rows[2]?.querySelector('[data-testid="owner-notification-action"]')).toBeNull();
  });

  it("الفارغ الصادق والخطأ الصادق مع إعادة المحاولة", async () => {
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 0, needsAction: 0 });
    deliveryMocks.fetch.mockResolvedValue([]);
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-empty")).toBeTruthy());

    cleanup();
    marketMocks.fetch.mockRejectedValue(new Error("network"));
    render(<OwnerNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("owner-notifications-error")).toBeTruthy());
    expect(screen.getByText("أعد المحاولة")).toBeTruthy();
    /* إعادة المحاولة بعد نجاح المصدرين تعرض القائمة. */
    marketMocks.fetch.mockResolvedValue({ items: [], unreadCount: 0, needsAction: 0 });
    deliveryMocks.fetch.mockResolvedValue([]);
    fireEvent.click(screen.getByText("أعد المحاولة"));
    await waitFor(() => expect(screen.getByTestId("owner-notifications-empty")).toBeTruthy());
  });
});
