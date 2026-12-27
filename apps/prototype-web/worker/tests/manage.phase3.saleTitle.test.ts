/**
 * ق2 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): العنوان الحر
 * الاختياري للطلب و«بدون اسم» لا يظهر عنواناً كبيراً.
 *
 * التغطية (قبول البند حرفياً):
 *  1. طلب بعنوان: يظهر في «الطلبات» (saleRows) و«مشروعي الآن» (openSales)
 *     والتفاصيل (saleDetails) والتقويم (ordersCalendar) بحقل عرض واحد
 *     جاهز من الخادم (titleText) والاسم (customerName) يبقى سطراً ثانوياً.
 *  2. طلب بلا عنوان: titleText = «الكمية × أول منتج»، ومع أكثر من بند
 *     يُذكر عدد الباقي («3 × كيك + بندان آخران»).
 *  3. «بدون اسم» لا يدخل titleText إطلاقاً — الطلب بلا اسم وبلا عنوان
 *     يعرض تركيب الكمية×المنتج عنواناً.
 *  4. تعديل العنوان أو مسحه (R-17 /sale-fields): لا عملية ولا قيد ولا
 *     تغيير أي رقم — عدّاد القيود والعمليات كما هو والرسم كما هو.
 *  5. العنوان يسافر مع تصدير المشروع ويُستورد (export → import).
 *
 * Posture: Miniflare over the per-file isolated PostgreSQL. Money is
 * integer fils.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { readSaleRows } from "../application/manage/saleRows.js";
import { readSaleDetails } from "../application/manage/saleDetails.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { updateSaleFields } from "../application/manage/saleEdits.js";
import { importManageProject, type ManageImportEnvelope } from "../application/manage/importTransfer.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-27";
const TOMORROW = "2026-12-28";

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
  const owner = `p3t-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    }),
  );
  return { projectId, owner };
}

async function addSale(
  sql: postgres.Sql,
  ctx: Ctx,
  input: {
    lines: Array<{ description: string; quantityMilli?: number }>;
    plannedDeliveryOn: string;
    customerName?: string;
    title?: string;
    finalPriceFils?: number;
  },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p3t-${crypto.randomUUID()}`,
      today: AMMAN_TODAY,
      lines: input.lines.map(line => ({
        description: line.description,
        quantityMilli: line.quantityMilli ?? 1000,
      })),
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.customerName === undefined ? {} : { customerName: input.customerName }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
    }),
  );
  const result = resultOf(outcome, "applied");
  return String((result.data as { saleId?: string } | undefined)?.saleId ?? result.operationId);
}

describe("ق2 — العنوان الحر للطلب وحقل العرض الواحد من الخادم", () => {
  it("طلب بعنوان: يظهر في الطلبات ومشروعي الآن والتفاصيل والتقويم بحقل واحد والاسم سطر ثانوي", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        lines: [{ description: "كيك", quantityMilli: 3000 }],
        plannedDeliveryOn: TOMORROW,
        customerName: "سامي",
        title: "عرس أبو خالد",
        finalPriceFils: 30_000,
      });

      /* «الطلبات» — saleRows. */
      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      const row = rows.find(r => r.id === saleId)!;
      expect(row.title).toBe("عرس أبو خالد");
      expect(row.titleText).toBe("عرس أبو خالد");
      expect(row.customerName).toBe("سامي");

      /* «مشروعي الآن» — openSales (الطلب غير المسلَّم). */
      const figures = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      const open = figures.openSales.find(r => r.id === saleId)!;
      expect(open.title).toBe("عرس أبو خالد");
      expect(open.titleText).toBe("عرس أبو خالد");
      expect(open.customerName).toBe("سامي");

      /* التفاصيل — saleDetails. */
      const details = await readSaleDetails(sql, ctx.projectId, saleId, AMMAN_TODAY);
      expect(details.sale.title).toBe("عرس أبو خالد");
      expect(details.sale.titleText).toBe("عرس أبو خالد");
      expect(details.sale.customerName).toBe("سامي");

      /* التقويم — ordersCalendar (يوم الغد). */
      const calendar = await readOrdersCalendar(sql, ctx.projectId, AMMAN_TODAY, AMMAN_TODAY, TOMORROW);
      const order = calendar.days.flatMap(d => d.orders).find(o => o.id === saleId)!;
      expect(order.title).toBe("عرس أبو خالد");
      expect(order.titleText).toBe("عرس أبو خالد");
      expect(order.customerName).toBe("سامي");
    });
  });

  it("طلب بلا عنوان: «الكمية × أول منتج» ومع أكثر من بند يُذكر عدد الباقي", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const single = await addSale(sql, ctx, {
        lines: [{ description: "كيك", quantityMilli: 3000 }],
        plannedDeliveryOn: TOMORROW,
        customerName: "سامي",
      });
      const multi = await addSale(sql, ctx, {
        lines: [
          { description: "كيك", quantityMilli: 2000 },
          { description: "حلويات", quantityMilli: 1000 },
          { description: "عصير", quantityMilli: 1000 },
        ],
        plannedDeliveryOn: TOMORROW,
      });

      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      /* بند واحد: «3 × كيك». */
      expect(rows.find(r => r.id === single)!.titleText).toBe("3 × كيك");
      expect(rows.find(r => r.id === single)!.title).toBeNull();
      /* ثلاثة بنود: أول منتج + «بندان آخران». */
      expect(rows.find(r => r.id === multi)!.titleText).toBe("2 × كيك + بندان آخران");
      /* الكسور بثلاث منازل كالكميات (R-20). */
      const fraction = await addSale(sql, ctx, {
        lines: [{ description: "كيك", quantityMilli: 1500 }],
        plannedDeliveryOn: TOMORROW,
      });
      expect(rows.concat().find(r => r.id === "")?.id).toBeUndefined();
      const afterRows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      expect(afterRows.find(r => r.id === fraction)!.titleText).toBe("1.500 × كيك");
    });
  });

  it("«بدون اسم» لا يظهر عنواناً كبيراً: طلب بلا اسم وبلا عنوان يعرض تركيب الكمية والمنتج", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        lines: [{ description: "منسف", quantityMilli: 1000 }],
        plannedDeliveryOn: TOMORROW,
      });
      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      const row = rows.find(r => r.id === saleId)!;
      expect(row.customerName).toBeNull();
      expect(row.title).toBeNull();
      /* العنوان الكبير تركيب البند، و«بدون اسم» يبقى للسطر الثانوي (العميل). */
      expect(row.titleText).toBe("1 × منسف");
      expect(row.titleText).not.toContain("بدون اسم");
    });
  });

  it("تعديل العنوان أو مسحه: تحديث مباشر R-17 — لا عملية ولا قيد ولا تغيير أي رقم", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const saleId = await addSale(sql, ctx, {
        lines: [{ description: "كيك", quantityMilli: 1000 }],
        plannedDeliveryOn: TOMORROW,
        customerName: "سامي",
        finalPriceFils: 25_000,
      });
      const before = await sql`
        SELECT (SELECT count(*)::int FROM operation WHERE project_id = ${ctx.projectId}) AS operations,
               (SELECT count(*)::int FROM ledger_entry WHERE project_id = ${ctx.projectId}) AS entries`;
      const figuresBefore = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");

      /* تعديل العنوان. */
      const edited = await updateSaleFields(sql, {
        projectId: ctx.projectId,
        saleId,
        title: "حفلة التخرج",
      });
      expect(edited.title).toBe("حفلة التخرج");

      /* مسح العنوان. */
      const cleared = await updateSaleFields(sql, { projectId: ctx.projectId, saleId, title: "   " });
      expect(cleared.title).toBeNull();

      const after = await sql`
        SELECT (SELECT count(*)::int FROM operation WHERE project_id = ${ctx.projectId}) AS operations,
               (SELECT count(*)::int FROM ledger_entry WHERE project_id = ${ctx.projectId}) AS entries`;
      expect(after[0].operations).toBe(before[0].operations);
      expect(after[0].entries).toBe(before[0].entries);

      /* الأرقام كما هي (المبيعات والربح) — والعرض رجع تركيب البند. */
      const figuresAfter = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      expect(figuresAfter.sales.fils).toEqual(figuresBefore.sales.fils);
      expect(figuresAfter.netProfit.fils).toEqual(figuresBefore.netProfit.fils);
      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      expect(rows.find(r => r.id === saleId)!.titleText).toBe("1 × كيك");
    });
  });

  it("العنوان يبقى بعد تصدير المشروع واستيراده", async () => {
    /* المشروع عبر مسار الإعداد الحقيقي (ملكية الجلسة) ثم البيع بالمخطط
     * مباشرة — التصدير مسار يفحص الملكية. */
    const sub = `p3t-exp-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `route-${suffix()}`,
      projectName: "مشروع التصدير",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;
    const ctx: Ctx = { projectId, owner: sub };
    const saleId = await withSql(sql =>
      addSale(sql, ctx, {
        lines: [{ description: "كيك", quantityMilli: 3000 }],
        plannedDeliveryOn: TOMORROW,
        customerName: "سامي",
        title: "عرس أبو خالد",
        finalPriceFils: 30_000,
      }),
    );

    /* التصدير عبر المسار الحقيقي ثم الاستيراد إلى حساب جديد. */
    const exportResponse = await worker.fetch(`/api/account/projects/${projectId}/export`, {
      headers: { cookie: session.cookieHeader },
    });
    expect(exportResponse.status).toBe(200);
    const envelope = (await exportResponse.json()) as ManageImportEnvelope;
    const exportedSale = envelope.data.sales.find(s => String(s.customer_name) === "سامي");
    expect(exportedSale).toBeDefined();
    expect(exportedSale!.title).toBe("عرس أبو خالد");

    const targetOwner = `p3t-dst-${suffix()}`;
    const imported = await withSql(sql =>
      importManageProject(sql, envelope, { ownerAccountId: targetOwner }),
    );
    expect(imported.projectId).not.toBe(ctx.projectId);
    await withSql(async sql => {
      const rows = await readSaleRows(sql, imported.projectId, AMMAN_TODAY);
      const row = rows.find(r => r.customerName === "سامي")!;
      expect(row.id).not.toBe(saleId);
      expect(row.title).toBe("عرس أبو خالد");
      expect(row.titleText).toBe("عرس أبو خالد");
    });
  });

  it("المسار: إنشاء بعنوان عبر /sale-create وتعديله عبر /sale-fields (400 على عنوان غير نصي)", async () => {
    const sub = `p3t-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `route-${suffix()}`,
      projectName: "مشروع العنوان",
      boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
      requestId: `route-${suffix()}`,
      lines: [{ description: "كيك", quantityMilli: 2000 }],
      plannedDeliveryOn: TOMORROW,
      customerName: "سامي",
      title: "  عرس أبو خالد  ",
    });
    expect(created.status).toBe(200);
    const saleId = ((await created.json()) as { result: { data: { saleId: string } } }).result.data.saleId;

    /* العنوان مقصوص (trim) على القاعدة. */
    const rows = await withSql(sql => readSaleRows(sql, projectId, AMMAN_TODAY));
    expect(rows.find(r => r.id === saleId)!.title).toBe("عرس أبو خالد");

    /* التعديل عبر المسار. */
    const edited = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-fields", {
      saleId,
      title: "حفلة",
    });
    expect(edited.status).toBe(200);
    const after = await withSql(sql => readSaleRows(sql, projectId, AMMAN_TODAY));
    expect(after.find(r => r.id === saleId)!.title).toBe("حفلة");

    /* عنوان غير نصي: 400 (شكل الإدخال §11). */
    const bad = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
      requestId: `route-${suffix()}`,
      lines: [{ description: "كيك" }],
      plannedDeliveryOn: TOMORROW,
      title: 42,
    });
    expect(bad.status).toBe(400);
  });
});
