/**
 * #6 (المرحلة 2-ج — أمر المالك 26/12/2026): تعديل تحصيل/سداد «مستحق
 * سابق» كان يُرفض — عكس الأصل يصفّر السطر المنشأ معه (Q2/Q6 ثم Q3/Q7)
 * والتصحيح كان يحاول التحصيل على السطر نفسه. الإصلاح: الأصل
 * priorBalance (من payload — وpayload.inputs لأسطر التصحيح القديمة)
 * لا يُحقن سطره؛ يمرّ الاسم والعلم فينشأ سطر جديد. وإن كانت على السطر
 * القديم حركات ثانية ← E-CORRECTION-BREAKS-BALANCES بقائمتها ولا
 * يتغير شيء (INV-2 كما هو).
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. Money is
 * integer fils. Every acceptance path ends with assertLedgerCoreInvariants.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileSqlUrl, ledgerState, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { resultOf } from "./manage.v2.helpers.ts";
import { planCorrect, type CorrectInput } from "../../../../src/domain/manage/operations/correct.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";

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

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function newProject(openingFils = 100_000) {
  const projectId = crypto.randomUUID();
  const owner = `p6-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [{ kind: "cash", opening: { openingFils } }],
    }),
  );
  return { projectId, owner };
}

function correctPlan(
  ctx: { projectId: string; owner: string },
  requestId: string,
  operationId: string,
  inputs: Record<string, unknown>,
) {
  return planCorrect({
    projectId: ctx.projectId,
    createdByAccountId: ctx.owner,
    requestId,
    today: AMMAN_TODAY,
    operationId,
    inputs,
  } as CorrectInput);
}

describe("#6 (المرحلة 2-ج) — تعديل تحصيل «مستحق سابق»", () => {
  it("ينجح والرصيد يطابق المبلغ الجديد، والتعديل مرتين متتاليتين ينجح في المرتين", async () => {
    const ctx = await newProject(100_000);
    /* تحصيل مستحق سابق 20 لسامي — سطر جديد يفتح ويُحصَّل فوراً. */
    const original = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planCollect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            amountFils: 20_000,
            box: "cash",
            counterpartyName: "سامي",
            priorBalance: true,
          }),
        ),
      ),
      "applied",
    );

    /* التعديل الأول: 20 ← 15 (كان يُرفض: التصحيح يحاول التحصيل على السطر
     * المصفَّر). */
    const first = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          correctPlan(ctx, `c1-${suffix()}`, original.operationId, { amountFils: 15_000, box: "cash" }),
        ),
      ),
      "applied",
    );
    expect(first.kind).toBe("OP-COLLECT");
    expect(first.amountFils).toBe(15_000);

    /* التعديل الثاني على نتيجة الأول: 15 ← 12. */
    const second = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          correctPlan(ctx, `c2-${suffix()}`, first.operationId, { amountFils: 12_000, box: "cash" }),
        ),
      ),
      "applied",
    );
    expect(second.amountFils).toBe(12_000);

    await withSql(async sql => {
      /* الرصيد يطابق المبلغ الجديد: 100 + 12 (لا 20 ولا 15). */
      const box = (await sql`SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS total
        FROM ledger_posting p JOIN ledger_entry e ON e.id = p.entry_id
        WHERE p.project_id = ${ctx.projectId} AND p.account = 'BOX'`) as Array<{ total: string }>;
      expect(Number(box[0]!.total)).toBe(112_000);
      /* كل أسطر المستحق السابق الثلاثة مصفَّرة (سطر لكل نسخة). */
      const lines = (await sql`SELECT l.id, COALESCE(SUM(p.delta_minor), 0)::bigint AS outstanding
        FROM balance_line l
        LEFT JOIN ledger_posting p ON p.project_id = l.project_id AND p.account = 'AR' AND p.ref_id = l.id
        WHERE l.project_id = ${ctx.projectId} AND l.kind = 'prior_receivable'
        GROUP BY l.id`) as Array<{ id: string; outstanding: string }>;
      expect(lines.length).toBe(3);
      for (const line of lines) {
        expect(Number(line.outstanding)).toBe(0);
      }
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("مثله السداد «التزام سابق»", async () => {
    const ctx = await newProject(100_000);
    const original = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          planPay({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: `req-${suffix()}`,
            today: AMMAN_TODAY,
            amountFils: 20_000,
            box: "cash",
            counterpartyName: "محل الأدوات",
            priorBalance: true,
          }),
        ),
      ),
      "applied",
    );
    const corrected = resultOf(
      await withSql(sql =>
        runPlan(sql, () =>
          correctPlan(ctx, `c1-${suffix()}`, original.operationId, { amountFils: 15_000, box: "cash" }),
        ),
      ),
      "applied",
    );
    expect(corrected.kind).toBe("OP-PAY");
    expect(corrected.amountFils).toBe(15_000);
    await withSql(async sql => {
      /* 100 − 15 (لا 20): الرصيد يطابق المبلغ الجديد. */
      const box = (await sql`SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS total
        FROM ledger_posting p JOIN ledger_entry e ON e.id = p.entry_id
        WHERE p.project_id = ${ctx.projectId} AND p.account = 'BOX'`) as Array<{ total: string }>;
      expect(Number(box[0]!.total)).toBe(85_000);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("حركات ثانية على السطر القديم ← رفض E-CORRECTION-BREAKS-BALANCES بقائمتها ولا يتغير شيء", async () => {
    const ctx = await newProject(100_000);
    /* بذر مباشر: سطر مستحق سابق عليه الأصل (شكل حمولة تصحيح قديم:
     * { operationId, inputs }) وحركة ثانية تستهلكه. */
    const lineId = crypto.randomUUID();
    const originalOp = crypto.randomUUID();
    const otherOp = crypto.randomUUID();
    const createdAt = "2026-11-20T12:00:00.000Z";
    await withSql(async sql => {
      const cashBox = String(
        (await sql`SELECT id FROM box WHERE project_id = ${ctx.projectId} AND kind = 'cash' LIMIT 1`)[0]!.id,
      );
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, balance_line_id,
                                       counterparty_name, amount_minor, payload, created_by_account_id, created_at)
                VALUES (${originalOp}, ${ctx.projectId}, ${"OP-COLLECT"}, ${"2026-11-20"}, ${"active"}, ${lineId},
                        ${"سامي"}, ${20_000},
                        ${JSON.stringify({ operationId: originalOp, inputs: { priorBalance: true, counterpartyName: "سامي", amountFils: 20_000, box: "cash" } })},
                        ${"seed"}, ${createdAt})`;
      await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                          origin_operation_id)
                VALUES (${lineId}, ${ctx.projectId}, ${"to_me"}, ${"prior_receivable"}, ${"سامي"},
                        ${"2026-11-20"}, ${originalOp})`;
      const e1 = crypto.randomUUID();
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${e1}, ${ctx.projectId}, ${originalOp}, ${"Q2"}, ${"2026-11-20"}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${e1}, ${"AR"}, ${lineId}, ${20_000}),
                       (${crypto.randomUUID()}, ${ctx.projectId}, ${e1}, ${"OPEN"}, ${null}, ${20_000})`;
      const e2 = crypto.randomUUID();
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${e2}, ${ctx.projectId}, ${originalOp}, ${"Q6"}, ${"2026-11-20"}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${e2}, ${"AR"}, ${lineId}, ${-10_000}),
                       (${crypto.randomUUID()}, ${ctx.projectId}, ${e2}, ${"BOX"}, ${cashBox}, ${10_000})`;
      /* حركة ثانية على السطر نفسه: تحصيل 6. */
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, balance_line_id,
                                       counterparty_name, amount_minor, payload, created_by_account_id, created_at)
                VALUES (${otherOp}, ${ctx.projectId}, ${"OP-COLLECT"}, ${"2026-11-21"}, ${"active"}, ${lineId},
                        ${"سامي"}, ${6_000}, ${"{}"}, ${"seed"}, ${createdAt})`;
      const e3 = crypto.randomUUID();
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${e3}, ${ctx.projectId}, ${otherOp}, ${"Q6"}, ${"2026-11-21"}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, delta_minor)
                VALUES (${crypto.randomUUID()}, ${ctx.projectId}, ${e3}, ${"AR"}, ${lineId}, ${-6_000}),
                       (${crypto.randomUUID()}, ${ctx.projectId}, ${e3}, ${"BOX"}, ${cashBox}, ${6_000})`;
    });

    let caught: unknown;
    try {
      await withSql(sql =>
        runPlan(sql, () =>
          correctPlan(ctx, `c1-${suffix()}`, originalOp, { amountFils: 25_000, box: "cash" }),
        ),
      );
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).toMatch(/E-CORRECTION-BREAKS-BALANCES/);
    /* القائمة تحمل الحركة المعتمِدة الثانية. */
    const details = (caught as { details?: { operations?: Array<{ operationId: string; kind: string }> } })
      .details;
    expect(Array.isArray(details?.operations)).toBe(true);
    expect(details!.operations!.map(op => op.operationId)).toContain(otherOp);
    /* لا يتغير شيء: لا عكس ولا سطر جديد. */
    await withSql(async sql => {
      const q20 = (await sql`SELECT count(*)::int AS n FROM ledger_entry
        WHERE project_id = ${ctx.projectId} AND entry_type = 'Q20'`) as Array<{ n: number }>;
      expect(Number(q20[0]!.n)).toBe(0);
      const lines = (await sql`SELECT count(*)::int AS n FROM balance_line
        WHERE project_id = ${ctx.projectId}`) as Array<{ n: number }>;
      expect(Number(lines[0]!.n)).toBe(1);
      assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });
});
