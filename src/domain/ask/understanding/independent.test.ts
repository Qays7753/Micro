/**
 * جمل مستقلة كتبها المراجع بعد القواعد، لا من المواصفة ولا من صيغ الـ920.
 * كل سطر: الجملة، ثم خلاصة الفهم المتفق عليها. أي تغيير هنا تغيير مقصود يُراجع سطراً سطراً.
 */
import { expect, it } from "vitest";
import type { AskUnderstanding } from "../conversation.js";
import rowsJson from "./independent.fixture.json" with { type: "json" };
import { NAMES, TODAY } from "./sentences.fixture.js";
import { understandMessage } from "./understand.js";

const rows = rowsJson as [string, string][];

/** الحقول التي لها قيمة وحدها. */
function filled(value: object): string {
  const entries = Object.entries(value).filter(
    ([, entry]) => entry !== null && !(Array.isArray(entry) && entry.length === 0),
  );
  return entries.length > 0 ? JSON.stringify(Object.fromEntries(entries)) : "";
}

function summary(got: AskUnderstanding): string {
  return [
    got.confident ? "واثق" : "غير واثق",
    got.kind,
    got.questionIds.join(","),
    got.period ? `${got.period.kind} ${got.period.from ?? ""}..${got.period.to}` : "",
    got.compare ? `compare ${JSON.stringify(got.compare)}` : "",
    filled(got.filter),
    filled(got.params),
    got.topic ?? "",
    got.special ?? "",
    got.choice ? `choice ${got.choice.reason}` : "",
    got.unread.length > 0 ? `unread ${got.unread.join(",")}` : "",
    ...got.operations.map(filled),
  ]
    .filter(part => part !== "")
    .join(" | ");
}

it("الجمل المستقلة تُفهم كما اتُّفق عليها", () => {
  const changed = rows.flatMap(([text, expected]) => {
    const got = summary(
      understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null }),
    );
    return got === expected ? [] : [`${text}\n  كان: ${expected}\n  صار: ${got}`];
  });
  expect(changed, changed.join("\n")).toEqual([]);
});
