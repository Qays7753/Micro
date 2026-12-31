/**
 * M5.8 acceptance (Manage v2 phase 5 — spec §3.5/§8, UX P-60…P-68): the
 * operation forms' SERVER reads and the sale-draft edit surface — the form
 * figures come from the server (zero client math), so this file pins:
 *
 *  - POST /api/manage-v2/sale-draft (a READ with a body, the reconcile-diff
 *    posture): the suggested final price (Σ round_half_up(qty × price) of
 *    the priced lines — §3.5's auto-fill), the per-line resolved unit cost
 *    (the same M3.1 snapshot builders OP-SALE-CREATE uses), and §8's
 *    expected profit of the effective final price (the user's override when
 *    edited, else the suggested one) minus the draft's delivery cost.
 *  - GET /api/manage-v2/line-suggestions?q= (P-61): the ACTIVE products
 *    matching (most-used first — the empty query lists them all in usage
 *    order), the previous free-text descriptions matching, and whether the
 *    typed text exactly matches one of them (the «وصف نصي» row's rule).
 *  - POST /api/manage-v2/collect-context (P-63): the per-name totals of the
 *    open lines in one direction («بقي {amount}» — a SERVER sum) and the
 *    locked line resolved by line id.
 *  - figures additions: lastBoxKind (C-02/C-03's «آخر صندوق استُخدم»
 *    default) and balanceLines[].saleId (P-63's sale lock).
 *  - saleDetails additions: the per-line unit cost + components snapshot
 *    (P-62 edit) and the full-prepayment figure (P-68's «المبلغ كاملاً» =
 *    final − prepayments when > 0).
 *  - /api/manage-v2/sale-fields' draft fields (P-60 edit mode): lines
 *    replace, planned date and final price — direct row updates (R-17) with
 *    E-LINES-LOCKED once delivered or cancelled.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL; every setup
 * goes through the real routes (the project binds to the signed-in
 * identity). Money is integer fils; quantities are milli-units.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";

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

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** A signed-in owner with a fresh two-box project (through the real setup). */
async function newProject() {
  const sub = `m58-owner-${suffix()}`;
  const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
  const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
    requestId: `m58-setup-${suffix()}`,
    projectName: "مشروع النماذج",
    boxes: [
      { kind: "cash", opening: { openingFils: 500_000 } },
      { kind: "account", opening: { openingFils: 0 } },
    ],
  });
  expect(setup.status).toBe(200);
  const projectId = ((await setup.json()) as { projectId: string }).projectId;
  return { session, projectId };
}

/** A real product through the route (منسف: 25.000, cost 18.000). */
async function addMonsaf(ctx: { session: { cookieHeader: string }; projectId: string }, archived = false) {
  const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/products", {
    projectId: ctx.projectId,
    productId: crypto.randomUUID(),
    name: "منسف",
    unitLabel: "صحن",
    unitPriceFils: 25_000,
    components: [
      { name: "أرز", costFils: 10_000 },
      { name: "لحم", costFils: 8_000 },
    ],
    ...(archived ? {} : {}),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { product: { productId: string } }).product.productId;
}

/** A sale through the route. */
async function createSale(
  ctx: { session: { cookieHeader: string }; projectId: string },
  input: { plannedDeliveryOn: string; lines: unknown[]; finalPriceFils?: number; customerName?: string },
): Promise<string> {
  const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-create", {
    requestId: `m58-${crypto.randomUUID()}`,
    projectId: ctx.projectId,
    lines: input.lines,
    plannedDeliveryOn: input.plannedDeliveryOn,
    ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
    ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
}

/* ── 1. POST /sale-draft — the form figures (P-60) ─────────────────────── */

