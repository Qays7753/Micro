/**
 * مسودة المحرر وحفظها (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 1؛ مواصفة S-05: «التالي» يتحقق ثم
 * يحفظ المسودة في الخادم و«المسودة تقبل النقص»): إنشاء المسودة (بلا
 * ملف المورد لا مسودة — البوابة في api/)، وحفظها جزئياً (كل حقل في الجسم
 * يُكتب وغيابه يبقيه)، وقراءتها للتعديل.
 *
 * **القاعدة الكبرى (§17.4/S-05):** الإعلان المنشور يبقى ظاهراً كما هو
 * حتى قَبول التعديل — فحفظ مسودة على إعلان ذي حالة عامة (published أو
 * needs_confirm) لا يلمس أعمدة المحتوى ولا جداول أبنائه إطلاقاً؛ يكتب
 * الحقول في لقطة revision_copy JSONB (عمود ترحيل 0034) ويقرأها المحرر
 * وحده فوق الأصل، والتطبيق على الأعمدة عند القبول (تقديم مورد موثوق —
 * يسري فوراً — أو قرار الإدارة، الموجة 7).
 *
 * الصور: إلحاق media_id مرفوع مسبقاً (الرفع البايتي في مسار /api/media
 * القائم) حتى 6، الأولى الغلاف (kind=cover) والترتيب بالفرز؛ الحذف
 * والترتيب بالسحب بترتيب كامل. السحب إلى المسودات (withdraw) يعيد قيد
 * المراجعة إلى مسودة، ويلغي لقطة تعديل المنشور إن كانت.
 *
 * مدخل نقي بلا HTTP — ملكية السطر والتحقق الصوري في api/.
 */

import type { Db } from "../db/db.ts";
import { normalizeArabicText, normalizeDigitsInput } from "./marketText.ts";
import type { ListingEditorInput } from "./marketEditorRules.ts";
import { listingPhones, registerVendorPhones } from "./marketVendorPhone.ts";

const NUMERIC_3DP = /^\d{1,11}(\.\d{1,3})?$/;
export const MAX_LISTING_PHOTOS = 6;

/** الحالات التي يراها الجمهور — حفظها يمر بلقطة المراجعة لا الأعمدة. */
export const PUBLIC_LISTING_STATUSES = ["published", "needs_confirm"] as const;

/** حالات الحفظ بالنسخة الخاصة (§17.4 + أمر ما قبل الإطلاق 1.1/SYS-60): المنشور
 * ويحتاج التأكيد **وموقوف المورد** — تعديل الموقوف (paused) كتابة حيّة كانت
 * ثغرة تجاوز المراجعة (أوقف ← عدّل ← أعد الإظهار بلا مراجعة)، فأي حفظ فيه
 * يكتب لقطة خاصة لا الأعمدة الحيّة ولا الأبناء، ولا تُطبّق النسخة إلا عبر
 * مسار المراجعة (الإرسال marketEditorSubmit أو استئناف بمحتوى متغيّر). */
export const SNAPSHOT_SAVE_STATUSES = ["published", "needs_confirm", "paused"] as const;

/** خطأ نطاق معروف — api/ يترجمه إلى HTTP الصحيح.
 * سوق-11 (أمر المرحلة 1-ب): الحقل الاختياري يصل الرسالة باسمه
 * (draft_field_invalid:price) فتعيده الترجمة دائماً — كان numericOrNull
 * يبتلع الاسم فيرجع الرفض بلا حقل، والقيم الفاسدة تصل القاعدة فتنفجر
 * 500 (سعر «12,5» وشريحة فارغة وقسم غير موجود). */
export class EditorDomainError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "not_owner"
      | "media_limit"
      | "media_order_mismatch"
      | "draft_field_invalid"
      | "listing_admin_suspended"
      | "invalid_state",
    readonly httpStatus: number,
    readonly field?: string,
  ) {
    super(field === undefined ? code : `${code}:${field}`);
  }
}

/** الموقوف إداريًا لا يقبل أي كتابة من المورد (أمر ما قبل الإطلاق 1.2/SYS-61،68):
 * كل مسار كتابة يستدعي هذا قبل أي تغيير — الحماية خادمية لا واجهة فقط. */
