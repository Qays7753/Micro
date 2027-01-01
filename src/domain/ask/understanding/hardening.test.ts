/**
 * جمل التقوية — البندان 1 و2 من أمر 1/1/2027.
 * الـ400 جملة (150 تسجيلاً، و150 سؤالاً، و60 متابعة، و40 تُرفض أو يُسأل عنها) كُتبت قبل أي
 * تغيير في الكود، وكل واحدة مع نتيجتها المتوقعة وسببها. الـ100 الجملة الأخيرة لم تُضبط
 * القواعد عليها. التوقع جزئي: كل حقل مذكور يُفحص، وما لم يُذكر لا يُفحص.
 *
 * التصنيف: «مفهومة» (كل الفحوص ناجحة)، أو «خاطئة واثقة» (حقل مالي مهم مختلف والنتيجة
 * معروضة كأنها مؤكدة: بلا سؤال ولا «تأكّد منه») وهي الممنوعة، أو «أخرى» (رفض أو سؤال
 * زائد عن اللزوم).
 */
import { describe, expect, it } from "vitest";
import type { AskOperationDraft, AskUnderstanding } from "../conversation.js";
import recordJson from "./hardening.record.json" with { type: "json" };
import questionJson from "./hardening.question.json" with { type: "json" };
import followupJson from "./hardening.followup.json" with { type: "json" };
import refuseJson from "./hardening.refuse.json" with { type: "json" };
import unseenJson from "./hardening.unseen.json" with { type: "json" };
import { LASTS, NAMES, OPENS, TODAY } from "./hardeningNames.fixture.js";
import { understandMessage } from "./understand.js";

type Group = "record" | "question" | "followup" | "refuse";

interface Expect {
  kind?: string;
  confident?: boolean;
  ids?: number[];
  exactIds?: boolean;
  period?: { kind: string; from?: string | null; to?: string };
  periodsCount?: number;
  filter?: Record<string, unknown>;
  params?: Record<string, unknown>;
  choice?: string | null;
  special?: string | null;
  ops?: Array<Record<string, unknown>>;
  compare?: boolean | { kind: string; from?: string | null; to?: string };
  unread?: string[];
  anyOf?: Expect[];
}

interface Sentence {
  id: number;
  group: Group;
  text: string;
  why: string;
  last?: string;
  open?: string;
  expect: Expect;
}

const SENTENCES: Sentence[] = [
  ...(recordJson as unknown as Sentence[]),
  ...(questionJson as unknown as Sentence[]),
  ...(followupJson as unknown as Sentence[]),
  ...(refuseJson as unknown as Sentence[]),
];
const UNSEEN = unseenJson as unknown as Sentence[];

/** الحقول التي يغير خطؤها المال المحفوظ أو الرقم المعروض. */
const CRITICAL_OP_FIELDS = [
  "type",
  "amountFils",
  "paidFils",
  "quantityMilli",
  "unitPriceFils",
  "box",
  "toBox",
  "personName",
  "category",
  "effectiveOn",
] as const;

interface Problem {
  critical: boolean;
  message: string;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function checkPeriod(
  label: string,
  got: { kind: string; from?: string | null; to?: string | null } | null,
  want: NonNullable<Expect["period"]>,
): Problem[] {
  if (
    !got ||
    got.kind !== want.kind ||
    (want.from !== undefined && got.from !== want.from) ||
    (want.to !== undefined && got.to !== want.to)
  )
    return [
      {
        critical: true,
        message: `${label} ${got ? `${got.kind} ${got.from ?? ""}..${got.to}` : "none"} ≠ ${want.kind} ${want.from ?? ""}..${want.to ?? ""}`,
      },
    ];
  return [];
}

function checkPartial(label: string, got: Record<string, unknown>, want: Record<string, unknown>): Problem[] {
  return Object.entries(want)
    .filter(([key, value]) => !sameJson(got[key], value))
    .map(([key, value]) => ({
      critical: true,
      message: `${label}.${key} ${JSON.stringify(got[key])} ≠ ${JSON.stringify(value)}`,
    }));
}

/** يفحص نتيجة واحدة مقابل توقع واحد. */
/** النوع: والخطأ حرج إن فُقد تسجيل أو ظهر تسجيل بلا أمر. */
function kindProblem(got: AskUnderstanding, want: Expect): Problem | null {
  if (want.kind === undefined || got.kind === want.kind) return null;
  const lost =
    (want.kind === "record" && got.operations.length === 0) ||
    (got.kind === "record" && want.kind !== "record" && got.operations.length > 0);
  return { critical: lost, message: `kind ${got.kind} ≠ ${want.kind}` };
}

/** الثقة المتوقعة: حرج أن يُعرض المؤكد كذلك، وغير حرج ألا يُعرض. */
function confidenceProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const problems: Problem[] = [];
  if (want.confident === false && got.confident)
    problems.push({ critical: true, message: "confident but should not be" });
  if (want.confident === true && !got.confident)
    problems.push({ critical: false, message: "not confident but should be" });
  return problems;
}

