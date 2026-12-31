/**
 * أمر «المكونات المحفوظة» (31/12/2026 — م1): المكوّن المحفوظ على جانب
 * العامل — كتابات الجدول المباشرة، لا عمليات ولا قيود (R-17: مثل المنتج
 * تماماً — «كتابة مباشرة، بلا عملية ولا قيد مالي ولا مخزون ولا كميات
 * متبقية»).
 *
 * حدود الثقة (نمط products.ts نفسه):
 *  - كل استعلام محصور بـ project_id؛ معرّف من مشروع آخر لا يُؤكد وجوده —
 *    SavedComponentNotFound → 404 عند المسار (وضعية R-24: لا يختلف عن
 *    غير الموجود).
 *  - المعرّف يولّده العميل (R-25 بنمط حفظ المنتج): إعادة الإرسال بالمعرّف
 *    نفسه تحدّث الصف نفسه بلا نسخة ثانية — idempotent بالبناء.
 *  - تفرد الاسم بين الفعّالة بعد التطبيع العربي يُحرس على القاعدة نفسها:
 *    فهرس فريد جزئي manage_v2_saved_component_active_name_unique على
 *    (project_id, name_norm) WHERE NOT archived — الحماية من ططلبين
 *    متزامنين بلا شرطة تطبيق؛ خرقه يُحوَّل إلى رفض واضح على حقل الاسم
 *    (E-SAVED-COMPONENT-NAME). المؤرشف لا يحجز الاسم (الفهرس جزئي).
 *  - عدد المنتجات التي تستعمل كل مكوّن: COUNT(DISTINCT product_id) لصفوف
 *    الربط في product_component (منتجاتها المؤرشفة مشمولة — تحديثها عند
 *    تغيّر السعر مطلوب كذلك في م4).
 */
import type postgres from "postgres";
import {
  normalizeSavedComponentName,
  validateSavedComponentForm,
} from "../../../../../src/domain/manage/savedComponents.js";
import { mulFilsByQuantityMilli } from "../../../../../src/domain/manage/money/index.js";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";

/** A save's caller-provided shape (route body or test). */
export interface SavedComponentSaveInput {
  projectId: string;
  /** The client-generated UUID: create (new id) or update (existing id). */
  savedComponentId: unknown;
  name: unknown;
  unitLabel?: unknown;
  costFils: unknown;
  /* م4 (أمر «المكونات المحفوظة»): خيار «عدّله وحدّث المنتجات» — إعادة
   * حساب unit_cost_minor وcost_minor لكل صف مربوط (منتجات مؤرشفة
   * مشمولة) في معاملة الحفظ نفسها. */
  updateProducts?: boolean;
  /** م4: التحقق من «تغيّر المكوّن من جهاز آخر» — ISO timestamp كما حُمّل
   * قبل التعديل؛ اختلافه عن المخزن داخل القفل رفض صريح بلا كتابة فوقه. */
  expectedUpdatedAt?: string;
  /** Test hook (نمط M2.12): فشل مزروع بعد أول صف منتج مُحدَّث — المعاملة
   * كلها تتراجع فلا يتغيّر المكوّن ولا أي منتج. */
  injectFailureAfterFirstProductUpdate?: boolean;
}

/** One listed saved component — every figure computed here (D-5). */
export interface SavedComponentListItem {
  savedComponentId: string;
  name: string;
  unitLabel: string | null;
  costFils: number;
  archived: boolean;
  /** عدد المنتجات التي تستعمل المكوّن (صفوف الربط، منتجات مؤرشفة مشمولة). */
  usageCount: number;
  /** ISO timestamp — للكشف عن «تغيّر المكوّن من جهاز آخر» عند الحفظ (م4). */
  updatedAt: string;
}

/** The §11-style code for a component id that is not this project's — mapped
 * to the route's 404 (the R-24 posture). */
export class SavedComponentNotFound extends Error {
  readonly code = "E-SAVED-COMPONENT-NOT-FOUND";
  constructor() {
    super("SavedComponentNotFound");
  }
}

function requireSavedComponentId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new OperationRejected("E-AMOUNT");
  }
  return value;
}

/** A row's storage shape. */
interface SavedComponentRow {
  id: string;
  name: string;
  unit: string | null;
  cost_minor: string | number;
  archived: boolean;
  updated_at: Date | string;
}

