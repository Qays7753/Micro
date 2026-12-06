/** @vitest-environment jsdom */
/**
 * اختبار Dom لصفحة O-15 «مبالغ لدى السائقين» (ديليفري v2 — الجزء 3ج):
 * القائمة بالموجب والسالب المنفصل (قرار 13) و«ما استلمته»، وصفحة السائق
 * بحجوزاته غير المسوّاة واختيارها وتأكيد الاستلام O-11.6 (زوج التسوية
 * ر-ص9) — الأرقام كلها من الخادم عبر الخدمة (مستهلكات موكدة).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OwnerDriverMoneyPage, OwnerMoneyPage } from "./OwnerMoneyPage";
import * as door from "@/application/delivery";

vi.mock("wouter", () => ({
  useLocation: () => [, vi.fn()],
  useParams: () => ({ driverProfileId: "d1" }),
  Link: ({ children }: { children: unknown }) => children,
}));

const projects = [{ id: "p1", name: "مشروعي", ordinal: 1, manageEnabled: false, createdAt: 1 }];

const balances = {
  totalMinor: "46000",
  driversCount: 2,
  drivers: [
    {
      driverProfileId: "d1",
      driverNo: 1042,
      displayName: "أحمد الخطيب",
      netMinor: "46000",
      bookingsCount: 3,
    },
    { driverProfileId: "d2", driverNo: 1043, displayName: "سامر عوض", netMinor: "6000", bookingsCount: 1 },
  ],
  negativeDrivers: [
    { driverProfileId: "d3", driverNo: 1044, displayName: "خالد نصار", netMinor: "-5000", bookingsCount: 1 },
  ],
  recentlySettled: [
    {
      bookingId: "b9",
      bookingNo: 20940,
      createdAt: 2,
      recipientName: "عميل",
      fareMinor: "4000",
      fareMode: "driver_deducts",
      receivedMinor: "25000",
      recordedBy: "driver",
      notReceivedReason: null,
      netMinor: "21000",
      state: "settled",
      handedAt: 3,
      confirmedAt: 4,
    },
  ],
};

const detail = {
  driver: { driverProfileId: "d1", driverNo: 1042, displayName: "أحمد الخطيب", phone: "962790123456" },
  netMinor: "46000",
  bookings: [
    {
      bookingId: "b1",
      bookingNo: 20931,
      createdAt: 2,
      recipientName: "عميل الزرقاء",
      fareMinor: "4000",
      fareMode: "driver_deducts",
      receivedMinor: "25000",
      recordedBy: "driver",
      notReceivedReason: null,
      netMinor: "21000",
      state: "handed",
      handedAt: 3,
      confirmedAt: null,
    },
    {
      bookingId: "b2",
      bookingNo: 20932,
      createdAt: 2,
      recipientName: "عميل عمان",
      fareMinor: null,
      fareMode: "owner_pays",
      receivedMinor: "25000",
      recordedBy: "driver",
      notReceivedReason: null,
      netMinor: "25000",
      state: "not_handed",
      handedAt: null,
      confirmedAt: null,
    },
  ],
};

let mocks: {
  projects: ReturnType<typeof vi.fn>;
  balances: ReturnType<typeof vi.fn>;
  detail: ReturnType<typeof vi.fn>;
  confirm: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  mocks = {
    projects: vi.fn().mockResolvedValue(projects),
    balances: vi.fn().mockResolvedValue(balances),
    detail: vi.fn().mockResolvedValue(detail),
    confirm: vi.fn().mockResolvedValue({ confirmed: 1, settled: 1, totalMinor: "21000" }),
  };
  vi.spyOn(door, "fetchDeliveryV2Projects").mockImplementation(mocks.projects);
  vi.spyOn(door, "fetchOwnerBalances").mockImplementation(mocks.balances);
  vi.spyOn(door, "fetchDriverBalance").mockImplementation(mocks.detail);
  vi.spyOn(door, "ownerConfirmMoneyReceipt").mockImplementation(mocks.confirm);
});

describe("O-15 المبالغ لدى السائقين (ديليفري v2 — 3ج)", () => {
  it("القائمة: المجموع بالموجب وقسم السالب المنفصل و«ما استلمته»", async () => {
    render(<OwnerMoneyPage />);
    await waitFor(() => expect(screen.getByTestId("o15-total").textContent).toContain("46"));
    expect(screen.getByTestId("o15-total").textContent).toContain("2");
    expect(screen.getByTestId("o15-negative").textContent).toContain("خالد نصار");
    expect(screen.getByTestId("o15-settled-row")).toBeTruthy();
    expect(screen.getAllByTestId("o15-driver-row")).toHaveLength(2);
  });

  it("صفحة السائق: اختيار الحجوزات غير المسوّاة وتأكيد الاستلام O-11.6 عبر الخدمة", async () => {
    render(<OwnerDriverMoneyPage />);
    await waitFor(() => expect(screen.getByTestId("o15-driver-net").textContent).toContain("46"));
    // الحجز المسوّى غير قابل للاختيار — المؤكد سابقًا معطّل.
    const confirmButton = screen.getByTestId("o15-confirm");
    expect(confirmButton.getAttribute("disabled")).not.toBeNull();
    fireEvent.click(screen.getByTestId("o15-money-row-20931").querySelector("input")!);
    await waitFor(() => expect(confirmButton.getAttribute("disabled")).toBeNull());
    fireEvent.click(confirmButton);
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith("p1", ["b1"]));
  });
});
