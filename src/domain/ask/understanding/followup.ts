/**
 * المتابعة بعد جواب: «والشهر الماضي؟»، «وبالحساب؟»، «لماذا؟»، «قارنها بشهر 9».
 * لا تكفي قصر الرسالة: يلزم أن تحمل شيئاً يُبنى على الجواب السابق، وأن تُفهم كلماتها كلها،
 * وإلا أُعيد الجواب نفسه عن كلام آخر («شو أخبار الطقس»).
 */
import type { AskBox } from "../contract.js";
import type { AskUnderstanding } from "../conversation.js";
import { comparingIds } from "./comparison.js";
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
    [MONEY.account, MONEY.cash, Q.compare, Q.why, Q.moreLess, TOPIC.collectFirst, CONTINUES].some(group =>
      anyIn(group, words),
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
export function followupPath(words: readonly string[], parts: Parts, last: AskLastAnswer): AskUnderstanding {
  const mentioned = parts.readings[0]?.period ?? null;
  const bare = withoutAnd(words);
  const box = mentionedBox(bare);
  // «وبنفس الشهر السنة الماضية»: الفترة المذكورة للمقارنة لا للسؤال.
  const sameLastYear = parts.readings.some(reading => reading.sameLastYear);
  const compared = sameLastYear ? mentioned : has(bare, Q.compare) ? mentioned : null;
  // «وآخر 3 شهور كل شهر لحاله»: فترات متعددة للسؤال نفسه.
  const periods = parts.readings.map(reading => reading.period);
  const many = !compared && periods.length > 1 && new Set(periods.map(period => period.kind)).size === 1;
  // «والأقدم منهم» بعد قائمة من عليه مستحق: ممن أبدأ (س40).
  const restart = has(bare, TOPIC.collectFirst) && last.questionIds.some(id => id === 38 || id === 39);
  const ids = restart ? [40] : last.questionIds;
  // «قارنها بشهر 9»: السؤال المقارن لآخر جواب؛ وما لا نص مقارنة له لا يُجاب بثقة.
  const comparing = compared ? comparingIds(ids) : ids;
  return {
    ...emptyUnderstanding("followup"),
    ...(many ? { periods } : {}),
    confident: comparing !== null,
    questionIds: comparing ?? ids,
    period: compared ? last.period : (mentioned ?? last.period),
    compare: compared,
    filter: { ...last.filter, ...(box ? { box } : {}), ...parts.filter },
    params: { ...last.params, ...parts.params },
    topic: last.topic,
    ...(pointsBack(words) ? aboutPerson(last) : {}),
  };
}
