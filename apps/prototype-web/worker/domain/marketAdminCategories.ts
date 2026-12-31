/**
 * أقسام السوق للإدارة (سوق Micro — الموجة 7، أمر docs/market/orders/wave-7.md
 * الخطوة 1؛ الكونسبت §6 و§6.1 و§6.3): الشجرة الكاملة (رئيسية وفرعية مع
 * خصائصها وقيمها)، وإنشاء قسم وتحريره (الاسم الكامل، والمختصر حتى 12
 * حرفاً، والأيقونة، والنوع product|service|both، والترتيب، وis_active)،
 * وخصائص القسم الرئيسي (حتى 3، اسم وقائمة قيم) — كلها بحدود §6.1
 * المفروضة هنا: 20 رئيسياً، و8 فرعية لكل رئيسي، و3 خصائص لكل رئيسي.
 *
 * لا حذف لقسم في هذه الموجة (أمر الخطوة 1) — الإيقاف بـ is_active=false
 * وحده. سطر التدقيق لكل تغيير يكتبه موضع API (يملك هوية المدير). مدخل
 * نقي بلا HTTP — الاستدعاء من api/marketAdminV2.ts والاختبارات.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";

/** حدود §6.1 — كما في الكونسبت حرفياً. */
export const CATEGORY_MAX_MAINS = 20;
export const CATEGORY_MAX_SUBS_PER_MAIN = 8;
export const CATEGORY_MAX_PROPERTIES_PER_MAIN = 3;
export const CATEGORY_SHORT_NAME_MAX = 12;

export type CategoryKind = "product" | "service" | "both";

/** قيمة خاصية واحدة. */
export interface AdminPropertyValue {
  id: number;
  value: string;
  sort: number;
}

/** خاصية قسم رئيسي (§6.3). */
export interface AdminCategoryProperty {
  id: number;
  name: string;
  sort: number;
  values: AdminPropertyValue[];
}

/** قسم في الشجرة (رئيسي أو فرعي). */
export interface AdminCategoryNode {
  id: number;
  parentId: number | null;
  nameFull: string;
  nameShort: string | null;
  icon: string | null;
  kind: CategoryKind | null;
  sort: number;
  isActive: boolean;
  subcategories: AdminCategoryNode[];
  properties: AdminCategoryProperty[];
}

interface CategoryRow {
  id: number;
  parent_id: number | null;
  name_full: string;
  name_short: string | null;
  icon: string | null;
  kind: string | null;
  sort: number;
  is_active: boolean;
}

/** GET /categories — الشجرة الكاملة (الرئيسية بترتيبها وفرعها وخصائصها). */
export async function adminCategoriesTree(db: Db): Promise<AdminCategoryNode[]> {
  const [categoryRows, propertyRows, valueRows] = await Promise.all([
    db
      .prepare(
        "SELECT id, parent_id, name_full, name_short, icon, kind, sort, is_active FROM mk_category ORDER BY sort, id",
      )
      .all<CategoryRow>(),
    db.prepare("SELECT id, category_id, name, sort FROM mk_property ORDER BY sort, id").all<{
      id: number;
      category_id: number;
      name: string;
      sort: number;
    }>(),
    db
      .prepare("SELECT id, property_id, value, sort FROM mk_property_value ORDER BY sort, id")
      .all<{ id: number; property_id: number; value: string; sort: number }>(),
  ]);
  const propertiesByCategory = new Map<number, AdminCategoryProperty[]>();
  for (const property of propertyRows.results) {
    const list = propertiesByCategory.get(property.category_id) ?? [];
    list.push({
      id: Number(property.id),
      name: property.name,
      sort: Number(property.sort),
      values: [],
    });
    propertiesByCategory.set(property.category_id, list);
  }
  for (const value of valueRows.results) {
    for (const list of propertiesByCategory.values()) {
      const property = list.find(entry => entry.id === Number(value.property_id));
      if (property !== undefined) {
        property.values.push({ id: Number(value.id), value: value.value, sort: Number(value.sort) });
        break;
      }
    }
  }
  const nodes = new Map<number, AdminCategoryNode>();
  for (const row of categoryRows.results) {
    nodes.set(Number(row.id), {
      id: Number(row.id),
      parentId: row.parent_id === null ? null : Number(row.parent_id),
      nameFull: row.name_full,
      nameShort: row.name_short,
      icon: row.icon,
      kind: (row.kind ?? null) as CategoryKind | null,
      sort: Number(row.sort),
      isActive: row.is_active === true,
      subcategories: [],
      properties: propertiesByCategory.get(Number(row.id)) ?? [],
    });
  }
  const mains: AdminCategoryNode[] = [];
  for (const node of nodes.values()) {
    if (node.parentId === null) mains.push(node);
    else nodes.get(node.parentId)?.subcategories.push(node);
  }
  return mains;
}

