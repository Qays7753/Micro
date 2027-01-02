/**
 * قارئ الأرقام والمبالغ — المواصفة docs/ask/spec-2026-12-31/2-UNDERSTANDING.md §4.
 *
 * يعيد كل رقم في النص: قيمته بالفلس، وموضعه في النص الأصلي كما كتبه المستخدم،
 * ونوعه: مبلغ، أو كمية، أو سعر وحدة، أو نسبة، أو رقم طلب، أو تاريخ، أو وقت.
 * الرقم الغامض («1,250») يعيد `fils = null` مع بدائله: يُسأل عنه ولا يُخمَّن.
 *
 * الكود نقي: بلا شبكة ولا تخزين ولا ساعة، وبلا تقريب (كل الحساب صحيح).
 */
import { normalizeArabic, tokenizeArabic, type Token } from "./normalize.js";
import { readNumberWords, type NumberWords } from "./numberWords.js";
import { currencyOf, isDinar, isMoney, isSubUnit, type Currency } from "./currencies.js";
import { parseDigits, type ParsedDigits } from "./digits.js";
import { classify, inSet, tokenText, type AmountContext, type NumberKind } from "./classify.js";
import { DURATION_WORDS, MERIDIEM_AM, MERIDIEM_PM } from "./vocabulary.js";
import { WEEKDAY_WORDS } from "./vocabulary.js";

export type { NumberKind } from "./classify.js";

export interface NumberMention {
  kind: NumberKind;
  /** المبلغ بالفلس. null في غير المبلغ، وفي الرقم الغامض، وفي «نصهم». */
  fils: number | null;
  /** القيمة بوحدة النوع: الكمية بالألف، والنسبة بالمئة ×100، والوقت بالدقائق، وغيرها عدد صحيح. */
  value: number | null;
  /** الموضع في النص الأصلي `[start, end)`. */
  start: number;
  end: number;
  /** كما كتبه المستخدم. */
  raw: string;
  ambiguous: boolean;
  /** بدائل الرقم الغامض بالفلس، من الأصغر؛ null حين لا يوجد غموض. */
  alternatives: number[] | null;
  /** وحدة الرقم إن ذُكرت: دينار، قرش، فلس، أو كلمة الكمية. */
  unit: string | null;
  /** جزء من مبلغ آخر («نصهم»)، لا مبلغاً مستقلاً. */
  relative: boolean;
  /** الرقم بعد «بـ»: «ب 5»، «بدينار» — مبلغ أو سعر. */
  afterBa: boolean;
}

export interface ReadAmountsOptions {
  /** أسماء المنتجات المعروفة: الرقم قبل أحدها كمية. */
  products?: readonly string[];
}

interface ReadMention {
  mention: NumberMention;
  /** فهرس آخر رمز دخل في الرقم. */
  last: number;
}

/** «نصهم» و«نصها»: نصف مبلغ ذُكر قبلها. */
const RELATIVE_FRACTION = /^ن[ص](ف)?(هم|هن|ها|ه|ك)$/;
/** «الساعة 5 ونص»: نصف ساعة تضاف إلى الوقت. */
const HALF_HOUR_WORDS = new Set(["ونص", "ونصف", "والنص", "والنصف"]);

function withMeridiem(minutes: number, meridiem: "am" | "pm" | null): number {
  if (meridiem === null) return minutes;
  const hours = minutes / 60;
  if (meridiem === "am") return hours === 12 ? minutes - 720 : minutes;
  return hours < 12 ? minutes + 720 : minutes;
}

function meridiemOf(word: string | null): "am" | "pm" | null {
  if (word === null) return null;
  if (inSet(MERIDIEM_PM, word)) return "pm";
  return inSet(MERIDIEM_AM, word) ? "am" : null;
}

/** موضع الرموز `[first, last]` في النص الأصلي. */
function originRange(
  tokens: readonly Token[],
  first: number,
  last: number,
  origins: readonly number[],
): { start: number; end: number } {
  const firstToken = tokens[first];
  const lastToken = tokens[last];
  if (!firstToken || !lastToken) return { start: 0, end: 0 };
  return { start: origins[firstToken.start] ?? 0, end: (origins[lastToken.end - 1] ?? 0) + 1 };
}

/* ---------- الرقم المكتوب بالأرقام ---------- */

/** قيمة الرقم حسب نوعه، قبل العملة التي بعده. */
function digitValue(kind: NumberKind, parsed: ParsedDigits, raw: string): number | null {
  if (kind === "percent") return (parsed.fils ?? 0) / 10;
  if (kind === "order_number" || kind === "date") return Number.parseInt(raw, 10);
  return parsed.fils;
}

