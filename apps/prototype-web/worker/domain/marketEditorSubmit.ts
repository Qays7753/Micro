/**
 * إرسال الإعلان (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1؛ مواصفة S-06 والكونسبت §8.7 و§16 و§17): التحقق الكامل من
 * الخطوات الثلاث على الخادم بالقواعد نفسها (marketEditorRules)، ثم
 * منع التكرار (عنوان منقّح + بصمة الغلاف مقابل إعلانات المورّد الفعّالة
 * الأخرى → 409 duplicate بمعرّفه)، ثم حد الإعلانات الفعالة (→ 409 limit)،
 * ثم الحالة بحسب الثقة: مورد trusted ← published مع published_at، وإلا
 * pending. إعلان منشور يُعدَّل ← revision_status=pending ويبقى المنشور
 * ظاهراً كما هو (§17.4 — اللقطة تُطبَّق عند القبول/الموجة 7؛ والموثوق
 * يُطبَّق فوراً §17.3).
 *
 * rejection_reason يُعاد للعميل في قراءة المسودة لعرض «طلبت الإدارة
 * تعديلاً»، ويُمسح عند إرسال جديد (عولج سببه). مدخل نقي بلا HTTP —
 * الاستدعاء والملكية في api/.
 */

import type { Db } from "../db/db.ts";
import { normalizeArabicText } from "./marketText.ts";
import {
  validateListingForSubmit,
  type EditorCategoryRef,
  type FieldError,
  type ListingEditorInput,
} from "./marketEditorRules.ts";
import { readActiveListingsLimit, type VendorProfileRow } from "./marketVendorProfile.ts";
import {
  PUBLIC_LISTING_STATUSES,
  parseJsonbValue,
  requireOwnListing,
  type ChildId,
} from "./marketEditorDraft.ts";
import { applyContent } from "./marketEditorApply.ts";
import { listingPhones, registerVendorPhones } from "./marketVendorPhone.ts";

export interface SubmitOutcomeOk {
  ok: true;
  listing: {
    id: string;
    listingNo: number;
    status: string;
    revisionStatus: "none" | "pending";
    publishedAt: number | null;
  };
}

export interface SubmitOutcomeBlocked {
  ok: false;
  reason: "validation" | "duplicate" | "limit";
  errors?: FieldError[];
  duplicateOf?: { id: string; listingNo: number; title: string };
}

export type SubmitOutcome = SubmitOutcomeOk | SubmitOutcomeBlocked;

export interface ListingContentRow {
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
}

export const CONTENT_COLUMNS =
  "id, listing_no, vendor_id, status, revision_status, rejection_reason, published_at, title, title_norm, " +
  "description, description_norm, kind, category_id, subcategory_id, condition, made_in_jordan, price_mode, price, " +
  "price_note, unit, unit_other, min_qty, multiplier, availability, city_id, area_id, delivery_mode, " +
  "deliver_city_ids, serves_city_ids, payment_methods, contact_phone, whatsapp_mode, whatsapp_phone, " +
  "preferred_channel, contact_hours, revision_copy";

/** استعلام مراجع الأقسام للتحقق (الأقسام النشطة بخصائصها وقيمها). */
export async function readEditorCategoryRefs(db: Db): Promise<Map<number, EditorCategoryRef>> {
  const [categoryRows, propertyRows] = await Promise.all([
    db
      .prepare("SELECT id, parent_id, kind FROM mk_category WHERE is_active = TRUE")
      .all<{ id: number; parent_id: number | null; kind: "product" | "service" | "both" }>(),
    db
      .prepare(
        "SELECT p.id AS property_id, p.category_id, v.id AS value_id FROM mk_property p " +
          "JOIN mk_property_value v ON v.property_id = p.id ORDER BY p.sort, v.sort",
      )
      .all<{ property_id: number; category_id: number; value_id: number }>(),
  ]);
  const childrenCount = new Map<number, number>();
  for (const category of categoryRows.results) {
    if (category.parent_id !== null) {
      childrenCount.set(category.parent_id, (childrenCount.get(category.parent_id) ?? 0) + 1);
    }
  }
  const propertiesByCategory = new Map<number, { id: number; valueIds: number[] }[]>();
  for (const property of propertyRows.results) {
    const list = propertiesByCategory.get(property.category_id) ?? [];
    const existing = list.find(item => item.id === property.property_id);
    if (existing === undefined) {
      list.push({ id: property.property_id, valueIds: [property.value_id] });
    } else {
      existing.valueIds.push(property.value_id);
    }
    propertiesByCategory.set(property.category_id, list);
  }
  const refs = new Map<number, EditorCategoryRef>();
  for (const category of categoryRows.results) {
    refs.set(category.id, {
      id: category.id,
      parentId: category.parent_id,
      kind: category.kind,
      childrenCount: childrenCount.get(category.id) ?? 0,
      properties: (propertiesByCategory.get(category.id) ?? []).map(p => ({
        id: p.id,
        valueIds: p.valueIds,
      })),
    });
  }
  return refs;
}

