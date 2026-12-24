/**
 * أمر منطق «الطلبات» 22/12/2026 — الجزء 2 (مواصفة التقويم ج2/د3 م5–م7):
 * قراءة تقويم الطلبات الخادمية — نقطة القراءة GET /api/manage-v2/orders-calendar
 * ووحدة readOrdersCalendar فوق موديول القراءة الواحد (الحالات §6 من
 * computeManageFigures نفسه — لا تنفيذ ثانٍ).
 *
 * التغطية:
 *  1. الحالات الخمس ويوم كل منها (ج2): الملغى والمجدول والمتأخر بتاريخ
 *     التسليم المخطط، والمسلَّم (بانتظار الدفع ومكملاً) بتاريخ التسليم
 *     الفعلي من الدفتر (Q5 الفعّال).
 *  2. م5: مخطط 20/12 وسُلّم فعلياً 22/12 ← يظهر في 22 وحده.
 *  3. م6: متأخر من 18/12 ← يبقى في 18 بنقطة انتباه، ويُحسب في «N متأخرة»
 *     (overdueTotal كل متأخرة المشروع — لا اليوم ولا المدى).
 *  4. م7: المخفي من المتتبّع وغير المتتبَّع: لا نقطة ولا صف ولا عدد.
 *  5. الحدود: الطرفان داخل المدى، و42 يوماً مقبول و43 مرفوض، وfrom > to
 *     والتاريخ غير الصالح والمعامل الناقص ← 400؛ ومجهول الهوية ← 401.
 *  6. الترتيب داخل اليوم (بلا وقت — بالمعرّف)، والعدد والنقطة من البيانات
 *     نفسها، وdays يغطي كل تاريخ في المدى.
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. اختبارات الوحدة
 * المباشرة بيوم ثابت (24/12/2026) حتمية الترتيب؛ واختبارات المسار بتواريخ
 * نسبية من ساعة عمّان الحقيقية (لا قنابل زمنية — نمط H1). المسارات التي
 * تبني حالة حية تنتهي بـINV-1 + INV-2.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import {
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import { hideSaleFromTracker } from "../application/manage/saleEdits.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";
import { localDatePlusDays } from "../../../../src/domain/shared/numeric.js";
import { ammanDateString } from "../clock.ts";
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

/** اليوم الثابت لاختبارات الوحدة المباشرة (حتمية الحالات). */
const TODAY = "2026-12-24";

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

interface Ctx {
  projectId: string;
  owner: string;
}

