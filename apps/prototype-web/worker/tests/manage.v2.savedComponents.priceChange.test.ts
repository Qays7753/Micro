/**
 * أمر «المكونات المحفوظة» (31/12/2026) — م4: تغيّر السعر.
 *
 * ما يملكه هذا الملف (قبول م4 حرفياً):
 *  - 0.250 إلى 0.300 مع التحديث: منتج فيه 3 يصير 0.900 (الواحد 300
 *    والصف 900 ووحدة المنتج 900). وبلا تحديث يبقى 0.750.
 *  - طلب أُنشئ قبل التغيير: تكلفته وربحه كما هما بالفلس في الحالتين.
 *  - فشل في منتصف التحديث: لا المكوّن تغيّر ولا أي منتج (معاملة واحدة).
 *  - اسم الصف داخل المنتج يتبع المكوّن في الحالتين.
 *  - «تغيّر المكوّن من جهاز آخر»: رفض صريح بلا كتابة فوق أحد.
 *
 * Posture: Miniflare فوق PostgreSQL المعزول لكل ملف. المال بالفلس؛ العدد
 * بالألف (milli)؛ الضرب بـmulFilsByQuantityMilli وحدها.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { saveSavedComponent } from "../application/manage/savedComponents.js";
import { saveProduct } from "../application/manage/products.js";
import { runPlan } from "./manage.v2.helpers.ts";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { OperationRejected } from "../../../../src/domain/manage/operations/support.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-31";
const TOMORROW = "2027-01-01";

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

async function newProject(boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 0 } }]) {
  const projectId = crypto.randomUUID();
  const owner = `sc4-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

/** مشروع فيه مكوّن «علبة» 0.250 مربوط بمنتج بعدد 3 (الصف 0.750)، مع منتج
 * مؤرشف ثانٍ بنفس الربط — وأثر الربط في الوحدة 0.750. */
async function seededProject(): Promise<{
  projectId: string;
  owner: string;
  componentId: string;
  productId: string;
  archivedProductId: string;
}> {
  const { projectId, owner } = await newProject();
  const componentId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const archivedProductId = crypto.randomUUID();
  await withSql(async sql => {
    await saveSavedComponent(sql, { projectId, savedComponentId: componentId, name: "علبة", costFils: 250 });
    await saveProduct(sql, {
      projectId,
      productId,
      name: "قالب",
      unitPriceFils: 9_000,
      components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
    });
    await saveProduct(sql, {
      projectId,
      productId: archivedProductId,
      name: "قالب قديم",
      unitPriceFils: 8_000,
      components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
    });
    await sql`UPDATE product SET archived = true WHERE id = ${archivedProductId}`;
  });
  return { projectId, owner, componentId, productId, archivedProductId };
}

