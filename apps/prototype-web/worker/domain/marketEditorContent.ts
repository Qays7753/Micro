/**
 * محتوى الإعلان المدمج ومدخلاته (سوق Micro — انقسام عن marketEditorSubmit.ts
 * بأمر ما قبل الإطلاق 1.1/SYS-60، نمط DOC-034 نفسه — الفصل لا الإرساء بعد
 * أن قارب الملف حد الشريط): صف أعمدة المحتوى مع لقطة المراجعة فوقه
 * (mergedContent)، وتحويله إلى مدخل قواعد التحقق (contentInputOf)، ومراجع
 * الأقسام النشطة لتحقق الإرسال (readEditorCategoryRefs) — مداخل نقية
 * يستعملها الإرسال والقرار الإداري والتحديث السريع بلا نسخة ثانية من
 * القواعد.
 */

import type { Db } from "../db/db.ts";
import { normalizeHours, parseJsonbValue } from "./marketEditorDraft.ts";
import type { EditorCategoryRef, ListingEditorInput } from "./marketEditorRules.ts";

/** صف المحتوى الكامل — الأعمدة كما تقرأ للإرسال والقرار الإداري. */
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

/** تحويل المحتوى المدمج إلى مدخل قواعد S-05 (مع أبنائه كما ستُطبّق). */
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
  /* سوق-5 (أمر المرحلة 1-ب): القارئ الواحد normalizeHours — parseJsonbValue
   * ذات الطبقة الواحدة كانت تعيد null فوق النص المرمّل مرتين فيرفض التحقق
   * التعديل الثاني بـcontactHours required. */
  const hours = normalizeHours(content.contact_hours);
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
