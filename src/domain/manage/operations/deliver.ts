/**
 * M3.4 (Manage v2 phase 3 — spec §5 OP-DELIVER, §4 Q5, §6 transitions,
 * R-13/R-26/R-28; tests S1 delivery slice, T1 delivery half, T2/T3
 * delivery+collect slices, T17 pre-undo slice, T40, T49, T57): deliver the
 * sale at its final price.
 *
 * Contract (§5): sale_id; actual delivery date — default today, or when
 * planned_delivery_on < today the LATER of planned_delivery_on and the
 * latest active prepayment date (T49/T57); always ≤ today (R-13, a delivery
 * posts REV); optional immediate collection {amount, box} effective on the
 * actual delivery date (R-26). Validation: final price set
 * (E-PRICE-REQUIRED — or carried by the request for a priceless sale, س3);
 * not delivered, not cancelled (E-SALE-STATE); the actual date ≥ the latest
 * active prepayment date (E-DATE-ORDER, T40).
 *
 * س1 (أمر المالك 29/12/2026 — قرار 28/12/2026): a delivery that leaves an
 * open amount on a NAMELESS delivered sale is rejected by the shared
 * post-write guard (E-NAME-REQUIRED-FOR-DEBT) unless the request carries
 * the customer name; delivery with full collection (or «لن يُحصَّل» for the
 * rest) passes nameless. The debt lines take the name from the sale (§3.6).
 *
 * Entries: Q5 (§4) — REV[s] +P (rev_kind delivery, dated the actual date);
 * PRE[s] −p; P > p → a new sale_remainder line with AR +(P−p); p > P → a
 * new customer_refund line with AP +(p−P) (T1). The immediate collection is
 * a SEPARATE OP-COLLECT operation created together ATOMICALLY — the M3.4
 * handler extension ("companion") runs M2.8's collect planner inside the
 * same transaction against the fresh remainder line; each operation stays
 * correctable on its own (R-28 groups them for display only).
 *
 * An immediate collection on a refund-owing sale (p > P: no remainder line
 * exists) has nothing to collect → E-AMOUNT (documented interpretation:
 * §5 offers the collection against the remainder only).
 *
 * PURE PLANNER: the sale's row (state, price, planned date, name), the
 * prepayment totals and the delivery state live in the database — resolved
 * inside the handler's transaction (`loadState`) with the sale row locked
 * FOR UPDATE (two concurrent deliveries of one sale serialize; the second
 * sees the first's Q5 and answers E-SALE-STATE).
 */
import { buildLedgerEntry } from "../ledger/index.js";
import { planCollect } from "./collect.js";
import {
  assertNoNamelessDebtIncrease,
  captureRemainderBefore,
  optionalOperationCustomerName,
  saveCustomerNameOnSale,
} from "./debtNameGuard.js";
import {
  reject,
  requireContext,
  requireDate,
  requirePositiveFils,
  type OperationContextInput,
  type OperationPlan,
  type OperationWritePlan,
  type PlanBalanceLine,
  type PlanCompanion,
  type TxQuery,
} from "./support.js";

/** The optional immediate collection (§5): {amount, box} — a separate
 * OP-COLLECT operation in the same transaction, effective on the actual
 * delivery date (R-26). */
export interface DeliverCollectionInput {
  amountFils: unknown;
  box: unknown;
  /** M5.9 (P-71): جواب «لن يُحصَّل» للتحصيل الفوري الجزئي على خط واحد. */
  shortfall?: unknown;
}

export interface DeliverInput extends OperationContextInput {
  saleId: unknown;
  actualDeliveryOn?: unknown;
  collection?: DeliverCollectionInput;
  /** س1 (أمر المالك 29/12/2026 — customer-debt-name): اسم الزبون
   *  الاختياري — يُحفظ على البيع في المعاملة نفسها (ولا يستبدل اسماً
   *  موجوداً) فيمر التسليم الذي بقي منه مبلغ؛ غيابه مع دين جديد على
   *  بيع مسلَّم بلا اسم يرفضه الحارس المشترك E-NAME-REQUIRED-FOR-DEBT. */
  customerName?: unknown;
  /** س3 (الأمر نفسه): السعر النهائي مع التسليم — لبيع بلا سعر فقط
   *  (بقاعدة اليوم: عدد صحيح فلس موجب)، فترسله الشاشة في طلب واحد. */
  finalPriceFils?: unknown;
}

