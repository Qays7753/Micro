/**
 * M5.9 (Manage v2 phase 5 — spec §5 OP-DELIVER, UX P-70): the delivery
 * window's context — a READ with a body (the reconcile-diff/sale-draft
 * posture: no write, no idempotency reservation).
 *
 * P-70's «المبلغ كاملاً» = السعر النهائي − الدفعات المقدمة — a SERVER
 * figure for the price THE WINDOW CARRIES (the stored one, or the price the
 * user just typed into the E-PRICE-REQUIRED field). The client never
 * subtracts; it sends its candidate final price and receives the full
 * collection figure ready-formatted, plus the §5 default actual delivery
 * date (T49/T57 — the sale-details read computes it from the same domain
 * rule) and the prepayment total the sentence shows.
 */
import type postgres from "postgres";
import { HttpError } from "../../http.ts";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
import { defaultActualDeliveryOn } from "../../../../../src/domain/manage/operations/deliver.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";
import { computeManageFigures } from "./readModel.js";

/** The deliver-context response — every money value as ready text. */
export interface DeliverContextResponse {
  /** «المبلغ كاملاً» للتحصيل الفوري — null بلا سعر أو عند ≤ 0. */
  collectFullFils: number | null;
  collectFullText: string | null;
  /** كامل الدفعات المقدمة نصًا (سؤال P-73 يستعمله أيضًا عبر التفاصيل). */
  prepaymentsFils: number;
  prepaymentsText: string;
  /** §5: تاريخ التسليم الفعلي الافتراضي (اليوم؛ المتأخر أحدث المخطط/الدفعة). */
  defaultActualOn: string;
  /** آخر دفعة فعّالة (حد E-DATE-ORDER للحقول). */
  latestPrepaymentOn: string | null;
  /** M5.9 (P-71 «بقي {amount}»): المتبقي بعد التحصيل المرشَّح — null عند ≤ 0. */
  remainingAfterFils: number | null;
  remainingAfterText: string | null;
}

/** Read the delivery window's figures for the sale and its candidate price. */
export async function readDeliverContext(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  body: Record<string, unknown>,
): Promise<DeliverContextResponse> {
  const saleId = body.saleId;
  if (typeof saleId !== "string" || saleId.length === 0) throw new OperationRejected("E-AMOUNT");
  /* المبلغ المرشَّح للتحصيل (P-71's sentence figure). */
  const collectFils =
    body.collectFils === undefined || body.collectFils === null
      ? null
      : typeof body.collectFils === "number" && Number.isSafeInteger(body.collectFils) && body.collectFils > 0
        ? body.collectFils
        : null;
  if (body.collectFils !== undefined && body.collectFils !== null && collectFils === null) {
    throw new OperationRejected("E-AMOUNT");
  }
  const candidatePrice =
    body.finalPriceFils === undefined || body.finalPriceFils === null
      ? null
      : typeof body.finalPriceFils === "number" &&
          Number.isSafeInteger(body.finalPriceFils) &&
          body.finalPriceFils > 0
        ? body.finalPriceFils
        : null;
  if (body.finalPriceFils !== undefined && body.finalPriceFils !== null && candidatePrice === null) {
    throw new OperationRejected("E-AMOUNT");
  }

  const figures = await computeManageFigures(sql, projectId, today, "month");
  const sale = figures.salesList.find(row => row.id === saleId);
  /* R-24: طلب غريب لا يختلف عن غير موجود — 404 الموحّد. */
  if (sale === undefined) throw new HttpError(404, "not_found", { surface: "manage_v2_sale" });

  const latestPrepay = (await sql`
    SELECT e.effective_on::text AS effective_on FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q4'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    ORDER BY e.effective_on DESC LIMIT 1`) as Array<{ effective_on: string }>;
  const latestPrepaymentOn = latestPrepay[0]?.effective_on ?? null;

  /* السعر الفعلي للنافذة: المرشَّح إن وُجد وإلا المخزَّن — ثم «الكامل» =
   * السعر − الدفعات (طرح خادمي) عند > 0 فقط. */
  const effectivePrice = candidatePrice ?? sale.finalPriceFils;
  const collectFullFils =
    effectivePrice === null || effectivePrice - sale.prepaymentFils <= 0
      ? null
      : effectivePrice - sale.prepaymentFils;
  /* P-71: المتبقي بعد التحصيل المرشَّح (طرح خادمي؛ > 0 فقط). */
  const remainingAfterFils =
    effectivePrice === null || collectFils === null
      ? null
      : effectivePrice - sale.prepaymentFils - collectFils > 0
        ? effectivePrice - sale.prepaymentFils - collectFils
        : null;
  return {
    collectFullFils,
    collectFullText: collectFullFils === null ? null : `${jodTextFromFils(collectFullFils)} د`,
    prepaymentsFils: sale.prepaymentFils,
    prepaymentsText: `${jodTextFromFils(sale.prepaymentFils)} د`,
    defaultActualOn: defaultActualDeliveryOn(sale.plannedDeliveryOn, latestPrepaymentOn, today),
    latestPrepaymentOn,
    remainingAfterFils,
    remainingAfterText: remainingAfterFils === null ? null : `${jodTextFromFils(remainingAfterFils)} د`,
  };
}
