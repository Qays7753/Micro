/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): المقاييس المالية الـ18 من
 * قيود اللقطة. كل مقياس يُحلّل إلى وحدات من القيود نفسها التي يقرأها الحساب
 * الأساسي (isSalesRev/isReturnRev/isLiveBoxPosting — التعريف الواحد في
 * readModel) فمجموعها يساوي رقم الشاشة بالفلس، والعمليات المسرودة هي
 * الوحدات ذات معرف العملية مجمّعة بالعملية.
 *
 * cash_in/cash_out: قيود BOX فعّالة غير مرآة، بلا OP-TRANSFER والدمج والتقسيم
 * (3-CALCULATIONS §3 «4، 6») ولا الافتتاح وفرق المطابقة والمال الخاص. collected/debts_paid: بسطا نسب ر8 نفسهما.
 * customer_payments (§4 «71»): الدفعات المقدمة والقبض عند التسليم والتحصيل،
 * ناقص ما رُدّ للزبون. supplier_payments (§4 «74»): المدفوع في المصاريف
 * التي عليها اسم، مع السداد للاسم نفسه. paid_personally (§3 «36»): OP-EXPENSE
 * ومصدرها personal — المدفوع منه فقط.
 */
import type { AskFilter } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { isLiveBoxPosting, isReturnRev, isSalesRev, type PostingRow } from "../../manage/readModel.js";
import type { AskData, AskOperationRow } from "./askData.js";
import type { AskCall } from "./askCall.js";
import {
  nameKey,
  opOf,
  personOfOperation,
  titleOfOperation,
  unit,
  writtenAtOf,
  type Unit,
  type Outcome,
} from "./askUnits.js";

/** أنواع العمليات التي تحرك المال بين الصناديق فقط — ليست قبضاً ولا دفعاً. */
const TRANSFER_KINDS: ReadonlySet<string> = new Set(["OP-TRANSFER", "OP-MERGE-BOXES", "OP-SPLIT-BOXES"]);

/** الرصيد الافتتاحي وفرق المطابقة يغيّران رقم الصندوق، ولا أحد قبضهما أو
 * دفعهما: لهما مكانهما (الرصيد، unexplained_difference). */
const NOT_CASH_KINDS: ReadonlySet<string> = new Set(["OP-SETUP", "OP-ADD-BOX", "OP-RECONCILE"]);

/** الحركة المالية الحقيقية: قيد BOX فعّال غير مرآة، قبضه المشروع أو دفعه. */
function isCashPosting(p: PostingRow): boolean {
  return (
    isLiveBoxPosting(p) && !TRANSFER_KINDS.has(p.operation_kind) && !NOT_CASH_KINDS.has(p.operation_kind)
  );
}

/** المقبوض أو المدفوع: صافي كل عملية في كل صندوق. المدفوع من المال الخاص
 * يدخل الصندوق ويخرج منه في العملية نفسها، فصافيه صفر ولا يدخل الاثنين. */
function cashUnits(call: AskCall, range: PeriodRange | null, filter: AskFilter, isIn: boolean): Unit[] {
  const byOp = new Map<string, Unit>();
  for (const u of unitsOf(call, postings(call, range, filter, isCashPosting), isIn ? 1 : -1)) {
    const key = `${u.operationId}|${u.box}`;
    const known = byOp.get(key);
    if (known === undefined) byOp.set(key, u);
    else known.fils += u.fils;
  }
  return [...byOp.values()].filter(u => u.fils > 0);
}

function inRange(on: string, range: PeriodRange | null): boolean {
  return range !== null && on >= range.from && on <= range.to;
}

function delta(p: PostingRow): number {
  return Number(p.delta_minor);
}

/** وحدة من قيد: مساهمته بالإشارة المطلوبة، والاسم والصندوق والتصنيف من عمليته. */
export function postingUnit(call: AskCall, p: PostingRow, sign: 1 | -1): Unit {
  const op = opOf(call.d, p.operation_id);
  return unit({
    fils: sign * delta(p),
    on: p.effective_on,
    person: personOfOperation(call.d, op),
    box: p.account === "BOX" ? (call.boxKindOf.get(p.ref_id ?? "") ?? null) : null,
    category: p.category ?? op?.category ?? null,
    saleId: op?.sale_id ?? (p.account === "REV" ? p.ref_id : null),
    lineId: p.account === "AR" || p.account === "AP" ? p.ref_id : (op?.balance_line_id ?? null),
    operationId: p.operation_id,
    title: titleOfOperation(call.d, op),
    writtenAt: writtenAtOf(op),
  });
}

