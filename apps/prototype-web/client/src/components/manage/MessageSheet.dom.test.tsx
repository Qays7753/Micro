/** @vitest-environment jsdom */

/*
 * أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 — و1: ورقة الرسالة
 * المشتركة، اختبار DOM لكل سطر في الأمر: حقل النص القابل للتعديل لهذه
 * المرة، «افتح واتساب» رابط wa.me حقيقي بنص الحقل وقت الضغط وترميز يصل
 * كما هو بعد فكه (سطر جديد و& و# وعربي)، «مشاركة أخرى» حيث يدعمها الجهاز
 * وإلغاؤه ليس خطأ ولا ينسخ، «انسخ النص» وحالته role=status وفشله الصادق،
 * الأزرار الثلاثة معطّلة للنص الفارغ، إخفاء المبالغ (إشعار و«اعرض
 * الرسالة» ولا «•••» يُرسل)، والتركيز يدخل الورقة وEscape يغلقها ويعود
 * التركيز إلى الزر الذي فتحها، ومساحة اللمس من صنف الزر القائم (48px).
 */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageSheet } from "@/components/manage/MessageSheet";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { setAmountsHidden, visibleMoneyText } from "@/lib/moneyVisibility";

function Harness({ initialText = "مرحباً، تذكير بالمبلغ الباقي: 30.000 د" }: { initialText?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        open-sheet
      </button>
      {open ? (
        <MessageSheet title="تذكير بالدين" initialText={initialText} onClose={() => setOpen(false)} />
      ) : null}
    </div>
  );
}

function textParamOf(anchor: HTMLElement): string {
  const href = anchor.getAttribute("href") ?? "";
  const query = href.slice(href.indexOf("?") + 1);
  return new URLSearchParams(query).get("text") ?? "";
}

const writeText = vi.fn();
const share = vi.fn();

beforeEach(() => {
  writeText.mockReset();
  share.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
  setAmountsHidden(false);
});

afterEach(() => {
  cleanup();
  setAmountsHidden(false);
});

function openSheet(initialText?: string): HTMLElement {
  render(<Harness initialText={initialText} />);
  fireEvent.click(screen.getByText("open-sheet"));
  return screen.getByTestId("manage-message-sheet");
}

describe("و1 — ورقة الرسالة المشتركة: الحقل و«افتح واتساب»", () => {
  it("حقل النص: قابل للتعديل بتسمية للقارئ الصوتي، والتعديل لهذه المرة فقط (إغلاق الورقة يلغيه)", () => {
    openSheet();
    const field = screen.getByRole("textbox", { name: MANAGE_STRINGS_AR["w.message_text"] });
    expect((field as HTMLTextAreaElement).value).toBe("مرحباً، تذكير بالمبلغ الباقي: 30.000 د");
    fireEvent.change(field, { target: { value: "نص عدّله المستخدم" } });
    expect((field as HTMLTextAreaElement).value).toBe("نص عدّله المستخدم");
  });

  it("التعديل لهذه المرة فقط: إعادة الفتح تبدأ من النص الأولي لا من التعديل", () => {
    const view = render(<Harness />);
    fireEvent.click(screen.getByText("open-sheet"));
    fireEvent.change(screen.getByTestId("manage-message-text"), { target: { value: "تعديل" } });
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.close"] }));
    fireEvent.click(screen.getByText("open-sheet"));
    expect((screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value).toBe(
      "مرحباً، تذكير بالمبلغ الباقي: 30.000 د",
    );
    expect(view.container.textContent).not.toContain("تعديل");
  });

  it("«افتح واتساب»: رابط حقيقي إلى wa.me بنص الحقل وقت الضغط، target=_blank وrel=noopener noreferrer، ومساحة لمس صنف الزر القائم", () => {
    openSheet();
    fireEvent.change(screen.getByTestId("manage-message-text"), { target: { value: "النص بعد التعديل" } });
    const link = screen.getByTestId("manage-message-whatsapp");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")?.startsWith("https://wa.me/?text=")).toBe(true);
    expect(textParamOf(link)).toBe("النص بعد التعديل");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.className).toContain("micro-prim-button");
  });

  it("نص فيه سطر جديد و& و# وعربي يصل كما هو بعد فك الترميز", () => {
    const text = "ملخص طلبك من مطبخ أم ليث\nسطر & آخر #1 — شكراً";
    openSheet(text);
    expect(decodeURIComponent(textParamOf(screen.getByTestId("manage-message-whatsapp")))).toBe(text);
    expect(decodeURIComponent(textParamOf(screen.getByTestId("manage-message-whatsapp")))).not.toContain(
      "•••",
    );
  });
});