describe("M5.8 — POST /api/manage-v2/sale-draft", () => {
  it("resolves product lines and sums the suggested final price and expected profit", async () => {
    const ctx = await newProject();
    const productId = await addMonsaf(ctx);
    const tea = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/products", {
      projectId: ctx.projectId,
      productId: crypto.randomUUID(),
      name: "شاي",
      unitPriceFils: 3_000,
      components: [{ name: "شاي بالنعنع", costFils: 2_000 }],
    });
    expect(tea.status).toBe(200);
    const teaId = ((await tea.json()) as { product: { productId: string } }).product.productId;
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [
        { productId, quantityMilli: 2000 },
        { productId: teaId, quantityMilli: 1000 },
      ],
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      lines: Array<{ unitCostFils: number | null; unitCostText: string | null }>;
      suggestedFinalFils: number | null;
      suggestedFinalText: string | null;
      expectedProfitFils: number | null;
      expectedProfitText: string | null;
    };
    // منسف: 2 × 25.000 = 50.000; + الشاي 3.000 (التوصيل بلا سعر) → 53.000.
    expect(body.suggestedFinalFils).toBe(53_000);
    expect(body.suggestedFinalText).toBe("53.000");
    // Cost: 2 × 18.000 + 1 × 2.000 = 38.000 → 53.000 − 38.000 = 15.000.
    expect(body.expectedProfitFils).toBe(15_000);
    expect(body.expectedProfitText).toBe("15.000 د");
    expect(body.lines[0]).toEqual({ unitCostFils: 18_000, unitCostText: "18.000" });
    expect(body.lines[1]).toEqual({ unitCostFils: 2_000, unitCostText: "2.000" });

    // §8: أي بند نصي (تكلفته مجهولة دومًا) ← الربح المتوقع مجهول.
    const unknownCost = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [{ productId, quantityMilli: 1000 }, { description: "طلب نصي" }],
    });
    const unknownBody = (await unknownCost.json()) as { expectedProfitFils: number | null };
    expect(unknownBody.expectedProfitFils).toBeNull();
  });

  it("uses the user's final-price override and subtracts the draft delivery cost", async () => {
    const ctx = await newProject();
    const productId = await addMonsaf(ctx);
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [{ productId, quantityMilli: 1000 }],
      finalPriceFils: 30_000,
      deliveryCostFils: 2_500,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      suggestedFinalFils: number | null;
      expectedProfitFils: number | null;
    };
    expect(body.suggestedFinalFils).toBe(25_000);
    // 30.000 − 18.000 − 2.500 = 9.500.
    expect(body.expectedProfitFils).toBe(9_500);
  });

  it("edited components override the product's cost for this order only", async () => {
    const ctx = await newProject();
    const productId = await addMonsaf(ctx);
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [
        {
          productId,
          quantityMilli: 1000,
          editedComponents: [
            { name: "أرز", costFils: 10_000 },
            { name: "لحم فاخر", costFils: 12_000 },
          ],
        },
      ],
    });
    const body = (await response.json()) as {
      lines: Array<{ unitCostFils: number | null }>;
      expectedProfitFils: number | null;
    };
    expect(body.lines[0]!.unitCostFils).toBe(22_000);
    expect(body.expectedProfitFils).toBe(3_000);
  });

  it("no priced line → no suggestion and no expected profit", async () => {
    const ctx = await newProject();
    const freeText = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [{ description: "طلب نصي" }],
    });
    const freeBody = (await freeText.json()) as {
      suggestedFinalFils: number | null;
      expectedProfitFils: number | null;
    };
    expect(freeText.status).toBe(200);
    expect(freeBody.suggestedFinalFils).toBeNull();
    expect(freeBody.expectedProfitFils).toBeNull();
  });

  it("rejects a malformed line (§11 E-AMOUNT) and stays project-scoped (R-24)", async () => {
    const ctx = await newProject();
    const bad = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [{ productId: "ليس-معرفًا" }],
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { details: { code: string } } }).error.details.code).toBe(
      "E-AMOUNT",
    );
    const otherSub = `m58-other-${suffix()}`;
    const other = await signInAs(worker, { sub: otherSub, email: `${otherSub}@example.com` });
    const foreign = await apiPost(worker, other.cookieHeader, "/api/manage-v2/sale-draft", {
      projectId: ctx.projectId,
      lines: [],
    });
    expect(foreign.status).toBe(404);
    const anonymous = await apiPost(worker, null, "/api/manage-v2/sale-draft", { lines: [] });
    expect(anonymous.status).toBe(401);
  });
});

