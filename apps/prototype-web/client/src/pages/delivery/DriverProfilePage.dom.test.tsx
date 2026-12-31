/** @vitest-environment jsdom */
/**
 * D-13 «ملفي» (خطة التسليم 3أ): رأس الملف بشارة «مقبول»، ومفتاح «أستقبل
 * الطلبات» (الإطفاء بورقة تأكيد بنصها الحرفي)، وخطوطه الثابتة مع مفتاح
 * «أخرج هذا الأسبوع»، وأسعاره الثلاثة الأولى مع رابط الكل، وتعديل معلق
 * بشريط بانتظار المراجعة.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverProfilePage } from "@/pages/delivery/DriverProfilePage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/profile",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  accepting: vi.fn(),
  routeWeek: vi.fn(),
  workArea: vi.fn(),
  fullDay: vi.fn(),
}));

const approvedState = (overrides: Record<string, unknown> = {}) => ({
  application: {
    status: "approved",
    driverNo: 1042,
    reachedStep: 8,
    draft: null,
    submittedAt: 1,
    resubmittedAt: null,
    rejectedReason: null,
    fixSteps: [],
    suspendedReason: null,
    ...overrides,
  },
  profile: {
    displayName: "أحمد الخطيب",
    phone: "962790123456",
    photoMediaId: null,
    vehicleType: "sedan",
    plateNo: "12-34567",
    homeGovernorate: "عمان",
    homeArea: "ماركا",
    servingGovernorates: ["عمان", "الزرقاء"],
    fullDayEnabled: true,
    fullDayPriceMinor: "25000",
    acceptingNew: true,
  },
  evidence: [
    {
      id: "e1",
      category: "identity",
      status: "approved",
      mediaId: "m1",
      expiresAt: Date.now() + 10 * 86_400_000,
    },
    { id: "e2", category: "license", status: "approved", mediaId: "m2", expiresAt: null },
  ],
  routes: [
    {
      id: "r1",
      fromGovernorate: "عمان",
      toGovernorates: ["الزرقاء"],
      days: ["sat"],
      pickupTime: "08:30",
      pausedWeek: false,
    },
  ],
  prices: [
    { id: "p1", fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
    { id: "p2", fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
  ],
  pendingChange: null,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
    setDeliveryAcceptingNew: serviceMocks.accepting,
    setDeliveryRouteWeek: serviceMocks.routeWeek,
    saveDeliveryWorkArea: serviceMocks.workArea,
    saveDeliveryFullDay: serviceMocks.fullDay,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-13 ملفي", () => {
  it("رأس الملف وشارة «مقبول» والأسعار وسطر «يُطبَّق التعديل على الطلبات الجديدة فقط.»", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverProfilePage />);
    await waitFor(() => expect(screen.getAllByText("أحمد الخطيب").length).toBeGreaterThanOrEqual(1));
    expect(screen.getByText("السائق 1042")).toBeTruthy();
    expect(screen.getByText("مقبول")).toBeTruthy();
    expect(screen.getAllByText(/عمان ← الزرقاء/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("d13-prices-more").textContent).toContain("اعرض كل الأسعار وعدّلها (2)");
    expect(screen.getByText("يُطبَّق التعديل على الطلبات الجديدة فقط.")).toBeTruthy();
  });

  it("إطفاء «أستقبل الطلبات» يفتح ورقة التأكيد بنصها ثم يوقفها عبر الخادم", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    serviceMocks.accepting.mockResolvedValue(undefined);
    render(<DriverProfilePage />);
    await waitFor(() => expect(screen.getByTestId("d13-accepting")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d13-accepting"));
    await waitFor(() => expect(screen.getByTestId("d13-accepting-sheet")).toBeTruthy());
    expect(
      screen.getByText(
        /لن تظهر في الدليل، ولن تصلك طلبات جديدة. يمكنك الرد على الطلبات التي وصلتك، ويجب أن تكمل الحجوزات المؤكدة./,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId("d13-accepting-off"));
    await waitFor(() => expect(serviceMocks.accepting).toHaveBeenCalledWith(false));
  });

  it("وثيقة تنتهي خلال 30 يومًا تعرض «تنتهي بعد {N} يوماً»", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverProfilePage />);
    await waitFor(() => expect(screen.getByText(/تنتهي بعد 10 يوماً/)).toBeTruthy());
  });

  it("تعديل معلق يظهر شريط «لديك تعديل بانتظار المراجعة…»", async () => {
    serviceMocks.fetch.mockResolvedValue({
      ...approvedState(),
      pendingChange: { id: "c1", fields: { displayName: { before: "أ", after: "ب" } }, createdAt: 1 },
    });
    render(<DriverProfilePage />);
    await waitFor(() =>
      expect(screen.getByTestId("d13-pending-change").textContent).toContain("لديك تعديل بانتظار المراجعة"),
    );
  });

  /* 6.2 (SYS-43): زر «شارك ملفي» يشارك رابط الملف العام بمشاركة الجهاز —
   * لا ينقل إلى الإشعارات (كان يفعل قبل 6.2 — سلوك خاطئ أثبته التدقيق). */
  it("«شارك ملفي» يفتح مشاركة الجهاز برابط ‎/d/1042 ولا ينقل إلى الإشعارات", async () => {
    const share = vi.fn<(data?: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverProfilePage />);
    await waitFor(() => expect(screen.getByTestId("d13-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d13-share"));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith({
      title: "ملف السائق على Micro",
      url: `${window.location.origin}/d/1042`,
    });
    expect(wouterMocks.navigate).not.toHaveBeenCalledWith("/v2/notifications");
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });

  it("المشاركة غائبة ⇒ نسخ الرابط احتياطاً وتأكيد «تم نسخ رابط الملف.»", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverProfilePage />);
    await waitFor(() => expect(screen.getByTestId("d13-share")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d13-share"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/d/1042`));
    await waitFor(() => expect(screen.getByText("تم نسخ رابط الملف.")).toBeTruthy());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });

  it("6.8 (SYS-57/59): ورقة «منطقتي» تعدّل محافظات الخدمة من القائمة المسموحة — بلا تغيير تلقائي", async () => {
    serviceMocks.fetch.mockResolvedValue(approvedState());
    render(<DriverProfilePage />);
    fireEvent.click(await screen.findByTestId("d13-area-edit"));
    const sheet = screen.getByTestId("d13-area-sheet");
    expect(sheet.textContent).toContain("المحافظات التي توصّل إليها");
    /* اختيار صريح: تعطيل عمان وإضافة إربد ثم الحفظ يرسل الجملة كما اختيرت. */
    fireEvent.click(screen.getByTestId("d13-serving-عمان"));
    fireEvent.click(screen.getByTestId("d13-serving-إربد"));
    fireEvent.click(
      within(screen.getByTestId("d13-area-sheet")).getByRole("button", { name: "احفظ الأسعار" }),
    );
    await waitFor(() => {
      expect(serviceMocks.workArea).toHaveBeenLastCalledWith(
        expect.objectContaining({
          servingGovernorates: expect.arrayContaining(["إربد"]),
        }),
      );
    });
    expect(serviceMocks.workArea).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ servingGovernorates: ["عمان"] }),
    );
  });
});
