/**
 * نصيحة الأمان (M-13) وحالة وصول المورد (M-15) (سوق Micro — الموجة 3،
 * أمر docs/market/orders/wave-3.md الخطوة 1؛ الكونسبت §12.2 و§12.7):
 * نقطتا كتابة مسجلتان على mk_user_market_state (0033) وmk_reachability.
 *
 * - النصيحة (M-13): أول ضغطة تواصل للحساب في السوق تفتحها الواجهة؛
 *   «فهمت، تابع» يسجّل القراءة للحساب في الخادم (لا على الجهاز — جدول
 *   0033) فلا تظهر مرة أخرى. الإغلاق بلا الزر لا يسجّل — الحالة تقرأ
 *   قبل كل تواصل والواجهة تقرر. التسجيل محفوظ لأوله (مرة واحدة).
 * - الوصول (M-15): «نعم»/«لا» والسبب من الأربعة المغلقة (8.2) عند
 *   «لا»؛ صف واحد لكل حساب لكل إعلان في اليوم (المفتاح الأساسي) —
 *   التكرار في اليوم نفسه يُعاد بلطف 409. تُرسل بعد المهلة من الإعدادات
 *   (market.reachability_after_ms — MK-16) وتقرأها الإدارة إشارة جودة
 *   (موجة 7)؛ لا تظهر علناً.
 *
 * مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/marketDetailV2.ts.
 */

import { ammanDateString } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";

/** حالة قراءة النصيحة — null حين لم تُقرأ بعد. */
export async function getSafetyAck(db: Db, identityId: string): Promise<number | null> {
  const row = await db
    .prepare("SELECT s.safety_ack_at FROM mk_user_market_state s WHERE s.identity_id = ?")
    .bind(identityId)
    .first<{ safety_ack_at: number | null }>();
  return row?.safety_ack_at ?? null;
}

/** يسجّل قراءة النصيحة — أول قراءة تبقى (مرة واحدة للحساب §12.2). */
export async function acknowledgeSafety(db: Db, identityId: string, now: number): Promise<number | null> {
  await db
    .prepare(
      "INSERT INTO mk_user_market_state (identity_id, safety_ack_at) VALUES (?, ?) " +
        "ON CONFLICT (identity_id) DO NOTHING",
    )
    .bind(identityId, now)
    .run();
  return getSafetyAck(db, identityId);
}

/** أسباب «لا» الأربعة المغلقة (8.2) — قيم CHECK عمود mk_reachability.reason. */
export const REACHABILITY_REASONS = ["no_answer", "wrong_number", "unavailable", "other"] as const;

export type ReachabilityReason = (typeof REACHABILITY_REASONS)[number];

export interface ReachabilitySubmission {
  answer: "yes" | "no";
  reason: ReachabilityReason | null;
}

/** تحقق الجسم: «لا» تُلزم سبباً من الأربعة، و«نعم» لا يُرسل معها سبب. */
export function parseReachabilitySubmission(raw: {
  answer?: unknown;
  reason?: unknown;
}): ReachabilitySubmission {
  if (raw.answer !== "yes" && raw.answer !== "no") {
    throw new HttpError(400, "bad_request", { field: "answer" });
  }
  if (raw.answer === "yes") {
    if (raw.reason !== undefined && raw.reason !== null) {
      throw new HttpError(400, "bad_request", { field: "reason", reason: "reason_not_allowed_for_yes" });
    }
    return { answer: "yes", reason: null };
  }
  if (typeof raw.reason !== "string" || !(REACHABILITY_REASONS as readonly string[]).includes(raw.reason)) {
    throw new HttpError(400, "bad_request", { field: "reason" });
  }
  return { answer: "no", reason: raw.reason as ReachabilityReason };
}

/** يقدّم الإجابة — 409 بلطف عند تكرارها في اليوم نفسه (مرة لكل إعلان). */
export async function submitReachability(
  db: Db,
  identityId: string,
  listingId: string,
  submission: ReachabilitySubmission,
  now: number,
): Promise<void> {
  const listing = await db
    .prepare("SELECT l.status FROM mk_listing l WHERE l.id = ?")
    .bind(listingId)
    .first<{ status: string }>();
  if (listing === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (listing.status !== "published" && listing.status !== "needs_confirm") {
    throw new HttpError(410, "gone", { reason: "listing_unavailable" });
  }
  const day = ammanDateString(now);
  const existing = await db
    .prepare("SELECT 1 AS ok FROM mk_reachability WHERE identity_id = ? AND listing_id = ? AND day = ?::date")
    .bind(identityId, listingId, day)
    .first();
  if (existing !== null) {
    throw new HttpError(409, "conflict", { reason: "already_answered_today" });
  }
  await db
    .prepare(
      "INSERT INTO mk_reachability (identity_id, listing_id, day, answer, reason) VALUES (?, ?, ?::date, ?, ?)",
    )
    .bind(identityId, listingId, day, submission.answer, submission.reason)
    .run();
}