/** الخيار: سببه المتوقع، وعدم عرضه مع فهم واثق. */
function choiceProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const problems: Problem[] = [];
  if (want.choice !== undefined && (got.choice?.reason ?? null) !== want.choice) {
    problems.push({
      critical: want.choice !== null,
      message: `choice ${got.choice?.reason ?? "none"} ≠ ${want.choice ?? "none"}`,
    });
  }
  // العرض يُظهر الخيار للمستخدم فقط عندما يكون الفهم غير واثق؛ واثق مع خيار اسم = اسم مختار بصمت.
  if (got.choice !== null && got.choice.reason !== "which_question" && got.confident)
    problems.push({ critical: true, message: `choice ${got.choice.reason} مع عرض واثق` });
  return problems;
}

/** الحالة الخاصة: حرج الخلاف إن نُفِّذت عملية بمبلغ معها. */
function specialProblem(got: AskUnderstanding, want: Expect): Problem | null {
  if (want.special === undefined || got.special === want.special) return null;
  const executed =
    got.confident && got.operations.length > 0 && got.operations.some(op => op.amountFils !== null);
  return { critical: executed, message: `special ${got.special ?? "none"} ≠ ${want.special ?? "none"}` };
}

/** النوع والثقة والخيار والحالة الخاصة. */
function identityProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const kind = kindProblem(got, want);
  const special = specialProblem(got, want);
  return [
    ...(kind ? [kind] : []),
    ...confidenceProblems(got, want),
    ...choiceProblems(got, want),
    ...(special ? [special] : []),
  ];
}

/** أرقام الأسئلة وفترتها وتعدد فتراتها. */
function idsAndPeriodProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const problems: Problem[] = [];
  if (want.ids) {
    const missing = want.ids.filter(id => !got.questionIds.includes(id));
    const extra = want.exactIds ? got.questionIds.filter(id => !want.ids?.includes(id)) : [];
    if (missing.length > 0 || extra.length > 0)
      problems.push({ critical: true, message: `ids [${got.questionIds}] ⊉ [${want.ids}]` });
  }
  if (want.period) problems.push(...checkPeriod("period", got.period, want.period));
  if (want.periodsCount !== undefined && (got.periods ?? []).length !== want.periodsCount)
    problems.push({
      critical: true,
      message: `periods ${(got.periods ?? []).length} ≠ ${want.periodsCount}`,
    });
  return problems;
}

/** المقارنة المتوقعة: وجودها، أو فترتها. */
function compareProblem(got: AskUnderstanding, wanted: Expect["compare"]): Problem | null {
  const ok =
    wanted === true
      ? got.compare !== null
      : typeof got.compare === "object" &&
        got.compare !== null &&
        typeof wanted === "object" &&
        checkPeriod("compare", got.compare, wanted).length === 0;
  return ok ? null : { critical: true, message: `compare ${JSON.stringify(got.compare)} ≠ ${JSON.stringify(wanted)}` };
}

