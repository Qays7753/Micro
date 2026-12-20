/**
 * قواعد تحقق محرر السوق (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 1؛ مواصفة الشاشات S-03 وS-05
 * بحقولها الثلاث خطوة، والكونسبت §8): قواعد الحقول نصاً وكوداً كما في
 * جداول S-03 وS-05.1 وS-05.2 وS-05.3 — تُستعمل هنا على الخادم (الإرسال
 * يتحقق منها كلها؛ المسودة تقبل النقص فلا تتحقق إلا من صحة ما وُجد)،
 * وتُطابقها نسخة العميل في application/market/marketValidation.ts مع
 * اختبار تطابق يثبت التكافؤ (الخطوة 2).
 *
 * الأخطاء بالحقول حصراً: {field, code} — لا نص عربي هنا (رسائل الواجهة
 * من كتالوج mk.* على العميل؛ الرد الخادمي يحمل الحقل والكود وحدهما
 * «لتطابق رسائل الواجهة» كما نص الأمر).
 *
 * مدخل نقي بلا HTTP ولا تخزين — الاستدعاء في api/ والاختبارات.
 */

import { normalizeArabicText } from "./marketText.ts";

/** خطأ حقل واحد — field بالاسم الكانوني وcode مستقر. */
export interface FieldError {
  field: string;
  code: string;
}

/** وحدة قياس رقمية (سعر/كمية): حتى 3 منازل عشرية، أكبر من الصفر. */
const NUMERIC_3DP = /^\d{1,11}(\.\d{1,3})?$/;

/** «12.5» → 12500 — وحدات المِلّي الصحيحة (حتى 3 منازل) أو null. */
function decimalToMilliUnits(value: string): number | null {
  const match = NUMERIC_3DP.exec(value);
  if (match === null) return null;
  const fractionDigits = match[1] === undefined ? "" : match[1].replace(".", "");
  const whole = Number(value.split(".")[0]);
  return whole * 1000 + Number(fractionDigits);
}

/** رقم أردني: خلوي 10 أرقام يبدأ 077/078/079، أو أرضي 9 أرقام يبدأ 02-06 (S-05.3). */
export function isJordanianPhoneNumber(value: string): boolean {
  return /^(077|078|079)\d{7}$/.test(value) || /^0[2-6]\d{7}$/.test(value);
}

/** خلوي أردني وحده يعمل على واتساب (S-05.3: الأرضي لا يعمل). */
export function isJordanianMobileNumber(value: string): boolean {
  return /^(077|078|079)\d{7}$/.test(value);
}

/** أوقات «HH:MM» صحيحة. */
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** أيام الأسبوع الكانونية (السبت إلى الجمعة — 0.5/12.4). */
export const WEEK_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;

/** طرق الدفع الكانونية الأربع (§8.2 — قيم عمود mk_listing.payment_methods). */
export const PAYMENT_METHOD_IDS = ["cash", "cliq_transfer", "deferred", "checks"] as const;

/** وحدات البيع السبع عشرة (§8.4 — قيم عمود mk_listing.unit). */
export const MARKET_UNIT_IDS = [
  "piece",
  "carton",
  "box",
  "pack",
  "dozen",
  "bag",
  "sack",
  "roll",
  "board",
  "kilo",
  "ton",
  "liter",
  "gallon",
  "meter",
  "square_meter",
  "cubic_meter",
  "set",
] as const;

/** أنواع المورد السبعة (§14.1 — قيم عمود mk_vendor.vendor_type). */
export const VENDOR_TYPE_IDS = [
  "manufacturer",
  "importer",
  "distributor",
  "wholesaler",
  "shop",
  "local_maker",
  "service_provider",
] as const;

/** القسم كما يحتاجه التحقق (من بيانات المرجع). */
export interface EditorCategoryRef {
  id: number;
  parentId: number | null;
  /** product | service | both («أخرى» — يسأل «منتج أم خدمة؟»). */
  kind: "product" | "service" | "both";
  /** عدد فروعه — الفرعي إلزامي إن كان له فروع (S-05.1). */
  childrenCount: number;
  /** خصائص القسم بمعرّفات قيمها (§6.3 — كلها إلزامية عند الإرسال). */
  properties: { id: number; valueIds: number[] }[];
}

