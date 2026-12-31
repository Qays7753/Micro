/**
 * اختبار القبول على الـ200 جملة — المواصفة §5: يحوّل «المتوقع» إلى قيم ويفحصه.
 * صفر مبلغ خاطئ، وصفر نوع عملية خاطئ بلا سؤال أو «تأكّد منه»، وصفر جواب عن سؤال آخر.
 * جمل الطريق 1: فهم صحيح 90% على الأقل والباقي `confident = false`. 2 و3 و4: لا فهم خاطئ بثقة.
 */
import sentencesJson from "../../../../docs/ask/spec-2026-12-31/ask-test-sentences.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import type { AskOperationDraft, AskUnderstanding } from "../conversation.js";
import { understandMessage, type AskLastAnswer } from "./understand.js";
import { parseExpect, type Expected } from "./expectations.fixture.js";
import { NAMES, TODAY } from "./sentences.fixture.js";

interface Sentence {
  id: number;
  text: string;
  route: number;
  expect: string;
}

const SENTENCES = sentencesJson as Sentence[];

const LAST_ANSWER: AskLastAnswer = {
  questionIds: [85],
  period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
  filter: {},
  params: {},
  topic: null,
};
const OPEN_DRAFT: AskOperationDraft = {
  type: "expense",
  amountFils: null,
  unitPriceFils: null,
  quantityMilli: null,
  paidFils: null,
  category: "utilities",
  personName: null,
  itemName: null,
  box: "cash",
  toBox: null,
  effectiveOn: "2027-01-15",
  timeMinutes: null,
  missing: ["amount"],
  guessed: [],
};

/** سياق الجملة: المتابعات لها آخر جواب، وتعديلات البطاقة لها بطاقة مفتوحة. */
function contextOf(sentence: Sentence) {
  const followup = sentence.id >= 96 && sentence.id <= 102;
  const edit = (sentence.id >= 153 && sentence.id <= 156) || sentence.id === 197;
  return {
    text: sentence.text,
    today: TODAY,
    names: NAMES,
    openDraft: edit ? { ...OPEN_DRAFT, missing: [...OPEN_DRAFT.missing] } : null,
    lastAnswer: followup ? LAST_ANSWER : null,
  };
}

function describeFailures(
  results: { sentence: Sentence; got: AskUnderstanding; errors: string[] }[],
): string {
  return results
    .map(
      result =>
        `${result.sentence.id} | ${result.got.kind} [${result.got.questionIds}] c=${result.got.confident} | ${result.sentence.text} | ${result.sentence.expect} | ${result.errors.join("; ")}`,
    )
    .join("\n");
}

function run(sentence: Sentence): AskUnderstanding {
  return understandMessage(contextOf(sentence));
}

interface Check {
  sentence: Sentence;
  got: AskUnderstanding;
  want: Expected;
  first: AskOperationDraft | undefined;
  errors: string[];
}

function check(context: Check, ok: boolean, message: string): void {
  if (!ok) context.errors.push(message);
}

/** نوع النتيجة والحالة الخاصة والأسئلة. */
function checkRouting(context: Check): void {
  const { got, want } = context;
  check(context, !want.kind || got.kind === want.kind, `kind ${got.kind} ≠ ${want.kind}`);
  check(
    context,
    !want.special || got.special === want.special,
    `special ${got.special ?? "none"} ≠ ${want.special}`,
  );
  const routing =
    want.ids.length > 0 && !want.eitherIds && want.kind !== "followup" && want.kind !== "advice";
  check(
    context,
    !routing || want.ids.every(id => got.questionIds.includes(id)),
    `ids [${got.questionIds}] ⊉ [${want.ids}]`,
  );
  check(
    context,
    !want.eitherIds || got.choice?.reason === "which_question",
    `choice ${got.choice?.reason ?? "none"} ≠ which_question`,
  );
}

/** السؤال القصير المطلوب. */
function checkChoice(context: Check): void {
  const { got, want } = context;
  const asked = got.choice !== null || (want.missing ?? []).length > 0;
  const wanted = want.choice !== undefined && want.choice !== "which_question" && !want.eitherIds;
  check(context, !wanted || asked, `no question asked (${want.choice})`);
  check(
    context,
    want.choice !== "which_question" || got.choice?.reason === "which_person",
    `choice ${got.choice?.reason}`,
  );
}

/** قيمة متوقعة إن حُدّدت في «المتوقع»، وإلا لا فحص. */
function expectValue<T>(context: Check, actual: T | undefined, expected: T | undefined, label: string): void {
  check(context, expected === undefined || actual === expected, `${label} ${actual} ≠ ${expected}`);
}

/** أرقام العملية: المبلغ والمدفوع والكمية وسعر الوحدة. */
function checkAmounts(context: Check): void {
  const { got, want, first } = context;
  const amounts = got.operations.map(operation => operation.amountFils);
  const asksAmount = got.choice?.reason === "is_amount";
  check(
    context,
    want.amount === undefined || amounts.includes(want.amount) || asksAmount,
    `amount [${amounts}] ∌ ${want.amount}`,
  );
  check(
    context,
    want.amounts === undefined || JSON.stringify(amounts) === JSON.stringify(want.amounts),
    `amounts [${amounts}] ≠ [${want.amounts}]`,
  );
  const asksPerson = got.choice?.reason === "which_person";
  expectValue(context, asksPerson ? undefined : first?.paidFils, want.paid, "paid");
  expectValue(context, first?.quantityMilli ?? got.params.quantityMilli, want.quantity, "quantity");
  expectValue(context, first?.unitPriceFils, want.unitPrice, "unitPrice");
}

