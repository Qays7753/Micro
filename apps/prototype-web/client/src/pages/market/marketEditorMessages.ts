/**
 * رسائل أخطاء المحرر (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 4): تعيين {field, code} من قواعد التحقق (marketValidation
 * والخادم بالبنية نفسها) إلى مفاتيح كتالوج mk.ed.* — مصدر واحد لرسائل
 * «التالي» (تحقق الخطوة الحالية) ورسائل إعادة تحقق الخادم عند الإرسال.
 * مدخل نقي بلا JSX ولا HTTP.
 */

import type { EditorFieldError } from "@/application/market";
import type { MkStringKey } from "@/application/market/strings";

/** رسالة خطأ واحدة — مفتاح الكتالوج ومتغيراته الاختيارية. */
export interface EditorMessage {
  key: MkStringKey;
  vars?: Record<string, string>;
}

type FieldMessages = Record<string, EditorMessage>;
type MessageMap = Record<string, FieldMessages>;

const CATEGORY_MESSAGES: FieldMessages = {
  required: { key: "mk.ed.category_pick" },
  sub_required: { key: "mk.ed.category_pick" },
  invalid_sub: { key: "mk.ed.category_pick" },
};

const MESSAGES: Record<string, FieldMessages> = {
  photos: { min_items: { key: "mk.ed.photos_min" } },
  title: {
    required: { key: "mk.ed.title_short" },
    too_short: { key: "mk.ed.title_short" },
    too_long: { key: "mk.ed.title_short" },
  },
  category: CATEGORY_MESSAGES,
  kind: { required: { key: "mk.ed.kind_pick" } },
  condition: { required: { key: "mk.ed.condition_pick" } },
  description: {
    required: { key: "mk.ed.description_short" },
    too_short: { key: "mk.ed.description_short" },
    too_long: { key: "mk.ed.description_short" },
  },
  priceMode: { required: { key: "mk.ed.pricing_pick" }, invalid: { key: "mk.ed.pricing_pick" } },
  availability: { required: { key: "mk.ed.availability_pick" }, invalid: { key: "mk.ed.availability_pick" } },
  multiplier: { invalid: { key: "mk.ed.multiplier_hint" } },
  unit: { required: { key: "mk.ed.unit_pick" } },
  unitOther: { required: { key: "mk.ed.unit_other_required" }, too_long: { key: "mk.ed.unit_other_long" } },
  minQty: {
    required: { key: "mk.ed.min_qty_required" },
    not_multiple: { key: "mk.ed.min_qty_not_multiple" },
    /* سوق-9 (المرحلة 1-ب): رمز الخادم invalid لأقل طلب — نص الحقل نفسه
     * من S-05.2 («أكبر من صفر. الخطأ: «اكتب أقل كمية تقبلها.»»). */
    invalid: { key: "mk.ed.min_qty_required" },
  },
  /* تكملة سوق-10 (مراجعة Manus): رمز الخادم invalid للسعر — مثل minQty.invalid
   * فوقه: نص الحقل نفسه (mk.ed.price_required)؛ كان بلا مدخل فلا يظهر من
   * خطأ السعر (400 price.invalid) شيء تحت الحقل. */
  price: { required: { key: "mk.ed.price_required" }, invalid: { key: "mk.ed.price_required" } },
  /* سوق-9 (المرحلة 1-ب): رموز الخادم الكاملة للشرائح (2.1.11 والكونسبت
   * §8.3) والخيارات (S-05.2) — النصوص من المواصفة وفي كتالوج mk.*. */
  tiers: {
    min_items: { key: "mk.ed.tier_min" },
    invalid: { key: "mk.ed.tier_min" },
    first_not_min_qty: { key: "mk.ed.tier_from_first_hint" },
    not_increasing: { key: "mk.ed.tier_not_increasing" },
    not_decreasing: { key: "mk.ed.tier_not_decreasing" },
    max_items: { key: "mk.ed.tier_max" },
  },
  priceNote: { too_long: { key: "mk.ed.price_note_long" } },
  options: {
    max_items: { key: "mk.ed.options_max" },
    dup_name: { key: "mk.ed.option_name_dup" },
    required: { key: "mk.ed.option_required" },
    invalid: { key: "mk.ed.option_invalid" },
  },
  city: { required: { key: "mk.ed.city_pick" }, area_required: { key: "mk.ed.city_pick" } },
  deliveryMode: { required: { key: "mk.ed.delivery_pick" } },
  deliverCities: { min_items: { key: "mk.ed.deliver_to_min" } },
  servesCities: { min_items: { key: "mk.ed.deliver_to_min" } },
  paymentMethods: { min_items: { key: "mk.ed.payments_min" }, invalid: { key: "mk.ed.payments_min" } },
  contactPhone: { required: { key: "mk.ed.phone_invalid" }, invalid: { key: "mk.ed.phone_invalid" } },
  whatsappMode: {
    required: { key: "mk.ed.whatsapp_pick" },
    landline_no_whatsapp: { key: "mk.ed.whatsapp_landline" },
  },
  whatsappPhone: { required: { key: "mk.ed.phone_invalid" }, invalid: { key: "mk.ed.phone_invalid" } },
  preferredChannel: { required: { key: "mk.ed.channel_hint" }, invalid: { key: "mk.ed.channel_hint" } },
  contactHours: {
    required: { key: "mk.ed.hours_pick" },
    min_days: { key: "mk.ed.hours_days_min" },
    invalid_days: { key: "mk.ed.hours_days_min" },
    invalid_time: { key: "mk.ed.hours_end_after_start" },
    end_not_after_start: { key: "mk.ed.hours_end_after_start" },
  },
  properties: { required: { key: "mk.ed.properties_pick" }, invalid: { key: "mk.ed.properties_pick" } },
};

/** رسالة خطأ واحد — null للرموز غير المعروفة (يعرض العام). */
export function editorErrorMessage(error: EditorFieldError): EditorMessage | null {
  return MESSAGES[error.field]?.[error.code] ?? null;
}

/** خطوة الحقل المعني (S-06: نقص خطوة سابقة عند الإرسال ينتقل إليها). */
export function stepOfField(field: string): 1 | 2 | 3 {
  if (
    field === "photos" ||
    field === "title" ||
    field === "category" ||
    field === "kind" ||
    field === "condition" ||
    field === "description" ||
    field === "properties"
  ) {
    return 1;
  }
  if (
    field === "priceMode" ||
    field === "unit" ||
    field === "unitOther" ||
    field === "minQty" ||
    field === "multiplier" ||
    field === "price" ||
    field === "tiers" ||
    field === "priceNote" ||
    field === "availability" ||
    field === "options"
  ) {
    return 2;
  }
  return 3;
}
