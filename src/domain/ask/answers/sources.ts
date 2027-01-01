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
 * | `opt:اسم` | كلمة يضعها الطالب (الاسم، المنتج، سبب…)؛ والرقم فيها مال بالفلس |
 * | `flt:category` | نوع المصروف من تصفية الطلب باسمه العربي |
 * | `age:مصدر` | مدة منقضية منذ تاريخ المصدر حتى اليوم |
 * | `add:`، `diff:`، `max:` | جمع مصدرين، أو فرقهما، أو أكبرهما |
 * | `dir` | «أعلى» أو «أقل» حسب اتجاه المقارنة |
 */
import type { AskFigureAnswer, AskGap, AskRow, AskValue } from "../contract.js";
import { ammanDateOrNull, localDateDayNumber } from "../../shared/index.js";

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

/** المصدر بعد قراءته: طلبه واسمه وطرفه. */
interface Parsed {
  ctx: SourceContext;
  index: number;
  answer: AskFigureAnswer | undefined;
  head: string;
  rest: string;
}

type Handler = (source: Parsed) => Raw;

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
  if (key.endsWith("Count") || key.endsWith("Days") || key.endsWith("Number")) return "count";
  return "text";
}

function label(row: AskRow, options: ComposeOptions): string {
  if (row.label !== null) return row.label;
  /* عملية بلا ملاحظة ولا شخص: نوعها، لا معرّفها. */
  const key = row.category ?? row.key;
  return options.labels?.[key] ?? key;
}

function row(source: Parsed, at = Number(source.rest || 0)): AskRow | undefined {
  return source.answer?.rows[at];
}

function named(key: string | undefined, options: ComposeOptions): Raw {
  return { value: key ? (options.labels?.[key] ?? key) : null, unit: "text" };
}

const ROW_HANDLERS: Record<string, Handler> = {
  r: source => ofValue(row(source)?.value),
  rp: source => ofValue(row(source)?.previous, source.answer?.value?.unit ?? "fils"),
  rl: source => ({
    value: row(source) ? label(row(source) as AskRow, source.ctx.options) : null,
    unit: "text",
  }),
  rk: source => named(row(source)?.key, source.ctx.options),
  rc: source => ({ value: row(source)?.count ?? null, unit: "count" }),
  ro: source => ({ value: row(source)?.on ?? null, unit: "date" }),
  rb: source => named(row(source)?.box, source.ctx.options),
  rt: source => ({ value: source.answer?.rowsTotal ?? null, unit: "count" }),
  "rl#": source => ({ value: source.answer?.rows.length ?? null, unit: "count" }),
  "neg#": source => ({
    value: source.answer?.rows.filter(item => item.value.amount < 0).length ?? null,
    unit: "count",
  }),
  "up#": source => ({
    value:
      source.answer?.rows.filter(item => item.previous && item.value.amount > item.previous.amount).length ??
      null,
    unit: "count",
  }),
  rmin: source =>
    ofValue(
      source.answer?.rows.reduce<AskValue | null>(
        (low, item) => (!low || item.value.amount < low.amount ? item.value : low),
        null,
      ),
      source.answer?.value?.unit ?? "fils",
    ),
  rlist: source => ({
    value: source.answer?.rows.map(item => label(item, source.ctx.options)).join("، ") ?? null,
    unit: "text",
  }),
  upl: source => {
    const top = topIncrease(source.answer?.rows ?? []);
    return { value: top ? label(top, source.ctx.options) : null, unit: "text" };
  },
  upd: source => {
    const top = topIncrease(source.answer?.rows ?? []);
    return top
      ? ofValue(
          { unit: top.value.unit, amount: top.value.amount - (top.previous?.amount ?? 0) },
          top.value.unit,
        )
      : TEXT;
  },
};

/** الصف الذي زاد عن سابقه بأكبر مبلغ. */
function topIncrease(rows: readonly AskRow[]): AskRow | undefined {
  const increase = (item: AskRow) => (item.previous ? item.value.amount - item.previous.amount : null);
  return rows.reduce<AskRow | undefined>(
    (top, item) =>
      increase(item) !== null &&
      (increase(item) ?? 0) > 0 &&
      (!top || (increase(item) ?? 0) > (increase(top) ?? 0))
        ? item
        : top,
    undefined,
  );
}

function gapCount(source: Parsed): Raw {
  const kind = source.rest as AskGap["kind"];
  const count = (source.answer?.gaps ?? []).reduce(
    (total, gap) => (gap.kind === kind && "count" in gap ? total + Number(gap.count) : total),
    0,
  );
  return { value: count, unit: "count" };
}

