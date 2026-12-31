/** @vitest-environment jsdom */
/*
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ4: سجل أحداث الحجز يظهر للمدير
 * في شاشة عرض الحجز كقائمة قراءة بسيطة (الحدث، ومن، ومتى، والتغيير)،
 * وتعديل المبلغ يظهر بقديمه وجديده: «المطلوب من الزبون: 20.000 د ← 15.000 د»،
 * وحدث قديم بلا مبالغ يظهر بلا «null».
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminBookingViewPage from "@/pages/admin/AdminBookingViewPage";
import { useNetworkSession } from "@/app/useNetworkSession";
import { DL_STRINGS_AR as AR } from "@/application/delivery/strings";

vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: vi.fn() }));
vi.mock("wouter", () => ({
  useLocation: () => ["/admin/delivery/bookings/20931", vi.fn()],
  useParams: () => ({ bookingNo: "20931" }),
  Link: ({ children }: { children: unknown }) => children,
}));
const apiMocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return { ...actual, apiFetch: apiMocks.apiFetch };
});
vi.mocked(useNetworkSession).mockReturnValue({
  session: {
    authenticated: true,
    isAdmin: true,
    identity: { email: "admin@example.test", displayName: "قيس" },
  },
  loading: false,
  failed: false,
  refresh: vi.fn(),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
} as unknown as ReturnType<typeof useNetworkSession>);

const T1 = Date.UTC(2026, 11, 29, 9, 0);
const T2 = Date.UTC(2026, 11, 29, 10, 30);
const T3 = Date.UTC(2026, 11, 29, 11, 0);

function viewWith(events: unknown[]) {
  return {
    booking: {
      bookingId: "bkg_1",
      bookingNo: 20931,
      status: "awaiting_driver",
      needType: "deliver_to_customer",
      fullDay: false,
      projectName: "مشروع",
      agreedFareMinor: null,
      offeredFareMinor: null,
      codAmountMinor: null,
      codReceivedMinor: null,
      codFareMode: null,
      codHandedAt: null,
      codConfirmedAt: null,
      netMinor: null,
      notCompletedReason: null,
      readyFrom: T1,
      arrivalStart: T1,
      arrivalEnd: T1,
      pickupAt: null,
      payloadJson: "{}",
      adminNote: null,
    },
    owner: { identityId: "idt-owner", name: "صاحب المشروع", phone: null },
    driver: { identityId: "idt-driver", profileId: "drv-1", driverNo: 1042, name: "سائق", phone: null },
    openCase: null,
    events,
  };
}

beforeEach(() => {
  apiMocks.apiFetch.mockReset();
  apiMocks.apiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith("/api/admin/booking-view/")) return viewWith([]);
    throw new Error(`unexpected api path in test: ${path}`);
  });
});

afterEach(() => cleanup());

describe("إ4 — سجل أحداث الحجز في عرض الحجز للمدير", () => {
  it("تعديل 20 إلى 15 يظهر بقديمه وجديده باسمه، ومعه من ومتى", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith("/api/admin/booking-view/")
        ? viewWith([
            { id: 1, actorKind: "owner", eventType: "request_sent", detailJson: null, createdAt: T1 },
            {
              id: 2,
              actorKind: "owner",
              eventType: "request_modified",
              detailJson: JSON.stringify({
                by: "owner",
                changes: { codAmountMinor: { from: "20000", to: "15000" } },
              }),
              createdAt: T2,
            },
          ])
        : Promise.reject(new Error(path)),
    );
    const view = render(<AdminBookingViewPage />);
    const log = await screen.findByTestId("admin-booking-view-events");
    expect(log.textContent).toContain(AR["a09.events_title"]);
    expect(log.textContent).toContain("المطلوب من الزبون: 20.000 د ← 15.000 د");
    /* من: صاحب المشروع، ومتى: وقت الحدث. */
    expect(log.textContent).toContain(`${AR["a09.events_by_owner"]}`);
    expect(view.container.textContent).not.toContain("null");
    const rows = screen.getAllByTestId("admin-booking-view-event");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain(AR["log.request_sent"]);
    expect(rows[1].textContent).toContain(AR["log.request_modified"].replace("{المشروع}", "مشروع"));
    expect(rows[1].textContent).toContain("من صاحب المشروع");
  });

  it("حدث قديم بلا مبالغ يظهر بلا «null»؛ والأجرة ومن يدفعها يظهران إن تغيّرا", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith("/api/admin/booking-view/")
        ? viewWith([
            {
              id: 1,
              actorKind: "owner",
              eventType: "request_modified",
              detailJson: JSON.stringify({ by: "owner" }),
              createdAt: T1,
            },
            {
              id: 2,
              actorKind: "owner",
              eventType: "request_modified",
              detailJson: JSON.stringify({
                by: "owner",
                changes: {
                  offeredFareMinor: { from: null, to: "5000" },
                  codFareMode: { from: "owner_pays", to: "driver_deducts" },
                },
              }),
              createdAt: T2,
            },
            { id: 3, actorKind: "system", eventType: "request_expired", detailJson: null, createdAt: T3 },
          ])
        : Promise.reject(new Error(path)),
    );
    render(<AdminBookingViewPage />);
    const log = await screen.findByTestId("admin-booking-view-events");
    expect(log.textContent).not.toContain("null");
    expect(log.textContent).not.toContain("undefined");
    expect(log.textContent).toContain(`الأجرة المعروضة: ${AR["a09.change_none"]} ← 5.000 د`);
    expect(log.textContent).toContain(
      `من يدفع الأجرة: ${AR["a09.money_fare_owner_pays"]} ← ${AR["a09.money_fare_driver_deducts"]}`,
    );
    expect(log.textContent).toContain(AR["a09.events_by_system"]);
  });

  it("بلا أحداث: لا قسم للسجل", async () => {
    render(<AdminBookingViewPage />);
    await screen.findByTestId("admin-booking-view");
    expect(screen.queryByTestId("admin-booking-view-events")).toBeNull();
  });
});
