import { it } from "vitest";
import { readAmounts } from "./amounts.js";
import { readMoney } from "./draftParts.js";
import { wordsOf } from "./parts.js";
it("debug", () => {
  for (const text of ["سامر دفع 5 من 12", "سامر دفع 5 من 12 دينار", "سامر دفعتلي 15"]) {
    console.log(text, "=>", JSON.stringify(readAmounts(text).map(m => [m.kind, m.raw, m.fils, m.start, m.value])), JSON.stringify(readMoney(text, wordsOf(text), [])));
  }
});