/** الوقت: «7:30 م» و«5 ونص»؛ بلا «ص» أو «م» يبقى على قيمته ويُؤكَّد في البطاقة. */
function readTime(
  context: AmountContext,
  index: number,
  parsed: ParsedDigits,
  raw: string,
): { value: number; last: number } {
  let last = index;
  const meridiem = meridiemOf(tokenText(context.tokens, last + 1));
  if (meridiem) last += 1;
  const half = tokenText(context.tokens, last + 1);
  const extra = half !== null && HALF_HOUR_WORDS.has(half) ? 30 : 0;
  if (extra) last += 1;
  const minutes = parsed.timeMinutes ?? Number(raw) * 60;
  return { value: withMeridiem(minutes, meridiem) + extra, last };
}

/** «75 قرش» و«500 فلس»: العملة بعد الرقم تغيّر وحدته. */
function withCurrencyAfter(
  context: AmountContext,
  index: number,
  fils: number | null,
): { value: number | null; last: number; unit: string | null } {
  if (fils === null) return { value: null, ...unitAfter(context.tokens, index) };
  const before = joinedFraction(context.tokens, index + 1);
  const at = before?.end ?? index + 1;
  const whole = fils + (before?.milli ?? 0);
  const unit = tokenText(context.tokens, at);
  const currency = currencyOf(unit ?? "");
  if (!currency) return { value: whole, last: at - 1, unit: null };
  const rest = afterCurrency(context.tokens, at, before !== null, currency);
  const scaled = whole * currency.fils + rest.scaled;
  return { value: scaled % 1000 === 0 ? scaled / 1000 : null, last: rest.last, unit };
}

/** العملة بعد رقم غير مقروء: تُستهلك معه. */
function unitAfter(tokens: readonly Token[], index: number): { last: number; unit: string | null } {
  const next = tokenText(tokens, index + 1);
  return currencyOf(next ?? "") ? { last: index + 1, unit: next } : { last: index, unit: null };
}

/** ما يُضاف بعد العملة: «12 دينار ونص» أو «3 دنانير و 50 قرش»؛ القيمة بجزء من ألف من الفلس. */
function afterCurrency(
  tokens: readonly Token[],
  at: number,
  hasFraction: boolean,
  currency: Currency,
): { scaled: number; last: number } {
  const fraction = hasFraction ? null : joinedFraction(tokens, at + 1);
  if (fraction) return { scaled: fraction.milli * currency.fils, last: fraction.end - 1 };
  const change = smallChange(tokens, at);
  return change ? { scaled: change.fils * 1000, last: change.last } : { scaled: 0, last: at };
}

/** «3 دنانير و 50 قرش»: القروش بعد الدنانير تُضاف إليها. */
function smallChange(tokens: readonly Token[], dinarAt: number): { fils: number; last: number } | null {
  const [dinar, and, number, unit] = [0, 1, 2, 3].map(step => tokenText(tokens, dinarAt + step) ?? "");
  const joined = isDinar(dinar) && and === "و" && /^\d+$/.test(number ?? "") && isSubUnit(unit);
  const currency = currencyOf(unit ?? "");
  return joined && currency ? { fils: Number(number) * currency.fils, last: dinarAt + 3 } : null;
}

/** «12 ونص» و«12 دينار وربع»: كسر موصول بالواو يُضاف إلى الرقم المكتوب. */
function joinedFraction(tokens: readonly Token[], cursor: number): NumberWords | null {
  const word = tokens[cursor]?.text ?? "";
  return word.startsWith("و") ? fractionAfter(tokens, cursor) : null;
}

function readDigitMention(
  context: AmountContext,
  index: number,
  previous: NumberKind | null,
  origins: readonly number[],
  input: string,
): ReadMention | null {
  const token = context.tokens[index];
  if (!token) return null;
  const parsed = parseDigits(token.text);
  const isClock = parsed.timeMinutes !== null;
  const kind = classify(context, index, index, isClock, previous);
  let last = index;
  let value = digitValue(kind, parsed, token.text);
  let unit: string | null = null;
  if (kind === "time") {
    const time = readTime(context, index, parsed, token.text);
    value = time.value;
    last = time.last;
  } else if (isMoney(kind)) {
    const scaled = withCurrencyAfter(context, index, parsed.fils);
    value = scaled.value;
    last = scaled.last;
    unit = scaled.unit;
    /* «5 إلا ربع»: 5000 − 250 = 4750 فلس = 4.75 دينار (قيمة الرقم المكتوب بالفلس). */
    const minus = value === null ? null : minusFraction(context.tokens, last + 1);
    if (minus !== null && value !== null) {
      value = value - minus.milli;
      last = minus.end - 1;
    }
  }
  const { start, end } = originRange(context.tokens, index, last, origins);
  return {
    last,
    mention: {
      kind,
      fils: isMoney(kind) ? value : null,
      value,
      start,
      end,
      raw: input.slice(start, end),
      ambiguous: isMoney(kind) && value === null,
      alternatives: parsed.alternatives,
      unit,
      relative: false,
      afterBa: tokenText(context.tokens, index - 1) === "ب",
    },
  };
}