/** أرقام الأسئلة وفترتها وتصفيتها ومدخلاتها ومقارنتها. */
function questionProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const problems = idsAndPeriodProblems(got, want);
  if (want.filter)
    problems.push(...checkPartial("filter", got.filter as Record<string, unknown>, want.filter));
  if (want.params)
    problems.push(...checkPartial("params", got.params as Record<string, unknown>, want.params));
  if (want.compare !== undefined) {
    const problem = compareProblem(got, want.compare);
    if (problem) problems.push(problem);
  }
  return problems;
}

/** حقل واحد متوقع في عملية: الناقص والمستنتج قائمتان، وغيرهما قيمة مباشرة. */
function operationFieldProblem(
  op: AskUnderstanding["operations"][number],
  index: number,
  field: string,
  value: unknown,
): Problem | null {
  const actual = (op as unknown as Record<string, unknown>)[field];
  if (field === "missing" || field === "guessed") {
    const list = (field === "missing" ? op.missing : op.guessed) as string[];
    const required = value as string[];
    const absent = required.filter(name => !list.includes(name));
    if (absent.length > 0)
      return { critical: true, message: `op${index}.${field} ∌ [${absent}] (${JSON.stringify(list)})` };
    const extra = field === "missing" ? list.filter(name => !required.includes(name)) : [];
    return extra.length > 0 ? { critical: false, message: `op${index}.${field} ⊃ [${extra}]` } : null;
  }
  if (sameJson(actual, value)) return null;
  const critical = (CRITICAL_OP_FIELDS as readonly string[]).includes(field);
  return { critical, message: `op${index}.${field} ${JSON.stringify(actual)} ≠ ${JSON.stringify(value)}` };
}

/** العمليات المتوقعة والكلمات غير المقروءة. */
function operationProblems(got: AskUnderstanding, want: Expect): Problem[] {
  const problems: Problem[] = [];
  if (want.ops) {
    if (got.operations.length !== want.ops.length)
      problems.push({ critical: true, message: `operations ${got.operations.length} ≠ ${want.ops.length}` });
    want.ops.forEach((fields, index) => {
      const op = got.operations[index];
      if (!op) return;
      for (const [field, value] of Object.entries(fields)) {
        const problem = operationFieldProblem(op, index, field, value);
        if (problem) problems.push(problem);
      }
    });
  }
  for (const word of want.unread ?? [])
    if (!got.unread.includes(word))
      problems.push({ critical: false, message: `unread ∌ ${word} (${got.unread.join(",")})` });
  return problems;
}

function problemsOf(got: AskUnderstanding, want: Expect): Problem[] {
  return [
    ...identityProblems(got, want),
    ...questionProblems(got, want),
    ...operationProblems(got, want),
  ];
}

/** يفحص مقابل التوقع أو أي بديل منه. يعيد مشاكله إن فشل كل البدائل. */
function check(got: AskUnderstanding, want: Expect): Problem[] {
  if (!want.anyOf) return problemsOf(got, want);
  const attempts = want.anyOf.map(alternative => problemsOf(got, alternative));
  const passed = attempts.find(attempt => attempt.length === 0);
  if (passed) return [];
  // إن نجح بديل في الحقول المهمة وفشل في الثانوية فقط، فالفشل ثانوي.
  const softOnly = attempts.find(attempt => attempt.every(problem => !problem.critical));
  return (softOnly ?? attempts[0] ?? [{ critical: false, message: "no alternative" }]).map(problem =>
    problem.critical ? problem : { ...problem, message: `anyOf: ${problem.message}` },
  );
}

export interface Scored {
  sentence: Sentence;
  got: AskUnderstanding;
  problems: Problem[];
  status: "ok" | "wrong_certain" | "other";
}