/** قائمة المكوّنات المحفوظة (الفعّالة والمؤرشفة) مع عدد المنتجات لكل واحد. */
export async function listSavedComponents(
  sql: postgres.Sql,
  projectId: string,
): Promise<{ active: SavedComponentListItem[]; archived: SavedComponentListItem[] }> {
  const rows = (await sql`
    SELECT id, name, unit, cost_minor, archived, updated_at FROM saved_component
    WHERE project_id = ${projectId}
    ORDER BY archived, created_at, id`) as SavedComponentRow[];
  const usage = (await sql`
    SELECT saved_component_id, COUNT(DISTINCT product_id)::int AS n FROM product_component
    WHERE project_id = ${projectId} AND saved_component_id IS NOT NULL
    GROUP BY saved_component_id`) as Array<{ saved_component_id: string; n: number }>;
  const usageOf = new Map(usage.map(u => [String(u.saved_component_id), Number(u.n)]));
  const toListItem = (row: SavedComponentRow): SavedComponentListItem => ({
    savedComponentId: String(row.id),
    name: String(row.name),
    unitLabel: row.unit === null ? null : String(row.unit),
    costFils: Number(row.cost_minor),
    archived: Boolean(row.archived),
    usageCount: usageOf.get(String(row.id)) ?? 0,
    updatedAt: new Date(row.updated_at).toISOString(),
  });
  return {
    active: rows.filter(r => !r.archived).map(toListItem),
    archived: rows.filter(r => r.archived).map(toListItem),
  };
}

/** خرق تفرد الاسم الفعّالة (فهرس القاعدة الجزئي) → رفض واضح على حقل الاسم.
 * (postgres.js يعرض اسم القيد في constraint_name والرمز في code — مثبت
 * بالتحقيق المباشر فوق قاعدة الاختبار.) */
function isDuplicateActiveName(error: unknown): boolean {
  const code = (error as { code?: unknown }).code;
  const constraintName = (error as { constraint_name?: unknown }).constraint_name;
  return (
    code === "23505" &&
    typeof constraintName === "string" &&
    constraintName.includes("saved_component_active_name")
  );
}

/** حفظ (إنشاء أو تعديل) مكوّن محفوظ واحد — معاملة واحدة: القفل على الصف
 * يرتبّ الطلبات المتزامنة على المعرّف نفسه، والفهرس الفريد الجزئي يحمي
 * تفرد الاسم بين الفعّالة من طلبين متزامنين. */
