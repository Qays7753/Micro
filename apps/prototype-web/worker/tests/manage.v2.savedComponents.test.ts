/**
 * أمر «المكونات المحفوظة» (31/12/2026) — م1: الجدول والقراءة والكتابة.
 *
 * ما يملكه هذا الملف (قبول م1 حرفياً):
 *  - منتجات قديمة بلا الأعمدة الجديدة: التكلفة والقائمة وإنشاء الطلب كما
 *    كانت بالفلس (المسار الحقيقي: setup ثم حفظ منتج بمكونات حرة ثم
 *    /sale-create بسطر منتج — unit_cost_minor = Σ المكوّات كما اليوم).
 *  - الجدول الجديد عبر ترحيل 0059 (إضافة محضة): قائمة المكوّنات المحفوظة
 *    مع عدد المنتجات التي تستعمل كل واحد (عدّ DISTINCT للمنتجات)، والحفظ
 *    (المعرّف من العميل — إعادة الإرسال لا تنشئ نسخة ثانية)، والأرشفة
 *    وإلغاؤها.
 *  - الاسم نفسه بعد التطبيع العربي لا يتكرر بين الفعّالة: خطأ واضح على
 *    حقل الاسم، محمي من طلبين متزامنين (فهرس فريد جزئي على القاعدة).
 *  - كل استعلام محصور بالمشروع: معرّف من مشروع آخر = 404 مثل غير الموجود
 *    (R-24 عبر projectWrite/projectRead على المسار، والمباشر عبر الوجه).
 *
 * Posture: Miniflare فوق PostgreSQL المعزول لكل ملف (كل الهجرات مطبقة —
 * 0059 منها). المال بالفلس الصحيح؛ «علبة 0.250 د» = 250 فلس.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import {
  normalizeSavedComponentName,
  validateSavedComponentForm,
} from "../../../../src/domain/manage/savedComponents.js";
import {
  listSavedComponents,
  saveSavedComponent,
  setSavedComponentArchived,
  SavedComponentNotFound,
  type SavedComponentListItem,
} from "../application/manage/savedComponents.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";
import { OperationRejected } from "../../../../src/domain/manage/operations/support.js";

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

/** A request-scoped single-connection client, always released. */
async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** A project set up through the real composition (§13 default: one cash box). */
async function newProject(boxes: SetupBoxSlot[] = [{ kind: "cash", opening: { openingFils: 0 } }]) {
  const projectId = crypto.randomUUID();
  const owner = `sc1-owner-${suffix()}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

/** A saved component through the real application handler. */
async function addComponent(
  sql: postgres.Sql,
  projectId: string,
  input: { name: string; costFils: number; unit?: string; savedComponentId?: string },
): Promise<SavedComponentListItem> {
  return saveSavedComponent(sql, {
    projectId,
    savedComponentId: input.savedComponentId ?? crypto.randomUUID(),
    name: input.name,
    ...(input.unit === undefined ? {} : { unitLabel: input.unit }),
    costFils: input.costFils,
  });
}

/** The name-duplicate rejection (OperationRejected E-SAVED-COMPONENT-NAME). */
function isNameTaken(error: unknown): boolean {
  return (
    error instanceof OperationRejected &&
    error.code === "E-SAVED-COMPONENT-NAME" &&
    (error.details as { field?: string } | undefined)?.field === "name"
  );
}

describe("م1 — الجدول والقراءة والكتابة (saved_component + الترحيل 0059)", () => {
  it("التطبيع العربي للاسم: الهمزات والتاء المربوطة والألف المقصورة والياء، والتشكيل والتطويل والمسافات والأرقام", () => {
    expect(normalizeSavedComponentName("أرز")).toBe(normalizeSavedComponentName("ارز"));
    expect(normalizeSavedComponentName("إربد")).toBe(normalizeSavedComponentName("اربد"));
    expect(normalizeSavedComponentName("علبه")).toBe(normalizeSavedComponentName("علبة"));
    expect(normalizeSavedComponentName("سمني")).toBe(normalizeSavedComponentName("سمنى"));
    expect(normalizeSavedComponentName("متـّـا")).toBe(normalizeSavedComponentName("متا"));
    expect(normalizeSavedComponentName("كوب   كبير")).toBe(normalizeSavedComponentName("كوب كبير"));
    expect(normalizeSavedComponentName("٣ أكياس")).toBe(normalizeSavedComponentName("3 اكياس"));
    /* idempotent */
    expect(normalizeSavedComponentName(normalizeSavedComponentName("عبّة"))).toBe(
      normalizeSavedComponentName("عبة"),
    );
  });

  it("تحقق النموذج: الاسم إجباري (E-NAME-REQUIRED) والتكلفة إجبارية صحيحة ≥ 0 (E-COST-REQUIRED) والوحدة اختيارية مقصوصة", () => {
    expect(validateSavedComponentForm({ name: " علبة ", costFils: 250, unitLabel: " كرتون " })).toEqual({
      name: "علبة",
      unitLabel: "كرتون",
      costFils: 250,
    });
    expect(() => validateSavedComponentForm({ name: "", costFils: 250 })).toThrow(OperationRejected);
    expect(() => validateSavedComponentForm({ name: "علبة", costFils: 12.5 })).toThrow(OperationRejected);
    expect(() => validateSavedComponentForm({ name: "علبة", costFils: -1 })).toThrow(OperationRejected);
    expect(() => validateSavedComponentForm({ name: "علبة" })).toThrow(OperationRejected);
    expect(validateSavedComponentForm({ name: "علبة", costFils: 0 })).toEqual({
      name: "علبة",
      unitLabel: undefined,
      costFils: 0,
    });
  });

  it("منتجات قديمة بلا الأعمدة الجديدة: القائمة والتكلفة وإنشاء الطلب كما كانت بالفلس (المسار الحقيقي)", async () => {
    const sub = `sc1-old-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع المكوّنات",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    const saved = await apiPost(worker, session.cookieHeader, "/api/manage-v2/products", {
      productId: crypto.randomUUID(),
      name: "منسف",
      unitLabel: "صينية",
      unitPriceFils: 25_000,
      components: [
        { name: "لحم", costFils: 18_000 },
        { name: "رز", costFils: 2_500 },
      ],
    });
    expect(saved.status).toBe(200);
    const productId = ((await saved.json()) as { product: { productId: string } }).product.productId;

    const list = await apiGet(worker, session.cookieHeader, "/api/manage-v2/products");
    expect(list.status).toBe(200);
    const listing = (await list.json()) as { active: Array<{ unitCostFils: number | null }> };
    expect(listing.active[0]!.unitCostFils).toBe(20_500);

    const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
      requestId: `sale-${suffix()}`,
      lines: [{ productId, quantityMilli: 3000 }],
      plannedDeliveryOn: TOMORROW,
      customerName: "سامي",
    });
    expect(created.status).toBe(200);
    const saleId = ((await created.json()) as { result: { data: { saleId: string } } }).result.data.saleId;

    await withSql(async sql => {
      const rows = (await sql`SELECT quantity_milli, unit_cost_minor, components_snapshot
                               FROM sale_line WHERE sale_id = ${saleId}`) as Array<{
        quantity_milli: number | string;
        unit_cost_minor: number | string | null;
        components_snapshot: string | null;
      }>;
      expect(rows).toHaveLength(1);
      expect(Number(rows[0]!.quantity_milli)).toBe(3000);
      expect(rows[0]!.unit_cost_minor === null ? null : Number(rows[0]!.unit_cost_minor)).toBe(20_500);
      expect(rows[0]!.components_snapshot).toBeNull();
    });
  });

  it("حفظ مكون محفوظ وقراءته: القائمة (الاسم والتكلفة والوحدة والأرشفة) وعدد المنتجات المستعملة", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const box = await addComponent(sql, projectId, { name: "علبة", costFils: 250, unit: "كرتون" });
      await addComponent(sql, projectId, { name: "رز", costFils: 2_500 });
      let listing = await listSavedComponents(sql, projectId);
      expect(listing.active).toHaveLength(2);
      expect(listing.archived).toHaveLength(0);
      expect(listing.active[0]!.name).toBe("علبة");
      expect(listing.active[0]!.costFils).toBe(250);
      expect(listing.active[0]!.unitLabel).toBe("كرتون");
      expect(listing.active[0]!.archived).toBe(false);
      expect(listing.active[0]!.usageCount).toBe(0);

      /* عدد المنتجات المستعملة: منتجان مختلفان = 2؛ وصفان في منتج واحد = 1. */
      const p1 = crypto.randomUUID();
      const p2 = crypto.randomUUID();
      await sql`INSERT INTO product (id, project_id, name, unit_price_minor, archived, created_at, updated_at)
                 VALUES (${p1}, ${projectId}, ${"كيك"}, ${5_000}, ${false}, now(), now())`;
      await sql`INSERT INTO product (id, project_id, name, unit_price_minor, archived, created_at, updated_at)
                 VALUES (${p2}, ${projectId}, ${"كيك 2"}, ${6_000}, ${false}, now(), now())`;
      await sql`INSERT INTO product_component (id, project_id, product_id, name, cost_minor, position, saved_component_id, quantity_milli, unit_cost_minor)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${p1}, ${"علبة"}, ${250}, ${1}, ${box.savedComponentId}, ${1000}, ${250})`;
      await sql`INSERT INTO product_component (id, project_id, product_id, name, cost_minor, position, saved_component_id, quantity_milli, unit_cost_minor)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${p1}, ${"علبة"}, ${250}, ${2}, ${box.savedComponentId}, ${2000}, ${250})`;
      await sql`INSERT INTO product_component (id, project_id, product_id, name, cost_minor, position, saved_component_id, quantity_milli, unit_cost_minor)
                 VALUES (${crypto.randomUUID()}, ${projectId}, ${p2}, ${"علبة"}, ${250}, ${1}, ${box.savedComponentId}, ${1000}, ${250})`;

      listing = await listSavedComponents(sql, projectId);
      expect(listing.active.find(c => c.name === "علبة")!.usageCount).toBe(2);
      expect(listing.active.find(c => c.name === "رز")!.usageCount).toBe(0);

      /* الأرشفة وإلغاؤها: المؤرشف في قسمه ويرجع بالإلغاء. */
      const archived = await setSavedComponentArchived(sql, {
        projectId,
        savedComponentId: box.savedComponentId,
        archived: true,
      });
      expect(archived.archived).toBe(true);
      listing = await listSavedComponents(sql, projectId);
      expect(listing.active.find(c => c.name === "علبة")).toBeUndefined();
      expect(listing.archived.find(c => c.name === "علبة")!.usageCount).toBe(2);
      const back = await setSavedComponentArchived(sql, {
        projectId,
        savedComponentId: box.savedComponentId,
        archived: false,
      });
      expect(back.archived).toBe(false);
    });
  });

  it("إعادة إرسال المعرّف نفسه لا تنشئ نسخة ثانية (idempotent بالمعرّف من العميل)", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const id = crypto.randomUUID();
      const first = await saveSavedComponent(sql, {
        projectId,
        savedComponentId: id,
        name: "علبة",
        costFils: 250,
      });
      const second = await saveSavedComponent(sql, {
        projectId,
        savedComponentId: id,
        name: "علبة",
        costFils: 300,
      });
      expect(second.savedComponentId).toBe(id);
      const rows = (await sql`SELECT id FROM saved_component WHERE project_id = ${projectId}`) as Array<{
        id: string;
      }>;
      expect(rows).toHaveLength(1);
      const listing = await listSavedComponents(sql, projectId);
      expect(listing.active[0]!.costFils).toBe(300);
      expect(first.savedComponentId).toBe(second.savedComponentId);
    });
  });

  it("الاسم نفسه بعد التطبيع العربي لا يتكرر بين الفعّالة — خطأ واضح على حقل الاسم", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      await addComponent(sql, projectId, { name: "أرز", costFils: 2_500 });
      await expect(addComponent(sql, projectId, { name: "ارز", costFils: 2_600 })).rejects.toSatisfy(
        isNameTaken,
      );
      /* تحديث المكوّن نفسه إلى اسمه المطابق نفسه ليس تكراراً (المعرّف نفسه). */
      const rows =
        (await sql`SELECT id, name, cost_minor FROM saved_component WHERE project_id = ${projectId}`) as Array<{
          id: string;
          name: string;
          cost_minor: string | number;
        }>;
      expect(rows).toHaveLength(1);
      expect(rows[0]!.name).toBe("أرز");
      expect(Number(rows[0]!.cost_minor)).toBe(2_500);
      /* إعادة تسمية مكوّن فعّال إلى اسم فعّال آخر: الرفض نفسه على حقل الاسم. */
      await addComponent(sql, projectId, { name: "كوب", costFils: 100 });
      const riceId = rows[0]!.id;
      await expect(
        saveSavedComponent(sql, {
          projectId,
          savedComponentId: riceId,
          name: "كوب",
          costFils: 2_500,
        }),
      ).rejects.toSatisfy(isNameTaken);
    });
  });

  it("الاسم نفسه بين الفعّالة محمي من طلبين متزامنين: واحد فقط ينجح والآخر خطأ الاسم", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const first = addComponent(sql, projectId, { name: "علبة", costFils: 250 });
      const second = addComponent(sql, projectId, { name: "عَلبة", costFils: 300 });
      const results = await Promise.allSettled([first, second]);
      const rejected = results.filter(r => r.status === "rejected");
      const fulfilled = results.filter(r => r.status === "fulfilled");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const reason = (rejected[0] as PromiseRejectedResult).reason;
      expect(isNameTaken(reason)).toBe(true);
      const rows = (await sql`SELECT id FROM saved_component WHERE project_id = ${projectId}`) as Array<{
        id: string;
      }>;
      expect(rows).toHaveLength(1);
    });
  });

  it("المؤرشف لا يحجز الاسم: أرشفة ثم إنشاء المكوّن نفس الاسم يُقبل", async () => {
    const { projectId } = await newProject();
    await withSql(async sql => {
      const box = await addComponent(sql, projectId, { name: "علبة", costFils: 250 });
      await setSavedComponentArchived(sql, {
        projectId,
        savedComponentId: box.savedComponentId,
        archived: true,
      });
      const again = await addComponent(sql, projectId, { name: "علبة", costFils: 300 });
      expect(again.archived).toBe(false);
      const listing = await listSavedComponents(sql, projectId);
      expect(listing.active).toHaveLength(1);
      expect(listing.archived).toHaveLength(1);
    });
  });

  it("كل استعلام محصور بالمشروع: معرّف من مشروع آخر 404 مثل غير الموجود، والقائمة لا تراه", async () => {
    const { projectId: projectA } = await newProject();
    const { projectId: projectB } = await newProject();
    await withSql(async sql => {
      const foreign = await addComponent(sql, projectB, { name: "علبة", costFils: 250 });
      const listing = await listSavedComponents(sql, projectA);
      expect(listing.active).toHaveLength(0);
      expect(listing.archived).toHaveLength(0);
      await expect(
        setSavedComponentArchived(sql, {
          projectId: projectA,
          savedComponentId: foreign.savedComponentId,
          archived: true,
        }),
      ).rejects.toBeInstanceOf(SavedComponentNotFound);
      await expect(
        saveSavedComponent(sql, {
          projectId: projectA,
          savedComponentId: foreign.savedComponentId,
          name: "سرقة",
          costFils: 1,
        }),
      ).rejects.toBeInstanceOf(SavedComponentNotFound);
      /* rows stay intact in their own project */
      const rows = (await sql`SELECT id FROM saved_component WHERE project_id = ${projectB}`) as Array<{
        id: string;
      }>;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toBeTruthy();
    });

    /* المسار: مستخدمان بمشروعين — أرشفة معرّف مشروع الآخر ترجع 404. */
    const subA = `sc1-a-${suffix()}`;
    const sessionA = await signInAs(worker, { sub: subA, email: `${subA}@example.com` });
    const setupA = await apiPost(worker, sessionA.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع أ",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setupA.status).toBe(200);
    const subB = `sc1-b-${suffix()}`;
    const sessionB = await signInAs(worker, { sub: subB, email: `${subB}@example.com` });
    const setupB = await apiPost(worker, sessionB.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع ب",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setupB.status).toBe(200);
    const savedB = await apiPost(worker, sessionB.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: crypto.randomUUID(),
      name: "علبة",
      costFils: 250,
    });
    expect(savedB.status).toBe(200);
    const componentBId = ((await savedB.json()) as { savedComponent: { savedComponentId: string } })
      .savedComponent.savedComponentId;
    const foreignArchive = await apiPost(
      worker,
      sessionA.cookieHeader,
      "/api/manage-v2/saved-components/archive",
      {
        savedComponentId: componentBId,
        archived: true,
      },
    );
    expect(foreignArchive.status).toBe(404);
    const listA = await apiGet(worker, sessionA.cookieHeader, "/api/manage-v2/saved-components");
    expect(listA.status).toBe(200);
    expect(((await listA.json()) as { active: unknown[] }).active).toHaveLength(0);
  });

  it("المسار: الحفظ عبر /saved-components يرجع الشكل نفسه والاسم المكرر 400 على حقل الاسم", async () => {
    const sub = `sc1-route-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع المسار",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    const id = crypto.randomUUID();
    const saved = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: id,
      name: "علبة",
      unitLabel: "كرتون",
      costFils: 250,
    });
    expect(saved.status).toBe(200);
    const shape = ((await saved.json()) as { savedComponent: Record<string, unknown> }).savedComponent;
    expect(shape).toMatchObject({
      savedComponentId: id,
      name: "علبة",
      unitLabel: "كرتون",
      costFils: 250,
      archived: false,
      usageCount: 0,
    });
    const dup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: crypto.randomUUID(),
      name: "عَلبة",
      costFils: 300,
    });
    expect(dup.status).toBe(400);
    const errorBody = (await dup.json()) as { error?: { code?: string; details?: { field?: string } } };
    expect(errorBody.error?.code).toBe("e-saved-component-name");
    expect(errorBody.error?.details?.field).toBe("name");
    /* نموذج ناقص: اسم فارغ → 400 (شكل الإدخال §11). */
    const bad = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: crypto.randomUUID(),
      name: "   ",
      costFils: 300,
    });
    expect(bad.status).toBe(400);
  });

  it("ت2 (تصحيحات مراجعة PR #501) — إلغاء الأرشفة باسم محجوز: 400 بالرمز E-SAVED-COMPONENT-NAME لا 500، ولا كتابة فوق أحد", async () => {
    const sub = `sc1-t2-${suffix()}`;
    const session = await signInAs(worker, { sub, email: `${sub}@example.com` });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `setup-${suffix()}`,
      projectName: "مشروع التسوية",
      boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
    });
    expect(setup.status).toBe(200);
    /* مكوّن «علبة» يُؤرشف ثم يُنشأ مكوّن فعّال جديد بالاسم نفسه — المحجوز. */
    const archivedId = crypto.randomUUID();
    const first = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: archivedId,
      name: "علبة",
      costFils: 250,
    });
    expect(first.status).toBe(200);
    const archive = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components/archive", {
      savedComponentId: archivedId,
      archived: true,
    });
    expect(archive.status).toBe(200);
    const active = await apiPost(worker, session.cookieHeader, "/api/manage-v2/saved-components", {
      savedComponentId: crypto.randomUUID(),
      name: "علبة",
      costFils: 300,
    });
    expect(active.status).toBe(200);
    /* إلغاء أرشفة المؤرشف والاسم محجوز: 400 واضح بالرمز نفسه — لا 500. */
    const unarchive = await apiPost(
      worker,
      session.cookieHeader,
      "/api/manage-v2/saved-components/archive",
      { savedComponentId: archivedId, archived: false },
    );
    expect(unarchive.status).toBe(400);
    const body = (await unarchive.json()) as { error?: { code?: string; details?: { field?: string } } };
    expect(body.error?.code).toBe("e-saved-component-name");
    expect(body.error?.details?.field).toBe("name");
    /* ولا كتابة فوق أحد: المؤرشف مؤرشف والفعّال فعّال كما كانا. */
    const listing = (await (
      await apiGet(worker, session.cookieHeader, "/api/manage-v2/saved-components")
    ).json()) as { active: unknown[]; archived: unknown[] };
    expect(listing.active).toHaveLength(1);
    expect(listing.archived).toHaveLength(1);
  });
});
