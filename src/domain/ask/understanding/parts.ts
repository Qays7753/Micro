/**
 * الأجزاء المشتركة للفهم: الأسماء والمنتجات والنوع والمبالغ والفترات والصندوق،
 * وفهرس كل كلمة «مأخوذة» (اسم، منتج، رقم، فترة) حتى لا تُعدّ غير مقروءة.
 * الكود نقي: `today` مدخل و`names` من الهاتف.
 */
import type { AskFilter, AskNamesResponse, AskReportParams } from "../contract.js";
import { localDateDayNumber } from "../../shared/index.js";
import { readAmounts, type NumberMention } from "./amounts.js";
import { findCategory } from "./categories.js";
import { MONEY, OPS, Q, TOPIC } from "./lexicon.js";
import { cleanedGroup, inGroup, inGroupBare } from "./lexiconWords.js";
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

/** كلمة عربية أو رقماً أو رمزاً لاتينياً («jd»): الرمز اللاتيني يبقى ليُعلَم غير مفهوم. */
const WORD = /^[\p{Script=Arabic}\p{Script=Latin}\d]/u;
const NEGATION = new Set(["ما", "وما", "لسا", "مو", "مش", "غير", "والغير", "وغير", "لم", "بانتظار", "بلا"]);

/** كلمات النص بعد التنظيف. */
export function wordsOf(text: string): string[] {
  return tokenizeArabic(normalizeArabic(text).text)
    .map(token => token.text)
    .filter(word => WORD.test(word));
}

/** «بعت كيك»: أول كلمة من اسم منتج معروف («كيك شوكولاتة») ذكر عام للمنتج لا كلمة مجهولة. */
function productHeadIndexes(words: readonly string[], names: AskNamesResponse): number[] {
  const heads = new Set(names.products.map(product => normalizeArabic(product.name).text.split(" ")[0]));
  return words.flatMap((word, index) => (heads.has(word) ? [index] : []));
}

