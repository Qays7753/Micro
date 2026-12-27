/**
 * تحقق التحديث السريع S-02 (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 4): قواعد S-05.2 نفسها على الحقول
 * المسموحة وحدها — الثوابت والمعاونات نفسها من marketValidation.ts
 * (لا نسخة ثانية من القواعد؛ فصل DOC-034 عن ملف التحقق بعد شريط WATCH).
 */

import type { EditorFieldError } from "./marketValidation";
import { NUMERIC_3DP, decimalToMilliUnits, textOrNull } from "./marketValidation";

/* S-02: التحديث السريع (الموجة 5 — أمر wave-5.md الخطوة 4) — قواعد
 * S-05.2 نفسها على الحقول المسموحة وحدها (الأرقام والمضاعفات والشرائح
 * والتوفر وقيم الخيارات) بلا نسخة ثانية من القواعد: الثوابت والرسائل
 * نفس هذا الملف، والخادم مصدر الحقيقة عند الإرسال. ─── */
export interface QuickUpdateInput {
  priceMode: "fixed" | "tiered" | "from" | "contact";
  /** منتج؟ (وحدة/أقل طلب) — يحدد قيم التوفر كالخطوة 2 نفسها. */
  product: boolean;
  price: string | null;
  minQty: string | null;
  multiplier: string | null;
  availability: string | null;
  tiers: { fromQty: string; unitPrice: string }[];
  options: {
    id: string;
    name: string;
    price: string | null;
    minQty: string | null;
    availability: string | null;
  }[];
}

/** تحقق التحديث السريع (S-02) — إرسال فوري فالتحقق الكامل هنا قبل الإرسال. */
export function validateQuickUpdateClient(input: QuickUpdateInput): EditorFieldError[] {
  const errors: EditorFieldError[] = [];
  const multiplier = textOrNull(input.multiplier) ?? "1";
  if (!NUMERIC_3DP.test(multiplier) || Number(multiplier) <= 0) {
    errors.push({ field: "multiplier", code: "invalid" });
  }
  if (input.product) {
    const minQty = textOrNull(input.minQty);
    if (minQty === null || !NUMERIC_3DP.test(minQty) || Number(minQty) <= 0) {
      errors.push({ field: "minQty", code: "required" });
    } else if (NUMERIC_3DP.test(multiplier) && Number(multiplier) > 0) {
      const minMilli = decimalToMilliUnits(minQty);
      const stepMilli = decimalToMilliUnits(multiplier);
      if (minMilli !== null && stepMilli !== null && stepMilli > 0 && minMilli % stepMilli !== 0) {
        errors.push({ field: "minQty", code: "not_multiple" });
      }
    }
  }
  const availability = textOrNull(input.availability);
  const availabilityValues = input.product
    ? ["available", "on_order", "out_of_stock"]
    : ["available", "busy"];
  if (availability === null) {
    errors.push({ field: "availability", code: "required" });
  } else if (!availabilityValues.includes(availability)) {
    errors.push({ field: "availability", code: "invalid" });
  }
  if (input.priceMode === "fixed" || input.priceMode === "from") {
    const price = textOrNull(input.price);
    if (price === null || !NUMERIC_3DP.test(price) || Number(price) <= 0) {
      errors.push({ field: "price", code: "required" });
    }
  }
  if (input.priceMode === "tiered") {
    const tiers = input.tiers;
    if (tiers.length < 2) {
      errors.push({ field: "tiers", code: "min_items" });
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
  for (const option of input.options) {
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
