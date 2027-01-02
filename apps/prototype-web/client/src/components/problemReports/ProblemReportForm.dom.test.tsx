/** @vitest-environment jsdom */
/**
 * أمر «أبلغ عن مشكلة» (30/12/2026) — ب2: نموذج البلاغ المشترك.
 *
 *  - النجاح: «وصل بلاغك. شكراً.» مع تفريغ النص.
 *  - الفشل: رسالة الخادم والنص يبقى؛ الانقطاع: رسالة الانقطاع والنص يبقى.
 *  - ضغطتان ترسلان بلاغاً واحداً (حارس الإرسال والمعرّف الثابت).
 *  - العدّاد يظهر قرب الحد (450/500)؛ حارس beforeunload عند نص غير مرسل.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network";
import { appIdentity } from "@/application/identity/buildIdentity";
import { ProblemReportForm } from "@/components/problemReports/ProblemReportForm";

const submitMock = vi.hoisted(() => vi.fn());

vi.mock("@/application/diagnostics", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/diagnostics")>();
  return { ...actual, submitProblemReport: submitMock };
});

beforeEach(() => {
  vi.clearAllMocks();
  submitMock.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

async function typeText(value: string): Promise<void> {
  fireEvent.change(screen.getByTestId("problem-report-text"), { target: { value } });
}

describe("ب2: نموذج «أبلغ عن مشكلة»", () => {
  /* ف38 (أمر «أقسام خارج نماذج المال» 2/1/2027): رقم البلاغ من الخادم يُقال
   * للمرسل، وقبل ترحيل 0062 (reportNo null) يُقال «وصل بلاغك» بلا رقم. */
  it("النجاح: يرسل الحقول الأربعة ويظهر «وصل بلاغك، ورقمه 12.» ويفريغ النص", async () => {
    submitMock.mockResolvedValue({ ok: true, reportNo: 12 });
    render(<ProblemReportForm screen="/market" />);
    await typeText("  زر الحفظ لا يعمل  ");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
    expect(screen.getByTestId("problem-report-success").textContent).toBe("وصل بلاغك، ورقمه 12.");
    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(submitMock).toHaveBeenCalledWith({
      id: expect.any(String),
      text: "زر الحفظ لا يعمل",
      screen: "/market",
      appVersion: appIdentity,
    });
    expect((screen.getByTestId("problem-report-text") as HTMLTextAreaElement).value).toBe("");
  });

  it("قبل ترحيل 0062: الرد بلا رقم فيظهر «وصل بلاغك. شكراً.» بلا رقم مخترع", async () => {
    render(<ProblemReportForm screen="/market" />);
    await typeText("زر الحفظ لا يعمل");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
    expect(screen.getByTestId("problem-report-success").textContent).toBe("وصل بلاغك. شكراً.");
  });

  it("الفشل: رسالة الخادم تظهر والنص يبقى — والإرسال الثاني يعيد المعرّف نفسه", async () => {
    submitMock.mockRejectedValueOnce(
      new ApiError(503, {
        code: "problem_reports_unavailable",
        message: "تعذّر إرسال البلاغ الآن — لم تُطبّق ترقية قاعدة البيانات بعد.",
      }),
    );
    render(<ProblemReportForm screen="/settings" />);
    await typeText("الشاشة لا تفتح");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-error")).toBeTruthy();
    expect(screen.getByTestId("problem-report-error").textContent).toContain("تعذّر إرسال البلاغ الآن");
    expect((screen.getByTestId("problem-report-text") as HTMLTextAreaElement).value).toBe("الشاشة لا تفتح");
    const firstId = (submitMock.mock.calls[0]![0] as { id: string }).id;
    /* إعادة المحاولة بعد الفشل تعيد المعرّف نفسه — فلا تنشئ بلاغاً ثانياً. */
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(2));
    expect((submitMock.mock.calls[1]![0] as { id: string }).id).toBe(firstId);
  });

  it("الانقطاع: رسالة الانقطاع القائمة والنص يبقى", async () => {
    submitMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<ProblemReportForm screen="/settings" />);
    await typeText("الإنترنت قطع");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-error")).toBeTruthy();
    expect(screen.getByTestId("problem-report-error").textContent).toContain("نصك محفوظ");
    expect((screen.getByTestId("problem-report-text") as HTMLTextAreaElement).value).toBe("الإنترنت قطع");
  });

  it("ضغطتان متتاليتان ترسلان بلاغاً واحداً — والزر يُعطّل أثناء الإرسال", async () => {
    let resolveSend: ((value: { ok: true }) => void) | null = null;
    submitMock.mockReturnValueOnce(
      new Promise<{ ok: true }>(resolve => {
        resolveSend = resolve;
      }),
    );
    render(<ProblemReportForm screen="/market" />);
    await typeText("ضغطتان لا تعنيان بلاغين");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(submitMock).toHaveBeenCalledTimes(1);
    resolveSend!({ ok: true });
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
  });

  it("العدّاد يظهر قرب الحد — 450/500 — وحارس beforeunload عند نص غير مرسل", async () => {
    render(<ProblemReportForm screen="/market" />);
    expect(screen.queryByTestId("problem-report-counter")).toBeNull();
    await typeText("أ".repeat(450));
    expect(screen.getByTestId("problem-report-counter").textContent).toBe("450/500");
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    /* بعد النجاح يزول الحارس — النص أُفرغ. */
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-success")).toBeTruthy();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });

  it("النص القصير: رسالة صادقة ولا إرسال", async () => {
    render(<ProblemReportForm screen="/market" />);
    await typeText("قصير");
    fireEvent.click(screen.getByTestId("problem-report-submit"));
    expect(await screen.findByTestId("problem-report-error")).toBeTruthy();
    expect(screen.getByTestId("problem-report-error").textContent).toContain("5 أحرف");
    expect(submitMock).not.toHaveBeenCalled();
  });
});