/** كلمات النص كما كتبها المستخدم (بلا تنظيم)، بنفس ترتيب `wordsOf`: لعرض المجهول بصيغته الأصلية. */
export function originalWordsOf(text: string): string[] {
  return wordRanges(text).map(range => text.slice(range.start, range.end));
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

/** فهرس أداة النفي («ما»، «لسا») قبل كلمة من إحدى المجموعات؛ أو -1.
 * بلا نزع البادئة اللاصقة: «ما بطلع منه ربح» ليست «ما دفع». */
function negationBefore(words: readonly string[], ...groups: ReadonlySet<string>[]): number {
  return words.findIndex(
    (word, index) => NEGATION.has(word) && groups.some(group => inGroupBare(group, words[index + 1] ?? "")),
  );
}

/** «لم تُبع»: «تبع» بلا نفي حرف لا فعل بيع، فلا تدخل المعجم العام. */
const NOT_SOLD_VERBS = cleanedGroup("تبع|يبع|تباع|يباع");

/** «المصاريف اليومية»: صفة لما قبلها لا أجرة عامل («دفعت يومية 10»). */
function isDailyAdjective(words: readonly string[], index: number): boolean {
  return words[index] === "اليوميه" && (words[index - 1] ?? "").startsWith("ال");
}

const LONG_AGO = cleanedGroup("زمان|قديم|بدايه|سنين");

/** «من المشروع»: من داخل المشروع إلى الخارج (سحب)، لا عكس «للمشروع». */
function fromProjectIndex(words: readonly string[]): number {
  return words.findIndex((word, index) => word === "من" && inGroup(PROJECT_WORDS, words[index + 1] ?? ""));
}

const PROJECT_WORDS = cleanedGroup("المشروع|مشروعي|مشروع");

/** «لسا ما سلمتها»: نفي قبل التسليم؛ و«ما استلمت فلوسها» نفي قبض المال فلا. */
function notDelivered(words: readonly string[], notPaid: number): number {
  if (notPaid >= 0 && inGroup(MONEY.money, words[notPaid + 2] ?? "")) return -1;
  return negationBefore(words, TOPIC.delivered);
}

/** «على شو»، «على ايش»: حرف الجر قبل أداة «ما» يسأل عن المكان أو الشيء. */
function onWhatIndex(words: readonly string[]): number {
  return words.findIndex((word, index) => word === "علي" && inGroup(Q.what, words[index + 1] ?? ""));
}

/** «كم علي ولمين»، «كم علي مصاري»: «علي» بمعنى ما عليّ، لا حرف جر («على طلبات»). */
function iOweIndex(words: readonly string[]): number {
  const followers = [Q.who, Q.or, Q.howMuch, MONEY.money, cleanedGroup("دين|ديون")];
  const asksWho = new Set(["مين", "منو", "حدا", "اي", "ايا"]);
  const owed =
    words.findIndex(
      (word, index) =>
        (word === "عليا" ||
          (word === "علي" &&
            !asksWho.has(words[index - 1] ?? "") &&
            !inGroup(Q.which, words[index - 1] ?? ""))) &&
        (index === words.length - 1 || followers.some(group => inGroup(group, words[index + 1] ?? ""))),
    ) >= 0;
  const owedWords = [Q.howMuch, MONEY.money, TOPIC.schedule];
  const askedFromMe = words.some(
    (word, index) =>
      word === "المطلوب" &&
      ["مني", "علي"].includes(words[index + 1] ?? "") &&
      owedWords.some(group => inGroup(group, words[index + 2] ?? "")),
  );
  const selfDebt = words.some(
    (word, index) => (word === "مديون" || inGroup(TOPIC.iOwe, word)) && words[index - 1] === "انا",
  );
  const owedToSupplier = words.some(
    (word, index) => word === "علي" && (words[index + 1] ?? "").startsWith("للمورد"),
  );
  const afterAna = words.some((word, index) => word === "علي" && words[index + 1] === "انا");
  // «كم طلب تأخر علي»: «علي» بمعنى عندي لا ما عليّ؛ الطلبات المتأخرة سؤالها الخاص.
  const lateOnMe = words.some((word, index) => inGroup(TOPIC.late, word) && words[index + 1] === "علي");
  return (!owed || !lateOnMe) && (owed || askedFromMe || selfDebt || owedToSupplier || afterAna) ? 0 : -1;
}

/** «من» بداية سؤال عن الشخص («من عليه مستحق»)، لا جزءاً من فترة («من أول الشهر»). */
function fromWhoIndex(words: readonly string[], periodWords: ReadonlySet<number>): number {
  return words.findIndex(
    (word, index) =>
      word === "من" &&
      !periodWords.has(index) &&
      // «من أول الشهر» و«من أول واحد بلش»: «أول» بعدها ليست سؤالاً عن الشخص.
      words[index + 1] !== "اول" &&
      words[index + 1] !== undefined &&
      !/^\d/.test(words[index + 1] ?? "") &&
      !inGroup(OPS.customer, words[index + 1] ?? "") &&
      // «من زمان» ظرف زمان، لا سؤال عن الشخص.
      !inGroup(LONG_AGO, words[index + 1] ?? "") &&
      ![MONEY.received, OPS.collected, MONEY.bought, MONEY.paid].some(group =>
        inGroup(group, words[index - 1] ?? ""),
      ),
  );
}

/** «رنا عليها كم»، «قديش على سلمى»: «علي» ملاصقة لاسم شخص. */
function personOwed(words: readonly string[], persons: readonly number[]): number {
  // «رنا عليها كم»، و«كم لأبو علي عندي»: المال عندهم.
  const ON = new Set(["علي", "عليها", "عليهم", "عندي"]);
  // كلمة «علي» داخل الاسم نفسه («أبو علي») ليست حرف جر.
  return (
    persons.find(person =>
      [person - 1, person + 1, person + 2].some(at => !persons.includes(at) && ON.has(words[at] ?? "")),
    ) ?? -1
  );
}

/** «علي لزبون»: ما عليه لزبون، مستحق الرد له. */
function oweCustomerIndex(words: readonly string[]): number {
  return words.findIndex(
    (word, index) =>
      word === "علي" &&
      (words[index + 1] ?? "").startsWith("ل") &&
      inGroup(OPS.customer, words[index + 1] ?? ""),
  );
}

/** «باخد منه»، «بشتري منهم»: الأخذ ممن يُعطى بضمير المتكلم. */
const TAKE_FROM = cleanedGroup("باخد|ياخذ|ياخد|باخد|اخذ|اخذت|بشتري|اشتري|بجيب|اجيب|جبت");

/** «رنا» حين في المشروع «رنا الحسن»: الاسمان يحتملان. */
function personOptionsOf(
  words: readonly string[],
  people: readonly NameHit[],
  names: AskNamesResponse,
): string[] {
  const all = names.people.map(person => person.name);
  return people.flatMap(hit => [
    hit.name,
    ...all.filter(other => other !== hit.name && other.startsWith(`${hit.name} `)),
  ]);
}

/** «في الكاش وفي الحساب»: الصندوقان معاً، فلا تصفية بأحدهما. */
function boxOf(words: readonly string[]): AskFilter["box"] {
  const both = [MONEY.account, MONEY.cash].every(group => words.some(word => inGroup(group, word)));
  if (both) return undefined;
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
  periodWords: ReadonlySet<number>,
): TextFacts {
  const indexOf = (mention: NumberMention | undefined): number | null =>
    mention ? ranges.findIndex(range => range.start === mention.start) : null;
  const percent = mentions.find(mention => mention.kind === "percent");
  const afterBa = mentions.find(
    mention => mention.afterBa && (mention.kind === "amount" || mention.kind === "unit_price"),
  );
  const orderNumber = mentions.find(mention => mention.kind === "order_number");
  const notPaid = negationBefore(words, MONEY.paid, OPS.paidDebt, MONEY.received);
  return {
    words,
    category: null,
    categoryIndex: null,
    persons: [],
    products: [],
    components: [],
    percentIndex: indexOf(percent),
    amountAfterBaIndex: indexOf(afterBa),
    notPaidIndex: notPaid,
    notSoldIndex: negationBefore(words, MONEY.sold, TOPIC.sells, NOT_SOLD_VERBS),
    notOutIndex: negationBefore(words, Q.upDown),
    notOrderedIndex: negationBefore(words, OPS.order),
    notRecordedIndex: negationBefore(words, cleanedGroup("سجل|سجلت|دخلت|حفظت|سجلنا")),
    notReturnedIndex: negationBefore(words, cleanedGroup("رجع|رجعوا|رجعو|رجعت")),
    anyAmountIndex: mentions.find(mention => mention.kind === "amount" || mention.kind === "unit_price")
      ? ranges.findIndex(
          range =>
            range.start === (mentions.find(m => m.kind === "amount" || m.kind === "unit_price")?.start ?? -1),
        )
      : -1,
    projectValueIndex: words.findIndex(
      (word, index) => inGroup(TOPIC.value, word) && inGroup(PROJECT_WORDS, words[index + 1] ?? ""),
    ),
    notProfitIndex: negationBefore(words, TOPIC.profit),
    notYetIndex: negationBefore(words, cleanedGroup("جه|وصل|صار|اجا|جاء")),
    fromWhoIndex: fromWhoIndex(words, periodWords),
    fromProjectIndex: fromProjectIndex(words),
    notDeliveredIndex: notDelivered(words, notPaid),
    onWhatIndex: onWhatIndex(words),
    iOweIndex: iOweIndex(words),
    oweCustomerIndex: oweCustomerIndex(words),
    personOwedIndex: -1,
    orderNumberIndex: indexOf(orderNumber),
    fromSupplierIndex: words.findIndex(
      (word, index) =>
        inGroup(TAKE_FROM, word) && inGroup(cleanedGroup("منه|منهم|منهن"), words[index + 1] ?? ""),
    ),
    personToIndex: -1,
    personOptions: [],
    periodKinds: relativeKinds(readings, today),
    periodCount: readings.length,
  };
}

function filterOf(
  words: readonly string[],
  category: string | null,
  person: NameHit | undefined,
  orderNumber: number | undefined,
): AskFilter {
  const box = boxOf(words);
  return {
    ...(box ? { box } : {}),
    ...(category !== null ? { category } : {}),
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
  // السعر الجديد: الرقم بعد «بـ»، أو أي مبلغ مذكور («صار الطحين بدينارين») — بالفلس لا بالألف.
  const priceMention = mentions.find(
    mention =>
      (mention.kind === "amount" || mention.kind === "unit_price") &&
      (mention.afterBa || hits.component !== undefined) &&
      mention.fils !== null,
  );
  const afterBa = priceMention?.fils ?? undefined;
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
  const products = findNames(
    words,
    names.products.map(product => product.name),
  );
  const components = findNames(words, names.components);
  const found = findCategory(words);
  const category = found && !isDailyAdjective(words, found.index) ? found : null;
  // «مصروف الكهرباء» وفي المشروع مورد اسمه «كهرباء»: الكلمة نوع المصروف لا الشخص.
  const people = findNames(
    words,
    names.people.map(person => person.name),
  ).filter(hit => hit.indexes.length > 1 || hit.indexes[0] !== category?.index);
  const mentions = readAmounts(text, { products: names.products.map(product => product.name) });
  const readings = readPeriods(text, today);
  const ranges = wordRanges(text);
  const periodWords = new Set<number>();
  for (const reading of readings) {
    for (const index of wordsWithin(ranges, reading.start, reading.end)) periodWords.add(index);
  }
  const facts = factsOf(words, ranges, mentions, readings, today, periodWords);
  const known = new Set([...hitIndexes(people), ...hitIndexes(products), ...hitIndexes(components)]);
  for (const index of productHeadIndexes(words, names)) known.add(index);
  for (const index of periodWords) known.add(index);
  addAmountWords(known, ranges, words, mentions);
  facts.persons = [...hitIndexes(people)];
  facts.personOwedIndex = personOwed(words, facts.persons);
  // «سددت لابو علي»: الاسم مسبوق بـ«ل».
  facts.personToIndex = people.findIndex(hit =>
    /^ل[\p{Script=Arabic}]/u.test(words[hit.indexes[0] ?? -1] ?? ""),
  );
  facts.personOptions = personOptionsOf(words, people, names);
  facts.products = [...hitIndexes(products)];
  facts.components = [...hitIndexes(components)];
  // اسم منتج أو مكوّن («علبة البقلاوة»، «الطحين») ليس نوع مصروف، وإن تشابهت الكلمة.
  const entityIndexes = new Set([...hitIndexes(products), ...hitIndexes(components)]);
  if (category && !entityIndexes.has(category.index)) {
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
    filter: filterOf(words, facts.category, people[0], orderNumber),
    params: paramsOf(names, { person: people[0], product: products[0], component: components[0] }, mentions),
    known,
    amount: money?.fils ?? null,
    mentions,
  };
}
