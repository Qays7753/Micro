/**
 * Market reference constants (سوق Micro — الموجة 0، أمر
 * docs/market/orders/wave-0.md الخطوة 4):
 * - وحدات البيع السبع عشرة (الكونسبت §8.4 / مواصفة الشاشات 3.6) — لكل وحدة
 *   ثلاث صيغ: المفرد، والجمع (3 إلى 10)، والمعرّف («سعر …»)، وصيغة العدد
 *   قاعدة 3.6 (الصحيح 3-10 جمع، وما عداه مفرد).
 * - طرق الدفع الأربع (الكونسبت §8.2: نقداً · CliQ أو تحويل · آجل · شيكات)
 *   — القيم الكانونية نفسها التي يقبلها عمود mk_listing.payment_methods.
 * - أنواع المورد السبعة (الكونسبت §14.1: مصنّع · مستورد · موزّع · تاجر
 *   جملة · محل · منتج محلي · مقدم خدمة) — نفس قيم CHECK عمود
 *   mk_vendor.vendor_type.
 * مدخلات نقيّة بلا HTTP ولا تخزين؛ النصوص العربية هنا بيانات مرجع (تُعرض
 * في الواجهة كما هي في موجات الواجهات عبر كتالوج mk.*)، لا نصوص واجهة
 * تكتب مباشرة في الكود.
 */

export interface MarketUnit {
  /** القيمة الكانونية لعمود mk_listing.unit. */
  id: string;
  /** المفرد: «كرتونة» (ومعه العدد: «2 كرتونة»، و«500 حبة»). */
  singular: string;
  /** الجمع (3 إلى 10): «10 كراتين». */
  plural: string;
  /** المعرّف («سعر …»): «سعر الكرتونة»، وبعد السعر «/ كرتونة». */
  definite: string;
}

export const MARKET_UNITS: MarketUnit[] = [
  { id: "piece", singular: "حبة", plural: "حبات", definite: "الحبة" },
  { id: "carton", singular: "كرتونة", plural: "كراتين", definite: "الكرتونة" },
  { id: "box", singular: "علبة", plural: "علب", definite: "العلبة" },
  { id: "pack", singular: "طرد", plural: "طرود", definite: "الطرد" },
  { id: "dozen", singular: "دزينة", plural: "دزينات", definite: "الدزينة" },
  { id: "bag", singular: "كيس", plural: "أكياس", definite: "الكيس" },
  { id: "sack", singular: "شوال", plural: "شوالات", definite: "الشوال" },
  { id: "roll", singular: "رول", plural: "رولات", definite: "الرول" },
  { id: "board", singular: "لوح", plural: "ألواح", definite: "اللوح" },
  { id: "kilo", singular: "كيلو", plural: "كيلوات", definite: "الكيلو" },
  { id: "ton", singular: "طن", plural: "أطنان", definite: "الطن" },
  { id: "liter", singular: "لتر", plural: "لترات", definite: "اللتر" },
  { id: "gallon", singular: "غالون", plural: "غالونات", definite: "الغالون" },
  { id: "meter", singular: "متر", plural: "أمتار", definite: "المتر" },
  { id: "square_meter", singular: "متر مربع", plural: "أمتار مربعة", definite: "المتر المربع" },
  { id: "cubic_meter", singular: "متر مكعب", plural: "أمتار مكعبة", definite: "المتر المكعب" },
  { id: "set", singular: "طقم", plural: "أطقم", definite: "الطقم" },
];

/** طرق الدفع الأربع — قيم mk_listing.payment_methods (الكونسبت §8.2). */
export interface MarketPaymentMethod {
  id: string;
  label: string;
}

export const MARKET_PAYMENT_METHODS: MarketPaymentMethod[] = [
  { id: "cash", label: "نقداً" },
  { id: "cliq_transfer", label: "CliQ أو تحويل" },
  { id: "deferred", label: "آجل" },
  { id: "checks", label: "شيكات" },
];

/** أنواع المورد السبعة — قيم mk_vendor.vendor_type (الكونسبت §14.1). */
export interface MarketVendorType {
  id: string;
  label: string;
}

export const MARKET_VENDOR_TYPES: MarketVendorType[] = [
  { id: "manufacturer", label: "مصنّع" },
  { id: "importer", label: "مستورد" },
  { id: "distributor", label: "موزّع" },
  { id: "wholesaler", label: "تاجر جملة" },
  { id: "shop", label: "محل" },
  { id: "local_maker", label: "منتج محلي" },
  { id: "service_provider", label: "مقدم خدمة" },
];
