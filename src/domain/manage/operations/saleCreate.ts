/**
 * M3.2 (Manage v2 phase 3 — spec §5 OP-SALE-CREATE, §3.4 sale, §3.5
 * snapshot, §6 derived status, R-17, INV-9; tests S1 create slice, T20,
 * T21 create slice, T44 base, T48): create a sale/order — NO money moves.
 *
 * Contract (§5 OP-SALE-CREATE): lines[≥1] {product_id | description,
 * quantity (default 1), unit_price?, edited components?},
 * planned_delivery_on, final_price?, customer_name?, tracked? (default per
 * §3.4: true iff planned >= today at creation — ق3 27/12/2026), note?,
 * registered_on
 * (default today). Validation: ≥1 line (E-NO-LINES); quantity > 0 (E-QTY);
 * the customer name is OPTIONAL always (ق1 27/12/2026: an unnamed future
 * order saves; the debt paths show «بدون اسم» instead of rejecting).
 * Entries: NONE
 * (the combined prepayment / delivery-cost / delivered-now of one user
 * action are SEPARATE operations — M3.3/M3.4/M3.5 — the §5 text is
 * explicit). Product line snapshot: copy product name, unit price, unit
 * cost (or NULL if unknown), components (M3.1's builders — the single
 * implementation).
 *
 * Status (§6) is DERIVED, never stored: at creation the sale is scheduled
 * (planned >= today) or overdue (planned < today); the §6 transitions belong
 * to the later operations. `registered_on` and `planned_delivery_on` have
 * NO financial effect (INV-9): this operation writes no ledger row at all.
 *
 * Editing the sale's non-financial fields (customer name, note, registered
 * date, tracker flags) is NOT this operation — R-17/D-14: a direct row
 * update with no operation and no entry (worker/application/manage/
 * saleEdits.ts, T44).
 *
 * PURE PLANNER: the product lines' snapshots need live state (the product
 * rows and their components), resolved inside the handler's transaction
 * (`loadState`) — a product id that is not this project's answers
 * E-AMOUNT (no §11 code names it; the generic input rejection, the M2.6
 * precedent). An ARCHIVED product may still be referenced: §3.3 excludes
 * archived products from SUGGESTIONS only; an explicit id is the user's
 * choice and the snapshot copies it all the same.
 */
import { freeTextLineSnapshot, productLineSnapshot, type ProductComponentForm } from "../products.js";
/* F3 (§14.2): قيمة القاعدة R-3 من ملف الإعدادات الوحيد. */
import { MANAGE_QUANTITY_MILLI_PER_UNIT } from "../config.js";
import {
  reject,
  requireContext,
  requireDate,
  requireName,
  type OperationContextInput,
  type OperationPlan,
  type OperationWritePlan,
  type TxQuery,
} from "./support.js";

/** One sale line as it arrives from the route layer — every field `unknown`
 * until validated. A product line carries `productId`; a free-text line
 * carries `description`; both may carry a quantity, a unit price (an
 * override of the product's price — P-62 "لهذا الطلب فقط") and edited
 * components. */
export interface SaleCreateLineInput {
  productId?: unknown;
  description?: unknown;
  quantityMilli?: unknown;
  unitPriceFils?: unknown;
  editedComponents?: unknown;
}

/** The validated shape of one line (the sale-id binding happens in
 * extraWrites). */
export interface SaleLineWrite {
  id: string;
  productId: string | null;
  description: string;
  quantityMilli: number;
  unitPriceFils: number | null;
  unitCostFils: number | null;
  componentsSnapshot: string | null;
}

export interface SaleCreateInput extends OperationContextInput {
  lines: unknown;
  plannedDeliveryOn: unknown;
  finalPriceFils?: unknown;
  customerName?: unknown;
  /** ق2 (27/12/2026): العنوان الحر الاختياري — نص مقصوص، والفراغ يعني
   *  بلا عنوان (لا يُركّب كتابةً؛ التركيب عند القراءة). */
  title?: unknown;
  tracked?: unknown;
  note?: unknown;
  registeredOn?: unknown;
  /** نق1 (أمر المالك 28/12/2026 — manage-batch-a): وقت التسليم المخطط
   *  بالدقائق من منتصف الليل (0–1439) والمدة بالدقائق (> 0) — كلٌّ يقبل
   *  null، والمدة تستلزم وقتاً (القيد والتحقق معاً). */
  plannedTimeMinutes?: unknown;
  plannedDurationMinutes?: unknown;
}

