/**
 * M7.2 (Phase 7 readiness — §9 invariants on GENERATED data): property-based
 * stress verification of INV-1…INV-4 through the REAL operation composition
 * (the M2.4 handler: idempotency reservation + per-entry balance rule +
 * extra writes all in ONE transaction).
 *
 * Why this file exists: the phase-7 prompt's M7.2 mandates "property-based
 * tests or seeded tests to verify invariants INV-1, INV-2, INV-3, INV-4 on
 * generated data… Ensure the ledger balances and formulas hold true under
 * stress". The existing proofs are FIXED seeds — `tests/manage/invariants.test.ts`
 * (unit-level, FIXTURES literals) and the §13 acceptance files (the spec's
 * own integers). Nothing before this file proved the invariants on data no
 * one chose by hand.
 *
 * Design:
 *  - A deterministic PRNG (mulberry32) drives RANDOM operation sequences
 *    over the §5 menu (expense, sale → prepay → deliver → collect, prior
 *    balances, owner money, transfer, return, undo delivery, corrections,
 *    cancellations, reconciliation) with random parameters — every run is
 *    reproducible from its integer seed alone.
 *  - After EVERY step (applied OR rejected) the §3 rows are re-read and
 *    INV-1 + INV-2 (via assertLedgerCoreInvariants — the §13 closing rule)
 *    and INV-4 (append-only reversal mirror, checkInv4) must hold.
 *  - A rejection must persist NOTHING: the ledger-entry count of the state
 *    BEFORE the step equals the count AFTER it for every rejected step.
 *  - INV-3 at the end of each run: (a) a cache built from the postings
 *    themselves passes checkInv3, and the READ MODEL (computeManageFigures)
 *    equals the posting-derived recompute for every box balance and for
 *    receivables/payables; (b) a deliberately corrupted cache FAILS
 *    checkInv3 — the check bites (M2.3's "no invariant always passes" rule).
 *  - Negative controls for INV-1/INV-2 on CLONED in-memory states (the
 *    database is never corrupted): one bumped posting breaks INV-1; one
 *    injected AR posting drives a line outstanding below zero (INV-2).
 *
 * No production code runs here that §13 does not already exercise — this is
 * a verification surface, not new behavior.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  fileSqlUrl,
  ledgerState,
  linesWithOutstanding,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import type { LedgerCheckState } from "../../../../src/domain/manage/invariants/index.js";
import {
  assertLedgerCoreInvariants,
  checkInv1,
  checkInv2,
  checkInv3,
  checkInv4,
} from "../../../../src/domain/manage/invariants/index.js";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";
import { OperationRejected } from "../../../../src/domain/manage/operations/support.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planUndoDelivery } from "../../../../src/domain/manage/operations/undoDelivery.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import type { ReconcileBoxInput } from "../../../../src/domain/manage/operations/reconcile.js";
import { planReconcile } from "../../../../src/domain/manage/operations/reconcile.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import type { StoredManageOperationResult } from "../application/manage/operationHandler.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-11-27";
/** Deterministic seeds — a failure is reproducible from the seed alone. */
const SEEDS = [987_654_321, 123_456_789, 555_555_555, 777_777_777] as const;
const STEPS_PER_SEED = 60;
/** The generator's category pool (the §5 closed list minus sale_delivery,
 * which the plain expense route refuses). */
const CATEGORIES = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
] as const;
const NAMES = ["محمد", "أم سامي", "أخي", "مكتب الأدوات", "سالم", "ورشة النور"] as const;

/** mulberry32 — a tiny deterministic PRNG (no Math.random anywhere). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function int(rnd: () => number, min: number, max: number): number {
  return min + Math.floor(rnd() * (max - min + 1));
}

function pick<T>(rnd: () => number, items: readonly T[]): T {
  return items[Math.floor(rnd() * items.length)] as T;
}

/** Random fils amount: 1..maxJod jod (whole jod 90% of the time; exact fils
 * the rest, to stress the units). */
function amount(rnd: () => number, maxJod: number): number {
  const whole = int(rnd, 1, maxJod) * 1000;
  return rnd() < 0.9 ? whole : whole + int(rnd, 1, 999);
}

