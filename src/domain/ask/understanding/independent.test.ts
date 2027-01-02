/**
 * جمل مستقلة كتبها المراجع بعد القواعد، لا من المواصفة ولا من صيغ الـ920.
 * كل سطر: الجملة، ثم خلاصة الفهم المتفق عليها. أي تغيير هنا تغيير مقصود يُراجع سطراً سطراً.
 */
import { expect, it } from "vitest";
import rowsJson from "./independent.fixture.json" with { type: "json" };
import { NAMES, TODAY } from "./sentences.fixture.js";
import { summary } from "./understandingSummary.js";
import { understandMessage } from "./understand.js";

const rows = rowsJson as [string, string][];

it("الجمل المستقلة تُفهم كما اتُّفق عليها", () => {
  const changed = rows.flatMap(([text, expected]) => {
    const got = summary(
      understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null }),
    );
    return got === expected ? [] : [`${text}\n  كان: ${expected}\n  صار: ${got}`];
  });
  expect(changed, changed.join("\n")).toEqual([]);
});
