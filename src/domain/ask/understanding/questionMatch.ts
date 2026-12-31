/**
 * مطابقة قواعد الأسئلة على كلمات النص. القاعدة الأكثر مجموعات هي الأخص؛
 * وعند التعادل تُؤخذ كل القواعد المتعادلة إن كانت كلماتها متفرقة (سؤالان في جملة).
 * المجموعات ذات الاسم `__x__` تعتمد على ما وُجد في النص: نوع مصروف، أو اسم، أو منتج،
 * أو مكوّن، أو نسبة، أو رقم بعد «بـ».
 */
import type { QuestionRule } from "./questionRules.js";
import { inGroup } from "./lexicon.js";

export interface TextFacts {
  words: readonly string[];
  category: string | null;
  categoryIndex: number | null;
  persons: readonly number[];
  products: readonly number[];
  components: readonly number[];
  percentIndex: number | null;
  amountAfterBaIndex: number | null;
  notPaidIndex: number | null;
  /** «لسا ما سلمتها»: فهرس أداة النفي قبل فعل التسليم. */
  notDeliveredIndex: number | null;
  orderNumberIndex: number | null;
  /** أنواع الفترات الواردة في النص: since_start، tomorrow، … */
  periodKinds: ReadonlySet<string>;
}

export interface QuestionHit {
  id: number;
  score: number;
  matched: number[];
}

const MARKERS = [
  "__category__",
  "__person__",
  "__product__",
  "__component__",
  "__percent__",
  "__amount_ba__",
  "__since__",
  "__today__",
  "__tomorrow__",
  "__order_number__",
  "__not_paid__",
  "__not_delivered__",
];

/** سؤالان يتعادلان على الكلمات نفسها: يسأل أيّهما يقصد. */
export const ASK_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [11, 85],
  [36, 77],
];

/** العلامة `__x__` تعني «في النص فترة من نوع x»؛ `since` اسمها في العقد `since_start`. */
const PERIOD_KIND_BY_MARKER: Readonly<Record<string, string>> = { since: "since_start" };

function markerIndexes(marker: string, facts: TextFacts): number[] {
  switch (marker) {
    case "__category__":
      return facts.categoryIndex === null ? [] : [facts.categoryIndex];
    case "__person__":
      return [...facts.persons];
    case "__product__":
      return [...facts.products];
    case "__component__":
      return [...facts.components];
    case "__percent__":
      return facts.percentIndex === null ? [] : [facts.percentIndex];
    case "__amount_ba__":
      return facts.amountAfterBaIndex === null ? [] : [facts.amountAfterBaIndex];
    case "__not_paid__":
      return facts.notPaidIndex === null || facts.notPaidIndex < 0 ? [] : [facts.notPaidIndex];
    case "__not_delivered__":
      return facts.notDeliveredIndex === null || facts.notDeliveredIndex < 0 ? [] : [facts.notDeliveredIndex];
    case "__order_number__":
      return facts.orderNumberIndex === null ? [] : [facts.orderNumberIndex];
    default:
      return facts.periodKinds.has(PERIOD_KIND_BY_MARKER[marker.slice(2, -2)] ?? marker.slice(2, -2))
        ? [-1]
        : [];
  }
}

function groupIndexes(group: ReadonlySet<string>, facts: TextFacts): number[] {
  const markers = MARKERS.filter(candidate => group.has(candidate));
  if (markers.length > 0) return markers.flatMap(marker => markerIndexes(marker, facts));
  const indexes: number[] = [];
  facts.words.forEach((word, index) => {
    if (inGroup(group, word)) indexes.push(index);
  });
  return indexes;
}

function matchRule(rule: QuestionRule, facts: TextFacts): QuestionHit | null {
  const matched: number[] = [];
  for (const group of rule.all) {
    const indexes = groupIndexes(group, facts);
    if (indexes.length === 0) return null;
    matched.push(...indexes);
  }
  for (const group of rule.none ?? []) {
    if (groupIndexes(group, facts).length > 0) return null;
  }
  return { id: rule.id, score: rule.all.length, matched };
}

function disjoint(left: readonly number[], right: readonly number[]): boolean {
  return left.every(index => !right.includes(index));
}

function merge(picks: QuestionHit[], candidate: QuestionHit): QuestionHit[] {
  const taken = picks.flatMap(pick => pick.matched);
  return picks.length < 3 && disjoint(candidate.matched, taken) ? [...picks, candidate] : picks;
}

/** أعلى القواعد تطابقاً، وعندها قواعد أخرى بنفس القوة تُدمج إن تفرقت كلماتها. */
function topHits(hits: QuestionHit[]): QuestionHit[] {
  const sorted = hits.sort((left, right) => right.score - left.score);
  const top = sorted[0];
  if (!top) return [];
  return sorted.slice(1).reduce((picks, hit) => (hit.score === top.score ? merge(picks, hit) : picks), [top]);
}

/** سؤالان متعادلان على الكلمات نفسها (زوج معروف): يُسأل أيّهما بدل اختيار أحدهما. */
function paired(tied: readonly QuestionHit[]): QuestionHit[] | null {
  const ids = tied.map(hit => hit.id);
  const pair = ASK_PAIRS.find(([left, right]) => ids.includes(left) && ids.includes(right));
  if (!pair) return null;
  return pair
    .map(id => tied.find(hit => hit.id === id) ?? tied[0])
    .filter((hit): hit is QuestionHit => !!hit);
}

/** الأسئلة التي تحققها النص، من الأخص إلى الأعم. */
export function matchQuestions(rules: readonly QuestionRule[], facts: TextFacts): QuestionHit[] {
  const hits = rules.map(rule => matchRule(rule, facts)).filter((hit): hit is QuestionHit => hit !== null);
  const picks = topHits(hits);
  const tied = hits.filter(hit => hit.score === (picks[0]?.score ?? 0));
  return paired(tied) ?? picks;
}