/** The runtime facts the random menu needs. */
interface GenState {
  projectId: string;
  owner: string;
  rnd: () => number;
  step: number;
  applied: number;
  rejected: number;
  /** Expense operations kept for OP-CORRECT (id + the original intent). */
  correctables: Array<{ operationId: string; intent: Record<string, unknown> }>;
  cancellables: string[];
  /** The sales the generator created — delivered flag for the return/undo/
   * re-delivery/correction steps, and the recorded final price (#2/#40
   * المرحلة 2-ب) that re-delivery and price correction need. */
  sales: Array<{ saleId: string; delivered: boolean; finalPriceFils: number }>;
}

function ctxOf(g: GenState) {
  return {
    projectId: g.projectId,
    createdByAccountId: g.owner,
    requestId: `m72-${g.step}-${int(g.rnd, 0, 1_000_000)}`,
    today: AMMAN_TODAY,
  };
}

/** One attempted step. OperationRejected (the domain's closed-vocabulary
 * refusal) is an EXPECTED rejection, not a failure — the generator
 * deliberately produces borderline inputs (overpays, corrections that break
 * balances, cancels of depended-on operations). A rejection must persist
 * NOTHING (R-12's empty-hand guarantee): the ledger-entry count is compared
 * across every rejected attempt. */
interface StepOutcome {
  status: "applied" | "rejected";
  result?: StoredManageOperationResult;
}

async function entryCount(sql: postgres.Sql, projectId: string): Promise<number> {
  const rows = await sql`SELECT COUNT(*)::int AS n FROM ledger_entry WHERE project_id = ${projectId}`;
  return rows[0]!.n;
}

async function attempt(sql: postgres.Sql, g: GenState, make: () => OperationPlan): Promise<StepOutcome> {
  g.step += 1;
  const before = await entryCount(sql, g.projectId);
  try {
    const outcome = await runPlan(sql, make);
    if (outcome.outcome === "applied") {
      g.applied += 1;
      return { status: "applied", result: outcome.result };
    }
    if (outcome.outcome === "replay") {
      throw new Error("unexpected replay — generator request ids must be unique");
    }
    throw new Error(`unexpected idempotency conflict in the property run: ${outcome.reason}`);
  } catch (error) {
    if (error instanceof OperationRejected) {
      const after = await entryCount(sql, g.projectId);
      if (after !== before) {
        throw new Error(`a rejected step persisted ${after - before} ledger entries (R-12 broken)`);
      }
      g.rejected += 1;
      return { status: "rejected" };
    }
    throw error;
  }
}

/* ─── The §5 menu: random parameters, the real planners ─────────────────── */

async function stepExpense(sql: postgres.Sql, g: GenState): Promise<void> {
  const total = amount(g.rnd, 400);
  const kind = g.rnd();
  const payment =
    kind < 0.5
      ? { type: "full" }
      : kind < 0.75
        ? { type: "partial", paidFils: Math.max(1000, Math.floor(total / 2)) }
        : { type: "credit" };
  const onCredit = payment.type !== "full";
  const intent: Record<string, unknown> = {
    amountFils: total,
    category: pick(g.rnd, CATEGORIES),
    payment,
    source: pick(g.rnd, ["cash", "account", "personal"] as const),
    ...(onCredit ? { supplierName: pick(g.rnd, NAMES) } : {}),
    effectiveOn: AMMAN_TODAY,
  };
  const outcome = await attempt(sql, g, () =>
    planExpense({
      ...ctxOf(g),
      amountFils: total,
      category: intent.category as string,
      payment: intent.payment as Record<string, unknown>,
      source: intent.source as string,
      ...(onCredit ? { supplierName: intent.supplierName as string } : {}),
      effectiveOn: AMMAN_TODAY,
    }),
  );
  if (outcome.status === "applied" && outcome.result) {
    g.correctables.push({ operationId: outcome.result.operationId, intent });
    g.cancellables.push(outcome.result.operationId);
  }
}