/* ---------- الرقم المكتوب بالكلمات ---------- */

interface WordExpression {
  /** العدد بألف الدينار، قبل تحويله إلى فلس العملة. */
  countMilli: number;
  unitFils: number;
  unit: string | null;
  last: number;
}

function followingCurrency(
  tokens: readonly Token[],
  cursor: number,
): { currency: Currency; unit: string; next: number } | null {
  const word = tokens[cursor]?.text;
  if (word === undefined) return null;
  const currency = currencyOf(word);
  return currency ? { currency, unit: word, next: cursor + 1 } : null;
}

/** «دينارين ونص»: كسر بعد العملة يضاف إليها، ولا يُضاف ما ليس كسراً. */
function fractionAfter(tokens: readonly Token[], cursor: number): NumberWords | null {
  const more = readNumberWords(tokens, cursor);
  return more && more.milli < 1000 && more.end - cursor <= 2 ? more : null;
}

/** «ليرتين إلا ربع» و«خمسة إلا نص»: كسر بعد «إلا» يُطرح من الرقم الذي قبله. */
function minusFraction(tokens: readonly Token[], cursor: number): NumberWords | null {
  if (tokenText(tokens, cursor) !== "الا") return null;
  return fractionAfter(tokens, cursor + 1);
}

/** اسم مثنى بلا عدد قبله: «صينيتين» و«علبتين» كميتها 2 (أمر النسخة الثالثة). المدد وأسماء الأيام ليست كميات،
 * ومثنى منتج معروف يُقرأ في بطاقة البيع (itemsOf) فلا يُكرَّر هنا. */
const DUAL_NOUN = /^([\p{Script=Arabic}]{3,})ت(ين|ان)$/u;
function dualQuantityOf(word: string, context: AmountContext): string | null {
  const match = DUAL_NOUN.exec(word);
  if (match === null || DURATION_WORDS.has(word) || WEEKDAY_WORDS.has(word)) return null;
  const stem = match[1]!;
  const singular = `${stem}ه`;
  if (context.products.has(singular) || context.products.has(stem) || context.productHeads.has(stem))
    return null;
  return singular;
}

interface ResolvedCurrency {
  currency: Currency | null;
  unit: string | null;
  /** الرمز التالي بعد العملة. */
  cursor: number;
}

function resolveCurrency(
  tokens: readonly Token[],
  index: number,
  word: string,
  expressionEnd: number | null,
  leading: Currency | null,
): ResolvedCurrency {
  if (leading) return { currency: leading, unit: word, cursor: index + 1 };
  const after = expressionEnd === null ? null : followingCurrency(tokens, expressionEnd);
  if (after) return { currency: after.currency, unit: after.unit, cursor: after.next };
  return { currency: null, unit: null, cursor: expressionEnd ?? index + 1 };
}

/** عدد الكلمات أول مرة: «دينارين» بلا عدد قبلها تحمل اثنين. */
function initialCount(expression: NumberWords | null, resolved: ResolvedCurrency): number {
  if (expression) return expression.milli;
  return resolved.currency && resolved.currency.count > 0 ? resolved.currency.count * 1000 : 0;
}

/** يختم القراءة: العدد، والكسر الذي بعد العملة أو بعد «إلا»، وآخر رمز دخل فيه. */
function finishExpression(
  resolved: ResolvedCurrency,
  countMilli: number,
  fraction: NumberWords | null,
  minus: NumberWords | null = null,
): WordExpression {
  const end = minus ? minus.end : fraction ? fraction.end : resolved.cursor;
  return {
    countMilli: countMilli + (fraction?.milli ?? 0),
    unitFils: resolved.currency?.fils ?? 1000,
    unit: resolved.unit,
    last: end - 1,
  };
}