/** قيود المشروع في الفترة (وتصفية الصندوق لقيود BOX) المطابقة لشرط. */
function postings(
  call: AskCall,
  range: PeriodRange | null,
  filter: AskFilter,
  pred: (p: PostingRow) => boolean,
): PostingRow[] {
  const out: PostingRow[] = [];
  for (const p of call.d.s.postings) {
    if (!pred(p) || !inRange(p.effective_on, range)) continue;
    if (filter.box !== undefined && p.account === "BOX" && call.boxKindOf.get(p.ref_id ?? "") !== filter.box)
      continue;
    out.push(p);
  }
  return out;
}

function unitsOf(call: AskCall, rows: PostingRow[], sign: 1 | -1): Unit[] {
  return rows.map(p => postingUnit(call, p, sign));
}

/* ── المقاييس ─────────────────────────────────────────────────────────── */

export function salesUnits(call: AskCall, range: PeriodRange | null, filter: AskFilter): Unit[] {
  return unitsOf(call, postings(call, range, filter, isSalesRev), 1);
}

/** المرتجعات بإشارتها (سالبة) كما تدخل صافي المبيعات وصافي الربح. */
export function returnUnits(call: AskCall, range: PeriodRange | null, filter: AskFilter): Unit[] {
  return unitsOf(call, postings(call, range, filter, isReturnRev), 1);
}

export function expenseUnits(call: AskCall, range: PeriodRange | null, filter: AskFilter): Unit[] {
  return unitsOf(
    call,
    postings(call, range, filter, p => p.account === "EXP").filter(
      p => filter.category === undefined || (p.category ?? "") === filter.category,
    ),
    1,
  );
}

/** الخصم: تخفيض سعر بتصحيح (OP-PRICE-CORRECTION) — صافي قيود REV التسليم
 * تحت العملية الواحدة سالب ← خصمه موجب (الزيادة ليست خصماً). */
export function discountUnits(call: AskCall, range: PeriodRange | null): Unit[] {
  const byOp = new Map<string, PostingRow[]>();
  for (const p of call.d.s.postings) {
    if (p.operation_kind !== "OP-PRICE-CORRECTION" || !isSalesRev(p) || !inRange(p.effective_on, range))
      continue;
    const list = byOp.get(p.operation_id) ?? [];
    list.push(p);
    byOp.set(p.operation_id, list);
  }
  const out: Unit[] = [];
  for (const rows of byOp.values()) {
    const net = rows.reduce((sum, p) => sum + delta(p), 0);
    if (net >= 0) continue;
    const first = rows[0]!;
    const on = rows.reduce((min, p) => (p.effective_on < min ? p.effective_on : min), first.effective_on);
    out.push({ ...postingUnit(call, first, 1), fils: -net, on });
  }
  return out;
}

/** الدفعات المقدمة (OP-PREPAYMENT) والقبض عند التسليم (تحصيل OP-DELIVER)
 * والتحصيل (OP-COLLECT) ناقص ما رُدّ للزبون (مرتجع بمال OP-RETURN، وسداد
 * سطر ردّ لزبون) — قيود BOX الفعّالة غير المرآة بإشارتها. */
const CUSTOMER_IN_KINDS: ReadonlySet<string> = new Set([
  "OP-PREPAYMENT",
  "OP-DELIVER",
  "OP-COLLECT",
  "OP-RETURN",
]);
function customerPaymentUnits(call: AskCall, range: PeriodRange | null): Unit[] {
  return unitsOf(
    call,
    postings(
      call,
      range,
      {},
      p =>
        isLiveBoxPosting(p) &&
        (CUSTOMER_IN_KINDS.has(p.operation_kind) ||
          (p.operation_kind === "OP-PAY" && lineKind(call, p) === "customer_refund")),
    ),
    1,
  );
}

function lineKind(call: AskCall, p: PostingRow): string | null {
  const op = opOf(call.d, p.operation_id);
  if (op === undefined || op.balance_line_id === null) return null;
  return call.d.s.lines.find(l => l.id === op.balance_line_id)?.kind ?? null;
}

/** المدفوع للمورد: الجزء المدفوع من المصروف الذي عليه اسم (قيود BOX السالبة
 * لعملية OP-EXPENSE التي طرفها اسم) ومعه السداد OP-PAY لسطر ليس ردّاً لزبون. */
function supplierPaymentUnits(call: AskCall, range: PeriodRange | null): Unit[] {
  const units: Unit[] = [];
  for (const p of postings(call, range, {}, isLiveBoxPosting)) {
    const op = opOf(call.d, p.operation_id);
    if (op === undefined) continue;
    if (p.operation_kind === "OP-PAY") {
      if (lineKind(call, p) === "customer_refund") continue;
      units.push({ ...postingUnit(call, p, -1), category: null });
      continue;
    }
    if (p.operation_kind !== "OP-EXPENSE" || delta(p) >= 0) continue;
    if (op.counterparty_name === null || op.counterparty_name.length === 0) continue;
    units.push({ ...postingUnit(call, p, -1), person: op.counterparty_name, category: null });
  }
  return units;
}

