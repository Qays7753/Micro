/**
 * مسار التسجيل: من جملة فيها فعل عملية إلى بطاقة أو أكثر، أو إلى سؤال قصير.
 * «قبضت من رنا 20» و«دفعت لابو علي 50» و«على الحساب» و«مبيعات 5» والرقم الغامض
 * كلها تحتمل معنيين، فتُنتج سؤالاً قصيراً بخياراتها، لا تخميناً.
 */
import type {
  AskChoice,
  AskDraftField,
  AskOperationDraft,
  AskOperationType,
  AskSpecialCase,
  AskUnderstanding,
} from "../conversation.js";
import type { AskNamesResponse } from "../contract.js";
import { readAmounts } from "./amounts.js";
import { buildDraft, detectType, type DraftBuild } from "./drafts.js";
import { inGroup, MONEY, OPS } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { normalizeArabic } from "./normalize.js";
import { splitSegments } from "./segments.js";

const COLLECT_FROM = cleanedGroup("قبضت|حصلت|لميت");
const PAID_TO = cleanedGroup("دفعت|دفع");
const ON_ACCOUNT = cleanedGroup("الحساب");
const NO_VERB_NOUNS = cleanedGroup("مبيعات|بيع|مصروف|مصاريف|تحصيل|سحب|طلب|طلبيه|اوردر|سجل");

export interface RecordOutcome {
  operations: AskOperationDraft[];
  choice: AskChoice | null;
  special: AskSpecialCase | null;
  unread: string[];
}

function base(kind: AskUnderstanding["kind"]): AskUnderstanding {
  return {
    kind,
    source: "micro",
    confident: true,
    questionIds: [],
    period: null,
    compare: null,
    filter: {},
    params: {},
    operations: [],
    topic: null,
    choice: null,
    unread: [],
  };
}

function has(words: readonly string[], group: ReadonlySet<string>): boolean {
  return words.some(word => inGroup(group, word));
}

function withType(draft: AskOperationDraft, type: AskOperationType): AskOperationDraft {
  return { ...draft, type };
}

function option(
  understanding: AskUnderstanding,
  overrides: Partial<AskUnderstanding>,
): AskChoice["options"][number] {
  return { label: "", understanding: { ...understanding, ...overrides } };
}

/** سؤال قصير بأحد المعنيين. */
function choiceOf(
  reason: AskChoice["reason"],
  understanding: AskUnderstanding,
  left: Partial<AskUnderstanding>,
  right: Partial<AskUnderstanding>,
): AskChoice {
  return { reason, options: [option(understanding, left), option(understanding, right)] };
}

/** «سجل بيع 25 لرنا على الحساب»: الحساب البنكي أم بالدين؟ */
function accountOrCredit(draft: AskOperationDraft, understanding: AskUnderstanding): AskChoice {
  return choiceOf(
    "account_or_credit",
    understanding,
    { operations: [withType({ ...draft, paidFils: null, box: "account" }, "sale")] },
    { operations: [withType({ ...draft, paidFils: 0, box: null }, "sale")] },
  );
}

/** «قبضت من رنا 20»: من المستحق أم بيع جديد؟ */
function collectOrSale(draft: AskOperationDraft, understanding: AskUnderstanding): AskChoice {
  return choiceOf(
    "collect_or_sale",
    understanding,
    { operations: [draft] },
    { operations: [withType({ ...draft, paidFils: null }, "sale")] },
  );
}

/** «دفعت لابو علي 50»: سداد أم مصروف جديد؟ */
function debtOrExpense(draft: AskOperationDraft, understanding: AskUnderstanding): AskChoice {
  return choiceOf(
    "debt_or_expense",
    understanding,
    { operations: [withType(draft, "pay_debt")] },
    { operations: [draft] },
  );
}

function isAmountChoice(
  alternatives: number[],
  draft: AskOperationDraft,
  understanding: AskUnderstanding,
): AskChoice {
  const options = alternatives.map(value =>
    option(understanding, { operations: [{ ...draft, amountFils: value }] }),
  );
  return { reason: "is_amount", options };
}

