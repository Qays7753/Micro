import { it } from "vitest";
import { understandMessage } from "./understand.js";
import { understandMessage as mainUnderstand } from "../understandingMain/understand.js";
import { NAMES, TODAY } from "./hardeningNames.fixture.js";
it("p2", () => {
  for (const text of ["صرفت 10 يوم 12", "صرفت 10 يوم 12/1", "صرفت 10 يوم 20", "صرفت 10 يوم 1/2", "دفعت 10 تاريخ 12", "صرفت 10 يوم الاحد", "صرفت 10 يوم 5/1", "صرفت 10 مبارح", "صرفت 10 ب 15/1", "بعت 10 يوم 12", "صرفت 10 عاليوم", "صرفت 10 هاليوم", "صرفت 10 اليوم"]) {
    const input = { text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null };
    const g = understandMessage(input);
    const m = mainUnderstand(input);
    console.log(text, "=> mine", g.kind, g.operations.map(o => `${o.type} ${o.amountFils} ${o.effectiveOn} m[${o.missing}] c=${g.confident}`).join("+"), "unread=" + g.unread.join(","), "| main", m.operations.map(o => `${o.type} ${o.amountFils} ${o.effectiveOn}`).join("+"), "c=" + m.confident);
  }
});
