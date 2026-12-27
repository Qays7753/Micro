/**
 * تطبيق محتوى الإعلان على أعمدته (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1): يُستدعى عند إرسال مورد موثوق — «يسري فوراً، والمراجعة بعده»
 * (§17.3) — فيكتب المحتوى المدمج (الأصل مع لقطة المراجعة) في أعمدة mk_listing
 * ويستبدل الأبناء (الشرائح والخيارات وقيم الخصائص) والصور بترتيبها الفعّال
 * (الأولى غلاف). المورد الجديد لا يمس هذا الملف: تعديله يبقى في اللقطة
 * حتى القبول (§17.4 — الموجة 7).
 *
 * أمر ما قبل الإطلاق (1.1/SYS-60، 22/12/2026): البيانات صارت تُبنى ثم تُنفّذ
 * في **معاملة واحدة** (db.batch — بداية واحدة) فلا يبقى نصف استبدال عند فشل
 * وسطه؛ وصار يمكن تقييد كل جملة بشرط حالة الإعلان (`guardStatuses`) فيُنفّذ
 * الاستبدال كله أو لا شيء إن تغيّرت الحالة تحت الطلب (سباق الاستئناف/الإيقاف
 * الإداري — أمر 1.4)، ويُقرر نجاح المعاملة بفحص changes الجملة الختامية.
 *
 * انقسام DOC-034 عن marketEditorSubmit.ts (الإرساء لا الفصل غير مقبول —
 * نمط cd34bf8ا نفسه). مدخل نقي بلا HTTP.
 */

import type { Db, DbPreparedStatement } from "../db/db.ts";
import { normalizeArabicText } from "./marketText.ts";
import { normalizeHours, type ChildId } from "./marketEditorDraft.ts";

/** الأبناء الفعّالون للإعلان (سوق-4 — أمر المرحلة 1-ب): وسيط إلزامي منفصل
 * عن المحتوى — الشرائح والخيارات وقيم الخصائص تعيش في جداول منفصلة لا
 * أعمدة، فقراءتها من content كانت تعامل الغائب كقائمة فارغة فتحذف
 * الأبناء ولا تضيف شيئاً عند نشر الموثوق وقبول الإدارة. */
export interface ContentChildren {
  tiers: { fromQty: string; unitPrice: string }[];
  options: { name: string; price: string | null; minQty: string | null; availability: string | null }[];
  propertyValueIds: number[];
}

/** الأبناء الفعّالون (سوق-4): قيمة النسخة إن كان المفتاح موجوداً فيها،
 * وإلا القيمة الحية من الجداول — المصدر الواحد للإرسال والقبول
 * والقراءة (سوق-6). */
export async function readEffectiveChildren(
  db: Db,
  listingId: string,
  revision: Record<string, unknown> | null,
): Promise<ContentChildren> {
  const [tierRows, optionRows, propertyRows] = await Promise.all([
    db
      .prepare("SELECT from_qty, unit_price FROM mk_listing_tier WHERE listing_id = ? ORDER BY sort ASC")
      .bind(listingId)
      .all<{ from_qty: string; unit_price: string }>(),
    db
      .prepare(
        "SELECT name, price, min_qty, availability FROM mk_listing_option WHERE listing_id = ? ORDER BY sort ASC",
      )
      .bind(listingId)
      .all<{ name: string; price: string | null; min_qty: string | null; availability: string | null }>(),
    db
      .prepare("SELECT property_value_id FROM mk_listing_property_value WHERE listing_id = ?")
      .bind(listingId)
      .all<{ property_value_id: number }>(),
  ]);
  return {
    tiers: Array.isArray(revision?.tiers)
      ? (revision.tiers as { fromQty: string; unitPrice: string }[])
      : tierRows.results.map(tier => ({ fromQty: tier.from_qty, unitPrice: tier.unit_price })),
    options: Array.isArray(revision?.options)
      ? (revision.options as {
          name: string;
          price: string | null;
          minQty: string | null;
          availability: string | null;
        }[])
      : optionRows.results.map(option => ({
          name: option.name,
          price: option.price,
          minQty: option.min_qty,
          availability: option.availability,
        })),
    propertyValueIds: Array.isArray(revision?.property_value_ids)
      ? (revision.property_value_ids as number[]).map(Number)
      : propertyRows.results.map(item => Number(item.property_value_id)),
  };
}