/** A component row of a line's EDITED components: same §3.3 discard rule —
 * a row needs both the name and the cost, an explicit 0 cost is a value. */
function editedComponentsOf(value: unknown): ProductComponentForm[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) reject("E-AMOUNT");
  const forms: ProductComponentForm[] = [];
  for (const row of value) {
    if (row === null || typeof row !== "object") continue;
    const { name, costFils } = row as { name?: unknown; costFils?: unknown };
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (typeof costFils !== "number" || !Number.isSafeInteger(costFils) || costFils < 0) continue;
    if (trimmed.length === 0) continue;
    forms.push({ name: trimmed, costFils });
  }
  return forms;
}

/** One line's quantity: default MANAGE_QUANTITY_MILLI_PER_UNIT (× 1), positive
 * milli-integer (E-QTY, R-3). */
function requireQuantityMilli(value: unknown): number {
  if (value === undefined) return MANAGE_QUANTITY_MILLI_PER_UNIT;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) reject("E-QTY");
  return value;
}

/** One line's optional unit price: a non-negative integer fils amount
 * (0 is a value — a free line of a priced product, §3.5 allows NULL "until
 * entered" and the sale form lets the user type 0). */
function optionalPriceFils(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) reject("E-AMOUNT");
  return value;
}

/** The validated line BEFORE its snapshot resolves (product lines resolve
 * against the live product in loadState). M5.8: exported for the sale's
 * DRAFT edit surface (the same §3.5 line contract, P-60 edit mode). */
export interface PendingLine {
  productId: string | undefined;
  description: string | undefined;
  quantityMilli: number;
  unitPriceFils: number | null;
  editedComponents: ProductComponentForm[] | undefined;
}

function validateLine(line: unknown): PendingLine {
  if (line === null || typeof line !== "object") reject("E-AMOUNT");
  const { productId, description, quantityMilli, unitPriceFils, editedComponents } = line as {
    productId?: unknown;
    description?: unknown;
    [key: string]: unknown;
  };
  const pending: PendingLine = {
    productId: undefined,
    description: undefined,
    quantityMilli: requireQuantityMilli(quantityMilli),
    unitPriceFils: optionalPriceFils(unitPriceFils),
    editedComponents: editedComponentsOf(editedComponents),
  };
  if (productId !== undefined && productId !== null) {
    if (typeof productId !== "string" || productId.length === 0) reject("E-AMOUNT");
    pending.productId = productId;
    return pending;
  }
  // A free-text line: its description is the line (R-14 free text, trimmed).
  pending.description = requireName(description);
  return pending;
}

/** M5.8: the line-input validator exported for the sale-draft edit surface
 * (P-60 edit mode) — the SAME §3.5 contract the create planner enforces. */
export function validateSaleLineInput(line: unknown): PendingLine {
  return validateLine(line);
}

/** The validated sale form: every field confirmed, defaults applied. */
interface SaleForm {
  plannedDeliveryOn: string;
  registeredOn: string;
  finalPriceFils: number | null;
  customerName: string | undefined;
  title: string | undefined;
  tracked: boolean;
  note: string | undefined;
  lines: PendingLine[];
  /** نق1: الوقت والمدة (دقائق) — null بلا قيمة. */
  plannedTimeMinutes: number | null;
  plannedDurationMinutes: number | null;
}

/** The sale's id (generated per planning — never in the idempotency hash). */
const saleIdOf = (): string => crypto.randomUUID();

/** Plan OP-SALE-CREATE: validate, then resolve the product snapshots inside
 * the handler's transaction and write the sale + its lines there. */
/** The optional final price (§3.4): NULL until set; > 0 when set. */
function optionalFinalPriceFils(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) reject("E-AMOUNT");
  return value;
}