function age(source: Parsed): Raw {
  const date = resolve(source.rest, { ...source.ctx, index: source.index });
  // التاريخ بصيغته اليومية، أو لحظة تُحوَّل بتاريخ عمّان بالدالة المشتركة.
  const day = (value: string) =>
    localDateDayNumber(value) ?? localDateDayNumber(ammanDateOrNull(value) ?? "");
  const start = typeof date.value === "string" ? day(date.value) : null;
  const now = source.ctx.options.today ? localDateDayNumber(source.ctx.options.today) : null;
  return start !== null && now !== null ? { value: now - start, unit: "count" } : TEXT;
}

const VALUE_HANDLERS: Record<string, Handler> = {
  v: source => ofValue(source.answer?.value),
  c: source => ofValue(source.answer?.compare?.value ?? null, source.answer?.value?.unit ?? "fils"),
  d: source => arithmetic("diff", "v:c", { ...source.ctx, index: source.index }) ?? TEXT,
  n: source => ({ value: source.answer?.itemsCount ?? null, unit: "count" }),
  dir: source => {
    const change = source.answer?.compare?.changeCenti;
    return {
      value: change === null || change === undefined ? null : change > 0 ? "أعلى" : "أقل",
      unit: "text",
    };
  },
};

const ARG_HANDLERS: Record<string, Handler> = {
  f: source => ({ value: source.answer?.facts[source.rest] ?? null, unit: unitOfFact(source.rest) }),
  p: source => ({
    value: source.answer?.period?.[source.rest === "from" ? "from" : "to"] ?? null,
    unit: "date",
  }),
  cp: source => ({
    value: source.answer?.compare?.period[source.rest === "from" ? "from" : "to"] ?? null,
    unit: "date",
  }),
  gapc: gapCount,
  age,
  opt: source => {
    const word = source.ctx.options.words?.[source.rest];
    return typeof word === "number" ? { value: word, unit: "fils" } : { value: word ?? null, unit: "text" };
  },
  flt: source => {
    const category = source.ctx.options.filter?.category;
    return { value: category ? (source.ctx.options.labels?.[category] ?? category) : null, unit: "text" };
  },
  op: source => {
    const operation = source.answer?.operations[0];
    if (source.rest === "signedFils") return { value: operation?.signedFils ?? null, unit: "fils" };
    if (source.rest === "effectiveOn") return { value: operation?.effectiveOn ?? null, unit: "date" };
    return { value: operation?.[source.rest as "title" | "personName"] ?? null, unit: "text" };
  },
};

/** «p:from» ونحوه: اسم مع وسيط. */
function pair(name: string): [string, string] {
  const at = name.indexOf(":");
  return at < 0 ? [name, ""] : [name.slice(0, at), name.slice(at + 1)];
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

function amount(raw: Raw): number | null {
  return typeof raw.value === "number" && (raw.unit === "fils" || raw.unit === "count") ? raw.value : null;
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

function parse(source: string, ctx: SourceContext): Parsed {
  const dotted = source.indexOf(".");
  const hasIndex = dotted > 0 && /^\d+$/u.test(source.slice(0, dotted));
  const index = hasIndex ? Number(source.slice(0, dotted)) : ctx.index;
  const name = hasIndex ? source.slice(dotted + 1) : source;
  const numbered = /^(rp|rl|rc|ro|rb|r)(\d*)$/u.exec(name);
  const [head, rest] = numbered ? [numbered[1] ?? "", numbered[2] ?? ""] : pair(name);
  return { ctx, index, answer: ctx.answers[index], head, rest };
}

/** معالج المصدر من جداوله الثلاثة؛ undefined إن كان اسماً مجهولاً. */
function handlerOf(name: string): Handler | undefined {
  return ROW_HANDLERS[name] ?? VALUE_HANDLERS[name] ?? ARG_HANDLERS[name];
}

/** يحلّ مصدراً واحداً إلى قيمة خامة؛ الوحدة `text` بقيمة null تعني «غير موجود». */
export function resolve(source: string, ctx: SourceContext): Raw {
  const parsed = parse(source, ctx);
  if (parsed.head === "add" || parsed.head === "diff" || parsed.head === "max") {
    return arithmetic(parsed.head, parsed.rest, ctx) ?? TEXT;
  }
  const handler = handlerOf(parsed.head);
  return handler && parsed.answer ? handler(parsed) : TEXT;
}
