/**
 * أ4 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): `POST /api/ask/draft-check` — ما
 * تحتاجه بطاقة العملية قبل «تأكيد»، للعمليات المرشحة بالترتيب، قراءة فقط
 * (لا حفظ ولا مخطط ولا كتابة):
 *  - duplicateOf: عملية من النوع والمبلغ والاسم والتاريخ نفسها سُجّلت في
 *    آخر 24 ساعة (بتسجيلها).
 *  - boxAfterFils: رصيد الصندوق بعد هذه العملية وما قبلها في القائمة — من
 *    رصيد الصناديق اليوم مع أثر كل مسودة على الصندوق؛ مبلغ مجهول أو صندوق
 *    مجهول الافتتاح: null (لا رقم).
 *  - outstandingFils: المتبقي على الاسم في التحصيل (لنا) أو له في السداد (علينا).
 *  - personKnown: هل الاسم معروف في المشروع (سطر أو طلب أو عملية).
 *  - dueSchedule: الموعد المستحق المفتوح المطابق بالاسم — الأقرب أولاً.
 */
import type {
  AskDraftCheck,
  AskDraftCheckResponse,
  AskOperationDraft,
  AskOperationType,
} from "../../../../../../src/domain/ask/index.js";
import { HttpError } from "../../../http.js";
import type { AskCall } from "./askCall.js";
import { nameKey, personOfOperation, saleOfId } from "./askUnits.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** نوع المسودة ← نوع العملية المخزَّنة التي تُقارن بها في التكرار. */
const OP_KIND_OF: Record<AskOperationType, string | null> = {
  expense: "OP-EXPENSE",
  credit_purchase: "OP-EXPENSE",
  /* البيع المسلَّم: مبلغه على إنشاء الطلب (OP-DELIVER يُخزَّن بمبلغ 0). */
  sale: "OP-SALE-CREATE",
  order: "OP-SALE-CREATE",
  collect: "OP-COLLECT",
  pay_debt: "OP-PAY",
  pay_schedule: "OP-EXPENSE",
  withdrawal: "OP-OWNER-WITHDRAWAL",
  deposit: "OP-OWNER-DEPOSIT",
  transfer: "OP-TRANSFER",
};

/** اسم الشخص في المسودة. */
function draftPerson(draft: AskOperationDraft): string | null {
  if (draft.personName !== null && draft.personName.length > 0) return draft.personName;
  if (draft.itemName !== null && draft.itemName.length > 0) return draft.itemName;
  return null;
}

/** حركة مبلغ على صندوق المسودة (null: الصندوق غير مالي أو المبلغ مجهول). */
function draftBoxEffect(draft: AskOperationDraft): Map<string, number> | null {
  const box = draft.box;
  if (box !== "cash" && box !== "account") return null;
  const amount = draft.amountFils;
  const paid = draft.paidFils ?? amount;
  const effects = new Map<string, number>();
  switch (draft.type) {
    case "expense":
      if (paid === null) return null;
      effects.set(box, -paid);
      return effects;
    /* شراء بالدين وطلب جديد: ما كُتب أنه مدفوع فقط (الباقي دين، والطلب
     * بلا دفعة مقدمة لا يحرّك الصندوق). */
    case "credit_purchase":
      effects.set(box, -(draft.paidFils ?? 0));
      return effects;
    case "order":
      effects.set(box, draft.paidFils ?? 0);
      return effects;
    case "sale":
      if (paid === null) return null;
      effects.set(box, paid);
      return effects;
    case "transfer": {
      if (amount === null || (draft.toBox !== "cash" && draft.toBox !== "account")) return null;
      effects.set(box, -amount);
      effects.set(draft.toBox, (effects.get(draft.toBox) ?? 0) + amount);
      return effects;
    }
    default:
      if (amount === null) return null;
      effects.set(box, draft.type === "collect" || draft.type === "deposit" ? amount : -amount);
      return effects;
  }
}

/** هل الاسم معروف في المشروع؟ (null: بلا اسم في المسودة). */
function personKnown(call: AskCall, name: string | null): boolean | null {
  const key = nameKey(name);
  if (key === null) return null;
  for (const line of call.figuresFor(null).balanceLines) {
    if (nameKey(line.counterpartyName) === key) return true;
  }
  for (const sale of call.d.s.sales) {
    if (nameKey(sale.customer_name) === key) return true;
  }
  for (const op of call.d.operations) {
    if (nameKey(personOfOperation(call.d, op)) === key) return true;
  }
  return false;
}

/** المتبقي على الاسم: لنا في التحصيل، علينا في السداد. */
function outstandingOf(call: AskCall, draft: AskOperationDraft): number | null {
  if (draft.type !== "collect" && draft.type !== "pay_debt") return null;
  const key = nameKey(draftPerson(draft));
  if (key === null) return null;
  const direction = draft.type === "collect" ? "to_me" : "by_me";
  return call
    .figuresFor(null)
    .balanceLines.filter(l => l.direction === direction && nameKey(l.counterpartyName) === key)
    .reduce((sum, l) => sum + l.outstandingFils, 0);
}