/** كلمات عددية بعملة أو بلاها: «خمس دنانير»، «دينارين ونص»، «شلن»، «مية»، «ليرتين إلا ربع». */
function readWordExpression(tokens: readonly Token[], index: number): WordExpression | null {
  const word = tokens[index]?.text ?? "";
  const expression = readNumberWords(tokens, index);
  const resolved = resolveCurrency(tokens, index, word, expression?.end ?? null, currencyOf(word));
  if (!expression && !resolved.currency) return null;
  const countMilli = initialCount(expression, resolved);
  const fraction = resolved.currency ? fractionAfter(tokens, resolved.cursor) : null;
  /* «إلا ربع»: يُطرح من الرقم؛ حساب يدوي: ليرتين 2000 فلس − ربع 250 = 1750 فلس = 1.75 دينار. */
  const minus = fraction ? null : minusFraction(tokens, resolved.cursor);
  return finishExpression(resolved, countMilli - (minus?.milli ?? 0), fraction, minus);
}

function wordValue(kind: NumberKind, expression: WordExpression, money: number | null): number | null {
  if (kind === "quantity") return expression.countMilli;
  if (kind === "percent") return expression.countMilli / 10;
  if (isMoney(kind)) return money;
  return expression.countMilli / 1000;
}

function relativeMention(
  context: AmountContext,
  index: number,
  origins: readonly number[],
  input: string,
): ReadMention {
  const { start, end } = originRange(context.tokens, index, index, origins);
  return {
    last: index,
    mention: {
      kind: "amount",
      fils: null,
      value: 500,
      start,
      end,
      raw: input.slice(start, end),
      ambiguous: false,
      alternatives: null,
      unit: null,
      relative: true,
      afterBa: false,
    },
  };
}

function readWordMention(
  context: AmountContext,
  index: number,
  previous: NumberKind | null,
  origins: readonly number[],
  input: string,
): ReadMention | null {
  const word = context.tokens[index]?.text ?? "";
  if (RELATIVE_FRACTION.test(word)) return relativeMention(context, index, origins, input);
  const expression = readWordExpression(context.tokens, index);
  if (!expression) {
    /* «صينيتين» و«علبتين»: الكمية في كلمة المثنى نفسها، 2 بلا مبلغ. */
    const dual = dualQuantityOf(word, context);
    if (dual === null) return null;
    const { start, end } = originRange(context.tokens, index, index, origins);
    return {
      last: index,
      mention: {
        kind: "quantity",
        fils: null,
        value: 2000,
        start,
        end,
        raw: input.slice(start, end),
        ambiguous: false,
        alternatives: null,
        unit: dual,
        relative: false,
        afterBa: false,
      },
    };
  }
  const kind = classify(context, index, expression.last, false, previous);
  const scaled = expression.countMilli * expression.unitFils;
  const money = scaled % 1000 === 0 ? scaled / 1000 : null;
  const { start, end } = originRange(context.tokens, index, expression.last, origins);
  return {
    last: expression.last,
    mention: {
      kind,
      fils: isMoney(kind) ? money : null,
      value: wordValue(kind, expression, money),
      start,
      end,
      raw: input.slice(start, end),
      ambiguous: isMoney(kind) && money === null,
      alternatives: null,
      unit: expression.unit,
      relative: false,
      afterBa:
        tokenText(context.tokens, index - 1) === "ب" || (word.startsWith("ب") && currencyOf(word) !== null),
    },
  };
}

/** كل رقم في النص بقيمته ونوعه وموضعه، بترتيب ظهوره. */
export function readAmounts(text: string, options: ReadAmountsOptions = {}): NumberMention[] {
  const { text: cleaned, origins } = normalizeArabic(text);
  const tokens = tokenizeArabic(cleaned);
  const context: AmountContext = {
    tokens,
    // «2 كنافة» ومنتجها «الكنافة».
    products: new Set(
      (options.products ?? []).flatMap(product => {
        const name = normalizeArabic(product).text;
        return name.startsWith("ال") ? [name, name.slice(2)] : [name];
      }),
    ),
    // «2 كيك شوكولاتة»: الاسم من كلمتين يبدأ بكلمته الأولى.
    productHeads: new Set(
      (options.products ?? []).flatMap(product => {
        const [head = "", ...rest] = normalizeArabic(product).text.split(" ");
        return rest.length > 0 && head.length > 2 ? [head, head.replace(/^ال/u, "")] : [];
      }),
    ),
  };
  const mentions: NumberMention[] = [];
  let previous: NumberKind | null = null;
  let skipUntil = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || index < skipUntil) continue;
    const read: ReadMention | null = /^\d/.test(token.text)
      ? readDigitMention(context, index, previous, origins, text)
      : readWordMention(context, index, previous, origins, text);
    if (!read) continue;
    mentions.push(read.mention);
    skipUntil = read.last + 1;
    previous = read.mention.kind;
  }
  return mentions;
}
