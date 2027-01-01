/**
 * المتابعة بعد جواب: «والشهر الماضي؟»، «وبالحساب؟»، «لماذا؟»، «قارنها بشهر 9».
 * لا تكفي قصر الرسالة: يلزم أن تحمل شيئاً يُبنى على الجواب السابق، وأن تُفهم كلماتها كلها،
 * وإلا أُعيد الجواب نفسه عن كلام آخر («شو أخبار الطقس»).
 */
import type { AskBox } from "../contract.js";
import type { AskUnderstanding } from "../conversation.js";
import { monthShifted } from "./calendar.js";
import { comparingIds } from "./comparison.js";
import { localDatePlusDays } from "../../shared/index.js";
import { anyIn, inGroup, MONEY, Q, TOPIC } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import type { Parts } from "./parts.js";
import { type AskLastAnswer, unreadWords } from "./questionPath.js";
import { emptyUnderstanding } from "./recordPath.js";

const MAX_WORDS = 6;
/** س42: المتبقي على شخص. */
const PERSON_OWES = 42;
/** «مين كمان؟»، «كيف حسبتها؟»، «اشرحلي»: كلمات لا معنى لها بلا جواب سابق. */
const CONTINUES = cleanedGroup(
  "كمان|وبعدين|غيره|غيرهم|عليه|عليها|عليهم|اشرح|اشرحلي|اشرحها|وضح|وضحلي|فسر|فسرلي|فسرها|علل|حسبتها|حسبته|حسبتوها|حسب|حسبت|تفاصيل|التفاصيل|بالتفصيل",
);

/** «والمبلغ الكلي؟»، «يعني كم مجموع؟»: مجموع الجواب السابق بلا تفصيل. */
const TOTAL = cleanedGroup("مجموع|المجموع|الاجمالي|اجمالي|الاجماليه|اجماليه|الكلي|الكليه");
/** «والشهر اللي قبله؟»: الفترة نفسها قبل فترة الجواب السابق. */
const ONE_BEFORE = cleanedGroup("قبله|قبلها|قبلهم");

/** الفترة نفسها وحدة واحدة قبل فترة الجواب (شهر قبل شهر، أسبوع قبل أسبوع). */
function periodBefore(period: AskUnderstanding["period"]): AskUnderstanding["period"] {
  if (period === null || period.from === null || period.to === null) return period;
  if (period.kind === "month") return monthShifted(period.from, -1);
  if (period.kind === "week")
    return {
      kind: "week",
      from: localDatePlusDays(period.from, -7) ?? period.from,
      to: localDatePlusDays(period.to, -7) ?? period.to,
    };
  return period;
}

/** «وهو قديش عليه؟»: ضمير أول الجملة يعود على اسم من الجواب السابق. */
const PRONOUN = new Set(["هو", "هي", "هم", "وهو", "وهي", "وهم"]);
const ON_THEM = cleanedGroup("عليه|عليها|عليهم");

export function pointsBack(words: readonly string[]): boolean {
  return PRONOUN.has(words[0] ?? "") && anyIn(ON_THEM, words);
}

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

/** «ومن أول السنة»، «وبالحساب»: واو العطف أول المتابعة ليست من الكلمة. */
function withoutAnd(words: readonly string[]): string[] {
  return words.map((word, index) => (index < 2 && word.length > 2 ? word.replace(/^و/u, "") : word));
}

/** في الرسالة ما يُبنى على الجواب: فترة أو اسم أو منتج أو نوع أو صندوق، أو مقارنة أو سبب أو ترتيب أو كلمة متابعة. */
function buildsOnAnswer(words: readonly string[], parts: Parts): boolean {
  const { facts } = parts;
  const entity = facts.persons.length + facts.products.length + facts.components.length > 0;
  const mentioned = parts.readings.length > 0 || entity || facts.category !== null;
  return (
    mentioned ||
    [MONEY.account, MONEY.cash, Q.compare, Q.why, Q.moreLess, TOPIC.collectFirst, TOTAL, CONTINUES].some(
      group => anyIn(group, words),
    )
  );
}

/** متابعة: جملة قصيرة تُبنى على الجواب السابق وكلماتها كلها مفهومة. */
export function isFollowup(words: readonly string[], parts: Parts): boolean {
  const bare = withoutAnd(words);
  if (words.length === 0 || words.length > MAX_WORDS || !buildsOnAnswer(bare, parts)) return false;
  const matched = bare.flatMap((word, index) => (inGroup(CONTINUES, word) ? [index] : []));
  return unreadWords(bare, parts.known, matched).length === 0;
}

