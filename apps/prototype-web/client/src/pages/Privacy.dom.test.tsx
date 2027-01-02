/** @vitest-environment jsdom */
/*
 * صفحة الخصوصية (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2): مسار
 * عام بلا بوابة وبلا شبكة — تُرسم لكل زائر كاملًا: العنوان وإيميل التواصل
 * (بأمر المالك: qays.khalid.1992@gmail.com) والأقسام التسعة — بما فيها بند
 * أعطال الشاشات الحرفي (ح3 — أمر pre-trial-hardening 28/12/2026) — وتاريخ
 * آخر تحديث؛ ولا نداء شبكة واحدًا يصدر عنها.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Privacy from "@/pages/Privacy";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe("Privacy — صفحة الخصوصية مسار عام", () => {
  it("تُرسم بلا شبة: العنوان والأقسام وإيميل التواصل وتاريخ التحديث", () => {
    render(<Privacy />);
    expect(screen.getByRole("heading", { level: 1, name: "سياسة الخصوصية" })).toBeTruthy();
    for (const section of [
      "الدخول بحساب Google",
      "الجلسة",
      "بياناتك داخل التطبيق",
      "الصور",
      "الأدوات المحلية على جهازك",
      "أعطال الشاشات",
      "ما لا نفعله ببياناتك",
      "حذف بياناتك",
      "التواصل",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: section })).toBeTruthy();
    }
    /* ح3: البند الجديد حرفياً كما في نص الأمر. */
    expect(
      screen.getByText(
        "إذا تعطلت شاشة، يصلنا نوع العطل واسم الشاشة ونسخة التطبيق. لا يصلنا اسمك ولا مبالغك ولا ما كتبته.",
      ),
    ).toBeTruthy();
    /* أمر «أبلغ عن مشكلة» (30/12/2026): أُضيفت جملة ما يُحفظ من البلاغ ومتى
     * يُحذف، فتقدّم تاريخ آخر تحديث إلى 30 ديسمبر 2026؛ ثم ش4 (31/12/2026 —
     * تنبيه حساب Google في قسم الدخول) فتقدّم إلى 31 ديسمبر 2026؛ ثم مركز
     * التحكم (2/1/2027 — جملة حذف الحساب) فتقدّم إلى 2 يناير 2027. */
    expect(screen.getByText("آخر تحديث: 2 يناير 2027.")).toBeTruthy();
    /* مركز التحكم (البند 8): جملة حذف الحساب حرفياً كما في الأمر، ولا جملة
     * «تواصل معنا لحذف بياناتك» بعد الآن. */
    expect(
      screen.getByText(
        /استخدم خيار حذف الحساب في صفحة حسابك\. وإن كان حسابك موقوفاً، فاطلب الحذف عبر البريد الإلكتروني أدناه\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/تواصل معنا عبر البريد الإلكتروني أدناه وسنحذفها/)).toBeNull();
    /* إيميل التواصل بأمر المالك — رابط بريد باتجاه LTR. */
    const mail = screen.getByRole("link", { name: "qays.khalid.1992@gmail.com" });
    expect(mail.getAttribute("href")).toBe("mailto:qays.khalid.1992@gmail.com");
    expect(mail.getAttribute("dir")).toBe("ltr");
    /* لا نداء شبكة: صفحة ثابتة بحتة. */
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ح8 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): قسم «المساعد الذكي» بفقرته حرفياً من الأمر، وبقية الأقسام كما هي", () => {
    /* الفقرة الحرفية من الأمر: السطر الذي يبدأ بـ«>» في قسم ح8. */
    /* jsdom لا يعطي import.meta.url بمخطط ملف، فالمسار من مجلد تشغيل الاختبار (apps/prototype-web). */
    const order = readFileSync(
      resolve(process.cwd(), "../../docs/system/orders/ask-screen-2026-12-31.md"),
      "utf8",
    );
    const paragraph = order
      .split("\n")
      .find(line => line.startsWith("> لا يعمل المساعد الذكي"))
      ?.slice(2);
    expect(paragraph).toBeTruthy();
    render(<Privacy />);
    const heading = screen.getByRole("heading", { level: 2, name: "المساعد الذكي" });
    const section = heading.closest("div") as HTMLElement;
    expect(within(section).getByText(paragraph!)).toBeTruthy();
    /* بقية الأقسام وتاريخ التحديث بلا تغيير. */
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(10);
    expect(screen.getByText("آخر تحديث: 2 يناير 2027.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
