/** @vitest-environment jsdom */
/**
 * ديليفري v2 — BookingRow (خطة 2ب، المواصفة §2.2.12): الاسم والشارة ثم
 * المسار compact ثم caption بأجزاء: الموعد والأجرة Money compact بلا
 * تقريب و«+ عند التسليم» ورقم الحجز مجرداً بلا بادئة، ونقطة «مطلوب منك»،
 * والصف يفتح الحجز بلا تواصل فيه (قاعدة 2.2.11-4).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookingRow } from "@/components/delivery/BookingRow";

afterEach(() => cleanup());

const from = { governorate: "عمّان", area: "ماركا" };
const to = { governorate: "عمّان", area: "الرصيفة" };

describe("ديليفري v2 — BookingRow", () => {
  it("الاسم والشارة والمسار compact والموعد — والضغط يفتح الحجز", () => {
    const onPress = vi.fn();
    render(
      <BookingRow
        partyName="أحمد"
        status="مؤكد"
        from={from}
        to={to}
        when="الجلب 11:30 ص"
        fareMinor="3500"
        bookingNo={20931}
        onPress={onPress}
      />,
    );
    expect(screen.getByText("أحمد")).toBeTruthy();
    expect(screen.getByTestId("booking-row-status").textContent).toBe("مؤكد");
    expect(screen.getByTestId("route-compact").textContent).toBe("ماركا, عمّان ← الرصيفة");
    expect(screen.getByText("الجلب 11:30 ص")).toBeTruthy();
    fireEvent.click(screen.getByTestId("booking-row"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("الأجرة Money compact بلا تقريب: «3.5 د» لا «4 د»، والرقم مجرد بلا بادئة", () => {
    render(
      <BookingRow
        partyName="أحمد"
        status="بانتظار السائق"
        from={from}
        to={to}
        fareMinor="3500"
        bookingNo={20931}
        onPress={() => {}}
      />,
    );
    expect(screen.getByText("3.5 د")).toBeTruthy();
    expect(screen.getByTestId("booking-row-no").textContent).toBe("الحجز 20931");
    expect(screen.getByTestId("booking-row-no").textContent).not.toContain("B-");
  });

  it("«+ عند التسليم 25 د» يفصل عن الأجرة — والغياب صادق", () => {
    render(
      <BookingRow
        partyName="أحمد"
        status="مع السائق"
        from={from}
        to={to}
        fareMinor="2125"
        codMinor="25000"
        onPress={() => {}}
      />,
    );
    expect(screen.getByText("2.125 د")).toBeTruthy();
    expect(screen.getByTestId("booking-row-cod").textContent).toBe("+ عند التسليم 25 د");
    expect(screen.queryByTestId("booking-row-no")).toBeNull();
    expect(screen.queryByText("الحجز 20931")).toBeNull();
  });

  it("نقطة «مطلوب منك» ترفع سمة attention — والغياب false", () => {
    render(
      <BookingRow
        partyName="أحمد"
        status="بانتظار موافقتك"
        from={from}
        to={to}
        attention="وافق على السعر"
        onPress={() => {}}
      />,
    );
    expect(screen.getByTestId("booking-row").dataset.attention).toBe("true");
    expect(screen.getByTestId("booking-row-attention").textContent).toBe("وافق على السعر");
    cleanup();
    render(<BookingRow partyName="أحمد" status="مؤكد" from={from} to={to} onPress={() => {}} />);
    expect(screen.getByTestId("booking-row").dataset.attention).toBe("false");
    expect(screen.queryByTestId("booking-row-attention")).toBeNull();
  });

  it("لا تواصل في الصائمة: بلا أزرار اتصال/واتساب (قاعدة 2.2.11-4)", () => {
    render(<BookingRow partyName="أحمد" status="مؤكد" from={from} to={to} onPress={() => {}} />);
    expect(screen.queryAllByTestId("contact-call").length).toBe(0);
    expect(screen.queryAllByTestId("contact-whatsapp").length).toBe(0);
    expect(screen.queryByTestId("contact-bar")).toBeNull();
  });
});
