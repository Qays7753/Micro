/** @vitest-environment jsdom */
/*
 * صفحة الخصوصية (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2): مسار
 * عام بلا بوابة وبلا شبكة — تُرسم لكل زائر كاملًا: العنوان وإيميل التواصل
 * (بأمر المالك: qays.khalid.1992@gmail.com) والأقسام الثمانية وتاريخ آخر
 * تحديث؛ ولا نداء شبكة واحدًا يصدر عنها.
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
      "ما الناعمله ببياناتك",
      "حذف بياناتك",
      "التواصل",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: section })).toBeTruthy();
    }
    expect(screen.getByText("آخر تحديث: 1 ديسمبر 2026.")).toBeTruthy();
    /* إيميل التواصل بأمر المالك — رابط بريد باتجاه LTR. */
    const mail = screen.getByRole("link", { name: "qays.khalid.1992@gmail.com" });
    expect(mail.getAttribute("href")).toBe("mailto:qays.khalid.1992@gmail.com");
    expect(mail.getAttribute("dir")).toBe("ltr");
    /* لا نداء شبكة: صفحة ثابتة بحتة. */
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
