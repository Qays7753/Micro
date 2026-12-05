/** @vitest-environment jsdom */
/**
 * ديليفري v2 — DriverCard (خطة 2ب، المواصفة §2.1.1): الصورة والاسم
 * والمركبة والسمعة، والسائق الجديد شارة، وisSelf «أنت»، وزر المفضلين
 * بaria-pressed ولا يفتح الملف، وpreview بلا ضغط ولا مفضلين، والسمعة
 * رقم واحد بالعدد (ليس RatingStars).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DriverCard, driverReputationText } from "@/components/delivery/DriverCard";

afterEach(() => cleanup());

describe("ديليفري v2 — DriverCard", () => {
  it("الاسم والسمعة والمركبة والمنطقة: «4.8» مع العدد في سطر واحد", () => {
    render(
      <DriverCard
        name="أحمد"
        rating={{ value: 4.8, count: 23 }}
        meta="بكب · ماركا، عمّان"
        onPress={() => {}}
      />,
    );
    expect(screen.getByText("أحمد")).toBeTruthy();
    expect(screen.getByTestId("driver-reputation").textContent).toContain("★ 4.8 (23)");
    expect(screen.getByText("بكب · ماركا، عمّان")).toBeTruthy();
    expect(screen.queryByTestId("driver-new")).toBeNull();
    expect(driverReputationText({ value: 4.8, count: 23 })).toBe("4.8");
  });

  it("السائق الجديد: شارة «سائق جديد» بدل السمعة", () => {
    render(<DriverCard name="سليم" rating={{ isNew: true }} meta="بكب · عمّان" onPress={() => {}} />);
    expect(screen.getByTestId("driver-new").textContent).toBe("سائق جديد");
    expect(screen.queryByTestId("driver-reputation")).toBeNull();
    expect(driverReputationText({ isNew: true })).toBeNull();
  });

  it("زر المفضلين: aria-pressed ولا يطلق ضغط البطاقة", () => {
    const onToggle = vi.fn();
    const onPress = vi.fn();
    render(
      <DriverCard
        name="أحمد"
        rating={{ value: 4.8, count: 23 }}
        meta="بكب"
        favorite={{ isFavorite: false, onToggle }}
        onPress={onPress}
      />,
    );
    const favorite = screen.getByTestId("driver-favorite");
    expect(favorite.getAttribute("aria-pressed")).toBe("false");
    expect(favorite.getAttribute("aria-label")).toBe("أضف إلى المفضلين، أحمد");
    fireEvent.click(favorite);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("isSelf: «أنت» مكان زر المفضلين", () => {
    render(
      <DriverCard
        name="أحمد"
        rating={{ value: 4.8, count: 23 }}
        meta="بكب"
        isSelf
        favorite={{ isFavorite: false, onToggle: () => {} }}
        onPress={() => {}}
      />,
    );
    expect(screen.getByTestId("driver-self").textContent).toBe("أنت");
    expect(screen.queryByTestId("driver-favorite")).toBeNull();
  });

  it("preview (D-02.1): بلا ضغط ولا مفضلين ولا تعطيل", () => {
    render(<DriverCard name="أحمد" meta="بكب" preview rating={{ isNew: true }} />);
    expect(screen.getByTestId("driver-card").dataset.preview).toBe("true");
    expect(screen.queryByTestId("driver-press")).toBeNull();
    expect(screen.queryByTestId("driver-favorite")).toBeNull();
  });

  it("الضغط يفتح الملف وقراءة الشاشة تحمل التقييم بالعدد", () => {
    const onPress = vi.fn();
    render(
      <DriverCard name="أحمد" rating={{ value: 4.8, count: 23 }} meta="بكب · ماركا" onPress={onPress} />,
    );
    const press = screen.getByTestId("driver-press");
    expect(press.getAttribute("aria-label")).toBe("أحمد، تقييم 4.8 من 23، بكب · ماركا");
    fireEvent.click(press);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("بلا صورة: البديل النصي الصادق (لا انهيار)", () => {
    render(<DriverCard name="أحمد" meta="بكب" onPress={() => {}} rating={{ isNew: true }} />);
    expect(screen.getByTestId("driver-photo").textContent).toBeTruthy();
  });
});
