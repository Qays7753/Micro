import { it } from "vitest";
import { OPS, inGroup } from "./lexicon.js";
import { normalizeArabic } from "./normalize.js";

it("debug", () => {
  for (const w of ["وفيت", "وفي", "رجعت", "دفعت"]) {
    console.log(w, JSON.stringify(normalizeArabic(w)), [...OPS.paidDebt], inGroup(OPS.paidDebt, w));
  }
  console.log("رجعت" === normalizeArabic("رجعت").text, [...normalizeArabic("رجعت").text].map(c => c.codePointAt(0)?.toString(16)));
  console.log([...normalizeArabic("وفيت").text].map(c => c.codePointAt(0)?.toString(16)), [...normalizeArabic("دفعت").text].map(c => c.codePointAt(0)?.toString(16)));
});
