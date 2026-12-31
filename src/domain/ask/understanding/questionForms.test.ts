/**
 * اختبار ف4: عشر صيغ لكل سؤال من الأسئلة الـ92 (920 صيغة) في ملف بيانات.
 * المفهوم: نتيجة «سؤال» واثقة، وفيها رقم السؤال، وكل ما يحتاجه السؤال من مدخلات ممتلئ.
 * المطلوب: 95% مفهومة على الأقل، وصفر جواب واثق عن سؤال آخر.
 */
import formsJson from "./questionForms.fixture.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { ASK_QUESTIONS, type AskQuestion, type AskQuestionNeed } from "../questions.js";
import type { AskNamesResponse, AskReportParams, AskFilter } from "../contract.js";
import type { AskUnderstanding } from "../conversation.js";
import { understandMessage } from "./understand.js";
import { NAMES } from "./sentences.fixture.js";

interface Forms {
  id: number;
  forms: string[];
}

const DATA = formsJson as { today: string; questions: Forms[] };
const BY_ID = new Map<number, AskQuestion>(ASK_QUESTIONS.map(question => [question.id, question]));

type Piece = { filter: AskFilter; params: AskReportParams };

/** هل امتلأ ما يحتاجه السؤال؟ */
export function needFilled(need: AskQuestionNeed, piece: Piece): boolean {
  switch (need) {
    case "category":
      return piece.filter.category !== undefined;
    case "personName":
      return piece.params.personName !== undefined;
    case "personOrOrder":
      return piece.params.personName !== undefined || piece.params.orderNumber !== undefined;
    case "productId":
      return piece.params.productId !== undefined;
    case "componentName":
      return piece.params.componentName !== undefined;
    case "newPriceFils":
      return piece.params.newPriceFils !== undefined;
    case "markupCenti":
      return piece.params.markupCenti !== undefined;
  }
}

interface Attempt {
  id: number;
  form: string;
  kind: string;
  ids: number[];
  confident: boolean;
  choice: string | null;
  unread: string[];
  understood: boolean;
  wrong: boolean;
}

/** خيار «أي سؤال» يعرض السؤال المقصود بين خياراته. */
function askedAbout(understanding: AskUnderstanding, id: number): boolean {
  return (
    understanding.choice?.reason === "which_question" &&
    understanding.choice.options.some(option => option.understanding.questionIds.includes(id))
  );
}

/** واثق بلا حق: رقم سؤال آخر، أو خيار «أي سؤال» لا يحوي السؤال المقصود. */
function wrongAbout(understanding: AskUnderstanding, id: number): boolean {
  return (
    understanding.confident &&
    understanding.kind === "question" &&
    understanding.questionIds.length > 0 &&
    !understanding.questionIds.includes(id) &&
    !askedAbout(understanding, id)
  );
}

function attempt(id: number, form: string, names: AskNamesResponse): Attempt {
  const got = understandMessage({ text: form, today: DATA.today, names, openDraft: null, lastAnswer: null });
  const question = BY_ID.get(id);
  const asked = askedAbout(got, id);
  const needs = question?.needs ?? [];
  const understood =
    got.kind === "question" &&
    got.confident &&
    (got.questionIds.includes(id) || asked) &&
    needs.every(need => needFilled(need, got));
  const wrong = wrongAbout(got, id);
  return {
    id,
    form,
    kind: got.kind,
    ids: got.questionIds,
    confident: got.confident,
    choice: got.choice?.reason ?? null,
    unread: got.unread,
    understood,
    wrong,
  };
}

function line(attempted: Attempt): string {
  return `${attempted.id} | ${attempted.kind} [${attempted.ids}] c=${attempted.confident} ${attempted.choice ?? ""} unread=${attempted.unread.join(",")} | ${attempted.form}`;
}

describe("عشر صيغ لكل سؤال (920)", () => {
  const attempts = DATA.questions.flatMap(question =>
    question.forms.map(form => attempt(question.id, form, NAMES)),
  );

  it("صفر جواب واثق عن سؤال آخر", () => {
    const wrong = attempts.filter(attempted => attempted.wrong);
    expect(wrong.length, wrong.map(line).join("\n")).toBe(0);
  });

  it("95% مفهومة على الأقل", () => {
    const understood = attempts.filter(attempted => attempted.understood).length;
    const missing = attempts.filter(attempted => !attempted.understood);
    const ratio = understood / attempts.length;
    expect(
      ratio,
      `understood ${understood}/${attempts.length}\n${missing.map(line).join("\n")}`,
    ).toBeGreaterThanOrEqual(0.95);
  });

  it("كل سؤال له عشر صيغ، والعدد 920", () => {
    expect(attempts.length).toBe(920);
    for (const question of DATA.questions) expect(question.forms.length, `س${question.id}`).toBe(10);
  });
});
