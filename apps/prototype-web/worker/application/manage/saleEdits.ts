/**
 * M3.2 (Manage v2 phase 3 — spec §3.4, R-17, owner decision D-14; test
 * T44): the sale's NON-FINANCIAL field edits — direct row updates, NOT
 * operations.
 *
 * Why no operation (R-17/D-14, binding): "تعديل البيانات غير المالية (اسم
 * العميل وغيره) تحديث حقل مباشر، لا عملية ولا قيد" — editing the customer
 * name, note, registered date or the tracker flags creates NO operation
 * row, NO ledger entry and NO balance line; the sale just shows its last
 * edit time (updated_at). The rename carries the sale's open
 * remainder/refund lines with it (§3.4): those lines take the name FROM the
 * sale (§3.6 — counterparty_name is NULL for sale lines and every reader
 * resolves it through the sale, T44), so updating the one row is the whole
 * rename.
 *
 * Scope (PLAN.md M3.2 → M5.8): customer name, note, registered_on,
 * tracked, hidden_from_tracker — PLUS (M5.8, P-60 edit mode) the DRAFT
 * fields: the lines (a full replace of the §3.5 snapshots), the planned
 * delivery date and the final price — editable BEFORE delivery only
 * (E-LINES-LOCKED after: §3.4); all direct row updates, no operation, no
 * ledger row, no balance line (their figures still move only through §5
 * operations).
 *
 * Idempotency (R-25): the update sets the SAME provided values on retry
 * (idempotent by construction, the M3.1 products posture — no operation is
 * created, so no reservation is needed).
 *
 * Trust boundary: the sale is looked up scoped to (id, project_id); a sale
 * of another project is indistinguishable from "no such sale" (404 at the
 * route — the R-24 posture).
 */
import type postgres from "postgres";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
/* أمر أساس القالب (البند 6): تعديل الطلب يفتح معاملة أو نقطة حفظ بحسب موضع الاستدعاء — داخل معاملة الأثر يصير نقطة حفظ فتُرجَع معها، وفي المسار الحقيقي معاملة كما كانت. */
import { withinTransaction } from "./operationHandler.ts";
import { saleOpenRemainderFils } from "../../../../../src/domain/manage/operations/debtNameGuard.js";
import {
  parseSaleDurationMinutes,
  parseSaleTimeMinutes,
  validateSaleLineInput,
  type PendingLine,
} from "../../../../../src/domain/manage/operations/saleCreate.js";
import { freeTextLineSnapshot, productLineSnapshot } from "../../../../../src/domain/manage/products.js";

/** The fields one edit may set — only what arrived is updated. */
export interface SaleFieldsEditInput {
  projectId: string;
  saleId: unknown;
  customerName?: unknown;
  /** ق2 (27/12/2026): العنوان الحر — تحديث حقل مباشر (R-17) بلا أي أثر
   *  مالي؛ النص المقصوص، والفراغ يمسحه. */
  title?: unknown;
  note?: unknown;
  registeredOn?: unknown;
  tracked?: unknown;
  hiddenFromTracker?: unknown;
  /** M5.8 (P-60 edit): the draft fields — pre-delivery only. */
  plannedDeliveryOn?: unknown;
  /** The final price — a positive integer fils, or null to unset it. */
  finalPriceFils?: unknown;
  /** نق1 (أمر المالك 28/12/2026 — manage-batch-a): الوقت والمدة بالدقائق —
   *  تحديث مباشر بلا عملية ولا قيد مالي (مثل العنوان)؛ إرسال null يمسح
   *  وغياب الحقل لا يغيّر شيئاً؛ ومسح الوقت يمسح المدة معه. */
  plannedTimeMinutes?: unknown;
  plannedDurationMinutes?: unknown;
  /** The sale's lines — a FULL replace (≥ 1 line, the §3.5 contract). */
  lines?: unknown;
}

/** The sale's edited result: the stored row read back. */
export interface SaleFieldsEditResult {
  saleId: string;
  customerName: string | null;
  title: string | null;
  note: string | null;
  registeredOn: string;
  tracked: boolean;
  hiddenFromTracker: boolean;
  updatedAt: string | null;
}

/** The §11-style code for a sale id that is not this project's — mapped to
 * the route's 404 (the R-24 "does not differ from no project" posture). */
export class SaleNotFound extends Error {
  readonly code = "E-SALE-NOT-FOUND";
  constructor() {
    super("SaleNotFound");
  }
}

function requireSaleId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new OperationRejected("E-AMOUNT");
  }
  return value;
}

/** A provided optional name: trimmed; an empty/whitespace string CLEARS the
 * field (§3.4 keeps the name always editable — the ERASURE carries its own
 * س2 debt guard below: clearing a name a sale with open debt still owes is
 * E-NAME-REQUIRED-FOR-DEBT; changing it and clearing after settlement stay
 * allowed). */