function choiceFor(
  build: DraftBuild,
  words: readonly string[],
  understanding: AskUnderstanding,
): AskChoice | null {
  const { draft } = build;
  if (build.alternatives) return isAmountChoice(build.alternatives, draft, understanding);
  if (build.personOptions.length > 1) {
    const options = build.personOptions.map(name =>
      option(understanding, { operations: [{ ...draft, personName: name }] }),
    );
    return { reason: "which_person", options };
  }
  if (has(words, ON_ACCOUNT) && has(words, cleanedGroup("علي|على")) && draft.type === "sale") {
    return accountOrCredit(draft, understanding);
  }
  if (draft.type === "collect" && has(words, COLLECT_FROM) && draft.personName !== null) {
    return collectOrSale(draft, understanding);
  }
  if (
    draft.type === "expense" &&
    draft.personName !== null &&
    draft.category === null &&
    has(words, PAID_TO)
  ) {
    return debtOrExpense(draft, understanding);
  }
  return null;
}

/** هل في الجملة فعل عملية أو اسم عملية؟ */
export function looksLikeRecord(words: readonly string[]): boolean {
  const verbs = [
    ...MONEY.spent,
    ...MONEY.bought,
    ...MONEY.sold,
    ...MONEY.received,
    ...MONEY.paid,
    ...OPS.withdrawal,
    ...OPS.deposit,
    ...OPS.transfer,
    ...OPS.collected,
  ];
  return (
    words.some(word => inGroup(new Set(verbs), word)) ||
    has(words, NO_VERB_NOUNS) ||
    has(words, EXPENSE_VERBS)
  );
}

/** في الجملة ما يُسجَّل: رقم مبلغ (لا تاريخ ولا وقت)، أو «سجل» بلا رقم فيسأل عن المبلغ. */
export function hasAmountToRecord(text: string, names: AskNamesResponse): boolean {
  const mentions = readAmounts(text, { products: names.products.map(product => product.name) });
  const money = mentions.some(
    mention =>
      (mention.kind === "amount" || mention.kind === "unit_price" || mention.kind === "quantity") &&
      !mention.relative,
  );
  const imperative = mentions.length === 0 && has(wordsOf(text), RECORD_IMPERATIVE);
  return money || imperative;
}

const RECORD_IMPERATIVE = cleanedGroup("سجل|سجلي|سجلو");
const EXPENSE_VERBS = cleanedGroup("اعطيت|عملت|اعطي");

function wordsOf(text: string): string[] {
  return normalizeArabic(text).text.split(" ").filter(Boolean);
}

export function recordOutcome(
  text: string,
  words: readonly string[],
  today: string,
  names: AskNamesResponse,
): RecordOutcome {
  const understanding = base("record");
  const products = names.products.map(product => product.name);
  const builds: DraftBuild[] = [];
  let inherited: AskOperationType | null = null;
  for (const segment of splitSegments(text)) {
    const build = buildDraft(segment, today, names, inherited, products);
    if (!build) continue;
    inherited = build.draft.type;
    builds.push(build);
  }
  if (builds.length === 0) {
    return { operations: [], choice: isRecordChoice(text, today, names), special: null, unread: [] };
  }
  const operations = builds.map(build => build.draft);
  const future = builds.some(build => build.future);
  const choice =
    builds.map(build => choiceFor(build, words, understanding)).find(candidate => candidate !== null) ?? null;
  return {
    operations,
    choice,
    special: future ? "future_record" : null,
    unread: [],
  };
}

/** «مبيعات 5»: هل تسجّل بيعاً بـ5.000؟ */
function isRecordChoice(text: string, today: string, names: AskNamesResponse): AskChoice | null {
  const amounts = readAmounts(text);
  const amount = amounts.find(mention => mention.kind === "amount" && mention.fils !== null);
  if (!amount || amount.fils === null) return null;
  const draft: AskOperationDraft = {
    type: "sale",
    amountFils: amount.fils,
    unitPriceFils: null,
    quantityMilli: null,
    paidFils: null,
    category: null,
    personName: null,
    itemName: null,
    box: null,
    toBox: null,
    effectiveOn: today,
    timeMinutes: null,
    missing: ["box"] satisfies AskDraftField[],
    guessed: [],
  };
  const understanding = base("record");
  return {
    reason: "is_record",
    options: [
      { label: "", understanding: { ...understanding, operations: [draft] } },
      { label: "", understanding: { ...base("question"), questionIds: [85] } },
    ],
  };
}

export { base as emptyUnderstanding, detectType };