/** المحتوى المدمج: أعمدة الأصل مع لقطة المراجعة فوقها (للمنشور المعدل). */
export function mergedContent(row: ListingContentRow): Record<string, unknown> {
  const base: Record<string, unknown> = { ...row };
  const revision = parseJsonbValue(row.revision_copy);
  return revision === null ? base : { ...base, ...revision };
}

export function contentInputOf(
  content: Record<string, unknown>,
  children: {
    tiers: { fromQty: string; unitPrice: string }[];
    options: { name: string; price: string | null; minQty: string | null; availability: string | null }[];
    propertyValueIds: number[];
  },
): ListingEditorInput {
  const pick = (key: string): string | null => {
    const value = content[key];
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
  };
  const pickNum = (key: string): number | null => {
    const value = content[key];
    if (value === null || value === undefined) return null;
    const num = Number(value);
    return Number.isInteger(num) && num > 0 ? num : null;
  };
  const hours = parseJsonbValue(content.contact_hours);
  return {
    title: pick("title"),
    description: pick("description"),
    categoryId: pickNum("category_id"),
    subcategoryId: pickNum("subcategory_id"),
    kind: content.kind === "product" || content.kind === "service" ? content.kind : null,
    condition: content.condition === "new" || content.condition === "used" ? content.condition : null,
    madeInJordan: content.made_in_jordan === true,
    propertyValueIds: children.propertyValueIds,
    priceMode:
      content.price_mode === "fixed" ||
      content.price_mode === "tiered" ||
      content.price_mode === "from" ||
      content.price_mode === "contact"
        ? content.price_mode
        : null,
    price: pick("price"),
    priceNote: pick("price_note"),
    unitId: pick("unit"),
    unitOther: pick("unit_other"),
    minQty: pick("min_qty"),
    multiplier: pick("multiplier"),
    tiers: children.tiers,
    availability: pick("availability"),
    options: children.options,
    cityId: pickNum("city_id"),
    areaId: pickNum("area_id"),
    deliveryMode:
      content.delivery_mode === "deliver" || content.delivery_mode === "pickup"
        ? content.delivery_mode
        : null,
    deliverCityIds: Array.isArray(content.deliver_city_ids) ? content.deliver_city_ids.map(Number) : [],
    servesCityIds: Array.isArray(content.serves_city_ids) ? content.serves_city_ids.map(Number) : [],
    paymentMethods: Array.isArray(content.payment_methods) ? content.payment_methods.map(String) : [],
    contactPhone: pick("contact_phone"),
    whatsappMode:
      content.whatsapp_mode === "same" ||
      content.whatsapp_mode === "other" ||
      content.whatsapp_mode === "none"
        ? content.whatsapp_mode
        : null,
    whatsappPhone: pick("whatsapp_phone"),
    preferredChannel:
      content.preferred_channel === "call" || content.preferred_channel === "whatsapp"
        ? content.preferred_channel
        : null,
    contactHours:
      hours === null
        ? null
        : {
            always: hours.always === true,
            days: Array.isArray(hours.days) ? hours.days.map(String) : null,
            from: typeof hours.from === "string" ? hours.from : null,
            to: typeof hours.to === "string" ? hours.to : null,
          },
  };
}

/** أرقام الإعلان المرسَلة بعد التطبيع — لسجل أرقام المورد (الموجة 7). */
function listingPhonesOfContent(content: Record<string, unknown>): string[] {
  const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
  return listingPhones(
    text(content.contact_phone),
    text(content.whatsapp_mode),
    text(content.whatsapp_phone),
  );
}