function optionalName(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") throw new OperationRejected("E-AMOUNT");
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** A provided optional note: trimmed; empty clears it. */
function optionalNote(value: unknown): string | null | undefined {
  const name = optionalName(value);
  return name;
}

function optionalDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new OperationRejected("E-AMOUNT");
  }
  return value;
}

function optionalBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new OperationRejected("E-AMOUNT");
  return value;
}

/** The draft fields' parsed shape (M5.8) — undefined = not provided. */
interface DraftFields {
  plannedDeliveryOn: string | undefined;
  finalPriceFils: number | null | undefined;
  lines: PendingLine[] | undefined;
}

/** The final price of a DRAFT edit: null clears it; a positive integer
 * fils sets it (§3.4: > 0 when set). */
function optionalFinalPrice(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new OperationRejected("E-AMOUNT");
  }
  return value;
}

/** The lines of a DRAFT edit: a non-empty array, each through the SAME
 * §3.5 line validator OP-SALE-CREATE enforces (the domain export). */
function optionalLines(value: unknown): PendingLine[] | undefined {
  if (value === undefined) return undefined;
  if (value === null || !Array.isArray(value) || value.length === 0) {
    throw new OperationRejected("E-NO-LINES");
  }
  return value.map(validateSaleLineInput);
}

/** M5.8: E-LINES-LOCKED once the sale is delivered or cancelled (§3.4) —
 * the draft fields exist only before delivery. */
async function assertDraftEditable(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  saleId: string,
): Promise<void> {
  const rows = (await tx`
    SELECT s.cancelled_on::text AS cancelled_on FROM sale s
    WHERE s.id = ${saleId} AND s.project_id = ${projectId}`) as Array<{
    cancelled_on: string | null;
  }>;
  if (rows.length === 0) return; /* the update's own 404 handles it */
  if (rows[0]!.cancelled_on !== null) throw new OperationRejected("E-LINES-LOCKED");
  const delivered = (await tx`
    SELECT 1 FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q5'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    LIMIT 1`) as unknown as unknown[];
  if (delivered.length > 0) throw new OperationRejected("E-LINES-LOCKED");
}

/** M5.8: resolve the draft lines' §3.5 snapshots inside the edit's
 * transaction — the same M3.1 builders the create planner snapshots with
 * (name/price/cost/components; an explicit price overrides the product's). */
async function replaceSaleLines(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  saleId: string,
  pending: PendingLine[],
): Promise<void> {
  const writes: Array<{
    productId: string | null;
    description: string;
    quantityMilli: number;
    unitPriceFils: number | null;
    unitCostFils: number | null;
    componentsSnapshot: string | null;
  }> = [];
  for (const line of pending) {
    if (line.productId !== undefined) {
      const products = (await tx`
        SELECT name, unit_price_minor FROM product
        WHERE id = ${line.productId} AND project_id = ${projectId}`) as Array<{
        name: string;
        unit_price_minor: string | number;
      }>;
      const product = products[0];
      if (product === undefined) throw new OperationRejected("E-AMOUNT");
      const components = (await tx`
        SELECT name, cost_minor FROM product_component
        WHERE product_id = ${line.productId} AND project_id = ${projectId}
        ORDER BY position`) as Array<{ name: string; cost_minor: string | number }>;
      const snapshot = productLineSnapshot(
        { name: String(product.name), unitPriceFils: Number(product.unit_price_minor) },
        components.map(c => ({ name: String(c.name), costFils: Number(c.cost_minor) })),
        line.editedComponents,
      );
      writes.push({
        productId: line.productId,
        description: snapshot.description,
        quantityMilli: line.quantityMilli,
        unitPriceFils: line.unitPriceFils ?? snapshot.unitPriceFils,
        unitCostFils: snapshot.unitCostFils,
        componentsSnapshot:
          snapshot.componentsSnapshot === null ? null : JSON.stringify(snapshot.componentsSnapshot),
      });
      continue;
    }
    const snapshot = freeTextLineSnapshot(line.description, line.unitPriceFils ?? undefined);
    writes.push({
      productId: null,
      description: snapshot.description,
      quantityMilli: line.quantityMilli,
      unitPriceFils: snapshot.unitPriceFils,
      unitCostFils: null,
      componentsSnapshot: null,
    });
  }
  await tx`DELETE FROM sale_line WHERE sale_id = ${saleId} AND project_id = ${projectId}`;
  for (const [index, line] of writes.entries()) {
    await tx`
      INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                             quantity_milli, unit_price_minor, unit_cost_minor, components_snapshot)
      VALUES (${crypto.randomUUID()}, ${projectId}, ${saleId}, ${index + 1}, ${line.productId},
              ${line.description}, ${line.quantityMilli}, ${line.unitPriceFils}, ${line.unitCostFils},
              ${line.componentsSnapshot})`;
  }
}

