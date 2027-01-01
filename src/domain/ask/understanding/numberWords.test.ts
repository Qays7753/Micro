import { describe, expect, it } from "vitest";
import { numberWordsMilli } from "./numberWords.js";

/**
 * صائغ مستقل لصيغ الأعداد 0–999 بالكلمات، كتب لاكتشاف أخطاء القارئ لا ليحاكيه.
 * العامية: «تلاته وسبعين»، «تلتعش»، «خمس ميه». الفصحى: «ثلاثة وسبعون»، «ثلاثة عشر»، «خمسمائة».
 */
const UNITS_COLLOQUIAL = ["صفر", "واحد", "اثنين", "تلاته", "اربعه", "خمسه", "سته", "سبعه", "تمانيه", "تسعه"];
const UNITS_FUSHA = ["صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const TENS_COLLOQUIAL = ["", "", "عشرين", "تلاتين", "اربعين", "خمسين", "ستين", "سبعين", "تمانين", "تسعين"];
const TENS_FUSHA = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const TEENS_COLLOQUIAL = [
  "عشر",
  "حدعش",
  "اثنعش",
  "تلتعش",
  "اربعتعش",
  "خمستعش",
  "ستعش",
  "سبتعش",
  "تمانتعش",
  "تستعش",
];
const TEENS_FUSHA = [
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];

/** ما تحت المئة بصيغتين: العامية والفصحى. */
function underHundred(
  rest: number,
  units: readonly string[],
  tens: readonly string[],
  teens: readonly string[],
): string {
  if (rest >= 20) {
    const tensDigit = (rest - (rest % 10)) / 10;
    const unit = rest % 10;
    const ten = tens[tensDigit] ?? "";
    return unit === 0 ? ten : `${units[unit] ?? ""} و${ten}`;
  }
  return rest >= 10 ? (teens[rest - 10] ?? "") : (units[rest] ?? "");
}

function colloquialWords(value: number): string {
  const hundreds = (value - (value % 100)) / 100;
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds === 1) parts.push("ميه");
  else if (hundreds === 2) parts.push("ميتين");
  else if (hundreds > 0) parts.push(`${UNITS_COLLOQUIAL[hundreds] ?? ""} ميه`);
  if (rest > 0 || value === 0)
    parts.push(underHundred(rest, UNITS_COLLOQUIAL, TENS_COLLOQUIAL, TEENS_COLLOQUIAL));
  return parts.join(" و");
}

function fushaWords(value: number): string {
  const hundreds = (value - (value % 100)) / 100;
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds === 1) parts.push("مئة");
  else if (hundreds > 0) parts.push(`${UNITS_FUSHA[hundreds] ?? ""}مائة`);
  if (rest > 0 || value === 0) parts.push(underHundred(rest, UNITS_FUSHA, TENS_FUSHA, TEENS_FUSHA));
  return parts.join(" و");
}

describe("numberWordsMilli — كل عدد من 0 إلى 999 بالكلمات يعود إلى قيمته", () => {
  it("بالعامية الأردنية", () => {
    for (let value = 0; value <= 999; value += 1) {
      expect(numberWordsMilli(colloquialWords(value)), colloquialWords(value)).toBe(value * 1000);
    }
  });

  it("بالفصحى", () => {
    for (let value = 0; value <= 999; value += 1) {
      expect(numberWordsMilli(fushaWords(value)), fushaWords(value)).toBe(value * 1000);
    }
  });
});

describe("numberWordsMilli — صيغ مركّبة يدوية", () => {
  it("الألف والمئة والكسور بألف الدينار", () => {
    // ألف = 1000 دينار = 1,000,000.
    expect(numberWordsMilli("ألف")).toBe(1_000_000);
    // ألف وميتين = 1200 دينار.
    expect(numberWordsMilli("الف وميتين")).toBe(1_200_000);
    // خمسة وعشرون ألفاً = 25,000 دينار.
    expect(numberWordsMilli("خمسه وعشرين الف")).toBe(25_000_000);
    // تسعة وتسعون ألفاً وتسعمئة وتسعة وتسعون = 99,999 ديناراً.
    expect(numberWordsMilli("تسعه وتسعين الف وتسع ميه وتسعه وتسعين")).toBe(99_999_000);
    // مئة وخمسة وسبعون ونص = 175.5 دينار.
    expect(numberWordsMilli("ميه وخمسه وسبعين ونص")).toBe(175_500);
    // عشرون ونص = 20.5 دينار.
    expect(numberWordsMilli("عشرين ونص")).toBe(20_500);
    // نص ألف = 500 دينار.
    expect(numberWordsMilli("نص الف")).toBe(500_000);
    // ربع = 0.250 دينار.
    expect(numberWordsMilli("ربع")).toBe(250);
  });

  it("ما ليس عدداً يعيد null", () => {
    expect(numberWordsMilli("كهربا")).toBeNull();
    expect(numberWordsMilli("الاحد")).toBeNull();
    expect(numberWordsMilli("وحده")).toBeNull();
    expect(numberWordsMilli("")).toBeNull();
    expect(numberWordsMilli("ميه كهربا")).toBeNull();
  });
});
