import { expect, it } from "vitest";
import { inGroup, OPS, Q, MONEY } from "./lexicon.js";
import { TOPIC } from "./lexiconTopics.js";
import { QUESTION_RULES } from "./questionRules.js";
import { matchQuestions } from "./questionMatch.js";
import { readParts, wordsOf } from "./parts.js";
import { understandMessage } from "./understand.js";
import { NAMES } from "./sentences.fixture.js";

const FORMS = (process.env.DEBUG_FORMS ?? "").split("||").filter(Boolean);
const GROUPS: Record<string, ReadonlySet<string>> = {
  howMuch: Q.howMuch,
  what: Q.what,
  who: Q.who,
  upDown: Q.upDown,
  moreLess: Q.moreLess,
  received: MONEY.received,
  paid: MONEY.paid,
  spent: MONEY.spent,
  sold: MONEY.sold,
  balance: MONEY.balance,
  personal: MONEY.personal,
  order: OPS.order,
  customer: OPS.customer,
  collected: OPS.collected,
  ...Object.fromEntries(Object.entries(TOPIC).map(([key, set]) => [`T.${key}`, set])),
};

it("debug", () => {
  const lines: string[] = [];
  for (const form of FORMS) {
    const words = wordsOf(form);
    const facts = readParts(form, words, NAMES, "2027-01-15").facts;
    const hits = matchQuestions(QUESTION_RULES, facts);
    lines.push(`${form} :: ${JSON.stringify(hits)}`);
    words.forEach((word, index) => {
      const groups = Object.entries(GROUPS)
        .filter(([, set]) => inGroup(set, word))
        .map(([name]) => name);
      const factsHere = Object.entries(facts)
        .filter(([, value]) => (Array.isArray(value) ? value.includes(index) : value === index))
        .map(([name]) => name);
      lines.push(`   ${index}:${word} {${groups.join(",")}} ${factsHere.join(",")}`);
    });
    const got = understandMessage({ text: form, today: "2027-01-15", names: NAMES, openDraft: null, lastAnswer: null });
    lines.push(`   => ${got.kind} [${got.questionIds}] c=${got.confident} unread=${got.unread}`);
  }
  expect("none").toBe(lines.join("\n"));
});
