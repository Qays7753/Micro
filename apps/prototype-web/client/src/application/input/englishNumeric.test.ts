import { describe, expect, it } from "vitest";
import {
  allowsEnglishNumericText,
  blurEnglishNumericText,
  focusEnglishNumericText,
  formatEnglishNumericValue,
  parseEnglishNumericText,
  parseEnglishQuantityText,
} from "./englishNumeric";

describe("english numeric input", () => {
  it("accepts only editable ASCII digit forms", () => {
    expect(allowsEnglishNumericText("1", "integer")).toBe(true);
    expect(allowsEnglishNumericText("12.5", "decimal")).toBe(true);
    expect(allowsEnglishNumericText("12.50", "money")).toBe(true);
    expect(allowsEnglishNumericText("", "money")).toBe(true);
    /* ق7 (27/12/2026): المبلغ بثلاث منازل (×1000) فـ12.500 صحيح الآن،
     * و12.5000 (أربع منازل) مرفوض — والنسبة وحدها تبقى بمنزلتين. */
    expect(allowsEnglishNumericText("12.500", "money")).toBe(true);
    expect(allowsEnglishNumericText("12.5000", "money")).toBe(false);
    expect(allowsEnglishNumericText("12.500", "percentage")).toBe(false);
    expect(allowsEnglishNumericText("١", "integer")).toBe(false);
    expect(allowsEnglishNumericText("1e3", "decimal")).toBe(false);
  });

  it("accepts only an explicit ASCII signed-integer form for negative-capable fields", () => {
    expect(allowsEnglishNumericText("-", "signedInteger")).toBe(true);
    expect(allowsEnglishNumericText("-500", "signedInteger")).toBe(true);
    expect(allowsEnglishNumericText("500", "signedInteger")).toBe(true);
    expect(allowsEnglishNumericText("-500", "integer")).toBe(false);
    expect(allowsEnglishNumericText("−500", "signedInteger")).toBe(false);
    expect(allowsEnglishNumericText("-1e3", "signedInteger")).toBe(false);
    expect(parseEnglishNumericText("-", "signedInteger")).toBeNull();
    expect(parseEnglishNumericText("-500", "signedInteger")).toBe(-500);
    expect(blurEnglishNumericText("-", 0, "signedInteger", false)).toEqual({
      text: "-",
      committed: 0,
      empty: false,
      valid: false,
    });
    expect(blurEnglishNumericText("-500", 0, "signedInteger", false)).toEqual({
      text: "-500",
      committed: -500,
      empty: false,
      valid: true,
    });
  });

  it("converts validated text without turning incomplete input into zero", () => {
    expect(parseEnglishQuantityText("1.250")).toBe(1250);
    expect(parseEnglishQuantityText("12.000")).toBe(12000);
    expect(parseEnglishQuantityText("12.0000")).toBeNull();
    expect(parseEnglishQuantityText("١.٢٥٠")).toBeNull();
    expect(parseEnglishNumericText("1", "integer")).toBe(1);
    expect(parseEnglishNumericText("1.5", "decimal")).toBe(1.5);
    /* ق7 (27/12/2026): المبلغ فلس (×1000) — 0.355 يُقبل ويُحسب. */
    expect(parseEnglishNumericText("12.5", "money")).toBe(12_500);
    expect(parseEnglishNumericText("0.355", "money")).toBe(355);
    expect(parseEnglishNumericText("5.00", "percentage")).toBe(500);
    expect(parseEnglishNumericText("12.", "money")).toBe(12_000);
    expect(parseEnglishNumericText("", "integer")).toBeNull();
    expect(parseEnglishNumericText("١", "integer")).toBeNull();
  });

  it("formats persisted quantities and minor units as English text", () => {
    expect(formatEnglishNumericValue(7, "integer")).toBe("7");
    expect(formatEnglishNumericValue(-500, "signedInteger")).toBe("-500");
    expect(formatEnglishNumericValue(1.25, "decimal")).toBe("1.25");
    /* ق7 (27/12/2026): المبلغ بثلاث منازل (÷1000) والنسبة بمنزلتين كما كانت. */
    expect(formatEnglishNumericValue(12_500, "money")).toBe("12.500");
    expect(formatEnglishNumericValue(355, "money")).toBe("0.355");
    expect(formatEnglishNumericValue(500, "percentage")).toBe("5.00");
    expect(formatEnglishNumericValue(null, "money")).toBe("");
  });

  it("clears an untouched displayed zero on focus and restores it when left empty", () => {
    expect(focusEnglishNumericText(0, "0.000", "money", false, true)).toBe("");
    expect(blurEnglishNumericText("", 0, "money", false)).toEqual({
      text: "0.000",
      committed: 0,
      empty: false,
      valid: true,
    });
  });

  it("does not clear a real zero after the user has edited the field", () => {
    expect(focusEnglishNumericText(0, "0.000", "money", true, true)).toBe("0.000");
    expect(focusEnglishNumericText(0, "0", "integer", true, true)).toBe("0");
  });

  it("keeps non-zero values and permits optional numeric fields to remain empty", () => {
    expect(focusEnglishNumericText(12_500, "12.500", "money", false, true)).toBe("12.500");
    expect(blurEnglishNumericText("", null, "money", true)).toEqual({
      text: "",
      committed: null,
      empty: true,
      valid: true,
    });
    expect(blurEnglishNumericText("12.000", 1, "integer", false)).toEqual({
      text: "12.000",
      committed: 1,
      empty: false,
      valid: false,
    });
  });
});