/** The sale's party fields (§3.4): the customer name — optional ALWAYS
 * (ق1 27/12/2026: previously required for a future day; the owner's decision
 * removed that — an unnamed order saves and its later debt shows as
 * «بدون اسم») — and tracked, which defaults to true iff the sale is for
 * today or later (ق3 27/12/2026: `>=` not `>` — a TODAY order joins the
 * tracker too, so «مشروعي الآن» and «الطلبات» show the same counts; the
 * «حفظ وتم التسليم» client path sends tracked: false unless the user
 * chose otherwise, so an immediate delivered sale does not enter
 * «الطلبات»). */
function salePartyFields(
  input: SaleCreateInput,
  plannedDeliveryOn: string,
  today: string,
): { customerName: string | undefined; tracked: boolean } {
  let customerName: string | undefined;
  if (input.customerName !== undefined && input.customerName !== null) {
    customerName = requireName(input.customerName);
  }
  let tracked: boolean = plannedDeliveryOn >= today;
  if (input.tracked !== undefined && input.tracked !== null) {
    if (typeof input.tracked !== "boolean") reject("E-AMOUNT");
    tracked = input.tracked;
  }
  return { customerName, tracked };
}

/** The optional sale title (ق2 27/12/2026): trimmed free text; empty → none. */
function optionalSaleTitle(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") reject("E-AMOUNT");
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/** The optional sale note: trimmed free text; empty → none. */
function optionalSaleNote(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") reject("E-AMOUNT");
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/** Validate the whole §5 OP-SALE-CREATE form: every field confirmed,
 * defaults applied (quantity ×1, registered today, tracked per §3.4; the
 * customer name optional always — ق1 27/12/2026). */
/** نق1: التحقق المشترك من الوقت والمدة (الإنشاء والتعديل معاً) —
 * undefined وnull يعنيان «بلا قيمة» (الغياب كالصفر عند الإنشاء)،
 * والقيمة رقم صحيح: الوقت 0–1439 دقيقة من منتصف الليل، والمدة > 0
 * وتستلزم وقتاً. القيمة غير الصحيحة ترفض (E-AMOUNT). */
export function saleTimeFields(input: { plannedTimeMinutes?: unknown; plannedDurationMinutes?: unknown }): {
  plannedTimeMinutes: number | null;
  plannedDurationMinutes: number | null;
} {
  const time = parseSaleTimeMinutes(input.plannedTimeMinutes ?? null);
  const duration = parseSaleDurationMinutes(input.plannedDurationMinutes ?? null);
  if (duration !== null && time === null) reject("E-AMOUNT");
  if (time === null) return { plannedTimeMinutes: null, plannedDurationMinutes: null };
  return { plannedTimeMinutes: time, plannedDurationMinutes: duration };
}

/** نق1: الوقت بالدقائق من منتصف الليل — null أو 0–1439. */
export function parseSaleTimeMinutes(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) reject("E-AMOUNT");
  if (value < 0 || value > 1439) reject("E-AMOUNT");
  return value;
}

/** نق1: المدة بالدقائق — null أو > 0 (القيد والتحقق يمنعانها بلا وقت). */
export function parseSaleDurationMinutes(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) reject("E-AMOUNT");
  if (value <= 0) reject("E-AMOUNT");
  return value;
}

function validateSaleCreate(input: SaleCreateInput, today: string): SaleForm {
  if (!Array.isArray(input.lines) || input.lines.length === 0) reject("E-NO-LINES");
  const plannedDeliveryOn = requireDate(input.plannedDeliveryOn);
  const registeredOn = input.registeredOn === undefined ? today : requireDate(input.registeredOn);
  const party = salePartyFields(input, plannedDeliveryOn, today);
  const { plannedTimeMinutes, plannedDurationMinutes } = saleTimeFields(input);
  return {
    plannedDeliveryOn,
    registeredOn,
    finalPriceFils: optionalFinalPriceFils(input.finalPriceFils),
    customerName: party.customerName,
    title: optionalSaleTitle(input.title),
    tracked: party.tracked,
    note: optionalSaleNote(input.note),
    plannedTimeMinutes,
    plannedDurationMinutes,
    lines: (input.lines as unknown[]).map(validateLine),
  };
}

