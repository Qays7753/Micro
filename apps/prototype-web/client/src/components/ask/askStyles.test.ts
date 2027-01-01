/*
 * ح1 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): القبول «الزر
 * 44×44 على الأقل، ولا يغطي شيئاً على عرض 320» — الجزء الثابت منه في CSS:
 * الزر في سطر الترويسة نفسه (بلا تثبيت يغطي ما تحته) وبأقل 44×44. القياس
 * الفعلي لصناديق العناصر على عرض 320 في سكربت التجربة الكاملة (ح9).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("../../styles/ask.css", import.meta.url)), "utf8");
const indexCss = readFileSync(fileURLToPath(new URL("../../index.css", import.meta.url)), "utf8");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`${escaped}\\s*\\{[^}]*\\}`, "u"))?.[0] ?? "";
}

describe("ح1 — زر المدخل في CSS", () => {
  it("ملف الشكل مربوط في index.css", () => {
    expect(indexCss).toContain('@import "./styles/ask.css";');
  });

  it("الزر في سطر الترويسة (بلا تثبيت) وبأقل 44×44", () => {
    const entry = rule(".micro-ask-entry");
    expect(entry).toBeTruthy();
    expect(entry).toMatch(/min-width:\s*44px/);
    expect(entry).toMatch(/min-height:\s*44px/);
    expect(entry).toMatch(/flex:\s*0 0 auto/);
    expect(entry).not.toMatch(/position:\s*(fixed|absolute)/);
  });

  it("الصفحة عمود واحد لا يتجاوز عرض الهاتف (بلا تمرير أفقي)", () => {
    const page = rule(".micro-ask-page");
    expect(page).toMatch(/width:\s*min\(100%,\s*640px\)/);
    expect(page).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).not.toMatch(/overflow-x:\s*(scroll|auto)/);
  });
});
