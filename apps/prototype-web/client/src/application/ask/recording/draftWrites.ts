/**
 * من بطاقة «اسأل مايكرو» إلى مدخلات دوال الحفظ (البند ف7، جدول القسم 6 من 3-CALCULATIONS.md).
 *
 * التخطيط نقي: يحوّل البطاقة إلى كتابات مرتبة، لكل منها مفتاح طلب ثابت مشتق من مفتاح
 * البطاقة، فلا تتكرر العملية عند إعادة المحاولة. والتنفيذ في `saveDraftWrites`:
 * واحدة بعد واحدة، وإن فشلت واحدة توقّف الباقي وبقيت المحفوظة.
 *
 * لا تُحفظ بطاقة فيها نقص (`missing`)، ولا دين بلا اسم، ولا موعد دفع بلا
 * دفعة مفتوحة، ولا تحصيل بلا مبلغ. النصوص التي يراها المستخدم ليست هنا؛ هي من النصوص المعتمدة.
 */
import type { AskDraftCheck, AskOperationDraft, AskNamesResponse } from "@micro-domain/ask/index.js";

export type DraftWriteKind =
  | "expense"
  | "credit_purchase"
  | "sale_delivered"
  | "order"
  | "prepayment"
  | "collect"
  | "pay_debt"
  | "pay_schedule"
  | "withdrawal"
  | "deposit"
  | "transfer";

/** نتيجة دالة حفظ واحدة من `writes.ts`، بالقدر الذي يحتاجه ما بعدها. */
export interface WriteOutcome {
  outcome: "applied" | "replay";
  result: { operationId?: string; data?: { saleId?: string } };
}

export interface DoneWrite {
  kind: DraftWriteKind;
  requestId: string;
  outcome: WriteOutcome;
}

export interface DraftWrite {
  kind: DraftWriteKind;
  requestId: string;
  /** مدخل دالة الحفظ بلا مفتاح؛ يُبنى بعد نجاح ما قبله، وnull إن انقطع ما يعتمد عليه. */
  input: (previous: readonly DoneWrite[]) => Record<string, unknown> | null;
}

/** دالة الحفظ (من `writes.ts`) تُمرَّر، حتى يُختبر التخطيط والتنفيذ بلا شبكة. */
export type WriteRunner = (
  kind: DraftWriteKind,
  requestId: string,
  input: Record<string, unknown>,
) => Promise<WriteOutcome>;

/** أسماء المشروع والتاريخ، كما يمرّرها الهاتف من `GET /api/ask/names` وساعته. */
export interface DraftCatalog extends AskNamesResponse {
  today: string;
}

/** ما يمنع الحفظ. `schedule`: لا دفعة مفتوحة بهذا الاسم. `date`: الموعد يُدفع بتاريخ اليوم وحده. */
export type DraftBlock = "missing" | "schedule" | "amount" | "box" | "person" | "date";

export type DraftPlan = { writes: DraftWrite[] } | { blocked: DraftBlock };

type Box = "cash" | "account";
type Fields = Record<string, unknown>;

function defined<Value>(key: string, value: Value | null | undefined): Fields {
  return value === null || value === undefined ? {} : { [key]: value };
}

function boxOf(value: AskOperationDraft["box"]): Box | null {
  return value === "cash" || value === "account" ? value : null;
}

function dateOf(draft: AskOperationDraft): Fields {
  return defined("effectiveOn", draft.effectiveOn);
}

/** بند البيع: منتج معروف بمعرّفه، أو نص حر؛ و«بعت بـ20 كاش» بلا منتج بند وصفه «بيع». */
function saleLine(draft: AskOperationDraft, products: AskNamesResponse["products"], plain: string): Fields {
  const product = products.find(candidate => candidate.name === draft.itemName);
  return {
    ...(product ? { productId: product.id } : { description: draft.itemName ?? plain }),
    quantityMilli: draft.quantityMilli ?? 1000,
    ...defined("unitPriceFils", draft.unitPriceFils),
  };
}

/** المدفوع: ما ذُكر، وإلا فالمبلغ كله إن عُرف أين وُضع المال، وإلا فلا شيء. */
function paidOf(draft: AskOperationDraft): number {
  return draft.paidFils ?? (draft.box === null ? 0 : (draft.amountFils ?? 0));
}

/**
 * مصروف مدفوع من صندوق أو من المال الخاص، أو بعضه بالدين، أو كله بالدين لاسم.
 * الخادم يرفض مصدراً لمصروف كله بالدين، ويطلب اسماً لكل ما فيه دين.
 */
