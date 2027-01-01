import { it } from "vitest";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { understandMessage } from "./understand.js";
import { readParts } from "./parts.js";
import { wordsOf } from "./parts.js";
it("debug", () => {
  for (const text of ["دفعت ايجار الشهر 150", "دفعت 10 كهربا الشهر الماضي"]) {
    const words = wordsOf(text);
    const parts = readParts(text, words, NAMES, TODAY);
    console.log(text, JSON.stringify(words), JSON.stringify([...parts.known]), JSON.stringify(parts.readings.map(r => [r.raw, r.start, r.end, r.period.from, r.period.to])), JSON.stringify(understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null }).unread));
  }
});