/** Edit the sale's non-financial fields (R-17/D-14): ONE update of exactly
 * the provided fields; no operation row, no ledger row, no balance line.
 * A rename needs nothing else — the sale's lines resolve their name through
 * the sale (§3.6, T44). M5.8: the DRAFT fields (lines replace, planned
 * date, final price) join the same direct-update posture, pre-delivery
 * only (E-LINES-LOCKED after — §3.4). */
export async function updateSaleFields(
  sql: postgres.Sql,
  input: SaleFieldsEditInput,
): Promise<SaleFieldsEditResult> {
  const saleId = requireSaleId(input.saleId);
  const customerName = optionalName(input.customerName);
  const title = optionalName(input.title);
  const note = optionalNote(input.note);
  const registeredOn = input.registeredOn === undefined ? undefined : optionalDate(input.registeredOn);
  const tracked = input.tracked === undefined ? undefined : optionalBoolean(input.tracked);
  const hiddenFromTracker =
    input.hiddenFromTracker === undefined ? undefined : optionalBoolean(input.hiddenFromTracker);
  const draft: DraftFields = {
    plannedDeliveryOn:
      input.plannedDeliveryOn === undefined ? undefined : optionalDate(input.plannedDeliveryOn),
    finalPriceFils: optionalFinalPrice(input.finalPriceFils),
    lines: optionalLines(input.lines),
  };
  /* نق1: الوقت والمدة — undefined يعني «لم يُرسل» (لا تغيير)؛ والحقل
   * المُرسل يتحقق وغير المُرسل يبقى على قيمته (تُقرأ داخل المعاملة
   * أدناه)؛ ومسح الوقت يمسح المدة معه. */
  const timeEditRequested =
    input.plannedTimeMinutes !== undefined || input.plannedDurationMinutes !== undefined;
  const hasDraftFields =
    draft.plannedDeliveryOn !== undefined || draft.finalPriceFils !== undefined || draft.lines !== undefined;
  if (
    customerName === undefined &&
    title === undefined &&
    note === undefined &&
    registeredOn === undefined &&
    tracked === undefined &&
    hiddenFromTracker === undefined &&
    !hasDraftFields &&
    !timeEditRequested
  ) {
    // Nothing to edit is a malformed request, not a no-op write.
    throw new OperationRejected("E-AMOUNT");
  }
  const updated = await withinTransaction(sql, async tx => {
    // ── M-28 (أمر المرحلة 2-أ): الكتابات التي تمس الطلب ولا تمر من
    // applyManageOperation تأخذ القفل نفسه وبالترتيب نفسه — المشروع أولاً،
    // قبل أي قراءة أو كتابة — فتصطف تعديلات الطلب مع العمليات المالية
    // (تسليم/دفعة/تحصيل) على الصف نفسه ولا تتقاطع قراءتها مع كتابتها.
    await tx`SELECT 1 FROM project WHERE id = ${input.projectId} FOR NO KEY UPDATE`;
    /* س2 (أمر المالك 29/12/2026 — customer-debt-name): مسح الاسم على بيع
     * عليه دين مفتوح مرفوض بـ E-NAME-REQUIRED-FOR-DEBT (مع
     * field: customerName) — تغييره مسموح، ومسحه بعد سداد الدين مسموح،
     * وبيع بلا اسم أصلاً لا يتأثر (لا شيء يُمسح). المبلغ المستحق
     * للزبون (رد عربون) خارج الأمر. */
    if (customerName === null) {
      const current = (await tx`
        SELECT customer_name FROM sale WHERE id = ${saleId} AND project_id = ${input.projectId}`) as Array<{
        customer_name: string | null;
      }>;
      if (current[0] !== undefined && current[0].customer_name !== null) {
        const openDebt = await saleOpenRemainderFils(tx, input.projectId, saleId);
        if (openDebt > 0) {
          throw new OperationRejected("E-NAME-REQUIRED-FOR-DEBT", { field: "customerName" });
        }
      }
    }
    if (hasDraftFields) {
      await assertDraftEditable(tx, input.projectId, saleId);
    }
    let timeEdit: { plannedTimeMinutes: number | null; plannedDurationMinutes: number | null } | undefined;
    if (timeEditRequested) {
      const current = (await tx`
        SELECT planned_time_minutes, planned_duration_minutes FROM sale
        WHERE id = ${saleId} AND project_id = ${input.projectId}`) as Array<{
        planned_time_minutes: number | null;
        planned_duration_minutes: number | null;
      }>;
      if (current[0] === undefined) throw new SaleNotFound();
      /* الحقل غير المُرسل يبقى على قيمته؛ والمُرسل يتحقق. */
      const time =
        input.plannedTimeMinutes === undefined
          ? current[0].planned_time_minutes === null
            ? null
            : Number(current[0].planned_time_minutes)
          : parseSaleTimeMinutes(input.plannedTimeMinutes);
      const duration =
        input.plannedDurationMinutes === undefined
          ? current[0].planned_duration_minutes === null
            ? null
            : Number(current[0].planned_duration_minutes)
          : parseSaleDurationMinutes(input.plannedDurationMinutes);
      /* مسح الوقت يمسح المدة معه. */
      const resolved =
        time === null
          ? { plannedTimeMinutes: null, plannedDurationMinutes: null }
          : { plannedTimeMinutes: time, plannedDurationMinutes: duration };
      if (resolved.plannedDurationMinutes !== null && resolved.plannedTimeMinutes === null) {
        throw new OperationRejected("E-AMOUNT");
      }
      timeEdit = resolved;
    }
    const rows = await tx`
      UPDATE sale SET
        customer_name = ${customerName === undefined ? sql`customer_name` : customerName},
        title = ${title === undefined ? sql`title` : title},
        note = ${note === undefined ? sql`note` : note},
        registered_on = ${registeredOn === undefined ? sql`registered_on` : registeredOn},
        tracked = ${tracked === undefined ? sql`tracked` : tracked},
        hidden_from_tracker = ${hiddenFromTracker === undefined ? sql`hidden_from_tracker` : hiddenFromTracker},
        planned_delivery_on = ${draft.plannedDeliveryOn === undefined ? sql`planned_delivery_on` : draft.plannedDeliveryOn},
        final_price_minor = ${draft.finalPriceFils === undefined ? sql`final_price_minor` : draft.finalPriceFils},
        planned_time_minutes = ${timeEdit === undefined ? sql`planned_time_minutes` : timeEdit.plannedTimeMinutes},
        planned_duration_minutes = ${timeEdit === undefined ? sql`planned_duration_minutes` : timeEdit.plannedDurationMinutes},
        updated_at = now()
      WHERE id = ${saleId} AND project_id = ${input.projectId}
      RETURNING id, customer_name, title, note, registered_on::text AS registered_on, tracked,
                hidden_from_tracker, updated_at`;
    if (rows[0] !== undefined && draft.lines !== undefined) {
      await replaceSaleLines(tx, input.projectId, saleId, draft.lines);
    }
    return rows[0];
  });
  if (updated === undefined) throw new SaleNotFound();
  return {
    saleId: String(updated.id),
    customerName: updated.customer_name === null ? null : String(updated.customer_name),
    title: updated.title === null ? null : String(updated.title),
    note: updated.note === null ? null : String(updated.note),
    registeredOn: String(updated.registered_on),
    tracked: Boolean(updated.tracked),
    hiddenFromTracker: Boolean(updated.hidden_from_tracker),
    updatedAt: updated.updated_at === null ? null : new Date(updated.updated_at).toISOString(),
  };
}