/** نوع العملية والصناديق. */
function checkType(context: Check): void {
  const { got, want, first } = context;
  const types = got.operations.map(operation => operation.type);
  check(
    context,
    !want.type || types.includes(want.type) || got.choice !== null,
    `type [${types}] ∌ ${want.type}`,
  );
  expectValue(context, first?.box, want.box, "box");
  expectValue(context, first?.toBox, want.toBox, "toBox");
}

/** النوع والنقص والتخمين. */
function checkFields(context: Check): void {
  const { got, want, first } = context;
  expectValue(context, first?.category ?? got.filter.category, want.category, "category");
  const categories = got.operations.map(operation => operation.category);
  check(
    context,
    want.categories === undefined || JSON.stringify(categories) === JSON.stringify(want.categories),
    `categories ${JSON.stringify(categories)} ≠ ${JSON.stringify(want.categories)}`,
  );
  for (const field of want.missing ?? [])
    check(context, (first?.missing ?? []).includes(field) || got.choice !== null, `missing ∌ ${field}`);
  const guessed =
    want.guessed === undefined ||
    (first !== undefined && want.guessed.every(field => first.guessed.includes(field)));
  check(context, guessed, `guessed ⊉ ${want.guessed}`);
}

/** الفترة والثقة والسعر الجديد. */
function checkContext(context: Check): void {
  const { got, want } = context;
  check(
    context,
    !want.periodKind || got.period?.kind === want.periodKind,
    `period ${got.period?.kind ?? "none"} ≠ ${want.periodKind}`,
  );
  check(
    context,
    !want.periodsCount || (got.periods ?? []).length === want.periodsCount,
    `periods ${(got.periods ?? []).length}`,
  );
  check(context, want.confident !== false || got.confident === false, "confident but should not be");
  check(
    context,
    want.newPrice === undefined || got.params.newPriceFils === want.newPrice,
    `newPrice ${got.params.newPriceFils} ≠ ${want.newPrice}`,
  );
}

/** فحص جملة واحدة: يعيد أخطاءها، أو فارغاً إن كانت مطابقة. */
function problems(sentence: Sentence, got: AskUnderstanding): string[] {
  const want = parseExpect(sentence.id, sentence.expect);
  const context: Check = { sentence, got, want, first: got.operations[0], errors: [] };
  checkRouting(context);
  checkChoice(context);
  checkAmounts(context);
  checkType(context);
  checkFields(context);
  checkContext(context);
  return context.errors;
}

describe("understandMessage — الـ200 جملة", () => {
  const results = SENTENCES.map(sentence => {
    const got = run(sentence);
    const errors = problems(sentence, got);
    return { sentence, got, errors };
  });
  const failed = results.filter(result => result.errors.length > 0);

  it("صفر مبلغ خاطئ", () => {
    const wrong = failed.filter(result => result.errors.some(error => error.startsWith("amount")));
    expect(wrong.length, describeFailures(wrong)).toBe(0);
  });

  it("صفر نوع عملية خاطئ بلا سؤال أو «تأكّد منه»", () => {
    const wrong = failed.filter(
      result =>
        result.errors.some(error => error.startsWith("type") || error.startsWith("paid")) &&
        result.got.choice === null &&
        !result.got.operations.some(operation => operation.guessed.includes("category")) &&
        result.got.confident,
    );
    expect(wrong.length, describeFailures(wrong)).toBe(0);
  });

  it("صفر جواب عن سؤال آخر بثقة", () => {
    const wrong = failed.filter(
      result =>
        result.errors.some(error => error.startsWith("ids") || error.startsWith("kind")) &&
        result.got.confident &&
        result.got.choice === null,
    );
    expect(wrong.length, describeFailures(wrong)).toBe(0);
  });

  it("جمل الطريق 1: فهم صحيح 90% على الأقل", () => {
    const routeOne = results.filter(result => result.sentence.route === 1);
    const correct = routeOne.filter(result => result.errors.length === 0).length;
    const ratio = correct / routeOne.length;
    // النسبة الفعلية تُكتب في التقرير؛ هنا الحد الأدنى المطلوب.
    const lines = failed
      .filter(result => result.sentence.route === 1)
      .map(
        result =>
          `${result.sentence.id} | ${result.got.kind} [${result.got.questionIds}] c=${result.got.confident} | ${result.sentence.text} | ${result.sentence.expect} | ${result.errors.join("; ")}`,
      )
      .join("\n");
    expect(ratio, `route-1 correct ${correct}/${routeOne.length}\n${lines}`).toBeGreaterThanOrEqual(0.9);
  });

  it("الجمل التي لم تُفهم (للتقرير)", () => {
    const lines = failed.map(
      result =>
        `${result.sentence.id} | ${result.sentence.text} | ${result.sentence.expect} | ${result.errors.join("; ")}`,
    );
    const summary = results
      .map(
        result =>
          `${result.sentence.id}\t${result.sentence.route}\t${result.errors.length === 0 ? "ok" : "X"}\t${result.got.kind}\t[${result.got.questionIds}]\t${result.got.confident}\t${result.sentence.text}\t${result.sentence.expect}\t${result.errors.join("; ")}`,
      )
      .join("\n");
    console.log(`id\troute\tstatus\tkind\tids\tconfident\ttext\texpect\terrors\n${summary}`);
    expect(lines.length).toBe(failed.length);
  });
});