async function stepSaleFlow(sql: postgres.Sql, g: GenState): Promise<void> {
  // 1. Create: a random free line (description + unit price), random qty.
  const price = amount(g.rnd, 90);
  const qty = pick(g.rnd, [1000, 1500, 2000, 3000] as const);
  /* #2/#40 (المرحلة 2-ب — أمر M-25): سعر نهائي كامل كما يرسله النموذج
   * (Σ الكمية × سعر الوحدة) — بدونه يُرفض كل تسليم بـE-PRICE-REQUIRED
   * فلا يصل المولّد إلى مسارات التسليم/المرتجع/تصحيح السعر أصلاً. */
  const finalPrice = Math.round((price * qty) / 1000);
  const ctx = ctxOf(g);
  const created = await attempt(sql, g, () =>
    planSaleCreate({
      ...ctx,
      lines: [{ description: "طلب مولّد", quantityMilli: qty, unitPriceFils: price }],
      plannedDeliveryOn: AMMAN_TODAY,
      finalPriceFils: finalPrice,
      ...(g.rnd() < 0.7 ? { customerName: pick(g.rnd, NAMES) } : {}),
      tracked: g.rnd() < 0.5,
    }),
  );
  if (created.status !== "applied" || !created.result?.data) return;
  const saleId = (created.result.data as { saleId: string }).saleId;
  g.sales.push({ saleId, delivered: false, finalPriceFils: finalPrice });
  // 2. Maybe prepay (a scheduled sale, before delivery).
  if (g.rnd() < 0.4) {
    await attempt(sql, g, () =>
      planPrepayment({ ...ctxOf(g), saleId, amountFils: amount(g.rnd, 40), box: "cash" }),
    );
  }
  // 3. Deliver, sometimes with an immediate partial/full collection.
  const collection =
    g.rnd() < 0.5
      ? {
          amountFils: amount(g.rnd, Math.max(1, Math.floor(finalPrice / 1000))),
          box: pick(g.rnd, ["cash", "account"] as const),
        }
      : undefined;
  const delivered = await attempt(sql, g, () =>
    planDeliver({ ...ctxOf(g), saleId, ...(collection ? { collection } : {}) }),
  );
  if (delivered.status === "applied") {
    const sale = g.sales.find(s => s.saleId === saleId);
    if (sale) sale.delivered = true;
  }
}

async function stepCollectOrPay(sql: postgres.Sql, g: GenState, toMe: boolean): Promise<void> {
  const lines = (await linesWithOutstanding(sql, g.projectId)).filter(
    l => (toMe ? l.direction === "to_me" : l.direction === "by_me") && l.outstanding > 0,
  );
  if (lines.length === 0) return;
  const line = pick(g.rnd, lines);
  // 80%: a safe partial/full amount; 20%: a deliberate overpay (T7's shape)
  // — the overpay MUST be rejected and persist nothing.
  const overpay = g.rnd() < 0.2;
  const safe = overpay ? line.outstanding + 1000 : Math.max(1000, Math.floor(line.outstanding / 2));
  const input = {
    amountFils: Math.min(safe, overpay ? line.outstanding + 1000 : line.outstanding),
    box: pick(g.rnd, ["cash", "account"] as const),
    balanceLineId: line.id,
  };
  await attempt(sql, g, () =>
    toMe ? planCollect({ ...ctxOf(g), ...input }) : planPay({ ...ctxOf(g), ...input }),
  );
}

async function stepOwnerMoney(sql: postgres.Sql, g: GenState): Promise<void> {
  const box = pick(g.rnd, ["cash", "account"] as const);
  const named = g.rnd() < 0.5;
  if (g.rnd() < 0.5) {
    await attempt(sql, g, () =>
      planOwnerDeposit({
        ...ctxOf(g),
        amountFils: amount(g.rnd, 200),
        box,
        source: named ? { type: "borrowed", name: pick(g.rnd, NAMES) } : { type: "personal" },
      }),
    );
  } else {
    await attempt(sql, g, () =>
      planOwnerWithdrawal({
        ...ctxOf(g),
        amountFils: amount(g.rnd, 200),
        box,
        type: named ? { type: "loan_given", name: pick(g.rnd, NAMES) } : { type: "personal" },
      }),
    );
  }
}

async function stepPriorBalance(sql: postgres.Sql, g: GenState): Promise<void> {
  await attempt(sql, g, () =>
    planAddPriorBalance({
      ...ctxOf(g),
      direction: pick(g.rnd, ["to_me", "by_me"] as const),
      counterpartyName: pick(g.rnd, NAMES),
      amountFils: amount(g.rnd, 120),
    }),
  );
}

async function stepTransfer(sql: postgres.Sql, g: GenState): Promise<void> {
  await attempt(sql, g, () =>
    planTransfer({
      ...ctxOf(g),
      fromBox: "cash",
      toBox: "account",
      amountFils: amount(g.rnd, 80),
    }),
  );
}

