/**
 * مطابقة قواعد الأسئلة على كلمات النص. القاعدة الأكثر مجموعات هي الأخص؛
 * وعند التعادل تُؤخذ كل القواعد المتعادلة إن كانت كلماتها متفرقة (سؤالان في جملة).
 * المجموعات ذات الاسم `__x__` تعتمد على ما وُجد في النص: نوع مصروف، أو اسم، أو منتج،
 * أو مكوّن، أو نسبة، أو رقم بعد «بـ».
 */
import type { QuestionRule } from "./questionRules.js";
import { inGroup, Q } from "./lexicon.js";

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
  /** «على شو»: حرف جر قبل أداة «ما». */
  onWhatIndex: number | null;
  /** «كم علي ولمين»: «علي» بمعنى ما عليّ. */
  iOweIndex: number | null;
  /** «علي لزبون»: مستحق الرد لزبون. */
  oweCustomerIndex: number | null;
  /** «من عليه مستحق»: «من» بداية سؤال عن الشخص. */
  fromWhoIndex: number | null;
  /** «رنا عليها كم»: «علي» ملاصقة لاسم شخص. */
  personOwedIndex: number | null;
  /** «ما انباع»: نفي قبل البيع. */
  notSoldIndex: number | null;
  /** «ما بتربح»: نفي قبل الربح. */
  notProfitIndex: number | null;
  /** «لسا ما جه»: نفي قبل المجيء. */
  notYetIndex: number | null;
  /** «ما بطلع منه ربح»: نفي قبل فعل الاتجاه. */
  notOutIndex: number | null;
  /** أي مبلغ أو سعر مذكور. */
  anyAmountIndex: number | null;
  /** «ما طلبوا»: نفي قبل الطلب. */
  notOrderedIndex: number | null;
  /** «ما سجلته»: نفي قبل التسجيل. */
  notRecordedIndex: number | null;
  /** «قيمة المشروع»: القيمة ملاصقة للمشروع. */
  projectValueIndex: number | null;
  orderNumberIndex: number | null;
  /** أنواع الفترات الواردة في النص: since_start، tomorrow، … */
  periodKinds: ReadonlySet<string>;
  /** عدد الفترات المذكورة: فترتان معاً تعني مقارنة. */
  periodCount: number;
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
  "__yesterday__",
  "__day__",
  "__week__",
  "__month__",
  "__year__",
  "__last_days__",
  "__range__",
  "__two_periods__",
  "__owe_customer__",
  "__from_who__",
  "__person_owed__",
  "__not_sold__",
  "__not_profit__",
  "__not_yet__",
  "__not_out__",
  "__two_more_less__",
  "__order_number__",
  "__not_paid__",
  "__not_delivered__",
  "__on_what__",
  "__i_owe__",
  "__any_amount__",
  "__project_value__",
  "__not_ordered__",
  "__not_recorded__",
];

/** سؤالان يتعادلان على الكلمات نفسها: يسأل أيّهما يقصد. */
export const ASK_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [11, 85],
  [36, 77],
];

/** العلامة `__x__` تعني «في النص فترة من نوع x»؛ `since` اسمها في العقد `since_start`. */
const PERIOD_KIND_BY_MARKER: Readonly<Record<string, string>> = { since: "since_start" };

/** كل علامة والدالة التي تعيد فهارس كلماتها في النص. */
const INDEX_BY_MARKER: ReadonlyArray<[string, (facts: TextFacts) => number[]]> = [
  ["__two_periods__", facts => (facts.periodCount >= 2 ? [-1] : [])],
  ["__category__", facts => one(facts.categoryIndex)],
  ["__person__", facts => [...facts.persons]],
  ["__product__", facts => [...facts.products]],
  ["__component__", facts => [...facts.components]],
  ["__percent__", facts => one(facts.percentIndex)],
  ["__amount_ba__", facts => one(facts.amountAfterBaIndex)],
  ["__not_paid__", facts => one(facts.notPaidIndex)],
  ["__not_delivered__", facts => one(facts.notDeliveredIndex)],
  ["__on_what__", facts => one(facts.onWhatIndex)],
  ["__i_owe__", facts => one(facts.iOweIndex)],
  ["__owe_customer__", facts => one(facts.oweCustomerIndex)],
  ["__from_who__", facts => one(facts.fromWhoIndex)],
  ["__person_owed__", facts => one(facts.personOwedIndex)],
  ["__not_sold__", facts => one(facts.notSoldIndex)],
  ["__not_profit__", facts => one(facts.notProfitIndex)],
  ["__not_yet__", facts => one(facts.notYetIndex)],
  ["__not_out__", facts => one(facts.notOutIndex)],
  ["__any_amount__", facts => one(facts.anyAmountIndex)],
  ["__not_ordered__", facts => one(facts.notOrderedIndex)],
  ["__not_recorded__", facts => one(facts.notRecordedIndex)],
  ["__project_value__", facts => one(facts.projectValueIndex)],
  [
    "__two_more_less__",
    facts => (facts.words.filter(word => inGroup(Q.moreLess, word)).length >= 2 ? [-1] : []),
  ],
  ["__order_number__", facts => one(facts.orderNumberIndex)],
];

/** فهرساً واحداً إن كان موجوداً وغير سالب. */
function one(index: number | null): number[] {
  return index === null || index < 0 ? [] : [index];
}

/** علامات الفترات (`__since__`، `__today__`) تعني «في النص فترة من هذا النوع». */
function periodMarkerIndexes(marker: string, facts: TextFacts): number[] {
  const kind = PERIOD_KIND_BY_MARKER[marker.slice(2, -2)] ?? marker.slice(2, -2);
  return facts.periodKinds.has(kind) ? [-1] : [];
}

function markerIndexes(marker: string, facts: TextFacts): number[] {
  const entry = INDEX_BY_MARKER.find(([name]) => name === marker);
  return entry ? entry[1](facts) : periodMarkerIndexes(marker, facts);
}

/** فهارس كلمات المجموعة: العلامات (`__x__`) والكلمات معاً، فلا تبتلع العلامة كلمات المجموعة. */
function groupIndexes(group: ReadonlySet<string>, facts: TextFacts): number[] {
  const indexes: number[] = MARKERS.filter(candidate => group.has(candidate)).flatMap(marker =>
    markerIndexes(marker, facts),
  );
  // أسماء الأشخاص والمنتجات كيانات لا مفردات: «سلمى» ليست «سلّم».
  const entities = new Set([...facts.persons, ...facts.products, ...facts.components]);
  facts.words.forEach((word, index) => {
    if (!entities.has(index) && inGroup(group, word)) indexes.push(index);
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