export async function saveSavedComponent(
  sql: postgres.Sql,
  input: SavedComponentSaveInput,
): Promise<SavedComponentListItem> {
  const savedComponentId = requireSavedComponentId(input.savedComponentId);
  const form = validateSavedComponentForm({
    name: input.name,
    unitLabel: input.unitLabel,
    costFils: input.costFils,
  });
  const nameNorm = normalizeSavedComponentName(form.name);
  const now = new Date().toISOString();
  await sql.begin(async tx => {
    /* قفل صف المكوّن عند التعديل داخل المعاملة نفسها. */
    const rows = (await tx`
      SELECT id, updated_at FROM saved_component
      WHERE id = ${savedComponentId} AND project_id = ${input.projectId}
      FOR UPDATE`) as Array<{ id: string; updated_at: Date | string }>;
    if (rows.length === 0) {
      /* معرّف موجود تحت مشروع آخر: لا يُؤكد وجوده أبداً (R-24). */
      const foreign = await tx`SELECT 1 FROM saved_component WHERE id = ${savedComponentId} LIMIT 1`;
      if (foreign.length > 0) throw new SavedComponentNotFound();
      try {
        await tx`
          INSERT INTO saved_component (id, project_id, name, name_norm, unit, cost_minor, archived, created_at, updated_at)
          VALUES (${savedComponentId}, ${input.projectId}, ${form.name}, ${nameNorm},
                  ${form.unitLabel ?? null}, ${form.costFils}, ${false}, ${now}, ${now})`;
      } catch (error) {
        if (isDuplicateActiveName(error)) {
          throw new OperationRejected("E-SAVED-COMPONENT-NAME", { field: "name" });
        }
        throw error;
      }
      return;
    }
    /* م4: «إن تغيّر المكوّن من جهاز آخر أثناء التعديل» — مقارنة داخل
     * القفل قبل أي كتابة؛ الاختلاف رفض صريح ولا يُكتب فوق أحد. */
    if (input.expectedUpdatedAt !== undefined) {
      const storedAt = new Date(rows[0]!.updated_at).toISOString();
      if (storedAt !== new Date(input.expectedUpdatedAt).toISOString()) {
        throw new OperationRejected("E-SAVED-COMPONENT-CHANGED");
      }
    }
    try {
      await tx`
        UPDATE saved_component SET name = ${form.name}, name_norm = ${nameNorm},
                                   unit = ${form.unitLabel ?? null}, cost_minor = ${form.costFils},
                                   updated_at = ${now}
        WHERE id = ${savedComponentId} AND project_id = ${input.projectId}`;
    } catch (error) {
      if (isDuplicateActiveName(error)) {
        throw new OperationRejected("E-SAVED-COMPONENT-NAME", { field: "name" });
      }
      throw error;
    }
    /* م4: اسم الصف داخل المنتج يتبع المكوّن في الحالتين (خيار «وحده»
     * وخيار «وحدّث المنتجات») — التكلفة وحدها محمية بلا التحديث. */
    await tx`
      UPDATE product_component SET name = ${form.name}
      WHERE project_id = ${input.projectId} AND saved_component_id = ${savedComponentId}`;
    /* م4: «وحدّث المنتجات» — إعادة حساب unit_cost_minor وcost_minor لكل
     * صف مربوط (منتجات مؤرشفة مشمولة) بالضرب mulFilsByQuantityMilli
     * وحده، في معاملة الحفظ نفسها: أي فشل يتراجع بالكامل فلا يتغيّر
     * المكوّن ولا أي منتج. */
    if (input.updateProducts === true) {
      const bound = (await tx`
        SELECT id, quantity_milli FROM product_component
        WHERE project_id = ${input.projectId} AND saved_component_id = ${savedComponentId}
        FOR UPDATE`) as Array<{ id: string; quantity_milli: number | string }>;
      for (const [index, row] of bound.entries()) {
        const quantityMilli = Number(row.quantity_milli);
        await tx`
          UPDATE product_component SET unit_cost_minor = ${form.costFils},
                                        cost_minor = ${mulFilsByQuantityMilli(form.costFils, quantityMilli)}
          WHERE id = ${row.id} AND project_id = ${input.projectId}`;
        if (input.injectFailureAfterFirstProductUpdate === true && index === 0) {
          throw new Error("m4 injected failure after the first updated product — everything must roll back");
        }
      }
    }
  });
  const saved = await savedComponentOf(sql, input.projectId, savedComponentId);
  return withUsage(sql, input.projectId, saved);
}

/** م3 (أمر «المكونات المحفوظة» 31/12/2026): «احفظه في مكوناتي» من الصف
 * الحر داخل المنتج — اعثر-أو-أنشئ بالاسم بعد التطبيع العربي: إن وُجد مكوّن
 * فعّال بالاسم نفسه رُجع هو نفسه بلا تعديل وبلا إنشاء ثانٍ («يعرض ربطه
 * بالموجود ولا ينشئ ثانياً»)؛ وإلا أُنشئ بقيم الصف. الطلبان المتزامنان
 * بالاسم نفسه: الفهرس الفريد الجزئي يمنع الثاني، والخاسر يُعاد قراءته
 * ويُرجَع الفائز. */
