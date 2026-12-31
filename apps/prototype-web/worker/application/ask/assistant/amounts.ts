/**
 * قارئ المبالغ البسيط (أمر خادم المساعد الذكي 31/12/2026 — ذ5): «كل مبلغ له
 * أصل في نص المستخدم». معزول في هذا الملف كي يُستبدل بقارئ الوكيل الثاني
 * دون لمس شيء آخر: الدالة `readAmountsInText` وحدها هي العقد.
 *
 * القارئ يقرأ الأرقام المكتوبة فقط (بأي أرقام والفاصلة العشرية)، ولا يحلّ
 * الكلمات («عشرين ونص») ولا الحساب («سبعة ونص وديناران») — ما لا يظهر
 * حرفياً يبقى بلا أصل فيُعلَّم تخميناً ويُراجعه المستخدم.
 */

/** نص عشري مطبَّع: "9.50" → "9.5"، "١٢" → "12"، "1,500" → "1500"؛ غير الصحيح null. */
export function normalizeDecimal(value: string): string | null {
  const unified = value
    .trim()
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/,/g, "")
    .replace(/[٫،]/g, ".");
  if (!/^\d+(\.\d+)?$/.test(unified)) return null;
  const [whole, fraction = ""] = unified.split(".");
  const trimmedFraction = fraction.replace(/0+$/, "");
  return `${whole!.replace(/^0+(?=\d)/, "")}${trimmedFraction.length > 0 ? `.${trimmedFraction}` : ""}`;
}

/** نص عشري بالدينار → فلس صحيح (تقريب لأقرب فلس)؛ غير الصحيح null. */
export function decimalToFils(value: string): number | null {
  const normalized = normalizeDecimal(value);
  return normalized === null ? null : Math.round(Number(normalized) * 1000);
}

/** نص عشري → كمية بالألف (milli)؛ غير الصحيح null. */
export function decimalToMilli(value: string): number | null {
  return decimalToFils(value);
}

/** كل مبلغ مكتوب في النص (بالدينار كما قاله المستخدم)، أرقاماً مطبَّعة. */
export function readAmountsInText(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .matchAll(/\d+(?:[.,٫]\d+)?/g)) {
    const normalized = normalizeDecimal(match[0]);
    if (normalized !== null) found.add(normalized);
  }
  return found;
}