function duplicateOf(call: AskCall, draft: AskOperationDraft, now: number): AskDraftCheck["duplicateOf"] {
  const kind = OP_KIND_OF[draft.type];
  const amount = draft.amountFils;
  /* الاسم بعد توحيده؛ بلا اسم في الاثنين يتطابق أيضاً. الغرض («طحين») ليس
   * اسم شخص، فلا يمنع التطابق. */
  const person = nameKey(draft.personName);
  /* بلا تاريخ: البطاقة تُسجَّل بتاريخ اليوم، فيُقارن باليوم. */
  const day = draft.effectiveOn ?? call.today;
  if (kind === null || amount === null) return null;
  for (const op of call.d.operations) {
    if (op.kind !== kind || op.effective_on !== day) continue;
    /* الملغاة ليست مسجَّلة: من ألغى عملية ليعيد إدخالها لا يُنبَّه. */
    if (op.status !== "active") continue;
    if (op.sale_id !== null && saleOfId(call.d, op.sale_id)?.cancelled_on) continue;
    if (Number(op.created_ms) < now - DAY_MS) continue;
    if (op.amount_minor === null || Number(op.amount_minor) !== amount) continue;
    if (nameKey(personOfOperation(call.d, op)) !== person) continue;
    return { operationId: op.id, recordedAt: new Date(Number(op.created_ms)).toISOString() };
  }
  return null;
}

/** الموعد المستحق المفتوح المطابق — الأقرب أولاً. */
function dueScheduleOf(call: AskCall, draft: AskOperationDraft): AskDraftCheck["dueSchedule"] {
  if (draft.type !== "pay_schedule") return null;
  const key = nameKey(draftPerson(draft));
  if (key === null) return null;
  const match = call.paymentDates.rows
    .filter(r => r.source === "schedule" && r.scheduleId !== undefined && nameKey(r.name) === key)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
  return match === undefined || match.scheduleId === undefined
    ? null
    : { scheduleId: match.scheduleId, dueOn: match.dueOn, amountFils: match.amountFils };
}

const DRAFT_NUMBERS = ["amountFils", "unitPriceFils", "quantityMilli", "paidFils", "timeMinutes"] as const;
const DRAFT_STRINGS = ["category", "personName", "itemName", "box", "toBox", "effectiveOn"] as const;
const MAX_DRAFTS = 20;

/** تحقق شكل المسودات القادمة من الهاتف: خطأ واضح 400 لا انهيار. */
export function validateDrafts(operations: unknown): AskOperationDraft[] {
  const fail = (reason: string): never => {
    throw new HttpError(400, "bad_request", { field: "operations", reason });
  };
  if (!Array.isArray(operations)) return fail("not_array");
  if (operations.length > MAX_DRAFTS) return fail("too_many_operations");
  return operations.map((raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("operation_not_object");
    const draft: Record<string, unknown> = { ...raw };
    if (typeof draft.type !== "string" || !Object.hasOwn(OP_KIND_OF, draft.type)) return fail("unknown_type");
    for (const field of DRAFT_NUMBERS) {
      draft[field] ??= null;
      if (draft[field] !== null && !Number.isSafeInteger(draft[field])) return fail(field);
    }
    for (const field of DRAFT_STRINGS) {
      draft[field] ??= null;
      if (draft[field] !== null && typeof draft[field] !== "string") return fail(field);
    }
    return draft as unknown as AskOperationDraft;
  });
}

/** فحوص المسودات بالترتيب — رصيد الصندوق تراكمي داخل القائمة. */
export function askDraftChecksOf(
  call: AskCall,
  today: string,
  drafts: readonly AskOperationDraft[],
  now: number,
): AskDraftCheckResponse {
  const balances = new Map<string, number | null>();
  for (const b of call.figuresFor(null).boxes) balances.set(b.kind, b.balanceFils);
  const checks = drafts.map((draft): AskDraftCheck => {
    const box = draft.box;
    const effects = draftBoxEffect(draft);
    let boxAfterFils: number | null = null;
    if (box === "cash" || box === "account") {
      const before = balances.get(box);
      const effect = effects?.get(box) ?? 0;
      boxAfterFils = before === null || before === undefined ? null : before + effect;
    }
    for (const [kind, delta] of effects ?? []) {
      const current = balances.get(kind);
      balances.set(kind, current === null || current === undefined ? null : current + delta);
    }
    return {
      duplicateOf: duplicateOf(call, draft, now),
      boxAfterFils,
      outstandingFils: outstandingOf(call, draft),
      personKnown: personKnown(call, draftPerson(draft)),
      dueSchedule: dueScheduleOf(call, draft),
    };
  });
  return { today, checks };
}