/** التحقق من المدخلات المشتركة (الاسم والمختصر والأيقونة والنوع). */
function validateCategoryInput(input: {
  nameFull?: unknown;
  nameShort?: unknown;
  icon?: unknown;
  kind?: unknown;
  sort?: unknown;
}): {
  nameFull: string | null;
  nameShort: string | null;
  icon: string | null;
  kind: CategoryKind | null;
  sort: number | null;
} {
  const text = (value: unknown): string | null =>
    typeof value === "string" && value.trim() !== "" ? value.trim() : null;
  const nameFull = text(input.nameFull);
  const nameShort = text(input.nameShort);
  const icon = text(input.icon);
  const kind =
    input.kind === "product" || input.kind === "service" || input.kind === "both"
      ? (input.kind as CategoryKind)
      : null;
  const sort =
    typeof input.sort === "number" && Number.isInteger(input.sort) && input.sort >= 0 ? input.sort : null;
  if (nameShort !== null && nameShort.length > CATEGORY_SHORT_NAME_MAX) {
    throw new HttpError(400, "bad_request", { field: "nameShort", code: "too_long" });
  }
  return { nameFull, nameShort, icon, kind, sort };
}

/* سوق-78 (أمر phase4-final): قفل استشاري واحد لكل عمليات بناء الأقسام
 * والخصائص — أول جملة في معاملة إنشاء القسم وإنشاء الخاصية وتحرير قيمها،
 * كي لا يتزاحم MAX(id)+1 من طلبين متزامنين على معرّف واحد. */
const CATEGORIES_ADVISORY_LOCK_KEY = 61969; /* ثابت مشترك موثق — لا يُغيّر */