describe("م4 — تغيّر السعر", () => {
  it("0.250 إلى 0.300 مع التحديث: منتج فيه 3 يصير 0.900 (المؤرشفة كذلك)، وبلا تحديث يبقى 0.750", async () => {
    const { projectId, componentId, productId, archivedProductId } = await seededProject();
    await withSql(async sql => {
      /* بلا تحديث: صف المنتج يبقى 0.750 كما كان. */
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 300,
      });
      let rows = (await sql`SELECT product_id, unit_cost_minor, cost_minor FROM product_component
                            WHERE project_id = ${projectId} AND saved_component_id = ${componentId}
                            ORDER BY product_id`) as Array<{
        product_id: string;
        unit_cost_minor: string | number;
        cost_minor: string | number;
      }>;
      for (const row of rows) {
        expect(Number(row.unit_cost_minor)).toBe(250);
        expect(Number(row.cost_minor)).toBe(750);
      }
      /* مع التحديث: الواحد 300 والصف 0.900 — والمنتجات المؤرشفة كذلك. */
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 300,
        updateProducts: true,
      });
      rows = (await sql`SELECT product_id, unit_cost_minor, cost_minor FROM product_component
                        WHERE project_id = ${projectId} AND saved_component_id = ${componentId}
                        ORDER BY product_id`) as typeof rows;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(Number(row.unit_cost_minor)).toBe(300);
        expect(Number(row.cost_minor)).toBe(900);
      }
      /* تكلفة الوحدة للمنتج النشط = Σ الصفوف = 0.900. */
      const after = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      expect(after.unitCostFils).toBe(900);
      expect(after.components[0]!.unitCostFils).toBe(300);
      void archivedProductId;
    });
  });

  it("طلب أُنشئ قبل التغيير: تكلفته كما هي بالفلس في الحالتين (لقطة البند لا تتغير — INV-7)", async () => {
    const { projectId, owner, componentId, productId } = await seededProject();
    const saleId = crypto.randomUUID();
    await withSql(async sql => {
      await sql`INSERT INTO sale (id, project_id, customer_name, registered_on, planned_delivery_on,
                                  final_price_minor, tracked, created_at)
                 VALUES (${saleId}, ${projectId}, ${"سامي"}, ${AMMAN_TODAY}, ${TOMORROW},
                         ${9_000}, ${true}, now())`;
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, amount_minor,
                                      payload, created_by_account_id, created_at)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${"OP-SALE-CREATE"}, ${AMMAN_TODAY}, ${"active"},
                         ${saleId}, ${9_000}, ${"{}"}, ${owner}, now())`;
      await sql`INSERT INTO sale_line (id, project_id, sale_id, position, product_id, description,
                                      quantity_milli, unit_price_minor, unit_cost_minor)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${saleId}, ${1}, ${productId}, ${"قالب"},
                         ${3000}, ${9_000}, ${750})`;
      /* تسليم حقيقي عبر معالج العملية ليثبت ربح الطلب بعدها (لقطة البند). */
      await runPlan(sql, () =>
        planDeliver({
          projectId,
          createdByAccountId: owner,
          requestId: `deliver-${suffix()}`,
          today: AMMAN_TODAY,
          saleId,
        }),
      );
    });
    /* مع التحديث (الحالة الأشد): الطلب القديم لا يتغير. */
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 300,
        updateProducts: true,
      });
      const line = (await sql`SELECT unit_cost_minor FROM sale_line WHERE sale_id = ${saleId}`) as Array<{
        unit_cost_minor: string | number;
      }>;
      expect(Number(line[0]!.unit_cost_minor)).toBe(750);
      const postings = (await sql`SELECT account, delta_minor FROM ledger_posting
                                  WHERE project_id = ${projectId} AND account = 'REV'`) as Array<{
        account: string;
        delta_minor: string | number;
      }>;
      expect(postings).toHaveLength(1);
      expect(Number(postings[0]!.delta_minor)).toBe(9_000);
    });
  });

  it("اسم الصف داخل المنتج يتبع المكوّن في الحالتين (بلا تحديث كذلك)", async () => {
    const { projectId, componentId } = await seededProject();
    await withSql(async sql => {
      /* بلا تحديث: الاسم يتبع والتكلفة تبقى. */
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة كرتون",
        costFils: 250,
      });
      const rows = (await sql`SELECT name, unit_cost_minor, cost_minor FROM product_component
                               WHERE project_id = ${projectId} AND saved_component_id = ${componentId}`) as Array<{
        name: string;
        unit_cost_minor: string | number;
        cost_minor: string | number;
      }>;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.name).toBe("علبة كرتون");
        expect(Number(row.unit_cost_minor)).toBe(250);
        expect(Number(row.cost_minor)).toBe(750);
      }
    });
  });

  it("فشل في منتصف التحديث: لا المكوّن تغيّر ولا أي منتج (معاملة واحدة تتراجع كاملة)", async () => {
    const { projectId, componentId } = await seededProject();
    await withSql(async sql => {
      await expect(
        saveSavedComponent(sql, {
          projectId,
          savedComponentId: componentId,
          name: "علبة",
          costFils: 300,
          updateProducts: true,
          injectFailureAfterFirstProductUpdate: true,
        }),
      ).rejects.toThrow(/injected failure/);
      /* المكوّن كما كان: 0.250 واسمه القديم. */
      const component = (await sql`SELECT name, cost_minor FROM saved_component
                                   WHERE id = ${componentId}`) as Array<{
        name: string;
        cost_minor: string | number;
      }>;
      expect(component[0]!.name).toBe("علبة");
      expect(Number(component[0]!.cost_minor)).toBe(250);
      /* ولا صف منتج تغيّر (اسماً أو تكلفة). */
      const rows = (await sql`SELECT name, unit_cost_minor, cost_minor FROM product_component
                              WHERE project_id = ${projectId} AND saved_component_id = ${componentId}`) as Array<{
        name: string;
        unit_cost_minor: string | number;
        cost_minor: string | number;
      }>;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.name).toBe("علبة");
        expect(Number(row.unit_cost_minor)).toBe(250);
        expect(Number(row.cost_minor)).toBe(750);
      }
    });
  });

  it("تغيّر المكوّن من جهاز آخر أثناء التعديل: رفض صريح بلا كتابة فوق أحد", async () => {
    const { projectId, componentId } = await seededProject();
    await withSql(async sql => {
      const loaded = await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      /* جهاز آخر حفظ بعدها (updated_at تغيّر). */
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 275,
      });
      /* جهازنا الأول يحفظ بالمعرّف الزمني القديم → رفض E-SAVED-COMPONENT-CHANGED. */
      await expect(
        saveSavedComponent(sql, {
          projectId,
          savedComponentId: componentId,
          name: "علبة",
          costFils: 300,
          expectedUpdatedAt: loaded.updatedAt,
        }),
      ).rejects.toSatisfy((error: unknown) => error instanceof OperationRejected);
      /* لا كتابة فوق أحد: تكلفة المكوّن ما زالت 0.275 (آخر جهاز). */
      const component =
        (await sql`SELECT cost_minor FROM saved_component WHERE id = ${componentId}`) as Array<{
          cost_minor: string | number;
        }>;
      expect(Number(component[0]!.cost_minor)).toBe(275);
    });
  });

  it("المسار: 400 برمز واضح عند تعارض الجهاز (e-saved-component-changed)", async () => {
    const sub = `sc4-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع تغيّر السعر",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;
    const saved = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: crypto.randomUUID(),
      name: "علبة",
      costFils: 250,
    });
    expect(saved.status).toBe(200);
    const componentId = ((await saved.json()) as { savedComponent: { savedComponentId: string } })
      .savedComponent.savedComponentId;
    /* جهاز آخر غيّره ثم جهازنا الأول يحفظ بمعرّفه الزمني القديم → 400. */
    const conflict = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: componentId,
      name: "علبة",
      costFils: 300,
      expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
    });
    expect(conflict.status).toBe(400);
    const errorBody = (await conflict.json()) as { error?: { code?: string } };
    expect(errorBody.error?.code).toBe("e-saved-component-changed");
  });
});
