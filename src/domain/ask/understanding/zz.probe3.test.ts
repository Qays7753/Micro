/* فحص مؤقت: كل جمل التوقعات على main وعلى الفرع — الفروق حيث يمر الاثنان. */
import { it } from "vitest";
import { understandMessage } from "./understand.js";
import { understandMessage as mainUnderstand } from "../understandingMain/understand.js";
import type { AskUnderstanding, AskOperationDraft } from "../conversation.js";
import { LASTS, NAMES, OPENS, TODAY } from "./hardeningNames.fixture.js";
import { check } from "./hardening.test.js";
import recordJson from "./hardening.record.json" with { type: "json" };
import questionJson from "./hardening.question.json" with { type: "json" };
import followupJson from "./hardening.followup.json" with { type: "json" };
import refuseJson from "./hardening.refuse.json" with { type: "json" };
import unseenJson from "./hardening.unseen.json" with { type: "json" };

function signature(got: AskUnderstanding): string {
  const ops = got.operations
    .map((op: AskOperationDraft) => `${op.type} ${op.amountFils}/${op.paidFils} ${op.personName ?? "-"} ${op.category ?? "-"} ${op.box ?? "-"}>${op.toBox ?? "-"} ${op.effectiveOn ?? "-"} m[${op.missing}] g[${op.guessed}]`)
    .join(" + ");
  return `${got.kind} [${got.questionIds}] c=${got.confident} ${got.special ?? ""} choice=${got.choice?.reason ?? "-"} p=${got.period ? `${got.period.kind}:${got.period.from}..${got.period.to}` : "-"} | ${ops}`;
}
it("all", () => {
  const all = [...recordJson, ...questionJson, ...followupJson, ...refuseJson, ...unseenJson] as Array<any>;
  let both = 0;
  const lines: string[] = [];
  for (const s of all) {
    const input = { text: s.text, today: TODAY, names: NAMES, openDraft: s.open ? ({ ...OPENS[s.open] } as AskOperationDraft) : null, lastAnswer: s.last ? (LASTS[s.last] ?? null) : null };
    const mine = understandMessage(input);
    const main = mainUnderstand(input);
    const pm = check(main, s.expect).length === 0;
    const pi = check(mine, s.expect).length === 0;
    if (pm && pi) {
      both += 1;
      if (signature(main) !== signature(mine)) lines.push(`${s.id} ${s.text}\n   main: ${signature(main)}\n   mine: ${signature(mine)}`);
    }
  }
  console.log(`BOTH PASS ${both}\n${lines.join("\n")}`);
});
