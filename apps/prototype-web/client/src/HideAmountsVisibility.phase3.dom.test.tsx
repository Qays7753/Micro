/** @vitest-environment jsdom */

/**
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): إخفاء
 * المبالغ — اختبار طبقة الواجهة (جذر client — نمط R2.renderSmoke):
 *
 *  1. المزوّد: القراءة قبل أول رسم فلا ومضة مبلغ عند الفتح، والتبديل
 *     فوري بلا إعادة تحميل، والتفضيل يبقى على الجهاز (fake-indexeddb).
 *  2. مؤشرا المال في المكوّنات: paidOfText (OrderRow) ومال التوصيل
 *     (deliveryMoneyText بيت Money) — كلاهما يخفى بالعَلم الواحد.
 */
import "fake-indexeddb/auto";
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setAmountsHidden, visibleMoneyText } from "@/lib/moneyVisibility";
import { MoneyVisibilityProvider, useMoneyVisibility } from "@/contexts/MoneyVisibilityContext";
import { PrototypeServicesProvider } from "@/app/PrototypeServicesContext";
import { createBrowserLocalStore } from "@/storage/local/createBrowserLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { paidOfText } from "@/components/manage/OrderRow";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";

/* jsdom يفتقر إلى matchMedia (يستعمله ThemeContext ومطابقة تقليل الحركة). */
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
        dispatchEvent: () => false,
      }),
    });
  }
});

/* سباق كامن أصلحه أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (PR #500):
 * PrototypeServicesProvider يطلق عند تركيبه ثلاثة استيرادات كسولة لا تُنتظر
 * (security وlocalTransferService وplanningCalculationLifecycle — بروتوكول
 * الميزانية)؛ وكان الملف ينتهي قبل اكتمالها في رُفضت بعد تفكيك البيئة
 * (EnvironmentTeardownError كرفض غير معالج يُسقط التشغيل) — ظهر بتوزيع
 * الشرائح الجديد في CI مرتين متتاليتين. ننتظر اكتمال الاستيرادات نفسها بعد
 * كل اختبار فتكتمل قبل التفكيك حتماً؛ التوكيدات كما هي حرفياً لم تُمس. */
afterEach(async () => {
  cleanup();
  setAmountsHidden(false);
  await Promise.all([
    import("@/application/security"),
    import("@/application/transfers/localTransferService"),
    import("@/application/estimates/planningCalculationLifecycle"),
  ]);
});

describe("د6 — المزوّد: لا ومضة عند الفتح، والتفضيل يبقى", () => {
  it("القراءة قبل أول رسم فلا يُرى المبلغ لحظة، والقيمة محفوظة على الجهاز", async () => {
    const store = createBrowserLocalStore();
    const preferences = new PreferenceService(store);
    const saved = await preferences.saveAmountsHidden(true);
    expect(saved.ok).toBe(true);

    const seen: string[] = [];
    function Probe() {
      const value = visibleMoneyText("25.000 د");
      seen.push(value);
      return <p data-testid="probe">{value}</p>;
    }
    const { unmount } = render(
      <PrototypeServicesProvider>
        <MoneyVisibilityProvider>
          <Probe />
        </MoneyVisibilityProvider>
      </PrototypeServicesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("•••"));
    /* لا ومضة: كل قيمة رُسمت قط كانت مخفية. */
    expect(seen).not.toContain("25.000 د");
    unmount();

    /* التفضيل يبقى: قراءة جديدة من مخزن مستقل تراه. */
    const reread = await new PreferenceService(createBrowserLocalStore()).readAmountsHidden();
    expect(reread.ok && reread.hidden).toBe(true);
  });
});

describe("د6 — التبديل فوري بلا إعادة تحميل", () => {
  it("المفتاح يقلب العرض حالاً ويحفظ الجديد", async () => {
    const store = createBrowserLocalStore();
    await new PreferenceService(store).saveAmountsHidden(false);
    const probeValues: string[] = [];
    function ProbeWithToggle() {
      const { hidden, toggleAmountsHidden } = useMoneyVisibility();
      const value = visibleMoneyText("25.000 د");
      probeValues.push(value);
      return (
        <div>
          <p data-testid="probe2">{value}</p>
          <button type="button" data-testid="toggle" onClick={toggleAmountsHidden}>
            تبديل
          </button>
          <span>{hidden ? "مخفي" : "ظاهر"}</span>
        </div>
      );
    }
    render(
      <PrototypeServicesProvider>
        <MoneyVisibilityProvider>
          <ProbeWithToggle />
        </MoneyVisibilityProvider>
      </PrototypeServicesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("probe2").textContent).toBe("25.000 د"));
    await userEvent.click(screen.getByTestId("toggle"));
    /* فوراً بلا إعادة تحميل: نفس الشجرة تبدلت حالاً. */
    await waitFor(() => expect(screen.getByTestId("probe2").textContent).toBe("•••"));
    expect(probeValues).toContain("25.000 د");
    expect(probeValues).toContain("•••");
    const reread = await new PreferenceService(createBrowserLocalStore()).readAmountsHidden();
    expect(reread.ok && reread.hidden).toBe(true);
  });
});

describe("د6 — مؤشرا المال في المكوّنات", () => {
  it("paidOfText (مؤشر الطلب) يخفى في الصيغتين", () => {
    setAmountsHidden(true);
    const masked = paidOfText(
      {
        paidTextReport: "5.000 د",
        ofTextReport: "25.000 د",
        paidTextDashboard: "5.000 د",
        ofTextDashboard: "25.000 د",
      },
      "report",
    );
    expect(masked).toBe(MANAGE_STRINGS_AR["l.paid_of"]!.replace("{X}", "•••").replace("{Y}", "•••"));
    expect(masked).not.toContain("5.000");
  });

  it("مال التوصيل يخفى من بيته الواحد (deliveryMoneyText)", () => {
    setAmountsHidden(true);
    expect(deliveryMoneyText("3500", "detailed")).toBe("•••");
    expect(deliveryMoneyText("3500", "compact")).toBe("•••");
    setAmountsHidden(false);
    expect(deliveryMoneyText("3500", "detailed")).toBe("3.500 د");
    expect(deliveryMoneyText("3500", "compact")).toBe("3.5 د");
  });
});
