import postgres from "postgres";
import { applyManageOperation } from "../../worker/application/manage/operationHandler.ts";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
const sql = postgres("postgres://micro@127.0.0.1:55440/micro_perf", { max: 1, onnotice: () => {}, types: { bigint: { to: 20, from: [20], parse: (v: string) => Number(v), serialize: (v: number | bigint) => String(v) } } });
await sql.unsafe("set statement_timeout = 90000");
const p = await sql`select project_id from operation group by project_id order by count(*) desc limit 1`;
const large = p[0].project_id;
const line = await sql`select l.id from balance_line l join operation o on o.id = l.origin_operation_id where l.project_id = ${large} and l.direction = 'to_me' order by o.created_at desc limit 1`;
const t0 = Date.now();
try {
  const plan = planCollect({ projectId: large, createdByAccountId: "x", requestId: `repro-${Date.now()}`, today: "2027-01-02", balanceLineId: line[0].id, amountFils: 500, box: "cash" });
  const out = await applyManageOperation(sql, plan.write, { ...(plan.loadState ? { loadState: plan.loadState } : {}), ...(plan.extraWrites ? { extraWrites: plan.extraWrites } : {}), ...(plan.resultData ? { resultData: plan.resultData } : {}), ...(plan.revisionEntries ? { revisionEntries: plan.revisionEntries } : {}), ...(plan.companion ? { companion: plan.companion } : {}), ...(plan.postWriteGuard ? { postWriteGuard: plan.postWriteGuard } : {}) });
  console.log("outcome", out.outcome, "took", Date.now() - t0, "ms");
} catch (e) { console.log("ERROR", (e as Error).message, "after", Date.now() - t0, "ms"); }
await sql.end();