/** The optional immediate collection (§5): {amount > 0, box kind}. */
function optionalCollection(
  collection: DeliverCollectionInput | undefined,
): { amountFils: number; box: "cash" | "account"; shortfall?: "keep_outstanding" | "write_off" } | undefined {
  if (collection === undefined) return undefined;
  const amountFils = requirePositiveFils(collection.amountFils);
  if (collection.box !== "cash" && collection.box !== "account") reject("E-AMOUNT");
  /* M5.9 (P-71): the single-line shortfall answer rides along (M2.8's
   * closed vocabulary; undefined = the keep default). */
  if (
    collection.shortfall !== undefined &&
    collection.shortfall !== "keep_outstanding" &&
    collection.shortfall !== "write_off"
  ) {
    reject("E-AMOUNT");
  }
  return {
    amountFils,
    box: collection.box,
    ...(collection.shortfall === undefined ? {} : { shortfall: collection.shortfall }),
  };
}

/** Plan OP-DELIVER: validate the inputs, resolve the sale's state and post
 * Q5 inside the transaction, and attach the immediate collection as the
 * companion OP-COLLECT operation. */
/** The validated delivery inputs (§5 + س1/س3): the target sale, the optional
 * actual date, the optional immediate collection, the optional customer name
 * (س1), and the optional final price for a priceless sale (س3 — a positive
 * integer in fils by today's rule). */
type DeliverParsedInputs = {
  saleId: string;
  actualDeliveryOn: string | undefined;
  collection: ReturnType<typeof optionalCollection>;
  customerName: string | undefined;
  finalPriceFils: number | undefined;
};

function deliverInputsOf(input: DeliverInput): DeliverParsedInputs {
  if (typeof input.saleId !== "string" || input.saleId.length === 0) reject("E-AMOUNT");
  return {
    saleId: input.saleId,
    actualDeliveryOn: input.actualDeliveryOn === undefined ? undefined : requireDate(input.actualDeliveryOn),
    collection: optionalCollection(input.collection),
    customerName: optionalOperationCustomerName(input.customerName),
    finalPriceFils:
      input.finalPriceFils === undefined || input.finalPriceFils === null
        ? undefined
        : requirePositiveFils(input.finalPriceFils),
  };
}

/** Plan OP-DELIVER: validate the inputs, resolve the sale's state and post
 * Q5 inside the transaction, and attach the immediate collection as the
 * companion OP-COLLECT operation. */
export function planDeliver(input: DeliverInput): OperationPlan {
  const ctx = requireContext(input);
  const parsed = deliverInputsOf(input);
  const intent = deliverIntentOf(parsed);
  const write: OperationWritePlan = {
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    requestId: ctx.requestId,
    kind: "OP-DELIVER",
    // The actual date resolves inside the transaction (the §5 default
    // rules); the handler's response carries it.
    effectiveOn: parsed.actualDeliveryOn ?? ctx.today,
    amountFils: 0, // the price resolves inside the transaction
    saleId: parsed.saleId,
    payload: intent,
    intent,
    entries: [],
  };
  // The loadState → companion handoff: the resolved delivery facts (actual
  // date, price, prepayment, the fresh remainder line id) — this plan's own
  // closure slot, never module state.
  const resolved: {
    actualOn: string;
    priceFils: number;
    prepaymentFils: number;
    remainderLineId: string | null;
    refundLineId: string | null;
    /** س3: السعر المُرسل يُكتب على البيع لأنه بلا سعر محفوظ (بقاعدة
     *  اليوم) — يُحسم في loadState ويُكتب في extraWrites. */
    priceToStore: number | null;
  } = {
    actualOn: "",
    priceFils: 0,
    prepaymentFils: 0,
    remainderLineId: null,
    refundLineId: null,
    priceToStore: null,
  };
  /* س1: لقطة متبقي الديون قبل أي كتابة — يقارنها الحارس المشترك بعد
   * كل الكتابات ومنها الرفيق (التحصيل الفوري). */
  const debtBefore = new Map<string, number>();
  return {
    write,
    loadState: deliverLoadState(ctx, parsed, write, resolved, debtBefore),
    ...deliverWritesAndGuardHooks(ctx, parsed, resolved, debtBefore),
    companion: deliverCompanionOf(ctx, parsed.collection, resolved),
    resultData: async () => deliverResultDataOf(parsed.saleId, parsed.collection, resolved),
  };
}

