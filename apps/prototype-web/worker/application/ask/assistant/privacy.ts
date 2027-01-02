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

import {
  normalizeArabic,
  tokenizeArabic,
  type Token,
} from "../../../../../../src/domain/ask/understanding/normalize.js";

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

/** بريد إلكتروني، أو رابط (http/https/www)، أو رمز قوسين مزدوج `{{…}}` يدّعي رمز رقم. */
const CONTACT_SOURCE = String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/\S+|www\.\S+|\{\{[^{}]*\}\}`;

/** حذف البريد والروابط ورموز `{{}}` من نص قبل إرساله — تُحذف ولا تُستبدل. */
export function stripContacts(text: string): string {
  return text.replace(new RegExp(CONTACT_SOURCE, "gi"), "");
}

/** هل في النص بريد أو رابط أو رمز `{{}}`؟ */
export function hasContact(text: string): boolean {
  return new RegExp(CONTACT_SOURCE, "i").test(text);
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

const foldedWords = (text: string): Token[] => {
  const folded = normalizeArabic(text);
  return tokenizeArabic(folded.text).map(token => ({
    text: token.text.toLowerCase(),
    start: folded.origins[token.start] ?? 0,
    end: (folded.origins[token.end - 1] ?? 0) + 1,
  }));
};

/** بادئة لاصقة قبل الاسم («لرنا»، «ولرنا»، «وبرنا») أو null إن لم تكن الكلمة هي الاسم. */
function prefixBefore(word: string, name: string): string | null {
  if (word === name) return "";
  /* «للحسن» = ل + الحسن. */
  if (name.startsWith("ال") && /^[وف]?لل/u.test(word) && word.replace(/^[وف]?لل/u, "") === name.slice(2))
    return word.startsWith("لل") ? "ل" : `${word.charAt(0)}ل`;
  if (name.length < 2 || !word.endsWith(name)) return null;
  const prefix = word.slice(0, word.length - name.length);
  return /^[وف]?[بلك]?$/u.test(prefix) ? prefix : null;
}

/**
 * رموز الأسماء: «شخص 1» للأول… الأطول أولاً كي لا يبتلع اسم قصير جزءاً من
 * اسم أطول («محمد» داخل «أبو محمد»). المطابقة على الكلمة كاملة، بعد توحيد
 * الإملاء («هبه» و«هبة»)، ومع البادئة اللاصقة («لرنا» ← «لشخص 1») — حتى لا
 * يخرج الاسم بأي كتابة منها (مراجعة PR #509، 01/01/2027).
 */
export function createNameTokenizer(registeredNames: readonly string[]): NameTokenizer {
  const names = [...new Set(registeredNames.map(name => name.trim()).filter(name => name.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  const tokenOfName = new Map(names.map((name, index) => [name, `شخص ${index + 1}`] as const));
  const entries = names
    .map((name, index) => ({ token: `شخص ${index + 1}`, words: foldedWords(name).map(word => word.text) }))
    .filter(entry => entry.words.length > 0)
    .sort((a, b) => b.words.length - a.words.length);

  const matchAt = (words: readonly Token[], start: number) => {
    for (const { token, words: expected } of entries) {
      const prefix = prefixBefore(words[start]?.text ?? "", expected[0] ?? "");
      if (prefix === null) continue;
      if (expected.every((part, offset) => offset === 0 || words[start + offset]?.text === part))
        return { token, length: expected.length, prefix };
    }
    return null;
  };

  return {
    names,
    clean: (text: string) => {
      if (entries.length === 0) return text;
      const words = foldedWords(text);
      let out = "";
      let copied = 0;
      for (let index = 0; index < words.length; index += 1) {
        const hit = matchAt(words, index);
        const first = words[index];
        const last = hit === null ? undefined : words[index + hit.length - 1];
        if (hit === null || first === undefined || last === undefined) continue;
        out += text.slice(copied, first.start) + hit.prefix + hit.token;
        copied = last.end;
        /* التشكيل اللاحق («رنا\u064B») جزء من الاسم. */
        while (/\p{M}/u.test(text.charAt(copied))) copied += 1;
        index += hit.length - 1;
      }
      return out + text.slice(copied);
    },
    restore: (text: string) =>
      text.replace(
        /شخص (\d{1,3})(?![\p{L}\p{N}])/gu,
        (match, index: string) => names[Number(index) - 1] ?? match,
      ),
    tokenOf: (name: string) => tokenOfName.get(name.trim()),
  };
}
