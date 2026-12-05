/** @vitest-environment jsdom */
/**
 * ديليفري v2 — ContactBar (خطة 2ب، المواصفة §2.2.11): زرّا «اتصل»
 * و«واتساب» مع الرقم — رابط wa.me بصيغة 962… والرسالة مرمّزة في ?text=،
 * واتصال tel:، و«انسخ الرقم» لبديل الجهاز الذي لا يتصل، وshowNumber=false
 * يخفي سطر الرقم (حلوله مكان الزر الرئيسي)، و«ذكّره عبر واتساب» حالة
 * خاصة من الزر نفسه.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactBar, phoneDisplay, telLink, whatsappLink } from "@/components/delivery/ContactBar";

afterEach(() => cleanup());

describe("ديليفري v2 — ContactBar (اتصال وواتساب)", () => {
  it("روابط الاتصال وواتساب بالصيغة المعتمدة حرفياً", () => {
    expect(telLink("962790123456")).toBe("tel:+962790123456");
    expect(whatsappLink("962790123456", null)).toBe("https://wa.me/962790123456");
    expect(whatsappLink("962790123456", "مرحباً من مايكرو 123")).toBe(
      "https://wa.me/962790123456?text=" + encodeURIComponent("مرحباً من مايكرو 123"),
    );
    expect(phoneDisplay("962790123456")).toBe("+962790123456");
  });

  it("الرقم ظاهر مع «انسخ الرقم»، وزرّا الاتصال وواتساب برسالة جاهزة مرمّزة", () => {
    render(<ContactBar phone="962790123456" whatsappMessage="الحجز 20931 — مايكرو" />);
    expect(screen.getByTestId("contact-number").textContent).toContain("+962790123456");
    const call = screen.getByTestId("contact-call");
    expect(call.getAttribute("href")).toBe("tel:+962790123456");
    expect(call.textContent).toBe("اتصل");
    const whatsapp = screen.getByTestId("contact-whatsapp");
    expect(whatsapp.getAttribute("href")).toBe(
      "https://wa.me/962790123456?text=" + encodeURIComponent("الحجز 20931 — مايكرو"),
    );
    expect(whatsapp.getAttribute("target")).toBe("_blank");
    expect(whatsapp.getAttribute("rel")).toContain("noopener");
    expect(screen.getByTestId("contact-copy").textContent).toBe("انسخ الرقم");
  });

  it("النسخ يكتب الرقم الدولي ويعلن النسخ", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ContactBar phone="962790123456" />);
    fireEvent.click(screen.getByTestId("contact-copy"));
    expect(writeText).toHaveBeenCalledWith("+962790123456");
    expect(await screen.findByText("نُسخ الرقم")).toBeTruthy();
  });

  it("showNumber=false يخفي سطر الرقم ويبقي الزرين (مكان الزر الرئيسي)", () => {
    render(<ContactBar phone="962790123456" showNumber={false} whatsappMessage="تذكير" />);
    expect(screen.queryByTestId("contact-number")).toBeNull();
    expect(screen.getByTestId("contact-call")).toBeTruthy();
    expect(screen.getByTestId("contact-whatsapp").getAttribute("href")).toContain("text=");
  });

  it("channels=«call» فقط: بلا واتساب (نمط «اسأل عن» والإدارة)", () => {
    render(<ContactBar phone="962790123456" channels="call" />);
    expect(screen.getByTestId("contact-call")).toBeTruthy();
    expect(screen.queryByTestId("contact-whatsapp")).toBeNull();
  });

  it("«ذكّره عبر واتساب»: التسمية الخاصة مع رسالة التذكير في الرابط", () => {
    render(
      <ContactBar
        phone="962790123456"
        showNumber={false}
        remindLabel="ذكّره عبر واتساب"
        whatsappMessage="تذكير بالحجز 20931"
      />,
    );
    const whatsapp = screen.getByTestId("contact-whatsapp");
    expect(whatsapp.textContent).toBe("ذكّره عبر واتساب");
    expect(whatsapp.getAttribute("href")).toBe(
      "https://wa.me/962790123456?text=" + encodeURIComponent("تذكير بالحجز 20931"),
    );
  });
});