/** POST /categories — قسم جديد (رئيسي حتى 20، أو فرعي حتى 8 لكل رئيسي). */
export async function createCategory(
  db: Db,
  input: {
    parentId?: unknown;
    nameFull?: unknown;
    nameShort?: unknown;
    icon?: unknown;
    kind?: unknown;
    sort?: unknown;
  },
  now: number,
): Promise<AdminCategoryNode> {
  void now;
  const fields = validateCategoryInput(input);
  if (fields.nameFull === null) {
    throw new HttpError(400, "bad_request", { field: "nameFull", code: "required" });
  }
  const nameFull: string = fields.nameFull;
  const parentId =
    typeof input.parentId === "number" && Number.isInteger(input.parentId) && input.parentId > 0
      ? input.parentId
      : null;
  /* سوق-78: الإنشاء كله داخل معاملة واحدة أول جملة فيها القفل الاستشاري
   * المشترك، وفحوص الحدود داخلها — لا سباق على MAX(id)+1 بين طلبين. */
  return await db.begin(async tx => {
    await tx.prepare("SELECT pg_advisory_xact_lock(?)").bind(CATEGORIES_ADVISORY_LOCK_KEY).run();
    let kind = fields.kind;
    if (parentId === null) {
      const countRow = await tx
        .prepare("SELECT COUNT(*)::int AS n FROM mk_category WHERE parent_id IS NULL")
        .first<{ n: number }>();
      if (Number(countRow?.n ?? 0) >= CATEGORY_MAX_MAINS) {
        throw new HttpError(409, "conflict", { field: "parentId", code: "limit_mains" });
      }
    } else {
      const parent = await tx
        .prepare("SELECT id, parent_id, kind FROM mk_category WHERE id = ?")
        .bind(parentId)
        .first<{ id: number; parent_id: number | null; kind: string | null }>();
      if (parent === null) throw new HttpError(404, "not_found", { field: "parentId", code: "not_found" });
      if (parent.parent_id !== null) {
        throw new HttpError(400, "bad_request", { field: "parentId", code: "not_main" });
      }
      const countRow = await tx
        .prepare("SELECT COUNT(*)::int AS n FROM mk_category WHERE parent_id = ?")
        .bind(parentId)
        .first<{ n: number }>();
      if (Number(countRow?.n ?? 0) >= CATEGORY_MAX_SUBS_PER_MAIN) {
        throw new HttpError(409, "conflict", { field: "parentId", code: "limit_subs" });
      }
      /* سوق-78: الفرع يرث kind من قسمه الرئيسي دائماً — أي kind آخر
       * مُرسل يُتجاهل. */
      kind = (parent.kind as CategoryKind | null) ?? kind;
    }
    const idRow = await tx
      .prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM mk_category")
      .first<{ id: number }>();
    const id = Number(idRow?.id ?? 1);
    const sort = fields.sort ?? 999;
    await tx
      .prepare(
        "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, sort, is_active) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)",
      )
      .bind(id, parentId, nameFull, fields.nameShort, fields.icon, kind, sort)
      .run();
    return {
      id,
      parentId,
      nameFull,
      nameShort: fields.nameShort,
      icon: fields.icon,
      kind,
      sort,
      isActive: true,
      subcategories: [],
      properties: [],
    };
  });
}

/** PATCH /categories/:id — تحرير الحقول (لا حذف في هذه الموجة — الإيقاف بـ is_active). */
export async function updateCategory(
  db: Db,
  categoryId: number,
  input: {
    nameFull?: unknown;
    nameShort?: unknown;
    icon?: unknown;
    kind?: unknown;
    sort?: unknown;
    isActive?: unknown;
  },
  now: number,
): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  void now;
  const row = await db
    .prepare("SELECT id, name_full, name_short, icon, kind, sort, is_active FROM mk_category WHERE id = ?")
    .bind(categoryId)
    .first<CategoryRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "category_not_found" });
  const fields = validateCategoryInput(input);
  const nameFull = fields.nameFull ?? row.name_full;
  /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ5): PATCH بلا nameShort يُبقي
   * القيمة كما كانت — كان الشرط القديم لا يتحقق أبداً (fields.nameShort نص
   * أو null لا undefined) فيُمسى الاختصار إلى NULL مع كل تعديل جزئي، ويسجّل
   * سجل الإدارة تغييراً لم يقصده المدير. الإرسال الصريح (نص أو فارغ
   * للمسح) يُطبَّق كما كان. */
  const nameShort = input.nameShort === undefined ? row.name_short : fields.nameShort;
  const icon = fields.icon === null && input.icon !== undefined ? null : (fields.icon ?? row.icon);
  const kind = fields.kind ?? (row.kind as CategoryKind | null);
  const sort = fields.sort ?? Number(row.sort);
  const isActive = typeof input.isActive === "boolean" ? input.isActive : row.is_active === true;
  /* سوق-23 (أمر market-part1): لا يوقف قسم عليه إعلانات ظاهرة — 409
   * بعددها (منشور أو يحتاج تأكيداً في القسم أو فروعه)؛ الفارغ يتوقف. */
  if (isActive === false) {
    const inUse = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM mk_listing l " +
          "WHERE l.status IN ('published', 'needs_confirm') " +
          "AND (l.subcategory_id = ? OR l.subcategory_id IN (SELECT id FROM mk_category WHERE parent_id = ?))",
      )
      .bind(categoryId, categoryId)
      .first<{ n: number }>();
    if (Number(inUse?.n ?? 0) > 0) {
      throw new HttpError(409, "conflict", { reason: "category_in_use", count: Number(inUse!.n) });
    }
  }
  await db
    .prepare(
      "UPDATE mk_category SET name_full = ?, name_short = ?, icon = ?, kind = ?, sort = ?, is_active = ? WHERE id = ?",
    )
    .bind(nameFull, nameShort, icon, kind, sort, isActive, categoryId)
    .run();
  /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ5): الحقول التي تغيّرت وحدها
   * قبل/بعد لسجل الإدارة — تُقارن القيم المكتوبة بما كان في الصف المقروء. */
  return changedFields(
    {
      nameFull: row.name_full,
      nameShort: row.name_short,
      icon: row.icon,
      kind: row.kind,
      sort: Number(row.sort),
      isActive: row.is_active === true,
    },
    { nameFull, nameShort, icon, kind, sort, isActive },
  );
}