/* ── 2. GET /line-suggestions — P-61 ──────────────────────────────────── */

describe("M5.8 — GET /api/manage-v2/line-suggestions", () => {
  it("lists active products most-used first and the previous free-text descriptions", async () => {
    const ctx = await newProject();
    const monsafId = await addMonsaf(ctx);
    // A second, never-used product.
    const tea = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/products", {
      projectId: ctx.projectId,
      productId: crypto.randomUUID(),
      name: "شاي",
      unitPriceFils: 1_000,
    });
    expect(tea.status).toBe(200);
    // Two sales: one uses منسف once, the other a free-text line once.
    await createSale(ctx, {
      plannedDeliveryOn: "2026-11-30",
      customerName: "سامي",
      lines: [{ productId: monsafId, quantityMilli: 1000 }],
    });
    await createSale(ctx, {
      plannedDeliveryOn: "2026-11-30",
      customerName: "ليلى",
      lines: [{ description: "توصيل لحفلة", unitPriceFils: 5_000 }],
    });
    const empty = await apiGet(worker, ctx.session.cookieHeader, "/api/manage-v2/line-suggestions");
    expect(empty.status).toBe(200);
    const emptyBody = (await empty.json()) as {
      products: Array<{ productId: string; name: string; unitPriceFils: number; unitLabel: string | null }>;
      descriptions: Array<{ description: string }>;
      exactMatch: boolean;
    };
    expect(emptyBody.products.map(p => p.name)).toEqual(["منسف", "شاي"]);
    expect(emptyBody.products[0]).toMatchObject({ unitPriceFils: 25_000, unitLabel: "صحن" });
    expect(emptyBody.descriptions).toEqual([{ description: "توصيل لحفلة", usedCount: 1 }]);
    expect(emptyBody.exactMatch).toBe(false);

    const filtered = await apiGet(
      worker,
      ctx.session.cookieHeader,
      "/api/manage-v2/line-suggestions?q=%D9%85%D9%86", // "من"
    );
    const filteredBody = (await filtered.json()) as {
      products: Array<{ name: string }>;
      descriptions: Array<{ description: string }>;
    };
    expect(filteredBody.products.map(p => p.name)).toEqual(["منسف"]);
    expect(filteredBody.descriptions).toEqual([]);

    const exact = await apiGet(
      worker,
      ctx.session.cookieHeader,
      "/api/manage-v2/line-suggestions?q=%D8%AA%D9%88%D8%B5%D9%8A%D9%84%20%D9%84%D8%AD%D9%81%D9%84%D8%A9", // "توصيل لحفلة"
    );
    const exactBody = (await exact.json()) as { exactMatch: boolean; descriptions: unknown[] };
    expect(exactBody.exactMatch).toBe(true);
    expect(exactBody.descriptions).toEqual([{ description: "توصيل لحفلة", usedCount: 1 }]);

    const anonymous = await apiGet(worker, null, "/api/manage-v2/line-suggestions");
    expect(anonymous.status).toBe(401);
  });

  it("archived products are never suggested", async () => {
    const ctx = await newProject();
    const monsafId = await addMonsaf(ctx);
    await createSale(ctx, {
      plannedDeliveryOn: "2026-11-30",
      customerName: "سامي",
      lines: [{ productId: monsafId, quantityMilli: 1000 }],
    });
    const archive = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/products/archive", {
      projectId: ctx.projectId,
      productId: monsafId,
      archived: true,
    });
    expect(archive.status).toBe(200);
    const response = await apiGet(worker, ctx.session.cookieHeader, "/api/manage-v2/line-suggestions");
    const body = (await response.json()) as { products: Array<{ name: string }> };
    expect(body.products).toEqual([]);
  });
});

/* ── 3. POST /collect-context — P-63's per-name totals and locks ───────── */

