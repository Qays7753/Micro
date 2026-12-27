/**
 * ق3 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): «مشروعي الآن»
 * و«الطلبات» تعرضان العدد نفسه لطلبات اليوم.
 *
 * الطريقة (ملاحظة التنسيق): الافتراضي في saleCreate صار
 * `plannedDeliveryOn >= today`، و«حفظ وتم التسليم» في الواجهة يرسل
 * `tracked: false` ما لم يختر المستخدم غير ذلك.
 *
 * التغطية (قبول البند):
 *  1. طلب اليوم غير المسلَّم يظهر في «مشروعي الآن» (openSales) وفي
 *     «الطلبات» (tracked && !hidden) وفي التقويم (visibleTrackerRows)
 *     وبالعدد نفسه.
 *  2. الطلب المتأخر (المخطط أمس) بعدد نفسه في الشاشتين.
 *  3. من أطفأ المتابعة أو أخفى الطلب بيده: لا يظهر في «الطلبات» ويبقى
 *     في «مشروعي الآن».
 *  4. «حفظ وتم التسليم» (إنشاء بتاريخ اليوم + tracked: false صراحةً كما
 *     ترسله الواجهة): البيع المسلَّم لا يدخل «الطلبات».
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, resultOf, runPlan, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { computeManageFigures } from "../application/manage/readModel.js";
import { readSaleRows } from "../application/manage/saleRows.js";
import { readOrdersCalendar } from "../application/manage/ordersCalendar.js";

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
const YESTERDAY = "2026-12-26";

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

async function newProject(): Promise<{ projectId: string; owner: string }> {
  const projectId = crypto.randomUUID();
  const owner = `p3d-owner-${suffix()}`;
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
  ctx: { projectId: string; owner: string },
  input: { plannedDeliveryOn: string; tracked?: boolean; finalPriceFils?: number; today?: string },
): Promise<string> {
  const outcome = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `p3d-${crypto.randomUUID()}`,
      today: input.today ?? AMMAN_TODAY,
      lines: [{ description: "كيك", quantityMilli: 1000 }],
      plannedDeliveryOn: input.plannedDeliveryOn,
      ...(input.finalPriceFils === undefined ? {} : { finalPriceFils: input.finalPriceFils }),
      ...(input.tracked === undefined ? {} : { tracked: input.tracked }),
    }),
  );
  return String((resultOf(outcome, "applied").data as { saleId?: string } | undefined)?.saleId ?? "");
}

describe("ق3 — الشاشتان تعرضان العدد نفسه لطلبات اليوم", () => {
  it("طلب اليوم غير المسلَّم يظهر في مشروعي الآن والطلبات والتقويم بالعدد نفسه، والمتأخرة كذلك", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const todaySale = await addSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        finalPriceFils: 20_000,
      });
      /* المتأخرة بمسار الزمن الطبيعي: أُنشئت أمس لموعد أمس (متتبَّعة
       * افتراضياً بقاعدة >= يوم الإنشاء) ثم أصبحت متأخرة اليوم. */
      await addSale(sql, ctx, {
        plannedDeliveryOn: YESTERDAY,
        finalPriceFils: 15_000,
        today: YESTERDAY,
      });

      /* «مشروعي الآن»: غير المسلَّم وغير الملغى بغض النظر عن المتابعة. */
      const figures = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      const nowToday = figures.openSales.filter(r => r.plannedDeliveryOn === AMMAN_TODAY);
      const nowOverdue = figures.openSales.filter(r => r.status === "overdue");
      expect(nowToday).toHaveLength(1);
      expect(nowToday[0]!.id).toBe(todaySale);
      expect(nowOverdue).toHaveLength(1);

      /* «الطلبات»: المتتبَّع غير المخفي — الافتراضي الجديد (>= اليوم)
       * يجعل طلب اليوم وطلبات الأمس متتبَّعة افتراضياً. */
      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      const trackerVisible = rows.filter(r => r.tracked && !r.hiddenFromTracker);
      const trackerToday = trackerVisible.filter(r => r.plannedDeliveryOn === AMMAN_TODAY);
      const trackerOverdue = trackerVisible.filter(r => r.deliveredOn === null && r.status === "overdue");
      expect(trackerToday).toHaveLength(1);
      expect(trackerToday[0]!.id).toBe(todaySale);
      expect(trackerOverdue).toHaveLength(1);
      /* عدد المتأخرة نفسه في الشاشتين. */
      expect(trackerOverdue).toHaveLength(nowOverdue.length);

      /* التقويم: نفس شرط الظهور — طلب اليوم في يومه. */
      const calendar = await readOrdersCalendar(sql, ctx.projectId, AMMAN_TODAY, AMMAN_TODAY, AMMAN_TODAY);
      const today = calendar.days.find(d => d.date === AMMAN_TODAY)!;
      expect(today.count).toBe(1);
      expect(today.orders[0]!.id).toBe(todaySale);
      expect(calendar.overdueTotal).toBe(1);
    });
  });

  it("إطفاء المتابعة أو الإخفاء بيد المستخدم: يخرج من الطلبات ويبقى في مشروعي الآن", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      const untracked = await addSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        tracked: false,
      });
      const hidden = await addSale(sql, ctx, { plannedDeliveryOn: AMMAN_TODAY });
      /* الإخفاء: تحديث R-17 مباشر كما يرسله المسار. */
      await sql`UPDATE sale SET hidden_from_tracker = true WHERE id = ${hidden}`;

      const figures = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      const nowIds = figures.openSales.filter(r => r.plannedDeliveryOn === AMMAN_TODAY).map(r => r.id);
      expect(nowIds).toContain(untracked);
      expect(nowIds).toContain(hidden);

      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      const trackerIds = rows.filter(r => r.tracked && !r.hiddenFromTracker).map(r => r.id);
      expect(trackerIds).not.toContain(untracked);
      expect(trackerIds).not.toContain(hidden);
    });
  });

  it("«حفظ وتم التسليم» كما ترسله الواجهة (tracked: false صراحةً): البيع المسلَّم لا يدخل الطلبات", async () => {
    const ctx = await newProject();
    await withSql(async sql => {
      /* الواجهة ترسل tracked: false ما لم يختر المستخدم — البيع الفوري
       * بتحصيله الكامل يسلَّم فوراً. */
      const saleId = await addSale(sql, ctx, {
        plannedDeliveryOn: AMMAN_TODAY,
        tracked: false,
        finalPriceFils: 25_000,
      });
      await runPlan(sql, () =>
        planDeliver({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: `p3d-${crypto.randomUUID()}`,
          today: AMMAN_TODAY,
          saleId,
          collection: { amountFils: 25_000, box: "cash" },
        }),
      );

      const figures = await computeManageFigures(sql, ctx.projectId, AMMAN_TODAY, "month");
      /* المسلَّم خارج «مشروعي الآن» أصلاً (openSales يستثني المسلَّم). */
      expect(figures.openSales.find(r => r.id === saleId)).toBeUndefined();
      /* وخارج «الطلبات»: tracked=false. */
      const rows = await readSaleRows(sql, ctx.projectId, AMMAN_TODAY);
      expect(rows.find(r => r.id === saleId)!.tracked).toBe(false);
      const trackerIds = rows.filter(r => r.tracked && !r.hiddenFromTracker).map(r => r.id);
      expect(trackerIds).not.toContain(saleId);
    });
  });
});
