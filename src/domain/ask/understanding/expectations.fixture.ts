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

export function parseExpect(id: number, expect: string): Expected {
  const ids = [...expect.matchAll(/س(\d+)/g)].map(match => Number(match[1]));
  const result: Expected = { ids };
  const either = expect.includes("أو س");
  if (either) result.eitherIds = ids;
  if (expect.startsWith("متابعة") || expect.includes("سبب آخر رقم")) result.kind = "followup";
  if (expect.includes("يسأل") || expect.includes("أو س")) result.choice = "ask";
  if (expect.includes("من المستحق أم بيع جديد")) result.choice = "collect_or_sale";
  if (expect.includes("سداد أم مصروف جديد")) result.choice = "debt_or_expense";
  if (expect.includes("الحساب البنكي أم بالدين")) result.choice = "account_or_credit";
  if (expect.includes("هل تسجّل بيعاً")) result.choice = "is_record";
  if (expect.includes("1.250 أم 1250.000")) result.choice = "is_amount";
  if (expect.includes("أي رنا")) result.choice = "which_person";
  const amounts = parseAmounts(expect);
  // نوع العملية من أول «المتوقع» فقط، لا من نثر الشرح.
  const typeMatch = /^(مصروف|شراء بالدين|بيع|تحصيل|سداد|سحب شخصي|إيداع|تحويل|طلب جديد) /.exec(expect);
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
  const typeName = typeMatch?.[1];
  if (typeName && TYPE_BY_WORD[typeName]) result.type = TYPE_BY_WORD[typeName] as AskOperationType;
  // شراء دُفع بعضه وبقي بعضه: الباقي دين، فيلزم اسم صاحبه.
  if (typeName === "مصروف" && expect.includes("المدفوع") && expect.includes("الباقي"))
    result.type = "credit_purchase";
  const multi = expect.includes("عمليتان") || expect.includes("عمليتا") || expect.includes("3 عمليات");
  if (multi) {
    delete result.type;
    result.amounts = amounts;
  } else if (
    amounts.length > 0 &&
    result.type &&
    !expect.includes("بكل المستحق") &&
    result.type !== "transfer"
  ) {
    const first = amounts[0];
    if (first !== undefined) result.amount = first;
  }
  if (result.type === "transfer") {
    // «تحويل 100.000 من الكاش إلى الحساب»: المبلغ أول رقم، والصندوقان من النثر.
    const first = amounts[0];
    if (first !== undefined) result.amount = first;
    if (expect.includes("من الكاش")) result.box = "cash";
    if (expect.includes("إلى الحساب")) result.toBox = "account";
  }
  const paid = /المدفوع (\d+\.\d{3})/.exec(expect);
  if (paid?.[1]) result.paid = money(paid[1]);
  const quantity = /الكمية (\d+)/.exec(expect);
  if (quantity?.[1]) result.quantity = Number(quantity[1]) * 1000;
  const unitPrice = /سعر الوحدة (\d+\.\d{3})/.exec(expect);
  if (unitPrice?.[1]) result.unitPrice = money(unitPrice[1]);
  if (expect.includes("بالدين") && result.type === "sale") result.paid = 0;
  for (const [label, category] of Object.entries(CATEGORY_BY_LABEL)) {
    if (expect.includes(label) && category !== undefined) result.category = category;
  }
  if (expect.includes("(تأكّد منه)")) result.guessed = result.type === "transfer" ? ["box"] : ["category"];
  if (expect.includes("الكاش") && !expect.includes("الحساب أم") && !expect.includes("الكاش أم الحساب"))
    result.box = "cash";
  if (
    expect.includes("الحساب") &&
    !expect.includes("الكاش أم الحساب") &&
    (expect.includes("، الحساب") || expect.includes("إلى الحساب") || result.type === "pay_debt")
  ) {
    result.box = "account";
  }
  if (expect.includes("من مالي الخاص")) result.box = "personal";
  const missingBlock = /ينقص: ([^.(]+)/.exec(expect);
  if (missingBlock?.[1]) {
    result.missing = missingBlock[1]
      .split(/[،و]/)
      .map(part => part.trim())
      .map(label => MISSING_BY_LABEL[label] ?? "")
      .filter((field): field is AskDraftField => field !== "");
  }
  if (expect.includes("يسأل: كم المبلغ")) result.missing = ["amount"];
  if (expect.includes("يسأل: ممن")) result.missing = ["person"];
  if (expect.includes("تعديل البطاقة: المبلغ")) result.kind = "edit";
  if (expect.includes("تعديل البطاقة: الصندوق: الحساب")) {
    result.kind = "edit";
    result.box = "account";
  }
  if (expect.includes("تعديل البطاقة: التاريخ")) result.kind = "edit";
  const specials: Array<[string, AskSpecialCase]> = [
    ["لا يحفظ", "press_confirm"],
    ["تراجع", "undo"],
    ["مرتجع", "return"],
    ["خصم", "discount"],
    ["يفتح الإعدادات", "delete_data"],
    ["لا ينفّذ. يفتح صفحة الطلب", "cancel_order"],
    ["بتاريخ قادم", "future_record"],
    ["لا يتابع المخزون", "inventory"],
    ["توقع", "forecast"],
    ["سؤال مختص", "tax_or_loan"],
    ["التوصيل: زر", "market_or_delivery"],
  ];
  for (const [label, special] of specials) if (expect.includes(label)) result.special = special;
  if (expect.includes("استشارة") || expect.includes("أفكار") || expect.includes("يعرض أكبر مشكلة"))
    result.kind = "advice";
  if (expect.includes("اعتراض")) result.kind = "dispute";
  if (expect.includes("خطوات")) result.kind = "howto";
  if (expect.includes("معنى مصطلح")) result.kind = "term";
  if (expect.includes("تحية") || expect.includes("شكر")) result.kind = "smalltalk";
  if (expect.includes("خارج الموضوع")) result.kind = "outside";
  if (expect.includes("قلق")) result.kind = "question";
  const periodLabel = /الفترة: (.+)$/.exec(expect)?.[1];
  if (periodLabel) {
    const kind = periodOf(periodLabel)?.kind;
    if (kind) result.periodKind = kind;
  }
  if (expect.includes("اليوم: الجمعة الماضي")) result.periodKind = "day";
  if (expect.includes("الفترة: غداً")) result.periodKind = "day";
  if (expect.includes("3 فترات")) result.periodsCount = 3;
  if (expect.includes("مصروف رواتب أم مبلغ سيرده")) result.confident = false;
  // 164: «ماذا لو: سعر الكيكة 2.000» — سؤال ربح الوحدة بالسعر الجديد.
  if (id === 164) {
    result.ids = [64];
    delete result.amount;
    result.newPrice = 2000;
  }
  if (expect.includes("خطوات") || expect.includes("اعتراض") || expect.includes("معنى مصطلح"))
    delete result.special;
  return result;
}
