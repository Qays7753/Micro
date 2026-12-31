/**
 * من بطاقة «اسأل مايكرو» إلى مدخلات دوال الحفظ (البند ف7، جدول القسم 6 من 3-CALCULATIONS.md).
 *
 * التخطيط نقي: يحوّل البطاقة إلى كتابات مرتبة، لكل منها مفتاح طلب ثابت مشتق من مفتاح
 * البطاقة، فلا تتكرر العملية عند إعادة المحاولة. والتنفيذ في `saveDraftWrites`:
 * واحدة بعد واحدة، وإن فشلت واحدة توقّف الباقي وبقيت المحفوظة.
 *
 * لا تُحفظ بطاقة فيها نقص (`missing`)، ولا بيع بلا منتج ولا وصف، ولا موعد دفع لا سجل
 * لاسمه، ولا تحصيل بلا مبلغ. النصوص التي يراها المستخدم ليست هنا؛ هي من النصوص المعتمدة.
 */
import type { AskOperationDraft, AskNamesResponse } from "@micro-domain/ask/index.js";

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

export type DraftBlock = "missing" | "item" | "schedule" | "amount" | "box";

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

/** بند البيع: منتج معروف بمعرّفه، أو نص حر؛ ولا بند بلا وصف. */
export function saleLine(draft: AskOperationDraft, products: AskNamesResponse["products"]): Fields | null {
  const product =
    draft.itemName === null ? undefined : products.find(candidate => candidate.name === draft.itemName);
  const quantity = draft.quantityMilli ?? 1000;
  return product
    ? { productId: product.id, quantityMilli: quantity, ...defined("unitPriceFils", draft.unitPriceFils) }
    : draft.itemName === null
      ? null
      : {
          description: draft.itemName,
          quantityMilli: quantity,
          ...defined("unitPriceFils", draft.unitPriceFils),
        };
}

/** دفع المصروف: كامل من صندوق أو من المال الخاص، أو جزئي، أو بالدين لاسم. */
function expenseInput(draft: AskOperationDraft, credit: boolean): Fields {
  const box = boxOf(draft.box);
  const partial = draft.paidFils !== null && draft.paidFils > 0;
  const payment = credit
    ? partial
      ? { type: "partial", paidFils: draft.paidFils }
      : { type: "credit" }
    : partial && box
      ? { type: "partial", paidFils: draft.paidFils }
      : { type: "full" };
  return {
    amountFils: draft.amountFils,
    category: draft.category,
    payment,
    ...defined("source", draft.box === "personal" ? "personal" : box),
    ...defined("supplierName", credit ? draft.personName : null),
    ...dateOf(draft),
  };
}

/** طلب جديد: إنشاء البيع بوقته، ثم دفعة مقدمة إن دُفعت، وتحتاج معرّف البيع المحفوظ. */
function orderWrites(
  draft: AskOperationDraft,
  key: string,
  catalog: DraftCatalog,
): DraftWrite[] | DraftBlock {
  const line = saleLine(draft, catalog.products);
  if (line === null) return "item";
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

/** بيع مسلّم: بند وسعر واسم، والقبض إن دُفع من صندوق. */
function saleWrites(draft: AskOperationDraft, key: string, catalog: DraftCatalog): DraftPlan {
  const line = saleLine(draft, catalog.products);
  if (line === null) return { blocked: "item" };
  const box = boxOf(draft.box);
  const collection =
    draft.paidFils !== null && draft.paidFils > 0 && box ? { amountFils: draft.paidFils, box } : null;
  const plannedDeliveryOn = draft.effectiveOn ?? catalog.today;
  return {
    writes: [
      {
        kind: "sale_delivered",
        requestId: `${key}-0`,
        input: () => ({
          lines: [line],
          plannedDeliveryOn,
          finalPriceFils: draft.amountFils,
          ...defined("customerName", draft.personName),
          ...dateOf(draft),
          ...defined("collection", collection),
        }),
      },
    ],
  };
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

/** دفع موعد مستحق: يُعرف الموعد باسمه، ويُدفع في تاريخه أو اليوم. */
function scheduleWrite(draft: AskOperationDraft, key: string, catalog: DraftCatalog): DraftPlan {
  const box = boxOf(draft.box);
  const schedule = catalog.schedules.find(candidate => candidate.name === draft.personName);
  if (!schedule) return { blocked: "schedule" };
  if (box === null) return { blocked: "box" };
  const input = { scheduleId: schedule.id, dueOns: [draft.effectiveOn ?? catalog.today], box };
  return { writes: [{ kind: "pay_schedule", requestId: `${key}-0`, input: () => input }] };
}

function transferWrite(draft: AskOperationDraft, key: string): DraftPlan {
  const fromBox = boxOf(draft.box);
  const toBox = boxOf(draft.toBox);
  if (fromBox === null || toBox === null) return { blocked: "box" };
  if (draft.amountFils === null) return { blocked: "amount" };
  const input = { fromBox, toBox, amountFils: draft.amountFils };
  return { writes: [{ kind: "transfer", requestId: `${key}-0`, input: () => input }] };
}

/** يحوّل البطاقة إلى كتابات مرتبة، أو يعلن ما يمنع حفظها. */
export function planDraftWrites(
  draft: AskOperationDraft,
  draftKey: string,
  catalog: DraftCatalog,
): DraftPlan {
  const key = `ask-${draftKey}`;
  if (draft.missing.length > 0) return { blocked: "missing" };
  switch (draft.type) {
    case "expense": {
      // مصروف مدفوع كاملاً يلزمه مصدره: صندوق أو المال الخاص.
      if (boxOf(draft.box) === null && draft.box !== "personal" && (draft.paidFils ?? 0) <= 0)
        return { blocked: "box" };
      return {
        writes: [{ kind: "expense", requestId: `${key}-0`, input: () => expenseInput(draft, false) }],
      };
    }
    case "credit_purchase":
      return {
        writes: [{ kind: "credit_purchase", requestId: `${key}-0`, input: () => expenseInput(draft, true) }],
      };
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
      return scheduleWrite(draft, key, catalog);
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
