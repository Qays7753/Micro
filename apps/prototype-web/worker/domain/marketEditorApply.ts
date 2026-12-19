/**
 * تطبيق محتوى الإعلان على أعمدته (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 1): يُستدعى عند إرسال مورد موثوق —
 * «يسري فوراً، والمراجعة بعده» (§17.3) — فيكتب المحتوى المدمج (الأصل
 * مع لقطة المراجعة) في أعمدة mk_listing ويستبدل الأبناء (الشرائح والخيارات
 * وقيم الخصائص) والصور بترتيبها الفعّال (الأولى غلاف). المورد الجديد لا
 * يمس هذا الملف: تعديله يبقى في اللقطة حتى القبول (§17.4 — الموجة 7).
 *
 * انقسام DOC-034 عن marketEditorSubmit.ts (الإرساء لا الفصل غير مقبول —
 * نمط cd34bf8a نفسه). مدخل نقي بلا HTTP.
 */

import type { Db } from "../db/db.ts";
import { normalizeArabicText } from "./marketText.ts";
import type { ChildId } from "./marketEditorDraft.ts";

/** تطبيق المحتوى على الأعمدة — للمورد الموثوق (يسري فوراً §17.3). */
export async function applyContent(
  db: Db,
  listingId: string,
  content: Record<string, unknown>,
  effectiveMediaIds: string[],
  now: number,
  newChildId: ChildId,
  options: { publishedBefore: boolean },
): Promise<void> {
  void options;
  const title = typeof content.title === "string" ? content.title : null;
  const description = typeof content.description === "string" ? content.description : null;
  const hours = content.contact_hours;
  const hoursJson = hours === null || hours === undefined ? null : JSON.stringify(hours);
  await db
    .prepare(
      "UPDATE mk_listing SET title = ?, title_norm = ?, description = ?, description_norm = ?, kind = ?, " +
        "category_id = ?, subcategory_id = ?, condition = ?, made_in_jordan = ?, price_mode = ?, price = ?, " +
        "price_note = ?, unit = ?, unit_other = ?, min_qty = ?, multiplier = ?, availability = ?, city_id = ?, " +
        "area_id = ?, delivery_mode = ?, deliver_city_ids = ?, serves_city_ids = ?, payment_methods = ?, " +
        "contact_phone = ?, whatsapp_mode = ?, whatsapp_phone = ?, preferred_channel = ?, contact_hours = ?, " +
        "updated_at = ? WHERE id = ?",
    )
    .bind(
      title,
      title === null ? null : normalizeArabicText(title),
      description,
      description === null ? null : normalizeArabicText(description),
      content.kind ?? null,
      content.category_id ?? null,
      content.subcategory_id ?? null,
      content.condition ?? null,
      content.made_in_jordan === true,
      content.price_mode ?? null,
      content.price ?? null,
      content.price_note ?? null,
      content.unit ?? null,
      content.unit_other ?? null,
      content.min_qty ?? null,
      content.multiplier ?? null,
      content.availability ?? null,
      content.city_id ?? null,
      content.area_id ?? null,
      content.delivery_mode ?? null,
      Array.isArray(content.deliver_city_ids) ? content.deliver_city_ids : null,
      Array.isArray(content.serves_city_ids) ? content.serves_city_ids : null,
      Array.isArray(content.payment_methods) ? content.payment_methods : null,
      content.contact_phone ?? null,
      content.whatsapp_mode ?? null,
      content.whatsapp_phone ?? null,
      content.preferred_channel ?? null,
      hoursJson,
      now,
      listingId,
    )
    .run();

  /* الأبناء يُستبدلون بالكامل بالنسخة المرسَلة. */
  const tiers = Array.isArray(content.tiers)
    ? (content.tiers as { fromQty: string; unitPrice: string }[])
    : [];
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
  const listOptions = Array.isArray(content.options)
    ? (content.options as {
        name: string;
        price: string | null;
        minQty: string | null;
        availability: string | null;
      }[])
    : [];
  await db.prepare("DELETE FROM mk_listing_option WHERE listing_id = ?").bind(listingId).run();
  sort = 0;
  for (const option of listOptions) {
    await db
      .prepare(
        "INSERT INTO mk_listing_option (id, listing_id, name, price, min_qty, availability, sort) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(newChildId(), listingId, option.name, option.price, option.minQty, option.availability, sort)
      .run();
    sort += 1;
  }
  const propertyValueIds = Array.isArray(content.property_value_ids)
    ? (content.property_value_ids as number[])
    : [];
  await db.prepare("DELETE FROM mk_listing_property_value WHERE listing_id = ?").bind(listingId).run();
  for (const valueId of propertyValueIds) {
    await db
      .prepare("INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES (?, ?)")
      .bind(listingId, valueId)
      .run();
  }

  /* الصور بالترتيب الفعّال — الأولى غلاف والبقية معرض. */
  await db.prepare("DELETE FROM mk_listing_media WHERE listing_id = ?").bind(listingId).run();
  for (let index = 0; index < effectiveMediaIds.length; index += 1) {
    await db
      .prepare("INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, ?, ?)")
      .bind(listingId, effectiveMediaIds[index], index + 1, index === 0 ? "cover" : "gallery")
      .run();
  }
}
