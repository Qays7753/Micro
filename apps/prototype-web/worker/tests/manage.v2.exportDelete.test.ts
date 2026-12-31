/**
 * M2.12 acceptance (Manage v2 phase 2, wave J — spec §14.6, S5 export/delete
 * surface, SRV-07; the M2.1-documented forward path: the one internal
 * function allowed to delete ledger rows disables the append-only guards
 * INSIDE its single transaction and re-enables them before commit):
 * export and delete over the NEW §3 tables — export produces a v2 envelope
 * under a locked read; deletion covers every Manage table including
 * entries and postings, leaves no orphan, and never lands halfway.
 *
 * Tests-first: this file was written before the module existed and fails
 * with "Cannot find module … application/manage/exportDelete.js".
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. The module
 * functions run against the real database; the lifecycle route's MANAGE
 * branch is exercised end-to-end (signInAs + fetch). The v1 lifecycle
 * behavior is untouched (its own suites stay green).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import {
  deleteManageProject,
  exportManageProject,
  MANAGE_EXPORT_FORMAT,
  MANAGE_EXPORT_VERSION,
} from "../application/manage/exportDelete.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import { saveSavedComponent } from "../application/manage/savedComponents.js";
import { ledgerState } from "./manage.v2.helpers.ts";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planOwnerDeposit } from "../../../../src/domain/manage/operations/ownerMoney.js";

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

/** A project with real data across the table families. */
async function populatedProject() {
  const projectId = crypto.randomUUID();
  const owner = `m212-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [
        { kind: "cash", opening: { openingFils: 500_000 } },
        { kind: "account", opening: { openingFils: 0 } },
      ],
    }),
  );
  await withSql(async sql => {
    await runPlan(sql, () =>
      planExpense({
        projectId,
        createdByAccountId: owner,
        requestId: `req-${suffix()}`,
        today: AMMAN_TODAY,
        amountFils: 120_000,
        category: "materials_packaging",
        payment: { type: "partial", paidFils: 50_000 },
        source: "cash",
        supplierName: "مكتب الأدوات",
      }),
    );
    await runPlan(sql, () =>
      planOwnerDeposit({
        projectId,
        createdByAccountId: owner,
        requestId: `req-${suffix()}`,
        today: AMMAN_TODAY,
        amountFils: 30_000,
        box: "account",
        source: { type: "borrowed", name: "أخي" },
      }),
    );
    await runPlan(sql, () =>
      planPay({
        projectId,
        createdByAccountId: owner,
        requestId: `req-${suffix()}`,
        today: AMMAN_TODAY,
        amountFils: 20_000,
        box: "cash",
        counterpartyName: "مكتب الأدوات",
      }),
    );
  });
  return { projectId, owner };
}

/** Every §3 Manage table's row count for the project (the orphan check) —
 * M-30: جدولا مواعيد الدفع دخلا الفحص: لا يتيم بعد المسح. */
const MANAGE_TABLES = [
  "project",
  "box",
  "product",
  "product_component",
  "sale",
  "sale_line",
  "balance_line",
  "operation",
  "ledger_entry",
  "ledger_posting",
  "absence_event",
  "reconciliation",
  "reconciliation_box",
  "manage_v2_idempotency",
  "payment_schedule",
  "payment_occurrence",
  /* أمر «المكونات المحفوظة» (31/12/2026): الجدول الجديد داخل فحص
   * العائلات — المسح والحذف يفرغانه مع بقية الجداول. */
  "saved_component",
] as const;

async function manageRowCounts(sql: postgres.Sql, projectId: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of MANAGE_TABLES) {
    if (table === "project") {
      const rows = await sql`SELECT count(*)::int AS n FROM project WHERE id = ${projectId}`;
      counts.project = Number(rows[0]!.n);
      continue;
    }
    const rows = await sql`SELECT count(*)::int AS n FROM ${sql(table)} WHERE project_id = ${projectId}`;
    counts[table] = Number(rows[0]!.n);
  }
  return counts;
}

/** A real ledger_entry id of the project — the guard proof needs a row the
 * DELETE actually MATCHES (M2.1's verified trigger semantics: it is a ROW
 * trigger, so a zero-row DELETE fires nothing and succeeds). */
async function anyEntryId(sql: postgres.Sql, projectId: string): Promise<string> {
  const rows = await sql`SELECT id FROM ledger_entry WHERE project_id = ${projectId} LIMIT 1`;
  if (rows.length === 0) {
    throw new Error("no ledger_entry row to prove the append-only guard with");
  }
  return String(rows[0]!.id);
}

/** True when a manual ledger DELETE on a REAL row is rejected at the
 * database level (the append-only guard is armed). */
async function manualLedgerDeleteRejected(sql: postgres.Sql, entryId: string): Promise<boolean> {
  try {
    await sql`DELETE FROM ledger_entry WHERE id = ${entryId}`;
    return false;
  } catch {
    return true;
  }
}

/* ── 1. The v2 export envelope ─────────────────────────────────────────── */

describe("M2.12 — the v2 export envelope", () => {
  it("carries every table's rows with format/version and a data-only stable digest", async () => {
    const { projectId } = await populatedProject();
    const first = await withSql(sql => exportManageProject(sql, projectId));
    expect(first.envelope.format).toBe(MANAGE_EXPORT_FORMAT);
    expect(first.envelope.version).toBe(MANAGE_EXPORT_VERSION);
    // The data families: boxes, a supplier line, operations, entries and
    // postings — all present with their rows.
    expect(first.envelope.boxes).toHaveLength(2);
    expect(first.envelope.balanceLines.length).toBeGreaterThanOrEqual(1);
    expect(first.envelope.operations.length).toBeGreaterThanOrEqual(4);
    expect(first.envelope.entries.length).toBeGreaterThanOrEqual(4);
    expect(first.envelope.postings.length).toBeGreaterThanOrEqual(8);
    expect(first.envelope.project.id).toBe(projectId);
    // The digest covers the DATA (not the export timestamp): a second
    // export of the same state produces the very same digest.
    const second = await withSql(sql => exportManageProject(sql, projectId));
    expect(second.digest).toBe(first.digest);
    // An unknown project does not export.
    await expect(withSql(sql => exportManageProject(sql, crypto.randomUUID()))).rejects.toThrow(/not_found/);
  });
});

/* ── 2. The deletion: every table, no orphan, guards intact ───────────── */

describe("M2.12 — the deletion", () => {
  it("deletes every Manage table's rows and leaves the append-only guards armed", async () => {
    const { projectId } = await populatedProject();
    const before = await withSql(sql => manageRowCounts(sql, projectId));
    expect(before.project).toBe(1);
    expect(before.ledger_posting).toBeGreaterThan(0);

    const result = await withSql(sql => deleteManageProject(sql, projectId));
    expect(result.deleted.ledger_posting).toBe(before.ledger_posting);
    expect(result.deleted.ledger_entry).toBe(before.ledger_entry);
    expect(result.deleted.project).toBe(1);

    const after = await withSql(sql => manageRowCounts(sql, projectId));
    expect(after).toEqual(Object.fromEntries(MANAGE_TABLES.map(t => [t, 0])));
    // The append-only guards are re-armed: a manual ledger DELETE on a REAL
    // row of a FRESH project is still rejected at the database level after
    // the deletion path ran (a zero-row DELETE proves nothing — the guard
    // is a ROW trigger, so the delete must match a live row).
    const fresh = await populatedProject();
    const freshEntryId = await withSql(sql => anyEntryId(sql, fresh.projectId));
    const guardArmed = await withSql(sql => manualLedgerDeleteRejected(sql, freshEntryId));
    expect(guardArmed).toBe(true);
    // Deleting again: the documented error (the project is gone).
    await expect(withSql(sql => deleteManageProject(sql, projectId))).rejects.toThrow(
      /project_already_deleted/,
    );
  });

  it("never lands halfway: an injected failure after the first table rolls back everything", async () => {
    const { projectId } = await populatedProject();
    const before = await withSql(sql => manageRowCounts(sql, projectId));
    await expect(
      withSql(sql => deleteManageProject(sql, projectId, { injectFailureAfterFirstTable: true })),
    ).rejects.toThrow(/injected failure/);
    const after = await withSql(sql => manageRowCounts(sql, projectId));
    expect(after).toEqual(before);
    // The guards are armed after the rollback too (the DDL rolled back) —
    // proven on a REAL row of the restored project.
    const entryId = await withSql(sql => anyEntryId(sql, projectId));
    const guard = await withSql(sql => manualLedgerDeleteRejected(sql, entryId));
    expect(guard).toBe(true);
  });

  it("export-first is enforced INSIDE the deletion lock: a stale digest refuses and deletes nothing", async () => {
    const { projectId, owner } = await populatedProject();
    const before = await withSql(sql => manageRowCounts(sql, projectId));
    const stale = await withSql(sql => exportManageProject(sql, projectId));
    // A write lands after that export: the state the owner confirmed is
    // no longer the live state.
    await withSql(sql =>
      runPlan(sql, () =>
        planExpense({
          projectId,
          createdByAccountId: owner,
          requestId: `req-${suffix()}`,
          today: AMMAN_TODAY,
          amountFils: 10_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      ),
    );
    await expect(
      withSql(sql => deleteManageProject(sql, projectId, { expectedDigest: stale.digest })),
    ).rejects.toThrow(/export_digest_mismatch/);
    const after = await withSql(sql => manageRowCounts(sql, projectId));
    expect(after.project).toBe(1);
    expect(after.ledger_entry).toBe(before.ledger_entry + 1);
    // §13: the live state after the refusal ends with the core assertions.
    const core = assertLedgerCoreInvariants(await withSql(sql => ledgerState(sql, projectId)));
    expect(core.inv1.outcome).not.toBe("violation");
    expect(core.inv2.outcome).toBe("pass");
    // The digest of a CURRENT export deletes: the check is the
    // export-first rule, not a refusal to ever delete.
    const fresh = await withSql(sql => exportManageProject(sql, projectId));
    const result = await withSql(sql =>
      deleteManageProject(sql, projectId, { expectedDigest: fresh.digest }),
    );
    expect(result.deleted.project).toBe(1);
    const zeroed = await withSql(sql => manageRowCounts(sql, projectId));
    expect(Object.values(zeroed).every(n => n === 0)).toBe(true);
  });

  it("two concurrent deletes: exactly one wins, the other gets the documented error", async () => {
    const { projectId } = await populatedProject();
    const results = await Promise.allSettled([
      withSql(sql => deleteManageProject(sql, projectId)),
      withSql(sql => deleteManageProject(sql, projectId)),
    ]);
    const winners = results.filter(r => r.status === "fulfilled");
    const losers = results.filter(r => r.status === "rejected");
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect((losers[0] as PromiseRejectedResult).reason.message).toMatch(/project_already_deleted/);
    const counts = await withSql(sql => manageRowCounts(sql, projectId));
    expect(Object.values(counts).every(n => n === 0)).toBe(true);
  });
});

/* ── 3. The lifecycle route's MANAGE branch (end-to-end) ──────────────── */

/** دور بصلاحيات الإنتاج نفسها: قراءة وكتابة فقط، ولا يملك أي جدول. قاعدة
 * الاختبار تعمل بدور المالك، فلا تكشف وحدها ما يحتاج ملكية الجدول. */
async function withAppRole<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const role = `app_role_${suffix()}`;
  const admin = scopedClient(dbUrl);
  await admin.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD '${role}'`);
  await admin.unsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`);
  const url = new URL(dbUrl);
  url.username = role;
  url.password = role;
  const sql = scopedClient(url.toString());
  try {
    return await run(sql);
  } finally {
    await sql.end();
    await admin.unsafe(`DROP OWNED BY ${role}`);
    await admin.unsafe(`DROP ROLE ${role}`);
    await admin.end();
  }
}

describe("الترحيل 0061 — المسح بدور لا يملك الجداول (صلاحيات الإنتاج)", () => {
  it("المسح والحذف ينجحان، ولا يمسّان مشروعاً آخر", async () => {
    const wiped = await populatedProject();
    const other = await populatedProject();
    const otherBefore = await withSql(sql => manageRowCounts(sql, other.projectId));
    await withAppRole(async sql => {
      const wipe = await deleteManageProject(sql, wiped.projectId, { keepProjectRow: true });
      expect(wipe.deleted.ledger_entry).toBeGreaterThan(0);
      expect(wipe.deleted.ledger_posting).toBeGreaterThan(0);
      expect((await manageRowCounts(sql, wiped.projectId)).project).toBe(1);
      const removed = await deleteManageProject(sql, wiped.projectId);
      expect(removed.deleted.project).toBe(1);
    });
    const after = await withSql(sql => manageRowCounts(sql, wiped.projectId));
    expect(after).toEqual(Object.fromEntries(MANAGE_TABLES.map(t => [t, 0])));
    expect(await withSql(sql => manageRowCounts(sql, other.projectId))).toEqual(otherBefore);
  });

  it("الحذف والتعديل المباشران مرفوضان، حتى لو ضبط الدور متغير المسح بنفسه", async () => {
    const { projectId } = await populatedProject();
    const entryId = await withSql(sql => anyEntryId(sql, projectId));
    const attempt = (sql: postgres.Sql, statement: string) =>
      sql.begin(async tx => {
        await tx`SELECT set_config('micro.ledger_purge', ${projectId}, true)`;
        await tx.unsafe(statement, [entryId]);
      });
    await withAppRole(async sql => {
      for (const statement of [
        "DELETE FROM ledger_entry WHERE id = $1",
        "DELETE FROM ledger_posting WHERE entry_id = $1",
        "UPDATE ledger_entry SET created_at = created_at WHERE id = $1",
        "UPDATE ledger_posting SET delta_minor = delta_minor WHERE entry_id = $1",
      ]) {
        await expect(attempt(sql, statement)).rejects.toThrow(/append-only/);
      }
    });
    // المالك بلا الدالة مرفوض كذلك.
    expect(await withSql(sql => manualLedgerDeleteRejected(sql, entryId))).toBe(true);
  });
});

describe("M2.12 — the lifecycle route's manage branch", () => {
  it("exports and deletes a Manage project end-to-end; export-first is enforced; R-24 and 401", async () => {
    const sub = `m212-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `route-${suffix()}`,
      projectName: "مشروع الحذف",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    // The export (GET) returns the v2 envelope.
    const exportResponse = await worker.fetch(`/api/account/projects/${projectId}/export`, {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportResponse.status).toBe(200);
    const envelope = (await exportResponse.json()) as {
      format: string;
      version: number;
      digest: string;
      data: { boxes: unknown[] };
    };
    expect(envelope.format).toBe("micro-manage-export");
    /* M-30: النسخة من الثابت نفسه (3 بعد دخول جدولي مواعيد الدفع) —
     * التثبيت الحرفي على 2 كان يثبّت النسخة القديمة بلا مواعيد. */
    expect(envelope.version).toBe(MANAGE_EXPORT_VERSION);
    expect(envelope.data.boxes).toHaveLength(1);

    // Deletion without the digest of a current export is refused.
    const noDigest = await apiPost(
      worker,
      session.cookieHeader,
      `/api/account/projects/${projectId}/delete`,
      {
        confirm: "حذف",
      },
    );
    expect(noDigest.status).toBe(409);
    expect(
      ((await noDigest.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
    ).toBe("export_required");

    // A wrong confirmation token is refused.
    const wrongConfirm = await apiPost(
      worker,
      session.cookieHeader,
      `/api/account/projects/${projectId}/delete`,
      {
        confirm: "حذف ",
        exportDigest: envelope.digest,
      },
    );
    expect(wrongConfirm.status).toBe(400);

    // R-24: another account gets 404 on the manage branch; anonymous 401.
    const otherSub = `m212-other-${suffix()}`;
    const other = await signInAs(worker, { sub: otherSub, email: `${otherSub}@example.com` });
    const foreignExport = await worker.fetch(`/api/account/projects/${projectId}/export`, {
      headers: { cookie: other.cookieHeader },
    });
    expect(foreignExport.status).toBe(404);
    const anonymous = await worker.fetch(`/api/account/projects/${projectId}/export`);
    expect(anonymous.status).toBe(401);

    // The real deletion: confirm + the current export's digest.
    const deleteResponse = await apiPost(
      worker,
      session.cookieHeader,
      `/api/account/projects/${projectId}/delete`,
      {
        confirm: "حذف",
        exportDigest: envelope.digest,
      },
    );
    expect(deleteResponse.status).toBe(200);
    const deleted = (await deleteResponse.json()) as { ok: boolean; deleted: { project: number } };
    expect(deleted.ok).toBe(true);
    expect(deleted.deleted.project).toBe(1);

    await withSql(async sql => {
      const counts = await manageRowCounts(sql, projectId);
      expect(Object.values(counts).every(n => n === 0)).toBe(true);
    });

    // The v1 lifecycle is untouched: a workspace id still answers the v1
    // path (404 for an unknown id — same honest code as before).
    const v1path = await worker.fetch(`/api/account/projects/${crypto.randomUUID()}/export`, {
      headers: { cookie: session.cookieHeader },
    });
    expect(v1path.status).toBe(404);
  });
});

