/**
 * اختبار تطابق قواعد التحقق — جهة الخادم (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2): نفس حالات نسخة العميل حرفياً
 * (client/src/application/market/marketValidation.parity.test.ts — الجهة
 * الأخرى من الزوج) والخرج المتوقع واحد — نجاح الاختبارين معاً يثبت أن
 * قواعد الحقول واحدة على الخادم والعميل (مصدر واحد عملياً).
 */
import { describe, expect, it } from "vitest";
import {
  validateListingForSubmit,
  validateVendorProfileInput,
  type EditorCategoryRef,
  type ListingEditorInput,
} from "../domain/marketEditorRules.ts";

const refs = new Map<number, EditorCategoryRef>();
refs.set(10, {
  id: 10,
  parentId: null,
  kind: "product",
  childrenCount: 1,
  properties: [{ id: 1, valueIds: [311, 312] }],
});
refs.set(11, { id: 11, parentId: 10, kind: "product", childrenCount: 0, properties: [] });
refs.set(20, { id: 20, parentId: null, kind: "both", childrenCount: 0, properties: [] });
refs.set(30, { id: 30, parentId: null, kind: "service", childrenCount: 0, properties: [] });

const FULL_INPUT: ListingEditorInput = {
  title: "كراتين شحن مضلعة 40×30 سم",
  description: "كراتين مضلعة بقياسات دقيقة، تجهيز خلال يومين، وتغليف آمن للنقل.",
  categoryId: 10,
  subcategoryId: 11,
  condition: "new",
  madeInJordan: true,
  propertyValueIds: [311],
  priceMode: "fixed",
  price: "12.500",
  unitId: "carton",
  minQty: "10",
  multiplier: "1",
  availability: "available",
  options: [],
  cityId: 1,
  areaId: 101,
  deliveryMode: "deliver",
  deliverCityIds: [1],
  paymentMethods: ["cash"],
  contactPhone: "0791234567",
  whatsappMode: "none",
  preferredChannel: "call",
  contactHours: { always: true },
};

function errorsOf(input: ListingEditorInput, photos: number): string[] {
  return validateListingForSubmit(input, { categories: refs }, photos).map(
    error => `${error.field}:${error.code}`,
  );
}

describe("قواعد تحقق المحرر — الخادم (زوج التطابق مع العميل)", () => {
  it("إعلان كامل صحيح: لا أخطاء", () => {
    expect(errorsOf(FULL_INPUT, 1)).toEqual([]);
  });

  it("ناقص كلياً: مجموعة الأخطاء الكاملة بالحقول والأكواد", () => {
    const incomplete: ListingEditorInput = {
      title: "قصير",
      description: "وصف قصير",
      propertyValueIds: [],
      options: [],
      deliverCityIds: [],
      paymentMethods: [],
      contactHours: { always: false, days: [], from: null, to: null },
    };
    expect(errorsOf(incomplete, 0)).toEqual([
      "photos:min_items",
      "title:too_short",
      "category:required",
      "description:too_short",
      "priceMode:required",
      "availability:required",
      "city:required",
      "city:area_required",
      "servesCities:min_items",
      "paymentMethods:min_items",
      "contactPhone:required",
      "whatsappMode:required",
      "contactHours:min_days",
      "contactHours:invalid_time",
    ]);
  });

  it("الشرائح: أقل من اثنتين، ثم غير متزايدة، ثم سعر مرتفع", () => {
    expect(
      errorsOf({ ...FULL_INPUT, priceMode: "tiered", tiers: [{ fromQty: "10", unitPrice: "1.000" }] }, 1),
    ).toContain("tiers:min_items");
    expect(
      errorsOf(
        {
          ...FULL_INPUT,
          priceMode: "tiered",
          tiers: [
            { fromQty: "10", unitPrice: "1.000" },
            { fromQty: "10", unitPrice: "0.900" },
          ],
        },
        1,
      ),
    ).toContain("tiers:not_increasing");
    expect(
      errorsOf(
        {
          ...FULL_INPUT,
          priceMode: "tiered",
          tiers: [
            { fromQty: "10", unitPrice: "1.000" },
            { fromQty: "20", unitPrice: "1.200" },
          ],
        },
        1,
      ),
    ).toContain("tiers:not_decreasing");
  });

  it("المضاعف: أقل طلب ليس من مضاعفاته", () => {
    expect(errorsOf({ ...FULL_INPUT, multiplier: "10", minQty: "15" }, 1)).toContain("minQty:not_multiple");
  });

  it("الأرضي لا يعمل على واتساب (الوضع نفسه)", () => {
    expect(
      errorsOf(
        { ...FULL_INPUT, contactPhone: "065333444", whatsappMode: "same", preferredChannel: "call" },
        1,
      ),
    ).toContain("whatsappMode:landline_no_whatsapp");
  });

  it("وقت النهاية قبل البداية", () => {
    expect(
      errorsOf(
        {
          ...FULL_INPUT,
          contactHours: { always: false, days: ["sat"], from: "18:00", to: "09:00" },
        },
        1,
      ),
    ).toContain("contactHours:end_not_after_start");
  });

  it("ملف المورد: الاسم القصير والنوع الغريب وبلا شروط", () => {
    const errors = validateVendorProfileInput("م", "strange_type").map(
      error => `${error.field}:${error.code}`,
    );
    expect(errors).toEqual(["displayName:too_short", "vendorType:invalid"]);
  });
});