/** جسم محرر الإعلان كما يُرسل في حفظ المسودة والإرسال (النقص مقبول). */
export interface ListingEditorInput {
  title?: string | null;
  description?: string | null;
  categoryId?: number | null;
  subcategoryId?: number | null;
  kind?: "product" | "service" | null;
  condition?: "new" | "used" | null;
  madeInJordan?: boolean | null;
  propertyValueIds?: number[] | null;
  priceMode?: "fixed" | "tiered" | "from" | "contact" | null;
  price?: string | null;
  priceNote?: string | null;
  unitId?: string | null;
  unitOther?: string | null;
  minQty?: string | null;
  multiplier?: string | null;
  tiers?: { fromQty: string; unitPrice: string }[] | null;
  availability?: string | null;
  options?:
    { name: string; price: string | null; minQty: string | null; availability: string | null }[] | null;
  cityId?: number | null;
  areaId?: number | null;
  deliveryMode?: "deliver" | "pickup" | null;
  deliverCityIds?: number[] | null;
  servesCityIds?: number[] | null;
  paymentMethods?: string[] | null;
  contactPhone?: string | null;
  whatsappMode?: "same" | "other" | "none" | null;
  whatsappPhone?: string | null;
  preferredChannel?: "call" | "whatsapp" | null;
  contactHours?: { always: boolean; days?: string[] | null; from?: string | null; to?: string | null } | null;
}

/** مراجع التحقق — القسم والفرعي والمدن تُجلب من بيانات المرجع قبل النداء. */
export interface EditorValidationRefs {
  categories: Map<number, EditorCategoryRef>;
}

