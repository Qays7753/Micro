/**
 * باب كتالوج نصوص ديليفري v2 (خطة التسليم 2أ بند 9): `t(key)` للنص الصريح
 * و`tf(key, vars)` لنص بمتغيرات {هكذا} — كلاهما يرمي فشلًا مغلقًا على
 * المجهول/الناقص: لا نص افتراضي ولا سقوط صامت (نمط كتالوج مانج نفسه).
 *
 * رسالة الرمي إنجليزية عمدًا (رسالة مطوّر لا مستخدم). المتغير {x} يُعوّض
 * بقيمته من vars؛ أي متغير في النص بلا قيمة يرمي — الخطأ في الاستدعاء
 * يظهر فورًا ولا يخرج نصًا فيه {ناقص}.
 */
import { DL_STRINGS_AR } from "./ar";
import type { DeliveryStringKey } from "./keys";

export type { DeliveryStringKey } from "./keys";
export { DL_STRING_KEYS } from "./keys";
export { DL_STRINGS_AR } from "./ar";

/** نص ديليفري العربي لمفتاح معروف — يرمي على المجهول (فشل مغلق). */
export function t(key: DeliveryStringKey): string {
  const text = DL_STRINGS_AR[key];
  if (text === undefined) {
    throw new Error(`Unknown delivery string key: ${key}`);
  }
  return text;
}

/** نص بمتغيرات: يعوّض كل {متغير} — يرمي على مفتاح مجهول أو متغير ناقص. */
export function tf(key: DeliveryStringKey, vars: Record<string, string | number>): string {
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
    throw new Error(`Unfilled delivery string variables for ${key}: ${missing.join(", ")}`);
  }
  return text;
}