describe("و1 — «مشاركة أخرى» و«انسخ النص»", () => {
  it("«مشاركة أخرى»: لا يظهر إن لم يدعمه الجهاز", () => {
    openSheet();
    expect(screen.queryByTestId("manage-message-share")).toBeNull();
  });

  it("«مشاركة أخرى»: navigator.share بنص الحقل، والإلغاء (AbortError) ليس خطأ ولا ينسخ شيئاً", async () => {
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    share.mockRejectedValueOnce(new DOMException("cancelled", "AbortError"));
    openSheet();
    fireEvent.click(screen.getByTestId("manage-message-share"));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith({ text: "مرحباً، تذكير بالمبلغ الباقي: 30.000 د" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("«انسخ النص»: بعد النجاح «تم النسخ» بـrole=status", async () => {
    writeText.mockResolvedValueOnce(undefined);
    openSheet();
    fireEvent.click(screen.getByTestId("manage-message-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("مرحباً، تذكير بالمبلغ الباقي: 30.000 د"));
    expect(screen.getByRole("status").textContent).toBe(MANAGE_STRINGS_AR["w.copied"]);
  });

  it("«انسخ النص»: عند الفشل رسالة صادقة والنص يبقى ليُنسخ يدوياً", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"));
    openSheet();
    fireEvent.click(screen.getByTestId("manage-message-copy"));
    expect((await screen.findByRole("alert")).textContent).toBe(MANAGE_STRINGS_AR["w.copy_failed"]);
    expect((screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value).toBe(
      "مرحباً، تذكير بالمبلغ الباقي: 30.000 د",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("و1 — النص الفارغ وإخفاء المبالغ والتركيز", () => {
  it("نص فارغ أو مسافات: الأزرار الثلاثة معطّلة", () => {
    openSheet("   ");
    expect((screen.getByTestId("manage-message-copy") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("manage-message-whatsapp").getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("manage-message-whatsapp").getAttribute("href")).toBeNull();
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    cleanup();
    openSheet("");
    expect((screen.getByTestId("manage-message-share") as HTMLButtonElement).disabled).toBe(true);
  });

  it("المبالغ مخفية: لا يظهر النص بل الإشعار و«اعرض الرسالة»، ولا «•••» ولا تغيير للتفضيل؛ وبعد الإظهار يظهر النص كما هو", () => {
    setAmountsHidden(true);
    openSheet();
    expect(screen.queryByTestId("manage-message-text")).toBeNull();
    expect(screen.getByTestId("manage-message-hidden-notice").textContent).toBe(
      MANAGE_STRINGS_AR["w.amounts_hidden_notice"],
    );
    expect(screen.getByTestId("manage-message-sheet").textContent).not.toContain("30.000");
    expect(screen.getByTestId("manage-message-sheet").textContent).not.toContain("•••");
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["w.show_message"] }));
    expect((screen.getByTestId("manage-message-text") as HTMLTextAreaElement).value).toBe(
      "مرحباً، تذكير بالمبلغ الباقي: 30.000 د",
    );
    /* تفضيل الإخفاء لم يتغير. */
    expect(visibleMoneyText("1.000 د")).toBe("•••");
  });

  it("الورقة: التركيز يدخلها، وEscape يغلقها ويعود التركيز إلى الزر الذي فتحها", () => {
    render(<Harness />);
    const opener = screen.getByText("open-sheet");
    /* في المتصفح ضغط الزر يركّزه قبل أن تفتح الورقة — fireEvent لا يحرّك
     * التركيز في jsdom، فيُحاكى ذلك هنا. */
    opener.focus();
    fireEvent.click(opener);
    const sheet = screen.getByTestId("manage-message-sheet");
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(sheet);
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByTestId("manage-message-sheet")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
