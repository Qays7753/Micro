import sentencesJson from "../../../../docs/ask/spec-2026-12-31/ask-test-sentences.json" with { type: "json" };
import { expect, it } from "vitest";
import { understandMessage } from "./understand.js";
import { parseExpect } from "./expectations.fixture.js";
import { NAMES, TODAY } from "./sentences.fixture.js";
import type { AskOperationDraft, AskLastAnswer } from "./understand.js";

const LAST_ANSWER: AskLastAnswer = {
  questionIds: [85],
  period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
  filter: {},
  params: {},
  topic: null,
};
const OPEN_DRAFT: AskOperationDraft = {
  type: "expense", amountFils: null, unitPriceFils: null, quantityMilli: null, paidFils: null,
  category: "utilities", personName: null, itemName: null, box: "cash", toBox: null,
  effectiveOn: "2027-01-15", timeMinutes: null, missing: ["amount"], guessed: [],
};
void TODAY;
it("debug", () => {
  const lines: string[] = [];
  for (const s of sentencesJson as { id: number; text: string; route: number; expect: string }[]) {
    const followup = s.id >= 96 && s.id <= 102;
    const edit = (s.id >= 153 && s.id <= 156) || s.id === 197;
    const got = understandMessage({ text: s.text, today: TODAY, names: NAMES, openDraft: edit ? { ...OPEN_DRAFT, missing: [...OPEN_DRAFT.missing] } : null, lastAnswer: followup ? LAST_ANSWER : null });
    lines.push(`${s.id}\t${s.route}\t${got.kind}\t[${got.questionIds}]\tc=${got.confident}\tspecial=${got.special ?? "-"}\tops=${JSON.stringify(got.operations)}\tchoice=${got.choice?.reason ?? "-"}\tunread=${got.unread.join(",")}\tperiod=${JSON.stringify(got.period)}\tfilter=${JSON.stringify(got.filter)}\tparams=${JSON.stringify(got.params)}\t| ${s.text} | ${s.expect}`);
  }
  expect(lines.join("\n")).toBe("");
});
