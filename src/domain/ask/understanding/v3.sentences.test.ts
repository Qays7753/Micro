/**
 * جمل أمر النسخة الثالثة (الجزء ب): تُفهم كما في الأمر، وما يجاورها لا يتغير.
 * أي تغيير هنا تغيير مقصود يُراجع سطراً سطراً.
 */
import { expect, it } from "vitest";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { summary } from "./understandingSummary.js";
import { understandMessage } from "./understand.js";
import { V3_MONEY_IN, V3_MONEY_IN_NEAR } from "./v3.sentences.fixture.js";

function check(rows: readonly (readonly [string, string])[]): string[] {
  return rows.flatMap(([text, expected]) => {
    const got = summary(
      understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer: null }),
    );
    return got === expected ? [] : [`${text}\n  كان المتوقع: ${expected}\n  صار: ${got}`];
  });
}

it("ب6: المال الداخل من زبون ليس مصروفاً، والعربون دفعة مقدمة لطلب، والسعر يبقى سعراً", () => {
  const changed = check(V3_MONEY_IN);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب6: ما يجاور القاعدة لا يتغير (سحب، شراء، بيع، سؤال، وجمل متفق عليها)", () => {
  const changed = check(V3_MONEY_IN_NEAR);
  expect(changed, changed.join("\n")).toEqual([]);
});
