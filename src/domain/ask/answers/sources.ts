/**
 * مصادر مواضع النص المعتمد: من أين تأخذ «{مبلغ}» أو «{اسم}» قيمتها في جواب الخادم.
 *
 * المصدر نص قصير يُقرأ من جدول الحالات (`answerStates.ts`)، ويُحلّ هنا إلى قيمة خام
 * مع وحدتها. صورته: `فهرس.اسم`، والفهرس رقم الطلب داخل السؤال حين له أكثر من طلب.
 *
 * | المصدر | المعنى |
 * |---|---|
 * | `v`، `c`، `d` | قيمة الطلب، وقيمة المقارنة، والفرق بينهما |
 * | `f:مفتاح` | حقيقة تقرير باسمها من العقد |
 * | `r`، `rp`، `rl`، `rk`، `rc`، `ro`، `rb` | الصف الأول: قيمته، وقيمة سابقه، واسمه، ومفتاحه، وعدده، وتاريخه، وصندوقه؛ ورقم بعدها لصف آخر (`r1`) |
 * | `rt`، `rl#`، `neg#`، `up#`، `upl`، `upd`، `rmin`، `rlist` | عدد الصفوف الكلي، والمظهر، والسالب، والذي زاد، وأكبر زيادة اسمها ومبلغها، وأصغر قيمة، وأسماء الصفوف |
 * | `n` | عدد ما دخل في الرقم |
 * | `p:from`، `p:to`، `cp:from`، `cp:to` | طرفا الفترة وفترة المقارنة |
 * | `op:title` | أول عملية دخلت في الرقم |
 * | `gapc:نوع` | عدد من «ما ينقص البيانات» |
 * | `opt:اسم` | كلمة يضعها الطالب (الاسم، المنتج، سبب…) |
 * | `flt:category` | نوع المصروف من تصفية الطلب باسمه العربي |
 * | `age:مصدر` | مدة منقضية منذ تاريخ المصدر حتى اليوم |
 * | `add:`، `diff:`، `max:` | جمع مصدرين، أو فرقهما، أو أكبرهما |
 * | `dir` | «أعلى» أو «أقل» حسب اتجاه المقارنة |
 */
import type { AskFigureAnswer, AskGap, AskRow, AskValue } from "../contract.js";
import { localDateDayNumber } from "../../shared/index.js";
import { formatDateOrInstant } from "./format.js";

export interface ComposeOptions {
  /** أسماء بالعربية لمفاتيح الخادم: أنواع المصروف، والصناديق، والمصادر، وأيام الأسبوع. */
  labels?: Readonly<Record<string, string>>;
  /** كلمات لا يحملها جواب الخادم: الاسم، والمنتج، والسبب، وأهم خطوة… والرقم فيها مال بالفلس. */
  words?: Readonly<Record<string, string | number>>;
  /** تصفية الطلب كما أُرسلت (نوع المصروف المطلوب مثلاً). */
  filter?: { category?: string };
  /** اليوم، لحساب المدد المنقضية. */
  today?: string;
}

export type RawUnit = "fils" | "count" | "milli" | "centi" | "text" | "date" | "time";

export interface Raw {
  value: number | string | null;
  unit: RawUnit;
}

export interface SourceContext {
  answers: readonly AskFigureAnswer[];
  index: number;
  options: ComposeOptions;
}

const TEXT: Raw = { value: null, unit: "text" };

function ofValue(value: AskValue | null | undefined, unit: RawUnit = "fils"): Raw {
  return value ? { value: value.amount, unit: value.unit } : { value: null, unit };
}

/** وحدة الحقيقة من آخر كلمتها، كما في أسماء ASK_REPORT_FACTS. */
function unitOfFact(key: string): RawUnit {
  if (key.endsWith("Fils")) return "fils";
  if (key.endsWith("Centi")) return "centi";
  if (key.endsWith("Milli")) return "milli";
  if (key.endsWith("On")) return "date";
  if (key.endsWith("At")) return "time";
  if (key.endsWith("Count") || key.endsWith("Days")) return "count";
  return "text";
}

