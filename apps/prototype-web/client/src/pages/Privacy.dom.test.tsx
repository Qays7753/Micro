/** @vitest-environment jsdom */
/*
 * صفحة الخصوصية (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2): مسار
 * عام بلا بوابة وبلا شبكة — تُرسم لكل زائر كاملًا: العنوان وإيميل التواصل
 * (بأمر المالك: qays.khalid.1992@gmail.com) والأقسام التسعة — بما فيها بند
 * أعطال الشاشات الحرفي (ح3 — أمر pre-trial-hardening 28/12/2026) — وتاريخ
 * آخر تحديث؛ ولا نداء شبكة واحدًا يصدر عنها.
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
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
     * تنبيه حساب Google في قسم الدخول) فتقدّم إلى 31 ديسمبر 2026. */
    expect(screen.getByText("آخر تحديث: 31 ديسمبر 2026.")).toBeTruthy();
    /* إيميل التواصل بأمر المالك — رابط بريد باتجاه LTR. */
    const mail = screen.getByRole("link", { name: "qays.khalid.1992@gmail.com" });
    expect(mail.getAttribute("href")).toBe("mailto:qays.khalid.1992@gmail.com");
    expect(mail.getAttribute("dir")).toBe("ltr");
    /* لا نداء شبكة: صفحة ثابتة بحتة. */
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
