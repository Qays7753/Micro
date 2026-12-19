/**
 * قواعد تحقق حقول المحرر على العميل (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2؛ مواصفة الشاشات S-03 وS-05 نصاً
 * وكوداً): نسخة العميل من قواعد الخادم (worker/domain/marketEditorRules.ts)
 * — بنية الأخطاء نفسها {field, code} والمدخلات نفسها، ويُثبت التطابق
 * باختبار الأزواج في الخطوة 5 (نفس الحالات حرفياً على الجهتين).
 *
 * «التالي» يتحقق من حقول الخطوة الحالية وحدها (S-05)؛ الإرسال يتحقق من
 * الكل (S-06) — القواعد مشتركة والدخان مختلف. الرسائل العربية من كتالوج
 * mk.* في الواجهة حصراً (هذا الملف رموز لا نصوص).
 */

import type { ListingEditorInput } from "./marketEditor.ts";
import type { BrowseCategoryNodeDto } from "./marketBrowseV2.ts";
import type { MarketPropertyRefDto } from "./marketBrowseV2.ts";

export interface EditorFieldError {
  field: string;
  code: string;
}

/** مرجع القسم للتحقق — يُبنى من شجرة الأقسام وخصائصها. */
export interface EditorCategoryRefClient {
  id: number;
  parentId: number | null;
  kind: "product" | "service" | "both";
  childrenCount: number;
  properties: { id: number; valueIds: number[] }[];
}

/** يبني مراجع الأقسام من شجرة الأقسام وخصائص كل رئيسي (استدعاء واحد). */
export function buildEditorCategoryRefs(
  categories: BrowseCategoryNodeDto[],
  propertiesByMain: Map<number, MarketPropertyRefDto[]>,
): Map<number, EditorCategoryRefClient> {
  const childrenCount = new Map<number, number>();
  for (const category of categories) {
    if (category.parentId !== null) {
      childrenCount.set(category.parentId, (childrenCount.get(category.parentId) ?? 0) + 1);
    }
  }
  const refs = new Map<number, EditorCategoryRefClient>();
  for (const category of categories) {
    const kind = category.kind === "product" || category.kind === "service" ? category.kind : "both";
    refs.set(category.id, {
      id: category.id,
      parentId: category.parentId,
      kind,
      childrenCount: childrenCount.get(category.id) ?? 0,
      properties: (propertiesByMain.get(category.id) ?? []).map(property => ({
        id: property.id,
        valueIds: property.values.map(value => value.id),
      })),
    });
  }
  return refs;
}

/** رقم أردني: خلوي 077/078/079 بعشرة أرقام، أو أرضي 02-06 بتسعة (S-05.3). */
export function isJordanianPhoneNumber(value: string): boolean {
  return /^(077|078|079)\d{7}$/.test(value) || /^0[2-6]\d{7}$/.test(value);
}

/** خلوي أردني وحده يعمل على واتساب. */
export function isJordanianMobileNumber(value: string): boolean {
  return /^(077|078|079)\d{7}$/.test(value);
}

export const NUMERIC_3DP = /^\d{1,11}(\.\d{1,3})?$/;

/** «12.5» → 12500 — وحدات المِلّي الصحيحة (حتى 3 منازل) أو null. */
export function decimalToMilliUnits(value: string): number | null {
  const match = NUMERIC_3DP.exec(value);
  if (match === null) return null;
  const fractionDigits = match[1] === undefined ? "" : match[1].replace(".", "");
  const whole = Number(value.split(".")[0]);
  return whole * 1000 + Number(fractionDigits);
}
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

