/** @vitest-environment jsdom */
/**
 * D-02 «التقديم» (خطة التسليم 3أ): الخطوة الأولى بحقولها وشروط الصورة،
 * والحفظ عند «التالي» يمر بالخادم (قرار 11)، وشريط التقدم ورأس الخطوة،
 * والخطوة 8 بمربعين إلزاميين و«يجب الموافقة على الاثنين» قبل الإرسال.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DL_STRINGS_AR } from "@/application/delivery/strings";
import { DriverApplicationPage } from "@/pages/delivery/DriverApplicationPage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/driver/apply/1",
  params: { step: "1" } as Record<string, string>,
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => wouterMocks.params,
}));

const serviceMocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  saveStep: vi.fn(),
  submit: vi.fn(),
  upload: vi.fn(),
}));

const draftState = (reached: number, s1: Record<string, unknown> | null) => ({
  application:
    s1 === null
      ? null
      : {
          status: "draft",
          driverNo: 1042,
          reachedStep: reached,
          draft: { v: 1, reached, s1 },
          submittedAt: null,
          resubmittedAt: null,
          rejectedReason: null,
          fixSteps: [],
          suspendedReason: null,
        },
  profile: {
    displayName: null,
    phone: null,
    photoMediaId: null,
    vehicleType: null,
    plateNo: null,
    homeGovernorate: null,
    homeArea: null,
    servingGovernorates: [],
    fullDayEnabled: false,
    fullDayPriceMinor: null,
    acceptingNew: false,
  },
  evidence: [],
  routes: [],
  prices: [],
  pendingChange: null,
  rejectedChangeReason: null,
});

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    fetchDeliveryDriverState: serviceMocks.fetch,
    saveDeliveryDriverStep: serviceMocks.saveStep,
    submitDeliveryDriverApplication: serviceMocks.submit,
    uploadDeliveryMedia: serviceMocks.upload,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("D-02 التقديم — الخطوة 1", () => {
  it("يعرض الحقول وشروط الصورة ويحفظ الخطوة عند «التالي» عبر الخادم", async () => {
    serviceMocks.fetch.mockResolvedValue(
      draftState(1, {
        displayName: "أحمد الخطيب",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    serviceMocks.saveStep.mockResolvedValue({ driverNo: 1042, reached: 1 });
    render(<DriverApplicationPage />);
    await waitFor(() => expect(screen.getByTestId("d02-name")).toBeTruthy());
    expect(screen.getByText("بياناتك الشخصية")).toBeTruthy();
    expect(screen.getByText("وجهك واضح ومن الأمام.")).toBeTruthy();
    expect(screen.getByText("لا يراه إلا الإدارة.")).toBeTruthy();

    fireEvent.click(screen.getByTestId("d02-next"));
    await waitFor(() =>
      expect(serviceMocks.saveStep).toHaveBeenCalledWith(1, {
        displayName: "أحمد الخطيب",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply/2"));
  });

  it("حقل ناقص: «هذا الحقل مطلوب» ولا يُرسل للخادم", async () => {
    serviceMocks.fetch.mockResolvedValue(
      draftState(1, {
        displayName: "",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    render(<DriverApplicationPage />);
    await waitFor(() => expect(screen.getByTestId("d02-name")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d02-next"));
    await waitFor(() => expect(screen.getByText("هذا الحقل مطلوب.")).toBeTruthy());
    expect(serviceMocks.saveStep).not.toHaveBeenCalled();
  });
});

describe("D-02 التقديم — الخطوة 8 (راجع وأرسل)", () => {
  it("المربعان إلزاميان: الضغط بلا تحديد يظهر «يجب الموافقة على الاثنين.»", async () => {
    wouterMocks.location = "/v2/driver/apply/8";
    wouterMocks.params = { step: "8" };
    serviceMocks.fetch.mockResolvedValue(
      draftState(8, {
        displayName: "أحمد الخطيب",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    render(<DriverApplicationPage />);
    await waitFor(() => expect(screen.getByText("راجع وأرسل")).toBeTruthy());
    /* 4ج — شرط الإطلاق: نص 13.1 يظهر فعلاً في خطوة 8 من التقديم (النص
     * في بئر d02-responsibility) — النص المعتمد كاملاً لا مقتطف. */
    const well = screen.getByTestId("d02-responsibility");
    expect(well.textContent).toContain(DL_STRINGS_AR["d02.s8.responsibility"]);
    expect(well.textContent).toContain("الاتفاق والتعويض بين صاحب المشروع والسائق.");
    expect(screen.getByText("أوافق على مسؤولية Micro.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("d02-send"));
    await waitFor(() => expect(screen.getByText("يجب الموافقة على البندين.")).toBeTruthy());
    expect(serviceMocks.submit).not.toHaveBeenCalled();
  });

  it("مع المربعين: الإرسال يذهب للخادم ثم يفتح D-03", async () => {
    serviceMocks.fetch.mockResolvedValue(
      draftState(8, {
        displayName: "أحمد الخطيب",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    serviceMocks.submit.mockResolvedValue({ driverNo: 1042, resubmitted: false });
    render(<DriverApplicationPage />);
    await waitFor(() => expect(screen.getByText("راجع وأرسل")).toBeTruthy());
    fireEvent.click(screen.getByTestId("d02-consent-micro"));
    fireEvent.click(screen.getByTestId("d02-consent-personal"));
    fireEvent.click(screen.getByTestId("d02-send"));
    await waitFor(() => expect(serviceMocks.submit).toHaveBeenCalledWith(true, true));
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/status"));
  });
});

describe("D-02 إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026) — التحميل ليس شاشة بيضاء", () => {
  /* الاختباران السابقان (الخطوة 8) يغيّران المعاملات ولا يعيدانها — أعِد الخطوة 1. */
  beforeEach(() => {
    wouterMocks.location = "/v2/driver/apply/1";
    wouterMocks.params = { step: "1" };
  });

  it("أثناء التحميل مكوّن التحميل لا شاشة بيضاء ولا رسالة خطأ، وبعد الفشل ثم إعادة المحاولة تظهر البيانات", async () => {
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    serviceMocks.fetch.mockReturnValueOnce(first).mockResolvedValueOnce(
      draftState(1, {
        displayName: "أحمد الخطيب",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "m1",
      }),
    );
    render(<DriverApplicationPage />);
    /* التحميل: المكوّن القائم — لا شاشة بيضاء (null سابقاً) ولا رسالة خطأ. */
    expect(screen.getByTestId("d02-loading")).toBeTruthy();
    expect(screen.queryByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeNull();
    /* الفشل: رسالة الخطأ مع «حاول مرة أخرى». */
    rejectFirst(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("d02-error")).toBeTruthy());
    expect(screen.getByText("استغرق التحميل وقتاً طويلاً. تحقّق من الاتصال بالإنترنت.")).toBeTruthy();
    /* «حاول مرة أخرى» تعيد الطلب نفسه (لا location.reload) — الحقول تظهر. */
    fireEvent.click(screen.getByText("حاول مرة أخرى"));
    await waitFor(() => expect(screen.getByTestId("d02-name")).toBeTruthy());
    expect(serviceMocks.fetch).toHaveBeenCalledTimes(2);
  });
});
