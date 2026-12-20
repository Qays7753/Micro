/**
 * دعوة الشاشة الرئيسية S-10 (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوتان 0 و1؛ المواصفة S-10 والكونسبت
 * §19.1): هل يجب عرض الدعوة (أول إعلان منشور + لم تُعرض ولم يُرفض —
 * install_invite_state IS NULL بترحيل 0036)، وتسجيل نتيجتها
 * («عُرض/ليس الآن/أضيف» — القيم الثلاث كلها تسدّ إعادة العرض أبداً).
 * المورد حصراً. مدخل نقي بلا HTTP — الاستدعاء في api/ والاختبارات.
 */

import type { Db } from "../db/db.ts";

/** نتيجة تسجيل الدعوة — القيم الكانونية الثلاث (ترحيل 0036). */
export type InstallInviteOutcome = "shown" | "not_now" | "added";

export interface InstallInviteState {
  /** عرض الدعوة: أول إعلان منشور + لم تُعرض/يُرفض قط. */
  show: boolean;
  /* الموجة 8 (أمر wave-8.md الخطوة 5 — §19.1/G-05): الحالة المسجلة نفسها
   * تُعاد للعميل — إذن الإشعارات بعد الإضافة يقرأها في أول فتح
   * standalone (زر «أُضيف» في S-10 = الحالة added). */
  state: InstallInviteOutcome | null;
}

/** هل يجب عرض S-10؟ — موجة واحدة لكل مورد (القيمة غير الصفرية تسدّ). */
export async function readInstallInvite(db: Db, vendorId: string): Promise<InstallInviteState> {
  const row = await db
    .prepare(
      "SELECT (SELECT COUNT(*)::int FROM mk_listing l WHERE l.vendor_id = ? AND l.status = 'published') " +
        "AS published_n, (SELECT install_invite_state FROM mk_user_market_state m " +
        "JOIN mk_vendor v ON v.identity_id = m.identity_id WHERE v.id = ?) AS invite_state",
    )
    .bind(vendorId, vendorId)
    .first<{ published_n: number; invite_state: InstallInviteOutcome | null }>();
  if (row === null) {
    return { show: false, state: null };
  }
  return { show: Number(row.published_n) > 0 && row.invite_state === null, state: row.invite_state ?? null };
}

/** تسجيل نتيجة الدعوة — مرة واحدة: الصف (أو قيمته) لا يعود NULL أبداً
 * (idempotent على التكرار، والحالة اللاحقة تعكس آخر نتيجة مسجلة؛ الجدول
 * بلا updated_at — عموداه identity_id وsafety_ack_at قبل ترحيل 0036). */
export async function recordInstallInviteOutcome(
  db: Db,
  identityId: string,
  outcome: InstallInviteOutcome,
): Promise<{ recorded: boolean }> {
  const result = await db
    .prepare(
      "INSERT INTO mk_user_market_state (identity_id, install_invite_state) VALUES (?, ?) " +
        "ON CONFLICT (identity_id) DO UPDATE SET install_invite_state = EXCLUDED.install_invite_state",
    )
    .bind(identityId, outcome)
    .run();
  return { recorded: result.meta.changes > 0 };
}