export function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/* ─── الخطوة 1: الإعلان (S-05.1) ─── */
function validateStepOne(
  input: ListingEditorInput,
  refs: Map<number, EditorCategoryRefClient>,
  photos: number,
): EditorFieldError[] {
  const errors: EditorFieldError[] = [];
  if (photos < 1) errors.push({ field: "photos", code: "min_items" });

  const title = textOrNull(input.title);
  if (title === null) errors.push({ field: "title", code: "required" });
  else if (title.length < 8) errors.push({ field: "title", code: "too_short" });
  else if (title.length > 80) errors.push({ field: "title", code: "too_long" });

  const category = input.categoryId != null ? (refs.get(input.categoryId) ?? null) : null;
  if (category === null) {
    errors.push({ field: "category", code: "required" });
  } else if (category.childrenCount > 0 && input.subcategoryId == null) {
    errors.push({ field: "category", code: "sub_required" });
  } else if (input.subcategoryId != null && refs.get(input.subcategoryId)?.parentId !== category.id) {
    errors.push({ field: "category", code: "invalid_sub" });
  }
  const kind = category === null ? null : category.kind === "both" ? (input.kind ?? null) : category.kind;
  if (category !== null && category.kind === "both" && kind === null) {
    errors.push({ field: "kind", code: "required" });
  }
  if (category !== null && category.properties.length > 0) {
    const chosen = input.propertyValueIds ?? [];
    const missing = category.properties.some(property => !property.valueIds.some(id => chosen.includes(id)));
    if (missing) errors.push({ field: "properties", code: "required" });
    const stray = chosen.some(id => !category.properties.some(property => property.valueIds.includes(id)));
    if (stray) errors.push({ field: "properties", code: "invalid" });
  }
  if (kind === "product" && input.condition == null) {
    errors.push({ field: "condition", code: "required" });
  }
  const description = textOrNull(input.description);
  if (description === null) errors.push({ field: "description", code: "required" });
  else if (description.length < 20) errors.push({ field: "description", code: "too_short" });
  else if (description.length > 2000) errors.push({ field: "description", code: "too_long" });
  return errors;
}