async function stepReturnOrUndo(sql: postgres.Sql, g: GenState): Promise<void> {
  const delivered = g.sales.filter(s => s.delivered);
  if (delivered.length === 0) return;
  const sale = pick(g.rnd, delivered);
  if (g.rnd() < 0.6) {
    await attempt(sql, g, () =>
      planReturn({
        ...ctxOf(g),
        saleId: sale.saleId,
        amountFils: amount(g.rnd, 40),
        refund: g.rnd() < 0.5 ? { mode: "later" } : { mode: "now", box: "cash" },
      }),
    );
  } else {
    const undone = await attempt(sql, g, () => planUndoDelivery({ ...ctxOf(g), saleId: sale.saleId }));
    if (undone.status === "applied") sale.delivered = false;
  }
}

/* #2 (المرحلة 2-ب — أمر M-25): إعادة تسليم طلب مُتراجَع — كل تسليم يفتح
 * سطر sale_remainder خاصاً به، فالطلبات المعاد تسليمها عندها عدة سطور. */
async function stepRedeliver(sql: postgres.Sql, g: GenState): Promise<void> {
  const undelivered = g.sales.filter(s => !s.delivered);
  if (undelivered.length === 0) return;
  const sale = pick(g.rnd, undelivered);
  const collection =
    g.rnd() < 0.5
      ? {
          amountFils: amount(g.rnd, Math.max(1, Math.floor(sale.finalPriceFils / 1000))),
          box: "cash" as const,
        }
      : undefined;
  const redelivered = await attempt(sql, g, () =>
    planDeliver({ ...ctxOf(g), saleId: sale.saleId, ...(collection ? { collection } : {}) }),
  );
  if (redelivered.status === "applied") sale.delivered = true;
}

/* #40 (المرحلة 2-ب — أمر M-25/M-27): تصحيح سعر طلب مسلَّم — الرفض
 * المتوقع (سعر أقل من مجموع المرتجعات، أو رد مدفوع يُلغيه التصحيح)
 * جزء من الاختبار. */
async function stepPriceCorrection(sql: postgres.Sql, g: GenState): Promise<void> {
  const delivered = g.sales.filter(s => s.delivered);
  if (delivered.length === 0) return;
  const sale = pick(g.rnd, delivered);
  await attempt(sql, g, () =>
    planPriceCorrection({ ...ctxOf(g), saleId: sale.saleId, newPriceFils: amount(g.rnd, 120) }),
  );
}

async function stepCorrect(sql: postgres.Sql, g: GenState): Promise<void> {
  if (g.correctables.length === 0) return;
  const target = pick(g.rnd, g.correctables);
  await attempt(sql, g, () =>
    planCorrect({
      ...ctxOf(g),
      operationId: target.operationId,
      inputs: { ...target.intent, amountFils: amount(g.rnd, 400) },
    }),
  );
}

async function stepCancel(sql: postgres.Sql, g: GenState): Promise<void> {
  if (g.cancellables.length === 0) return;
  const operationId = pick(g.rnd, g.cancellables);
  await attempt(sql, g, () => planCancelOperation({ ...ctxOf(g), operationId }));
}

async function stepReconcile(sql: postgres.Sql, g: GenState): Promise<void> {
  const boxes: Array<{ box: "cash" | "account"; balance: number }> = [];
  for (const kind of ["cash", "account"] as const) {
    const rows =
      await sql`SELECT b.id FROM box b WHERE b.project_id = ${g.projectId} AND b.kind = ${kind} AND b.status = 'active'`;
    if (rows.length === 0) return;
    const sumRows = await sql`
      SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS total
      FROM ledger_posting p WHERE p.project_id = ${g.projectId} AND p.account = 'BOX' AND p.ref_id = ${rows[0]!.id}`;
    boxes.push({ box: kind, balance: Number(sumRows[0]!.total) });
  }
  const inputs: ReconcileBoxInput[] = boxes.map(b => ({
    box: b.box,
    countedFils: Math.max(0, b.balance + (g.rnd() < 0.3 ? int(g.rnd, -30_000, 30_000) : 0)),
    recordedAtStartFils: b.balance,
  }));
  await attempt(sql, g, () => planReconcile({ ...ctxOf(g), context: "routine", boxes: inputs }));
}