export function score(sentences: readonly Sentence[]): Scored[] {
  return sentences.map(sentence => {
    const got = understandMessage({
      text: sentence.text,
      today: TODAY,
      names: NAMES,
      openDraft: sentence.open ? ({ ...OPENS[sentence.open] } as AskOperationDraft) : null,
      lastAnswer: sentence.last ? (LASTS[sentence.last] ?? null) : null,
    });
    const problems = check(got, sentence.expect);
    const certain =
      got.confident &&
      (got.choice === null || got.choice.reason === "which_question") &&
      problems.some(problem => problem.critical);
    return {
      sentence,
      got,
      problems,
      status: problems.length === 0 ? "ok" : certain ? "wrong_certain" : "other",
    };
  });
}

function line(result: Scored): string {
  const { sentence, got, problems } = result;
  const ops = got.operations
    .map(
      op =>
        `${op.type} ${op.amountFils}/${op.paidFils} ${op.personName ?? "-"} ${op.category ?? "-"} ${op.box ?? "-"} ${op.effectiveOn ?? "-"} m[${op.missing}] g[${op.guessed}]`,
    )
    .join(" + ");
  return `${sentence.id} ${result.status} | ${got.kind} [${got.questionIds}] c=${got.confident} ${got.choice ? `choice=${got.choice.reason}` : ""} ${got.special ?? ""} p=${got.period ? `${got.period.kind}:${got.period.from}..${got.period.to}` : "-"} f=${JSON.stringify(got.filter)} | ${ops} | ${sentence.text} | ${sentence.why} | ${problems.map(problem => `${problem.critical ? "!" : "~"}${problem.message}`).join("; ")}`;
}

export interface GroupScore {
  group: string;
  total: number;
  ok: number;
  wrongCertain: number;
  other: number;
}

export function groupScores(results: readonly Scored[]): GroupScore[] {
  const groups = [...new Set(results.map(result => result.sentence.group))];
  return groups.map(group => {
    const mine = results.filter(result => result.sentence.group === group);
    return {
      group,
      total: mine.length,
      ok: mine.filter(result => result.status === "ok").length,
      wrongCertain: mine.filter(result => result.status === "wrong_certain").length,
      other: mine.filter(result => result.status === "other").length,
    };
  });
}

function table(results: readonly Scored[]): string {
  return groupScores(results)
    .map(
      score =>
        `${score.group}: ${score.ok}/${score.total} مفهومة، ${score.wrongCertain} خاطئة واثقة، ${score.other} أخرى`,
    )
    .join("\n");
}

describe("جمل التقوية: الـ400", () => {
  const results = score(SENTENCES);

  it("400 جملة: 150 تسجيلاً و150 سؤالاً و60 متابعة و40 تُرفض أو يُسأل عنها", () => {
    const counts = Object.fromEntries(groupScores(results).map(score => [score.group, score.total]));
    expect(counts).toEqual({ record: 150, question: 150, followup: 60, refuse: 40 });
    expect(new Set(SENTENCES.map(sentence => sentence.id)).size).toBe(400);
  });

  it("صفر نتيجة خاطئة معروضة كأنها مؤكدة", () => {
    const wrong = results.filter(result => result.status === "wrong_certain");
    expect(wrong.length, wrong.map(line).join("\n")).toBe(0);
  });

  it("النتيجة بالمجموعات (للتقرير)", () => {
    const failed = results.filter(result => result.status !== "ok");
    console.log(`${table(results)}\n${failed.map(line).join("\n")}`);
    expect(results.length).toBe(400);
  });
});

describe("جمل التقوية: الـ100 التي لم تُضبط القواعد عليها", () => {
  const results = score(UNSEEN);

  it("صفر مبلغ أو شخص أو صندوق أو اتجاه أو تاريخ خاطئ يظهر كأنه مؤكد", () => {
    const wrong = results.filter(result => result.status === "wrong_certain");
    expect(wrong.length, wrong.map(line).join("\n")).toBe(0);
  });

  it("90 على الأقل مفهومة (أو الرقم الحقيقي في التقرير)", () => {
    const ok = results.filter(result => result.status === "ok").length;
    console.log(
      `${table(results)}\n${results
        .filter(result => result.status !== "ok")
        .map(line)
        .join("\n")}`,
    );
    expect(ok, `${ok}/${results.length}`).toBeGreaterThanOrEqual(90);
  });
});
