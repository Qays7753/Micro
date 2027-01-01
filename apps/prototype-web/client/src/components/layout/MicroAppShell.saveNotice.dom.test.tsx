/** @vitest-environment jsdom */
/* أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت2): رسالة واحدة لكل النماذج في
 * قشرة التطبيق — القبول من نص الأمر: النص وزر «تراجع» بـrole="status"،
 * وتختفي بعد 5 ثوانٍ، وحفظ جديد يستبدلها، وتُمسح عند الخروج من الحساب،
 * والزر يتعطل أثناء التنفيذ ولا تختفي الرسالة قبل الجواب، والنجاح يعرض
 * «تم التراجع» ويعيد الصفحة الظاهرة قراءة أرقامها، والفشل يعرض رسالة
 * السيرفر (أو الانقطاع) ويبقي المحاولة بالمعرّد نفسه، وضغطتان لا تعكسان
 * مرتين، وحفظ المراجعة والمطابقة بلا رسالة هنا (لها رسالتها). */
import React, { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { MicroAppShell } from "@/components/layout/MicroAppShell";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ApiError } from "@/application/network";
import * as api from "@/application/manage/api";
import { announceSave, clearSaveNotice, readSaveNotice, SAVE_NOTICE_MS } from "@/application/manage";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: vi.fn(),
}));
vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    undoReviewAnswer: vi.fn(),
    undoSaleSave: vi.fn(),
  };
});

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);
const mockedUseNetworkSession = vi.mocked(useNetworkSession);
const undoReviewAnswerApi = vi.mocked(api.undoReviewAnswer);
const undoSaleSaveApi = vi.mocked(api.undoSaleSave);

const wouterMocks = vi.hoisted(() => ({
  location: "/manage/activity",
  navigate: vi.fn(),
}));
vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useParams: () => ({}),
  useSearch: () => "",
}));

let authenticated = true;

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchMessage: () => false,
        dispatchEvent: () => false,
      }),
    });
  }
});

function mockShellContexts(): void {
  mockedUsePrototypeServices.mockReturnValue({
    ownerProfile: { read: async () => ({ ok: true, value: null }) },
    profiles: { load: async () => ({ ok: true, value: null }) },
    preferences: {
      load: async () => ({ ok: true, preference: { theme: "light" } }),
      save: async () => ({ ok: true }),
      readInstallBannerDismissal: async () => ({ ok: true, value: true }),
      saveInstallBannerDismissal: async () => ({ ok: true }),
    },
    dataVersion: 0,
  } as unknown as ReturnType<typeof usePrototypeServices>);
  mockedUseNetworkSession.mockReturnValue({
    session: { authenticated },
    loading: false,
    failed: false,
    refresh: async () => undefined,
    signIn: () => undefined,
    signOutAndRefresh: async () => undefined,
  } as unknown as ReturnType<typeof useNetworkSession>);
}

function renderShell(children?: React.ReactNode) {
  return render(
    <ThemeProvider>
      <MicroAppShell>{children ?? <p>سطح الاختبار</p>}</MicroAppShell>
    </ThemeProvider>,
  );
}

function appliedUndo() {
  return { outcome: "applied" as const, result: { operations: [], undone: [] } };
}

afterEach(() => {
  cleanup();
  clearSaveNotice();
  authenticated = true;
  wouterMocks.location = "/manage/activity";
  undoReviewAnswerApi.mockReset();
  undoSaleSaveApi.mockReset();
  vi.useRealTimers();
});

