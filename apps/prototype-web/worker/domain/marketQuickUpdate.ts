/**
 * التحديث السريع (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 1؛ مواصفة S-02 والكونسبت §15.1): السعر بطريقة التسعير نفسها
 * (ثابت: السعر؛ حسب الكمية: أسعار الشرائح فقط ببنية مقفولة lockStructure؛
 * يبدأ من: «يبدأ من»؛ عند التواصل: لا سعر)، وأقل طلب والمضاعف (المنتجات)،
 * والتوفر، وأسعار الخيارات وتوفرها — **يرفض** أي تغيير للعنوان والوصف
 * والصور والقسم والوحدة وطريقة التسعير والرقم: بذات قواعد S-05.2
 * (marketEditorRules) بلا نسخة ثانية — الإدخال المدمج (المحتوى الحالي
 * + الحقول السريعة) يمر بـvalidateListingForSubmit نفسها.
 *
 * يسري فوراً بلا مراجعة ويُعد تأكيداً للتوفر (§15.1/§17.2: last_confirmed_at
 * = now ولا تغيير لpublished_at ولا الترتيب). مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { parseJsonbValue } from "./marketEditorDraft.ts";
import { assertNotAdminSuspended, type FullListingRow } from "./marketEditorDraft.ts";
import { validateListingForSubmit, type FieldError } from "./marketEditorRules.ts";
import { contentInputOf, readEditorCategoryRefs } from "./marketEditorContent.ts";

/** جسم التحديث السريع — الحقول المسموحة وحدها (S-02). */
export interface QuickUpdateInput {
  price?: string | null;
  minQty?: string | null;
  multiplier?: string | null;
  availability?: string | null;
  tiers?: { fromQty: string; unitPrice: string }[] | null;
  options?: { id: string; price: string | null; minQty: string | null; availability: string | null }[] | null;
}

export type QuickUpdateOutcome =
  | { ok: true; status: string; revisionStatus: "none" | "pending" }
  | { ok: false; reason: "validation" | "invalid_state"; errors?: FieldError[] };

const ALLOWED_KEYS: readonly string[] = ["price", "minQty", "multiplier", "availability", "tiers", "options"];

/** يرفض كل مفتاح خارج نطاق S-02 (العنوان والوصف والصور والقسم والوحدة وطريقة التسعير والرقم). */
export function rejectOutOfScopeKeys(body: Record<string, unknown>): FieldError[] {
  return Object.keys(body)
    .filter(key => !ALLOWED_KEYS.includes(key))
    .map(key => ({ field: key, code: "not_quick_updatable" }));
}

/** التحديث السريع — التحقق والكتابة الفورية. الموقوف إداريًا مرفوض
 * خادميًا برسالة خاصة (أمر ما قبل الإطلاق 1.2/SYS-61 — لا عمل مورد فوق
 * قرار إدارة). */
