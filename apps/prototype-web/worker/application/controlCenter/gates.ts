/**
 * مركز التحكم (أمر 2/1/2027 — البندان 3ج و5): بوابات عند مدخل المسارات.
 *
 * بوابة واحدة في ApiRouter.dispatch قبل أي معالج، فكل مسار يُضاف لاحقاً
 * يمرّ منها بلا أن يتذكره أحد:
 *  - وضع الصيانة (البند 5): كل حفظ من المستخدمين (أي شيء ليس قراءة) يرفضه
 *    الخادم 503 maintenance_mode برسالة المالك، ما عدا قائمة صريحة تبقى
 *    تعمل: عمل الإدارة (api/admin/*)، والتشغيل الداخلي (api/internal/*)،
 *    والخروج بأشكاله. القراءات (GET/HEAD) لا تمرّ بأي فحص ولا استعلام.
 *  - «اسأل مايكرو» (البند 3ج): حين يكون متوقفاً ترد كل مساراته (api/ask/*)
 *    503 ask_disabled برسالة الإغلاق، ومسارات إدارته (api/admin/ask/*) تبقى.
 *
 * الكلفة: استعلام واحد (يقرأ كل المفاتيح العامة معاً) على الطلبات التي
 * تحتاج فحصاً فقط — الحفظ وطلبات اسأل مايكرو — ولا شيء على القراءات.
 */
import type { Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { readControlSwitches } from "./switches.ts";

export const MAINTENANCE_MODE_CODE = "maintenance_mode";
export const ASK_DISABLED_CODE = "ask_disabled";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** مسار كامل "a/b/c" — يستعمله الاختبار الذي يمرّ على جدول المسارات كله. */
export function routePathOf(segments: readonly string[]): string {
  return segments.join("/");
}

/** الأعمال التي تبقى تعمل في الصيانة (البند 5) — القائمة الصريحة الواحدة. */
export function isMaintenanceExempt(path: string): boolean {
  return (
    path.startsWith("api/admin/") ||
    path.startsWith("api/internal/") ||
    path === "api/auth/signout" ||
    path === "api/auth/signout-all" ||
    path === "api/auth/signout-others" ||
    /^api\/auth\/sessions\/[^/]+$/.test(path)
  );
}

/** مسارا البلاغين — يبقيان يعملان في الصيانة بمساريهما POST هذين حصراً
 * (أمر «أقسام خارج نماذج المال» 2/1/2027، البند 5): بلاغ المشكلة وبلاغ
 * الانهيار هما وسيلة المستخدم ليقول إن شيئاً لا يعمل. */
const MAINTENANCE_EXEMPT_POSTS: ReadonlySet<string> = new Set([
  "api/problem-reports",
  "api/client/crash-report",
]);

export function isMaintenanceExemptWrite(method: string, path: string): boolean {
  return method.toUpperCase() === "POST" && MAINTENANCE_EXEMPT_POSTS.has(path);
}

export function needsMaintenanceCheck(method: string, path: string): boolean {
  return (
    !READ_METHODS.has(method.toUpperCase()) && !isMaintenanceExempt(path) && !isMaintenanceExemptWrite(method, path)
  );
}

export function needsAskCheck(path: string): boolean {
  return path === "api/ask" || path.startsWith("api/ask/");
}

export async function enforceRouteGates(db: Db, method: string, path: string, now: number): Promise<void> {
  const maintenance = needsMaintenanceCheck(method, path);
  const ask = needsAskCheck(path);
  if (!maintenance && !ask) return;
  const switches = await readControlSwitches(db, now);
  if (maintenance && switches.maintenance.enabled) {
    throw new HttpError(503, MAINTENANCE_MODE_CODE, { message: switches.maintenance.message });
  }
  if (ask && !switches.ask.enabled) {
    throw new HttpError(503, ASK_DISABLED_CODE, { message: switches.ask.message });
  }
}