/* ── M3.11 — the tracker actions (§5 OP-TRACKER-HIDE / OP-TRACKER-ADD) ── */

/** M3.11 — OP-TRACKER-HIDE (§5, UX P-78): `hidden_from_tracker = true` —
 * the flag ONLY (the sale stays tracked; P-20's visible set is
 * tracked && !hidden, so it leaves the tracker). A direct field update per
 * R-17/D-14: no operation row, no ledger row — «سيُخفى الطلب من المتتبّع،
 * وتبقى حركاته المالية كما هي» (P-78, T31). The thin wrapper over the
 * audited update path keeps the fixed semantics server-side. */
export function hideSaleFromTracker(
  sql: postgres.Sql,
  input: { projectId: string; saleId: unknown },
): Promise<SaleFieldsEditResult> {
  return updateSaleFields(sql, {
    projectId: input.projectId,
    saleId: input.saleId,
    hiddenFromTracker: true,
  });
}

/** M3.11 — OP-TRACKER-ADD (§5): `tracked = true` AND
 * `hidden_from_tracker = false` — BOTH flags in one action (the §5 fixed
 * semantics; the generic /sale-fields stays the P-60 edit form's surface).
 * A direct field update (R-17/D-14): no operation row, no ledger row. */
export function addSaleToTracker(
  sql: postgres.Sql,
  input: { projectId: string; saleId: unknown },
): Promise<SaleFieldsEditResult> {
  return updateSaleFields(sql, {
    projectId: input.projectId,
    saleId: input.saleId,
    tracked: true,
    hiddenFromTracker: false,
  });
}