describe("M5.8 — POST /api/manage-v2/collect-context", () => {
  it("aggregates the open lines per name in one direction and resolves the locked line", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-20",
      customerName: "سامي",
      finalPriceFils: 50_000,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 50_000 }],
    });
    // Deliver (opens the remainder line), then collect part of it.
    const deliver = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
    });
    expect(deliver.status).toBe(200);
    const lineId = (
      (await withSql(
        sql => sql`SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId}`,
      )) as Array<{ id: string }>
    )[0]!.id;
    const collect = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 20_000,
      box: "cash",
      balanceLineId: lineId,
    });
    expect(collect.status).toBe(200);

    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect-context", {
      projectId: ctx.projectId,
      direction: "to_me",
      lineId,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      names: Array<{ name: string; remainingFils: number; remainingText: string; linesCount: number }>;
      locked: { lineId: string; name: string | null; remainingFils: number; remainingText: string } | null;
    };
    // 50.000 − 20.000 = 30.000 متبقية لسامي (خط واحد مفتوح — linesCount عقد P-71
    // الذي أغلقته المرحلة ٦ بعد فجوة M5.9 النوعية).
    expect(body.names).toEqual([
      { name: "سامي", remainingFils: 30_000, remainingText: "30.000 د", linesCount: 1 },
    ]);
    expect(body.locked).toEqual({
      lineId,
      name: "سامي",
      remainingFils: 30_000,
      remainingText: "30.000 د",
    });

    // by_me has nothing open.
    const payDirection = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect-context", {
      projectId: ctx.projectId,
      direction: "by_me",
    });
    const payBody = (await payDirection.json()) as { names: unknown[]; locked: unknown };
    expect(payBody.names).toEqual([]);
    expect(payBody.locked).toBeNull();

    const anonymous = await apiPost(worker, null, "/api/manage-v2/collect-context", {
      direction: "to_me",
    });
    expect(anonymous.status).toBe(401);
  });

  it("#39 (المرحلة 2-ج): excludeOperationId — المتبقي بعد استثناء الأصل (التحصيل والشطب معاً) والسطر المسدَّد يبقى مقروءاً", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-20",
      customerName: "سامي",
      finalPriceFils: 50_000,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 50_000 }],
    });
    const deliver = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
    });
    expect(deliver.status).toBe(200);
    const lineId = (
      (await withSql(
        sql => sql`SELECT id FROM balance_line WHERE project_id = ${ctx.projectId} AND sale_id = ${saleId}`,
      )) as Array<{ id: string }>
    )[0]!.id;
    /* تحصيل 22 مع شطب الباقي 28 — السطر يسدَّد بالكامل (متبقيه صفر). */
    const collect = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 22_000,
      box: "cash",
      balanceLineId: lineId,
      shortfall: "write_off",
    });
    expect(collect.status).toBe(200);
    const collectBody = (await collect.json()) as { result: { operationId: string } };

    /* مع الاستثناء: يعاد إلى المتبقي ما أنقصته العملية (22+28=50) —
     * والسطر المسدَّد بالكامل يبقى مقروءاً (locked) رغم متبقيه الصفري. */
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect-context", {
      projectId: ctx.projectId,
      direction: "to_me",
      excludeOperationId: collectBody.result.operationId,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      locked: { lineId: string; name: string | null; remainingFils: number; remainingText: string } | null;
      remainingAfterFils: number | null;
      remainingAfterText: string | null;
    };
    expect(body.locked).toEqual({
      lineId,
      name: "سامي",
      remainingFils: 50_000,
      remainingText: "50.000 د",
    });
    /* مع تحصيل مرشَّح 20: المتبقي بعده 30 (طرح خادمي). */
    const withCollect = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/collect-context", {
      projectId: ctx.projectId,
      direction: "to_me",
      excludeOperationId: collectBody.result.operationId,
      collectFils: 20_000,
    });
    const withBody = (await withCollect.json()) as {
      remainingAfterFils: number | null;
      remainingAfterText: string | null;
    };
    expect(withBody.remainingAfterFils).toBe(30_000);
    expect(withBody.remainingAfterText).toBe("30.000 د");
  });
});

/* ── 4. figures additions — lastBoxKind + balanceLines[].saleId ────────── */

