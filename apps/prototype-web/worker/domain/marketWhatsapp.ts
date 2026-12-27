/**
 * سوق-80 (أمر phase4-final): واتساب متاح فقط حين whatsapp_mode يساوي
 * "same" أو "other" — القيمة الفارغة أو المجهولة أو "none" كلها غير
 * متاحة. دالة واحدة مشتركة يستعملها بناء تفاصيل الإعلان (زر واتساب في
 * marketDetailBuild) ورفض قناة التواصل (marketContact) معاً.
 */
export function isWhatsappAvailable(mode: string | null | undefined): boolean {
  return mode === "same" || mode === "other";
}