export function assertNotAdminSuspended(row: Pick<FullListingRow, "status">): void {
  if (row.status === "admin_suspended") {
    throw new EditorDomainError("listing_admin_suspended", 409);
  }
}

/** صف المسودة بكل الأعمدة (القراءة والتحقق الداخلي). */
export interface FullListingRow {
  id: string;
  listing_no: number;
  vendor_id: string;
  status: string;
  revision_status: "none" | "pending";
  rejection_reason: string | null;
  published_at: number | null;
  title: string | null;
  title_norm: string | null;
  description: string | null;
  description_norm: string | null;
  kind: "product" | "service" | null;
  category_id: number | null;
  subcategory_id: number | null;
  condition: "new" | "used" | null;
  made_in_jordan: boolean;
  price_mode: "fixed" | "tiered" | "from" | "contact" | null;
  price: string | null;
  price_note: string | null;
  unit: string | null;
  unit_other: string | null;
  min_qty: string | null;
  multiplier: string | null;
  availability: string | null;
  city_id: number | null;
  area_id: number | null;
  delivery_mode: "deliver" | "pickup" | null;
  deliver_city_ids: number[] | null;
  serves_city_ids: number[] | null;
  payment_methods: string[] | null;
  contact_phone: string | null;
  whatsapp_mode: "same" | "other" | "none" | null;
  whatsapp_phone: string | null;
  preferred_channel: "call" | "whatsapp" | null;
  contact_hours: unknown;
  revision_copy: unknown;
  created_at: number;
  updated_at: number;
}

export const FULL_COLUMNS =
  "id, listing_no, vendor_id, status, revision_status, rejection_reason, published_at, title, title_norm, " +
  "description, description_norm, kind, category_id, subcategory_id, condition, made_in_jordan, price_mode, price, " +
  "price_note, unit, unit_other, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
  "deliver_city_ids, serves_city_ids, payment_methods, contact_phone, whatsapp_mode, whatsapp_phone, " +
  "preferred_channel, contact_hours, revision_copy, created_at, updated_at";

/** يقرأ الصف كاملاً مع ملكية المورد — 404 للمفقود و403 لغير المالك. */
export async function requireOwnListing(
  db: Db,
  vendorId: string,
  listingId: string,
): Promise<FullListingRow> {
  const row = await db
    .prepare(`SELECT ${FULL_COLUMNS} FROM mk_listing WHERE id = ?`)
    .bind(listingId)
    .first<FullListingRow>();
  if (row === null || row.status === "deleted") throw new EditorDomainError("not_found", 404);
  if (row.vendor_id !== vendorId) throw new EditorDomainError("not_owner", 403);
  return row;
}

function trimmedOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** تحقق رقمي مسوّدة (سوق-11): تحويل الأرقام العربية-الهندية أولاً، ثم
 * كل رقم غير فارغ لا يطابق الصيغة القانونية يُرفض 400 باسم الحقل —
 * والقيمة المحوّلة هي التي تُخزن (كانت تُرفض بلا اسم أو تنفجر لاحقاً). */
function numericOrNull(value: unknown, field: string): string | null {
  const text = trimmedOrNull(value);
  if (text === null) return null;
  const normalized = normalizeDigitsInput(text);
  if (!NUMERIC_3DP.test(normalized)) throw new EditorDomainError("draft_field_invalid", 400, field);
  return normalized;
}

/** رقم مسوّدة للأبناء (سوق-11): الفارغ يُقبل كنقص (NULL في الأعمدة
 * القابلة)، وغير الفارغ يُحوّل ويُتحقق منه باسم الحقل الأم. */
function childNumericOrNull(value: unknown, field: string): string | null {
  const text = typeof value === "string" && value.trim() !== "" ? value : null;
  if (text === null) return null;
  return numericOrNull(text, field);
}

function intArrayOrNull(value: unknown, field: string): number[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.some(item => !Number.isInteger(Number(item)) || Number(item) <= 0)) {
    throw new EditorDomainError("draft_field_invalid", 400, field);
  }
  return value.map(item => Number(item));
}

/** تكملة سوق-11 (مراجعة Manus): معرّف مرجعي مسوّدة — null (والغياب من
 * «in») مقبول كنقص، وكل قيمة ليست عدداً صحيحاً موجباً (نص أو سالب أو كسري
 * أو غيره) تُرفض 400 باسم الحقل قبل أي كتابة — كانت تصل عمود العدد في
 * القاعدة فتنفجر 500 (النصي) أو تمر بفحص الوجود وحده (السالب والكسري). */
