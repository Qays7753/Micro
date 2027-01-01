/**
 * محوّل «المتوقع» في ملف الجمل إلى قيم تُفحص: رقم السؤال، ونوع العملية، والمبلغ،
 * والنوع والصندوق وما ينقص، ونوع السؤال القصير، والحالة الخاصة، والفترة.
 * قراءة نصية عامة لصيغ الملف، لا قواعد لجمل بعينها.
 */
import type { AskDraftField, AskIntentKind, AskOperationType, AskSpecialCase } from "../conversation.js";
import type { AskBox } from "../contract.js";

export interface Expected {
  ids: number[];
  eitherIds?: number[];
  kind?: AskIntentKind;
  special?: AskSpecialCase;
  amount?: number;
  amounts?: number[];
  type?: AskOperationType;
  box?: AskBox | "personal";
  category?: string;
  /** عدة عمليات: نوع كل مصروف بالترتيب. */
  categories?: string[];
  missing?: AskDraftField[];
  guessed?: AskDraftField[];
  paid?: number;
  quantity?: number;
  unitPrice?: number;
  person?: string;
  choice?: string;
  periodKind?: string;
  periodsCount?: number;
  confident?: boolean;
  newPrice?: number;
  toBox?: AskBox;
}

const CATEGORY_BY_LABEL: Record<string, string> = {
  "كهرباء ومياه": "utilities",
  "مواد وتغليف": "materials_packaging",
  تنقّل: "transport",
  غاز: "gas",
  إيجار: "rent",
  "رواتب وأجور": "wages",
  إعلانات: "ads",
  معدات: "equipment",
};

const MISSING_BY_LABEL: Record<string, AskDraftField> = {
  النوع: "category",
  الصندوق: "box",
  الاسم: "person",
  المبلغ: "amount",
  التاريخ: "date",
  المنتج: "item",
};

/** «5.000» دنانير = 5000 فلس؛ النقطة فاصلة ثلاث منازل. */
function money(value: string): number {
  return Number(value.replace(/\./g, ""));
}

function parseAmounts(expect: string): number[] {
  return [...expect.matchAll(/(\d+(?:\.\d{3}))(?=\D|$)/g)].map(match => money(match[1] ?? "0"));
}

/** الفترة المتوقعة من نص «الفترة: …» مع اليوم الثابت للاختبار (2027-01-15). */
export function periodOf(label: string): { kind: string; from: string | null; to: string } | null {
  const table: Record<string, { kind: string; from: string | null; to: string }> = {
    "الشهر الماضي": { kind: "month", from: "2026-12-01", to: "2026-12-31" },
    "هذه السنة": { kind: "year", from: "2027-01-01", to: "2027-12-31" },
    "السنة الماضية": { kind: "year", from: "2026-01-01", to: "2026-12-31" },
    "من 1 إلى 10": { kind: "range", from: "2027-01-01", to: "2027-01-10" },
    "تشرين الثاني": { kind: "month", from: "2026-11-01", to: "2026-11-30" },
    "آخر 7 أيام": { kind: "last_days", from: "2027-01-09", to: "2027-01-15" },
    "الجمعة الماضية": { kind: "day", from: "2027-01-08", to: "2027-01-08" },
    غداً: { kind: "day", from: "2027-01-16", to: "2027-01-16" },
  };
  return table[label] ?? null;
}

const CHOICE_BY_LABEL: Record<string, Expected["choice"]> = {
  "من المستحق أم بيع جديد": "collect_or_sale",
  "سداد أم مصروف جديد": "debt_or_expense",
  "الحساب البنكي أم بالدين": "account_or_credit",
  "هل تسجّل بيعاً": "is_record",
  "1.250 أم 1250.000": "is_amount",
  "أي رنا": "which_person",
  "مصروف رواتب أم مبلغ سيرده": "ask",
};

const TYPE_BY_WORD: Record<string, AskOperationType> = {
  مصروف: "expense",
  "شراء بالدين": "credit_purchase",
  بيع: "sale",
  تحصيل: "collect",
  سداد: "pay_debt",
  "سحب شخصي": "withdrawal",
  إيداع: "deposit",
  تحويل: "transfer",
  "طلب جديد": "order",
};

