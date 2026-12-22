/**
 * تنظيف جلسات الشبكة المنتهية/الملغاة (أمر ما قبل الإطلاق 4.6 — SYS-81):
 * مهمة مجدولة تمسح صفوف network_session التي مضى على موتها 90 يومًا —
 * المنتهية (expires_at) والملغاة (revoked_at) معًا. الاحتفاظ موثق: السجل
 * يبقى للتحقيق ثلاثة أشهر ثم يغادر (الصف كله هاش لا رمز خام — لا سر
 * يُحتفظ به)، والجلسات الحية لا تُمس أبدًا. مدخل نقي — الجدولة والاختبارات.
 */

import type { Db } from "../../db/db.ts";

/** مدة الاحتفاظ بعد موت الجلسة قبل مسح صفها — 90 يومًا. */
export const SESSION_RETENTION_AFTER_DEATH_MS = 90 * 24 * 60 * 60 * 1000;

/** حد الدفعة الواحدة — تشغيل متكرر يفرّغ الباقي (لا معاملات طويلة). */
const SWEEP_BATCH_LIMIT = 200;

export interface SessionSweepSummary {
  /** ما حُذف في هذه الدفعة (قد يبقى بعدها آخرون — الدفعات التالية تكمل). */
  deleted: number;
  processedAt: number;
}

/** مسح دفعة من الجلسات الميتة الأقدم من مدة الاحتفاظ. */
export async function sweepDeadSessions(db: Db, now: number): Promise<SessionSweepSummary> {
  const cutoff = now - SESSION_RETENTION_AFTER_DEATH_MS;
  const result = await db
    .prepare(
      "DELETE FROM network_session WHERE id IN (" +
        "SELECT id FROM network_session " +
        "WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?) " +
        "LIMIT ?)",
    )
    .bind(cutoff, cutoff, SWEEP_BATCH_LIMIT)
    .run();
  return { deleted: Number(result.meta.changes ?? 0), processedAt: now };
}
