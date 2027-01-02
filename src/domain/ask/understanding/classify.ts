/**
 * نوع الرقم من كلماته المجاورة — المواصفة §2: الرقم بعد «بـ» أو قبل «دينار» مبلغ،
 * والرقم قبل اسم المنتج كمية، و«كل وحدة بـ3» سعر وحدة؛ والافتراضي مبلغ.
 */
import { stripClitic, type Token } from "./normalize.js";
import { currencyOf } from "./currencies.js";
import {
  COUNT_NOUNS,
  DURATION_WORDS,
  MERIDIEM_AM,
  MERIDIEM_PM,
  MONTH_HEADS,
  ORDER_WORDS,
  PERCENT_WORDS,
  TIME_WORDS,
  WEEKDAY_WORDS,
} from "./vocabulary.js";

/** نوع الرقم: مبلغ، أو كمية، أو سعر وحدة، أو نسبة، أو رقم طلب، أو تاريخ، أو وقت. */
export type NumberKind = "amount" | "quantity" | "unit_price" | "percent" | "order_number" | "date" | "time";

export interface AmountContext {
  tokens: readonly Token[];
  products: ReadonlySet<string>;
  /** الكلمة الأولى من أسماء المنتجات ذات الكلمتين فأكثر. */
  productHeads: ReadonlySet<string>;
}

/** الكلمة نفسها أو نواتها بعد نزع البادئة اللاصقة: «بدينار»، «بالميه». */
export function inSet(words: ReadonlySet<string>, word: string): boolean {
  return words.has(word) || words.has(stripClitic(word));
}

export function tokenText(tokens: readonly Token[], index: number): string | null {
  return tokens[index]?.text ?? null;
}

/** «كل وحدة بـ3»: الكلمة قبل «بـ» تجعل الرقم سعر وحدة. */
const UNIT_PRICE_WORDS = new Set(["وحده", "وحدات", "للوحده", "بالوحده"]);
/** «من 1 ل 10»: ما بعد هذه الكلمات تاريخ إن كان ما قبلها تاريخاً. */
const RANGE_WORDS = new Set(["ل", "الى", "الي"]);

/** الكلمات المجاورة للرقم: ما قبله وما بعده. */
interface Neighbors {
  prev: string | null;
  prev2: string | null;
  next: string | null;
  next2: string | null;
}

function neighborsOf(tokens: readonly Token[], first: number, last: number): Neighbors {
  return {
    prev: tokenText(tokens, first - 1),
    prev2: tokenText(tokens, first - 2),
    next: tokenText(tokens, last + 1),
    next2: tokenText(tokens, last + 2),
  };
}

/** «طلب 1043» و«رقم 1043»: رقم طلب لا مبلغ. */
function orderBefore(n: Neighbors): boolean {
  return n.prev !== null && inSet(ORDER_WORDS, n.prev);
}

/** «30 بالمية» و«30%» و«30 في المئة». */
function percentAfter(n: Neighbors): boolean {
  if (n.next === null) return false;
  if (n.next === "%" || inSet(PERCENT_WORDS, n.next)) return true;
  return n.next === "في" && n.next2 !== null && inSet(PERCENT_WORDS, n.next2);
}

/** ما قبل الرقم ويجعله تاريخاً: يوم، أو شهر، أو «آخر»، أو «من». «دفع 5 من 12»: بعد مبلغٍ يكون «من» نصيباً منه لا تاريخاً. */
function dateBefore(n: Neighbors, previous: NumberKind | null, firstWord: string): boolean {
  if (n.prev === null) return false;
  if (inSet(WEEKDAY_WORDS, n.prev)) {
    // «ليوم الاثنين بتسعتعش»: السعر بعد «بـ» لا يوم الشهر؛ «الاثنين تسعتعش» يوم الشهر.
    return !firstWord.startsWith("ب") || firstWord === "ب";
  }
  if (inSet(DURATION_WORDS, n.prev)) return true;
  // «من تاريخ 12»، «تاريخ 12»: تاريخ صريح.
  if (n.prev === "اخر" || n.prev === "تاريخ") return true;
  if (n.prev === "من") return previous !== "amount";
  return RANGE_WORDS.has(n.prev) && previous === "date";
}

/** ما بعد الرقم ويجعله تاريخاً: اسم شهر، أو مدة. «200 يوم الأحد» و«كهربا 10 يوم 5/1»: «يوم» تقدم تاريخاً لا مدة. */
function dateAfter(n: Neighbors): boolean {
  if (n.next === null) return false;
  if (inSet(MONTH_HEADS, n.next)) return true;
  const weekdayFollows = n.next2 !== null && inSet(WEEKDAY_WORDS, n.next2);
  const dateFollows = n.next2 !== null && /^[\d]/u.test(n.next2);
  return inSet(DURATION_WORDS, n.next) && !weekdayFollows && !dateFollows;
}

/** «الساعة 5» و«7:30 م» و«5 صباحا». */
function timeAround(n: Neighbors): boolean {
  if (n.prev !== null && inSet(TIME_WORDS, n.prev)) return true;
  return n.next !== null && (inSet(MERIDIEM_PM, n.next) || inSet(MERIDIEM_AM, n.next));
}

/** «3 كيكات»، أو الرقم قبل اسم منتج معروف. */
function quantityAfter(context: AmountContext, n: Neighbors, lastWord: string | null): boolean {
  // «نص دينار كيس»: الدينار داخل الرقم، فهو مبلغ لا كمية أكياس.
  if (n.next === null || currencyOf(lastWord ?? "") !== null) return false;
  return inSet(COUNT_NOUNS, n.next) || context.products.has(n.next) || context.productHeads.has(n.next);
}

/** «ب 5»: مبلغ؛ و«كل وحدة بـ3» سعر وحدة؛ وبعد كمية بلا «دينار» («100 علبة ب 2.5») سعر وحدة. */
function kindAfterBa(n: Neighbors, previous: NumberKind | null): NumberKind {
  const unitBefore = n.prev2 !== null && inSet(UNIT_PRICE_WORDS, n.prev2);
  const bareAfterQuantity = previous === "quantity" && (n.next === null || currencyOf(n.next) === null);
  return unitBefore || bareAfterQuantity ? "unit_price" : "amount";
}

/** نوع الرقم من كلماته المجاورة؛ والافتراضي مبلغ. */
export function classify(
  context: AmountContext,
  first: number,
  last: number,
  isClock: boolean,
  previous: NumberKind | null,
): NumberKind {
  const n = neighborsOf(context.tokens, first, last);
  if (isClock) return "time";
  if (orderBefore(n)) return "order_number";
  if (percentAfter(n)) return "percent";
  // «25 دينار» مبلغ ولو سبقه يوم؛ «25 ديسمبر» يوم.
  const currencyFollows = n.next !== null && currencyOf(n.next) !== null;
  if (!currencyFollows && (dateBefore(n, previous, tokenText(context.tokens, first) ?? "") || dateAfter(n)))
    return "date";
  if (timeAround(n)) return "time";
  if (quantityAfter(context, n, tokenText(context.tokens, last))) return "quantity";
  if (n.prev === "ب") return kindAfterBa(n, previous);
  return "amount";
}