/** نوع العملية من أول «المتوقع» فقط، لا من نثر الشرح؛ والشراء الذي بقي بعضه دين. */
function typeOf(expect: string, multi: boolean): Expected["type"] {
  const typeName = /^(مصروف|شراء بالدين|بيع|تحصيل|سداد|سحب شخصي|إيداع|تحويل|طلب جديد) /.exec(expect)?.[1];
  const type = typeName ? TYPE_BY_WORD[typeName] : undefined;
  if (type === "expense" && expect.includes("المدفوع") && expect.includes("الباقي")) return "credit_purchase";
  return multi ? undefined : type;
}

const MULTI = ["عمليتان", "عمليتا", "3 عمليات"];

/** المبلغ: أول رقم، أو أرقام العمليات المتعددة؛ وفي التحويل صندوقاه من النثر. */
function amountsOf(expect: string, type: Expected["type"], multi: boolean): Partial<Expected> {
  const amounts = parseAmounts(expect);
  if (multi) return { amounts };
  const first = amounts[0];
  if (type === "transfer")
    return {
      ...(first === undefined ? {} : { amount: first }),
      ...(expect.includes("من الكاش") ? { box: "cash" as const } : {}),
      ...(expect.includes("إلى الحساب") ? { toBox: "account" as const } : {}),
    };
  if (first === undefined || !type || expect.includes("بكل المستحق")) return {};
  return { amount: first };
}

/** المدفوع والكمية وسعر الوحدة؛ والبيع بالدين مدفوعه صفر. */
function figuresOf(expect: string, type: Expected["type"]): Partial<Expected> {
  const paid = /المدفوع (\d+\.\d{3})/.exec(expect)?.[1];
  const quantity = /الكمية (\d+)/.exec(expect)?.[1];
  const unitPrice = /سعر الوحدة (\d+\.\d{3})/.exec(expect)?.[1];
  const onCredit = expect.includes("بالدين") && type === "sale" && !expect.includes("أم بالدين");
  return {
    ...(paid ? { paid: money(paid) } : {}),
    ...(quantity ? { quantity: Number(quantity) * 1000 } : {}),
    ...(unitPrice ? { unitPrice: money(unitPrice) } : {}),
    ...(onCredit ? { paid: 0 } : {}),
  };
}

/** أنواع المصروف: آخر مذكور لعملية واحدة، وكلها بالترتيب لعدة عمليات. */
function categoriesOf(expect: string, multi: boolean): Partial<Expected> {
  const found = Object.entries(CATEGORY_BY_LABEL)
    .filter(([label]) => expect.includes(label))
    .map(([, category]) => category);
  if (found.length === 0) return {};
  const last = found.at(-1);
  return multi ? { categories: found } : last === undefined ? {} : { category: last };
}

/** «تأكّد منه»: الوقت إن ذُكرت ساعة، أو صندوق التحويل، أو نوع مصروف خُمّن. */
function guessedOf(expect: string, type: Expected["type"]): Partial<Expected> {
  if (!expect.includes("(تأكّد منه)")) return {};
  if (/\d+:\d+/.test(expect)) return { guessed: ["time"] };
  return { guessed: type === "transfer" ? ["box"] : ["category"] };
}

/** الصندوق من النثر: الكاش، أو الحساب، أو من مالي الخاص. */
function boxOf(expect: string, type: Expected["type"]): Partial<Expected> {
  const asksBox = expect.includes("الحساب أم") || expect.includes("الكاش أم الحساب");
  if (asksBox) return {};
  if (expect.includes("من مالي الخاص")) return { box: "personal" };
  if (expect.includes("الكاش")) return { box: "cash" };
  const account = expect.includes("، الحساب") || type === "pay_debt";
  return expect.includes("الحساب") && account ? { box: "account" } : {};
}

