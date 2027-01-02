/**
 * مسار التسجيل: من جملة فيها فعل عملية إلى بطاقة أو أكثر، أو إلى سؤال قصير.
 * «قبضت من رنا 20» و«دفعت لابو علي 50» و«على الحساب» و«مبيعات 5» والرقم الغامض
 * كلها تحتمل معنيين، فتُنتج سؤالاً قصيراً بخياراتها، لا تخميناً.
 */
import type {
  AskChoice,
  AskOperationDraft,
  AskOperationType,
  AskSpecialCase,
  AskUnderstanding,
} from "../conversation.js";
import type { AskNamesResponse } from "../contract.js";
import { readAmounts } from "./amounts.js";
import {
  buildDraft,
  detectType,
  receivedFrom,
  SCHEDULE,
  tookItem,
  transferImperative,
  type DraftBuild,
} from "./drafts.js";
import { ALL_OUTSTANDING, missingFields } from "./draftParts.js";
import { inGroup, MONEY, OPS } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { isRecordVerb, splitSegments } from "./segments.js";

const COLLECT_FROM = cleanedGroup("قبضت|حصلت|لميت");
const PAID_TO = cleanedGroup("دفعت|دفع|حولت");
/** «رجعت لابو علي 30»: ردّ المال لمن له عليّ سداد. */
const PAID_BACK = cleanedGroup("رجعت|رجع");
/** «سلفة»: سحب يردّه صاحبه، لا مصروفاً بالضرورة. */
const ADVANCE = cleanedGroup("سلفه|سلف|سلفة");
const OWED = cleanedGroup("دين|الدين");
/** «حصيلة» و«دين» و«مستحق»: المال الوارد سداد دين، لا عربوناً لطلب. */
const DEBT_CUES = cleanedGroup("حصيله|تحصيل|المحصل|دين|الدين|مستحق|المستحق");
/** «عطتني» و«دفعتلي»: المال وصل من المستخدم الآخر في الجملة نفسها. */
const GAVE_ME = cleanedGroup("عطاني|عطتني|اعطاني|اعطتني|دفعتلي|دفعلي|سددلي|سددتلي");
const ON_ACCOUNT = cleanedGroup("الحساب");
const NO_VERB_NOUNS = cleanedGroup(
  "مبيعات|بيع|مصروف|مصاريف|تحصيل|سحب|طلب|طلبيه|اوردر|سجل|المدفوع|المدفوعات|المقبوض|المقبوضات|المسدد|المسددات|الداخل|الداخله|الخارج|الخارجه|المصروف|المصروفات|الحصيله|الحصيلات",
);
const EXPENSE_VERBS = cleanedGroup("اعطيت|عملت|اعطي");
const RECORD_IMPERATIVE = cleanedGroup("سجل|سجلي|سجلو|سجلوها|سجلها|اسجل");
const RECORD_VERBS = [
  ...MONEY.spent,
  ...MONEY.bought,
  ...MONEY.sold,
  ...MONEY.received,
  ...MONEY.paid,
  ...OPS.withdrawal,
  ...OPS.deposit,
  ...OPS.transfer,
  ...OPS.collected,
  ...OPS.paidDebt,
  ...PAID_BACK,
  ...EXPENSE_VERBS,
  ...RECORD_IMPERATIVE,
];
const RECORD_VERB_SET = new Set(RECORD_VERBS);

export interface RecordOutcome {
  operations: AskOperationDraft[];
  choice: AskChoice | null;
  special: AskSpecialCase | null;
  unread: string[];
}

export interface RecordOptions {
  /** الجملة بلا فعل عملية («مبيعات 5»): يسأل هل هي تسجيل. */
  verbless: boolean;
}

