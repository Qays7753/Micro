/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 2 (أمر docs/market/orders/wave-2.md الخطوة 7):
 * لوحة المفاتيح في الورقة (2.1.12 على vaul/Radix): التركيز ينتقل داخلها
 * عند الفتح، وTab يدور داخلها (فخ التركيز)، وEscape يغلقها — مع فحوص
 * 320 بلا تمرير أفقي لأسطح الموجة 2: السطر المطبق ينكسر أسطراً ولا
 * يتمرر أبداً، صف الرقائق يتمرر وحده (صف التمرير المقصود في 2.2.3) فلا
 * يفيض شيء إلى عرض الصفحة، والورقة وصفوفها بعرض كامل بلا فيض أفقي.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MarketSheet } from "@/components/market";

afterEach(() => {
  cleanup();
});

describe("لوحة المفاتيح في الورقة (2.1.12)", () => {
  it("الفتح ينقل التركيز لأول عنصر داخل الورقة (زر «✕» — 44px) — لا يبقى على الجسم", async () => {
    render(
      <MarketSheet title="طرق الدفع" open={true} onDismiss={() => undefined}>
        <button type="button">قيمة</button>
      </MarketSheet>,
    );
    const sheet = screen.getByTestId("market-sheet");
    await waitFor(() => {
      /* vaul يعطّل التركيز افتراضياً — MarketSheet يفعّله (autoFocus) لذا
       * يقرّ رادكس التركيز على أول عنصر قابل للتركيز داخل الورقة. */
      expect(sheet.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "إغلاق" }));
    });
  });

  it("Escape يغلق الورقة (onDismiss) — بلا أزرار", async () => {
    const onDismiss = vi.fn();
    render(
      <MarketSheet title="طرق الدفع" open={true} onDismiss={onDismiss}>
        <p>محتوى</p>
      </MarketSheet>,
    );
    const sheet = screen.getByTestId("market-sheet");
    await waitFor(() => {
      expect(sheet.contains(document.activeElement)).toBe(true);
    });
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => {
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  it("Tab يدور داخل الورقة (loop رادكس) — التركيز لا يخرج منها", async () => {
    render(
      <MarketSheet title="طرق الدفع" open={true} onDismiss={() => undefined}>
        <button type="button">نقداً</button>
        <button type="button">آجل</button>
      </MarketSheet>,
    );
    const sheet = screen.getByTestId("market-sheet");
    await waitFor(() => {
      expect(sheet.contains(document.activeElement)).toBe(true);
    });
    /* آخر عنصر قابل للتركيز داخل الورقة ثم Tab: يعود لأولها (دوران) لا
     * يخرج منها (فخ تركيز الحوار الاعتدادي). */
    const last = screen.getByText("آجل");
    last.focus();
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(sheet, { key: "Tab" });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "إغلاق" }));
  });
});

function ruleBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) return "";
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return "";
}

describe("320 بلا تمرير أفقي — أسطح الموجة 2 (فحص CSS)", () => {
  const filtersCss = readFileSync("client/src/styles/market-filters.css", "utf8");
  const locCss = readFileSync("client/src/styles/market-loc.css", "utf8");

  it("السطر المطبق ينكسر أسطراً ولا يتمرر أبداً — وصف الرقائق هو صف التمرير المقصود وحده", () => {
    /* 2.2.3: السطر المطبق flex-wrap بلا overflow-x — لا تمرير أفقي أبداً. */
    const appliedBlock = ruleBlock(filtersCss, ".market-applied-row");
    expect(appliedBlock).toContain("flex-wrap: wrap");
    expect(appliedBlock).not.toMatch(/overflow-x/);
    /* صف الرقائق: التمرير الأفقي فيه مقصود (صف يتمرر) فلا يفيض إلى الصفحة. */
    const chipsBlock = ruleBlock(filtersCss, ".market-filter-chips");
    expect(chipsBlock).toContain("overflow-x: auto");
    expect(chipsBlock).toContain("scrollbar-width: none");
  });

  it("الورقة وصفوف القيم بعرض كامل — جسم الورقة يتمرر عمودياً وحده", () => {
    const sheetBlock = ruleBlock(filtersCss, ".market-sheet");
    expect(sheetBlock).toContain("max-height: 92vh");
    const bodyBlock = ruleBlock(filtersCss, ".market-sheet__body");
    expect(bodyBlock).toContain("overflow-y: auto");
    expect(bodyBlock).not.toMatch(/overflow-x/);
    /* صفوف القيم وأوراق الموقع بعرض كامل فلا فيض أفقي. */
    const rowBlock = ruleBlock(filtersCss, ".market-filter-row");
    expect(rowBlock).toContain("width: 100%");
    const cityRowBlock = ruleBlock(locCss, ".market-loc-city");
    expect(cityRowBlock).toContain("width: 100%");
    const searchInput = ruleBlock(locCss, ".market-loc-search input");
    expect(searchInput).toContain("width: 100%");
    /* تمرير قائمة الموقع عمودي وحده (overflow-y بلا overflow-x). */
    const locScroll = ruleBlock(locCss, ".market-loc-scroll");
    expect(locScroll).toContain("overflow-y: auto");
    expect(locScroll).not.toMatch(/overflow-x/);
  });
});
