/**
 * أمر «المكونات المحفوظة» (31/12/2026) — م3: اختيار المكوّن داخل المنتج.
 *
 * ما يملكه هذا الملف (قبول م3 حرفياً):
 *  - الصف المربوط: الخادم يقرأ الاسم وتكلفة الواحد من المكوّن نفسه، وتكلفة
 *    الصف = العدد × الواحد (بالضرب mulFilsByQuantityMilli الموجودة وحدها)؛
 *    «عميل يرسل تكلفة مزيّفة لصف مربوط: تُهمل» (يفشل قبل التغيير برفض
 *    الوحدة غير الموجودة/بإسقاط الصف).
 *  - القبول الرقمي: علبة 0.250 د (250 فلس) بعدد 3 (3000 milli) تعطي 0.750
 *    في الصف وفي تكلفة الوحدة وفي تكلفة طلب جديد (/sale-create).
 *  - الصف المربوط الموجود مسبقاً يحتفظ بتكلفته المخزنة عند حفظ المنتج لسبب
 *    آخر ولو تغيّر سعر المكوّن المحفوظ؛ وبحذف الصف واختياره من جديد يُعاد
 *    الربط بتكلفة المكوّن الحالية.
 *  - المكوّن نفسه مرتين في المنتج: يُدمج بجمع العدد في صف واحد.
 *  - معرّف مكوّن من مشروع آخر أو مجهول: رفض صريح — لا يُربط ولا يُشال.
 *  - قراءة product-draft بالصفوف المربوطة: الاسم وتكلفة الواحد وتكلفة
 *    الصف والوحدة كلها أرقام خادمية.
 *  - «احفظه في مكوناتي» (find-or-create): الجديد يُنشئ والموجود الفعّال
 *    بالاسم نفسه (بعد التطبيع) يُرجع كما هو ولا يُنشأ ثانٍ.
 *
 * Posture: Miniflare فوق PostgreSQL المعزول لكل ملف (كل الهجرات مطبقة —
 * 0059 منها). المال بالفلس؛ العدد بالألف (milli).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { saveSavedComponent } from "../application/manage/savedComponents.js";
import { saveProduct } from "../application/manage/products.js";
import { readProductDraft } from "../application/manage/productDraftRead.js";
import { findOrCreateSavedComponent } from "../application/manage/savedComponents.js";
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
  const owner = `sc3-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

describe("م3 — اختيار المكوّن داخل المنتج (الربط في الحفظ والقراءة)", () => {
  it("الصف المربوط: الخادم يقرأ الاسم والتكلفة من المكوّن، وتكلفة الصف = العدد × الواحد، والتكلفة المزيّفة من العميل تُهمل", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const component = await saveSavedComponent(sql, {
        projectId,
        savedComponentId: crypto.randomUUID(),
        name: "علبة",
        unitLabel: "كرتون",
        costFils: 250,
      });
      /* العميل يرسل معرّف المكوّن والعدد — وتكلفة مزيّفة (999) تُهمل حرفياً. */
      const saved = await saveProduct(sql, {
        projectId,
        productId: crypto.randomUUID(),
        name: "قالب",
        unitPriceFils: 9_000,
        components: [
          { savedComponentId: component.savedComponentId, quantityMilli: 3000, costFils: 999 },
          { name: "خشب", costFils: 12_000 },
        ],
      });
      /* القبول الرقمي: علبة 0.250 بعدد 3 → 0.750 في الصف وفي تكلفة الوحدة. */
      expect(saved.unitCostFils).toBe(750 + 12_000);
      const bound = saved.components.find(c => c.savedComponentId !== null)!;
      expect(bound.name).toBe("علبة");
      expect(bound.costFils).toBe(750);
      expect(bound.unitCostFils).toBe(250);
      expect(bound.quantityMilli).toBe(3000);
      const stored = (await sql`SELECT name, cost_minor, quantity_milli, unit_cost_minor, saved_component_id
                                FROM product_component WHERE project_id = ${projectId}`) as Array<{
        name: string;
        cost_minor: string | number;
        quantity_milli: number | string;
        unit_cost_minor: string | number;
        saved_component_id: string | null;
      }>;
      const storedBound = stored.find(r => r.saved_component_id !== null)!;
      expect(Number(storedBound.cost_minor)).toBe(750);
      expect(Number(storedBound.quantity_milli)).toBe(3000);
      expect(Number(storedBound.unit_cost_minor)).toBe(250);
      expect(storedBound.name).toBe("علبة");
    });
  });

  it("علبة 0.250 بعدد 3 تعطي 0.750 في تكلفة طلب جديد (/sale-create بالمسار الحقيقي)", async () => {
    const sub = `sc3-sale-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع الربط",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;
    const productId = crypto.randomUUID();
    const componentId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
    });
    const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
      requestId: `sale-${suffix()}`,
      lines: [{ productId, quantityMilli: 1000 }],
      plannedDeliveryOn: TOMORROW,
      customerName: "سامي",
    });
    expect(created.status).toBe(200);
    const saleId = ((await created.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
    await withSql(async sql => {
      const rows =
        (await sql`SELECT unit_cost_minor, components_snapshot FROM sale_line WHERE sale_id = ${saleId}`) as Array<{
          unit_cost_minor: string | number | null;
          components_snapshot: string | null;
        }>;
      expect(rows).toHaveLength(1);
      expect(Number(rows[0]!.unit_cost_minor)).toBe(750);
      expect(rows[0]!.components_snapshot).toBeNull();
    });
  });

  it("الصف المربوط الموجود مسبقاً يحتفظ بتكلفته المخزنة عند حفظ المنتج لسبب آخر، وبحذفه واختياره من جديد يُعاد الربط بتكلفة المكوّن الحالية", async () => {
    const { projectId } = await newProject();
    const productId = crypto.randomUUID();
    const componentId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      /* سعر المكوّن تغيّر (م4 وحده يحدّث المنتجات — هنا بلا تحديث). */
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 300,
      });
      /* حفظ المنتج لسبب آخر (تغيير الاسم) — الصف المربوط القائم يحتفظ
       * بتكلفته المخزنة: الواحد 250 والصف 0.750 كما كانت. */
      const kept = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب كبير",
        unitPriceFils: 10_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      const keptBound = kept.components.find(c => c.savedComponentId !== null)!;
      expect(keptBound.unitCostFils).toBe(250);
      expect(keptBound.costFils).toBe(750);
      /* بحذف الصف واختياره من جديد: ربط جديد بتكلفة المكوّن الحالية (300). */
      await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب كبير",
        unitPriceFils: 10_000,
        components: [],
      });
      const rebound = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب كبير",
        unitPriceFils: 10_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      const reboundBound = rebound.components.find(c => c.savedComponentId !== null)!;
      expect(reboundBound.unitCostFils).toBe(300);
      expect(reboundBound.costFils).toBe(900);
    });
  });

  it("المكوّن نفسه مرتين في المنتج: يُدمج بجمع العدد في صف واحد", async () => {
    const { projectId } = await newProject();
    const componentId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      const saved = await saveProduct(sql, {
        projectId,
        productId: crypto.randomUUID(),
        name: "قالب",
        unitPriceFils: 9_000,
        components: [
          { savedComponentId: componentId, quantityMilli: 1000 },
          { savedComponentId: componentId, quantityMilli: 2000 },
        ],
      });
      expect(saved.components.filter(c => c.savedComponentId !== null)).toHaveLength(1);
      const merged = saved.components[0]!;
      expect(merged.quantityMilli).toBe(3000);
      expect(merged.costFils).toBe(750);
      expect(saved.unitCostFils).toBe(750);
    });
  });

  it("معرّف مكوّن من مشروع آخر أو مجهول: رفض صريح — لا يُربط ولا يُشال بصمت", async () => {
    const { projectId: projectA } = await newProject();
    const { projectId: projectB } = await newProject();
    await withSql(async sql => {
      const foreign = await saveSavedComponent(sql, {
        projectId: projectB,
        savedComponentId: crypto.randomUUID(),
        name: "علبة",
        costFils: 250,
      });
      await expect(
        saveProduct(sql, {
          projectId: projectA,
          productId: crypto.randomUUID(),
          name: "منتج",
          unitPriceFils: 5_000,
          components: [{ savedComponentId: foreign.savedComponentId, quantityMilli: 1000 }],
        }),
      ).rejects.toSatisfy((error: unknown) => error instanceof OperationRejected);
      await expect(
        saveProduct(sql, {
          projectId: projectA,
          productId: crypto.randomUUID(),
          name: "منتج",
          unitPriceFils: 5_000,
          components: [{ savedComponentId: crypto.randomUUID(), quantityMilli: 1000 }],
        }),
      ).rejects.toSatisfy((error: unknown) => error instanceof OperationRejected);
      /* صف مربوط بعدد غير صالح: رفض أيضاً (لا إسقاط بصمت). */
      await expect(
        saveProduct(sql, {
          projectId: projectA,
          productId: crypto.randomUUID(),
          name: "منتج",
          unitPriceFils: 5_000,
          components: [{ savedComponentId: foreign.savedComponentId, quantityMilli: 0 }],
        }),
      ).rejects.toSatisfy((error: unknown) => error instanceof OperationRejected);
    });
  });

  it("product-draft بالصفوف المربوطة: الاسم وتكلفة الواحد وتكلفة الصف والوحدة كلها أرقام خادمية", async () => {
    const { projectId } = await newProject();
    const componentId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      const draft = await readProductDraft(sql, projectId, {
        components: [
          { savedComponentId: componentId, quantityMilli: 3000 },
          { name: "خشب", costFils: 12_000 },
          /* صف حر ناقص — يُشال عند الحفظ فلا يدخل الـΣ هنا أيضاً. */
          { name: "  ", costFils: 5_000 },
        ],
      });
      expect(draft.unitCostFils).toBe(750 + 12_000);
      expect(draft.unitCostText).toBe("12.750");
      expect(draft.boundRows).toHaveLength(1);
      expect(draft.boundRows[0]!.savedComponentId).toBe(componentId);
      expect(draft.boundRows[0]!.name).toBe("علبة");
      expect(draft.boundRows[0]!.unitCostFils).toBe(250);
      expect(draft.boundRows[0]!.rowCostFils).toBe(750);
      expect(draft.boundRows[0]!.rowCostText).toBe("0.750");
      /* معرّف مجهول/غريب في المسودة: يُهمل ولا يسهم بشيء. */
      const draftUnknown = await readProductDraft(sql, projectId, {
        components: [
          { savedComponentId: componentId, quantityMilli: 1000 },
          { savedComponentId: crypto.randomUUID(), quantityMilli: 1000 },
        ],
      });
      expect(draftUnknown.unitCostFils).toBe(250);
      expect(draftUnknown.boundRows).toHaveLength(1);
    });
  });

  it("«احفظه في مكوناتي» (find-or-create): الجديد يُنشئ، والموجود الفعّال بالاسم نفسه بعد التطبيع يُرجع كما هو ولا يُنشأ ثانٍ", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const firstId = crypto.randomUUID();
      const created = await findOrCreateSavedComponent(sql, {
        projectId,
        savedComponentId: firstId,
        name: "خشب",
        costFils: 12_000,
      });
      expect(created.savedComponentId).toBe(firstId);
      expect(created.costFils).toBe(12_000);
      /* الاسم نفسه بعد التطبيع («خَشب» بالتشكيل ≡ «خشب»): الموجود يُرجع كما هو. */
      const existing = await findOrCreateSavedComponent(sql, {
        projectId,
        savedComponentId: crypto.randomUUID(),
        name: "خَشب",
        costFils: 99_999,
      });
      expect(existing.savedComponentId).toBe(firstId);
      expect(existing.name).toBe("خشب");
      expect(existing.costFils).toBe(12_000);
      const rows = (await sql`SELECT id FROM saved_component WHERE project_id = ${projectId}`) as Array<{
        id: string;
      }>;
      expect(rows).toHaveLength(1);
    });
  });
});

describe("ت1 — تكلفة المسودة تطابق المحفوظ (تصحيحات مراجعة PR #501)", () => {
  /** المشهد المشترك: مكوّن 0.250 مربوط بعدد 3 في منتج (المخزن 0.750)، ثم
   * تغيّر سعره إلى 0.300 بخيار «عدّل المكوّن وحده» (م4 وحده يحدّث
   * المنتجات) — ما يعرضه المحرر يجب أن يساوي ما يُحفظ بالفلس. */
  async function priceChangedScene() {
    const { projectId } = await newProject();
    const productId = crypto.randomUUID();
    const componentId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 250,
      });
      await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: componentId,
        name: "علبة",
        costFils: 300,
      });
    });
    return { projectId, productId, componentId };
  }

  it("صف قديم بعد تغيّر السعر: المسودة والمعروض والحفظ كلها بالتكلفة المخزنة (0.250/0.750)، ومعرّف منتج من مشروع آخر لا يكشف شيئاً", async () => {
    const { projectId, productId, componentId } = await priceChangedScene();
    const { projectId: otherProjectId } = await newProject();
    await withSql(async sql => {
      const draft = await readProductDraft(sql, projectId, {
        productId,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      expect(draft.boundRows[0]!.unitCostFils).toBe(250);
      expect(draft.boundRows[0]!.unitCostText).toBe("0.250");
      expect(draft.boundRows[0]!.rowCostFils).toBe(750);
      expect(draft.unitCostFils).toBe(750);
      const saved = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000 }],
      });
      expect(saved.components.find(c => c.savedComponentId !== null)!.costFils).toBe(750);
      /* معرّف منتج من مشروع آخر (أو مجهول) في المسودة: لا يكشف شيئاً — لا
       * صفوف مخزنة تُرى فيصرف السعر الحالي في الحالتين على السواء. */
      const foreignProduct = crypto.randomUUID();
      await saveProduct(sql, {
        projectId: otherProjectId,
        productId: foreignProduct,
        name: "قالب غريب",
        unitPriceFils: 1_000,
        components: [],
      });
      const draftForeign = await readProductDraft(sql, projectId, {
        productId: foreignProduct,
        components: [{ savedComponentId: componentId, quantityMilli: 1000 }],
      });
      const draftUnknown = await readProductDraft(sql, projectId, {
        productId: crypto.randomUUID(),
        components: [{ savedComponentId: componentId, quantityMilli: 1000 }],
      });
      expect(draftForeign.boundRows[0]!.unitCostFils).toBe(300);
      expect(draftUnknown.boundRows[0]!.unitCostFils).toBe(300);
    });
  });

  it("صف جديد (مكوّن لم يُربط بالمنتج بعد): المسودة والحفظ بالسعر الحالي", async () => {
    const { projectId, productId } = await priceChangedScene();
    const secondId = crypto.randomUUID();
    await withSql(async sql => {
      await saveSavedComponent(sql, {
        projectId,
        savedComponentId: secondId,
        name: "كرتون",
        costFils: 400,
      });
      const draft = await readProductDraft(sql, projectId, {
        productId,
        components: [{ savedComponentId: secondId, quantityMilli: 2000 }],
      });
      expect(draft.boundRows[0]!.unitCostFils).toBe(400);
      expect(draft.boundRows[0]!.rowCostFils).toBe(800);
      const saved = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: secondId, quantityMilli: 2000 }],
      });
      expect(saved.components.find(c => c.savedComponentId !== null)!.costFils).toBe(800);
    });
  });

  it("صف حُذف ثم اختير من جديد قبل الحفظ (علامة الاختيار الحديث): المسودة والحفظ بالسعر الحالي في حفظ واحد", async () => {
    const { projectId, productId, componentId } = await priceChangedScene();
    await withSql(async sql => {
      const draft = await readProductDraft(sql, projectId, {
        productId,
        components: [{ savedComponentId: componentId, quantityMilli: 3000, newlyChosen: true }],
      });
      expect(draft.boundRows[0]!.unitCostFils).toBe(300);
      expect(draft.boundRows[0]!.rowCostFils).toBe(900);
      /* حفظ واحد بعد حذف الصف واختياره من جديد داخل المحرر — بلا حفظ
       * وسيط: العلامة تجعل الربط جديداً بالسعر الحالي (لا المخزن). */
      const saved = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 3000, newlyChosen: true }],
      });
      const bound = saved.components.find(c => c.savedComponentId !== null)!;
      expect(bound.unitCostFils).toBe(300);
      expect(bound.costFils).toBe(900);
    });
  });

  it("صف قديم زاد عدده: المسودة والحفظ بالتكلفة المخزنة للواحد (250 × 5 = 1250)", async () => {
    const { projectId, productId, componentId } = await priceChangedScene();
    await withSql(async sql => {
      const draft = await readProductDraft(sql, projectId, {
        productId,
        components: [{ savedComponentId: componentId, quantityMilli: 5000 }],
      });
      expect(draft.boundRows[0]!.unitCostFils).toBe(250);
      expect(draft.boundRows[0]!.rowCostFils).toBe(1250);
      expect(draft.unitCostFils).toBe(1250);
      const saved = await saveProduct(sql, {
        projectId,
        productId,
        name: "قالب",
        unitPriceFils: 9_000,
        components: [{ savedComponentId: componentId, quantityMilli: 5000 }],
      });
      expect(saved.components.find(c => c.savedComponentId !== null)!.costFils).toBe(1250);
    });
  });
});
