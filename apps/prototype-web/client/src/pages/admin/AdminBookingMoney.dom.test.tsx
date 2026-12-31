/** @vitest-environment jsdom */
/*
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ1: كل رقم في مال الحجز باسمه
 * في الشاشتين (عرض الحجز من البحث، وشاشة الحالة A-09): «المطلوب من الزبون»
 * و«المستلم من الزبون» معاً (مطلوب 20 ومستلم 15)، و«الأجرة» ومن يدفعها،
 * و«الصافي»، و«سُلّم المبلغ» و«أُكد الاستلام» مع وقتهما؛ المستلم غير
 * المسجَّل «غير مسجَّل» لا صفراً، ومستلم الصفر المسجَّل «0.000 د»؛ والأجرة
 * تظهر حتى مع تحصيل، و«المتفق عليها» تختلف عن «المعروضة»؛ ولا «المبلغ
 * المحصل» بعد اليوم.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminBookingViewPage from "@/pages/admin/AdminBookingViewPage";
import { AdminCaseDetailPage } from "@/pages/delivery/AdminCaseDetailPage";
import * as door from "@/application/delivery";
import { useNetworkSession } from "@/app/useNetworkSession";
import { DL_STRINGS_AR as AR } from "@/application/delivery/strings";

vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: vi.fn() }));
vi.mock("wouter", () => ({
  useLocation: () => ["/admin/delivery/bookings/20931", vi.fn()],
  useParams: () => ({ bookingNo: "20931", caseId: "case-1" }),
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

/* مال الحجز: مطلوب 20 ومستلم 15، الأجرة المتفق عليها 4 يدفعها المشروع،
 * والصافي 15. */
const HANDED_AT = Date.UTC(2026, 11, 29, 9, 30);
const CONFIRMED_AT = Date.UTC(2026, 11, 29, 10, 0);
const money = {
  agreedFareMinor: "4000",
  offeredFareMinor: "5000",
  codAmountMinor: "20000",
  codReceivedMinor: "15000",
  codFareMode: "owner_pays",
  netMinor: "15000",
  codHandedAt: HANDED_AT,
  codConfirmedAt: CONFIRMED_AT,
};
const bookingBase = {
  bookingId: "bkg_1",
  bookingNo: 20931,
  status: "with_driver",
  needType: "deliver_to_customer",
  fullDay: false,
  notCompletedReason: null,
  adminNote: null,
  readyFrom: Date.UTC(2026, 11, 29),
  arrivalStart: Date.UTC(2026, 11, 29),
  arrivalEnd: Date.UTC(2026, 11, 29),
  pickupAt: null,
  payloadJson: "{}",
};

function bookingView(overrides: Record<string, unknown> = {}) {
  return {
    booking: { ...bookingBase, ...money, ...overrides },
    owner: { identityId: "idt-owner", name: "صاحب المشروع", phone: null },
    driver: { identityId: "idt-driver", profileId: "drv-1", driverNo: 1042, name: "سائق", phone: null },
    openCase: null,
    events: [],
  };
}

function caseDetail(overrides: Record<string, unknown> = {}) {
  return {
    caseRow: {
      caseId: "case-1",
      bookingId: "bkg_1",
      bookingNo: 20931,
      bookingStatus: "with_driver",
      kind: "problem",
      reporterSide: "owner",
      reason: "goods_damaged",
      note: null,
      openedAt: Date.UTC(2026, 11, 28),
      projectName: "مشروع",
      driverProfileId: "drv-1",
      driverNo: 1042,
      driverName: "سائق",
      resolvedAt: null,
      resolutionNote: null,
      countedOn: null,
    },
    booking: { id: "bkg_1", projectId: "prj-1", ...bookingBase, ...money, ...overrides },
    owner: { identityId: "idt-owner", name: "صاحب المشروع", phone: null },
    driver: {
      identityId: "idt-driver",
      profileId: "drv-1",
      driverNo: 1042,
      name: "سائق",
      phone: null,
      flags30d: 0,
      bookings30d: 1,
    },
    ratingObjection: null,
  };
}

beforeEach(() => {
  apiMocks.apiFetch.mockReset();
  apiMocks.apiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith("/api/admin/booking-view/")) return bookingView();
    throw new Error(`unexpected api path in test: ${path}`);
  });
});

afterEach(() => cleanup());

function expectNamedMoneyLines(container: HTMLElement) {
  const text = container.textContent ?? "";
  /* مطلوب 20 ومستلم 15 معاً بأسمائهما. */
  expect(text).toContain(`${AR["a09.money_required"]}: 20.000 د`);
  expect(text).toContain(`${AR["a09.money_received"]}: 15.000 د`);
  /* الأجرة المتفق عليها (لا المعروضة) ومن يدفعها. */
  expect(text).toContain(`${AR["a09.money_fare_agreed"]}: 4.000 د`);
  expect(text).not.toContain(AR["a09.money_fare_offered"]);
  expect(text).toContain(AR["a09.money_fare_owner_pays"]);
  /* الصافي. */
  expect(text).toContain(`${AR["m15.net"]}: 15.000 د`);
  /* «سُلّم المبلغ» و«أُكد الاستلام» مع وقتهما. */
  expect(text).toContain("سُلّم المبلغ");
  expect(text).toContain("أُكد الاستلام");
  /* الاسم القديم المضلل زال. */
  expect(text).not.toContain("المبلغ المحصل");
}