/** شرط الحالة للجمل المقيّدة — قائمة الحالات المسموح تنفيذ الاستبدال فيها. */
function statusGuard(guardStatuses: readonly string[] | null): (listingId: string) => string {
  if (guardStatuses === null) {
    return () => "TRUE";
  }
  const list = guardStatuses.map(() => "?").join(", ");
  return (listingId: string) => `(SELECT status FROM mk_listing WHERE id = ${listingId}) IN (${list})`;
}

/** جمل تطبيق المحتوى — تُبنى ثم تُنفّذ دفعة واحدة (معاملة واحدة).
 * `guardStatuses`: إن أُعطيت، كل جملة لا تنفّذ إلا والدها في إحدى هذه الحالات
 * (فشل شرط الحالة = لا تغيير إطلاقًا لا نصف تغيير). */
export function applyContentStatements(
  db: Db,
  listingId: string,
  content: Record<string, unknown>,
  children: ContentChildren,
  effectiveMediaIds: string[],
  now: number,
  newChildId: ChildId,
  guardStatuses: readonly string[] | null = null,
): DbPreparedStatement[] {
  /* شرط الحالة يُدمج نصًّا بمعرّف الإعلان نفسه (لا مدخل خارجي) والقيم
   * تُمرر بارامترات — النمط نفسه في كل الجمل أدناه. */
  const guardSql = statusGuard(guardStatuses);
  const listingRef = `'${listingId.replaceAll("'", "''")}'`;
  const contentGuard = guardSql(listingRef);
  const guardParams = (guardStatuses === null ? [] : [...guardStatuses]) as unknown[];
  const statements: DbPreparedStatement[] = [];

  const title = typeof content.title === "string" ? content.title : null;
  const description = typeof content.description === "string" ? content.description : null;
  /* سوق-5 (أمر المرحلة 1-ب): القيمة القادمة من الصف قد تكون نصاً مرمّلا
   * (مرة أو مرتين) — القارئ الواحد normalizeHours يفكها قبل الترميل، ثم
   * تُكتب بـ(?::text)::jsonb مع JSON.stringify مرة واحدة فلا يضيف المشغّل
   * طبقة جديدة (كانت تتضاعف عند كل نشر فتفقد الساعات). */
  const hours = normalizeHours(content.contact_hours);
  const hoursJson = hours === null ? null : JSON.stringify(hours);
  statements.push(
    db
      .prepare(
        /* سوق-54: price_changed_at يُكتب عند تغيّر السعر الفعلي وحده —
         * القيمة في الجملة نفسها هي القديمة (تعبيرات SET ترى الصف قبل
         * التحديث) فلا يُمس العمود بتطبيق تعديل بلا تغيير سعر. */
        "UPDATE mk_listing SET title = ?, title_norm = ?, description = ?, description_norm = ?, kind = ?, " +
          "category_id = ?, subcategory_id = ?, condition = ?, made_in_jordan = ?, price_mode = ?, price = ?, " +
          "price_changed_at = CASE WHEN price IS NOT NULL AND ?::numeric IS NOT NULL AND ?::numeric <> price " +
          "THEN ? ELSE price_changed_at END, " +
          "price_note = ?, unit = ?, unit_other = ?, min_qty = ?, multiplier = ?, availability = ?, city_id = ?, " +
          "area_id = ?, delivery_mode = ?, deliver_city_ids = ?, serves_city_ids = ?, payment_methods = ?, " +
          "contact_phone = ?, whatsapp_mode = ?, whatsapp_phone = ?, preferred_channel = ?, contact_hours = (?::text)::jsonb, " +
          `updated_at = ? WHERE id = ? AND ${contentGuard}`,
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
        content.price ?? null,
        content.price ?? null,
        now,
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
        ...guardParams,
      ),
  );

  /* الأبناء يُستبدلون بالكامل بالنسخة المرسَلة (سوق-4: وسيط إلزامي منفصل
   * — لا قراءة من content أصلاً) — الحذف والإدراج كلاهما مقيّد
   * بشرط الحالة (لا يبقى نصف استبدال عند فشل الجملة الختامية). */
  const tiers = children.tiers;
  statements.push(
    db
      .prepare(`DELETE FROM mk_listing_tier WHERE listing_id = ? AND ${contentGuard}`)
      .bind(listingId, ...guardParams),
  );
  let sort = 0;
  for (const tier of tiers) {
    statements.push(
      db
        .prepare(
          "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) " +
            `SELECT ?, ?, ?, ?, ? WHERE ${contentGuard}`,
        )
        .bind(newChildId(), listingId, tier.fromQty, tier.unitPrice, sort, ...guardParams),
    );
    sort += 1;
  }
  const listOptions = children.options;
  statements.push(
    db
      .prepare(`DELETE FROM mk_listing_option WHERE listing_id = ? AND ${contentGuard}`)
      .bind(listingId, ...guardParams),
  );
  sort = 0;
  for (const option of listOptions) {
    statements.push(
      db
        .prepare(
          "INSERT INTO mk_listing_option (id, listing_id, name, price, min_qty, availability, sort) " +
            `SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${contentGuard}`,
        )
        .bind(
          newChildId(),
          listingId,
          option.name,
          option.price,
          option.minQty,
          option.availability,
          sort,
          ...guardParams,
        ),
    );
    sort += 1;
  }
  const propertyValueIds = children.propertyValueIds;
  statements.push(
    db
      .prepare(`DELETE FROM mk_listing_property_value WHERE listing_id = ? AND ${contentGuard}`)
      .bind(listingId, ...guardParams),
  );
  for (const valueId of propertyValueIds) {
    statements.push(
      db
        .prepare(
          "INSERT INTO mk_listing_property_value (listing_id, property_value_id) " +
            `SELECT ?, ? WHERE ${contentGuard}`,
        )
        .bind(listingId, valueId, ...guardParams),
    );
  }

  /* الصور بالترتيب الفعّال — الأولى غلاف والبقية معرض. */
  statements.push(
    db
      .prepare(`DELETE FROM mk_listing_media WHERE listing_id = ? AND ${contentGuard}`)
      .bind(listingId, ...guardParams),
  );
  for (let index = 0; index < effectiveMediaIds.length; index += 1) {
    statements.push(
      db
        .prepare(
          "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) " +
            `SELECT ?, ?, ?, ? WHERE ${contentGuard}`,
        )
        .bind(
          listingId,
          effectiveMediaIds[index],
          index + 1,
          index === 0 ? "cover" : "gallery",
          ...guardParams,
        ),
    );
  }
  return statements;
}

/** تطبيق المحتوى على الأعمدة — للمورد الموثوق (يسري فوراً §17.3) وقرار
 * القبول (الموجة 7): معاملة واحدة، فلا نصف استبدال عند الفشل الوسطي.
 * سوق-4: الأبناء وسيط إلزامي منفصل — القبول الإداري لتعديل صور فقط لا
 * يحمل مفاتيح الأبناء فتبقى الحية كما هي بدل حذفها. */
export async function applyContent(
  db: Db,
  listingId: string,
  content: Record<string, unknown>,
  children: ContentChildren,
  effectiveMediaIds: string[],
  now: number,
  newChildId: ChildId,
  options: { publishedBefore: boolean },
): Promise<void> {
  void options;
  await db.batch(
    applyContentStatements(db, listingId, content, children, effectiveMediaIds, now, newChildId, null),
  );
}
