/** @vitest-environment jsdom */
/**
 * اختبار Dom لأسطح تنفيذ السائق 3ج (D-09 بطاقات جدول 3.4.2 + أوراق D-10
 * وطابور G-07): بطاقة «الغرض معك» بأزرارها، وورقة «وصّلت» بسؤال المال
 * (استلمت المبلغ / لم أستلمه بسبب 11.5)، والإرسال عبر الطابور بوقت
 * الضغط، وبطاقة «لم يكتمل: لم يحضر» بزر الاعتراض داخل المهلة.
 */
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DriverRequestDetailPage } from "./DriverRequestsPages";
import * as door from "@/application/delivery";

vi.mock("wouter", () => ({
  useLocation: () => ["/", vi.fn()],
  useParams: () => ({}),
  Link: ({ children }: { children: unknown }) => children,
}));

const queueSheet = vi.fn();
const flush = vi.fn().mockResolvedValue({ sent: [], rejected: [] });

const base = {
  bookingId: "b1",
  bookingNo: 20931,
  status: "with_driver",
  effectiveStatus: null as string | null,
  noShowSettled: false,
  needType: "deliver_to_customer",
  fullDay: false,
  draft: {
    from: { governorate: "عمان", area: "ماركا", description: "" },
    to: { governorate: "الزرقاء", area: "الهاشمية", description: "" },
    contactPerson: { name: "سامي", phone: "0791111111" },
    cod: { amountMinor: "25000", fareMode: "driver_deducts" },
    notes: null,
  },
  readyFrom: 1,
  arrivalStart: 2,
  arrivalEnd: 3,
  pickupAt: 2,
  offeredFareMinor: "4000",
  agreedFareMinor: "4000",
  codAmountMinor: "25000",
  codFareMode: "driver_deducts",
  modifiedAt: null,
  apologyReason: null,
  createdAt: 1,
  execution: {
    pickupRecordedAt: 2,
    deliveredAt: null,
    failedAt: null,
    failureReason: null,
    returnedAt: null,
    notCompletedReason: null,
    statusReason: null,
    noShowReportedAt: null,
    noShowObjectedAt: null,
    noShowSettledAt: null,
    closedAt: null,
    closedKind: null,
    adminNote: null,
  },
  money: {
    receivedMinor: null,
    notReceivedReason: null,
    recordedBy: null,
    handedAt: null,
    confirmedAt: null,
    netMinor: null,
  },
  counterpart: {
    kind: "project" as const,
    displayName: "ورشة النجارة",
    phone: "962790123456",
    driverProfileId: null,
    driverNo: null,
    plateNo: null,
    projectName: "ورشة النجارة",
  },
  events: [] as {
    id: number;
    actorKind: string;
    eventType: string;
    detailJson: string | null;
    createdAt: number;
  }[],
  fullDayOverlap: null,
  /* 4أ — G-08: لا اقتراح مفتوح في العقد الافتراضي للاختبارات. */
  openProposal: null,
  driverStatus: "approved",
};

const booking = (overrides: Record<string, unknown> = {}) => ({
  ...base,
  ...overrides,
  effectiveStatus:
    (overrides.effectiveStatus as string | undefined) ??
    (overrides.status as string | undefined) ??
    "with_driver",
});

afterEach(() => cleanup());

beforeEach(() => {
  queueSheet.mockReset();
  flush.mockClear();
  vi.spyOn(door, "fetchDriverRequestDetail").mockResolvedValue({ booking: booking() } as never);
  vi.spyOn(door, "queueDriverSheet").mockImplementation(
    queueSheet as unknown as (
      bookingId: string,
      sheet: string,
      payload?: unknown,
    ) => Promise<{ sent: boolean; queued: boolean }>,
  );
  vi.spyOn(door, "flushOutbox").mockImplementation(flush as never);
  vi.spyOn(door, "readOutbox").mockReturnValue([]);
});

describe("D-09/D-10 أوراق تنفيذ السائق (ديليفري v2 — 3ج)", () => {
  it("بطاقة «الغرض معك» (س5): قاعدة المال وأزرار وصّلت/تعذّر/سلّمت المبلغ", async () => {
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-card-s5")).toBeTruthy());
    expect(screen.getByTestId("d09-money-rule").textContent).toContain("25");
    expect(screen.getByTestId("d09-btn-deliver")).toBeTruthy();
    expect(screen.getByTestId("d09-btn-fail")).toBeTruthy();
    expect(screen.getByTestId("d09-btn-hand")).toBeTruthy();
  });

  it("ورقة «وصّلت»: المبلغ المستلم يُسلك بوقت الجهاز عبر الطابور (G-07)", async () => {
    queueSheet.mockResolvedValue({ sent: true, queued: false, netMinor: "21000" });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-btn-deliver")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d09-btn-deliver"));
    await waitFor(() => expect(screen.getByTestId("d10-deliver-sheet")).toBeTruthy());
    const amount = screen.getByTestId("d10-money-amount");
    fireEvent.change(amount, { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("d10-deliver-record"));
    await waitFor(() => expect(queueSheet).toHaveBeenCalledWith("b1", "deliver", { receivedMinor: "25000" }));
  });

  it("ورقة «تعذّر» (D-10.3): سبب 11.4 إلزامي والتسجيل لا يتم بدونه", async () => {
    queueSheet.mockResolvedValue({ sent: true, queued: false });
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-btn-fail")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d09-btn-fail"));
    await waitFor(() => expect(screen.getByTestId("d10-fail-sheet")).toBeTruthy());
    expect(screen.getByTestId("d10-fail-record").getAttribute("disabled")).not.toBeNull();
    fireEvent.click(screen.getByTestId("reason-road_closed").querySelector("input")!);
    await waitFor(() => expect(screen.getByTestId("d10-fail-record").getAttribute("disabled")).toBeNull());
    fireEvent.click(screen.getByTestId("d10-fail-record"));
    await waitFor(() => expect(queueSheet).toHaveBeenCalledWith("b1", "fail", { reasonKey: "road_closed" }));
  });

  it("بطاقة «لم يكتمل: لم يحضر» (س9): زر الاعتراض داخل مهلة 48 ساعة (قرار 18)", async () => {
    vi.spyOn(door, "fetchDriverRequestDetail").mockResolvedValue({
      booking: booking({
        status: "not_completed",
        pickupAt: null,
        execution: {
          ...base.execution,
          notCompletedReason: "owner_no_show",
          noShowReportedAt: Date.now() - 60 * 60 * 1000,
        },
      }),
    } as never);
    render(<DriverRequestDetailPage bookingId="b1" />);
    await waitFor(() => expect(screen.getByTestId("d09-card-s9")).toBeTruthy());
    expect(screen.getByTestId("d09-btn-object")).toBeTruthy();
    expect(screen.getByTestId("d09-btn-pickup")).toBeTruthy();
  });
});