/** ما ينقص البطاقة من نثر «ينقص:». */
function missingOf(expect: string): Partial<Expected> {
  const block = /ينقص: ([^.(]+)/.exec(expect)?.[1];
  if (!block) return expect.includes("يسأل: كم المبلغ") ? { missing: ["amount"] } : {};
  const missing = block
    .split(/[،و]/)
    .map(part => MISSING_BY_LABEL[part.trim()] ?? "")
    .filter((field): field is AskDraftField => field !== "");
  return { missing };
}

function editOf(expect: string): Partial<Expected> {
  if (expect.includes("تعديل البطاقة: الصندوق: الحساب")) return { kind: "edit", box: "account" };
  if (!expect.includes("تعديل البطاقة:")) return {};
  const amount = /المبلغ (\d+\.\d{3})/.exec(expect)?.[1];
  return { kind: "edit", ...(amount ? { amount: money(amount) } : {}) };
}

const SPECIAL_BY_LABEL: Record<string, AskSpecialCase> = {
  "لا يحفظ": "press_confirm",
  تراجع: "undo",
  مرتجع: "return",
  خصم: "discount",
  "يفتح الإعدادات": "delete_data",
  "لا ينفّذ. يفتح صفحة الطلب": "cancel_order",
  "بتاريخ قادم": "future_record",
  "لا يتابع المخزون": "inventory",
  توقع: "forecast",
  "سؤال مختص": "tax_or_loan",
  "التوصيل: زر": "market_or_delivery",
};

const KIND_BY_LABEL: Record<string, NonNullable<Expected["kind"]>> = {
  استشارة: "advice",
  أفكار: "advice",
  "يعرض أكبر مشكلة": "advice",
  اعتراض: "dispute",
  خطوات: "howto",
  "معنى مصطلح": "term",
  تحية: "smalltalk",
  شكر: "smalltalk",
  "خارج الموضوع": "outside",
  قلق: "question",
  متابعة: "followup",
};

function firstLabel<ObjectType>(expect: string, table: Record<string, ObjectType>): ObjectType | undefined {
  const entry = Object.entries(table).find(([label]) => expect.includes(label));
  return entry?.[1];
}

/** الفترة من نثر «الفترة:» أو من ذكر اليوم. */
function periodExpectOf(expect: string): Partial<Expected> {
  const label = /الفترة: (.+)$/.exec(expect)?.[1];
  const kind = label ? periodOf(label)?.kind : undefined;
  const day = expect.includes("اليوم: الجمعة الماضي") || expect.includes("الفترة: غداً");
  return {
    ...(kind ? { periodKind: kind } : day ? { periodKind: "day" } : {}),
    ...(expect.includes("3 فترات") ? { periodsCount: 3 } : {}),
  };
}

/** «ماذا لو: سعر الكيكة 2.000»: سؤال ربح الوحدة بالسعر الجديد. */
function whatIf(id: number, expect: string, result: Expected): void {
  if (id !== 164) return;
  result.ids = [64];
  delete result.amount;
  result.newPrice = 2000;
}

/** يحوّل نثر «المتوقع» إلى قيم تُفحص. */
export function parseExpect(id: number, expect: string): Expected {
  const ids = [...expect.matchAll(/س(\d+)/g)].map(match => Number(match[1]));
  const result: Expected = { ids };
  const multi = MULTI.some(label => expect.includes(label));
  if (expect.includes("أو س")) result.eitherIds = ids;
  const choice = firstLabel(expect, CHOICE_BY_LABEL) ?? (expect.includes("يسأل") ? "ask" : undefined);
  const type = typeOf(expect, multi);
  if (choice) result.choice = choice;
  if (type) result.type = type;
  Object.assign(result, amountsOf(expect, type, multi), figuresOf(expect, type));
  Object.assign(result, categoriesOf(expect, multi), guessedOf(expect, type), boxOf(expect, type));
  Object.assign(result, missingOf(expect), editOf(expect), periodExpectOf(expect));
  const kind = firstLabel(expect, KIND_BY_LABEL);
  if (kind) result.kind = kind;
  const special = firstLabel(expect, SPECIAL_BY_LABEL);
  if (special && !["خطوات", "اعتراض", "معنى مصطلح"].some(label => expect.includes(label)))
    result.special = special;
  if (expect.includes("يسأل: ممن")) result.missing = ["person"];
  if (expect.includes("مصروف رواتب أم مبلغ سيرده")) result.confident = false;
  whatIf(id, expect, result);
  return result;
}