describe("M5.8 — figures: lastBoxKind and balanceLines[].saleId", () => {
  it("the last used box kind follows the latest operation with a box, and lines carry their sale", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-20",
      customerName: "سامي",
      finalPriceFils: 50_000,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 50_000 }],
    });
    const deliver = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      collection: { amountFils: 10_000, box: "account" },
    });
    expect(deliver.status).toBe(200);
    const figures = await apiGet(worker, ctx.session.cookieHeader, "/api/manage-v2/figures?period=month");
    const body = (await figures.json()) as {
      lastBoxKind: string | null;
      balanceLines: Array<{ saleId: string | null }>;
    };
    // The delivery's immediate collection ran on the account box last.
    expect(body.lastBoxKind).toBe("account");
    expect(body.balanceLines.some(l => l.saleId === saleId)).toBe(true);
  });
});

/* ── 5. saleDetails additions — P-62/P-68 figures ─────────────────────── */

describe("M5.8 — saleDetails: line costs/components and the full-prepayment figure", () => {
  it("returns each line's unit cost + components and final − prepayments when > 0", async () => {
    const ctx = await newProject();
    const productId = await addMonsaf(ctx);
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-30",
      customerName: "سامي",
      finalPriceFils: 25_000,
      lines: [{ productId, quantityMilli: 1000 }],
    });
    const prepay = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/prepayment", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      amountFils: 5_000,
      box: "cash",
    });
    expect(prepay.status).toBe(200);
    const details = await apiGet(
      worker,
      ctx.session.cookieHeader,
      `/api/manage-v2/sale/${encodeURIComponent(saleId)}`,
    );
    const body = (await details.json()) as {
      lines: Array<{ unitCostFils: number | null; unitPriceFils: number | null; components: unknown[] }>;
      sale: { prepaymentFullFils: number | null; prepaymentFullText: string | null };
    };
    expect(body.lines[0]).toMatchObject({ unitCostFils: 18_000, unitPriceFils: 25_000 });
    expect(body.lines[0]!.components).toEqual([
      { name: "أرز", costFils: 10_000 },
      { name: "لحم", costFils: 8_000 },
    ]);
    expect(body.sale.prepaymentFullFils).toBe(20_000);
    expect(body.sale.prepaymentFullText).toBe("20.000 د");
  });
});

/* ── 6. /sale-fields draft fields — P-60 edit mode ─────────────────────── */