export async function applyQuickUpdate(
  db: Db,
  row: FullListingRow,
  input: QuickUpdateInput,
  now: number,
): Promise<QuickUpdateOutcome> {
  assertNotAdminSuspended(row);
  if (row.status !== "published" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }

  const [contentRow, tierRows, optionRows, propertyRows, mediaRow] = await Promise.all([
    db
      .prepare(
        "SELECT id, listing_no, vendor_id, status, revision_status, rejection_reason, published_at, title, " +
          "title_norm, description, description_norm, kind, category_id, subcategory_id, condition, made_in_jordan, " +
          "price_mode, price, price_note, unit, unit_other, min_qty, multiplier, availability, city_id, area_id, " +
          "delivery_mode, deliver_city_ids, serves_city_ids, payment_methods, contact_phone, whatsapp_mode, " +
          "whatsapp_phone, preferred_channel, contact_hours, revision_copy FROM mk_listing WHERE id = ?",
      )
      .bind(row.id)
      .first<Record<string, unknown>>(),
    db
      .prepare("SELECT id, from_qty, unit_price FROM mk_listing_tier WHERE listing_id = ? ORDER BY sort ASC")
      .bind(row.id)
      .all<{ id: string; from_qty: string; unit_price: string }>(),
    db
      .prepare(
        "SELECT id, name, price, min_qty, availability FROM mk_listing_option WHERE listing_id = ? ORDER BY sort ASC",
      )
      .bind(row.id)
      .all<{
        id: string;
        name: string;
        price: string | null;
        min_qty: string | null;
        availability: string | null;
      }>(),
    db
      .prepare("SELECT property_value_id FROM mk_listing_property_value WHERE listing_id = ?")
      .bind(row.id)
      .all<{ property_value_id: number }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_media WHERE listing_id = ?")
      .bind(row.id)
      .first<{ n: number }>(),
  ]);
  if (contentRow === null) return { ok: false, reason: "invalid_state" };

  /* المحتوى الحي (الأعمدة) — التحديث السريع يسري فوراً على المنشور نفسه. */
  const content: Record<string, unknown> = { ...contentRow };
  /* «عند التواصل: لا سعر» (S-02) — عمود السعر يبقى NULL كما وُلد. */
  if (input.price !== undefined && input.price !== null && row.price_mode !== "contact")
    content.price = input.price;
  if (input.minQty !== undefined && input.minQty !== null) content.min_qty = input.minQty;
  if (input.multiplier !== undefined && input.multiplier !== null) content.multiplier = input.multiplier;
  if (input.availability !== undefined && input.availability !== null)
    content.availability = input.availability;

  /* الشرائح: البنية مقفولة (lockStructure) — العدد والحدود لا تتغير إلا
   * بداية الأولى = أقل طلب الجديد (2.1.11: firstFrom مشتق من أقل طلب). */
  let tiers: { fromQty: string; unitPrice: string }[] = tierRows.results.map(tier => ({
    fromQty: tier.from_qty,
    unitPrice: tier.unit_price,
  }));
  if (input.tiers !== undefined && input.tiers !== null) {
    if (input.tiers.length !== tierRows.results.length) {
      return { ok: false, reason: "validation", errors: [{ field: "tiers", code: "structure_locked" }] };
    }
    for (let index = 1; index < input.tiers.length; index += 1) {
      if (Number(input.tiers[index].fromQty) !== Number(tierRows.results[index].from_qty)) {
        return { ok: false, reason: "validation", errors: [{ field: "tiers", code: "structure_locked" }] };
      }
    }
    tiers = input.tiers.map(tier => ({ fromQty: tier.fromQty, unitPrice: tier.unitPrice }));
  }
  const minQty = (content.min_qty ?? "") === "" ? null : String(content.min_qty);
  if (row.price_mode === "tiered" && minQty !== null && tiers.length > 0) {
    tiers = tiers.map((tier, index) => (index === 0 ? { ...tier, fromQty: minQty } : tier));
  }

  /* الخيارات: أسماؤها ثابتة (الاسم تغيير محتوى — «عدّل»)؛ الأسعار وأقل
   * طلب والتوفر وحدها تتغير، والمعرّف يجب أن يطابق خياراً قائماً. */
  const byId = new Map(optionRows.results.map(option => [option.id, option]));
  const options: {
    name: string;
    price: string | null;
    minQty: string | null;
    availability: string | null;
  }[] = optionRows.results.map(option => ({
    name: option.name,
    price: option.price,
    minQty: option.min_qty,
    availability: option.availability,
  }));
  if (input.options !== undefined && input.options !== null) {
    const next: typeof options = optionRows.results.map(option => ({
      name: option.name,
      price: option.price,
      minQty: option.min_qty,
      availability: option.availability,
    }));
    for (const entry of input.options) {
      const existing = byId.get(entry.id);
      if (existing === undefined) {
        return { ok: false, reason: "validation", errors: [{ field: "options", code: "invalid" }] };
      }
      const index = optionRows.results.findIndex(option => option.id === entry.id);
      next[index] = {
        name: existing.name,
        price: entry.price,
        minQty: entry.minQty,
        availability: entry.availability,
      };
    }
    options.length = 0;
    options.push(...next);
  }

  /* الإدخال المدمج يمر بقواعد S-05.2 نفسها — بلا نسخة ثانية. */
  const merged = contentInputOf(content, {
    tiers,
    options,
    propertyValueIds: propertyRows.results.map(item => Number(item.property_value_id)),
  });
  const refs = await readEditorCategoryRefs(db);
  const errors = validateListingForSubmit(merged, { categories: refs }, Number(mediaRow?.n ?? 0));
  if (errors.length > 0) return { ok: false, reason: "validation", errors };

  /* الكتابة الفورية (بلا مراجعة §15.1) — الأعمدة المسلوكة وحدها؛
   * §3.5: التأكيد لا يغيّر الترتيب فلا يُمس updated_at ولا published_at. */
  /* سوق-70 (أمر باقي السوق): كل الجمل في معاملة واحدة تبدأ بقفل الصف
   * FOR UPDATE، والتحديث يشترط status IN ('published','needs_confirm') —
   * فإيقاف الإدارة في اللحظة نفسها لا يُنشر الإعلان من فوقه، وفشلٌ في
   * المنتصف لا يغيّر شيئاً (كلها أو لا شيء). */
  const statements = [
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        /* سوق-54: price_changed_at يُكتب عند تغيّر السعر الفعلي وحده — قيمة
         * الحالة الحالية في الجملة نفسها هي القيمة القديمة (تعبيرات SET كلها
         * ترى الصف قبل التحديث)، فلا يُمس العمود بتحديث أقل طلب أو توفر. */
        "UPDATE mk_listing SET price = ?, " +
          "price_changed_at = CASE WHEN price IS NOT NULL AND ?::numeric IS NOT NULL AND ?::numeric <> price " +
          "THEN ? ELSE price_changed_at END, " +
          "min_qty = ?, multiplier = ?, availability = ?, " +
          "status = 'published', last_confirmed_at = ? WHERE id = ? " +
          "AND status IN ('published', 'needs_confirm')",
      )
      .bind(
        content.price ?? null,
        content.price ?? null,
        content.price ?? null,
        now,
        content.min_qty ?? null,
        content.multiplier ?? 1,
        content.availability ?? null,
        now,
        row.id,
      ),
  ];
  for (let index = 0; index < tiers.length; index += 1) {
    statements.push(
      db
        .prepare(
          /* سوق-70 (أمر المتابعة): الشرط نفسه على كل جملة — إيقاف الإدارة
           * يمنع كتابة الشريحة أيضاً لا الإعلان وحده. */
          "UPDATE mk_listing_tier t SET from_qty = ?, unit_price = ? FROM mk_listing l " +
            "WHERE t.id = ? AND l.id = t.listing_id AND l.status IN ('published', 'needs_confirm')",
        )
        .bind(tiers[index].fromQty, tiers[index].unitPrice, tierRows.results[index].id),
    );
  }
  for (let index = 0; index < options.length; index += 1) {
    statements.push(
      db
        .prepare(
          /* سوق-70 (أمر المتابعة): الشرط نفسه على كل جملة — كذلك الخيارات. */
          "UPDATE mk_listing_option o SET price = ?, min_qty = ?, availability = ? FROM mk_listing l " +
            "WHERE o.id = ? AND l.id = o.listing_id AND l.status IN ('published', 'needs_confirm')",
        )
        .bind(
          options[index].price,
          options[index].minQty,
          options[index].availability,
          optionRows.results[index].id,
        ),
    );
  }
  /* سوق-70: نسخة معدلة تنتظر — تُكتب القيم نفسها فيها (السعر وأقل طلب
   * والمضاعف والتوفر والشرائح والخيارات) حتى لا يعيد قبولها السعر القديم. */
  if (row.revision_copy !== null && row.revision_copy !== undefined) {
    const revision = parseJsonbValue(row.revision_copy) as Record<string, unknown> | null;
    if (revision !== null) {
      if (content.price !== undefined && content.price !== null) revision.price = content.price;
      if (content.min_qty !== undefined && content.min_qty !== null) revision.min_qty = content.min_qty;
      if (content.multiplier !== undefined && content.multiplier !== null)
        revision.multiplier = content.multiplier;
      if (content.availability !== undefined && content.availability !== null)
        revision.availability = content.availability;
      if (Array.isArray(revision.tiers) || tiers.length > 0)
        revision.tiers = tiers.map(tier => ({ from_qty: tier.fromQty, unit_price: tier.unitPrice }));
      if (Array.isArray(revision.options) || options.length > 0)
        revision.options = options.map(option => ({
          name: option.name,
          price: option.price,
          min_qty: option.minQty,
          availability: option.availability,
        }));
      statements.push(
        db
          .prepare(
            /* سوق-70 (أمر المتابعة): والنسخة المعدلة كذلك — الإيقاف لا يكتب
             * فوقه شيئاً (لا سعراً ولا شريحة ولا خياراً ولا نسخة). */
            "UPDATE mk_listing SET revision_copy = ? WHERE id = ? AND status IN ('published', 'needs_confirm')",
          )
          .bind(revision, row.id),
      );
    }
  }
  const results = await db.batch(statements);
  /* سوق-70: الإدارة أوقفته في اللحظة نفسها — الحارس منع التحديث فلا
   * يُنشر من فوق الإيقاف، والمورد يرى رسالة الحالة. */
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    return { ok: false, reason: "invalid_state" };
  }
  return { ok: true, status: "published", revisionStatus: row.revision_status };
}
