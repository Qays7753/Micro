/**
 * نقطة فحص المدير الواحدة وحارس حساب الإدارة (لوحة الإدارة — المواصفة
 * admin-console-spec-v1.1.md أ.1 وأ.2، قرار D-008):
 *
 *  - أ.1: دالة واحدة «هل هذا الحساب مدير؟» يستدعيها كل مسار إداري بدل
 *    فحوص isAdmin/requireAdmin المتفرقة؛ نفس رمز الرفض (403 admin_only)
 *    ونفس الرسالة كما كانت. حين تُقسم الصلاحية لاحقاً إلى قدرات تتغير
 *    هذه النقطة وحدها لا المسارات.
 *  - أ.2.1: الحارس الواحد الذي يرفض من حساب الإدارة أي عمل تجاري على
 *    الخادم (لا في الواجهة): 403 برمز admin_account_no_business بلا أي
 *    تفصيل إضافي، ويكتب سطر تدقيق (result=denied) يحمل الفعل والمسار.
 *  - أ.2.2: منح الإدارة يرفض حساباً له دور تجاري — الشرط المشترك هو
 *    identityHoldsBusinessRole في authorization.ts (عضوية مساحة عمل نشطة
 *    أو ملف مورد أو ملف سائق أو مشروع Manage أو مشروع توصيل غير محذوف —
 *    M-05 المرحلة 1: الفحوص الخمسة باستعلام EXISTS واحد)، ويستدعيه
 *    bootstrapFirstAdmin وأي منح لاحق.
 */

import { audit } from "../audit.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import type { AuthenticatedContext } from "./session.ts";

/** أ.1 — نقطة فحص المدير الواحدة: ترمي 403 admin_only عند الفشل. */
export function requireAdmin(auth: AuthenticatedContext): void {
  if (!auth.isAdmin) throw new HttpError(403, "forbidden", { reason: "admin_only" });
}

/** أ.14.4 (لوحة الإدارة — الخطوة 3، أمر المالك 12/12/2026): الحد الأدنى
 * الموحّد لطول السبب الإداري بعد التقليم — 3 أحرف — القيمة نفسها في كل
 * مواضع الخادم الإدارية (إيقاف الهوية ورفعه والإلغاء الإداري في adminPanel،
 * وتحديث الإعدادات في system)، وهي الأكثر استعمالاً في شاشات الإدارة
 * (القاعدة 3–300 في مراجعة السوق وإدارة ديليفري v2). الرقم 10 المخصص
 * للسبب الحر في الحقول الجديدة (المواصفة 9.2) لا يمسّه هذا الثابت —
 * موثّق في تقرير الخطوة 3. */
export const ADMIN_REASON_MIN = 3;

/** أ.2.1 — وصف نقطة الدخول التجارية التي يحرسها الرفض الموحد. */
export interface AdminBusinessEntry {
  /** الفعل التجاري (مثل "create_project" أو "delivery_booking"). */
  action: string;
  /** نوع موضوع العمل التجاري كما يظهر في سجل التدقيق. */
  objectType: string;
  /** مسار الدخول كما يُكتب في meta السجل. */
  route: string;
}

/**
 * أ.2.1 — الحارس الواحد لنقاط الدخول التجارية على الخادم: حساب الإدارة
 * لا يعمل عملاً تجارياً ولو بطلب يدوي. الرد 403 برمز admin_account_no_business
 * بلا تفصيل إضافي، وسطر التدقيق result=denied يوثق الفعل والمسار.
 * لغير المدير: لا أثر إطلاقاً (سلوكه كما كان تماماً).
 */
export async function refuseAdminBusinessAction(
  db: Db,
  auth: AuthenticatedContext,
  entry: AdminBusinessEntry,
  now: number,
): Promise<void> {
  if (!auth.isAdmin) return;
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "admin_business_action_denied",
      objectType: entry.objectType,
      objectId: null,
      result: "denied",
      meta: { action: entry.action, route: entry.route },
    },
    now,
  );
  throw new HttpError(403, "admin_account_no_business");
}
