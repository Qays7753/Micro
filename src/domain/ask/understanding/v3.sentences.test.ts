/**
 * جمل أمر النسخة الثالثة (الجزء ب): تُفهم كما في الأمر، وما يجاورها لا يتغير.
 * أي تغيير هنا تغيير مقصود يُراجع سطراً سطراً.
 */
import { expect, it } from "vitest";
import type { AskOperationDraft } from "../conversation.js";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { summary } from "./understandingSummary.js";
import { understandMessage } from "./understand.js";
import {
  V3_MONEY_IN,
  V3_MONEY_IN_NEAR,
  V3_LATE_DEMAND_DEPOSIT,
  V3_LATE_DEMAND_DEPOSIT_NEAR,
  V3_NUMBERS,
  V3_NUMBERS_NEAR,
  V3_PAGE_ACTS,
  V3_PAGE_ACTS_NEAR,
} from "./v3.sentences.fixture.js";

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

it("ب7: الأفعال ذات الصفحة تفتح صفحتها بلا تسجيل، والشخص المسمّى محدد", () => {
  const changed = check(V3_PAGE_ACTS);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب7: الأسئلة والأفعال الخطرة ذات النص المعتمد لا تتغير", () => {
  const changed = check(V3_PAGE_ACTS_NEAR);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب8: «تسعتعش» وعائلتها و«الثلاثين» و«إلا ربع» والمثنى تُقرأ بالفلس الصحيح (الحساب اليدوي أعلى الجدول)", () => {
  const changed = check(V3_NUMBERS);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب8: الأرقام المعروفة والأسئلة لا تتغير", () => {
  const changed = check(V3_NUMBERS_NEAR);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب9: الطلبات المتأخرة سؤالها الخاص، وممن أطالبه سؤاله، وإيداع الصندوق يحفظ مبلغه", () => {
  const changed = check(V3_LATE_DEMAND_DEPOSIT);
  expect(changed, changed.join("\n")).toEqual([]);
});

it("ب9: ما عليّ والتعادل والمتأخرون بالدفع والسحب لا تتغير", () => {
  const changed = check(V3_LATE_DEMAND_DEPOSIT_NEAR);
  expect(changed, changed.join("\n")).toEqual([]);
});

/* ف30 (مرجع الرحلات 2/1/2027): سؤال أثناء تسجيل مفتوح يُجاب، والتسجيل يبقى كما هو. */
const OPEN_EXPENSE: AskOperationDraft = {
  type: "expense",
  amountFils: 10_000,
  unitPriceFils: null,
  quantityMilli: null,
  paidFils: null,
  category: null,
  personName: null,
  itemName: null,
  box: null,
  toBox: null,
  effectiveOn: "2027-01-15",
  timeMinutes: null,
  missing: ["category", "box"],
  guessed: [],
};

function withOpenDraft(text: string): string {
  return summary(
    understandMessage({ text, today: TODAY, names: NAMES, openDraft: OPEN_EXPENSE, lastAnswer: null }),
  );
}

it("ف30: السؤال أثناء تسجيل مفتوح يُجاب ولا يُفهم تعديلاً على البطاقة؛ وكلام التسجيل الناقص يبقى تعديلاً", () => {
  expect(withOpenDraft("قديش رصيدي؟")).toBe("واثق | question | 1");
  expect(withOpenDraft("كم صافي ربحي")).toMatch(/^\S+ \| question \| /u);
  // «كاش» جواب سؤال الصندوق، و«خليها 8» تعديل مبلغ: كما كانت.
  expect(withOpenDraft("كاش")).toMatch(/^واثق \| edit \| /u);
  expect(withOpenDraft("خليها 8")).toMatch(/^واثق \| edit \| /u);
});
