import { it } from "vitest";
import { understandMessage, composeSpecial, type AskNamesResponse } from "@micro-domain/ask/index.js";
const names: AskNamesResponse = {
  people: [{ name: "رنا", owesMe: true, iOwe: false }, { name: "سارة", owesMe: false, iOwe: true }],
  products: [{ id: "p1", name: "كيك شوكولاتة" }, { id: "p2", name: "كيك فانيليا" }],
  components: ["طحين"],
  schedules: [{ id: "s1", name: "اشتراك إنترنت" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};
it("scratch", () => {
  const texts = process.env.SCRATCH?.split("||") ?? [];
  for (const text of texts) {
    const u = understandMessage({ text, today: "2027-01-15", names, openDraft: null, lastAnswer: null });
    console.log("IN " + text + "\nOUT " + JSON.stringify({ kind: u.kind, confident: u.confident, q: u.questionIds, ops: u.operations, choice: u.choice?.reason, unread: u.unread, special: u.special, guessedOther: u.guessedOther, params: u.params, period: u.period }) + (u.special ? "\nSPECIAL " + JSON.stringify(composeSpecial(u.special, [])) : ""));
  }
});