/* ─── الخطوة 2: السعر (S-05.2) ─── */
function validateStepTwo(
  input: ListingEditorInput,
  refs: Map<number, EditorCategoryRefClient>,
): EditorFieldError[] {
  const errors: EditorFieldError[] = [];
  const category = input.categoryId != null ? (refs.get(input.categoryId) ?? null) : null;
  const kind = category === null ? null : category.kind === "both" ? (input.kind ?? null) : category.kind;

  const priceMode = input.priceMode ?? null;
  if (priceMode === null) {
    errors.push({ field: "priceMode", code: "required" });
  } else if (kind === "service" && priceMode === "tiered") {
    errors.push({ field: "priceMode", code: "invalid" });
  } else if (kind === "product" && priceMode === "from") {
    errors.push({ field: "priceMode", code: "invalid" });
  }

  const availability = input.availability ?? null;
  if (availability === null) {
    errors.push({ field: "availability", code: "required" });
  } else if (
    !["available", "on_order", "out_of_stock", "busy"].includes(availability) ||
    (kind === "product" && availability === "busy") ||
    (kind === "service" && (availability === "on_order" || availability === "out_of_stock"))
  ) {
    errors.push({ field: "availability", code: "invalid" });
  }

  const multiplier = textOrNull(input.multiplier) ?? "1";
  if (!NUMERIC_3DP.test(multiplier) || Number(multiplier) <= 0) {
    errors.push({ field: "multiplier", code: "invalid" });
  }

  if (kind === "product") {
    const unitId = input.unitId ?? null;
    if (unitId === null) {
      errors.push({ field: "unit", code: "required" });
    } else if (unitId === "other") {
      const unitOther = textOrNull(input.unitOther);
      if (unitOther === null) errors.push({ field: "unitOther", code: "required" });
      else if (unitOther.length > 15) errors.push({ field: "unitOther", code: "too_long" });
    }
    const minQty = textOrNull(input.minQty);
    if (minQty === null || !NUMERIC_3DP.test(minQty) || Number(minQty) <= 0) {
      errors.push({ field: "minQty", code: "required" });
    } else if (NUMERIC_3DP.test(multiplier) && Number(multiplier) > 0) {
      /* قسمة صحيحة بوحدات المِلّي (3 منازل) — بلا تقريب كسري إطلاقاً. */
      const minMilli = decimalToMilliUnits(minQty);
      const stepMilli = decimalToMilliUnits(multiplier);
      if (minMilli !== null && stepMilli !== null && stepMilli > 0 && minMilli % stepMilli !== 0) {
        errors.push({ field: "minQty", code: "not_multiple" });
      }
    }
  }

  if (priceMode === "fixed" || priceMode === "from") {
    const price = textOrNull(input.price);
    if (price === null || !NUMERIC_3DP.test(price) || Number(price) <= 0) {
      errors.push({ field: "price", code: "required" });
    }
  }

  if (priceMode === "tiered") {
    const tiers = input.tiers ?? [];
    if (tiers.length < 2) {
      errors.push({ field: "tiers", code: "min_items" });
    } else if (tiers.length > 6) {
      errors.push({ field: "tiers", code: "max_items" });
    } else {
      const minQty = textOrNull(input.minQty);
      for (let index = 0; index < tiers.length; index += 1) {
        const tier = tiers[index];
        if (!NUMERIC_3DP.test(tier.fromQty) || !NUMERIC_3DP.test(tier.unitPrice)) {
          errors.push({ field: "tiers", code: "invalid" });
          break;
        }
        if (index === 0) {
          if (minQty !== null && NUMERIC_3DP.test(minQty) && Number(tier.fromQty) !== Number(minQty)) {
            errors.push({ field: "tiers", code: "first_not_min_qty" });
          }
        } else {
          const previous = tiers[index - 1];
          if (Number(tier.fromQty) <= Number(previous.fromQty)) {
            errors.push({ field: "tiers", code: "not_increasing" });
          }
          if (Number(tier.unitPrice) > Number(previous.unitPrice)) {
            errors.push({ field: "tiers", code: "not_decreasing" });
          }
        }
      }
    }
  }

  const priceNote = textOrNull(input.priceNote);
  if (priceNote !== null && priceNote.length > 120) {
    errors.push({ field: "priceNote", code: "too_long" });
  }

  const options = input.options ?? [];
  if (options.length > 20) errors.push({ field: "options", code: "max_items" });
  const names = options.map(option => textOrNull(option.name) ?? "");
  if (names.some(name => name === "")) errors.push({ field: "options", code: "required" });
  const seen = new Set<string>();
  for (const name of names) {
    if (name !== "" && seen.has(name)) {
      errors.push({ field: "options", code: "dup_name" });
      break;
    }
    seen.add(name);
  }
  for (const option of options) {
    if (option.price === null || !NUMERIC_3DP.test(option.price) || Number(option.price) <= 0) {
      errors.push({ field: "options", code: "invalid" });
      break;
    }
    if (option.minQty === null || !NUMERIC_3DP.test(option.minQty) || Number(option.minQty) <= 0) {
      errors.push({ field: "options", code: "invalid" });
      break;
    }
    if (
      option.availability === null ||
      !["available", "on_order", "out_of_stock", "busy"].includes(option.availability)
    ) {
      errors.push({ field: "options", code: "invalid" });
      break;
    }
  }
  return errors;
}