/** إرسال الإعلان — التحقق الكامل ثم التكرار ثم الحد ثم الحالة. */
export async function submitListingEditor(
  db: Db,
  vendor: VendorProfileRow & { id: string },
  listingId: string,
  now: number,
  newChildId: ChildId,
): Promise<SubmitOutcome> {
  const row = await requireOwnListing(db, vendor.id, listingId);
  const galleryRows = await db
    .prepare("SELECT media_id, sort FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string; sort: number }>();
  const isPublicStatus = (PUBLIC_LISTING_STATUSES as readonly string[]).includes(row.status);
  const revisionRaw = parseJsonbValue(row.revision_copy);
  const pendingMediaIds = Array.isArray(revisionRaw?.pending_media_ids)
    ? (revisionRaw.pending_media_ids as string[])
    : [];
  const baseMediaIds = galleryRows.results.map(media => media.media_id);
  /* الصور الفعّالة للنسخة المرسَلة: الأصل مع المعلّقة بترتيب السحب إن سُجل. */
  let effectiveMediaIds = [...baseMediaIds];
  for (const mediaId of pendingMediaIds) {
    if (!effectiveMediaIds.includes(mediaId)) effectiveMediaIds.push(mediaId);
  }
  if (Array.isArray(revisionRaw?.media_order)) {
    const order = (revisionRaw.media_order as string[]).filter(id => effectiveMediaIds.includes(id));
    for (const mediaId of effectiveMediaIds) {
      if (!order.includes(mediaId)) order.push(mediaId);
    }
    effectiveMediaIds = order;
  }

  const [tiers, options, propertyValueIds] = await Promise.all([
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

  const content = mergedContent(row as unknown as ListingContentRow);
  const input = contentInputOf(content, {
    tiers: tiers.results.map(tier => ({ fromQty: tier.from_qty, unitPrice: tier.unit_price })),
    options: options.results.map(option => ({
      name: option.name,
      price: option.price,
      minQty: option.min_qty,
      availability: option.availability,
    })),
    propertyValueIds: propertyValueIds.results.map(item => Number(item.property_value_id)),
  });

  /* 1. التحقق الكامل — كل الخطوات على الخادم بقواعد S-05 نفسها. */
  const refs = await readEditorCategoryRefs(db);
  const errors = validateListingForSubmit(input, { categories: refs }, effectiveMediaIds.length);
  if (errors.length > 0) {
    return { ok: false, reason: "validation", errors };
  }

  const titleNorm = normalizeArabicText(input.title ?? "");

  /* 2. منع التكرار — عنوان منقّح وبصمة غلاف ضد إعلانات المورّد الفعّالة الأخرى. */
  const coverMediaId = effectiveMediaIds[0] ?? null;
  if (coverMediaId !== null) {
    const coverRow = await db
      .prepare("SELECT content_hash FROM media_object WHERE id = ?")
      .bind(coverMediaId)
      .first<{ content_hash: string | null }>();
    if (coverRow !== null && coverRow.content_hash !== null) {
      const duplicate = await db
        .prepare(
          "SELECT l.id, l.listing_no, l.title FROM mk_listing l " +
            "JOIN mk_listing_media m ON m.listing_id = l.id AND m.kind = 'cover' " +
            "JOIN media_object o ON o.id = m.media_id AND o.content_hash = ? " +
            "WHERE l.vendor_id = ? AND l.title_norm = ? AND l.status IN ('published', 'pending', 'needs_confirm') " +
            "AND l.id <> ? LIMIT 1",
        )
        .bind(coverRow.content_hash, vendor.id, titleNorm, listingId)
        .first<{ id: string; listing_no: number; title: string }>();
      if (duplicate !== null) {
        return {
          ok: false,
          reason: "duplicate",
          duplicateOf: {
            id: duplicate.id,
            listingNo: Number(duplicate.listing_no),
            title: duplicate.title ?? "",
          },
        };
      }
    }
  }

  /* 3. حد الإعلانات الفعّالة — للحالات غير الفعّالة حصراً (المعدَّل فعّال أصلاً). */
  const isActive = ["published", "pending", "needs_confirm"].includes(row.status);
  if (!isActive) {
    const [limit, activeCount] = await Promise.all([
      readActiveListingsLimit(db),
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?",
        )
        .bind(vendor.id, listingId)
        .first<{ n: number }>(),
    ]);
    if (Number(activeCount?.n ?? 0) >= limit) {
      return { ok: false, reason: "limit" };
    }
  }

  /* 4. الحالة بحسب الثقة (§17.3): الموثوق ينشر فوراً، وغيره يراجَع. */
  const trusted = vendor.trustLevel === "trusted";
  if (trusted) {
    await applyContent(db, listingId, content, effectiveMediaIds, now, newChildId, {
      publishedBefore: row.status === "published" || row.status === "needs_confirm",
    });
    const status = row.status === "published" || row.status === "needs_confirm" ? "published" : "published";
    await db
      .prepare(
        "UPDATE mk_listing SET status = ?, published_at = COALESCE(published_at, ?), last_confirmed_at = ?, " +
          "revision_status = 'none', revision_copy = NULL, rejection_reason = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(status, now, now, now, listingId)
      .run();
  } else if (isPublicStatus) {
    /* المنشور يبقى ظاهراً كما هو — نسخة معدلة قيد المراجعة (§17.4). */
    await db
      .prepare(
        "UPDATE mk_listing SET revision_status = 'pending', rejection_reason = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(now, listingId)
      .run();
  } else {
    /* مسودة/مرفوض/يحتاج تعديلاً يرسل للمراجعة. */
    await db
      .prepare(
        "UPDATE mk_listing SET status = 'pending', revision_status = 'none', rejection_reason = NULL, updated_at = ? WHERE id = ?",
      )
      .bind(now, listingId)
      .run();
  }

  /* الموجة 7 (أمر wave-7.md الخطوة 0): تسجيل أرقام الإعلان في mk_vendor_phone
   * عند الإرسال إن لم تكن مسجلة — سطر واحد بلا تغيير سلوك (idempotent). */
  await registerVendorPhones(db, vendor.id, listingPhonesOfContent(content), now);

  const finalRow = await db
    .prepare("SELECT status, revision_status, published_at FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ status: string; revision_status: "none" | "pending"; published_at: number | null }>();
  return {
    ok: true,
    listing: {
      id: listingId,
      listingNo: Number(row.listing_no),
      status: String(finalRow?.status ?? "pending"),
      revisionStatus: finalRow?.revision_status ?? "none",
      publishedAt:
        finalRow?.published_at === null || finalRow?.published_at === undefined
          ? null
          : Number(finalRow.published_at),
    },
  };
}
