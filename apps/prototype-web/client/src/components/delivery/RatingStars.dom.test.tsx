/** @vitest-environment jsdom */
/**
 * ديليفري v2 — RatingStars (خطة 2ب، المواصفة §2.1.4): الإدخال خمسة
 * أزرار radiogroup (النجمة 1 في البداية والكلمة تحت مع مكانها المحجوز)،
 * والعرض خمس نجوم + «{القيمة} من 5»، وO-09 يمرر onPressStar.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RatingStars, ratingDisplayText } from "@/components/delivery/RatingStars";

afterEach(() => cleanup());

describe("ديليفري v2 — RatingStars", () => {
  it("الإدخال: خمسة أزرار radiogroup والنجمة الأولى أول زر (البداية/اليمين في RTL)", () => {
    render(<RatingStars mode="input" value={null} />);
    const group = screen.getByTestId("rating-input");
    expect(group.getAttribute("role")).toBe("radiogroup");
    const stars = [1, 2, 3, 4, 5].map(n => screen.getByTestId(`rating-star-${n}`));
    expect(
      screen.getByTestId("rating-star-1").compareDocumentPosition(screen.getByTestId("rating-star-5")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0); // star-5 بعد star-1 في المستند
    for (const star of stars) {
      expect(star.getAttribute("role")).toBe("radio");
      expect(star.getAttribute("aria-checked")).toBe("false");
    }
    // بلا قيمة: مكان الكلمة محجوز فارغ
    expect(screen.getByTestId("rating-input").querySelector(".micro-dl-rating-word")?.textContent).toBe("");
  });

  it("الاختيار: النجوم حتى المختار ممتلئة والكلمة تحتها، والتغيير يصل بالقيمة", () => {
    const onChange = vi.fn();
    const { rerender } = render(<RatingStars mode="input" value={null} onChange={onChange} />);
    fireEvent.click(screen.getByTestId("rating-star-4"));
    expect(onChange).toHaveBeenCalledWith(4);
    rerender(<RatingStars mode="input" value={4} onChange={onChange} />);
    expect(screen.getByTestId("rating-star-4").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("rating-star-1").className).toContain("--filled");
    expect(screen.getByTestId("rating-star-5").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("جيد")).toBeTruthy();
    expect(screen.getByTestId("rating-star-4").getAttribute("aria-label")).toContain("4 من 5");
  });

  it("onPressStar (نمط O-09): الضغط يفتح ورقة التقييم بالمختار ولا يغيّر القيمة داخلياً", () => {
    const onPressStar = vi.fn();
    render(<RatingStars mode="input" value={2} onPressStar={onPressStar} />);
    fireEvent.click(screen.getByTestId("rating-star-5"));
    expect(onPressStar).toHaveBeenCalledWith(5);
  });

  it("العرض: خمس نجوم + «{القيمة} من 5»، والباطل صادق", () => {
    render(<RatingStars mode="display" value={4} />);
    expect(screen.getByTestId("rating-display").getAttribute("aria-label")).toBe("4 من 5");
    expect(screen.getByText("4 من 5")).toBeTruthy();
    expect(screen.getByTestId("rating-display").querySelectorAll(".micro-dl-star").length).toBe(5);
    expect(screen.getByTestId("rating-display").querySelectorAll(".micro-dl-star--filled").length).toBe(4);
    expect(ratingDisplayText(null)).toBe("غير محدد");
  });

  it("قيم خارج النطاق تُعامل بلا قيمة (فاشل مغلق صادق)", () => {
    render(<RatingStars mode="display" value={9} />);
    expect(screen.getByTestId("rating-display").getAttribute("aria-label")).toBe("غير محدد");
    expect(screen.getByTestId("rating-display").querySelectorAll(".micro-dl-star--filled").length).toBe(0);
  });
});
