import { expect, it } from "vitest";
import { QUESTION_RULES } from "./questionRules.js";
import { matchQuestions } from "./questionMatch.js";
import { readParts, wordsOf } from "./parts.js";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { TOPIC, Q } from "./lexicon.js";
it("debug", () => {
  const lines: string[] = [];
  for (const text of ["الطحين الي اشتريته اثر على ربحي؟", "في طلب بخسرني؟", "شو اكثر اشي موقف الشغل"]) {
    const words = wordsOf(text);
    const parts = readParts(text, words, NAMES, TODAY);
    const hits = matchQuestions(QUESTION_RULES, parts.facts);
    const low = words.map(w => `${w}:${["lowMargin","impact","profit","sells","products"].filter(k => (TOPIC as Record<string, ReadonlySet<string>>)[k].has(w)).join("/")}`).join(" ");
    lines.push(`${text} :: words=${words.join(",")} hits=${JSON.stringify(hits)} known=${[...parts.known].join(",")} unread-ish=${words.filter((w,i)=>!parts.known.has(i)).join(",")} :: ${low} howMuch=${words.some(w=>Q.howMuch.has(w))}`);
  }
  expect(lines.join("\n")).toBe("");
});