function emptyUnderstanding(kind: AskUnderstanding["kind"]): AskUnderstanding {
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
function collectOrSale(
  draft: AskOperationDraft,
  understanding: AskUnderstanding,
  paidTotal: number | null,
): AskChoice {
  return choiceOf(
    "collect_or_sale",
    understanding,
    { operations: [draft] },
    // «سامر دفعتلي 15» بيع جديد: المال الذي وصل هو المدفوع؛ و«دفع 5 من 12» بيع بـ12 مدفوع منه 5.
    {
      operations: [
        withType({ ...draft, amountFils: paidTotal ?? draft.amountFils, paidFils: draft.amountFils }, "sale"),
      ],
    },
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

/** السلفة: مصروف بأجر، أو مبلغ يردّه صاحبه (ليس عملية من عمليات مايكرو). */
function advanceChoice(draft: AskOperationDraft, understanding: AskUnderstanding): AskChoice {
  const expense: AskOperationDraft = {
    ...withType(draft, "expense"),
    box: null,
    missing: ["box"],
    guessed: [],
  };
  return choiceOf(
    "debt_or_expense",
    understanding,
    { operations: [expense] },
    { operations: [], confident: false },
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

/** «بعت 3 كيكات ب 45»: 45 مجموع الثلاث، أم سعر الواحدة؟ */
function totalOrUnitChoice(
  mentioned: number,
  draft: AskOperationDraft,
  understanding: AskUnderstanding,
): AskChoice {
  return choiceOf(
    "is_amount",
    understanding,
    { operations: [{ ...draft, amountFils: mentioned, unitPriceFils: null }] },
    { operations: [draft] },
  );
}

/** «مبيعات 5»: هل تسجّل بيعاً بـ5.000؟ الجواب «لا» يعني أن الجملة ليست تسجيلاً. */
function isRecordChoice(operations: AskOperationDraft[], understanding: AskUnderstanding): AskChoice {
  const no = { ...emptyUnderstanding("unknown"), confident: false };
  return {
    reason: "is_record",
    options: [{ label: "", understanding: { ...understanding, operations } }, option(no, {})],
  };
}

function personChoice(names: string[], draft: AskOperationDraft, understanding: AskUnderstanding): AskChoice {
  const options = names.map(name => option(understanding, { operations: [{ ...draft, personName: name }] }));
  return { reason: "which_person", options };
}

/** سؤال الشخص أولاً؛ وما بعده من أسئلة (سداد أم مصروف؟) يبقى معلقًا في خياره حتى يُسأل بعده. */
function personThen(
  names: string[],
  draft: AskOperationDraft,
  understanding: AskUnderstanding,
  next: AskChoice | null,
): AskChoice | null {
  const choice = personChoice(names, draft, understanding);
  return next === null
    ? choice
    : {
        ...choice,
        options: choice.options.map(({ label, understanding: picked }) => ({
          label,
          understanding: { ...picked, choice: next },
        })),
      };
}

/** الغموض في الأرقام والأسماء: رقم ببدائل، أو عدة أسماء طابقت. */
function wordingChoice(build: DraftBuild, understanding: AskUnderstanding): AskChoice | null {
  if (build.alternatives) return isAmountChoice(build.alternatives, build.draft, understanding);
  if (build.totalOrUnit !== null) return totalOrUnitChoice(build.totalOrUnit, build.draft, understanding);
  return null;
}

/** «على الحساب»: دُفع في الحساب البنكي، أم بالدين؟ */
function onAccount(words: readonly string[]): boolean {
  return has(words, ON_ACCOUNT) && has(words, cleanedGroup("علي|على"));
}

/** «قبضت من رنا 20»، «سامر دفعلي 15»، «سامر دفع 15»: المال وصل من شخص عليه لي، فتحصيل أم بيع جديد؟
 * «سلمى دفعت كل اللي عليها»: كل المستحق تحصيل مؤكد لا يُسأل عنه. */
function receivedChoice(
  draft: AskOperationDraft,
  words: readonly string[],
  understanding: AskUnderstanding,
  build: DraftBuild,
): AskChoice | null {
  const wholeDue = draft.type === "collect" && draft.amountFils === null;
  const collectFrom =
    draft.type === "collect" &&
    draft.personName !== null &&
    !wholeDue &&
    (has(words, COLLECT_FROM) || receivedFrom(words));
  return collectFrom ? collectOrSale(draft, understanding, build.paidTotal) : null;
}

/** «دفعت لابو علي 50»: سداد دين أم مصروف؟ */
function paidToSomeoneChoice(
  draft: AskOperationDraft,
  words: readonly string[],
  understanding: AskUnderstanding,
): AskChoice | null {
  const paidTo = draft.type === "expense" && draft.personName !== null && draft.category === null;
  return paidTo && has(words, PAID_TO) ? debtOrExpense(draft, understanding) : null;
}

/** الغموض في المعنى: الحساب أم الدين، المستحق أم بيع، سداد أم مصروف، سلفة أم أجر. */
function meaningChoice(
  draft: AskOperationDraft,
  words: readonly string[],
  understanding: AskUnderstanding,
  build: DraftBuild,
): AskChoice | null {
  if (draft.type === "sale" && onAccount(words)) return accountOrCredit(draft, understanding);
  const received = receivedChoice(draft, words, understanding, build);
  if (received) return received;
  const paid = paidToSomeoneChoice(draft, words, understanding);
  if (paid) return paid;
  // «الموظف سحب 20 سلفة»: مصروف رواتب، أم مبلغ سيرده؟
  if (draft.type === "withdrawal" && has(words, ADVANCE)) return advanceChoice(draft, understanding);
  return null;
}

/** سؤال الجزء: الغموض في معناه أولاً (سداد أم مصروف؟)، ثم اسمه (أي رنا؟) مع تعليق سؤال المعنى في خياره. */
function choiceFor(
  build: DraftBuild,
  words: readonly string[],
  understanding: AskUnderstanding,
): AskChoice | null {
  const wording = wordingChoice(build, understanding);
  if (wording) return wording;
  const meaning = meaningChoice(build.draft, words, understanding, build);
  return build.personOptions.length > 1
    ? personThen(build.personOptions, build.draft, understanding, meaning)
    : meaning;
}

/** هل في الجملة فعل عملية أو اسم عملية؟ («اخذ» المجرّدة فعل فقط بمنتج يأخذه الزبون.) */
export function looksLikeRecord(words: readonly string[], products: readonly string[] = []): boolean {
  return (
    tookItem(words, products) ||
    transferImperative(words) ||
    words.some(word => inGroup(RECORD_VERB_SET, word)) ||
    has(words, NO_VERB_NOUNS)
  );
}

/** «اخذت قرض 1000»، «اعطيت سامر 20 دين»: قرض وسلفة، وليستا من عمليات مايكرو. */
export function isLoan(words: readonly string[]): boolean {
  const gave = has(words, cleanedGroup("اعطيت|عطيت|اخذت")) && has(words, cleanedGroup("دين|سلفه"));
  return has(words, cleanedGroup("قرض|قروض")) || (gave && !has(words, MONEY.spent));
}

/** فعل عملية حقيقي («دخل»، «بعت») أو «سجل» الأمر؛ أما «مبيعات 5» فاسم ورقم بلا فعل. */
export function recordVerbIn(words: readonly string[], products: readonly string[] = []): boolean {
  return (
    tookItem(words, products) ||
    transferImperative(words) ||
    words.some(
      word =>
        inGroup(RECORD_VERB_SET, word) &&
        // «سحبت» فعل وإن كانت نواته «سحب» من الأسماء.
        (isRecordVerb(word) || inGroup(RECORD_IMPERATIVE, word) || !inGroup(NO_VERB_NOUNS, word)),
    )
  );
}

/** «كل الي عليها»، «قسط الايجار»: مبلغ بلا رقم هو كل المستحق أو الموعد. */
function dueWithoutNumber(words: readonly string[]): boolean {
  if (has(words, SCHEDULE)) return true;
  // «سددت دين ابو علي كامل»: كل الدين بلا رقم.
  if (has(words, ALL_OUTSTANDING) && has(words, cleanedGroup("دين|الدين"))) return true;
  return words.some(
    (word, index) => inGroup(ALL_OUTSTANDING, word) && /^(ال|اللي|الي|دين|حساب)/.test(words[index + 1] ?? ""),
  );
}

/** في الجملة ما يُسجَّل: رقم مبلغ (لا تاريخ ولا وقت)، أو «سجل» بلا رقم فيسأل عن المبلغ. */
export function hasAmountToRecord(text: string, names: AskNamesResponse, words: readonly string[]): boolean {
  const mentions = readAmounts(text, { products: names.products.map(product => product.name) });
  const money = mentions.some(
    mention =>
      (mention.kind === "amount" || mention.kind === "unit_price" || mention.kind === "quantity") &&
      !mention.relative,
  );
  if (money) return true;
  return mentions.length === 0 && (has(words, RECORD_IMPERATIVE) || dueWithoutNumber(words));
}

/** رقم في الجملة لم يدخل في أي بطاقة («والتوصيل 3»): لا يُسقط بصمت. */
function unusedNumbers(
  text: string,
  products: readonly string[],
  operations: readonly AskOperationDraft[],
): string[] {
  const used = new Set(
    operations.flatMap(operation => [operation.amountFils, operation.unitPriceFils, operation.paidFils]),
  );
  return readAmounts(text, { products })
    .filter(
      mention =>
        (mention.kind === "amount" || mention.kind === "unit_price") &&
        mention.fils !== null &&
        !used.has(mention.fils),
    )
    .map(mention => mention.raw);
}

/** ضمائر الغائب المتصلة بحرف: تعود على شخص في جملة سابقة فلا يُعرف اتجاه المال منها. */
const PRONOUN_OBJECT = new Set(["منه", "منها", "منهم", "منهن", "لها", "لهم", "لهن"]);

/** صندوق مذكور مرة واحدة في آخر الجملة («3 كهربا و 5 غاز كاش») يصير صندوق كل عملية ناقصته. */
function shareBox(operations: AskOperationDraft[]): AskOperationDraft[] {
  const boxes = new Set(operations.flatMap(operation => (operation.box === null ? [] : [operation.box])));
  if (boxes.size !== 1) return operations;
  const box = [...boxes][0] ?? null;
  return operations.map(operation =>
    operation.box !== null || !operation.missing.includes("box")
      ? operation
      : { ...operation, box, missing: operation.missing.filter(field => field !== "box") },
  );
}

/** السؤال عن عملية واحدة لا يُسقط بقية عمليات الجملة من خياراته. */
function withOthers(choice: AskChoice | null, operations: AskOperationDraft[], asked: number) {
  if (!choice || operations.length < 2) return choice;
  return {
    ...choice,
    options: choice.options.map(({ label, understanding }) => {
      const replaced = operations.flatMap((operation, index) =>
        index === asked ? understanding.operations : [operation],
      );
      return { label, understanding: { ...understanding, operations: replaced } };
    }),
  };
}

/** «مبارح بعت 120 كاش و 30 كليك»: التاريخ المذكور أولاً لما بعده، مع «تأكّد منه». */
function shareDate(operations: AskOperationDraft[]): AskOperationDraft[] {
  const first = operations[0]?.effectiveOn ?? null;
  if (first === null || operations[0]?.type === "order") return operations;
  return operations.map(operation =>
    operation.effectiveOn !== null || operation.type === "order"
      ? operation
      : { ...operation, effectiveOn: first, guessed: [...operation.guessed, "date" as const] },
  );
}

/** «صرفت 100 كهرباء والباقي دين»: الباقي بلا مبلغ، فلا يُسجَّل المصروف أو البيع كأنه كامل بلا تنبيه. */
function unsizedDebt(words: readonly string[], operations: readonly AskOperationDraft[]): string[] {
  const paidOnly = operations.some(
    ({ type, paidFils, box }) =>
      paidFils === null && (type === "expense" || (type === "sale" && box !== null)),
  );
  return paidOnly ? words.filter(word => inGroup(OWED, word)) : [];
}

/** «استلمت عربون 10»: العربون بلا منتج وبلا سؤال دفعة مقدمة لطلب، فالمدفوع هو العربون والسعر الكلي يُسأل عنه؛ لا تحصيل دين. */
function prepaymentOrderBuild(build: DraftBuild): DraftBuild {
  const { draft, words } = build;
  const prepaymentOnly =
    draft.type === "collect" &&
    draft.itemName === null &&
    draft.amountFils !== null &&
    has(words, OPS.prepayment) &&
    !has(words, DEBT_CUES);
  if (!prepaymentOnly) return build;
  const order: AskOperationDraft = {
    ...draft,
    type: "order",
    amountFils: null,
    paidFils: draft.amountFils,
    effectiveOn: null,
    missing: [],
  };
  return { ...build, draft: { ...order, missing: missingFields("order", order, false) } };
}

/** «رنا اخذت كيكة ب 20 وعطتني خمسة عربون»: المال الذي أعطاه الزبون بعد بيعه أو طلبه جزء مدفوع من سعره، لا عملية ثانية. */
function paymentPartOf(build: DraftBuild): boolean {
  const { draft, words } = build;
  return (
    (has(words, OPS.prepayment) || has(words, GAVE_ME)) &&
    draft.itemName === null &&
    draft.category === null &&
    draft.personName === null &&
    draft.amountFils !== null &&
    ["collect", "expense", "sale"].includes(draft.type)
  );
}

/** أجزاء الجملة بطاقاتها بالترتيب، والضمير الذي لا يُفهم منه اتجاه المال في `bareNumbers`. */
function buildsOf(
  text: string,
  today: string,
  names: AskNamesResponse,
  options: RecordOptions,
  bareNumbers: string[],
): DraftBuild[] {
  const products = names.products.map(product => product.name);
  const builds: DraftBuild[] = [];
  // بلا فعل: «كهربا 20» مصروف، ويُسأل عنه قبل التسجيل.
  let inherited: AskOperationType | null = options.verbless ? "expense" : null;
  for (const segment of splitSegments(text, products)) {
    const build = buildDraft(segment, today, names, inherited, products);
    if (!build) continue;
    if (mergePayment(builds, build)) continue;
    // «بعت كيكة ب 5 واخذت منه 2»: ضمير يعود على شخص العملية السابقة لا يُفهم منه اتجاه المال.
    if (builds.length > 0 && build.words.some(word => PRONOUN_OBJECT.has(word))) {
      bareNumbers.push(...build.words.filter(word => PRONOUN_OBJECT.has(word)));
      continue;
    }
    inherited = build.draft.type;
    builds.push(build);
  }
  return builds;
}

/** بلا سؤال على أي جزء، العربون المجرد دفعة مقدمة لطلب. */
function finalBuilds(builds: DraftBuild[], asked: number): DraftBuild[] {
  return asked >= 0 ? builds : builds.map(prepaymentOrderBuild);
}

/** يدمج المال الوارد في العملية السابقة مدفوعاً إن كانت بيعاً أو طلباً بلا مدفوع؛ true إذا دُمج. */
function mergePayment(builds: DraftBuild[], build: DraftBuild): boolean {
  const previous = builds.at(-1);
  if (!previous || !paymentPartOf(build) || !takesPayment(previous.draft)) return false;
  const paid: AskOperationDraft = {
    ...previous.draft,
    paidFils: build.draft.amountFils,
    box: previous.draft.box ?? build.draft.box,
    missing: [],
  };
  previous.draft = { ...paid, missing: missingFields(paid.type, paid, false) };
  return true;
}

/** البيع أو الطلب السابق بمنتج لم يُذكر مدفوعه: المال الوارد بعده مدفوع منه. */
function takesPayment(draft: AskOperationDraft): boolean {
  return (
    (draft.type === "sale" || draft.type === "order") && draft.itemName !== null && draft.paidFils === null
  );
}

export function recordOutcome(
  text: string,
  words: readonly string[],
  today: string,
  names: AskNamesResponse,
  options: RecordOptions,
): RecordOutcome {
  const understanding = emptyUnderstanding("record");
  const products = names.products.map(product => product.name);
  const bareNumbers: string[] = [];
  const builds = buildsOf(text, today, names, options, bareNumbers);
  if (builds.length === 0) return { operations: [], choice: null, special: null, unread: bareNumbers };
  const choices = builds.map(build => choiceFor(build, words, understanding));
  const asked = choices.findIndex(candidate => candidate !== null);
  const final = finalBuilds(builds, asked);
  const operations = shareBox(shareDate(final.map(build => build.draft)));
  const choice =
    withOthers(choices[asked] ?? null, operations, asked) ??
    (options.verbless ? isRecordChoice(operations, understanding) : null);
  return {
    operations,
    choice,
    special: builds.some(build => build.future) ? "future_record" : null,
    unread:
      choice === null
        ? [
            ...bareNumbers,
            ...unusedNumbers(text, products, operations),
            ...builds.flatMap(build => build.otherItems),
            ...unsizedDebt(words, operations),
          ]
        : [],
  };
}

export { emptyUnderstanding, detectType };
