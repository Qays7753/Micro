/** @vitest-environment jsdom */
/**
 * G-03 — صندوق الإشعارات (خطة التسليم 2أ بند 6): التجميع اليوم/أمس/
 * سابقاً، «علّم الكل مقروءاً» يظهر مع غير المقروء ويختفي بعده، الضغط على
 * صف يعلّمه مقروءاً ويفتح مساره، والفراغ الصادق «لا توجد إشعارات.».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryNotificationsPage } from "@/pages/delivery/DeliveryNotificationsPage";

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
  fetch: vi.fn(),
  markRead: vi.fn(),
}));

vi.mock("@/application/delivery", () => ({
  fetchDeliveryNotifications: serviceMocks.fetch,
  markDeliveryNotificationsRead: serviceMocks.markRead,
}));

const DAY = 24 * 60 * 60 * 1000;

/* المهمة 8 (10/12/2026) — تجميد القاعدة الزمنية: لحظة واحدة تُلتقط مرة
 * واحدة عند تحميل الملف وتُشتق منها بداية اليوم، بدل قراءة الساعة في كل
 * استدعاء (نفس أسلوب تجميد التذكيرات في اختبارات العامل — المهمة 8). */
const frozenNow = Date.now();

/** بداية اليوم المحلي (على القاعدة المجمدة) لضبط أزمنة الصفوف. */
function startOfToday(): number {
  const d = new Date(frozenNow);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.markRead.mockResolvedValue(undefined);
});

afterEach(() => cleanup());

describe("G-03 صندوق الإشعارات", () => {
  it("يعرض التجميع الثلاثي وغير المقروء ويفتح المسار ويعلّمه مقروءاً", async () => {
    const today = startOfToday();
    serviceMocks.fetch.mockResolvedValue([
      {
        id: 3,
        type: "dv2_test",
        targetPath: "/v2/notifications/setup",
        payload: null,
        readAt: null,
        createdAt: today + 3_000,
      },
      {
        id: 2,
        type: "dv2_test",
        targetPath: "/",
        payload: { ifc: "مشروعي" },
        readAt: null,
        createdAt: today - 2 * 60 * 60 * 1000,
      },
      { id: 1, type: "dv2_test", targetPath: "/", payload: null, readAt: 123, createdAt: today - 3 * DAY },
    ]);
    const { unmount } = render(<DeliveryNotificationsPage />);

    await waitFor(() => expect(screen.getAllByTestId("notification-row")).toHaveLength(3));
    expect(screen.getByText("اليوم")).toBeTruthy();
    expect(screen.getByText("أمس")).toBeTruthy();
    expect(screen.getByText("سابقاً")).toBeTruthy();
    // سطر اسم الواجهة يعرض فقط عند وجوده في الحمولة
    expect(screen.getByText("مشروعي")).toBeTruthy();
    // «علّم الكل مقروءاً» يظهر لأن ثمة غير مقروء
    expect(screen.getByTestId("mark-all-read")).toBeTruthy();
    expect(screen.getAllByTestId("notification-row")[0].dataset.unread).toBe("true");

    await serviceMocks.markRead.mockResolvedValue(undefined);
    fireEvent.click(screen.getAllByTestId("notification-row")[0]);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/notifications/setup"));
    await waitFor(() => expect(serviceMocks.markRead).toHaveBeenCalledWith([3]));
    unmount();
  });

  it("«علّم الكل مقروءاً» يعلم الكل دفعة واحدة ويختفي بعدها", async () => {
    const today = startOfToday();
    serviceMocks.fetch.mockResolvedValue([
      { id: 5, type: "dv2_test", targetPath: "/", payload: null, readAt: null, createdAt: today },
      { id: 4, type: "dv2_test", targetPath: "/", payload: null, readAt: null, createdAt: today - DAY },
    ]);
    render(<DeliveryNotificationsPage />);
    await waitFor(() => expect(screen.getAllByTestId("notification-row")).toHaveLength(2));

    fireEvent.click(screen.getByTestId("mark-all-read"));
    await waitFor(() => expect(serviceMocks.markRead).toHaveBeenCalledWith([5, 4]));
    // يختفي الزر بعد التعليم (لا غير مقروء بعد الآن)
    await waitFor(() => expect(screen.queryByTestId("mark-all-read")).toBeNull());
    expect(screen.getAllByTestId("notification-row")[0].dataset.unread).toBe("false");
  });

  it("الحالة الفارغة الصادقة", async () => {
    serviceMocks.fetch.mockResolvedValue([]);
    render(<DeliveryNotificationsPage />);
    await waitFor(() => expect(screen.getByTestId("notifications-empty")).toBeTruthy());
    expect(screen.getByText("لا توجد إشعارات.")).toBeTruthy();
  });
});
