/**
 * قراءة مسودة المحرر (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 1): قراءة التعديل — الأصل مع لقطة
 * المراجعة فوقه إن كانت (§17.4: المحرر يرى نسخته المعلّقة والمنشور كما هو)،
 * مع الأبناء (الشرائح والخيارات وقيم الخصائص) والمعرض بترتيبه.
 *
 * انقسام DOC-034 عن marketEditorDraft.ts (نمط cd34bf8ا نفسه — الفصل لا
 * الإرساء). مدخل نقي بلا HTTP — الملكية في api/.
 */

import type { Db } from "../db/db.ts";
import {
  EditorDomainError,
  FULL_COLUMNS,
  normalizeHours,
  parseJsonbValue,
  type FullListingRow,
} from "./marketEditorDraft.ts";
import { readEffectiveGallery } from "./marketEditorMedia.ts";
import { readEffectiveChildren } from "./marketEditorApply.ts";

/** معاينة المحرر (القراءة للتعديل): الأصل مع لقطة المراجعة فوقه إن كانت. */
export async function readListingDraft(db: Db, listingId: string) {
  const row = await db
    .prepare(`SELECT ${FULL_COLUMNS} FROM mk_listing WHERE id = ?`)
    .bind(listingId)
    .first<FullListingRow>();
  if (row === null || row.status === "deleted") throw new EditorDomainError("not_found", 404);
  const { base, revision } = mergeRevision(row);
  /* سوق-7 (أمر المرحلة 1-ب): المعرض الفعّال بروابطه — الحية مع نسخة
   * المراجعة (المعلّقة تُضاف والمحذوفة تسقط بترتيب السحب) لا الحية
   * وحدها، وإلا ما يراه المحرر غير ما يطبّقه الإرسال والقبول. */
  const gallery = await readEffectiveGallery(db, row.id);
  const content = { ...base, ...revision };
  /* سوق-6 (أمر المرحلة 1-ب): الأبناء الفعّالون من readEffectiveChildren
   * (سوق-4) لا من الجداول الحية وحدها — المحرر كان يعرض الشرائح والخيارات
   * والخصائص القديمة ويتجاهل نسخته المعلّقة، فيعيد المورد الحفظ فوق
   * تعديله فيضيع. */
  const children = await readEffectiveChildren(db, listingId, revision);
  const tiers = children.tiers;
  const options = children.options;
  const propertyValueIds = children.propertyValueIds;
  return {
    listing: {
      id: row.id,
      listingNo: Number(row.listing_no),
      status: row.status,
      revisionStatus: row.revision_status,
      rejectionReason: row.rejection_reason,
      publishedAt: row.published_at === null ? null : Number(row.published_at),
      hasPendingRevision: revision !== null,
      title: pick(content.title),
      description: pick(content.description),
      categoryId: pickNumber(content.category_id),
      subcategoryId: pickNumber(content.subcategory_id),
      kind: pick(content.kind),
      condition: pick(content.condition),
      madeInJordan: content.made_in_jordan === true,
      propertyValueIds,
      priceMode: pick(content.price_mode),
      price: pick(content.price),
      priceNote: pick(content.price_note),
      unitId: pick(content.unit),
      unitOther: pick(content.unit_other),
      minQty: pick(content.min_qty),
      multiplier: pick(content.multiplier),
      tiers,
      availability: pick(content.availability),
      options,
      cityId: pickNumber(content.city_id),
      areaId: pickNumber(content.area_id),
      deliveryMode: pick(content.delivery_mode),
      deliverCityIds: Array.isArray(content.deliver_city_ids) ? content.deliver_city_ids.map(Number) : [],
      servesCityIds: Array.isArray(content.serves_city_ids) ? content.serves_city_ids.map(Number) : [],
      paymentMethods: Array.isArray(content.payment_methods) ? content.payment_methods.map(String) : [],
      contactPhone: pick(content.contact_phone),
      whatsappMode: pick(content.whatsapp_mode),
      whatsappPhone: pick(content.whatsapp_phone),
      preferredChannel: pick(content.preferred_channel),
      contactHours: readHours(content.contact_hours),
    },
    gallery,
  };
}

function pick(value: unknown): string | null {
  return typeof value === "string" ? value : value === null || value === undefined ? null : null;
}

function pickNumber(value: unknown): number | null {
  return typeof value === "number" ? value : value === null || value === undefined ? null : null;
}

function readHours(raw: unknown): {
  always: boolean;
  days: string[] | null;
  from: string | null;
  to: string | null;
} {
  /* سوق-5 (أمر المرحلة 1-ب): القارئ الواحد بدل parseJsonbValue ذات الطبقة
   * الواحدة — القيمة القادمة من الصف قد تكون نصاً مرمّلا مرتين فتفك
   * طبقاتها الثلاث، وإلا عاد المحرر «في أي وقت» فوق ساعات المورد. */
  const value = normalizeHours(raw);
  if (value === null) {
    return { always: true, days: null, from: null, to: null };
  }
  return {
    always: value.always !== false,
    days: Array.isArray(value.days) ? value.days.map(String) : null,
    from: typeof value.from === "string" ? value.from : null,
    to: typeof value.to === "string" ? value.to : null,
  };
}

/** الأعمدة الأصلية + لقطة المراجعة (أعمدة كاملة من الجسم عند المنشور). */
function mergeRevision(row: FullListingRow): {
  base: Record<string, unknown>;
  revision: Record<string, unknown> | null;
} {
  const base: Record<string, unknown> = {
    title: row.title,
    description: row.description,
    category_id: row.category_id,
    subcategory_id: row.subcategory_id,
    kind: row.kind,
    condition: row.condition,
    made_in_jordan: row.made_in_jordan,
    price_mode: row.price_mode,
    price: row.price,
    price_note: row.price_note,
    unit: row.unit,
    unit_other: row.unit_other,
    min_qty: row.min_qty,
    multiplier: row.multiplier,
    availability: row.availability,
    city_id: row.city_id,
    area_id: row.area_id,
    delivery_mode: row.delivery_mode,
    deliver_city_ids: row.deliver_city_ids,
    serves_city_ids: row.serves_city_ids,
    payment_methods: row.payment_methods,
    contact_phone: row.contact_phone,
    whatsapp_mode: row.whatsapp_mode,
    whatsapp_phone: row.whatsapp_phone,
    preferred_channel: row.preferred_channel,
    contact_hours: row.contact_hours,
  };
  const revision = parseJsonbValue(row.revision_copy);
  return { base, revision };
}
