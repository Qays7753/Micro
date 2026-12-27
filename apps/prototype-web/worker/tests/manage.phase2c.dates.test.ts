/**
 * M-29 (المرحلة 2-ج — أمر المالك 26/12/2026): تواريخ غير موجودة تُقبل أو
 * تعطي 500 — `2026-02-31` كان يمر على شكل النص فقط و`2026-13-45` يصل 500
 * في العمق. الإصلاح: `requireDate` يستعمل `isValidLocalDate` (رمز الرفض
 * E-AMOUNT كما هو) فيُرفض التاريخان بـ4xx من أول الحاجز وبلا أي قيد
 * مكتوب، و29/2 في سنة كبيسة ماضية يُقبل.
 *
 * Posture: العامل الحقيقي (Miniflare) فوق PostgreSQL المعزول — عبر
 * المسار الحي /api/manage-v2/collect (تحصيل سابق بسيط بلا حالة مسبقة).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import type postgres from "postgres";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function entryCount(projectId: string): Promise<number> {
  const sql = scopedClient(dbUrl);
  try {
    const rows = (await sql`
      SELECT COUNT(*)::int AS count FROM ledger_entry WHERE project_id = ${projectId}`) as Array<{
      count: number;
    }>;
    return rows[0]?.count ?? 0;
  } finally {
    await sql.end();
  }
}

describe("M-29 (المرحلة 2-ج) — التاريخ غير الموجود يُرفض 4xx بلا أي قيد", () => {
  it("2026-02-31 و2026-13-45 يُرفضان E-AMOUNT و29/2 الكبيسة الماضية يُقبل", async () => {
    const sub = `m29-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `m29-${suffix()}`,
      projectName: "مشروع التواريخ",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;
    const before = await entryCount(projectId);

    /* 31 فبراير: شكله سليم واليوم غير موجود — كان يُقبل. */
    const february31 = await apiPost(worker, session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m29a-${suffix()}`,
      projectId,
      amountFils: 10_000,
      box: "cash",
      counterpartyName: "سامي",
      priorBalance: true,
      effectiveOn: "2026-02-31",
    });
    expect(february31.status).toBe(400);
    expect(await february31.json()).toMatchObject({ error: { code: "e-amount" } });

    /* الشهر 13 واليوم 45: كان يصل 500 في العمق. */
    const garbage = await apiPost(worker, session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m29b-${suffix()}`,
      projectId,
      amountFils: 10_000,
      box: "cash",
      counterpartyName: "سامي",
      priorBalance: true,
      effectiveOn: "2026-13-45",
    });
    expect(garbage.status).toBe(400);
    expect(await garbage.json()).toMatchObject({ error: { code: "e-amount" } });

    /* لا قيد كُتب لأي محاولة مرفوضة. */
    expect(await entryCount(projectId)).toBe(before);

    /* 29 فبراير في سنة كبيسة ماضية (2024) يُقبل — لا رفض زائداً. */
    const leap = await apiPost(worker, session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m29c-${suffix()}`,
      projectId,
      amountFils: 10_000,
      box: "cash",
      counterpartyName: "سامي",
      priorBalance: true,
      effectiveOn: "2024-02-29",
    });
    expect(leap.status).toBe(200);
    expect(await leap.json()).toMatchObject({
      outcome: "applied",
      result: { kind: "OP-COLLECT", amountFils: 10_000 },
    });
    expect(await entryCount(projectId)).toBeGreaterThan(before);
  });
});
