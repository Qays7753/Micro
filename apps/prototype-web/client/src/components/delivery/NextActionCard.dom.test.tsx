/** @vitest-environment jsdom */
/**
 * ديليفري v2 — NextActionCard (خطة 2ب، المواصفة §2.1.3): الشارة والجملة
 * والشرح، والزر الرئيسي، والثانوي المكدّس (secondary/text)، والتواصل يحل
 * مكان الزر الرئيسي بلا رقم، وسطر المهلة بصيغة الكتالوج، وبلا مطلوب =
 * الجملة فقط (البطاقة لا تختفي)، وكثافة السائق سمة.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextActionCard } from "@/components/delivery/NextActionCard";

afterEach(() => cleanup());

describe("ديليفري v2 — NextActionCard", () => {
  it("الشارة والجملة والشرح مع الزر الرئيسي والثانوي المكدّس والمهلة", () => {
    const primary = vi.fn();
    const secondary = vi.fn();
    render(
      <NextActionCard
        status="بانتظار موافقتك"
        sentence="وافق أحمد بـ 5.5 د."
        explanation="إن رفضت، يُلغى الطلب."
        primary={{ label: "وافق بـ 5.5 د", onAction: primary }}
        secondary={{ kind: "secondary", label: "ارفض", onAction: secondary }}
        deadline="08/12/2026 12:00 م"
      />,
    );
    expect(screen.getByTestId("next-action-status").textContent).toBe("بانتظار موافقتك");
    expect(screen.getByTestId("next-action-sentence").textContent).toBe("وافق أحمد بـ 5.5 د.");
    expect(screen.getByTestId("next-action-explanation").textContent).toBe("إن رفضت، يُلغى الطلب.");
    fireEvent.click(screen.getByTestId("next-action-primary"));
    expect(primary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("next-action-secondary"));
    expect(secondary).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("next-action-secondary").dataset.kind).toBe("secondary");
    expect(screen.getByTestId("next-action-deadline").textContent).toBe(
      "إن لم يرد السائق، ينتهي الطلب 08/12/2026 12:00 م.",
    );
  });

  it("بلا مطلوب من هذا الطرف: الجملة والشرح فقط — البطاقة لا تختفي", () => {
    render(
      <NextActionCard status="مع السائق" sentence="استلم أحمد الغرض 10:30 ص." explanation="يسلّمه اليوم." />,
    );
    expect(screen.getByTestId("next-action-card")).toBeTruthy();
    expect(screen.getByTestId("next-action-sentence").textContent).toBe("استلم أحمد الغرض 10:30 ص.");
    expect(screen.queryByTestId("next-action-primary")).toBeNull();
    expect(screen.queryByTestId("next-action-secondary")).toBeNull();
    expect(screen.queryByTestId("contact-bar")).toBeNull();
  });

  it("التواصل كخطوة رئيسية: يحل مكان الزر بلا سطر الرقم (showNumber=false)", () => {
    render(
      <NextActionCard
        status="بانتظار السائق"
        sentence="طلبك لدى أحمد، ولم يرد بعد."
        contact={{ phone: "962790123456", whatsappMessage: "الحجز 20931" }}
      />,
    );
    expect(screen.queryByTestId("next-action-primary")).toBeNull();
    expect(screen.getByTestId("contact-call")).toBeTruthy();
    expect(screen.getByTestId("contact-whatsapp").getAttribute("href")).toContain("text=");
    expect(screen.queryByTestId("contact-number")).toBeNull();
  });

  it("التواصل تحت الزر الرئيسي (س3 وس5): الزر ثم الرقم ظاهر", () => {
    render(
      <NextActionCard
        status="مؤكد"
        sentence="استلم أحمد الغرض."
        primary={{ label: "وصل الغرض", onAction: () => {} }}
        contact={{ phone: "962790123456" }}
      />,
    );
    expect(screen.getByTestId("next-action-primary").textContent).toBe("وصل الغرض");
    expect(screen.getByTestId("contact-call")).toBeTruthy();
    expect(screen.getByTestId("contact-number").textContent).toContain("+962790123456");
  });

  it("كثافة السائق سمة على البطاقة، وwell كتلة الاقتراح تعرض كما هي", () => {
    render(
      <NextActionCard
        status="مؤكد"
        sentence="استلم أحمد الغرض."
        density="driver"
        well={<p data-testid="well-inner">اقتراح: 6 د</p>}
        primary={{ label: "نعم، استلمت", onAction: () => {} }}
      />,
    );
    expect(screen.getByTestId("next-action-card").dataset.density).toBe("driver");
    expect(screen.getByTestId("well-inner").textContent).toBe("اقتراح: 6 د");
    expect(screen.getByTestId("next-action-card").getAttribute("role")).toBe("region");
    expect(screen.getByTestId("next-action-card").getAttribute("aria-label")).toBe("الخطوة التالية");
  });

  it("الثانوي الرابط (text) يميّز بdata-kind", () => {
    render(
      <NextActionCard
        status="اعتذر"
        sentence="اعتذر أحمد."
        primary={{ label: "أرسل لسائق آخر", onAction: () => {} }}
        secondary={{ kind: "text", label: "احجز الطلب نفسه", onAction: () => {} }}
      />,
    );
    expect(screen.getByTestId("next-action-secondary").dataset.kind).toBe("text");
  });
});
