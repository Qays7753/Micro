import { describe, expect, it } from "vitest";
import { normalizeArabic, stripClitic, tokenizeArabic } from "./normalize.js";

describe("normalizeArabic — المواصفة §1 خطوة 1", () => {
  it("يحذف التشكيل والتطويل", () => {
    expect(normalizeArabic("بِعْتُ كيـكة بـخمسة").text).toBe("بعت كيكه بخمسه");
  });

  it("يوحّد أ إ آ ا وى ي وة ه", () => {
    expect(normalizeArabic("أحمد إبراهيم آدم على فاطمة").text).toBe("احمد ابراهيم ادم علي فاطمه");
  });

  it("يحوّل الأرقام الهندية بالصيغتين والفاصلة والألف والنسبة", () => {
    expect(normalizeArabic("بعت ب ٣٫٥ دينار، و٢٬٥٠٠ فلس ٥٠٪ ۵").text).toBe(
      "بعت ب 3.5 دينار, و2,500 فلس 50% 5",
    );
  });

  it("يوحّد علامة الاستفهام ويضغط المسافات", () => {
    expect(normalizeArabic("  قديش\n معي\tهلأ؟  ").text).toBe("قديش معي هلا?");
  });

  it("كل حرف في الناتج يعرف موضعه في الأصل", () => {
    const original = "دفعتُ   ٧ دنانير";
    const { text, origins } = normalizeArabic(original);
    expect(text).toBe("دفعت 7 دنانير");
    expect(text.length).toBe(origins.length);
    const digit = text.indexOf("7");
    expect(original[origins[digit] ?? -1]).toBe("٧");
    const last = text.length - 1;
    expect(origins[last]).toBe(original.length - 1);
  });

  it("النص الفارغ يبقى فارغاً", () => {
    expect(normalizeArabic("  ").text).toBe("");
    expect(normalizeArabic("").origins).toEqual([]);
  });
});

describe("tokenizeArabic", () => {
  it("يفصل الكلمات والأرقام وعلامات الترقيم بمواضعها", () => {
    const tokens = tokenizeArabic(normalizeArabic("بعت 3 كيكات ب 15 دينار؟").text);
    expect(tokens.map(token => token.text)).toEqual(["بعت", "3", "كيكات", "ب", "15", "دينار", "?"]);
    expect(tokens[1]).toEqual({ text: "3", start: 4, end: 5 });
    expect(tokens[4]).toEqual({ text: "15", start: 14, end: 16 });
  });

  it("الرقم الملتصق بحرف يُفصل، والفواصل تبقى داخل الرقم", () => {
    const tokens = tokenizeArabic("ب5 و 1,250.500 و 7:30");
    expect(tokens.map(token => token.text)).toEqual(["ب", "5", "و", "1,250.500", "و", "7:30"]);
  });
});

describe("stripClitic", () => {
  it("ينزع بادئة واحدة لاصقة ويبقي الكلمة القصيرة", () => {
    expect(stripClitic("بدينار")).toBe("دينار");
    expect(stripClitic("والشهر")).toBe("شهر");
    expect(stripClitic("لرنا")).toBe("رنا");
    expect(stripClitic("بعت")).toBe("بعت");
    expect(stripClitic("بيت")).toBe("بيت");
    expect(stripClitic("شهر")).toBe("شهر");
  });
});
