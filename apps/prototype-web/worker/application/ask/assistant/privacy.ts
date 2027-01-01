/**
 * تنظيف الخصوصية قبل الإرسال (أمر خادم المساعد الذكي 31/12/2026 — ذ5 وذ6،
 * القسم 2 من 4-AI-INSTRUCTIONS.md): لا رقم هاتف ولا اسم مسجّل يصل النموذج.
 *
 * الهاتف: أي 7 أرقام متتالية أو أكثر ولو بينها مسافات أو شرطات أو أرقام
 * عربية، تُحذف. لا يُحذف مبلغ معه «دينار» أو فاصلة عشرية أو فاصلة آلاف،
 * ولا تاريخ بصيغة YYYY-MM-DD.
 * الأسماء: كل اسم مسجّل في المشروع (زبون، مورد، صاحب موعد) يُستبدل برمز
 * «شخص N» في النص، ومايكرو يعيد الاسم قبل العرض. أسماء المنتجات تبقى.
 */

/** توحيد الأرقام إلى الإنجليزية قبل أي مطابقة: العربية (٠-٩ و۰-۹) والكاملة
 * العرض (０-９) بقيمتها، وأي رقم Unicode آخر (ديوناغارية أو غيرها) يُستبدل
 * بـ0 حتى يُعامل رقماً ولا يمرّ من فحص الأرقام (مراجعة الإغلاق 01/01/2027). */
export function normalizeDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, digit => {
    const code = digit.codePointAt(0) ?? 0;
    if (code < 0x80) return digit;
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    if (code >= 0xff10 && code <= 0xff19) return String(code - 0xff10);
    return "0";
  });
}

/** رقم لا يجوز حذفه: تاريخ ISO، أو رقم بفاصلة عشرية، أو بفاصلة آلاف، أو يليه «دينار». */
const PROTECTED_SOURCE = String.raw`\d{4}-\d{2}-\d{2}|\d+[.,٫]\d+|\d{1,3}(?:,\d{3})+|\d+(?=\s*(?:دينار|دنانير|JD\b))`;

/** رقم هاتف: 7 أرقام أو أكثر ولو بينها مسافات أو شرطات أو أقواس أو نقاط. */
const PHONE_SOURCE = String.raw`\+?\d(?:[\s\-().]*\d){6,}`;

function guardAmounts(normalized: string): { guarded: string; kept: string[] } {
  const kept: string[] = [];
  const guarded = normalized.replace(new RegExp(PROTECTED_SOURCE, "g"), match => {
    kept.push(match);
    return `\u0000${kept.length - 1}\u0000`;
  });
  return { guarded, kept };
}

/** حذف أرقام الهاتف من نص، مع الإبقاء على المبالغ والتواريخ. */
export function stripPhones(text: string): string {
  const { guarded, kept } = guardAmounts(normalizeDigits(text));
  return guarded
    .replace(new RegExp(PHONE_SOURCE, "g"), "")
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => kept[Number(index)]!);
}

/** هل في النص رقم هاتف؟ */
export function hasPhone(text: string): boolean {
  const { guarded } = guardAmounts(normalizeDigits(text));
  return new RegExp(PHONE_SOURCE).test(guarded);
}

export interface NameTokenizer {
  /** النص بعد استبدال الأسماء المسجّلة برموزها. */
  clean(text: string): string;
  /** إعادة الاسم مكان رمزه في ما يُعرض لصاحب المشروع. */
  restore(text: string): string;
  /** الرمز باسمه. */
  tokenOf(name: string): string | undefined;
  /** الأسماء بالترتيب: الرمز N هو `names[N-1]`. */
  readonly names: readonly string[];
}

/**
 * رموز الأسماء: «شخص 1» للأول… الأطول أولاً كي لا يبتلع اسم قصير جزءاً من
 * اسم أطول («محمد» داخل «أبو محمد»). المطابقة على الكلمة كاملة.
 */
export function createNameTokenizer(registeredNames: readonly string[]): NameTokenizer {
  const names = [...new Set(registeredNames.map(name => name.trim()).filter(name => name.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  const tokenOfName = new Map(names.map((name, index) => [name, `شخص ${index + 1}`] as const));
  const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern =
    names.length === 0
      ? null
      : new RegExp(`(?<![\\p{L}\\p{N}])(${names.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return {
    names,
    clean: (text: string) =>
      pattern === null ? text : text.replace(pattern, match => tokenOfName.get(match) ?? match),
    restore: (text: string) =>
      text.replace(
        /شخص (\d{1,3})(?![\p{L}\p{N}])/gu,
        (match, index: string) => names[Number(index) - 1] ?? match,
      ),
    tokenOf: (name: string) => tokenOfName.get(name.trim()),
  };
}
