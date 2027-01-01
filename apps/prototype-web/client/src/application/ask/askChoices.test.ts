/*
 * سؤال التردد قبل التسجيل: كل خيار له زر مكتوب ومعناه معنى خياره (مراجعة ما قبل الدمج — DOC-079).
 * الفهم حقيقي، والنصوص من القسم 3 المعتمد.
 */
import { describe, expect, it } from "vitest";
import { understandMessage, type AskNamesResponse } from "@micro-domain/ask/index.js";
import { recordingChoiceAsk } from "./askGuidance";

const names: AskNamesResponse = {
  people: [
    { name: "رنا أحمد", owesMe: true, iOwe: false },
    { name: "رنا خالد", owesMe: true, iOwe: false },
    { name: "سامي", owesMe: true, iOwe: false },
    { name: "أبو علي", owesMe: false, iOwe: true },
  ],
  products: [{ id: "p1", name: "كيك شوكولاتة" }],
  components: ["طحين"],
  schedules: [],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

function asked(text: string) {
  const understanding = understandMessage({
    text,
    today: "2027-01-15",
    names,
    openDraft: null,
    lastAnswer: null,
  });
  const outcome = recordingChoiceAsk(understanding);
  if (outcome.kind !== "ask") throw new Error(`${text}: ${outcome.kind}`);
  return { text: outcome.ask.text, buttons: outcome.ask.buttons, choice: understanding.choice };
}

describe("أزرار سؤال التردد", () => {
  it.each([
    ["بعت 2 كيك شوكولاتة بـ10", ["للمجموع", "لكل وحدة"]],
    ["سجل بيع 25 لسامي على الحساب", ["الحساب البنكي", "بالدين"]],
    ["قبضت من سامي 20", ["من المستحق", "بيع جديد"]],
    ["دفعت لابو علي 50", ["سداد", "مصروف جديد"]],
    ["مبيعات 5", ["نعم", "لا"]],
    ["الموظف سحب 20 سلفة", ["نعم", "لا"]],
  ])("%s", (text, buttons) => {
    const got = asked(text);
    expect(got.buttons).toEqual(buttons);
    expect(got.choice?.options).toHaveLength(buttons.length);
    expect(got.text).not.toBe("");
    expect(got.text).not.toContain("{");
  });
});