export function planSaleCreate(input: SaleCreateInput): OperationPlan {
  const ctx = requireContext(input);
  const form = validateSaleCreate(input, ctx.today);
  const saleId = saleIdOf();
  // The loadState → extraWrites handoff: both hooks close over THIS plan's
  // own slot (never module state — concurrent plans must not clobber each
  // other); loadState fills it inside the transaction, extraWrites reads it
  // right after, in the same transaction.
  const linesSlot: { lines: SaleLineWrite[] } = { lines: [] };
  // The idempotency intent: the validated inputs only — the sale and line
  // ids are generated per planning.
  const intent = {
    plannedDeliveryOn: form.plannedDeliveryOn,
    registeredOn: form.registeredOn,
    /* نق1: الوقت والمدة جزء نية الطلب — إعادة الإرسال نفسها تعاد نفسها. */
    plannedTimeMinutes: form.plannedTimeMinutes,
    plannedDurationMinutes: form.plannedDurationMinutes,
    ...(form.finalPriceFils === null ? {} : { finalPriceFils: form.finalPriceFils }),
    ...(form.customerName === undefined ? {} : { customerName: form.customerName }),
    ...(form.title === undefined ? {} : { title: form.title }),
    tracked: form.tracked,
    ...(form.note === undefined ? {} : { note: form.note }),
    lines: form.lines.map(l => ({
      ...(l.productId === undefined ? {} : { productId: l.productId }),
      ...(l.description === undefined ? {} : { description: l.description }),
      quantityMilli: l.quantityMilli,
      ...(l.unitPriceFils === null ? {} : { unitPriceFils: l.unitPriceFils }),
      ...(l.editedComponents === undefined ? {} : { editedComponents: l.editedComponents }),
    })),
  };
  const write: OperationWritePlan = {
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    kind: "OP-SALE-CREATE",
    // §3.4: registered_on is the sale's own date; the operation carries it.
    effectiveOn: form.registeredOn,
    // §5.0: the row amount is the final price — blank (null) when none.
    amountFils: form.finalPriceFils,
    saleId,
    ...(form.customerName === undefined ? {} : { counterpartyName: form.customerName }),
    ...(form.note === undefined ? {} : { note: form.note }),
    payload: intent,
    intent,
    entries: [],
  };
  /* نق12: الرقم يُلتقط داخل معاملة الكتابة (العدّاد بقفل صف المشروع). */
  const orderNoSlot: OrderNoSlot = { value: null };
  return {
    write,
    loadState: saleCreateLoadState(ctx.projectId, form, linesSlot),
    extraWrites: saleCreateExtraWrites(ctx.projectId, form, saleId, linesSlot, orderNoSlot),
    resultData: async () => ({
      saleId,
      status: form.plannedDeliveryOn >= ctx.today ? "scheduled" : "overdue",
      /* نق12: الرقم المأخوذ من العدّاد داخل معاملة الإنشاء نفسها. */
      orderNo: orderNoSlot.value,
    }),
  };
}

/** «Load state in the transaction» (§14.1): resolve every product line's
 * snapshot against the live product (name, price, components) — M3.1's
 * builders, the single snapshot implementation. */