describe("إ1 — عرض الحجز من البحث: كل رقم باسمه", () => {
  it("مطلوب 20 ومستلم 15 يظهران معاً بأسمائهما، مع الأجرة المتفق عليها ومن يدفعها والصافي وتوقيتي التسليم والتأكيد", async () => {
    const view = render(<AdminBookingViewPage />);
    const moneyBlock = await screen.findByTestId("admin-booking-view-money");
    expectNamedMoneyLines(moneyBlock);
    expect(view.container.textContent).not.toContain("المبلغ المحصل");
  });

  it("مستلم غير مسجَّل: «غير مسجَّل» لا صفراً؛ والصافي لا يظهر ولا يُخترع", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith("/api/admin/booking-view/")
        ? bookingView({ codReceivedMinor: null, netMinor: null, codHandedAt: null, codConfirmedAt: null })
        : Promise.reject(new Error(path)),
    );
    render(<AdminBookingViewPage />);
    const block = await screen.findByTestId("admin-booking-view-money");
    expect(block.textContent).toContain(`${AR["a09.money_received"]}: ${AR["a09.money_received_missing"]}`);
    expect(block.textContent).not.toContain(`${AR["a09.money_received"]}: 0.000 د`);
    expect(block.textContent).not.toContain(AR["m15.net"]);
    expect(block.textContent).not.toContain("سُلّم المبلغ");
    expect(block.textContent).not.toContain("أُكد الاستلام");
  });

  it("مستلم صفر مسجَّل يظهر «0.000 د» لا «غير مسجَّل»", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith("/api/admin/booking-view/")
        ? bookingView({ codReceivedMinor: "0", netMinor: "0", codHandedAt: null, codConfirmedAt: null })
        : Promise.reject(new Error(path)),
    );
    render(<AdminBookingViewPage />);
    const block = await screen.findByTestId("admin-booking-view-money");
    expect(block.textContent).toContain(`${AR["a09.money_received"]}: 0.000 د`);
    expect(block.textContent).not.toContain(AR["a09.money_received_missing"]);
  });

  it("الأجرة تظهر حتى مع تحصيل؛ وبلا أجرة متفق عليها تظهر «المعروضة» باسمها؛ ويخصمها السائق من المبلغ", async () => {
    apiMocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith("/api/admin/booking-view/")
        ? bookingView({ agreedFareMinor: null, codFareMode: "driver_deducts" })
        : Promise.reject(new Error(path)),
    );
    render(<AdminBookingViewPage />);
    const block = await screen.findByTestId("admin-booking-view-money");
    expect(block.textContent).toContain(`${AR["a09.money_fare_offered"]}: 5.000 د`);
    expect(block.textContent).not.toContain(AR["a09.money_fare_agreed"]);
    expect(block.textContent).toContain(AR["a09.money_fare_driver_deducts"]);
    expect(block.textContent).not.toContain(AR["a09.money_fare_owner_pays"]);
  });
});

describe("إ1 — شاشة الحالة A-09: التصحيح نفسه", () => {
  beforeEach(() => {
    vi.spyOn(door, "fetchAdminCase").mockResolvedValue(caseDetail() as never);
  });

  it("مطلوب 20 ومستلم 15 يظهران معاً بأسمائهما مع الأجرة ومن يدفعها والصافي والتوقيتين", async () => {
    const view = render(<AdminCaseDetailPage />);
    const block = await screen.findByTestId("a09-money");
    await waitFor(() => expect(block.textContent).toContain("20.000"));
    expectNamedMoneyLines(block);
    expect(view.container.textContent).not.toContain("المبلغ المحصل");
  });

  it("مستلم غير مسجَّل «غير مسجَّل»؛ وصفر مسجَّل «0.000 د»", async () => {
    vi.spyOn(door, "fetchAdminCase").mockResolvedValue(
      caseDetail({
        codReceivedMinor: null,
        netMinor: null,
        codHandedAt: null,
        codConfirmedAt: null,
      }) as never,
    );
    render(<AdminCaseDetailPage />);
    let block = await screen.findByTestId("a09-money");
    await waitFor(() => expect(block.textContent).toContain(AR["a09.money_received_missing"]));
    cleanup();
    vi.spyOn(door, "fetchAdminCase").mockRestore();
    vi.spyOn(door, "fetchAdminCase").mockResolvedValue(
      caseDetail({ codReceivedMinor: "0", netMinor: "0", codHandedAt: null, codConfirmedAt: null }) as never,
    );
    render(<AdminCaseDetailPage />);
    block = await screen.findByTestId("a09-money");
    await waitFor(() => expect(block.textContent).toContain(`${AR["a09.money_received"]}: 0.000 د`));
    expect(block.textContent).not.toContain(AR["a09.money_received_missing"]);
  });
});
