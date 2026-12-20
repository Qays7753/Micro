/**
 * باب كتالوج نصوص سوق Micro v2 (الموجة 1 — مواصفة الشاشات 0.4(7)): `t(key)`
 * للنص الصريح و`tf(key, vars)` لنص بمتغيرات {هكذا} — كلاهما يرمي فشلاً
 * مغلقاً على المجهول/الناقص: لا نص افتراضي ولا سقوط صامت (نمط كتالوج
 * ديليفري ومانج نفسه).
 *
 * رسالة الرمي إنجليزية عمداً (رسالة مطوّر لا مستخدم). المتغير {x} يُعوّض
 * بقيمته من vars؛ أي متغير في النص بلا قيمة يرمي — الخطأ في الاستدعاء
 * يظهر فوراً ولا يخرج نصاً فيه {ناقص}.
 */
import { MK_STRINGS_AR } from "./ar";
import type { MkStringKey } from "./keys";

export type { MkStringKey } from "./keys";
export { MK_STRING_KEYS } from "./keys";
export { MK_STRINGS_AR } from "./ar";

/** نص السوق العربي لمفتاح معروف — يرمي على المجهول (فشل مغلق). */
export function t(key: MkStringKey): string {
  const text = MK_STRINGS_AR[key];
  if (text === undefined) {
    throw new Error(`Unknown market string key: ${key}`);
  }
  return text;
}

/** نص بمتغيرات: يعوّض كل {متغير} — يرمي على مفتاح مجهول أو متغير ناقص. */
export function tf(key: MkStringKey, vars: Record<string, string | number>): string {
  let text = t(key);
  const missing: string[] = [];
  text = text.replace(/\{[^}]+\}/g, match => {
    const name = match.slice(1, -1);
    if (!(name in vars)) {
      missing.push(name);
      return match;
    }
    return String(vars[name]);
  });
  if (missing.length > 0) {
    throw new Error(`Unfilled market string variables for ${key}: ${missing.join(", ")}`);
  }
  return text;
}
