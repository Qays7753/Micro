/** @vitest-environment jsdom */
/**
 * اختبارات Dom لأسطح إدارة 4أ (A-11 الإشارات المتكررة + A-12 الوثائق +
 * A-13 طلبات الطرق): رقاقتا السائقون/المشاريع و«{N} إشارات خلال 30 يوماً،
 * من {M} حجزاً» وآخر إشارة، و«تجاهل» يستدعي الخادم؛ وقسما «منتهية»
 * و«تنتهي خلال 30 يوماً» يفتحان A-06؛ وصف الطريق برقائق أيامه و«آخر طلب»
 * و«السائقون على هذا الطريق الآن» وزر «ادعُ سائقين».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminFlagsPage } from "./AdminFlagsPage";
import { AdminDocumentsPage } from "./AdminDocumentsPage";
import { AdminRouteRequestsPage } from "./AdminRouteRequestsPage";
import * as door from "@/application/delivery";

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn(), location: "/" }));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useParams: () => ({}),
  useSearch: () => "",
  Link: ({ children }: { children: unknown }) => children,
}));

const flagsView = [
  {
    side: "driver",
    driverProfileId: "drv-1",
    projectId: null,
    name: "أحمد الخطيب",
    driverNo: 1042,
    flags: 4,
    bookings: 11,
    lastKind: "low_rating",
    lastReason: "late",
    lastAt: Date.now() - 2 * 86400_000,
  },
  {
    side: "project",
    driverProfileId: null,
    projectId: "prj-1",
    name: "ورشة النجارة",
    driverNo: null,
    flags: 3,
    bookings: 9,
    lastKind: "cancellation",
    lastReason: null,
    lastAt: Date.now() - 3 * 86400_000,
  },
];

const documentsView = [
  {
    evidenceId: "ev-1",
    driverProfileId: "drv-1",
    driverNo: 1042,
    driverName: "أحمد الخطيب",
    category: "رخصة",
    expiresAt: Date.now() - 5 * 86400_000,
    expired: true,
  },
  {
    evidenceId: "ev-2",
    driverProfileId: "drv-2",
    driverNo: 1043,
    driverName: "سامر العمري",
    category: "تأمين",
    expiresAt: Date.now() + 10 * 86400_000,
    expired: false,
  },
];

const routesView = [
  {
    fromGovernorate: "عمان",
    toGovernorate: "الزرقاء",
    requests: 5,
    projects: 3,
    days: [
      { day: "tue", count: 4 },
      { day: null, count: 2 },
    ],
    lastRequestAt: Date.now() - 86400_000,
    driversOnRoute: 2,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("A-11 الإشارات المتكررة", () => {
  it("رقاقة السائقون تعرض الصف بعداداته وآخر إشارة، و«تجاهل» يستدعي الخادم ثم يعيد التحميل", async () => {
    const fetchSpy = vi.spyOn(door, "fetchAdminFlags").mockResolvedValue(flagsView as never);
    const ignore = vi.spyOn(door, "adminIgnoreFlags")
      .mockResolvedValue({ ignored: 4 })
      .mockClear();
    render(<AdminFlagsPage />);
    await waitFor(() => expect(screen.getByTestId("a11-row")).toBeTruthy());
    expect(screen.getByText(/أحمد الخطيب/)).toBeTruthy();
    expect(screen.getByText(/4 إشارات خلال 30 يوماً، من 11 حجزاً/)).toBeTruthy();
    expect(screen.getByTestId("a11-row").textContent).toContain("تقييم منخفض");
    fireEvent.click(screen.getAllByTestId("a11-ignore")[0]!);
    await waitFor(() => expect(ignore).toHaveBeenCalledWith("driver", { driverProfileId: "drv-1" }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
  });

  it("رقاقة المشاريع تبديل الجانب، والضغط على الصف يفتح A-15", async () => {
    vi.spyOn(door, "fetchAdminFlags").mockResolvedValue(flagsView as never);
    render(<AdminFlagsPage />);
    await waitFor(() => expect(screen.getByTestId("a11-side-projects")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a11-side-projects"));
    expect(screen.getByText(/ورشة النجارة/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("a11-row"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/projects/prj-1");
  });

  it("الفراغ الصادق: لا أحد بلغ العتبة", async () => {
    vi.spyOn(door, "fetchAdminFlags").mockResolvedValue([]);
    render(<AdminFlagsPage />);
    await waitFor(() => expect(screen.getByText("لا شيء بانتظارك.")).toBeTruthy());
  });
});

describe("A-12 الوثائق", () => {
  it("قسما «منتهية» و«تنتهي خلال 30 يوماً» وضغط الصف يفتح A-06", async () => {
    vi.spyOn(door, "fetchAdminDocuments").mockResolvedValue(documentsView as never);
    render(<AdminDocumentsPage />);
    await waitFor(() => expect(screen.getAllByTestId("a12-row")).toHaveLength(2));
    expect(screen.getByTestId("a12-expired").textContent).toContain("منتهية");
    expect(screen.getByTestId("a12-expiring").textContent).toContain("تنتهي خلال 30 يوماً");
    fireEvent.click(screen.getAllByTestId("a12-row")[0]!.querySelector("button")!);
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/admin/delivery/drivers/drv-1");
  });

  it("الفراغ الصادق", async () => {
    vi.spyOn(door, "fetchAdminDocuments").mockResolvedValue([]);
    render(<AdminDocumentsPage />);
    await waitFor(() =>
      expect(screen.getByText("لا وثائق منتهية ولا تنتهي قريباً.")).toBeTruthy(),
    );
  });
});

describe("A-13 طلبات سائق لطريق", () => {
  it("صف الطريق برقائق أيامه و«آخر طلب» و«السائقون على الطريق الآن»", async () => {
    vi.spyOn(door, "fetchAdminRouteRequests").mockResolvedValue(routesView as never);
    render(<AdminRouteRequestsPage />);
    await waitFor(() => expect(screen.getByTestId("a13-row")).toBeTruthy());
    expect(screen.getByText(/عمان ← الزرقاء/)).toBeTruthy();
    expect(screen.getByText(/5 طلبات من 3 مشاريع/)).toBeTruthy();
    expect(screen.getByTestId("a13-days").textContent).toContain("الثلاثاء 4");
    expect(screen.getByTestId("a13-days").textContent).toContain("أي يوم 2");
    expect(screen.getByText(/السائقون على هذا الطريق الآن: 2/)).toBeTruthy();
    expect(screen.getByTestId("a13-invite")).toBeTruthy();
  });

  it("الفراغ الصادق", async () => {
    vi.spyOn(door, "fetchAdminRouteRequests").mockResolvedValue([]);
    render(<AdminRouteRequestsPage />);
    await waitFor(() => expect(screen.getByText("لا شيء بانتظارك.")).toBeTruthy());
  });
});