function isPersonalExpense(p: PostingRow): boolean {
  return p.account === "EXP" && p.is_active && p.entry_type !== "Q20";
}

/** حمولة العملية ككائن (تُخزَّن نصاً) — أو null. */
function payloadOf(op: AskOperationRow | undefined): Record<string, unknown> | null {
  const raw = op?.payload;
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "object") return raw as Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(String(raw));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** المصروف المدفوع من المال الخاص — المدفوع منه: كاملاً (full) أو الجزء
 * المدفوع فقط (partial). من قيود EXP الفعّالة عبر عملية كل قيد. */
function paidPersonallyUnits(call: AskCall, range: PeriodRange | null, filter: AskFilter): Unit[] {
  const units: Unit[] = [];
  for (const p of call.d.s.postings) {
    if (!isPersonalExpense(p) || !inRange(p.effective_on, range)) continue;
    if (filter.category !== undefined && (p.category ?? "") !== filter.category) continue;
    const op = opOf(call.d, p.operation_id);
    const payload = payloadOf(op) as {
      source?: unknown;
      payment?: { type?: unknown; paidFils?: unknown };
      amountFils?: unknown;
    } | null;
    if (payload === null || payload.source !== "personal") continue;
    const paid =
      payload.payment?.type === "partial" ? Number(payload.payment.paidFils) : Number(payload.amountFils);
    units.push({ ...postingUnit(call, p, 1), fils: paid });
  }
  return units;
}

/** المقياس المالي: وحداته ومجموعها. فترة بلا عمليات = صفر صحيح (لا غير معروف). */
export function moneyMeasure(
  measure: string,
  call: AskCall,
  range: PeriodRange | null,
  filter: AskFilter,
): Outcome {
  const sales = salesUnits(call, range, filter);
  const returns = returnUnits(call, range, filter);
  const expenses = expenseUnits(call, range, filter);
  const live = (kinds: string[]) => (p: PostingRow) =>
    isLiveBoxPosting(p) && kinds.includes(p.operation_kind);
  let units: Unit[];
  switch (measure) {
    case "sales":
      units = sales;
      break;
    case "returns":
      units = returns.map(u => ({ ...u, fils: -u.fils }));
      break;
    case "net_sales":
      units = [...sales, ...returns];
      break;
    case "discounts":
      units = discountUnits(call, range);
      break;
    case "expenses":
      units = expenses;
      break;
    case "net_profit":
      units = [...sales, ...returns, ...expenses.map(u => ({ ...u, fils: -u.fils }))];
      break;
    case "cash_in":
    case "cash_out":
      units = cashUnits(call, range, filter, measure === "cash_in");
      break;
    case "collected":
      units = unitsOf(call, postings(call, range, filter, live(["OP-COLLECT", "OP-PREPAYMENT"])), 1);
      break;
    case "debts_paid":
      units = unitsOf(call, postings(call, range, filter, live(["OP-PAY"])), -1);
      break;
    case "prepayments_received":
      units = unitsOf(
        call,
        postings(
          call,
          range,
          filter,
          p => p.account === "PRE" && p.is_active && p.entry_type !== "Q20" && delta(p) > 0,
        ),
        1,
      );
      break;
    case "personal_withdrawals":
      units = unitsOf(
        call,
        postings(call, range, filter, p => p.account === "OWN_OUT"),
        1,
      );
      break;
    case "owner_deposits":
      units = unitsOf(
        call,
        postings(call, range, filter, p => p.account === "OWN_IN"),
        1,
      );
      break;
    case "paid_personally":
      units = paidPersonallyUnits(call, range, filter);
      break;
    case "written_off":
      units = unitsOf(
        call,
        postings(call, range, filter, p => p.account === "REV" && p.rev_kind === "write_off"),
        -1,
      );
      break;
    case "unexplained_difference":
      units = unitsOf(
        call,
        postings(call, range, filter, p => p.account === "UNEXP"),
        1,
      );
      break;
    case "customer_payments":
      units = customerPaymentUnits(call, range);
      break;
    case "supplier_payments":
      units = supplierPaymentUnits(call, range);
      break;
    default:
      throw new Error(`moneyMeasure: مقياس مجهول «${measure}».`);
  }
  return {
    unit: "fils",
    amount: units.reduce((sum, u) => sum + u.fils, 0),
    units,
    itemsCount: units.length,
    gaps: [],
  };
}
