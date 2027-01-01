/**
 * جمل مراجعة الفرق (الإغلاق، البند 7): كُتبت بعد قراءة الكود ومراجعة الفرق كغريب،
 * ومقارنة كل جملة بما كان يفهمه `main`. كل جملة هنا خالفت أثناء المراجعة قاعدة من قواعد الأمر:
 * مبلغ أو شخص أو صندوق أو اتجاه أو تاريخ يظهر كأنه مؤكد، أو تحية تبتلع سؤالاً، أو كلمة
 * تُفهم فعلاً وهي ظرف («حوالي 10 دنانير مصاريف» تحويل!). التوقع جزئي: كل حقل مذكور يُفحص.
 */
import { describe, expect, it } from "vitest";
import type { AskUnderstanding } from "../conversation.js";
import { NAMES, TODAY } from "./hardeningNames.fixture.js";
import { understandMessage } from "./understand.js";

interface Expect {
  kind?: string;
  confident?: boolean;
  ids?: number[];
  special?: string | null;
  ops?: Array<Record<string, unknown>>;
  anyOf?: Expect[];
}

interface Sentence {
  text: string;
  why: string;
  expect: Expect;
}

const SENTENCES: Sentence[] = [
  // «حوالي» ظرف تقريب لا فعل تحويل.
  {
    text: "حوالي 10 دنانير مصاريف",
    why: "«حوالي» تقريب: المصروف 10 ولا يكون تحويلاً واثقاً.",
    expect: { anyOf: [{ ops: [{ type: "expense", amountFils: 10000 }] }, { confident: false }] },
  },
  {
    text: "حوالي 50",
    why: "«حوالي 50» بلا عملية: لا تحويل واثق بمبلغ 50.",
    expect: { anyOf: [{ kind: "unknown" }, { confident: false }] },
  },
  {
    text: "حوالي 10 عالحساب",
    why: "«حوالي 10 عالحساب» لا اتجاه فيها: لا تحويل باتجاه مخمَّن.",
    expect: { confident: false },
  },
  {
    text: "حوالي 50 من الكاش للحساب",
    why: "المصدر والهدف مذكوران: تحويل 50 من الكاش للحساب.",
    expect: { ops: [{ type: "transfer", amountFils: 50000, box: "cash", toBox: "account" }] },
  },
  {
    text: "حوّلي 50 من الكاش للحساب",
    why: "أمر التحويل بمصدره وهدفه: تحويل، أو سؤال؛ لا تحصيل.",
    expect: { anyOf: [{ ops: [{ type: "transfer" }] }, { confident: false }] },
  },
  {
    text: "حوالي كم بيعت",
    why: "«حوالي» كلمة معروفة: سؤال المبيعات واثق.",
    expect: { ids: [85], confident: true },
  },
  // الإرجاع أمر وقع، لا نفي ولا وعد.
  {
    text: "رجعت لرنا 5",
    why: "ردّ المال لزبون: يوجَّه إلى صفحة المرتجعات.",
    expect: { special: "return", ops: [] },
  },
  {
    text: "لسا ما رجعت له",
    why: "منفي: لم يُرجع شيء، فلا يوجَّه إلى المرتجعات كأنه أمر.",
    expect: { special: null, ops: [] },
  },
  {
    text: "ما رجعت لرنا",
    why: "منفي: لا أمر إرجاع.",
    expect: { special: null, ops: [] },
  },
  {
    text: "لما برجع لرنا",
    why: "لم يقع بعد: لا أمر إرجاع.",
    expect: { special: null, ops: [] },
  },
  // التحية لا تبتلع سؤالاً.
  {
    text: "كيفك كم بيعت",
    why: "تحية ثم سؤال المبيعات: يُجاب عن السؤال.",
    expect: { ids: [85] },
  },
  {
    text: "كيفك",
    why: "التحية وحدها تحية.",
    expect: { kind: "smalltalk" },
  },
  // بيت الصاحب.
  {
    text: "اجار البيت 10",
    why: "«أجار البيت» مصروف إيجار لا سحب شخصي.",
    expect: { ops: [{ type: "expense", category: "rent", amountFils: 10000 }] },
  },
  {
    text: "مصروف بيت 20",
    why: "«مصروف البيت» سحب شخصي.",
    expect: { ops: [{ type: "withdrawal", amountFils: 20000 }] },
  },
  {
    text: "اخذت مصروف البيت 50 من الكاش",
    why: "«اخذت مصروف البيت» سحب شخصي من الكاش، واثق.",
    expect: { confident: true, ops: [{ type: "withdrawal", amountFils: 50000, box: "cash" }] },
  },
  {
    text: "بيتي كم",
    why: "«بيتي كم» ليست سؤال السحوبات الشخصية.",
    expect: { anyOf: [{ confident: false }, { ops: [], ids: [] }] },
  },
  // «اخذ» المجرّدة بلا منتج غامضة.
  {
    text: "اخذ 10",
    why: "«اخذ 10» بلا منتج ولا شخص: لا يُخمَّن مصروفاً.",
    expect: { ops: [] },
  },
  {
    text: "اخذ سامر 10",
    why: "«اخذ سامر 10»: لا يُخمَّن مصروفاً لسامر.",
    expect: { ops: [] },
  },
  {
    text: "سامر اخذ 10",
    why: "«سامر اخذ 10» بلا منتج: سلفة أم بيع؟ لا يُخمَّن بيعاً.",
    expect: { ops: [] },
  },
  {
    text: "سامر اخذ كيكة بالدين ب 12",
    why: "«اخذ» بمنتج: الزبون أخذ المنتج، فبيع بالدين.",
    expect: { ops: [{ type: "sale", amountFils: 12000, personName: "سامر" }] },
  },
  // «أعلى» بين أكبر نوع وزيادة.
  {
    text: "شو اعلى مصروف",
    why: "«أعلى مصروف» أكبر نوع مصروف (س30).",
    expect: { ids: [30] },
  },
  {
    text: "ليش المصاريف أعلى من الشهر الماضي",
    why: "«أعلى من الشهر الماضي» زيادة (س31).",
    expect: { ids: [31] },
  },
  // اتجاه التحويل.
  {
    text: "للكاش حولت 10 من الحساب",
    why: "المصدر الحساب («من الحساب») والهدف الكاش («للكاش»).",
    expect: { ops: [{ type: "transfer", amountFils: 10000, box: "account", toBox: "cash" }] },
  },
  {
    text: "حولت 10 من الحساب للحساب",
    why: "مصدر وهدف واحد: يُسأل عن الهدف ولا يُعرض تحويل من صندوق إلى نفسه.",
    expect: { ops: [{ type: "transfer", box: "account", toBox: null }] },
  },
  // يوم بلا شهر.
  {
    text: "صرفت 10 يوم 12",
    why: "«يوم 12» (اليوم 15): المصروف يوم 2027-01-12، لا اليوم بصمت.",
    expect: { ops: [{ type: "expense", amountFils: 10000, effectiveOn: "2027-01-12" }] },
  },
  {
    text: "صرفت 10 يوم 20",
    why: "«يوم 20» بعد اليوم: الشهر مُستنتج (الشهر الماضي) فيُعلَّم «تأكّد منه».",
    expect: { ops: [{ type: "expense", effectiveOn: "2026-12-20", guessed: ["date"] }] },
  },
  {
    text: "دفعت 10 تاريخ 12",
    why: "«تاريخ 12» يوم 12 من هذا الشهر.",
    expect: { ops: [{ type: "expense", amountFils: 10000, effectiveOn: "2027-01-12" }] },
  },
  // كلمة معروفة.
  {
    text: "اقرب موعد عليّ ادفعه",
    why: "«أقرب موعد» كلمة معروفة: دفع الموعد واثق.",
    expect: { confident: true, ops: [{ type: "pay_schedule" }] },
  },
  {
    text: "شلونك",
    why: "«شلونك» تحية لا سؤال عن الوضع المالي.",
    expect: { kind: "smalltalk" },
  },
];

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** حقل واحد متوقع في عملية: «guessed» و«missing» احتواءً، وغيرهما مساواة. */
function fieldProblem(
  op: Record<string, unknown>,
  index: number,
  field: string,
  value: unknown,
): string | null {
  if (field === "guessed" || field === "missing") {
    const list = (op[field] as string[] | undefined) ?? [];
    return (value as string[]).some(name => !list.includes(name)) ? `op${index}.${field}` : null;
  }
  return sameJson(op[field], value) ? null : `op${index}.${field} ${JSON.stringify(op[field])}`;
}