function label(row: AskRow, options: ComposeOptions): string {
  return row.label ?? options.labels?.[row.key] ?? row.key;
}

function row(answers: readonly AskFigureAnswer[], index: number, at: number): AskRow | undefined {
  return answers[index]?.rows[at];
}

function gapCount(answers: readonly AskFigureAnswer[], index: number, kind: AskGap["kind"]): Raw {
  const count = (answers[index]?.gaps ?? []).reduce(
    (total, gap) => (gap.kind === kind && "count" in gap ? total + Number(gap.count) : total),
    0,
  );
  return { value: count, unit: "count" };
}

function amount(raw: Raw): number | null {
  return typeof raw.value === "number" && (raw.unit === "fils" || raw.unit === "count") ? raw.value : null;
}

/** «p:from» ونحوه: اسم مع وسيط. */
function pair(source: string): [string, string] {
  const at = source.indexOf(":");
  return at < 0 ? [source, ""] : [source.slice(0, at), source.slice(at + 1)];
}

/** أسماء المصادر ذات وسيط: يتكون المصدر منها ومن وسيطها، وما عداها مصدر بكلمة واحدة. */
const WITH_ARGUMENT = new Set(["f", "opt", "flt", "gapc", "op", "p", "cp", "age"]);

/** يقسم «f:a:f:b» إلى مصدرين ولا يخلط النقطتين. */
function splitSources(rest: string): string[] {
  const tokens = rest.split(":");
  const out: string[] = [];
  for (let at = 0; at < tokens.length;) {
    const head = tokens[at];
    if (head !== undefined && WITH_ARGUMENT.has(head) && tokens[at + 1] !== undefined) {
      out.push(`${head}:${tokens[at + 1]}`);
      at += 2;
    } else {
      out.push(head ?? "");
      at += 1;
    }
  }
  return out;
}

function arithmetic(name: string, rest: string, ctx: SourceContext): Raw | null {
  const [leftSource, rightSource] = splitSources(rest);
  if (!leftSource || !rightSource) return null;
  const left = resolve(leftSource, ctx);
  const right = resolve(rightSource, ctx);
  const a = amount(left);
  const b = amount(right);
  if (a === null || b === null) return { value: null, unit: "fils" };
  const value = name === "add" ? a + b : name === "diff" ? a - b : Math.max(a, b);
  return { value, unit: left.unit };
}

