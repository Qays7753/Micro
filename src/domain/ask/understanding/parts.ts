/**
 * الأجزاء المشتركة للفهم: الأسماء والمنتجات والنوع والمبالغ والفترات والصندوق،
 * وفهرس كل كلمة «مأخوذة» (اسم، منتج، رقم، فترة) حتى لا تُعدّ غير مقروءة.
 * الكود نقي: `today` مدخل و`names` من الهاتف.
 */
import type { AskFilter, AskNamesResponse, AskReportParams } from "../contract.js";
import { localDateDayNumber } from "../../shared/index.js";
import { readAmounts, type NumberMention } from "./amounts.js";
import { findCategory } from "./categories.js";
import { MONEY, Q, TOPIC } from "./lexicon.js";
import { inGroup } from "./lexiconWords.js";
import { findNames, hitIndexes, type NameHit } from "./names.js";
import { normalizeArabic, tokenizeArabic } from "./normalize.js";
import { readPeriods, type PeriodReading } from "./periods.js";
import type { TextFacts } from "./questionMatch.js";

export interface Parts {
  facts: TextFacts;
  readings: PeriodReading[];
  filter: AskFilter;
  params: AskReportParams;
  /** فهارس الكلمات التي فهمها القارئ: اسم، منتج، نوع، رقم، فترة. */
  known: Set<number>;
  /** أول مبلغ أو سعر وحدة مذكور، أو null. */
  amount: number | null;
  mentions: NumberMention[];
}

const WORD = /^[\p{Script=Arabic}\d]/u;
const NEGATION = new Set(["ما", "وما", "لسا", "مو", "مش", "غير", "لم", "بانتظار"]);

/** كلمات النص بعد التنظيف. */
export function wordsOf(text: string): string[] {
  return tokenizeArabic(normalizeArabic(text).text)
    .map(token => token.text)
    .filter(word => WORD.test(word));
}

/** موضع كل كلمة في النص الأصلي `[start, end)`، بنفس ترتيب `wordsOf`. */
function wordRanges(text: string): Array<{ start: number; end: number }> {
  const { text: cleaned, origins } = normalizeArabic(text);
  return tokenizeArabic(cleaned)
    .filter(token => WORD.test(token.text))
    .map(token => ({ start: origins[token.start] ?? 0, end: (origins[token.end - 1] ?? 0) + 1 }));
}

/** فهارس الكلمات التي تقع كلها داخل المدى `[from, to)` من النص الأصلي. */
function wordsWithin(ranges: readonly { start: number; end: number }[], from: number, to: number): number[] {
  return ranges.flatMap((range, index) => (range.start >= from && range.end <= to ? [index] : []));
}

/** نوع الفترة بالنسبة إلى اليوم: اليوم، أمس، غداً… */
function relativeKinds(readings: readonly PeriodReading[], today: string): Set<string> {
  const kinds = new Set<string>();
  const todayNumber = localDateDayNumber(today) ?? 0;
  for (const reading of readings) {
    kinds.add(reading.period.kind);
    if (reading.period.kind !== "day" || reading.period.from === null) continue;
    const day = (localDateDayNumber(reading.period.from) ?? todayNumber) - todayNumber;
    if (day === 0) kinds.add("today");
    else if (day === -1) kinds.add("yesterday");
    else if (day === 1) kinds.add("tomorrow");
  }
  return kinds;
}

/** «على شو»، «على ايش»: حرف الجر قبل أداة «ما» يسأل عن المكان أو الشيء. */
function onWhatIndex(words: readonly string[]): number {
  return words.findIndex((word, index) => word === "علي" && inGroup(Q.what, words[index + 1] ?? ""));
}

/** «علي» بلا تمام بعدها («كم علي ولمين»): ما عليّ لا حرف جر. */
function iOweIndex(words: readonly string[]): number {
  const followers = [Q.who, Q.or, Q.howMuch];
  return words.findIndex(
    (word, index) =>
      (word === "عليا" || word === "علي") &&
      (index === words.length - 1 || followers.some(group => inGroup(group, words[index + 1] ?? ""))),
  );
}

/** فهرس أداة النفي («ما»، «لسا») قبل كلمة من مجموعة؛ أو -1. */
function negationBefore(words: readonly string[], group: ReadonlySet<string>): number {
  return words.findIndex((word, index) => NEGATION.has(word) && inGroup(group, words[index + 1] ?? ""));
}

function boxOf(words: readonly string[]): AskFilter["box"] {
  if (words.some(word => inGroup(MONEY.account, word))) return "account";
  if (words.some(word => inGroup(MONEY.cash, word))) return "cash";
  return undefined;
}

function valueOf(mention: NumberMention | undefined): number | undefined {
  return mention !== undefined && mention.value !== null ? mention.value : undefined;
}