/** The step menu, weighted so sales/collects dominate (the deepest paths). */
async function randomStep(sql: postgres.Sql, g: GenState): Promise<void> {
  const r = g.rnd();
  if (r < 0.2) return stepSaleFlow(sql, g);
  if (r < 0.33) return stepCollectOrPay(sql, g, true);
  if (r < 0.42) return stepCollectOrPay(sql, g, false);
  if (r < 0.54) return stepExpense(sql, g);
  if (r < 0.63) return stepOwnerMoney(sql, g);
  if (r < 0.7) return stepPriorBalance(sql, g);
  if (r < 0.76) return stepTransfer(sql, g);
  if (r < 0.84) return stepReturnOrUndo(sql, g);
  /* #2/#40 (المرحلة 2-ب): إعادة التسليم وتصحيح السعر داخل الخليط —
   * ترتيب عشوائي للدفعة والتسليم والتصحيح والتحصيل والمرتجع والتراجع
   * (قبول M-27): لا رصيد سالب ولا 500. */
  if (r < 0.88) return stepRedeliver(sql, g);
  if (r < 0.92) return stepPriceCorrection(sql, g);
  if (r < 0.96) return stepCancel(sql, g);
  return stepReconcile(sql, g);
}

/* ─── INV-3 helpers: the posting-derived cache and the read-model check ─── */

function cacheFromPostings(state: LedgerCheckState) {
  const boxBalances: Record<string, number> = {};
  const lineOutstanding: Record<string, number> = {};
  const salePrepayments: Record<string, number> = {};
  for (const entry of state.entries) {
    for (const p of entry.postings) {
      if (p.refId === undefined) continue;
      if (p.account === "BOX") boxBalances[p.refId] = (boxBalances[p.refId] ?? 0) + p.deltaFils;
      if (p.account === "AR" || p.account === "AP") {
        lineOutstanding[p.refId] = (lineOutstanding[p.refId] ?? 0) + p.deltaFils;
      }
      if (p.account === "PRE") salePrepayments[p.refId] = (salePrepayments[p.refId] ?? 0) + p.deltaFils;
    }
  }
  return { boxBalances, lineOutstanding, salePrepayments };
}

/* ─── The aggregate bookkeeping (asserted by the final it) ──────────────── */

const totals = { applied: 0, rejected: 0, reversals: 0, states: 0 };