/** العمليات المتوقعة: عددها وحقول كل واحدة. */
function operationProblems(got: AskUnderstanding, wanted: ReadonlyArray<Record<string, unknown>>): string[] {
  if (got.operations.length !== wanted.length) return [`operations ${got.operations.length}`];
  return wanted.flatMap((fields, index) => {
    const op: Record<string, unknown> = { ...got.operations[index] };
    return Object.entries(fields)
      .map(([field, value]) => fieldProblem(op, index, field, value))
      .filter((problem): problem is string => problem !== null);
  });
}

/** مشاكل توقع واحد؛ «guessed» و«missing» تُفحص احتواءً. */
function problemsOf(got: AskUnderstanding, want: Expect): string[] {
  const problems: string[] = [];
  if (want.kind !== undefined && got.kind !== want.kind) problems.push(`kind ${got.kind}`);
  if (want.confident !== undefined && got.confident !== want.confident)
    problems.push(`confident ${got.confident}`);
  if (want.ids && want.ids.some(id => !got.questionIds.includes(id)))
    problems.push(`ids [${got.questionIds}]`);
  if (want.special !== undefined && (got.special ?? null) !== want.special)
    problems.push(`special ${got.special ?? "none"}`);
  if (want.ops) problems.push(...operationProblems(got, want.ops));
  return problems;
}

function check(got: AskUnderstanding, want: Expect): string[] {
  if (!want.anyOf) return problemsOf(got, want);
  const attempts = want.anyOf.map(alternative => problemsOf(got, alternative));
  return attempts.find(attempt => attempt.length === 0) ?? attempts[0] ?? ["no alternative"];
}

describe("مراجعة الفرق: جمل خالفت قواعد الأمر أثناء المراجعة", () => {
  it.each(SENTENCES)("$text — $why", sentence => {
    const got = understandMessage({
      text: sentence.text,
      today: TODAY,
      names: NAMES,
      openDraft: null,
      lastAnswer: null,
    });
    expect(check(got, sentence.expect), JSON.stringify(got.operations)).toEqual([]);
  });

  it("قائمة الجمل بلا تكرار", () => {
    expect(new Set(SENTENCES.map(sentence => sentence.text)).size).toBe(SENTENCES.length);
  });
});