function factsOf(
  words: readonly string[],
  ranges: readonly { start: number; end: number }[],
  mentions: readonly NumberMention[],
  readings: readonly PeriodReading[],
  today: string,
): TextFacts {
  const indexOf = (mention: NumberMention | undefined): number | null =>
    mention ? ranges.findIndex(range => range.start === mention.start) : null;
  const percent = mentions.find(mention => mention.kind === "percent");
  const afterBa = mentions.find(
    mention => mention.afterBa && (mention.kind === "amount" || mention.kind === "unit_price"),
  );
  const orderNumber = mentions.find(mention => mention.kind === "order_number");
  return {
    words,
    category: null,
    categoryIndex: null,
    persons: [],
    products: [],
    components: [],
    percentIndex: indexOf(percent),
    amountAfterBaIndex: indexOf(afterBa),
    notPaidIndex: negationBefore(words, MONEY.paid),
    notDeliveredIndex: negationBefore(words, TOPIC.delivered),
    onWhatIndex: onWhatIndex(words),
    iOweIndex: iOweIndex(words),
    orderNumberIndex: indexOf(orderNumber),
    periodKinds: relativeKinds(readings, today),
    periodCount: readings.length,
  };
}

function filterOf(
  words: readonly string[],
  category: ReturnType<typeof findCategory>,
  person: NameHit | undefined,
  orderNumber: number | undefined,
): AskFilter {
  const box = boxOf(words);
  return {
    ...(box ? { box } : {}),
    ...(category ? { category: category.category } : {}),
    ...(person ? { personName: person.name } : {}),
    ...(orderNumber !== undefined ? { orderNumber } : {}),
  };
}

function paramsOf(
  names: AskNamesResponse,
  hits: { person: NameHit | undefined; product: NameHit | undefined; component: NameHit | undefined },
  mentions: readonly NumberMention[],
): AskReportParams {
  const product = hits.product
    ? names.products.find(candidate => candidate.name === hits.product?.name)
    : undefined;
  const percent = valueOf(mentions.find(mention => mention.kind === "percent"));
  const afterBa = valueOf(
    mentions.find(mention => mention.afterBa && (mention.kind === "amount" || mention.kind === "unit_price")),
  );
  const orderNumber = valueOf(mentions.find(mention => mention.kind === "order_number"));
  const quantity = valueOf(mentions.find(mention => mention.kind === "quantity"));
  return {
    ...(hits.person ? { personName: hits.person.name } : {}),
    ...(product ? { productId: product.id } : {}),
    ...(hits.component ? { componentName: hits.component.name } : {}),
    ...(percent !== undefined ? { markupCenti: percent } : {}),
    ...(afterBa !== undefined ? { newPriceFils: afterBa } : {}),
    ...(orderNumber !== undefined ? { orderNumber } : {}),
    ...(quantity !== undefined ? { quantityMilli: quantity } : {}),
  };
}

/** كلمات الأرقام والعملات كلمات مفهومة، و«ب» التي تليق بالرقم كذلك. */
function addAmountWords(
  known: Set<number>,
  ranges: readonly { start: number; end: number }[],
  words: readonly string[],
  mentions: readonly NumberMention[],
): void {
  for (const mention of mentions) {
    for (const index of wordsWithin(ranges, mention.start, mention.end)) known.add(index);
    if (!mention.afterBa) continue;
    const index = ranges.findIndex(range => range.start === mention.start) - 1;
    if (words[index] === "ب") known.add(index);
  }
}

/** يقرأ الأجزاء ويجهّز الحقائق والفلاتر والمدخلات والكلمات المفهومة. */
export function readParts(
  text: string,
  words: readonly string[],
  names: AskNamesResponse,
  today: string,
): Parts {
  const people = findNames(
    words,
    names.people.map(person => person.name),
  );
  const products = findNames(
    words,
    names.products.map(product => product.name),
  );
  const components = findNames(words, names.components);
  const category = findCategory(words);
  const mentions = readAmounts(text, { products: names.products.map(product => product.name) });
  const readings = readPeriods(text, today);
  const ranges = wordRanges(text);
  const facts = factsOf(words, ranges, mentions, readings, today);
  const known = new Set([...hitIndexes(people), ...hitIndexes(products), ...hitIndexes(components)]);
  for (const reading of readings) {
    for (const index of wordsWithin(ranges, reading.start, reading.end)) known.add(index);
  }
  addAmountWords(known, ranges, words, mentions);
  facts.persons = [...hitIndexes(people)];
  facts.products = [...hitIndexes(products)];
  facts.components = [...hitIndexes(components)];
  if (category) {
    facts.category = category.category;
    facts.categoryIndex = category.index;
    known.add(category.index);
  }
  const orderNumber = valueOf(mentions.find(mention => mention.kind === "order_number"));
  const money = mentions.find(
    mention => (mention.kind === "amount" || mention.kind === "unit_price") && mention.fils !== null,
  );
  return {
    facts,
    readings,
    filter: filterOf(words, category, people[0], orderNumber),
    params: paramsOf(names, { person: people[0], product: products[0], component: components[0] }, mentions),
    known,
    amount: money?.fils ?? null,
    mentions,
  };
}