/** الصندوق المذكور: الحساب أو الكاش، أو null. */
export function mentionedBox(words: readonly string[]): AskBox | null {
  if (has(words, MONEY.account)) return "account";
  return has(words, MONEY.cash) ? "cash" : null;
}

/** «وهو قديش عليه؟»: المتبقي على الاسم المذكور في الجواب السابق؛ وبلا اسم لا يُجاب بثقة.
 * المتبقي وضع اليوم، فلا تنتقل إليه فترة السؤال السابق. */
function aboutPerson(last: AskLastAnswer): Partial<AskUnderstanding> {
  const person = last.params.personName ?? last.filter.personName;
  return person === undefined
    ? { confident: false, period: null }
    : { questionIds: [PERSON_OWES], period: null };
}

/** الجواب السابق بعد تغيير ما ذكرته المتابعة: الفترة أو الصندوق أو الاسم، أو بمقارنته. */
/** «قارنها بشهر 9»، «وبنفس الشهر السنة الماضية»: الفترة المذكورة للمقارنة لا للسؤال. */
function comparedPeriod(parts: Parts, bare: readonly string[]): AskUnderstanding["period"] {
  const mentioned = parts.readings[0]?.period ?? null;
  const sameLastYear = parts.readings.some(reading => reading.sameLastYear);
  return sameLastYear ? mentioned : has(bare, Q.compare) ? mentioned : null;
}

/** «والمبلغ الكلي» بعد قائمة الذمم: سؤال المبلغ (س38)؛ و«كم مجموع» بعد رصيد: الرصيد (س1). */
function summedIds(bare: readonly string[], last: AskLastAnswer): number[] | null {
  const family = last.questionIds.every(id => [38, 39, 40, 41].includes(id));
  return has(bare, TOTAL) ? (family ? [38] : [1]) : null;
}

/** «والشهر اللي قبله»: فترة الجواب السابق وحدة قبلها («والشهر» وحدها تُقرأ هذا الشهر). */
function isOneBefore(bare: readonly string[], last: AskLastAnswer): boolean {
  const monthly = last.period?.kind === "month" || last.period?.kind === "week";
  return anyIn(ONE_BEFORE, bare) && monthly;
}

/** «وآخر 3 شهور كل شهر لحاله»: فترات متعددة من نوع واحد للسؤال نفسه، أو لا شيء. */
function splitPeriods(parts: Parts, compared: AskUnderstanding["period"]): AskUnderstanding["periods"] {
  const periods = parts.readings.map(reading => reading.period);
  const many = !compared && periods.length > 1 && new Set(periods.map(period => period.kind)).size === 1;
  return many ? periods : undefined;
}

/** فترة المتابعة: فترة المقارنة لا تغيّرها؛ و«اللي قبله» وحدة قبل فترة الجواب؛ وإلا المذكورة أو فترة الجواب. */
function resolvedPeriod(
  parts: Parts,
  bare: readonly string[],
  last: AskLastAnswer,
  compared: AskUnderstanding["period"],
  mentioned: AskUnderstanding["period"],
): AskUnderstanding["period"] {
  if (compared) return last.period;
  if (isOneBefore(bare, last)) return periodBefore(last.period);
  return mentioned ?? last.period;
}

export function followupPath(words: readonly string[], parts: Parts, last: AskLastAnswer): AskUnderstanding {
  const mentioned = parts.readings[0]?.period ?? null;
  const bare = withoutAnd(words);
  const box = mentionedBox(bare);
  const compared = comparedPeriod(parts, bare);
  // «وآخر 3 شهور كل شهر لحاله»: فترات متعددة للسؤال نفسه.
  const periods = splitPeriods(parts, compared);
  // «والأقدم منهم» بعد قائمة من عليه مستحق: ممن أبدأ (س40).
  const restart = has(bare, TOPIC.collectFirst) && last.questionIds.some(id => id === 38 || id === 39);
  const ids = restart ? [40] : last.questionIds;
  const summed = summedIds(bare, last);
  // «قارنها بشهر 9»: السؤال المقارن لآخر جواب؛ وما لا نص مقارنة له لا يُجاب بثقة.
  const comparing = compared ? comparingIds(ids) : ids;
  return {
    ...emptyUnderstanding("followup"),
    ...(periods ? { periods } : {}),
    confident: comparing !== null,
    questionIds: summed ?? comparing ?? ids,
    period: resolvedPeriod(parts, bare, last, compared, mentioned),
    compare: compared,
    filter: { ...last.filter, ...(box ? { box } : {}), ...parts.filter },
    params: { ...last.params, ...parts.params },
    topic: last.topic,
    ...(pointsBack(words) ? aboutPerson(last) : {}),
  };
}