/** س1/س3: هوية التكرار — الهدف وخياراته كما كانت، والاسم والسعر الرديفان
 * مع التسليم: إعادة الإرسال تحملهما كما حملتهما أول مرة. */
function deliverIntentOf(parsed: DeliverParsedInputs) {
  return {
    saleId: parsed.saleId,
    ...(parsed.actualDeliveryOn === undefined ? {} : { actualDeliveryOn: parsed.actualDeliveryOn }),
    ...(parsed.collection === undefined ? {} : { collection: parsed.collection }),
    ...(parsed.customerName === undefined ? {} : { customerName: parsed.customerName }),
    ...(parsed.finalPriceFils === undefined ? {} : { finalPriceFils: parsed.finalPriceFils }),
  };
}

/** س1/س3: كتابة السعر (لبيع بلا سعر) والاسم على البيع في المعاملة نفسها،
 * ثم الحارس المشترك بعد كل الكتابات ومنها الرفيق — رفضُه يرجع كل شيء
 * حتى حجز مفتاح التكرار. */
function deliverWritesAndGuardHooks(
  ctx: { projectId: string },
  parsed: { saleId: string; customerName: string | undefined },
  resolved: { priceToStore: number | null },
  debtBefore: Map<string, number>,
): Pick<OperationPlan, "extraWrites" | "postWriteGuard"> {
  return {
    extraWrites: async ({ tx }) => {
      /* س3: السعر لبيع بلا سعر — يُكتب في المعاملة نفسها قبل ردّها. */
      if (resolved.priceToStore !== null) {
        await tx`
          UPDATE sale SET final_price_minor = ${resolved.priceToStore}, updated_at = now()
          WHERE id = ${parsed.saleId} AND project_id = ${ctx.projectId} AND final_price_minor IS NULL`;
      }
      /* س1: الاسم المُرسل مع العملية يُحفظ على البيع (بلا استبدال اسم
       * موجود) فيلتقطه الدين والسجل كما تلتقطه إضافة الاسم اليوم. */
      if (parsed.customerName !== undefined) {
        await saveCustomerNameOnSale(tx, ctx.projectId, parsed.saleId, parsed.customerName);
      }
    },
    postWriteGuard: async ({ tx }) => {
      await assertNoNamelessDebtIncrease(tx, ctx.projectId, debtBefore);
    },
  };
}

/** The immediate collection (§5): M2.8's OP-COLLECT planner against the
 * fresh remainder line, effective on the ACTUAL delivery date (R-26),
 * inside this same transaction (the line's outstanding is visible). */
function deliverCompanionOf(
  ctx: { projectId: string; createdByAccountId: string; requestId: string; today: string },
  collection: ReturnType<typeof optionalCollection>,
  resolved: { actualOn: string; remainderLineId: string | null },
): PlanCompanion {
  return async () => {
    if (collection === undefined || resolved.remainderLineId === null) return undefined;
    return planCollect({
      projectId: ctx.projectId,
      createdByAccountId: ctx.createdByAccountId,
      requestId: ctx.requestId,
      today: ctx.today,
      amountFils: collection.amountFils,
      box: collection.box,
      balanceLineId: resolved.remainderLineId,
      effectiveOn: resolved.actualOn,
      ...(collection.shortfall === undefined ? {} : { shortfall: collection.shortfall }),
    });
  };
}

/** The response facts: the open remainder (price − prepayment − the
 * immediate collection) decides the status; a refund-owing sale flags it. */
function deliverResultDataOf(
  saleId: string,
  collection: ReturnType<typeof optionalCollection>,
  resolved: {
    actualOn: string;
    priceFils: number;
    prepaymentFils: number;
    refundLineId: string | null;
  },
) {
  const remainderOpen = resolved.priceFils - resolved.prepaymentFils - (collection?.amountFils ?? 0);
  const status = remainderOpen > 0 ? "delivered_unpaid" : "completed";
  return {
    saleId,
    deliveredOn: resolved.actualOn,
    status,
    ...(resolved.refundLineId !== null ? { customerRefundOpened: true } : {}),
  };
}