function positiveIntOrNull(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new EditorDomainError("draft_field_invalid", 400, field);
  }
  return value;
}

function stringArrayOrNull(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.some(item => typeof item !== "string")) return null;
  return value as string[];
}

/** تنقية جسم الحفظ إلى أعمدة مسموحة فقط (كل غريب يُرفض 400 في api/). */
function setClauseOf(name: string): string {
  /* سوق-5 (أمر المرحلة 1-ب): عمود الساعات JSONB يُكتب بـ(?::text)::jsonb مع
   * JSON.stringify مرة واحدة — الربط المباشر لنص جاهز يرمّله مشغّل
   * PostgreSQL مرة ثانية فيُخزن نص jsonb لا كائناً (جذر سوق-5 المثبت
   * بالتشغيل: الساعات تضيع وتظهر «في أي وقت» ويرفض التعديل الثاني
   * بـcontactHours required). بقية الأعمدة كما كانت. */
  return name === "contact_hours" ? "contact_hours = (?::text)::jsonb" : `${name} = ?`;
}

function columnBindOf(columns: Record<string, unknown>, name: string): unknown {
  /* سوق-5: الساعات كائن في الأعمدة (ولقطة revision_copy كذلك — كائناً لا
   * نصاً كما يشترط الأمر)، ويُرمّل نصاً مرة واحدة هنا وحدها عند الكتابة
   * للعمود؛ null يبقى SQL NULL كما كان. */
  if (name === "contact_hours" && columns[name] !== null && columns[name] !== undefined) {
    return JSON.stringify(columns[name]);
  }
  return columns[name];
}

function contentColumnsOf(input: ListingEditorInput): Record<string, unknown> {
  const columns: Record<string, unknown> = {};
  if ("title" in input) {
    const title = trimmedOrNull(input.title);
    columns.title = title;
    columns.title_norm = title === null ? null : normalizeArabicText(title);
  }
  if ("description" in input) {
    const description = trimmedOrNull(input.description);
    columns.description = description;
    columns.description_norm = description === null ? null : normalizeArabicText(description);
  }
  if ("categoryId" in input) columns.category_id = positiveIntOrNull(input.categoryId, "categoryId");
  if ("subcategoryId" in input)
    columns.subcategory_id = positiveIntOrNull(input.subcategoryId, "subcategoryId");
  if ("kind" in input) columns.kind = input.kind ?? null;
  if ("condition" in input) columns.condition = input.condition ?? null;
  if ("madeInJordan" in input) columns.made_in_jordan = input.madeInJordan === true;
  if ("priceMode" in input) columns.price_mode = input.priceMode ?? null;
  if ("price" in input) columns.price = numericOrNull(input.price, "price");
  if ("priceNote" in input) columns.price_note = trimmedOrNull(input.priceNote);
  if ("unitId" in input) columns.unit = input.unitId ?? null;
  if ("unitOther" in input) columns.unit_other = trimmedOrNull(input.unitOther);
  if ("minQty" in input) columns.min_qty = numericOrNull(input.minQty, "minQty");
  if ("multiplier" in input) columns.multiplier = numericOrNull(input.multiplier, "multiplier");
  if ("availability" in input) columns.availability = input.availability ?? null;
  if ("cityId" in input) columns.city_id = positiveIntOrNull(input.cityId, "cityId");
  if ("areaId" in input) columns.area_id = positiveIntOrNull(input.areaId, "areaId");
  if ("deliveryMode" in input) columns.delivery_mode = input.deliveryMode ?? null;
  if ("deliverCityIds" in input)
    columns.deliver_city_ids = intArrayOrNull(input.deliverCityIds, "deliverCityIds");
  if ("servesCityIds" in input)
    columns.serves_city_ids = intArrayOrNull(input.servesCityIds, "servesCityIds");
  if ("paymentMethods" in input) columns.payment_methods = stringArrayOrNull(input.paymentMethods);
  if ("contactPhone" in input) columns.contact_phone = trimmedOrNull(input.contactPhone);
  if ("whatsappMode" in input) columns.whatsapp_mode = input.whatsappMode ?? null;
  if ("whatsappPhone" in input) columns.whatsapp_phone = trimmedOrNull(input.whatsappPhone);
  if ("preferredChannel" in input) columns.preferred_channel = input.preferredChannel ?? null;
  if ("contactHours" in input) {
    /* سوق-5: كائن لا نصاً — الترميل مرة واحدة في columnBindOf عند كتابة
     * العمود، وداخل revision_copy يُخزن كائناً كما يشترط الأمر. */
    const hours = input.contactHours;
    columns.contact_hours =
      hours === null || hours === undefined
        ? null
        : {
            always: hours.always === true,
            days: hours.days ?? null,
            from: hours.from ?? null,
            to: hours.to ?? null,
          };
  }
  return columns;
}