/** الحقول التي تغيّرت وحدها: { before: {حقل: قديم}, after: {حقل: جديد} } —
 * بلا تغيير: كلاهما فارغ. أسماء الحقول أسماء واجهة الAPI (لا أسماء أعمدة). */
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const beforeOut: Record<string, unknown> = {};
  const afterOut: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (before[key] !== after[key]) {
      beforeOut[key] = before[key] ?? null;
      afterOut[key] = after[key] ?? null;
    }
  }
  return { before: beforeOut, after: afterOut };
}

/** مدخل خاصية — الاسم وقائمة القيم (كل قيمة نص غير فارغ). */
export function validatePropertyInput(input: { name?: unknown; values?: unknown }): {
  name: string;
  values: string[];
} {
  const name = typeof input.name === "string" && input.name.trim() !== "" ? input.name.trim() : null;
  if (name === null) throw new HttpError(400, "bad_request", { field: "name", code: "required" });
  if (!Array.isArray(input.values) || input.values.length === 0) {
    throw new HttpError(400, "bad_request", { field: "values", code: "required" });
  }
  const values = (input.values as unknown[])
    .map(value => (typeof value === "string" ? value.trim() : ""))
    .filter(value => value !== "");
  if (values.length === 0) throw new HttpError(400, "bad_request", { field: "values", code: "required" });
  return { name, values };
}

/** POST /categories/:id/properties — خاصية جديدة لقسم رئيسي (حتى 3، §6.3). */
export async function addCategoryProperty(
  db: Db,
  categoryId: number,
  input: { name?: unknown; values?: unknown },
): Promise<{ propertyId: number }> {
  const parsed = validatePropertyInput(input);
  /* سوق-78: الخاصية بقيمها كلها داخل معاملة واحدة أول جملة فيها القفل
   * الاستشاري المشترك نفسه، وفحوص الحدود داخلها. */
  return await db.begin(async tx => {
    await tx.prepare("SELECT pg_advisory_xact_lock(?)").bind(CATEGORIES_ADVISORY_LOCK_KEY).run();
    const category = await tx
      .prepare("SELECT id, parent_id FROM mk_category WHERE id = ?")
      .bind(categoryId)
      .first<{ id: number; parent_id: number | null }>();
    if (category === null) throw new HttpError(404, "not_found", { reason: "category_not_found" });
    if (category.parent_id !== null) {
      throw new HttpError(400, "bad_request", { field: "categoryId", code: "not_main" });
    }
    const countRow = await tx
      .prepare("SELECT COUNT(*)::int AS n FROM mk_property WHERE category_id = ?")
      .bind(categoryId)
      .first<{ n: number }>();
    if (Number(countRow?.n ?? 0) >= CATEGORY_MAX_PROPERTIES_PER_MAIN) {
      throw new HttpError(409, "conflict", { field: "properties", code: "limit_properties" });
    }
    const idRow = await tx
      .prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM mk_property")
      .first<{ id: number }>();
    const propertyId = Number(idRow?.id ?? 1);
    const sortRow = await tx
      .prepare("SELECT COALESCE(MAX(sort), 0) + 1 AS sort FROM mk_property WHERE category_id = ?")
      .bind(categoryId)
      .first<{ sort: number }>();
    await tx
      .prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (?, ?, ?, ?)")
      .bind(propertyId, categoryId, parsed.name, Number(sortRow?.sort ?? 1))
      .run();
    const valueIdRow = await tx
      .prepare("SELECT COALESCE(MAX(id), 0) AS id FROM mk_property_value")
      .first<{ id: number }>();
    let valueId = Number(valueIdRow?.id ?? 0);
    for (const value of parsed.values) {
      valueId += 1;
      await tx
        .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (?, ?, ?, ?)")
        .bind(valueId, propertyId, value, valueId)
        .run();
    }
    return { propertyId };
  });
}