/* ─── الخطوة 3: التعامل والتواصل (S-05.3) ─── */
function validateStepThree(
  input: ListingEditorInput,
  refs: Map<number, EditorCategoryRefClient>,
): EditorFieldError[] {
  const errors: EditorFieldError[] = [];
  const category = input.categoryId != null ? (refs.get(input.categoryId) ?? null) : null;
  const kind = category === null ? null : category.kind === "both" ? (input.kind ?? null) : category.kind;

  if (input.cityId == null) errors.push({ field: "city", code: "required" });
  if (input.areaId == null) errors.push({ field: "city", code: "area_required" });

  if (kind === "product") {
    if (input.deliveryMode == null) {
      errors.push({ field: "deliveryMode", code: "required" });
    } else if (input.deliveryMode === "deliver" && (input.deliverCityIds ?? []).length === 0) {
      errors.push({ field: "deliverCities", code: "min_items" });
    }
  } else {
    if ((input.servesCityIds ?? []).length === 0) {
      errors.push({ field: "servesCities", code: "min_items" });
    }
  }

  const paymentMethods = input.paymentMethods ?? [];
  if (paymentMethods.length === 0) {
    errors.push({ field: "paymentMethods", code: "min_items" });
  } else if (
    paymentMethods.some(method => !["cash", "cliq_transfer", "deferred", "checks"].includes(method))
  ) {
    errors.push({ field: "paymentMethods", code: "invalid" });
  }

  const contactPhone = textOrNull(input.contactPhone);
  if (contactPhone === null) {
    errors.push({ field: "contactPhone", code: "required" });
  } else if (!isJordanianPhoneNumber(contactPhone)) {
    errors.push({ field: "contactPhone", code: "invalid" });
  }

  const whatsappMode = input.whatsappMode ?? null;
  const contactIsMobile = contactPhone !== null && isJordanianMobileNumber(contactPhone);
  if (whatsappMode === null) {
    errors.push({ field: "whatsappMode", code: "required" });
  } else if (whatsappMode === "same" && !contactIsMobile) {
    errors.push({ field: "whatsappMode", code: "landline_no_whatsapp" });
  } else if (whatsappMode === "other") {
    const whatsappPhone = textOrNull(input.whatsappPhone);
    if (whatsappPhone === null) {
      errors.push({ field: "whatsappPhone", code: "required" });
    } else if (!isJordanianMobileNumber(whatsappPhone)) {
      errors.push({ field: "whatsappPhone", code: "invalid" });
    }
  }

  const hasWhatsapp =
    whatsappMode === "same" || (whatsappMode === "other" && textOrNull(input.whatsappPhone) !== null);
  if (hasWhatsapp && input.preferredChannel == null) {
    errors.push({ field: "preferredChannel", code: "required" });
  } else if (!hasWhatsapp && input.preferredChannel != null && input.preferredChannel !== "call") {
    errors.push({ field: "preferredChannel", code: "invalid" });
  }

  const hours = input.contactHours ?? null;
  if (hours === null || hours.always === undefined) {
    errors.push({ field: "contactHours", code: "required" });
  } else if (hours.always !== true) {
    const days = hours.days ?? [];
    if (days.length === 0) {
      errors.push({ field: "contactHours", code: "min_days" });
    } else if (days.some(day => !["sat", "sun", "mon", "tue", "wed", "thu", "fri"].includes(day))) {
      errors.push({ field: "contactHours", code: "invalid_days" });
    }
    const from = textOrNull(hours.from);
    const to = textOrNull(hours.to);
    if (from === null || !TIME_FORMAT.test(from) || to === null || !TIME_FORMAT.test(to)) {
      errors.push({ field: "contactHours", code: "invalid_time" });
    } else if (to <= from) {
      errors.push({ field: "contactHours", code: "end_not_after_start" });
    }
  }
  return errors;
}

/** تحقق الخطوة الحالية وحدها («التالي» — S-05). */
export function validateListingEditorStep(
  input: ListingEditorInput,
  refs: Map<number, EditorCategoryRefClient>,
  photos: number,
  step: 1 | 2 | 3,
): EditorFieldError[] {
  if (step === 1) return validateStepOne(input, refs, photos);
  if (step === 2) return validateStepTwo(input, refs);
  return validateStepThree(input, refs);
}

/** التحقق الكامل (الإرسال — S-06): الخطوات الثلاث كلها. */
export function validateListingForSubmitClient(
  input: ListingEditorInput,
  refs: Map<number, EditorCategoryRefClient>,
  photos: number,
): EditorFieldError[] {
  return [
    ...validateStepOne(input, refs, photos),
    ...validateStepTwo(input, refs),
    ...validateStepThree(input, refs),
  ];
}

/** تحقق ملف المورد (S-03): الاسم 2-60 والنوع من السبعة والشروط. */
export function validateVendorProfileInputClient(
  displayName: string | null,
  vendorType: string | null,
  termsAccepted: boolean,
): EditorFieldError[] {
  const errors: EditorFieldError[] = [];
  if (displayName === null || displayName.length < 2) {
    errors.push({ field: "displayName", code: "too_short" });
  } else if (displayName.length > 60) {
    errors.push({ field: "displayName", code: "too_long" });
  }
  const types = [
    "manufacturer",
    "importer",
    "distributor",
    "wholesaler",
    "shop",
    "local_maker",
    "service_provider",
  ];
  if (vendorType === null || !types.includes(vendorType)) {
    errors.push({ field: "vendorType", code: "invalid" });
  }
  if (!termsAccepted) {
    errors.push({ field: "termsAccepted", code: "required" });
  }
  return errors;
}