function expenseWrite(
  kind: "expense" | "credit_purchase",
  draft: AskOperationDraft,
  key: string,
  occurrence: { scheduleId: string; dueOn: string } | null = null,
): DraftPlan {
  const amount = draft.amountFils;
  if (amount === null) return { blocked: "amount" };
  const paid = kind === "expense" ? paidOf(draft) : (draft.paidFils ?? 0);
  if (paid > amount) return { blocked: "amount" };
  if (draft.box === null && (paid > 0 || kind === "expense")) return { blocked: "box" };
  if (paid < amount && draft.personName === null) return { blocked: "person" };
  const payment =
    paid === amount ? { type: "full" } : paid > 0 ? { type: "partial", paidFils: paid } : { type: "credit" };
  const input = {
    amountFils: amount,
    category: draft.category,
    payment,
    ...defined("source", paid > 0 ? draft.box : null),
    ...defined("supplierName", draft.personName),
    ...dateOf(draft),
    /* المصروف مربوط بدفعة موعد باختيار الصاحب (نفس حقل نموذج المصروف). */
    ...(kind === "expense" && occurrence !== null ? { paymentOccurrence: occurrence } : {}),
  };
  return { writes: [{ kind, requestId: `${key}-0`, input: () => input }] };
}

/** طلب جديد: إنشاء البيع بوقته، ثم دفعة مقدمة إن دُفعت، وتحتاج معرّف البيع المحفوظ. */
function orderWrites(
  draft: AskOperationDraft,
  key: string,
  catalog: DraftCatalog,
): DraftWrite[] | DraftBlock {
  const line = saleLine(draft, catalog.products, "طلب");
  const box = boxOf(draft.box);
  const prepayment = draft.paidFils !== null && draft.paidFils > 0;
  if (draft.effectiveOn === null) return "missing";
  if (prepayment && box === null) return "box";
  const writes: DraftWrite[] = [
    {
      kind: "order",
      requestId: `${key}-0`,
      input: () => ({
        lines: [line],
        plannedDeliveryOn: draft.effectiveOn as string,
        ...defined("plannedTimeMinutes", draft.timeMinutes),
        ...defined("finalPriceFils", draft.amountFils),
        ...defined("customerName", draft.personName),
      }),
    },
  ];
  if (prepayment && box) {
    writes.push({
      kind: "prepayment",
      requestId: `${key}-1`,
      input: previous => {
        const saleId = previous[0]?.outcome.result.data?.saleId;
        return saleId ? { saleId, amountFils: draft.paidFils, box } : null;
      },
    });
  }
  return writes;
}

/** بيع مسلّم: المقبوض يدخل صندوقه، والباقي دين على اسم؛ والتاريخ يوم التسليم الفعلي. */
function saleWrites(draft: AskOperationDraft, key: string, catalog: DraftCatalog): DraftPlan {
  const line = saleLine(draft, catalog.products, "بيع");
  const amount = draft.amountFils;
  if (amount === null) return { blocked: "amount" };
  const box = boxOf(draft.box);
  const paid = paidOf(draft);
  if (box === null && (paid > 0 || draft.paidFils === null)) return { blocked: "box" };
  if (paid < amount && draft.personName === null) return { blocked: "person" };
  const input = {
    lines: [line],
    plannedDeliveryOn: draft.effectiveOn ?? catalog.today,
    finalPriceFils: amount,
    // البيع الفوري المسلَّم لا يدخل «الطلبات»، كشاشة البيع.
    tracked: false,
    ...defined("customerName", draft.personName),
    ...defined("actualDeliveryOn", draft.effectiveOn),
    ...defined("collection", paid > 0 ? { amountFils: paid, box } : null),
  };
  return { writes: [{ kind: "sale_delivered", requestId: `${key}-0`, input: () => input }] };
}

/** تحصيل أو سداد: مبلغ وصندوق واسم. */
function paymentWrite(kind: "collect" | "pay_debt", draft: AskOperationDraft, key: string): DraftPlan {
  const box = boxOf(draft.box);
  if (draft.amountFils === null) return { blocked: "amount" };
  if (box === null) return { blocked: "box" };
  const input = {
    amountFils: draft.amountFils,
    box,
    ...defined("counterpartyName", draft.personName),
    ...dateOf(draft),
  };
  return { writes: [{ kind, requestId: `${key}-0`, input: () => input }] };
}