/** PATCH /properties/:id — تحرير الاسم والقيم.
 * سوق-19 (أمر market-part1): في معاملة واحدة — القيمة الباقية تحتفظ
 * بمعرّفها ويتحدث sort فقط (الروابط بالمعرّفات نفسها)، والجديدة تُضاف،
 * والمحذوفة إن كان عليها إعلانات 409 property_value_in_use بعددها وإلا
 * تُحذف؛ كان يحذف القيم كلها ويعيدها بمعرّفات جديدة فيفشل القيد مع أي
 * إعلان مرتبط (500)، وليست معاملة واحدة فقد يتغير الاسم وتبقى القيم. */
export async function updateCategoryProperty(
  db: Db,
  propertyId: number,
  input: { name?: unknown; values?: unknown },
): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  const row = await db
    .prepare("SELECT id, name FROM mk_property WHERE id = ?")
    .bind(propertyId)
    .first<{ id: number; name: string }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "property_not_found" });
  const parsed = validatePropertyInput(input);
  let beforeValues: string[] = [];
  await db.begin(async tx => {
    /* سوق-78: القفل الاستشاري المشترك نفسه أول جملة — تعديل القيم يشارك
     * إنشاء القسم والخاصية عدّاد المعرّفات. */
    await tx.prepare("SELECT pg_advisory_xact_lock(?)").bind(CATEGORIES_ADVISORY_LOCK_KEY).run();
    await tx.prepare("UPDATE mk_property SET name = ? WHERE id = ?").bind(parsed.name, propertyId).run();
    const existing = (
      await tx
        .prepare("SELECT id, value FROM mk_property_value WHERE property_id = ? ORDER BY sort ASC")
        .bind(propertyId)
        .all<{ id: number; value: string }>()
    ).results;
    beforeValues = existing.map(entry => entry.value);
    /* المطابقة نصاً: الباقية تحتفظ بمعرّفها ويتحدث sort فقط. */
    let nextSort = 0;
    const keptIds: number[] = [];
    for (const value of parsed.values) {
      nextSort += 1;
      const match = existing.find(entry => entry.value === value && !keptIds.includes(entry.id));
      if (match === undefined) {
        const valueIdRow = await tx
          .prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM mk_property_value")
          .first<{ id: number }>();
        await tx
          .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (?, ?, ?, ?)")
          .bind(Number(valueIdRow!.id), propertyId, value, nextSort)
          .run();
      } else {
        keptIds.push(match.id);
        await tx.prepare("UPDATE mk_property_value SET sort = ? WHERE id = ?").bind(nextSort, match.id).run();
      }
    }
    /* المحذوفة: عليها إعلانات ← 409 بعددها؛ وإلا تُحذف. */
    for (const entry of existing.filter(candidate => !keptIds.includes(candidate.id))) {
      const usageRow = await tx
        .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_property_value WHERE property_value_id = ?")
        .bind(entry.id)
        .first<{ n: number }>();
      if (Number(usageRow?.n ?? 0) > 0) {
        throw new HttpError(409, "conflict", {
          field: "values",
          code: "property_value_in_use",
          count: Number(usageRow!.n),
        });
      }
      await tx.prepare("DELETE FROM mk_property_value WHERE id = ?").bind(entry.id).run();
    }
  });
  /* أمر تصحيحات الإدارة 31/12/2026 (إ5): الاسم والقيم قبل/بعد إن تغيّرا. */
  return changedFields(
    { name: row.name, values: beforeValues },
    { name: parsed.name, values: parsed.values },
  );
}