export async function findOrCreateSavedComponent(
  sql: postgres.Sql,
  input: SavedComponentSaveInput,
): Promise<SavedComponentListItem> {
  const savedComponentId = requireSavedComponentId(input.savedComponentId);
  const form = validateSavedComponentForm({
    name: input.name,
    unitLabel: input.unitLabel,
    costFils: input.costFils,
  });
  const nameNorm = normalizeSavedComponentName(form.name);
  const activeByName = async (client: postgres.Sql) =>
    (await client`
      SELECT id, name, unit, cost_minor, archived, updated_at FROM saved_component
      WHERE project_id = ${input.projectId} AND name_norm = ${nameNorm} AND archived = false
      ORDER BY created_at, id LIMIT 1`) as SavedComponentRow[];
  const existing = await activeByName(sql);
  if (existing.length > 0) {
    return withUsage(sql, input.projectId, {
      savedComponentId: String(existing[0]!.id),
      name: String(existing[0]!.name),
      unitLabel: existing[0]!.unit === null ? null : String(existing[0]!.unit),
      costFils: Number(existing[0]!.cost_minor),
      archived: Boolean(existing[0]!.archived),
      usageCount: 0,
      updatedAt: new Date(existing[0]!.updated_at).toISOString(),
    });
  }
  const now = new Date().toISOString();
  try {
    await sql`
      INSERT INTO saved_component (id, project_id, name, name_norm, unit, cost_minor, archived, created_at, updated_at)
      VALUES (${savedComponentId}, ${input.projectId}, ${form.name}, ${nameNorm},
              ${form.unitLabel ?? null}, ${form.costFils}, ${false}, ${now}, ${now})`;
  } catch (error) {
    /* طلب متزامن بالاسم نفسه سبق بالفهرس الفريد الجزئي — رجّع الفائز. */
    if (isDuplicateActiveName(error)) {
      const winner = await activeByName(sql);
      if (winner.length > 0) {
        return withUsage(sql, input.projectId, {
          savedComponentId: String(winner[0]!.id),
          name: String(winner[0]!.name),
          unitLabel: winner[0]!.unit === null ? null : String(winner[0]!.unit),
          costFils: Number(winner[0]!.cost_minor),
          archived: Boolean(winner[0]!.archived),
          usageCount: 0,
          updatedAt: new Date(winner[0]!.updated_at).toISOString(),
        });
      }
    }
    throw error;
  }
  const saved = await savedComponentOf(sql, input.projectId, savedComponentId);
  return withUsage(sql, input.projectId, saved);
}

/** أرشفة أو إلغاء أرشفة مكوّن محفوظ (R-17: تحديث مباشر — لا يغيّر أي منتج
 * ولا أي طلب). ت2 (تصحيحات مراجعة PR #501 — 31/12/2026): إلغاء الأرشفة
 * والاسم محجوز بفعّال آخر يُحوَّل خرق الفهرس الفريد الجزئي إلى رفض واضح
 * 400 E-SAVED-COMPONENT-NAME على حقل الاسم (لا 500)، ولا يُكتب فوق أحد. */
export async function setSavedComponentArchived(
  sql: postgres.Sql,
  input: { projectId: string; savedComponentId: unknown; archived: unknown },
): Promise<SavedComponentListItem> {
  const savedComponentId = requireSavedComponentId(input.savedComponentId);
  if (typeof input.archived !== "boolean") throw new OperationRejected("E-AMOUNT");
  await savedComponentOf(sql, input.projectId, savedComponentId);
  try {
    await sql`
      UPDATE saved_component SET archived = ${input.archived}, updated_at = ${new Date().toISOString()}
      WHERE id = ${savedComponentId} AND project_id = ${input.projectId}`;
  } catch (error) {
    if (isDuplicateActiveName(error)) {
      throw new OperationRejected("E-SAVED-COMPONENT-NAME", { field: "name" });
    }
    throw error;
  }
  const saved = await savedComponentOf(sql, input.projectId, savedComponentId);
  return withUsage(sql, input.projectId, saved);
}

/** Read one saved-component row of THIS project, or throw NotFound. */
async function savedComponentOf(
  sql: postgres.Sql,
  projectId: string,
  savedComponentId: string,
): Promise<SavedComponentListItem> {
  const rows = (await sql`
    SELECT id, name, unit, cost_minor, archived, updated_at FROM saved_component
    WHERE id = ${savedComponentId} AND project_id = ${projectId}`) as SavedComponentRow[];
  const row = rows[0];
  if (row === undefined) throw new SavedComponentNotFound();
  return {
    savedComponentId: String(row.id),
    name: String(row.name),
    unitLabel: row.unit === null ? null : String(row.unit),
    costFils: Number(row.cost_minor),
    archived: Boolean(row.archived),
    usageCount: 0,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** The stored row with its live usage count. */
async function withUsage(
  sql: postgres.Sql,
  projectId: string,
  item: SavedComponentListItem,
): Promise<SavedComponentListItem> {
  const rows = (await sql`
    SELECT COUNT(DISTINCT product_id)::int AS n FROM product_component
    WHERE project_id = ${projectId} AND saved_component_id = ${item.savedComponentId}`) as Array<{
    n: number;
  }>;
  return { ...item, usageCount: Number(rows[0]?.n ?? 0) };
}