function moneyWrite(kind: "withdrawal" | "deposit", draft: AskOperationDraft, key: string): DraftPlan {
  const box = boxOf(draft.box);
  if (draft.amountFils === null) return { blocked: "amount" };
  if (box === null) return { blocked: "box" };
  const source = kind === "deposit" ? { source: { type: "personal" } } : { type: withdrawalType(draft) };
  const input = { amountFils: draft.amountFils, box, ...source, ...dateOf(draft) };
  return { writes: [{ kind, requestId: `${key}-0`, input: () => input }] };
}

/** سحب لنفسه، أو سلفة لشخص باسمه. */
function withdrawalType(
  draft: AskOperationDraft,
): { type: "personal" } | { type: "loan_given"; name: string } {
  return draft.personName === null ? { type: "personal" } : { type: "loan_given", name: draft.personName };
}

/** دفع موعد: الدفعة المفتوحة التي وجدها الفحص؛ والخادم يسجّلها بتاريخ اليوم وحده. */
function scheduleWrite(
  draft: AskOperationDraft,
  key: string,
  catalog: DraftCatalog,
  due: AskDraftCheck["dueSchedule"],
): DraftPlan {
  const box = boxOf(draft.box);
  if (!due) return { blocked: "schedule" };
  if (draft.amountFils !== null && draft.amountFils !== due.amountFils) return { blocked: "amount" };
  if (draft.effectiveOn !== null && draft.effectiveOn !== catalog.today) return { blocked: "date" };
  if (box === null) return { blocked: "box" };
  const input = { scheduleId: due.scheduleId, dueOns: [due.dueOn], box };
  return { writes: [{ kind: "pay_schedule", requestId: `${key}-0`, input: () => input }] };
}

function transferWrite(draft: AskOperationDraft, key: string): DraftPlan {
  const fromBox = boxOf(draft.box);
  const toBox = boxOf(draft.toBox);
  if (fromBox === null || toBox === null) return { blocked: "box" };
  if (draft.amountFils === null) return { blocked: "amount" };
  const input = { fromBox, toBox, amountFils: draft.amountFils, ...dateOf(draft) };
  return { writes: [{ kind: "transfer", requestId: `${key}-0`, input: () => input }] };
}

/** يحوّل البطاقة إلى كتابات مرتبة، أو يعلن ما يمنع حفظها. `dueSchedule` من `draft-check`. */
export function planDraftWrites(
  draft: AskOperationDraft,
  draftKey: string,
  catalog: DraftCatalog,
  dueSchedule: AskDraftCheck["dueSchedule"] = null,
  occurrence: { scheduleId: string; dueOn: string } | null = null,
): DraftPlan {
  const key = `ask-${draftKey}`;
  if (draft.missing.length > 0) return { blocked: "missing" };
  switch (draft.type) {
    case "expense":
    case "credit_purchase":
      return expenseWrite(draft.type, draft, key, occurrence);
    case "sale":
      return saleWrites(draft, key, catalog);
    case "order": {
      const planned = orderWrites(draft, key, catalog);
      return typeof planned === "string" ? { blocked: planned } : { writes: planned };
    }
    case "collect":
    case "pay_debt":
      return paymentWrite(draft.type, draft, key);
    case "withdrawal":
    case "deposit":
      return moneyWrite(draft.type, draft, key);
    case "pay_schedule":
      return scheduleWrite(draft, key, catalog, dueSchedule);
    case "transfer":
      return transferWrite(draft, key);
    default:
      return { blocked: "missing" };
  }
}

export interface SaveDraftResult {
  done: DoneWrite[];
  /** الكتابة التي فشلت وسببها؛ null إن نجحت كلها. */
  failed: { index: number; error: unknown } | null;
}

/** ينفّذ الكتابات واحدة بعد واحدة؛ وإن فشلت واحدة توقّف الباقي وبقيت المحفوظة. */
export async function saveDraftWrites(
  writes: readonly DraftWrite[],
  run: WriteRunner,
): Promise<SaveDraftResult> {
  const done: DoneWrite[] = [];
  for (const [index, write] of writes.entries()) {
    const input = write.input(done);
    if (input === null) return { done, failed: { index, error: new Error("a needed result is missing") } };
    try {
      done.push({
        kind: write.kind,
        requestId: write.requestId,
        outcome: await run(write.kind, write.requestId, input),
      });
    } catch (error) {
      return { done, failed: { index, error } };
    }
  }
  return { done, failed: null };
}
