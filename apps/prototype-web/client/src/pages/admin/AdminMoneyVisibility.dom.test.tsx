/** @vitest-environment jsdom */
/*
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ3: «إخفاء المبالغ» يخفيها عن
 * المدير خطأً — deliveryMoneyText تمرّ من الإخفاء فتظهر «•••» في شاشات
 * الإدارة. الحل: دالة عرض ثانية بلا إخفاء (adminDeliveryMoneyText)
 * تشترك في التنسيق نفسه، تستعملها شاشات الإدارة وحدها؛ وحارس يمنع شاشة
 * إدارة من استيراد النسخة التي تخفي. القبول: الإخفاء مفعّل: المبالغ ظاهرة
 * في شاشات الإدارة الخمس، ومخفية في شاشات السائق وصاحب المشروع.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminBookingViewPage from "@/pages/admin/AdminBookingViewPage";
import { AdminCaseDetailPage } from "@/pages/delivery/AdminCaseDetailPage";
import { AdminDriverLogPage } from "@/pages/delivery/AdminDriverLogPage";
import { AdminDriverReviewPage } from "@/pages/delivery/AdminDriverReviewPage";
import { AdminProjectPage } from "@/pages/delivery/AdminProjectPage";
import { Money, adminDeliveryMoneyText, deliveryMoneyText } from "@/components/delivery/Money";
import { setAmountsHidden } from "@/lib/moneyVisibility";
import { useNetworkSession } from "@/app/useNetworkSession";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: vi.fn() }));
vi.mock("wouter", () => ({
  useLocation: () => ["/", vi.fn()],
  useSearch: () => "",
  useParams: () => ({ bookingNo: "20931", caseId: "case-1", projectId: "prj-1", id: "d1", driverId: "d1" }),
  Link: ({ children }: { children: unknown }) => children,
}));
const apiMocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/application/network", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/network")>();
  return { ...actual, apiFetch: apiMocks.apiFetch };
});
const serviceMocks = vi.hoisted(() => ({
  case: vi.fn(),
  log: vi.fn(),
  review: vi.fn(),
  project: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchAdminCase: serviceMocks.case,
    fetchDeliveryDriverLog: serviceMocks.log,
    fetchDeliveryApplication: serviceMocks.review,
    fetchAdminProject: serviceMocks.project,
    warnDeliveryDriver: serviceMocks.warn,
  };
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

const money = {
  agreedFareMinor: "4000",
  offeredFareMinor: null,
  codAmountMinor: "20000",
  codReceivedMinor: "15000",
  codFareMode: "owner_pays",
  netMinor: "15000",
  codHandedAt: null,
  codConfirmedAt: null,
};
const bookingBase = {
  bookingId: "bkg_1",
  id: "bkg_1",
  projectId: "prj-1",
  bookingNo: 20931,
  status: "with_driver",
  needType: "deliver_to_customer",
  fullDay: false,
  notCompletedReason: null,
  adminNote: null,
  readyFrom: 1,
  arrivalStart: 2,
  arrivalEnd: 3,
  pickupAt: null,
  payloadJson: "{}",
};

beforeEach(() => {
  apiMocks.apiFetch.mockReset();
  apiMocks.apiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith("/api/admin/booking-view/")) {
      return {
        booking: { ...bookingBase, ...money },
        owner: { identityId: "o", name: null, phone: null },
        driver: { identityId: "d", profileId: "d1", driverNo: 1, name: null, phone: null },
        openCase: null,
        events: [],
      };
    }
    throw new Error(`unexpected api path in test: ${path}`);
  });
  serviceMocks.case.mockResolvedValue({
    caseRow: {
      caseId: "case-1",
      bookingId: "bkg_1",
      bookingNo: 20931,
      bookingStatus: "with_driver",
      kind: "problem",
      reporterSide: "owner",
      reason: "goods_damaged",
      note: null,
      openedAt: 1,
      projectName: "مشروع",
      driverProfileId: "d1",
      driverNo: 1,
      driverName: null,
      resolvedAt: null,
      resolutionNote: null,
      countedOn: null,
    },
    booking: { ...bookingBase, ...money },
    owner: { identityId: "o", name: null, phone: null },
    driver: {
      identityId: "d",
      profileId: "d1",
      driverNo: 1,
      name: null,
      phone: null,
      flags30d: 0,
      bookings30d: 1,
    },
    ratingObjection: null,
  });
  serviceMocks.log.mockResolvedValue({
    driverProfileId: "d1",
    identityId: "d",
    driverNo: 1,
    displayName: "أحمد",
    phone: null,
    photoMediaId: null,
    status: "approved",
    acceptingNew: true,
    suspendedReason: null,
    nationalIdNo: null,
    homeGovernorate: "عمان",
    homeArea: null,
    servingGovernorates: ["عمان"],
    vehicleType: "sedan",
    plateNo: null,
    evidence: [],
    prices: [],
    routes: [],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    metrics: {
      ratingAverage: null,
      ratingCount: 0,
      completed: 0,
      confirmed: 0,
      signals30: 0,
      bookings30: 0,
      owesByProject: [
        {
          projectName: "مطبخ أم ليث",
          projectIsOwedMinor: "25000",
          driverIsOwedMinor: "0",
          netMinor: "25000",
        },
      ],
    },
    events: [],
    bookings: [],
  });
  serviceMocks.review.mockResolvedValue({
    driverProfileId: "d1",
    driverNo: 1,
    status: "submitted",
    displayName: "أحمد",
    phone: null,
    photoMediaId: null,
    nationalIdNo: null,
    homeGovernorate: "عمان",
    homeArea: null,
    servingGovernorates: ["عمان"],
    vehicleType: "sedan",
    plateNo: null,
    evidence: [],
    prices: [{ id: "p1", fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" }],
    routes: [],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    duplicates: [],
    changedFields: [],
    previousRejectReason: null,
    resubmitted: false,
    submittedAt: 1,
  });
  serviceMocks.project.mockResolvedValue({
    projectId: "prj-1",
    projectName: "ورشة",
    suspended: false,
    suspensionReason: null,
    bookings: [
      {
        bookingId: "bkg_1",
        bookingNo: 20931,
        status: "completed",
        effectiveStatus: "completed",
        needType: "deliver_to_customer",
        fullDay: false,
        createdAt: 1,
        agreedFareMinor: "4000",
        offeredFareMinor: null,
        driverName: null,
        notCompletedReason: null,
        statusReason: null,
      },
    ],
    flags: [],
    log: [],
  });
  serviceMocks.warn.mockResolvedValue(undefined);
  setAmountsHidden(true);
});

afterEach(() => {
  cleanup();
  setAmountsHidden(false);
});

describe("إ3 — دالة عرض المال للمدير: التنسيق نفسه بلا إخفاء", () => {
  it("الإخفاء مفعّل: adminDeliveryMoneyText تعرض المبلغ، وdeliveryMoneyText تخفيه (النسخة القائمة كما هي)", () => {
    expect(adminDeliveryMoneyText("3500", "detailed")).toBe("3.500 د");
    expect(adminDeliveryMoneyText("3500", "compact")).toBe("3.5 د");
    expect(deliveryMoneyText("3500", "detailed")).toBe("•••");
    expect(deliveryMoneyText("3500", "compact")).toBe("•••");
  });

  it("تشترك في التنسيق نفسه: كل قيمة تساوي النسخة المخفية حين الإخفاء مطفأ (الكسور والسالب والصفر وغير المعرف)", () => {
    setAmountsHidden(false);
    for (const value of ["0", "2.125", "-750", 4000, null, "", "abc"]) {
      expect(adminDeliveryMoneyText(value, "detailed")).toBe(deliveryMoneyText(value, "detailed"));
      expect(adminDeliveryMoneyText(value, "compact")).toBe(deliveryMoneyText(value, "compact"));
    }
    expect(adminDeliveryMoneyText(null, "detailed")).not.toContain("•••");
  });
});

describe("إ3 — شاشات الإدارة الخمس: المبالغ ظاهرة والإخفاء مفعّل", () => {
  it("عرض الحجز: المطلوب والمستلم ظاهران بلا «•••»", async () => {
    const view = render(<AdminBookingViewPage />);
    const block = await screen.findByTestId("admin-booking-view-money");
    await waitFor(() => expect(block.textContent).toContain("20.000 د"));
    expect(view.container.textContent).not.toContain("•••");
  });

  it("شاشة الحالة A-09: المبالغ ظاهرة", async () => {
    const view = render(<AdminCaseDetailPage />);
    const block = await screen.findByTestId("a09-money");
    await waitFor(() => expect(block.textContent).toContain("20.000 د"));
    expect(view.container.textContent).not.toContain("•••");
  });

  it("سجل السائق — تبويب «المبالغ»: المبلغ ظاهر", async () => {
    const view = render(<AdminDriverLogPage />);
    await waitFor(() => expect(screen.getByTestId("a06-tab-money")).toBeTruthy());
    fireEvent.click(screen.getByTestId("a06-tab-money"));
    await waitFor(() => expect(screen.getAllByTestId("a06-money-row").length).toBeGreaterThan(0));
    expect(screen.getByTestId("a06-money-project-owed").textContent).toContain("25 د");
    expect(view.container.textContent).not.toContain("•••");
  });

  it("مراجعة السائق: السعر ظاهر", async () => {
    const view = render(<AdminDriverReviewPage />);
    await waitFor(() => expect(view.container.textContent).toContain("3.500 د"));
    expect(view.container.textContent).not.toContain("•••");
  });

  it("المشروع: أجرة الحجز ظاهرة", async () => {
    const view = render(<AdminProjectPage />);
    await waitFor(() => expect(view.container.textContent).toContain("4.000 د"));
    expect(view.container.textContent).not.toContain("•••");
  });

  it("وشاشات السائق وصاحب المشروع كما كانت: مكوّن Money يخفي", () => {
    const view = render(<Money minor="3500" mode="detailed" />);
    expect(view.container.textContent).toBe("•••");
  });
});

/* ─── الحارس: لا شاشة إدارة تستورد النسخة التي تخفي ─── */
const ADMIN_SCREW_ROOTS = [
  path.join(SRC, "pages", "admin"),
  path.join(SRC, "pages", "delivery"),
  path.join(SRC, "components", "delivery"),
];

function adminScreenFiles(): string[] {
  const out: string[] = [];
  for (const root of ADMIN_SCREW_ROOTS) {
    for (const name of readdirSync(root)) {
      if (!name.endsWith(".tsx") || name.includes(".test.")) continue;
      const isAdmin = root.endsWith(path.join("pages", "admin")) || name.startsWith("Admin");
      if (!isAdmin) continue;
      out.push(path.join(root, name));
    }
  }
  return out;
}

describe("إ3 — الحارس: شاشات الإدارة لا تستورد النسخة التي تخفي", () => {
  it("لا استيراد لـdeliveryMoneyText أو Money من بيت المال في أي ملف إدارة", () => {
    const files = adminScreenFiles();
    expect(files.length).toBeGreaterThan(15);
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const imports = source.match(/import\s*\{[^}]*\}\s*from\s*"@\/components\/delivery\/Money"/g) ?? [];
      for (const statement of imports) {
        const names = statement.slice(statement.indexOf("{") + 1, statement.indexOf("}"));
        if (/\bdeliveryMoneyText\b/.test(names) || /(^|,)\s*Money\s*(,|$)/.test(names)) {
          offenders.push(`${path.relative(SRC, file)}: ${statement}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