function saleCreateLoadState(
  projectId: string,
  form: SaleForm,
  linesSlot: { lines: SaleLineWrite[] },
): (tx: TxQuery) => Promise<void> {
  return async (tx: TxQuery) => {
    const lines: SaleLineWrite[] = [];
    for (const pending of form.lines) {
      const id = crypto.randomUUID();
      if (pending.productId !== undefined) {
        const products = (await tx`
          SELECT name, unit_price_minor FROM product
          WHERE id = ${pending.productId} AND project_id = ${projectId}`) as Array<{
          name: string;
          unit_price_minor: string | number;
        }>;
        const product = products[0];
        if (product === undefined) reject("E-AMOUNT");
        const components = (await tx`
          SELECT name, cost_minor FROM product_component
          WHERE product_id = ${pending.productId} AND project_id = ${projectId}
          ORDER BY position`) as Array<{ name: string; cost_minor: string | number }>;
        const componentForms: ProductComponentForm[] = components.map(c => ({
          name: String(c.name),
          costFils: Number(c.cost_minor),
        }));
        const snapshot = productLineSnapshot(
          { name: String(product.name), unitPriceFils: Number(product.unit_price_minor) },
          componentForms,
          pending.editedComponents,
        );
        lines.push({
          id,
          productId: pending.productId,
          description: snapshot.description,
          quantityMilli: pending.quantityMilli,
          // P-62: an explicit price overrides the product's, for this order only.
          unitPriceFils: pending.unitPriceFils ?? snapshot.unitPriceFils,
          unitCostFils: snapshot.unitCostFils,
          componentsSnapshot:
            snapshot.componentsSnapshot === null ? null : JSON.stringify(snapshot.componentsSnapshot),
        });
        continue;
      }
      // A free-text line: its price is whatever was entered (§3.5: none
      // until entered), its cost is unknown, never a components snapshot.
      const snapshot = freeTextLineSnapshot(pending.description, pending.unitPriceFils ?? undefined);
      lines.push({
        id,
        productId: null,
        description: snapshot.description,
        quantityMilli: pending.quantityMilli,
        unitPriceFils: snapshot.unitPriceFils,
        unitCostFils: null,
        componentsSnapshot: null,
      });
    }
    linesSlot.lines = lines;
  };
}

/** Write the sale row and its lines (§3.4/§3.5) — FK-safe order: the sale
 * first, then its lines. */
/** نق12: خانة الرقم المأخوذة داخل معاملة الكتابة — تُقرأ في resultData. */
interface OrderNoSlot {
  value: number | null;
}

function saleCreateExtraWrites(
  projectId: string,
  form: SaleForm,
  saleId: string,
  linesSlot: { lines: SaleLineWrite[] },
  orderNoSlot: OrderNoSlot,
) {
  return async (context: { tx: TxQuery }): Promise<void> => {
    /* نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب من عدّاد
     * المشروع بأمر UPDATE ... RETURNING واحد داخل معاملة الإنشاء نفسها —
     * الطوابير المتزامنة تتصدر على قفل الصف فتأخذ أرقاماً مختلفة، ولا
     * يُحسب الرقم من MAX أبداً. الرقم لا يُعدَّل ولا يُعاد استعماله. */
    const counterRow = (await context.tx`
      UPDATE project SET next_order_no = next_order_no + 1
      WHERE id = ${projectId}
      RETURNING next_order_no`) as Array<{ next_order_no: number | string }>;
    const orderNo = counterRow[0] === undefined ? null : Number(counterRow[0].next_order_no) - 1;
    orderNoSlot.value = orderNo;
    // R6 (the domain owns no clock): created_at/updated_at come from the
    // database's now() — the same pattern the M2.5 planners use.
    await context.tx`
      INSERT INTO sale (id, project_id, order_no, customer_name, title, registered_on, planned_delivery_on,
                        final_price_minor, tracked, hidden_from_tracker, note,
                        planned_time_minutes, planned_duration_minutes, created_at, updated_at)
      VALUES (${saleId}, ${projectId}, ${orderNo}, ${form.customerName ?? null}, ${form.title ?? null}, ${form.registeredOn},
              ${form.plannedDeliveryOn}, ${form.finalPriceFils}, ${form.tracked}, ${false},
              ${form.note ?? null}, ${form.plannedTimeMinutes}, ${form.plannedDurationMinutes}, now(), now())`;
    for (const [index, line] of linesSlot.lines.entries()) {
      await context.tx`
        INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                               quantity_milli, unit_price_minor, unit_cost_minor, components_snapshot)
        VALUES (${line.id}, ${projectId}, ${saleId}, ${index + 1}, ${line.productId}, ${line.description},
                ${line.quantityMilli}, ${line.unitPriceFils}, ${line.unitCostFils}, ${line.componentsSnapshot})`;
    }
  };
}
