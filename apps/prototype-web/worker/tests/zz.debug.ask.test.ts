import { appendFileSync } from "node:fs";
import { afterAll, beforeAll, it } from "vitest";
import type postgres from "postgres";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, ledgerState, scopedClient } from "./manage.v2.helpers.ts";
import { checkInv1 } from "../../../../src/domain/manage/invariants/index.js";
import { ASK_TODAY, seedAskProject } from "./ask.figures.seed.js";
import { computeManageFiguresInRange, loadSnapshot } from "../application/manage/readModel.js";
import { loadAskData } from "../application/ask/figures/askData.js";
import { newAskCall } from "../application/ask/figures/askCall.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});
afterAll(async () => {
  await worker.close();
});

it("dumps", async () => {
  const sql = scopedClient(dbUrl);
  try {
    const seed = await seedAskProject(sql);
    const snap = await loadSnapshot(sql, seed.projectId, ASK_TODAY);
    const fw = await computeManageFiguresInRange(sql, seed.projectId, ASK_TODAY, { kind: "since_start", from: "0001-01-01", to: ASK_TODAY });
    const totals = new Map<string, {t: number; n: number}>();
    void snap;
    for (const p of snap.postings) { if (!p.is_active || p.entry_type === "Q20") continue; const e = totals.get(p.account) ?? {t: 0, n: 0}; e.t += Number(p.delta_minor); e.n += 1; totals.set(p.account, e); }
    const lines = await sql`SELECT kind, direction, counterparty_name, sale_id::text AS sale_id, due_on::text AS due_on
      FROM balance_line WHERE project_id = ${seed.projectId}`;
    const prePostings = await sql`SELECT p.account, p.delta_minor, e.entry_type, p.category, p.rev_kind FROM ledger_posting p
      JOIN ledger_entry e ON e.id = p.entry_id JOIN operation o ON o.id = e.operation_id
      WHERE p.project_id = ${seed.projectId} AND o.kind = 'OP-PREPAYMENT' ORDER BY e.entry_type`;
    const s = await loadSnapshot(sql, seed.projectId, ASK_TODAY);
    const d = await loadAskData(sql, seed.projectId, ASK_TODAY);
    const nos = await sql`SELECT id::text AS id, order_no FROM sale WHERE project_id = ${seed.projectId} ORDER BY order_no`;
    appendFileSync(
      "/tmp/ask-debug.log",
      JSON.stringify(
        {
          totals,
          lines,
          prePostings,
          nos: nos.map(n => `${String(n.id).slice(0, 8)}:${n.order_no}`),
          saleIds: Object.fromEntries(Object.entries(seed.saleIds).map(([k, v]) => [k, String(v).slice(0, 8)])),
          products: Object.fromEntries(Object.entries(seed.products).map(([k, v]) => [k, String(v).slice(0, 8)])),
          netWorthSources: fw.netWorthSources,
          netWorth: fw.netWorth,
          periodComparison: fw.periodComparison?.netProfit,
          inv1: checkInv1(await ledgerState(sql, seed.projectId)),
          totalsArr: [...totals.entries()],
          salePaid: fw.salesList.map(r => `${r.id.slice(0,8)} ${r.status} ${r.orderNo} price=${r.finalPriceFils} full=${r.fullAmountFils} net=${r.netSaleRevenueFils} paid=${r.paid.paidFils} plan=${r.plannedDeliveryOn} del=${r.deliveredOn}`),
          paymentRows: newAskCall(d).paymentDates.rows.map(r => `${r.dueOn} ${r.name} ${r.amountFils}`),
          schedules: d.paymentDates.schedules.map(x => `${x.name} ${x.repeat} ${x.stopped_on}`),
          projectCreatedOn: d.projectCreatedOn,
          firstDate: s.firstDate,
          productRows: d.products.map(p => `${p.name} ${p.createdOn}`),
        },
        null,
        1,
      ) + "\n",
    );
  } finally {
    await sql.end();
  }
});
