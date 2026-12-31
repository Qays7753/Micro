/** @vitest-environment jsdom */
/*
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ2: تبويب «المبالغ» في سجل
 * السائق يعرض ما للمشروع على السائق وما للسائق على المشروع منفصلين بنصين
 * واضحين بلا رقم سالب، والصافي حين يوجد الاتجاهان.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminDriverLogPage } from "@/pages/delivery/AdminDriverLogPage";
import { DL_STRINGS_AR as AR } from "@/application/delivery/strings";

const wouterMocks = { params: { driverId: "d1" } as Record<string, string>, search: "" };
const serviceMocks = vi.hoisted(() => ({ fetchLog: vi.fn(), warn: vi.fn() }));
vi.mock("wouter", () => ({
  useLocation: () => ["/", vi.fn()],
  useSearch: () => wouterMocks.search,
  useParams: () => wouterMocks.params,
}));
vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return { ...actual, fetchDeliveryDriverLog: serviceMocks.fetchLog, warnDeliveryDriver: serviceMocks.warn };
});

function logWith(owesByProject: unknown[]) {
  return {
    driverProfileId: "d1",
    identityId: "i1",
    driverNo: 1042,
    displayName: "أحمد",
    phone: "962790000000",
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
      owesByProject,
    },
    events: [],
    bookings: [],
  };
}

afterEach(() => cleanup());

async function openMoneyTab(owesByProject: unknown[]) {
  serviceMocks.fetchLog.mockResolvedValue(logWith(owesByProject));
  serviceMocks.warn.mockResolvedValue(undefined);
  render(<AdminDriverLogPage />);
  await waitFor(() => expect(screen.getByTestId("a06-tab-money")).toBeTruthy());
  fireEvent.click(screen.getByTestId("a06-tab-money"));
  return screen.findAllByTestId("a06-money-row");
}

describe("إ2 — تبويب «المبالغ»: ما للمشروع على السائق وما للسائق على المشروع منفصلان", () => {
  it("مشروع فيه الاتجاهان: سطران بلا رقم سالب، والصافي بينهما", async () => {
    const [row] = await openMoneyTab([
      {
        projectName: "مطبخ أم ليث",
        projectIsOwedMinor: "25000",
        driverIsOwedMinor: "2000",
        netMinor: "23000",
      },
    ]);
    const text = row.textContent ?? "";
    expect(text).toContain("مطبخ أم ليث");
    expect(text).toContain(`للمشروع على السائق: 25 د`);
    expect(text).toContain(`على المشروع للسائق: 2 د`);
    expect(text).toContain(`${AR["m15.net"]}: 23 د`);
    expect(text).not.toContain("-");
  });

  it("حجز صافيه سالب وحده: «على المشروع للسائق» بلا سالب ولا سطر للمشروع", async () => {
    const [row] = await openMoneyTab([
      { projectName: "مطبخ أم ليث", projectIsOwedMinor: "0", driverIsOwedMinor: "2000", netMinor: "-2000" },
    ]);
    const text = row.textContent ?? "";
    expect(text).toContain(`على المشروع للسائق: 2 د`);
    expect(text).not.toContain("للمشروع على السائق");
    expect(text).not.toContain("-");
    expect(text).not.toContain(AR["m15.net"]);
  });

  it("موجب وحده: «للمشروع على السائق» وحده", async () => {
    const [row] = await openMoneyTab([
      { projectName: "مطبخ أم ليث", projectIsOwedMinor: "15000", driverIsOwedMinor: "0", netMinor: "15000" },
    ]);
    expect(row.textContent).toContain(`للمشروع على السائق: 15 د`);
    expect(row.textContent).not.toContain("على المشروع للسائق");
  });
});