describe("M5.8 — /api/manage-v2/sale-fields draft fields (lines/planned date/final price)", () => {
  it("replaces the lines and edits the planned date and final price before delivery (R-17)", async () => {
    const ctx = await newProject();
    const productId = await addMonsaf(ctx);
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-30",
      customerName: "سامي",
      lines: [{ productId, quantityMilli: 1000 }],
    });
    const edited = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-fields", {
      projectId: ctx.projectId,
      saleId,
      plannedDeliveryOn: "2026-12-01",
      finalPriceFils: 27_000,
      lines: [
        { productId, quantityMilli: 1500 },
        { description: "مشروب", quantityMilli: 1000, unitPriceFils: 3_000 },
      ],
    });
    expect(edited.status).toBe(200);
    const details = await apiGet(
      worker,
      ctx.session.cookieHeader,
      `/api/manage-v2/sale/${encodeURIComponent(saleId)}`,
    );
    const body = (await details.json()) as {
      sale: { plannedDeliveryOn: string; finalPriceFils: number | null };
      lines: Array<{ description: string; quantityMilli: number }>;
    };
    expect(body.sale.plannedDeliveryOn).toBe("2026-12-01");
    expect(body.sale.finalPriceFils).toBe(27_000);
    expect(body.lines.map(l => l.description)).toEqual(["منسف", "مشروب"]);
    expect(body.lines[0]!.quantityMilli).toBe(1500);
    // R-17/D-14: no operation row, no ledger row for the edit.
    const ops = (await withSql(
      sql => sql`SELECT count(*)::int AS n FROM operation WHERE project_id = ${ctx.projectId}`,
    )) as Array<{ n: number }>;
    expect(Number(ops[0]!.n)).toBe(2); /* setup + sale-create فقط */
  });

  it("E-LINES-LOCKED once delivered — only the always-editable fields remain", async () => {
    const ctx = await newProject();
    const saleId = await createSale(ctx, {
      plannedDeliveryOn: "2026-11-27",
      customerName: "سامي",
      finalPriceFils: 10_000,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 10_000 }],
    });
    const deliver = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/deliver", {
      requestId: `m58-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      saleId,
      collection: { amountFils: 10_000, box: "cash" },
    });
    expect(deliver.status).toBe(200);
    const locked = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-fields", {
      projectId: ctx.projectId,
      saleId,
      finalPriceFils: 12_000,
    });
    expect(locked.status).toBe(400);
    expect(((await locked.json()) as { error: { details: { code: string } } }).error.details.code).toBe(
      "E-LINES-LOCKED",
    );
    // The always-editable fields still work on a delivered sale.
    const nameOnly = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/sale-fields", {
      projectId: ctx.projectId,
      saleId,
      customerName: "ليلى",
    });
    expect(nameOnly.status).toBe(200);
  });
});

/* ── تدقيق ما بعد التنفيذ (R-23 V1) — POST /product-draft (P-23) ────────── */

describe("audit — POST /api/manage-v2/product-draft", () => {
  it("answers the live unit cost as the save will record it (Σ complete rows only)", async () => {
    const ctx = await newProject();
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/product-draft", {
      projectId: ctx.projectId,
      components: [
        { name: "أرز", costFils: 10_000 },
        { name: "لحم", costFils: 8_500 },
        /* ناقصان: اسم فارغ وتكلفة فاسدة — يُشالان كما يشيلهما الحفظ. */
        { name: "   ", costFils: 5_000 },
        { name: "بهار", costFils: null },
      ],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ unitCostFils: 18_500, unitCostText: "18.500", boundRows: [] });
  });

  it("no complete row → unknown (null, never 0); empty and malformed bodies included", async () => {
    const ctx = await newProject();
    for (const body of [{ projectId: ctx.projectId, components: [] }, { projectId: ctx.projectId }, {}]) {
      const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/product-draft", body);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ unitCostFils: null, unitCostText: null, boundRows: [] });
    }
  });

  it("a zero-cost complete row counts (a free component is a real row)", async () => {
    const ctx = await newProject();
    const response = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/product-draft", {
      projectId: ctx.projectId,
      components: [{ name: "ماء", costFils: 0 }],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ unitCostFils: 0, unitCostText: "0.000", boundRows: [] });
  });
});

/* ── تدقيق ما بعد التنفيذ (C-05/R-14) — GET /name-suggestions ──────────── */

describe("audit — GET /api/manage-v2/name-suggestions", () => {
  it("answers the distinct previously used names (customers, suppliers, persons)", async () => {
    const ctx = await newProject();
    await createSale(ctx, {
      plannedDeliveryOn: "2026-11-20",
      lines: [{ description: "منسف", quantityMilli: 1_000 }],
      customerName: "أم خالد",
    });
    const expense = await apiPost(worker, ctx.session.cookieHeader, "/api/manage-v2/expense", {
      requestId: `aud-name-${crypto.randomUUID()}`,
      projectId: ctx.projectId,
      amountFils: 12_000,
      category: "materials_packaging",
      payment: { type: "credit" },
      supplierName: "مطبعة النور",
      effectiveOn: "2026-11-20",
    });
    expect(expense.status).toBe(200);
    const response = await apiGet(worker, ctx.session.cookieHeader, "/api/manage-v2/name-suggestions");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { names: string[] };
    /* الأحدث استخدامًا أولًا — بلا كيانات (R-14: أسماء حرة). */
    expect(body.names).toEqual(["مطبعة النور", "أم خالد"]);
  });

  it("an empty project answers an empty list (no names, no error)", async () => {
    const ctx = await newProject();
    const response = await apiGet(worker, ctx.session.cookieHeader, "/api/manage-v2/name-suggestions");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ names: [] });
  });
});
