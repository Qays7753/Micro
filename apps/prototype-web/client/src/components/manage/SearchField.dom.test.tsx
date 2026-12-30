/** @vitest-environment jsdom */

/*
 * أمر «البحث داخل الصفحات» (30/12/2026 — DOC-071) ش4: سلوك واحد للحقل —
 * المكوّن المشترك SearchField الذي تستعمله الصفحات الأربع («الحركات»
 * و«طلباتي» و«منتجاتي» و«لمين عليك»):
 *  - type="search" وenterKeyHint="search" واسم مقروء للقارئ الصوتي.
 *  - زر مسح باسم «امسح البحث» بمساحة لمس 44 (فئة الزر 44 القائمة).
 *  - مفتاح البحث (Enter) يخفي لوحة المفاتيح (blur) ولا يرسل نموذجاً.
 *  - يُعلن عدد النتائج بـrole="status" أثناء البحث فقط.
 *  - الحقل من الموجود: micro-manage-field__input (لا @micro/ds).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SearchField } from "@/components/manage/SearchField";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";

afterEach(() => cleanup());

describe("أمر «البحث داخل الصفحات» ش4 — SearchField المشترك", () => {
  it('type="search" وenterKeyHint="search" واسم مقروء للقارئ الصوتي، والحقل من الفئة الموجودة', () => {
    render(<SearchField value="" onChange={() => undefined} label="بحث" testId="sf" />);
    const input = screen.getByTestId("sf") as HTMLInputElement;
    expect(input.type).toBe("search");
    /* jsdom لا يعرض خاصية enterKeyHint — السمة نفسها هي ما يقرأه المتصفح. */
    expect(input.getAttribute("enterkeyhint")).toBe("search");
    expect(input.getAttribute("aria-label")).toBe("بحث");
    expect(input.classList.contains("micro-manage-field__input")).toBe(true);
    expect(input.placeholder).toBe(MANAGE_STRINGS_AR["t.search"]);
  });

  it("زر «امسح البحث» يظهر مع النص وحده، ومسحه يستدعي onChange بالفراغ ويعيد التركيز للحقل", () => {
    const onChange = vi.fn();
    const view = render(<SearchField value="" onChange={onChange} label="بحث" testId="sf" />);
    /* بلا نص: لا زر مسح. */
    expect(screen.queryByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] })).toBeNull();
    view.rerender(<SearchField value="سلمى" onChange={onChange} label="بحث" testId="sf" />);
    const clear = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.clear_search"] });
    /* مساحة اللمس 44: زر الفئة القائمة micro-manage-icon-button (44×44 في
     * أنماط مانج — يثبتها الاختبار أدناه من الورقة نفسها). */
    expect(clear.classList.contains("micro-manage-icon-button")).toBe(true);
    fireEvent.click(clear);
    expect(onChange).toHaveBeenCalledWith("");
    /* التركيز يعود إلى الحقل بعد المسح (لا يضيع). */
    const input = screen.getByTestId("sf") as HTMLInputElement;
    expect(document.activeElement).toBe(input);
  });

  it("مفتاح البحث (Enter) يخفي لوحة المفاتيح (blur) ولا يرسل نموذجاً", () => {
    const onSubmit = vi.fn(event => event.preventDefault());
    render(
      <form onSubmit={onSubmit} data-testid="sf-form">
        <SearchField value="سلمى" onChange={() => undefined} label="بحث" testId="sf" />
      </form>,
    );
    const input = screen.getByTestId("sf") as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    /* مفتاح البحث على لوحة المفاتيح = Enter بمفتاح search: الحدث ممنوع
     * الافتراضي (fireEvent تعيد false حين يُستدعى preventDefault — وهذا ما
     * يمنع الإرسال الضمني للنموذج في المتصفح)، ولا يقع إرسال، ويُفقد
     * الحقل تركيزه فتُخفى لوحة المفاتيح. */
    const notCanceled = fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(notCanceled).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input);
    /* حرف آخر لا يُمنع ولا يُفقد التركيز. */
    const other = fireEvent.keyDown(input, { key: "a", code: "KeyA", keyCode: 65 });
    expect(other).toBe(true);
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "a" });
    expect(document.activeElement).toBe(input);
  });

  it("يُعلن عدد النتائج بـrole=status أثناء البحث وحده، وبلا بحث لا إعلان", () => {
    const onChange = () => undefined;
    const view = render(<SearchField value="" onChange={onChange} label="بحث" testId="sf" resultCount={0} />);
    expect(screen.queryByRole("status")).toBeNull();
    view.rerender(<SearchField value="سلمى" onChange={onChange} label="بحث" testId="sf" resultCount={2} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("عدد النتائج: 2");
    /* النص من الكتالوج حرفياً. */
    expect(status.textContent).toBe(MANAGE_STRINGS_AR["l.search_count"].replace("{n}", "2"));
    /* نص من مسافات ليس بحثاً: لا إعلان. */
    view.rerender(<SearchField value="   " onChange={onChange} label="بحث" testId="sf" resultCount={0} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("مساحة لمس الزر 44 موثقة في ورقة أنماط مانج (micro-manage-icon-button)", () => {
    const css = readFileSync(path.join(import.meta.dirname, "..", "..", "styles", "manage.css"), "utf8");
    const rule = /\.micro-manage-icon-button\s*\{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/width:\s*44px/);
    expect(rule![1]).toMatch(/height:\s*44px/);
    /* زر علامة المسح داخل الحقل يملأ مساحة اللمس نفسها. */
    expect(css).toMatch(/\.micro-manage-search__clear\s*\{[^}]*min-width:\s*44px/);
    expect(css).toMatch(/\.micro-manage-search__clear\s*\{[^}]*min-height:\s*44px/);
  });
});
