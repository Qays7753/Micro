/** @vitest-environment jsdom */
/**
 * ديليفري v2 — المال (خطة 2ب، المواصفة §0.5): «بلا تقريب أبداً» مع
 * اختبار 3.500 و0.750 و2.125 حرفياً كما تطلب الخطة؛ التفصيلي ثلاث
 * منازل دائماً، والمضغوط يقص الأصفار الزائدة فقط.
 */
import { describe, expect, it } from "vitest";
import { deliveryMoneyText, formatDeliveryMinor, Money } from "@/components/delivery/Money";
import { render, screen } from "@testing-library/react";

describe("ديليفري v2 — المال (بلا تقريب أبداً)", () => {
  it("detailed: ثلاث منازل دائماً — 3.500 و0.750 و2.125 حرفياً", () => {
    expect(formatDeliveryMinor("3500", "detailed")).toBe("3.500");
    expect(formatDeliveryMinor("750", "detailed")).toBe("0.750");
    expect(formatDeliveryMinor("2125", "detailed")).toBe("2.125");
    expect(formatDeliveryMinor("4", "detailed")).toBe("0.004");
    expect(formatDeliveryMinor("0", "detailed")).toBe("0.000");
  });

  it("compact: الصحيح بلا كسور والكسور بلا أصفار زائدة — ولا تقريب", () => {
    expect(formatDeliveryMinor("4000", "compact")).toBe("4");
    expect(formatDeliveryMinor("3500", "compact")).toBe("3.5");
    expect(formatDeliveryMinor("750", "compact")).toBe("0.75");
    expect(formatDeliveryMinor("2125", "compact")).toBe("2.125");
    // كسر لا يُقرَّب مهما طال: 0.001 و123.456 يظهران كما هما
    expect(formatDeliveryMinor("1", "compact")).toBe("0.001");
    expect(formatDeliveryMinor("123456", "compact")).toBe("123.456");
  });

  it("المبالغ الكبيرة والصغيرة قيم نصية محضة — لا فقدان دقة إطلاقاً", () => {
    const huge = "9007199254740993"; // يتجاوز Number.MAX_SAFE_INTEGER
    expect(formatDeliveryMinor(huge, "detailed")).toBe("9007199254740.993");
    expect(formatDeliveryMinor(huge, "compact")).toBe("9007199254740.993");
  });

  it("الوحدة «د» بعد الرقم بمسافة والغياب صادق بقيمة الكتالوج", () => {
    expect(deliveryMoneyText("3500", "compact")).toBe("3.5 د");
    expect(deliveryMoneyText("3500", "detailed")).toBe("3.500 د");
    expect(deliveryMoneyText(null, "compact")).toBe("غير محدد");
    expect(deliveryMoneyText(undefined, "detailed")).toBe("غير محدد");
  });

  it("المكوّن يعرض النص المضغوط كما هو — «3.5 د» لا «4 د»", () => {
    render(<Money minor="3500" mode="compact" />);
    expect(screen.getByText("3.5 د")).toBeTruthy();
  });

  it("السالب ومدخلات غير معرفة تُعالج بلا انهيار", () => {
    expect(formatDeliveryMinor(-125, "detailed")).toBe("-0.125");
    expect(formatDeliveryMinor("-125", "compact")).toBe("-0.125");
    expect(formatDeliveryMinor("abc", "detailed")).toBeNull();
    expect(formatDeliveryMinor("", "compact")).toBeNull();
    expect(formatDeliveryMinor("12.5", "compact")).toBeNull(); // كسور في المدخل مرفوضة
    expect(formatDeliveryMinor(1.5, "compact")).toBeNull(); // غير صحيح آمن مرفوض
  });
});