/** مولّد معرفات الأبناء — يُمرر من api/ (newId + randomToken). */
export type ChildId = () => string;

const OPTION_AVAILABILITIES = new Set(["available", "on_order", "out_of_stock", "busy"]);

/** سوق-11 (أمر المرحلة 1-ب): الأبناء قبل أي كتابة — الشريحة ذات قيمة
 * رقمية فارغة (كلها أو بعضها — العمودان NOT NULL في mk_listing_tier فلا
 * تُكتب أبداً بلا 500) تُحذف، والخيار بلا اسم يُحذف، وكل رقم غير فارغ
 * يُحوّل (الأرقام العربية) ويُتحقق منه باسم الحقل الأم وإلا 400، والفارغ
 * في الخيار نقص يُقبل (NULL في عموده القابل) — المسودة تقبل النقص ولا
 * ترجع 500 أبداً. */
function pruneChildrenInput(input: ListingEditorInput): ListingEditorInput {
  const next: ListingEditorInput = { ...input };
  /* تكملة سوق-11 (مراجعة Manus): الأبناء مصفوفة أو غياب/null — أي قيمة
   * أخرى (كائن بدل مصفوفة) تُرفض 400 بالحقل نفسه قبل أي كتابة: كانت تصل
   * for..of في writeChildren فتنفجر 500 (أو تُخزن نفاية في لقطة المنشور).
   * null وغياب الحقل يبقيان مقبولين — المسودة تقبل النقص. */
  if (next.tiers !== null && next.tiers !== undefined && !Array.isArray(next.tiers)) {
    throw new EditorDomainError("draft_field_invalid", 400, "tiers");
  }
  if (next.options !== null && next.options !== undefined && !Array.isArray(next.options)) {
    throw new EditorDomainError("draft_field_invalid", 400, "options");
  }
  if (
    next.propertyValueIds !== null &&
    next.propertyValueIds !== undefined &&
    !Array.isArray(next.propertyValueIds)
  ) {
    throw new EditorDomainError("draft_field_invalid", 400, "propertyValueIds");
  }
  /* قيم الخصائص أعداد صحيحة موجبة (intArrayOrNull في الأعمدة يرفض غيرها
   * 400 بالحقل قبل أي كتابة) — هنا تُحوّل لأرقام حتى يكتبها رابط الأبناء
   * كما يكتب الأعداد لا نصوصها. */
  if (Array.isArray(next.propertyValueIds)) {
    next.propertyValueIds = next.propertyValueIds.map(id => Number(id));
  }
  if (Array.isArray(next.tiers)) {
    next.tiers = next.tiers
      .filter(
        tier => String(tier?.fromQty ?? "").trim() !== "" && String(tier?.unitPrice ?? "").trim() !== "",
      )
      .map(tier => ({
        fromQty: numericOrNull(tier?.fromQty, "tiers") ?? "",
        unitPrice: numericOrNull(tier?.unitPrice, "tiers") ?? "",
      }));
  }
  if (Array.isArray(next.options)) {
    next.options = next.options
      .filter(option => String(option?.name ?? "").trim() !== "")
      .map(option => ({
        name: String(option?.name ?? "").trim(),
        price: childNumericOrNull(option?.price, "options"),
        minQty: childNumericOrNull(option?.minQty, "options"),
        availability:
          option?.availability !== null &&
          option?.availability !== undefined &&
          OPTION_AVAILABILITIES.has(String(option.availability))
            ? String(option.availability)
            : null,
      }));
  }
  return next;
}

