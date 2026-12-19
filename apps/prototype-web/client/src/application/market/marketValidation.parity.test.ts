/**
 * اختبار تطابق قواعد التحقق (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2): نسخة العميل من القواعد تُطابق
 * نسخة الخادم — الحالات نفسها حرفياً في worker/tests/market.wave4.rules.test.ts
 * (الجهة الأخرى من الزوج) والخرج المتوقع واحد، فنجاح الاختبارين معاً يثبت
 * التكافؤ دون استيراد عابر للحدود.
 */
import { describe, expect, it } from "vitest";
import {
  buildEditorCategoryRefs,
  validateListingForSubmitClient,
  validateVendorProfileInputClient,
  type EditorCategoryRefClient,
} from "@/application/market/marketValidation";
import type { BrowseCategoryNodeDto, MarketPropertyRefDto } from "@/application/market/marketBrowseV2";
import type { ListingEditorInput } from "@/application/market/marketEditor";

const categories: BrowseCategoryNodeDto[] = [
  {
    id: 10,
    parentId: null,
    nameFull: "التغليف والتعبئة",
    nameShort: "التغليف",
    icon: null,
    kind: "product",
    sort: 1,
    listingCount: 0,
  },
  {
    id: 11,
    parentId: 10,
    nameFull: "علب وصناديب كرتون",
    nameShort: null,
    icon: null,
    kind: "product",
    sort: 1,
    listingCount: 0,
  },
  {
    id: 20,
    parentId: null,
    nameFull: "أخرى",
    nameShort: "أخرى",
    icon: null,
    kind: "both",
    sort: 2,
    listingCount: 0,
  },
  {
    id: 30,
    parentId: null,
    nameFull: "خدمات تقنية",
    nameShort: "خدمات",
    icon: null,
    kind: "service",
    sort: 3,
    listingCount: 0,
  },
];

const propertiesByMain = new Map<number, MarketPropertyRefDto[]>([
  [
    10,
    [
      {
        id: 1,
        name: "المادة",
        values: [
          { id: 311, value: "كرتون" },
          { id: 312, value: "بلاستيك" },
        ],
      },
    ],
  ],
]);

const refs: Map<number, EditorCategoryRefClient> = buildEditorCategoryRefs(categories, propertiesByMain);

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
  return validateListingForSubmitClient(input, refs, photos).map(error => `${error.field}:${error.code}`);
}

describe("قواعد تحقق المحرر — العميل (زوج التطابق مع الخادم)", () => {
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
    const errors = validateVendorProfileInputClient("م", "strange_type", false).map(
      error => `${error.field}:${error.code}`,
    );
    expect(errors).toEqual(["displayName:too_short", "vendorType:invalid", "termsAccepted:required"]);
  });
});
