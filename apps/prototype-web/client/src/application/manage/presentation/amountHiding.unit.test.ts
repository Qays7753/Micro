/**
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): اختبار
 * وحدة طبقة إخفاء المبالغ — العَلم والدالة الواحدة (lib/moneyVisibility)
 * ونقاط العرض المشتركة التي تمرّ بها كل نصوص المال: fill (معامِلات المال
 * وحدها) وjodDashboardAmount وfigureText — وحقول الإدخال (jodInputText)
 * لا تتأثر إطلاقاً. مؤشرا الطلب والتوصيل (مكوّنان) يُفحصان في اختبار
 * الطبقة العليا HideAmountsVisibility.phase3.dom.test.tsx (حدود STR-005).
 */
import { afterEach, describe, expect, it } from "vitest";
import { HIDDEN_AMOUNT_DISPLAY, setAmountsHidden, visibleMoneyText } from "@/lib/moneyVisibility";
import { fill, figureText, jodDashboardAmount, jodInputText } from "@/application/manage/presentation";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";

afterEach(() => {
  setAmountsHidden(false);
});

describe("د6 — الدالة الواحدة والعَلم", () => {
  it("النص كما ورد عند الإظهار، وشكل الإخفاء الواحد عند التفعيل", () => {
    expect(visibleMoneyText("25.000 د")).toBe("25.000 د");
    setAmountsHidden(true);
    expect(visibleMoneyText("25.000 د")).toBe(HIDDEN_AMOUNT_DISPLAY);
    expect(HIDDEN_AMOUNT_DISPLAY).toBe("•••");
  });
});

describe("د6 — fill: معامِلات المال وحدها تخفى", () => {
  it("amount وX وY تخفى، والعد والأعمار والنسب لا تتأثر", () => {
    setAmountsHidden(true);
    expect(fill("c.profit", { amount: "75.000 د" })).toBe(
      MANAGE_STRINGS_AR["c.profit"]!.replace("{amount}", "•••"),
    );
    expect(fill("l.paid_of", { X: "5.000 د", Y: "25.000 د" })).toBe(
      MANAGE_STRINGS_AR["l.paid_of"]!.replace("{X}", "•••").replace("{Y}", "•••"),
    );
    /* العمر عدد أيام لا مبلغ، ونسبة من-كل-10 ليست مبلغاً (قرار ق6). */
    expect(fill("l.age_days", { n: "5" })).toBe(MANAGE_STRINGS_AR["l.age_days"]!.replace("{n}", "5"));
    expect(fill("c.ratio", { x: "3.4", w: "•••" })).toBe(
      MANAGE_STRINGS_AR["c.ratio"]!.replace("{x}", "3.4").replace("{w}", "•••"),
    );
  });
});

describe("د6 — منسّقات العرض المشتركة", () => {
  it("jodDashboardAmount تخفى وjodInputText (حقول الإدخال) لا تتأثر", () => {
    setAmountsHidden(true);
    expect(jodDashboardAmount(75_000)).toBe("•••");
    /* حقل الإدخال قيمة يكتبها المستخدم — لا إخفاء فيه (قاعدة القبول). */
    expect(jodInputText(75_000)).toBe("75.000");
  });

  it("figureText: المعروف يخفى والمجهول بتسميته الصادقة كما هي", () => {
    setAmountsHidden(true);
    expect(figureText({ fils: 75_000, text: "75.000 د", textDashboard: "75.000 د" })).toBe("•••");
    expect(figureText({ fils: null, labelKey: "l.unknown_balance" })).toBe(
      MANAGE_STRINGS_AR["l.unknown_balance"],
    );
  });
});
