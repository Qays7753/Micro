/**
 * باب كتالوج نصوص ملف الحساب (pf.*) — إصلاح ما قبل الإطلاق 4.6 (أمر
 * المالك 23/12/2026): `t(key)` للنص الصريح — يرمي فشلاً مغلقاً على
 * المجهول: لا نص افتراضي ولا سقوط صامت (نمط كتالوج ديليفري ومانج
 * والسوق نفسه). لا tf() هنا: لا متغيرات {هكذا} في نصوص هذا الكتالوج.
 *
 * رسالة الرمي إنجليزية عمداً (رسالة مطوّر لا مستخدم).
 */
import { PF_STRINGS_AR } from "./ar";
import type { ProfileStringKey } from "./keys";

export type { ProfileStringKey } from "./keys";
export { PF_STRING_KEYS } from "./keys";
export { PF_STRINGS_AR } from "./ar";

/** نص ملف الحساب العربي لمفتاح معروف — يرمي على المجهول (فشل مغلق). */
export function t(key: ProfileStringKey): string {
  const text = PF_STRINGS_AR[key];
  if (text === undefined) {
    throw new Error(`Unknown profile string key: ${key}`);
  }
  return text;
}