/** The sale's live row, locked and §5-checked: exists, not cancelled, not
 * already delivered (§3.4: a non-reversed Q5). The final price may be NULL
 * here — the caller resolves it (س3: the request may carry it for a
 * priceless sale; otherwise E-PRICE-REQUIRED as before). */
async function lockedSaleState(
  tx: TxQuery,
  projectId: string,
  saleId: string,
): Promise<{ finalPriceFils: number | null; customerName: string | null; plannedDeliveryOn: string }> {
  const sales = (await tx`
    SELECT final_price_minor, customer_name, planned_delivery_on::text AS planned_delivery_on,
           cancelled_on::text AS cancelled_on
    FROM sale WHERE id = ${saleId} AND project_id = ${projectId}
    FOR UPDATE`) as Array<{
    final_price_minor: string | number | null;
    customer_name: string | null;
    planned_delivery_on: string;
    cancelled_on: string | null;
  }>;
  const sale = sales[0];
  if (sale === undefined || sale.cancelled_on !== null) reject("E-SALE-STATE");
  const deliveries = (await tx`
    SELECT 1 FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q5'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as unknown[];
  if (deliveries.length > 0) reject("E-SALE-STATE");
  return {
    finalPriceFils: sale.final_price_minor === null ? null : Number(sale.final_price_minor),
    customerName: sale.customer_name,
    plannedDeliveryOn: sale.planned_delivery_on,
  };
}

/** The sale's prepayment facts: p = PRE[s] (the net of every PRE posting —
 * reversals net to zero) and the latest ACTIVE prepayment date (a reversed
 * Q4 does not constrain the delivery date). */
async function prepaymentFacts(
  tx: TxQuery,
  projectId: string,
  saleId: string,
): Promise<{ totalFils: number; latestActiveOn: string | null }> {
  const totals = (await tx`
    SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS total
    FROM ledger_posting p WHERE p.project_id = ${projectId} AND p.account = 'PRE' AND p.ref_id = ${saleId}`) as Array<{
    total: string | number;
  }>;
  const latest = (await tx`
    SELECT e.effective_on::text AS effective_on
    FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q4'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
    ORDER BY e.effective_on DESC LIMIT 1`) as Array<{ effective_on: string }>;
  return { totalFils: Number(totals[0]!.total), latestActiveOn: latest[0]?.effective_on ?? null };
}

/** M5.9 (P-70): the §5 DEFAULT actual date — today; when the planned date
 * has passed, the LATER of it and the latest active prepayment (T49/T57).
 * Pure: the sale-details read uses it to prefill the delivery window's
 * date field (the client never computes a date default). */
export function defaultActualDeliveryOn(
  plannedDeliveryOn: string,
  latestPrepayOn: string | null,
  today: string,
): string {
  if (plannedDeliveryOn >= today) return today;
  return latestPrepayOn !== null && latestPrepayOn > plannedDeliveryOn ? latestPrepayOn : plannedDeliveryOn;
}

/** The §5 actual-date rules: default today; when the planned date has
 * passed, the LATER of the planned date and the latest active prepayment
 * date (T49/T57); an explicit date must be ≤ today (R-13) and ≥ the latest
 * active prepayment (T40's E-DATE-ORDER). */
function resolveActualOn(
  plannedDeliveryOn: string,
  latestPrepayOn: string | null,
  given: string | undefined,
  today: string,
): string {
  let actualOn: string;
  if (given !== undefined) {
    actualOn = given;
    if (actualOn > today) reject("E-FUTURE-DATE");
  } else if (plannedDeliveryOn >= today) {
    actualOn = today;
  } else {
    actualOn =
      latestPrepayOn !== null && latestPrepayOn > plannedDeliveryOn ? latestPrepayOn : plannedDeliveryOn;
  }
  if (latestPrepayOn !== null && actualOn < latestPrepayOn) reject("E-DATE-ORDER");
  return actualOn;
}

/** Q5 (§4) with its fresh remainder/refund line and the §5 write updates. */
function q5WithLines(
  saleId: string,
  actualOn: string,
  priceFils: number,
  prepaymentFils: number,
): {
  entry: ReturnType<typeof buildLedgerEntry>;
  balanceLines: PlanBalanceLine[];
  remainderLineId: string | null;
  refundLineId: string | null;
} {
  let remainderLineId: string | null = null;
  let refundLineId: string | null = null;
  const balanceLines: PlanBalanceLine[] = [];
  if (priceFils > prepaymentFils) {
    remainderLineId = crypto.randomUUID();
    balanceLines.push({
      id: remainderLineId,
      direction: "to_me",
      kind: "sale_remainder",
      originOn: actualOn,
      saleId,
    });
  } else if (prepaymentFils > priceFils) {
    refundLineId = crypto.randomUUID();
    balanceLines.push({
      id: refundLineId,
      direction: "by_me",
      kind: "customer_refund",
      originOn: actualOn,
      saleId,
    });
  }
  const entry = buildLedgerEntry({
    type: "Q5",
    effectiveOn: actualOn,
    saleId,
    priceFils,
    prepaymentFils,
    ...(remainderLineId !== null ? { remainderLineId } : {}),
    ...(refundLineId !== null ? { refundLineId } : {}),
  });
  return { entry, balanceLines, remainderLineId, refundLineId };
}

/** «Load state in the transaction» (§14.1): lock the sale, apply every §5
 * validation, resolve the default actual date, and build Q5 with its
 * remainder/refund line. */
function deliverLoadState(
  ctx: { projectId: string; today: string },
  parsed: DeliverParsedInputs,
  write: OperationWritePlan,
  resolved: {
    actualOn: string;
    priceFils: number;
    prepaymentFils: number;
    remainderLineId: string | null;
    refundLineId: string | null;
    priceToStore: number | null;
  },
  debtBefore: Map<string, number>,
): (tx: TxQuery) => Promise<void> {
  return async (tx: TxQuery) => {
    /* س1: لقطة الديون قبل أي كتابة — يقارنها الحارس المشترك بعد كل
     * الكتابات ومنها الرفيق: التسليم مع قبض كامل (أو «لن يُحصَّل»
     * للباقي) يمر بلا اسم، وما بقي بعده مبلغ على بيع مسلَّم بلا اسم
     * يُرفض بـ E-NAME-REQUIRED-FOR-DEBT ما لم يصل الاسم مع العملية. */
    for (const [saleId_, before] of await captureRemainderBefore(tx, ctx.projectId)) {
      debtBefore.set(saleId_, before);
    }
    const state = await lockedSaleState(tx, ctx.projectId, parsed.saleId);
    const prepay = await prepaymentFacts(tx, ctx.projectId, parsed.saleId);
    const actualOn = resolveActualOn(
      state.plannedDeliveryOn,
      prepay.latestActiveOn,
      parsed.actualDeliveryOn,
      ctx.today,
    );
    /* س3: السعر المُرسل لبيع بلا سعر يحل محل المفقود (بقاعدة اليوم)؛
     * بيع بلا سعر ولا سعر مُرسل → E-PRICE-REQUIRED كما كان. الاسم
     * الرديف يُحفظ في extraWrites داخل المعاملة نفسها فيمر به الحارس. */
    let priceFils = state.finalPriceFils;
    if (priceFils === null && parsed.finalPriceFils !== undefined) {
      priceFils = parsed.finalPriceFils;
      resolved.priceToStore = parsed.finalPriceFils;
    }
    if (priceFils === null) reject("E-PRICE-REQUIRED");
    // An immediate collection needs an open remainder (a refund-owing sale
    // has none) — documented interpretation of §5's collection offer.
    if (parsed.collection !== undefined && priceFils <= prepay.totalFils) reject("E-AMOUNT");
    const q5 = q5WithLines(parsed.saleId, actualOn, priceFils, prepay.totalFils);
    write.effectiveOn = actualOn;
    write.amountFils = priceFils;
    const lineId = q5.remainderLineId ?? q5.refundLineId;
    if (lineId !== null) write.balanceLineId = lineId;
    write.balanceLines = q5.balanceLines;
    write.entries = [q5.entry];
    resolved.actualOn = actualOn;
    resolved.priceFils = priceFils;
    resolved.prepaymentFils = prepay.totalFils;
    resolved.remainderLineId = q5.remainderLineId;
    resolved.refundLineId = q5.refundLineId;
  };
}
