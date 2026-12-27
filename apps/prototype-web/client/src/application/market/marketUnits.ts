/**
 * صيغ وحدات البيع السبع عشرة للعرض (الموجة 1؛ مواصفة الشاشات 3.6: «لكل
 * وحدة ثلاث صيغ في الكتالوج»): القيم العربية كلها من كتالوج mk.* بمفاتيح
 * `mk.unit.{id}.{singular|plural|definite}` — لا نص عربي في هذا الملف؛
 * القيم نفسها التي زرعها التوأم الخادمي في `worker/domain/marketRef.ts`
 * (نفس الجدول في المواصفة). قاعدة العدد (3.6): الصحيح من 3 إلى 10 جمع،
 * وما عداه (1 و2 و11 فأكثر والكسور) مفرد: «10 كراتين»، و«2 طن»،
 * و«500 حبة»، و«2.5 كيلو». «أخرى» (نص حر حتى 15 حرفاً) يعرض كما كتبه
 * المورد في الصيغ الثلاث.
 */

import { t, type MkStringKey } from "./strings";

export interface MarketUnitForms {
  /** المفرد: «كرتونة» — ومع العدد: «2 كرتونة» و«500 حبة». */
  singular: string;
  /** الجمع (3 إلى 10): «10 كراتين». */
  plural: string;
  /** المعرّف («سعر …»): «سعر الكرتونة»، وبعد السعر «/ كرتونة». */
  definite: string;
}

/** مفاتيح الوحدات القانونية نفسها التي يقبلها عمود mk_listing.unit. */
const UNIT_IDS: readonly string[] = [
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
];

function unitKey(unitId: string, form: "singular" | "plural" | "definite"): MkStringKey {
  return `mk.unit.${unitId}.${form}` as MkStringKey;
}

/** الوحدات بمفاتيحها القانونية — تُقرأ من الكتالوج عند أول استعمال. */
export function marketUnitForms(unitId: string): MarketUnitForms | null {
  if (!UNIT_IDS.includes(unitId)) return null;
  return {
    singular: t(unitKey(unitId, "singular")),
    plural: t(unitKey(unitId, "plural")),
    definite: t(unitKey(unitId, "definite")),
  };
}

/** وحدة «أخرى»: نص المورد الحر نفسه في الصيغ الثلاث (3.6). */
export function unitFormsFor(unitId: string, unitOther: string | null): MarketUnitForms | null {
  if (unitId === "other") {
    const text = unitOther?.trim();
    if (text === undefined || text === "") return null;
    return { singular: text, plural: text, definite: text };
  }
  return marketUnitForms(unitId);
}

/** العدد مع الوحدة (3.6): الصحيح 3-10 جمع، وما عداه مفرد. */
export function quantityWithUnit(quantity: string, forms: MarketUnitForms): string {
  const asNumber = Number(quantity);
  const isWhole = Number.isInteger(asNumber);
  const word = isWhole && asNumber >= 3 && asNumber <= 10 ? forms.plural : forms.singular;
  return `${quantity} ${word}`;
}