/* ── أمر «المكونات المحفوظة» (31/12/2026) — المسح والحذف ─────────── */

describe("المسح والحذف — المكونات المحفوظة (أمر المكونات المحفوظة 31/12/2026)", () => {
  it("«امسح بيانات المشروع» وحذف الحساب يحذفان المكونات المحفوظة بترتيب لا يكسر المفاتيح", async () => {
    const { projectId } = await populatedProject();
    const componentId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      await sql`INSERT INTO product (id, project_id, name, unit_price_minor, archived, created_at, updated_at)
                 VALUES (${productId}, ${projectId}, ${"قالب"}, ${9_000}, ${false}, now(), now())`;
      await sql`INSERT INTO product_component (id, project_id, product_id, name, cost_minor, position,
                                               saved_component_id, quantity_milli, unit_cost_minor)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${productId}, ${"علبة"}, ${750}, ${1},
                         ${componentId}, ${3000}, ${250})`;
    });

    /* المسح (keepProjectRow): كل جداول بيانات المشروع تُفرَّغ — المشروع واسمه يبقيان. */
    const wiped = await withSql(async sql => {
      const digest = (await exportManageProject(sql, projectId)).digest;
      return deleteManageProject(sql, projectId, {
        keepProjectRow: true,
        requireDigest: true,
        expectedDigest: digest,
      });
    });
    expect(wiped.deleted.saved_component).toBe(1);
    expect(wiped.deleted.product_component).toBeGreaterThan(0);
    const afterWipe = await withSql(sql => manageRowCounts(sql, projectId));
    expect(afterWipe.saved_component).toBe(0);
    expect(afterWipe.product).toBe(0);
    /* المشروع نفسه باقٍ (س1: المسح لا يحذف الصف). */
    const projectRow = await withSql(sql => sql`SELECT id FROM project WHERE id = ${projectId}`);
    expect(projectRow).toHaveLength(1);

    /* إعادة زرع ثم الحذف الكامل (حذف الحساب): الجدول يُحذف معه بترتيب
     * المفاتيح (صفوف الربط قبله). */
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: crypto.randomUUID(),
        name: "علبة",
        costFils: 250,
      });
    });
    const deleted = await withSql(async sql => {
      const digest = (await exportManageProject(sql, projectId)).digest;
      return deleteManageProject(sql, projectId, { requireDigest: true, expectedDigest: digest });
    });
    expect(deleted.deleted.saved_component).toBe(1);
    expect(deleted.deleted.project).toBe(1);
    const afterDelete = (await withSql(
      sql => sql`SELECT count(*)::int AS n FROM saved_component`,
    )) as unknown as Array<{ n: number }>;
    expect(Number(afterDelete[0]!.n)).toBe(0);
  });
});
