/** @vitest-environment jsdom */
/**
 * ص13 (أمر 29/12/2026): رجوع المتصفح في مراجعة الإعلان — فتح التفاصيل
 * يضيف خطوة إلى سجل المتصفح، ورجوع المتصفح يعيد القائمة وتبويبها داخل
 * الإدارة (كان يخرج إلى about:blank)، وزر «رجوع إلى القائمة» لا يترك
 * خطوة زائدة (يستهلك الأثر المدفوع بنمط أوراق السوق).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AdminQueueLayout } from "./AdminQueueLayout";

function renderQueue() {
  return render(
    <AdminQueueLayout
      testIdPrefix="q"
      onDecisionMade={() => undefined}
      details={id => <p data-testid="q-details-body">تفاصيل {id}</p>}
      list={({ open }) => (
        <button type="button" data-testid="q-row" onClick={() => open("lst_1")}>
          عنصر
        </button>
      )}
    />,
  );
}

beforeEach(() => {
  /* وضع الهاتف (أقل من 1024): زر «رجوع إلى القائمة» ظاهر. */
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
        dispatchEvent: () => false,
      }),
    });
  }
  window.history.replaceState({}, "", "/admin/market");
});

afterEach(() => {
  cleanup();
});

describe("ص13 — سجل المتصفح في حاوية قائمة الإدارة", () => {
  it("فتح التفاصيل يدفع خطوة سجل بأثر مميز، ورجوع المتصفح يغلق التفاصيل ويعيد القائمة", async () => {
    const before = window.history.length;
    renderQueue();
    expect(screen.queryByTestId("q-details-body")).toBeNull();
    fireEvent.click(screen.getByTestId("q-row"));
    expect(screen.getByTestId("q-details-body")).toBeTruthy();
    /* فتح التفاصيل أضاف خطوة إلى سجل المتصفح بأثر مميز. */
    expect(window.history.length).toBe(before + 1);
    expect(window.history.state?.adminQueueDetails).toBe(true);
    /* رجوع المتصفح الحقيقي: التفاصيل تُغلق والقائمة باقية — داخل الإدارة
     * لا about:blank، والرجوع الثاني يذهب إلى ما قبل القائمة طبيعياً. */
    await act(async () => {
      window.history.back();
    });
    await waitFor(() => expect(screen.queryByTestId("q-details-body")).toBeNull());
    expect(screen.getByTestId("q-row")).toBeTruthy();
    /* التفاصيل مغلقة والقائمة معروضة — داخل الإدارة. */
    expect(screen.getByTestId("q-layout").getAttribute("data-selected")).toBe("false");
    expect(window.history.state?.adminQueueDetails ?? null).toBeNull();
  });

  it("زر «رجوع إلى القائمة» لا يترك خطوة زائدة — يستهلك الأثر المدفوع", async () => {
    renderQueue();
    fireEvent.click(screen.getByTestId("q-row"));
    expect(screen.getByTestId("q-details-body")).toBeTruthy();
    /* الأثر المدفوع على قمة السجل بعد الفتح. */
    expect(window.history.state?.adminQueueDetails).toBe(true);
    fireEvent.click(screen.getByTestId("q-back"));
    expect(screen.queryByTestId("q-details-body")).toBeNull();
    /* الأثر المدفوع يُستهلك: لا رجوع ميت بعد الإغلاق البرمجي. */
    await waitFor(() => expect(window.history.state?.adminQueueDetails ?? null).toBeNull());
    expect(screen.getByTestId("q-layout").getAttribute("data-selected")).toBe("false");
  });
});