/** سوق-11: وجود المراجع قبل أي كتابة — القسم والفرعي والمدينة والمنطقة
 * وقيم الخصائص، وإلا 400 بالحقل نفسه (كانت تصل قيود القاعدة فتنفجر 500). */
async function assertDraftRefs(db: Db, columns: Record<string, unknown>): Promise<void> {
  const checks: { field: string; sql: string; id: number }[] = [];
  if (typeof columns.category_id === "number") {
    checks.push({
      field: "categoryId",
      sql: "SELECT id FROM mk_category WHERE id = ?",
      id: columns.category_id,
    });
  }
  if (typeof columns.subcategory_id === "number") {
    checks.push({
      field: "subcategoryId",
      sql: "SELECT id FROM mk_category WHERE id = ?",
      id: columns.subcategory_id,
    });
  }
  if (typeof columns.city_id === "number") {
    checks.push({ field: "cityId", sql: "SELECT id FROM mk_city WHERE id = ?", id: columns.city_id });
  }
  if (typeof columns.area_id === "number") {
    checks.push({ field: "areaId", sql: "SELECT id FROM mk_area WHERE id = ?", id: columns.area_id });
  }
  for (const check of checks) {
    const row = await db.prepare(check.sql).bind(check.id).first();
    if (row === null) throw new EditorDomainError("draft_field_invalid", 400, check.field);
  }
  if (Array.isArray(columns.property_value_ids)) {
    for (const valueId of columns.property_value_ids as number[]) {
      const row = await db.prepare("SELECT id FROM mk_property_value WHERE id = ?").bind(valueId).first();
      if (row === null) throw new EditorDomainError("draft_field_invalid", 400, "propertyValueIds");
    }
  }
}

/** سوق-62 (أمر باقي السوق): تنظيف حقول النوع عند الحفظ بلا سؤال — دالة
 * واحدة للإنشاء والتحديث: للخدمة تُفرَّغ حقول المنتج (الحالة، وصنع في
 * الأردن، والوحدة، وأقل طلب، والمضاعف، والشرائح، والخيارات، والتوصيل)،
 * وللمنتج «يخدم في» و«يبدأ من» — فالطلب المباشر بحقول لا تنطبق يحفظها
 * فارغة، والقاعدة لا تحمل قيماً لا تظهر في صفحة الإعلان. */
async function cleanKindInput(db: Db, input: ListingEditorInput): Promise<ListingEditorInput> {
  /* معرّف صحيح موجب فقط — النصي أو الكسري أو السالب يُترك للتحقق الأصلي
   * (400 بالحقل) ولا يصل الاستعلام أبداً. */
  const categoryId =
    typeof input.categoryId === "number" && Number.isSafeInteger(input.categoryId) && input.categoryId > 0
      ? input.categoryId
      : null;
  if (categoryId === null) return input;
  const row = await db
    .prepare("SELECT kind FROM mk_category WHERE id = ?")
    .bind(categoryId)
    .first<{ kind: string | null }>();
  const kind =
    row?.kind === "product" || row?.kind === "service"
      ? row.kind
      : ((input.kind ?? null) as "product" | "service" | null);
  if (kind !== "product" && kind !== "service") return input;
  const next = { ...input };
  if (kind === "service") {
    next.condition = null;
    next.madeInJordan = null;
    next.unitId = null;
    next.unitOther = null;
    next.minQty = null;
    next.multiplier = null;
    next.tiers = [];
    next.options = [];
    next.deliveryMode = null;
    next.deliverCityIds = null;
  } else {
    next.servesCityIds = null;
    if (next.priceMode === "from") next.priceMode = null;
  }
  return next;
}