async function newProject(): Promise<Ctx> {
  const projectId = crypto.randomUUID();
  const owner = `oc-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: TODAY,
      boxes: [{ kind: "cash", opening: { openingFils: 200_000 } }],
    }),
  );
  return { projectId, owner };
}

async function addSale(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    plannedDeliveryOn: string;
    customerName?: string;
    finalPriceFils?: number;
    tracked?: boolean;
  },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `oc-${crypto.randomUUID()}`,
      today: TODAY,
      lines: [
        {
          description: input.customerName === undefined ? "طلب تقويم" : `طلب ${input.customerName}`,
          quantityMilli: 1000,
          unitPriceFils: 20_000,
        },
      ],
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
    }),
  );
  const operationId = resultOf(outcome, "applied").operationId;
  const rows = (await sql`
    SELECT s.id FROM sale s
    JOIN operation o ON o.sale_id = s.id AND o.kind = 'OP-SALE-CREATE'
    WHERE o.id = ${operationId} AND s.project_id = ${ctx.projectId}`) as Array<{ id: string }>;
  return String(rows[0]!.id);
}

async function deliverSale(
  sql: postgres.Sql,
  ctx: Ctx,
  saleId: string,
  input: { actualDeliveryOn: string; collectionFils?: number },
): Promise<void> {
  await runPlan(sql, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `oc-${crypto.randomUUID()}`,
      today: TODAY,
      saleId,
      actualDeliveryOn: input.actualDeliveryOn,
      ...(input.collectionFils === undefined
        ? {}
        : { collection: { amountFils: input.collectionFils, box: "cash" } }),
    }),
  );
}

async function calendarOf(sql: postgres.Sql, ctx: Ctx, from: string, to: string) {
  return readOrdersCalendar(sql, ctx.projectId, TODAY, from, to);
}

/* ── الوحدة المباشرة: الحالات الخمس وقواعد ج2 ─────────────────────────── */

describe("أمر منطق الطلبات — الجزء 2: قراءة التقويم (ج2)", () => {
  it("م5: مخطط 20/12 وسُلّم فعلياً 22/12 مكملاً ← يظهر في 22 وحده لا في 20", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-20",
        customerName: "أبو ليان",
        finalPriceFils: 20_000,
        tracked: true,
      });
      await deliverSale(sql, ctx, saleId, { actualDeliveryOn: "2026-12-22", collectionFils: 20_000 });
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      const byDate = new Map(calendar.days.map(day => [day.date, day]));
      expect(byDate.get("2026-12-20")!.count).toBe(0);
      const delivered = byDate.get("2026-12-22")!;
      expect(delivered.count).toBe(1);
      expect(delivered.orders[0]!.status).toBe("completed");
      expect(delivered.orders[0]!.customerName).toBe("أبو ليان");
      expect(delivered.orders[0]!.time).toBeNull();
      expect(calendar.overdueTotal).toBe(0);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("مسلَّم بانتظار الدفع ← يومه تاريخ التسليم الفعلي (لا المخطط)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-25",
        customerName: "أم سراج",
        finalPriceFils: 20_000,
        tracked: true,
      });
      await deliverSale(sql, ctx, saleId, { actualDeliveryOn: "2026-12-21" });
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      const byDate = new Map(calendar.days.map(day => [day.date, day]));
      expect(byDate.get("2026-12-25")!.count).toBe(0);
      expect(byDate.get("2026-12-21")!.orders[0]!.status).toBe("delivered_unpaid");
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("م6: متأخر من 18/12 ← يبقى في 18 بنقطة انتباه ويُحسب في overdueTotal", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await addSale(sql, ctx, { plannedDeliveryOn: "2026-12-18", customerName: "خالد", tracked: true });
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      const day18 = calendar.days.find(day => day.date === "2026-12-18")!;
      expect(day18.count).toBe(1);
      expect(day18.hasOverdue).toBe(true);
      expect(day18.orders[0]!.status).toBe("overdue");
      /* «N متأخرة» لا المتأخرة في اليوم: يوم آخر بلا صفوف والعدد الكل. */
      expect(calendar.days.find(day => day.date === "2026-12-24")!.count).toBe(0);
      expect(calendar.overdueTotal).toBe(1);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("مجدول قادم ← يومه تاريخه المخطط، ولا يدخل overdueTotal", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await addSale(sql, ctx, { plannedDeliveryOn: "2026-12-26", customerName: "سعاد" });
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      const day26 = calendar.days.find(day => day.date === "2026-12-26")!;
      expect(day26.count).toBe(1);
      expect(day26.hasOverdue).toBe(false);
      expect(day26.orders[0]!.status).toBe("scheduled");
      expect(calendar.overdueTotal).toBe(0);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("ملغى ← يبقى بتاريخ التسليم المخطط (لا يُحذف ولا ينتقل)", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-19",
        customerName: "مازن",
        tracked: true,
      });
      await runPlan(sql, () =>
        planCancelSale({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `oc-${crypto.randomUUID()}`,
          today: TODAY,
          saleId,
        }),
      );
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      const day19 = calendar.days.find(day => day.date === "2026-12-19")!;
      expect(day19.count).toBe(1);
      expect(day19.orders[0]!.status).toBe("cancelled");
      expect(calendar.overdueTotal).toBe(0);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("م7: المخفي من المتتبّع وغير المتتبَّع: لا نقطة ولا صف ولا عدد", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const hiddenId = await addSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-10",
        customerName: "مخفي متأخر",
        tracked: true,
      });
      await hideSaleFromTracker(sql, { projectId: ctx.projectId, saleId: hiddenId });
      await addSale(sql, ctx, {
        plannedDeliveryOn: "2026-12-23",
        customerName: "غير متتبَّع",
        tracked: false,
      });
      const calendar = await calendarOf(sql, ctx, "2026-12-01", "2026-12-28");
      expect(calendar.days.every(day => day.count === 0)).toBe(true);
      /* ولا عدد: المخفي المتأخر لا يدخل «N متأخرة». */
      expect(calendar.overdueTotal).toBe(0);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("overdueTotal يعدّ كل متأخرة المشروع حتى خارج المدى، والطلب خارج المدى لا يظهر", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await addSale(sql, ctx, { plannedDeliveryOn: "2026-11-15", customerName: "متأخر قديم", tracked: true });
      const calendar = await calendarOf(sql, ctx, "2026-12-15", "2026-12-28");
      expect(calendar.days.every(day => day.count === 0)).toBe(true);
      expect(calendar.overdueTotal).toBe(1);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });

  it("الترتيب داخل اليوم بلا وقت بالمعرّف، والعدد والنقطة من البيانات نفسها، وdays يغطي المدى كله", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      await addSale(sql, ctx, { plannedDeliveryOn: "2026-12-26", customerName: "الأول" });
      await addSale(sql, ctx, { plannedDeliveryOn: "2026-12-26", customerName: "الثاني" });
      const calendar = await calendarOf(sql, ctx, "2026-12-20", "2026-12-26");
      expect(calendar.days).toHaveLength(7);
      expect(calendar.days.map(day => day.date)).toEqual([
        "2026-12-20",
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
        "2026-12-26",
      ]);
      const day26 = calendar.days[6]!;
      expect(day26.count).toBe(2);
      expect(day26.orders).toHaveLength(2);
      const ids = day26.orders.map(order => order.id);
      expect(ids[0]!.localeCompare(ids[1]!)).toBeLessThan(0);
      expect(day26.orders.every(order => order.time === null)).toBe(true);
      expect(day26.orders.map(order => order.customerName).sort()).toEqual(["الأول", "الثاني"]);
      const invariant = await ledgerState(sql, ctx.projectId);
      assertLedgerCoreInvariants(invariant);
    });
  });
});

/* ── المسار: الحدود والمصادقة (تواريخ نسبية من ساعة عمّان الحقيقية) ──── */

describe("أمر منطق الطلبات — الجزء 2: مسار orders-calendar", () => {
  it("مجدول غداً يظهر في يومه عبر المسار، ومجهول الهوية مرفوض", async () => {
    const sub = `oc-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `oc-setup-${suffix()}`,
      projectName: "مشروع التقويم",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const routeToday = ammanDateString(Date.now());
    const tomorrow = localDatePlusDays(routeToday, 1)!;
    const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
      requestId: `oc-${crypto.randomUUID()}`,
      projectId,
      lines: [{ description: "طلب المسار", quantityMilli: 1000, unitPriceFils: 15_000 }],
      plannedDeliveryOn: tomorrow,
      customerName: "زبون المسار",
    });
    expect(created.status).toBe(200);

    const from = routeToday;
    const to = localDatePlusDays(routeToday, 7)!;
    const response = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${from}&to=${to}`,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      from: string;
      to: string;
      overdueTotal: number;
      days: Array<{
        date: string;
        count: number;
        hasOverdue: boolean;
        orders: Array<{ status: string; time: string | null }>;
      }>;
    };
    expect(body.from).toBe(from);
    expect(body.to).toBe(to);
    expect(body.days).toHaveLength(8);
    const dayTomorrow = body.days.find(day => day.date === tomorrow)!;
    expect(dayTomorrow.count).toBe(1);
    expect(dayTomorrow.orders[0]!.status).toBe("scheduled");
    expect(dayTomorrow.orders[0]!.time).toBeNull();
    expect(body.overdueTotal).toBe(0);

    const anonymous = await apiGet(worker, null, `/api/manage-v2/orders-calendar?from=${from}&to=${to}`);
    expect(anonymous.status).toBe(401);
  });

  it("42 يوماً مقبول و43 مرفوض، ومن > إلى مرفوض، وغير الصالح وناقص المعامل مرفوض", async () => {
    const sub = `oc-bounds-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `oc-setup-${suffix()}`,
      projectName: "مشروع الحدود",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);

    const routeToday = ammanDateString(Date.now());
    const edgeTo = localDatePlusDays(routeToday, 41)!; // 42 يومًا شاملًا
    const ok = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${routeToday}&to=${edgeTo}`,
    );
    expect(ok.status).toBe(200);
    const okBody = (await ok.json()) as { days: unknown[] };
    expect(okBody.days).toHaveLength(42);

    const overTo = localDatePlusDays(routeToday, 42)!; // 43 يومًا
    const over = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${routeToday}&to=${overTo}`,
    );
    expect(over.status).toBe(400);

    const inverted = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${overTo}&to=${routeToday}`,
    );
    expect(inverted.status).toBe(400);

    const invalid = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${routeToday}&to=2026-13-40`,
    );
    expect(invalid.status).toBe(400);

    const missing = await apiGet(
      worker,
      session.cookieHeader,
      `/api/manage-v2/orders-calendar?from=${routeToday}`,
    );
    expect(missing.status).toBe(400);
  });
});