function error(field: string, code: string): FieldError {
  return { field, code };
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** تحقق ملف المورد S-03: الاسم 2-60 والنوع من السبعة والشروط حسب الحالة. */
export function validateVendorProfileInput(
  displayName: string | null,
  vendorType: string | null,
): FieldError[] {
  const errors: FieldError[] = [];
  if (displayName === null || displayName.length < 2) {
    errors.push(error("displayName", "too_short"));
  } else if (displayName.length > 60) {
    errors.push(error("displayName", "too_long"));
  }
  if (vendorType === null || !(VENDOR_TYPE_IDS as readonly string[]).includes(vendorType)) {
    errors.push(error("vendorType", "invalid"));
  }
  return errors;
}

/**
 * تحقق الإرسال الكامل (S-06: «يتحقق من كل الخطوات») — قواعد الجداول
 * الثلاثة كاملة؛ النوع (منتج/خدمة) من القسم أو من سؤال «أخرى».
 */
export function validateListingForSubmit(
  input: ListingEditorInput,
  refs: EditorValidationRefs,
  photos: number,
): FieldError[] {
  const errors: FieldError[] = [];

  /* ─── الخطوة 1: الإعلان (S-05.1) ─── */
  if (photos < 1) errors.push(error("photos", "min_items"));
  else if (photos > 6) errors.push(error("photos", "max_items"));

  const title = textOrNull(input.title);
  if (title === null) errors.push(error("title", "required"));
  else if (title.length < 8) errors.push(error("title", "too_short"));
  else if (title.length > 80) errors.push(error("title", "too_long"));

  const category = input.categoryId != null ? (refs.categories.get(input.categoryId) ?? null) : null;
  if (category === null) {
    errors.push(error("category", "required"));
  } else if (category.childrenCount > 0 && input.subcategoryId == null) {
    errors.push(error("category", "sub_required"));
  } else if (
    input.subcategoryId != null &&
    refs.categories.get(input.subcategoryId)?.parentId !== category.id
  ) {
    errors.push(error("category", "invalid_sub"));
  }

  const kind: "product" | "service" | null =
    category === null ? null : category.kind === "both" ? (input.kind ?? null) : category.kind;
  if (category !== null && category.kind === "both" && kind === null) {
    errors.push(error("kind", "required"));
  }

  if (category !== null) {
    const chosenValues = input.propertyValueIds ?? [];
    const missingProperty = category.properties.some(
      property => !property.valueIds.some(valueId => chosenValues.includes(valueId)),
    );
    if (category.properties.length > 0 && missingProperty) {
      errors.push(error("properties", "required")); // «اختر {الخاصية}» — حقل واحد للخصائص كلها
    }
    const strayValues = chosenValues.filter(
      valueId => !category.properties.some(property => property.valueIds.includes(valueId)),
    );
    if (strayValues.length > 0) errors.push(error("properties", "invalid"));
  }

  if (kind === "product") {
    if (input.condition == null) errors.push(error("condition", "required"));
  }

  const description = textOrNull(input.description);
  if (description === null) errors.push(error("description", "required"));
  else if (description.length < 20) errors.push(error("description", "too_short"));
  else if (description.length > 2000) errors.push(error("description", "too_long"));

  /* ─── الخطوة 2: السعر (S-05.2) ─── */
  const priceMode = input.priceMode ?? null;
  if (priceMode === null) {
    errors.push(error("priceMode", "required"));
  } else if (kind === "service" && priceMode === "tiered") {
    errors.push(error("priceMode", "invalid")); // حسب الكمية للمنتجات وحدها (§8.3)
  } else if (kind === "product" && priceMode === "from") {
    errors.push(error("priceMode", "invalid")); // يبدأ من للخدمات وحدها (§8.3)
  }

  const availability = input.availability ?? null;
  if (availability === null) {
    errors.push(error("availability", "required"));
  } else if (
    !["available", "on_order", "out_of_stock", "busy"].includes(availability) ||
    (kind === "product" && availability === "busy") ||
    (kind === "service" && (availability === "on_order" || availability === "out_of_stock"))
  ) {
    errors.push(error("availability", "invalid"));
  }

  const multiplier = textOrNull(input.multiplier) ?? "1";
  if (!NUMERIC_3DP.test(multiplier) || Number(multiplier) <= 0) {
    errors.push(error("multiplier", "invalid"));
  }

  if (kind === "product") {
    const unitId = input.unitId ?? null;
    if (unitId === null) {
      errors.push(error("unit", "required"));
    } else if (unitId === "other") {
      const unitOther = textOrNull(input.unitOther);
      if (unitOther === null) errors.push(error("unitOther", "required"));
      else if (unitOther.length > 15) errors.push(error("unitOther", "too_long"));
    } else if (!(MARKET_UNIT_IDS as readonly string[]).includes(unitId)) {
      errors.push(error("unit", "invalid"));
    }

    const minQty = textOrNull(input.minQty);
    if (minQty === null || !NUMERIC_3DP.test(minQty) || Number(minQty) <= 0) {
      errors.push(error("minQty", "required"));
    } else if (multiplier !== null && Number(multiplier) > 0) {
      /* قسمة صحيحة بوحدات المِلّي (3 منازل) — بلا تقريب كسري إطلاقاً. */
      const minMilli = decimalToMilliUnits(minQty);
      const stepMilli = decimalToMilliUnits(multiplier);
      if (minMilli !== null && stepMilli !== null && stepMilli > 0 && minMilli % stepMilli !== 0) {
        errors.push(error("minQty", "not_multiple"));
      }
    }
  }

  if (priceMode === "fixed" || priceMode === "from") {
    const price = textOrNull(input.price);
    if (price === null || !NUMERIC_3DP.test(price) || Number(price) <= 0) {
      errors.push(error("price", "required"));
    }
  }

  if (priceMode === "tiered") {
    const tiers = input.tiers ?? [];
    if (tiers.length < 2) {
      errors.push(error("tiers", "min_items"));
    } else if (tiers.length > 6) {
      errors.push(error("tiers", "max_items"));
    } else {
      const minQty = textOrNull(input.minQty);
      for (let index = 0; index < tiers.length; index += 1) {
        const tier = tiers[index];
        if (!NUMERIC_3DP.test(tier.fromQty) || !NUMERIC_3DP.test(tier.unitPrice)) {
          errors.push(error("tiers", "invalid"));
          break;
        }
        if (index === 0) {
          if (minQty !== null && NUMERIC_3DP.test(minQty) && Number(tier.fromQty) !== Number(minQty)) {
            errors.push(error("tiers", "first_not_min_qty")); // الشريحة الأولى تبدأ من أقل طلب (§8.3)
          }
        } else {
          const previous = tiers[index - 1];
          if (Number(tier.fromQty) <= Number(previous.fromQty)) {
            errors.push(error("tiers", "not_increasing")); // الحدود تتزايد بلا تداخل
          }
          if (Number(tier.unitPrice) > Number(previous.unitPrice)) {
            errors.push(error("tiers", "not_decreasing")); // سعر الوحدة لا يزيد كلما كبرت الكمية
          }
        }
      }
    }
  }

  const priceNote = textOrNull(input.priceNote);
  if (priceNote !== null && priceNote.length > 120) {
    errors.push(error("priceNote", "too_long"));
  }

  const options = input.options ?? [];
  if (options.length > 20) {
    errors.push(error("options", "max_items"));
  }
  const optionNames = options.map(option => textOrNull(option.name) ?? "");
  if (optionNames.some(name => name === "")) {
    errors.push(error("options", "required"));
  }
  const seen = new Set<string>();
  for (const name of optionNames) {
    if (name !== "" && seen.has(name)) {
      errors.push(error("options", "dup_name")); // الأسماء لا تتكرر (§8.2)
      break;
    }
    seen.add(name);
  }
  for (const option of options) {
    if (option.price === null || !NUMERIC_3DP.test(option.price) || Number(option.price) <= 0) {
      errors.push(error("options", "invalid"));
      break;
    }
    if (option.minQty === null || !NUMERIC_3DP.test(option.minQty) || Number(option.minQty) <= 0) {
      errors.push(error("options", "invalid"));
      break;
    }
    if (
      option.availability === null ||
      !["available", "on_order", "out_of_stock", "busy"].includes(option.availability)
    ) {
      errors.push(error("options", "invalid"));
      break;
    }
  }

  /* ─── الخطوة 3: التعامل والتواصل (S-05.3) ─── */
  if (input.cityId == null) errors.push(error("city", "required"));
  if (input.areaId == null) errors.push(error("city", "area_required"));

  if (kind === "product") {
    if (input.deliveryMode == null) {
      errors.push(error("deliveryMode", "required"));
    } else if (input.deliveryMode === "deliver" && (input.deliverCityIds ?? []).length === 0) {
      errors.push(error("deliverCities", "min_items"));
    }
  } else {
    if ((input.servesCityIds ?? []).length === 0) {
      errors.push(error("servesCities", "min_items"));
    }
  }

  const paymentMethods = input.paymentMethods ?? [];
  if (paymentMethods.length === 0) {
    errors.push(error("paymentMethods", "min_items"));
  } else if (paymentMethods.some(method => !(PAYMENT_METHOD_IDS as readonly string[]).includes(method))) {
    errors.push(error("paymentMethods", "invalid"));
  }

  const contactPhone = textOrNull(input.contactPhone);
  if (contactPhone === null) {
    errors.push(error("contactPhone", "required"));
  } else if (!isJordanianPhoneNumber(contactPhone)) {
    errors.push(error("contactPhone", "invalid"));
  }

  const whatsappMode = input.whatsappMode ?? null;
  const contactIsMobile = contactPhone !== null && isJordanianMobileNumber(contactPhone);
  if (whatsappMode === null) {
    errors.push(error("whatsappMode", "required"));
  } else if (whatsappMode === "same" && !contactIsMobile) {
    errors.push(error("whatsappMode", "landline_no_whatsapp")); // الأرضي لا يعمل على واتساب
  } else if (whatsappMode === "other") {
    const whatsappPhone = textOrNull(input.whatsappPhone);
    if (whatsappPhone === null) {
      errors.push(error("whatsappPhone", "required"));
    } else if (!isJordanianMobileNumber(whatsappPhone)) {
      errors.push(error("whatsappPhone", "invalid"));
    }
  }

  const hasWhatsapp =
    whatsappMode === "same" || (whatsappMode === "other" && textOrNull(input.whatsappPhone) !== null);
  if (hasWhatsapp && input.preferredChannel == null) {
    errors.push(error("preferredChannel", "required")); // إلزامي حين توجد القناتان
  } else if (!hasWhatsapp && input.preferredChannel != null && input.preferredChannel !== "call") {
    errors.push(error("preferredChannel", "invalid"));
  }

  const hours = input.contactHours ?? null;
  if (hours === null || hours.always === undefined) {
    errors.push(error("contactHours", "required"));
  } else if (hours.always !== true) {
    const days = hours.days ?? [];
    if (days.length === 0) {
      errors.push(error("contactHours", "min_days"));
    } else if (days.some(day => !(WEEK_DAYS as readonly string[]).includes(day))) {
      errors.push(error("contactHours", "invalid_days"));
    }
    const from = textOrNull(hours.from);
    const to = textOrNull(hours.to);
    if (from === null || !TIME_FORMAT.test(from) || to === null || !TIME_FORMAT.test(to)) {
      errors.push(error("contactHours", "invalid_time"));
    } else if (to <= from) {
      errors.push(error("contactHours", "end_not_after_start"));
    }
  }

  return errors;
}

/** العنوان المنقّح — مفتاح منع التكرار مع بصمة الغلاف (§8.7). */
export function normalizedTitle(title: string): string {
  return normalizeArabicText(title);
}