/** إنشاء المسودة — صف بحدود الدنيا ثم حفظ الحقول الموجودة. */
export async function createListingDraft(
  db: Db,
  vendorId: string,
  input: ListingEditorInput,
  now: number,
  newListingId: () => string,
  newChildId: ChildId,
): Promise<string> {
  /* سوق-11: الأبناء منظفون ومتحققون والمراجع موجودة **قبل أي كتابة** كما
   * يشترط الأمر — وإلا 400 بالحقل نفسه لا 500 من قيود القاعدة، ولا يُترك
   * صف مسودة يتيماً خلف رفض. */
  /* سوق-62: التنظيف قبل تجميع الأعمدة والأبناء — القيم التي لا تنطبق
   * تُكتب فارغة فلا تبقى قيماً قديمة في القاعدة ولا في صفحة الإعلان. */
  input = await cleanKindInput(db, input);
  const children = pruneChildrenInput(input);
  const columns = contentColumnsOf(input);
  /* قيم الخصائص تُفحص هي أيضاً قبل أي كتابة — للأعمدة وحدها، فهي في
   * جدول ربط لا عمود، والحد نفسه (intArrayOrNull) يرد الشكل الفاسد
   * 400 بالحقل بدل انفجار القاعدة. */
  if ("propertyValueIds" in input)
    columns.property_value_ids = intArrayOrNull(input.propertyValueIds, "propertyValueIds") ?? [];
  await assertDraftRefs(db, columns);
  const listingId = newListingId();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, multiplier, status, created_at, updated_at) VALUES (?, ?, 1, 'draft', ?, ?)",
    )
    .bind(listingId, vendorId, now, now)
    .run();
  const names = Object.keys(columns).filter(name => name !== "property_value_ids");
  if (names.length > 0) {
    await db
      .prepare(
        `UPDATE mk_listing SET ${names.map(name => setClauseOf(name)).join(", ")}, updated_at = ? WHERE id = ?`,
      )
      .bind(...names.map(name => columnBindOf(columns, name)), now, listingId)
      .run();
  }
  await writeChildren(db, listingId, children, newChildId);
  return listingId;
}

