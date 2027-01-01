/**
 * تحويل الأعداد التي يعيدها النموذج نصاً (مراجعة PR #509، 01/01/2027: قراءة
 * المبالغ من كلام المستخدم صارت لقارئ فهم الكلام `readAmounts` وحده).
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