describe("ت2 — رسالة «تم الحفظ» في قشرة التطبيق", () => {
  it("تظهر بـrole=status مع النص وزر «تراجع» للمصروف (صف الجدول الأول)", () => {
    mockShellContexts();
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    const notice = screen.getByTestId("save-notice");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.textContent).toContain("تم الحفظ");
    expect(screen.getByTestId("save-notice-undo").textContent).toContain("تراجع");
  });

  it("«تم التسليم» لتسليم و«سُجّل الدفع» لمصروف مربوط بموعد دفع", () => {
    mockShellContexts();
    announceSave({ text: "delivered", undo: { type: "operations", operationIds: ["op-d"] } });
    const first = renderShell();
    expect(screen.getByTestId("save-notice").textContent).toContain("تم التسليم");
    first.unmount();
    announceSave({ text: "payment", undo: { type: "operations", operationIds: ["op-p"] } });
    renderShell();
    expect(screen.getByTestId("save-notice").textContent).toContain("سُجّل الدفع");
  });

  it("تبقى 5 ثوانٍ ثم تختفي (بلا مبلغ ولا اسم زبون في النص)", () => {
    vi.useFakeTimers();
    mockShellContexts();
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    expect(screen.getByTestId("save-notice")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(SAVE_NOTICE_MS - 1);
    });
    expect(screen.getByTestId("save-notice")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("save-notice")).toBeNull();
  });

  it("حفظ جديد يستبدل الرسالة", () => {
    mockShellContexts();
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    act(() => {
      announceSave({ text: "delivered", undo: { type: "operations", operationIds: ["op-2"] } });
    });
    const notices = screen.getAllByTestId("save-notice");
    expect(notices).toHaveLength(1);
    expect(notices[0]!.textContent).toContain("تم التسليم");
  });

  it("تُمسح عند الخروج من الحساب", () => {
    mockShellContexts();
    announceSave({ text: "saved" });
    const view = renderShell();
    expect(screen.getByTestId("save-notice")).toBeTruthy();
    authenticated = false;
    mockShellContexts();
    view.rerender(
      <ThemeProvider>
        <MicroAppShell>
          <p>سطح الاختبار</p>
        </MicroAppShell>
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("save-notice")).toBeNull();
  });

  it("ضغطة واحدة: الزر يتعطل أثناء التنفيذ ولا تختفي الرسالة قبل الجواب", async () => {
    vi.useFakeTimers();
    mockShellContexts();
    let resolveUndo: (value: ReturnType<typeof appliedUndo>) => void = () => undefined;
    undoReviewAnswerApi.mockReturnValue(
      new Promise(resolve => {
        resolveUndo = resolve;
      }),
    );
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    expect(undoReviewAnswerApi).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId("save-notice-undo") as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(SAVE_NOTICE_MS * 2);
    });
    expect(screen.getByTestId("save-notice")).toBeTruthy();
    await act(async () => {
      resolveUndo(appliedUndo());
    });
    expect(screen.getByTestId("save-notice").textContent).toContain("تم التراجع");
    expect(screen.queryByTestId("save-notice-undo")).toBeNull();
  });

  it("النجاح: الصفحة الظاهرة تعيد قراءة أرقامها بلا إعادة تحميل", async () => {
    mockShellContexts();
    undoReviewAnswerApi.mockResolvedValue(appliedUndo());
    let mounts = 0;
    function ProbePage(): React.JSX.Element {
      useEffect(() => {
        mounts += 1;
      }, []);
      return <p>سطح الاختبار</p>;
    }
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell(<ProbePage />);
    expect(mounts).toBe(1);
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mounts).toBe(2);
    expect(screen.getByTestId("save-notice").textContent).toContain("تم التراجع");
  });

  it("الفشل: رسالة السيرفر تظهر والعملية باقية والمحاولة بالمعرّف نفسه", async () => {
    mockShellContexts();
    undoReviewAnswerApi.mockRejectedValue(
      new ApiError(400, { code: "e-undo-answer-expired", message: "انتهت مهلة التراجع." }),
    );
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    const requestId = readSaveNotice()!.requestId;
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("save-notice").textContent).toContain("انتهت مهلة التراجع.");
    expect((screen.getByTestId("save-notice-undo") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(undoReviewAnswerApi).toHaveBeenCalledTimes(2);
    const [secondCall] = undoReviewAnswerApi.mock.calls[1]!;
    expect(secondCall.requestId).toBe(requestId);
  });

  it("انقطاع الشبكة: رسالة الانقطاع القائمة مع بقاء إمكان المحاولة بالمعرّف نفسه", async () => {
    mockShellContexts();
    undoReviewAnswerApi.mockRejectedValue(new TypeError("Failed to fetch"));
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    const requestId = readSaveNotice()!.requestId;
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("save-notice").textContent).toContain(
      "لا يوجد اتصال بالإنترنت. لم يُحفظ شيء، حاول مرة أخرى",
    );
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    expect(undoReviewAnswerApi.mock.calls[1]![0].requestId).toBe(requestId);
  });

  it("ضغطتان لا تعكسان مرتين", () => {
    mockShellContexts();
    undoReviewAnswerApi.mockResolvedValue(appliedUndo());
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    const button = screen.getByTestId("save-notice-undo");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(undoReviewAnswerApi).toHaveBeenCalledTimes(1);
  });

  it("«تراجع» بيع كامل (ت3): يرسل saleId ومعرّفات طلبات الحفظ بالمعرّف الثابت", async () => {
    mockShellContexts();
    undoSaleSaveApi.mockResolvedValue({
      outcome: "applied",
      result: { saleId: "sale-1", operations: [], undone: [] },
    });
    announceSave({
      text: "saved",
      undo: { type: "sale", saleId: "sale-1", requestIds: ["req-1", "req-2"] },
    });
    const undoRequestId = readSaveNotice()!.requestId;
    renderShell();
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(undoSaleSaveApi).toHaveBeenCalledTimes(1);
    const saleCall = undoSaleSaveApi.mock.calls[0]![0];
    expect(saleCall.saleId).toBe("sale-1");
    expect(saleCall.requestIds).toEqual(["req-1", "req-2"]);
    expect(saleCall.requestId).toBe(undoRequestId);
    expect(undoReviewAnswerApi).not.toHaveBeenCalled();
  });

  it("بطاقة «اسأل» ببيع وعملية مفردة (أمر 1/1/2027، البند 4): تُرسل العملية مع البيع، والرسالة تسمّي ما أعاده", async () => {
    mockShellContexts();
    undoSaleSaveApi.mockResolvedValue({
      outcome: "applied",
      result: { saleId: "sale-1", operations: [], undone: [] },
    });
    announceSave({
      text: "saved",
      undo: {
        type: "sale",
        saleId: "sale-1",
        requestIds: ["req-sale", "req-collect"],
        operationIds: ["op-collect"],
        undoneText: "تم التراجع عن البيع والتحصيل",
      },
    });
    renderShell();
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(undoSaleSaveApi).toHaveBeenCalledTimes(1);
    expect(undoSaleSaveApi.mock.calls[0]![0].operationIds).toEqual(["op-collect"]);
    expect(screen.getByTestId("save-notice").textContent).toContain("تم التراجع عن البيع والتحصيل");
    /* الضغطة الثانية على الزر نفسه: الزر اختفى بعد النجاح فلا إرسال ثانٍ. */
    expect(screen.queryByTestId("save-notice-undo")).toBeNull();
    expect(undoSaleSaveApi).toHaveBeenCalledTimes(1);
  });

  it("زر «تراجع» يعمل بلوحة المفاتيح", async () => {
    mockShellContexts();
    undoReviewAnswerApi.mockResolvedValue(appliedUndo());
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    renderShell();
    const user = userEvent.setup();
    screen.getByTestId("save-notice-undo").focus();
    await user.keyboard("{Enter}");
    expect(undoReviewAnswerApi).toHaveBeenCalledTimes(1);
  });

  it("تصحيح المالك: لا تظهر على مسارات النماذج (/manage/op/* و/add-prior) والمؤقت يستمر", () => {
    mockShellContexts();
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    wouterMocks.location = "/manage/op/collect";
    const view = renderShell();
    expect(screen.queryByTestId("save-notice")).toBeNull();
    /* الرجوع قبل انتهاء المهلة: الرسالة تظهر في الصفحة التي رجع إليها. */
    wouterMocks.location = "/manage/activity";
    view.rerender(
      <ThemeProvider>
        <MicroAppShell>
          <p>سطح الاختبار</p>
        </MicroAppShell>
      </ThemeProvider>,
    );
    expect(screen.getByTestId("save-notice")).toBeTruthy();
    expect(screen.getByTestId("save-notice").textContent).toContain("تم الحفظ");
  });

  it("تصحيح المالك: ومسار /manage/balances/add-prior من مسارات النماذج المخفية", () => {
    mockShellContexts();
    announceSave({ text: "saved" });
    wouterMocks.location = "/manage/balances/add-prior";
    renderShell();
    expect(screen.queryByTestId("save-notice")).toBeNull();
  });

  it("تصحيح المالك: انتقال إلى نموذج أثناء تنفيذ «تراجع» لا يعيد تركيب النموذج", async () => {
    mockShellContexts();
    let resolveUndo: (value: ReturnType<typeof appliedUndo>) => void = () => undefined;
    undoReviewAnswerApi.mockReturnValue(
      new Promise(resolve => {
        resolveUndo = resolve;
      }),
    );
    let mounts = 0;
    function ProbePage(): React.JSX.Element {
      useEffect(() => {
        mounts += 1;
      }, []);
      return <p>سطح الاختبار</p>;
    }
    announceSave({ text: "saved", undo: { type: "operations", operationIds: ["op-1"] } });
    const view = renderShell(<ProbePage />);
    expect(mounts).toBe(1);
    fireEvent.click(screen.getByTestId("save-notice-undo"));
    /* انتقل إلى نموذج أثناء التنفيذ — الرسالة تختفي هناك ويُتركب النموذج مرة. */
    wouterMocks.location = "/manage/op/collect";
    view.rerender(
      <ThemeProvider>
        <MicroAppShell>
          <ProbePage />
        </MicroAppShell>
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("save-notice")).toBeNull();
    const mountsAfterNavigation = mounts;
    await act(async () => {
      resolveUndo(appliedUndo());
    });
    expect(mounts).toBe(mountsAfterNavigation);
  });

  it("حفظ من المراجعة: لا رسالة هنا — لها رسالتها الخاصة ولا تظهر رسالتان", () => {
    mockShellContexts();
    announceSave({
      text: "delivered",
      undo: { type: "operations", operationIds: ["op-1"] },
      target: "/manage/review?savedOps=op-1&saved=deliver",
    });
    expect(readSaveNotice()).toBeNull();
    renderShell();
    expect(screen.queryByTestId("save-notice")).toBeNull();
  });

  it("حفظ من داخل المطابقة: بلا رسالة", () => {
    mockShellContexts();
    announceSave({ text: "saved", silent: true });
    expect(readSaveNotice()).toBeNull();
    renderShell();
    expect(screen.queryByTestId("save-notice")).toBeNull();
  });
});