/** حفظ المسودة — تجميع الأعمدة الموجودة في الجسم حصراً. */
export async function updateListingDraft(
  db: Db,
  row: FullListingRow,
  input: ListingEditorInput,
  now: number,
  newChildId: ChildId,
): Promise<void> {
  assertNotAdminSuspended(row);
  const isSnapshotSave = (SNAPSHOT_SAVE_STATUSES as readonly string[]).includes(row.status);
  /* سوق-62: التنظيف أول شيء — دالة التنظيف الواحدة نفسها. */
  input = await cleanKindInput(db, input);
  /* سوق-11: الأبناء منظفون ومتحققون (الفارغة تُحذف والأرقام تُحوّل
   * وتُتحقق) قبل أي كتابة حية أو لقطة، والمراجع موجودة وإلا 400 بالحقل. */
  const children = pruneChildrenInput(input);
  const columns = contentColumnsOf(input);
  if ("propertyValueIds" in input)
    columns.property_value_ids = intArrayOrNull(input.propertyValueIds, "propertyValueIds") ?? [];
  if ("tiers" in input) columns.tiers = children.tiers ?? [];
  if ("options" in input) columns.options = children.options ?? [];
  await assertDraftRefs(db, columns);

  if (!isSnapshotSave) {
    const names = Object.keys(columns).filter(
      name => !["property_value_ids", "tiers", "options"].includes(name),
    );
    if (names.length > 0) {
      await db
        .prepare(
          `UPDATE mk_listing SET ${names.map(name => setClauseOf(name)).join(", ")}, updated_at = ? WHERE id = ?`,
        )
        .bind(...names.map(name => columnBindOf(columns, name)), now, row.id)
        .run();
    }
    await writeChildren(db, row.id, children, newChildId);
  } else {
    /* الظاهر (وموقوف المورد) يبقى كما هو — الحفظ يكتب في لقطة المراجعة فقط
     * (§17.4 + SYS-60: الإيقاف لا يفتح كتابة حيّة). */
    const revision = readRevision(row);
    for (const name of Object.keys(columns)) {
      revision[name] = columns[name];
    }
    await db
      .prepare("UPDATE mk_listing SET revision_copy = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(revision), now, row.id)
      .run();
    /* §14.3 (أمر 1.3): أي رقم في نسخة الحفظ يُسجَّل طلب تعديل رقم في سجل
     * أرقام المورد (بلا تحقق) — لا يظهر للعام قبل تحققه؛ التسجيل idempotent. */
    const savedPhones = listingPhones(
      typeof columns.contact_phone === "string" ? columns.contact_phone : null,
      typeof columns.whatsapp_mode === "string" ? columns.whatsapp_mode : null,
      typeof columns.whatsapp_phone === "string" ? columns.whatsapp_phone : null,
    );
    if (savedPhones.length > 0) {
      await registerVendorPhones(db, row.vendor_id, savedPhones, now);
    }
  }
}

/** قيمة JSONB كما تعيدها طبقة Db — نص JSON أو كائن؛ تُفك دائماً إلى كائن. */
export function parseJsonbValue(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** سوق-5 (أمر المرحلة 1-ب): القارئ الواحد لساعات التواصل — القادم من الصف
 * قد يكون نصاً مرمّلا مرة (الحفظ القديم) أو مرتين (دورة النشر القديمة فوق
 * حفظ قديم)، فتفك طبقاته الثلاث قبل أي تحويل أو إعادة كتابة. الكود الحرفي
 * من الأمر. */
export function normalizeHours(raw: unknown): Record<string, unknown> | null {
  let value = raw;
  for (let i = 0; i < 3 && typeof value === "string"; i += 1) {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readRevision(row: FullListingRow): Record<string, unknown> {
  return parseJsonbValue(row.revision_copy) ?? {};
}

async function writeChildren(
  db: Db,
  listingId: string,
  input: ListingEditorInput,
  newChildId: ChildId,
): Promise<void> {
  if ("propertyValueIds" in input) {
    const ids = input.propertyValueIds ?? [];
    await db.prepare("DELETE FROM mk_listing_property_value WHERE listing_id = ?").bind(listingId).run();
    for (const valueId of ids) {
      await db
        .prepare("INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES (?, ?)")
        .bind(listingId, valueId)
        .run();
    }
  }
  if ("tiers" in input) {
    const tiers = input.tiers ?? [];
    await db.prepare("DELETE FROM mk_listing_tier WHERE listing_id = ?").bind(listingId).run();
    let sort = 0;
    for (const tier of tiers) {
      await db
        .prepare(
          "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(newChildId(), listingId, tier.fromQty, tier.unitPrice, sort)
        .run();
      sort += 1;
    }
  }
  if ("options" in input) {
    const options = input.options ?? [];
    await db.prepare("DELETE FROM mk_listing_option WHERE listing_id = ?").bind(listingId).run();
    let sort = 0;
    for (const option of options) {
      await db
        .prepare(
          "INSERT INTO mk_listing_option (id, listing_id, name, price, min_qty, availability, sort) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(newChildId(), listingId, option.name, option.price, option.minQty, option.availability, sort)
        .run();
      sort += 1;
    }
  }
}

/** السحب إلى المسودات — قيد المراجعة يعود مسودة، ولقطة المنشور تُلغى.
 * سوق-15 (أمر market-part1): إلغاء لقطة المنشور يمسح revision_status معها
 * (كان يبقى 'pending' فيعلق الإعلان في قائمة «نسخ معدلة» الإدارية بلا
 * لقطة أصلاً)، وغير المنشور يُسحب من قيد المراجعة وحده (WHERE
 * status = 'pending') — سحب المرفوض/«يحتاج تعديلاً» كان يعيد 200 ويحوّل
 * أي حالة مسودة؛ الحالة الأخرى 409 invalid_state. الموقوف إدارياً مرفوض
 * خادمياً (أمر 1.2 — قرار الإدارة لا يُنقض). */
export async function withdrawListing(
  db: Db,
  row: FullListingRow,
  now: number,
): Promise<{ status: string; revisionStatus: "none" | "pending" }> {
  assertNotAdminSuspended(row);
  const isPublicStatus = (PUBLIC_LISTING_STATUSES as readonly string[]).includes(row.status);
  if (isPublicStatus) {
    await db
      .prepare(
        "UPDATE mk_listing SET revision_copy = NULL, revision_status = 'none', updated_at = ? WHERE id = ?",
      )
      .bind(now, row.id)
      .run();
    return { status: row.status, revisionStatus: "none" };
  }
  const updated = await db
    .prepare(
      "UPDATE mk_listing SET status = 'draft', revision_copy = NULL, revision_status = 'none', updated_at = ? " +
        "WHERE id = ? AND status = 'pending'",
    )
    .bind(now, row.id)
    .run();
  if (Number(updated.meta?.changes ?? 0) !== 1) {
    throw new EditorDomainError("invalid_state", 409);
  }
  return { status: "draft", revisionStatus: "none" };
}