describe("M7.2 — INV-1…INV-4 on generated data (property stress)", () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: ${STEPS_PER_SEED} random §5 steps keep every invariant`, async () => {
      const sql = scopedClient(dbUrl);
      try {
        const projectId = crypto.randomUUID();
        const owner = `m72-owner-${seed}`;
        const slots: SetupBoxSlot[] = [
          { kind: "cash", opening: { openingFils: amount(mulberry32(seed), 300) } },
          { kind: "account", opening: { openingFils: amount(mulberry32(seed + 1), 200) } },
        ];
        await setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes: slots });
        const g: GenState = {
          projectId,
          owner,
          rnd: mulberry32(seed),
          step: 0,
          applied: 0,
          rejected: 0,
          sales: [],
          correctables: [],
          cancellables: [],
        };
        let previous = await ledgerState(sql, projectId);
        assertLedgerCoreInvariants(previous);
        for (let i = 0; i < STEPS_PER_SEED; i += 1) {
          await randomStep(sql, g);
          const state = await ledgerState(sql, projectId);
          // §13's closing rule, after EVERY step — applied or rejected.
          assertLedgerCoreInvariants(state);
          // INV-4: append-only — every reversal mirrors its entry to zero.
          const inv4 = checkInv4(state);
          expect(inv4).toEqual({ invariantId: "INV-4", outcome: "pass" });
          previous = state;
        }
        // ── INV-3: cache == recompute, and the read model == postings ──
        const cache = cacheFromPostings(previous);
        const withCache = { ...previous, cachedFigures: cache };
        expect(checkInv3(withCache)).toEqual({ invariantId: "INV-3", outcome: "pass" });
        const figures = await computeManageFigures(sql, projectId, AMMAN_TODAY, "since_start");
        for (const box of previous.boxes) {
          if (box.status !== "active") continue;
          const shown = figures.boxes.find(b => b.id === box.id);
          expect(shown?.balanceFils).toBe(cache.boxBalances[box.id] ?? 0);
        }
        const toMe = Object.entries(cache.lineOutstanding).filter(([id]) =>
          previous.balanceLines.some(l => l.id === id && l.direction === "to_me"),
        );
        const byMe = Object.entries(cache.lineOutstanding).filter(([id]) =>
          previous.balanceLines.some(l => l.id === id && l.direction === "by_me"),
        );
        // §8's own formulas, recomputed independently from the postings:
        // receivables = Σ max(to_me outstanding, 0); payables («ما عليك») =
        // Σ max(by_me outstanding, 0) + the prepayments held (PRE, clamped);
        // net worth = Σ BOX + Σ to_me outstanding − Σ by_me outstanding − PRE.
        const receivableFils = toMe.reduce((sum, [, v]) => sum + Math.max(v, 0), 0);
        const payableLinesFils = byMe.reduce((sum, [, v]) => sum + Math.max(v, 0), 0);
        const prepayFils = Math.max(
          Object.values(cache.salePrepayments).reduce((sum, v) => sum + v, 0),
          0,
        );
        expect(figures.receivables).toMatchObject({ fils: receivableFils });
        expect(figures.payables).toMatchObject({ fils: payableLinesFils + prepayFils });
        expect(figures.payablesPrepayments).toMatchObject({ fils: prepayFils });
        const boxTotal = Object.values(cache.boxBalances).reduce((sum, v) => sum + v, 0);
        const signedLines = toMe.reduce((s, [, v]) => s + v, 0) - byMe.reduce((s, [, v]) => s + v, 0);
        expect(figures.netWorth).toMatchObject({ fils: boxTotal + signedLines - prepayFils });
        // ── The negative controls (in-memory clones only) ──────────────
        // INV-3 bites: one corrupted cached box balance must fail.
        const firstBox = previous.boxes.find(b => b.status === "active")?.id ?? "";
        const corruptedCache = {
          ...cache,
          boxBalances: { ...cache.boxBalances, [firstBox]: (cache.boxBalances[firstBox] ?? 0) + 1 },
        };
        expect(checkInv3({ ...previous, cachedFigures: corruptedCache }).outcome).toBe("violation");
        // INV-1 bites: bump one posting on a cloned state.
        const inv1Corrupt = structuredClone(previous);
        const inv1Entry = inv1Corrupt.entries.find(e => e.postings.length > 0);
        expect(inv1Entry).toBeDefined();
        inv1Entry!.postings[0]!.deltaFils += 1;
        expect(checkInv1(inv1Corrupt).outcome).toBe("violation");
        // INV-2 bites: force a to_me line's outstanding below zero.
        const inv2Corrupt = structuredClone(previous);
        const inv2Line = inv2Corrupt.balanceLines.find(l => l.direction === "to_me");
        expect(inv2Line).toBeDefined();
        const inv2Entry = inv2Corrupt.entries.find(e => e.postings.length > 0);
        inv2Entry!.postings.push({
          account: "AR",
          deltaFils: -((cache.lineOutstanding[inv2Line!.id] ?? 0) + 1_000),
          refId: inv2Line!.id,
        });
        expect(checkInv2(inv2Corrupt).outcome).toBe("violation");
        // ── The run's bookkeeping for the aggregate assertions ─────────
        totals.applied += g.applied;
        totals.rejected += g.rejected;
        totals.states += 1;
        totals.reversals += previous.entries.filter(e => e.reversesEntryId !== undefined).length;
        expect(g.applied).toBeGreaterThan(0);
        expect(g.rejected).toBeGreaterThan(0);
      } finally {
        await sql.end();
      }
    }, 240_000);
  }

  it("the four runs together exercised both paths and real reversals", () => {
    // The one summary line the readiness evidence quotes (deterministic).
    console.info(
      `[M7.2 property stress] applied=${totals.applied} rejected=${totals.rejected} reversalEntries=${totals.reversals} runs=${totals.states}`,
    );
    expect(totals.states).toBe(SEEDS.length);
    expect(totals.applied).toBeGreaterThan(STEPS_PER_SEED);
    expect(totals.rejected).toBeGreaterThan(0);
    // INV-4 was checked against states that actually CONTAIN reversal
    // entries (corrections/cancellations/undo-delivery happened).
    expect(totals.reversals).toBeGreaterThan(0);
  });
});