/** يحلّ مصدراً واحداً إلى قيمة خامة؛ الوحدة `text` بقيمة null تعني «غير موجود». */
export function resolve(source: string, ctx: SourceContext): Raw {
  const dotted = source.indexOf(".");
  const hasIndex = dotted > 0 && /^\d+$/u.test(source.slice(0, dotted));
  const index = hasIndex ? Number(source.slice(0, dotted)) : ctx.index;
  const name = hasIndex ? source.slice(dotted + 1) : source;
  const answer = ctx.answers[index];
  const numbered = /^(rp|rl|rc|ro|rb|r)(\d*)$/u.exec(name);
  const [head, rest] = numbered ? [numbered[1] ?? "", numbered[2] ?? ""] : pair(name);
  if (head === "add" || head === "diff" || head === "max") return arithmetic(head, rest, ctx) ?? TEXT;
  if (!answer) return TEXT;
  switch (head) {
    case "v":
      return ofValue(answer.value);
    case "c":
      return ofValue(answer.compare?.value ?? null, answer.value?.unit ?? "fils");
    case "d":
      return arithmetic("diff", "v:c", { ...ctx, index }) ?? TEXT;
    case "f":
      return { value: answer.facts[rest] ?? null, unit: unitOfFact(rest) };
    case "r":
      return ofValue(row(ctx.answers, index, rest ? Number(rest) : 0)?.value);
    case "rp":
      return ofValue(
        row(ctx.answers, index, rest ? Number(rest) : 0)?.previous ?? null,
        answer.value?.unit ?? "fils",
      );
    case "rl": {
      const item = row(ctx.answers, index, rest ? Number(rest) : 0);
      return { value: item ? label(item, ctx.options) : null, unit: "text" };
    }
    case "rk": {
      const key = row(ctx.answers, index, 0)?.key;
      return { value: key ? (ctx.options.labels?.[key] ?? key) : null, unit: "text" };
    }
    case "rc":
      return { value: row(ctx.answers, index, 0)?.count ?? null, unit: "count" };
    case "ro":
      return { value: row(ctx.answers, index, 0)?.on ?? null, unit: "date" };
    case "rb": {
      const box = row(ctx.answers, index, 0)?.box;
      return { value: box ? (ctx.options.labels?.[box] ?? box) : null, unit: "text" };
    }
    case "rt":
      return { value: answer.rowsTotal, unit: "count" };
    case "rl#":
      return { value: answer.rows.length, unit: "count" };
    case "neg#":
      return { value: answer.rows.filter(item => item.value.amount < 0).length, unit: "count" };
    case "rmin":
      return ofValue(
        answer.rows.reduce<AskValue | null>(
          (low, item) => (!low || item.value.amount < low.amount ? item.value : low),
          null,
        ),
        answer.value?.unit ?? "fils",
      );
    case "rlist":
      return { value: answer.rows.map(item => label(item, ctx.options)).join("، "), unit: "text" };
    case "up#":
      return {
        value: answer.rows.filter(
          item =>
            item.previous !== null && item.previous !== undefined && item.value.amount > item.previous.amount,
        ).length,
        unit: "count",
      };
    case "upl": {
      const top = topIncrease(answer.rows);
      return { value: top ? label(top, ctx.options) : null, unit: "text" };
    }
    case "upd": {
      const top = topIncrease(answer.rows);
      return top
        ? ofValue(
            { unit: top.value.unit, amount: top.value.amount - (top.previous?.amount ?? 0) },
            top.value.unit,
          )
        : TEXT;
    }
    case "n":
      return { value: answer.itemsCount ?? null, unit: "count" };
    case "p":
      return { value: answer.period?.[rest === "from" ? "from" : "to"] ?? null, unit: "date" };
    case "cp":
      return { value: answer.compare?.period[rest === "from" ? "from" : "to"] ?? null, unit: "date" };
    case "op": {
      const operation = answer.operations[0];
      const value =
        rest === "signedFils"
          ? operation?.signedFils
          : operation?.[rest as "title" | "personName" | "effectiveOn"];
      return {
        value: value ?? null,
        unit: rest === "signedFils" ? "fils" : rest === "effectiveOn" ? "date" : "text",
      };
    }
    case "gapc":
      return gapCount(ctx.answers, index, rest as AskGap["kind"]);
    case "opt": {
      const word = ctx.options.words?.[rest];
      return typeof word === "number" ? { value: word, unit: "fils" } : { value: word ?? null, unit: "text" };
    }
    case "flt":
      return {
        value: ctx.options.filter?.category
          ? (ctx.options.labels?.[ctx.options.filter.category] ?? ctx.options.filter.category)
          : null,
        unit: "text",
      };
    case "age": {
      const date = resolve(rest, ctx);
      const start = typeof date.value === "string" ? localDateDayNumber(date.value.slice(0, 10)) : null;
      const now = ctx.options.today ? localDateDayNumber(ctx.options.today) : null;
      return start !== null && now !== null ? { value: now - start, unit: "count" } : TEXT;
    }
    case "dir": {
      const change = answer.compare?.changeCenti;
      return {
        value: change === null || change === undefined ? null : change > 0 ? "أعلى" : "أقل",
        unit: "text",
      };
    }
    default:
      return TEXT;
  }
}

function topIncrease(rows: readonly AskRow[]): AskRow | undefined {
  return rows.reduce<AskRow | undefined>(
    (top, item) =>
      item.previous &&
      item.value.amount > item.previous.amount &&
      (!top ||
        !top.previous ||
        item.value.amount - item.previous.amount > top.value.amount - top.previous.amount)
        ? item
        : top,
    undefined,
  );
}
