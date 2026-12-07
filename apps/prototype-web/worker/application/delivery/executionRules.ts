/**
 * Delivery v2 execution rules (delivery plan part 3ج — التنفيذ والإغلاق
 * والمال؛ spec §3.2 deadlines, §11 reason lists and their countedOn values,
 * decision 18's «ثبتت», decision 17's plate rule, and decision 10's report
 * window): the closed constants the execution sheets and the scheduled tick
 * share, the server-side reason→countedOn ledger, the device-time bounds of
 * G-07, and the read-time derivation the plan §3.3 rule 2 requires (any
 * booking past its deadline renders its correct state even before the tick
 * lands — the stored status stays the base, the display is derived).
 *
 * Binding rules this module keeps:
 *  - «كل المهل من جدول 3.2 فقط» (plan §1 rule 10): the fixed 3.2 deadlines
 *    (ساعة/24/48) are constants HERE and nowhere else; the [اقتراح] ones
 *    (the 4h pre-close reminder and the three wall-clock reminder times)
 *    are settings read through settings.ts.
 *  - «على من يُحتسب» قيمة في النظام، ولا تظهر أبداً للسائق ولا لصاحب
 *    المشروع (§11): the countedOn mapping lives HERE — server-only; the
 *    client catalog maps reason keys to their Arabic labels and never sees
 *    a countedOn value.
 *  - «البلاغ نفسه ليس إشارة» (11.8): report reasons carry no countedOn —
 *    the administration decides at case resolution.
 *  - Money: TEXT minor units everywhere; nets are BigInt arithmetic only.
 */

import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import { bookingEvent } from "./bookingDraft.ts";
import { adminCaseTarget, driverBookingTarget, notifyDeliveryV2 } from "./notifications.ts";
import { notifyAdmins } from "./driverValidation.ts";
import { getSetting } from "../../db/db.ts";

/* ─── الثوابت من جدول 3.2 حرفياً (لا إعدادات — لا [اقتراح] عليها) ──────── */

/** §3.2: ظهور «لم يحضر السائق» — الجلب + ساعة. */
export const NO_SHOW_AFTER_PICKUP_HOURS = 1;
/** §3.2: «وصل ← مكتمل تلقائياً» و«مؤكد بلا حركة» و«مع السائق/تعذّر ← لدى
 * الإدارة» — 24 ساعة. */
export const AUTO_CLOSE_HOURS = 24;
export const STUCK_HOURS = 24;
/** قرار 18: مهلة الاعتراض على «لم يحضر» — 48 ساعة. */
export const NO_SHOW_OBJECTION_HOURS = 48;
/** قرار 10: نافذة «بلّغ الإدارة» بعد إغلاق الحجز — 48 ساعة. */
export const REPORT_WINDOW_HOURS = 48;
/** نافذة التقييم §3.2 — تُفتح عند الإغلاق/«ثبتت» (يستهلكها 3د). */
export const RATING_WINDOW_HOURS = 48;
/** G-07: الخادم يقبل وقت الجهاز ضمن حدود معقولة — ماضٍ حتى 48 ساعة
 * (طابور الانقطاع قد يعيد المحاولة بعد ساعات) ومستقبلاً 5 دقائق (انحراف
 * الساعة فقط). */
export const DEVICE_TIME_PAST_HOURS = 48;
export const DEVICE_TIME_FUTURE_MINUTES = 5;

/** الحالات المفتوحة بعد التأكيد — قرار 17: اللوحة تظهر فيها للمالك. */
export const OPEN_POST_CONFIRM_STATUSES: readonly string[] = [
  "confirmed",
  "with_driver",
  "delivery_failed",
  "delivered",
  "with_admin",
];
/** الحالات المغلقة (نهائية). */
export const CLOSED_STATUSES: readonly string[] = [
  "completed",
  "not_completed",
  "cancelled",
  "driver_declined",
  "expired",
];

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/* ─── قوائم الأسباب 11.2–11.8 ومَن يُحتسب عليه كل سبب (الخادم وحده) ────── */

export type CountedOn = "driver" | "project" | "none" | "admin";

export interface ReasonDef {
  /** «على من يُحتسب» — قيمة في النظام لا ترى الواجهة (§11). */
  countedOn: CountedOn;
}

/** 11.2 — إلغاء صاحب المشروع بعد رد السائق (بعد التأكيد فقط). */
export const OWNER_CANCEL_REASONS: Readonly<Record<string, ReasonDef>> = {
  customer_cancelled: { countedOn: "project" },
  goods_not_ready: { countedOn: "project" },
  schedule_changed: { countedOn: "project" },
  driver_requested: { countedOn: "driver" },
  driver_unreachable: { countedOn: "driver" },
  other: { countedOn: "project" },
};

/** 11.3 — إلغاء السائق بعد التأكيد (قبل الجلب). */
export const DRIVER_CANCEL_REASONS: Readonly<Record<string, ReasonDef>> = {
  personal_circumstance: { countedOn: "driver" },
  car_broke_down: { countedOn: "driver" },
  goods_not_ready_on_arrival: { countedOn: "project" },
  owner_requested: { countedOn: "project" },
  owner_unreachable: { countedOn: "project" },
  project_suspended: { countedOn: "none" },
  other: { countedOn: "driver" },
};

/** 11.4 — «تعذّر التسليم». */
export const DELIVERY_FAILURE_REASONS: Readonly<Record<string, ReasonDef>> = {
  customer_did_not_answer: { countedOn: "none" },
  address_wrong: { countedOn: "project" },
  customer_refused: { countedOn: "none" },
  customer_did_not_pay: { countedOn: "none" },
  road_closed: { countedOn: "none" },
  car_problem: { countedOn: "driver" },
  other: { countedOn: "admin" },
};

/** 11.4 يوم كامل — «لماذا تعذّر إكمال اليوم؟». */
export const FULL_DAY_FAILURE_REASONS: Readonly<Record<string, ReasonDef>> = {
  personal_circumstance: { countedOn: "driver" },
  car_problem: { countedOn: "driver" },
  owner_ended_day: { countedOn: "none" },
  other: { countedOn: "admin" },
};

/** 11.5 — «لم أستلم المبلغ» (قرار 20: «سبب آخر» وحده يُحتسب على السائق). */
export const COD_NOT_RECEIVED_REASONS: Readonly<Record<string, ReasonDef>> = {
  project_allowed: { countedOn: "none" },
  customer_paid_project_directly: { countedOn: "none" },
  other: { countedOn: "driver" },
};

/** 11.6 — «هناك مشكلة» (كلها تقرر الإدارة). */
export const PROBLEM_REASONS: Readonly<Record<string, ReasonDef>> = {
  goods_damaged: { countedOn: "admin" },
  pieces_missing: { countedOn: "admin" },
  very_late: { countedOn: "admin" },
  wrong_amount: { countedOn: "admin" },
  wrong_person_or_vehicle: { countedOn: "admin" },
  other: { countedOn: "admin" },
};

/** 11.7 — «الغرض لم يصل» (كلها تقرر الإدارة). */
export const NOT_ARRIVED_REASONS: Readonly<Record<string, ReasonDef>> = {
  customer_says_not_received: { countedOn: "admin" },
  driver_unreachable: { countedOn: "admin" },
  driver_says_lost_or_damaged: { countedOn: "admin" },
  other: { countedOn: "admin" },
};

/** 11.8 — «بلّغ الإدارة» (البلاغ ليس إشارة — بلا countedOn إطلاقاً). */
export const OWNER_REPORT_REASONS: readonly string[] = [
  "wrong_person_or_vehicle",
  "rude_behavior",
  "overcharged",
  "money_not_handed",
  "other",
];
export const DRIVER_REPORT_REASONS: readonly string[] = [
  "fare_not_paid",
  "wrong_request_info",
  "wrong_recorded_amount",
  "goods_not_as_described",
  "rude_behavior",
  "other",
];

/** يتحقق أن المفتاح من القائمة المغلقة ويعيد تعريفه. */
export function requireReasonKey(
  list: Readonly<Record<string, ReasonDef>>,
  key: string,
  field: string,
): ReasonDef {
  const def = list[key];
  if (def === undefined) throw new HttpError(400, "bad_request", { field, reason: "unknown_reason_key" });
  return def;
}

/** G-07: وقت الجهاز داخل الحدود المعقولة (الماضي حتى 48 ساعة، المستقبل
 * 5 دقائق) — وقت الاستلام يسجله الخادم في السجل وupdated_at. */
export function requireDeviceTime(occurredAt: number, now: number, field = "occurredAt"): number {
  if (!Number.isInteger(occurredAt) || occurredAt <= 0) {
    throw new HttpError(400, "bad_request", { field, reason: "not_integer" });
  }
  if (occurredAt > now + DEVICE_TIME_FUTURE_MINUTES * 60 * 1000) {
    throw new HttpError(400, "bad_request", { field, reason: "too_far_future" });
  }
  if (occurredAt < now - DEVICE_TIME_PAST_HOURS * HOUR_MS) {
    throw new HttpError(400, "bad_request", { field, reason: "too_far_past" });
  }
  return occurredAt;
}

/* ─── الحالة المشتقة عند القراءة (خطة §3.3 قاعدة 2 + نموذج البيانات §3) ── */

export interface ExecutionMarks {
  status: string;
  pickupRecordedAt: number | null;
  deliveredAt: number | null;
  failedAt: number | null;
  arrivalEnd: number;
  noShowReportedAt: number | null;
  noShowObjectedAt: number | null;
  noShowSettledAt: number | null;
}

export interface DerivedExecution {
  /** الحالة المعروضة (المشتقة) — قد تسبق ما خزّنته المهمة المجدولة. */
  status: string;
  /** قرار 18: «ثبتت» لم يحضر (انقضت الـ48 ساعة بلا اعتراض ولو لم تعمل
   * المهمة بعد) — يفتح التقييم ويخفي بطاقة الاعتراض. */
  noShowSettled: boolean;
}

/** خطة §3.3 قاعدة 2: «أي حجز مضت مهلته يُعرض بحالته الصحيحة» — الاشتقاق
 * من (status + الأوقات + clock) في طبقة الخدمات، والتخزين أساس. */
export function deriveExecution(marks: ExecutionMarks, now: number): DerivedExecution {
  const { status } = marks;
  if (CLOSED_STATUSES.includes(status)) {
    return {
      status,
      noShowSettled: marks.noShowReportedAt !== null && marks.noShowSettledAt !== null,
    };
  }
  if (
    status === "delivered" &&
    marks.deliveredAt !== null &&
    now >= marks.deliveredAt + AUTO_CLOSE_HOURS * HOUR_MS
  ) {
    return { status: "completed", noShowSettled: false };
  }
  if (
    status === "confirmed" &&
    marks.pickupRecordedAt === null &&
    now >= marks.arrivalEnd + STUCK_HOURS * HOUR_MS
  ) {
    return { status: "not_completed", noShowSettled: false };
  }
  if (status === "with_driver" && now >= marks.arrivalEnd + STUCK_HOURS * HOUR_MS) {
    return { status: "with_admin", noShowSettled: false };
  }
  if (status === "delivery_failed") {
    const anchor = Math.max(marks.arrivalEnd, marks.failedAt ?? 0);
    if (now >= anchor + STUCK_HOURS * HOUR_MS) return { status: "with_admin", noShowSettled: false };
  }
  if (
    status === "not_completed" &&
    marks.noShowReportedAt !== null &&
    marks.noShowObjectedAt === null &&
    marks.noShowSettledAt === null &&
    now >= marks.noShowReportedAt + NO_SHOW_OBJECTION_HOURS * HOUR_MS
  ) {
    return { status, noShowSettled: true };
  }
  return { status, noShowSettled: marks.noShowSettledAt !== null };
}

/* ─── طابور الإدارة ودفتر الإشارات ────────────────────────────────────── */

export type AdminCaseKind =
  | "problem"
  | "not_arrived"
  | "stuck"
  | "no_show_objection"
  | "report"
  | "rating_objection";
export type ReporterSide = "owner" | "driver" | "admin" | "system";

export interface CasePartyRow {
  requesterIdentityId: string;
  driverIdentityId: string;
  bookingNo: number;
  /** أسماء العرض لحمولة الإشعار (§12) — قد تكون null عند الشاحن. */
  driverName?: string | null;
  projectName?: string | null;
}

/** فتح حالة إدارة — حالة تحكم واحدة مفتوحة من كل نوع للحجز (idempotent)،
 * والبلاغات حالات متعددة (كل بلاغ صفه). */
export async function openAdminCase(
  db: Db,
  bookingId: string,
  kind: AdminCaseKind,
  reporterIdentityId: string | null,
  reporterSide: ReporterSide,
  reason: string | null,
  note: string | null,
  now: number,
): Promise<{ caseId: string; duplicate: boolean }> {
  if (kind !== "report") {
    const existing = await db
      .prepare("SELECT id FROM delivery_admin_case WHERE booking_id = ? AND kind = ? AND resolved_at IS NULL")
      .bind(bookingId, kind)
      .first<Record<string, unknown>>();
    if (existing !== null) return { caseId: rowString(existing, "id"), duplicate: true };
  }
  const caseId = newId("dcase", randomToken);
  await db
    .prepare(
      "INSERT INTO delivery_admin_case (id, booking_id, kind, reporter_identity_id, reporter_side, reason, note, opened_at, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(caseId, bookingId, kind, reporterIdentityId, reporterSide, reason, note, now, now)
    .run();
  return { caseId, duplicate: false };
}

/** إغلاق كل حالات التحكم المفتوحة لحجز (عند قرار الإدارة النهائي). */
export async function resolveOpenControlCases(
  db: Db,
  bookingId: string,
  adminIdentityId: string,
  resolutionNote: string,
  countedOn: "driver" | "project" | "none",
  now: number,
): Promise<number> {
  const rows = await db
    .prepare(
      "SELECT id FROM delivery_admin_case WHERE booking_id = ? AND kind != 'report' AND resolved_at IS NULL",
    )
    .bind(bookingId)
    .all<Record<string, unknown>>();
  for (const row of rows.results) {
    await db
      .prepare(
        "UPDATE delivery_admin_case SET resolved_at = ?, resolved_by_identity_id = ?, resolution_note = ?, counted_on = ? WHERE id = ? AND resolved_at IS NULL",
      )
      .bind(now, adminIdentityId, resolutionNote, countedOn, rowString(row, "id"))
      .run();
  }
  return rows.results.length;
}

/** كتابة إشارة في دفتر الإشارات (على من يُحتسب — لا تقرأها الواجهة). */
export async function recordFlag(
  db: Db,
  side: "driver" | "project",
  ids: { driverProfileId: string | null; projectId: string | null },
  bookingId: string,
  kind: string,
  reason: string | null,
  now: number,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO delivery_flag (id, side, driver_profile_id, project_id, booking_id, kind, reason, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(newId("dflag", randomToken), side, ids.driverProfileId, ids.projectId, bookingId, kind, reason, now)
    .run();
  // 4أ/A-11 [الكونسبت §5.3]: بلوغ العتبة (عدد قابل للتعديل من الإعدادات)
  // يخطر الإدارة مرة واحدة عند العبور — «بلغ {الاسم} {N} إشارات خلال 30 يوماً.»
  // العبور وحده يخطر (total === threshold بالضبط) فلا تكرار في الإشارات التالية.
  if (side === "driver" && ids.driverProfileId !== null) {
    const threshold = await getSetting<number>(db, "delivery.repeat_flags_threshold", 3);
    const since = now - 30 * DAY_MS;
    const counted = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_flag WHERE side = 'driver' AND driver_profile_id = ? AND created_at > ? AND ignored_at IS NULL",
      )
      .bind(ids.driverProfileId, since)
      .first<Record<string, unknown>>();
    const total = counted === null || counted.n === null || counted.n === undefined ? 0 : Number(counted.n);
    if (total === threshold) {
      const profileRow = await db
        .prepare("SELECT v2_last_submitted_json, driver_no FROM driver_profile WHERE id = ?")
        .bind(ids.driverProfileId)
        .first<Record<string, unknown>>();
      let driverName: string | null = null;
      try {
        const snapshot = JSON.parse(String(profileRow?.v2_last_submitted_json ?? "null")) as {
          s1?: { displayName?: string } | null;
        } | null;
        driverName = snapshot?.s1?.displayName ?? null;
      } catch {
        driverName = null;
      }
      const dayKey = new Date(now).toISOString().slice(0, 10);
      await notifyAdmins(
        db,
        {
          type: "dv2_a_repeat_signals",
          targetPath: `/v2/admin/delivery/flags?driver=${ids.driverProfileId}`,
          payload: {
            driver: driverName,
            driverNo:
              profileRow === null || profileRow.driver_no === null || profileRow.driver_no === undefined
                ? null
                : Number(profileRow.driver_no),
            count: String(total),
            bookingNo: null,
          },
          idempotencyKey: `dv2_repeat_signals:${dayKey}:${ids.driverProfileId}`,
        },
        now,
      );
    }
  }
}

/** تُطبَّق عند تسجيل سبب إلزامي: إشارة فورية حين countedOn محسوم على طرف،
 * ولا شيء حين «لا أحد»، وتأجيل كامل حين «تقرر الإدارة». */
export async function applyReasonCountedOn(
  db: Db,
  booking: { id: string; driverProfileId: string; projectId: string },
  def: ReasonDef,
  kind: string,
  reasonKey: string,
  now: number,
): Promise<void> {
  if (def.countedOn === "driver") {
    await recordFlag(
      db,
      "driver",
      { driverProfileId: booking.driverProfileId, projectId: null },
      booking.id,
      kind,
      reasonKey,
      now,
    );
  } else if (def.countedOn === "project") {
    await recordFlag(
      db,
      "project",
      { driverProfileId: null, projectId: booking.projectId },
      booking.id,
      kind,
      reasonKey,
      now,
    );
  }
}

/** §12.4: إخطار الإدارة بحالة جديدة (وصول حالة إلى الطابور). */
export async function notifyAdminCaseOpened(
  db: Db,
  party: CasePartyRow,
  caseId: string,
  kind: AdminCaseKind,
  reason: string | null,
  now: number,
): Promise<void> {
  await notifyAdmins(
    db,
    {
      type:
        kind === "report"
          ? "dv2_a_report"
          : kind === "no_show_objection" || kind === "rating_objection"
            ? "dv2_a_objection"
            : "dv2_a_booking_moved_to_admin",
      targetPath: adminCaseTarget(caseId),
      payload: {
        bookingNo: party.bookingNo,
        reason,
        kind,
        driver: party.driverName ?? null,
        project: party.projectName ?? null,
      },
      idempotencyKey: `dv2_case_open:${kind}:${caseId}`,
    },
    now,
  );
}

/** §12.2/§12.3: «انتقل الحجز إلى الإدارة» للطرفين (حالات التحكم فقط —
 * البلاغ لا يغيّر الحجز ولا يصل الطرفين منه شيء). */
export async function notifyMovedToAdmin(
  db: Db,
  party: CasePartyRow,
  bookingId: string,
  now: number,
): Promise<void> {
  await notifyDeliveryV2(
    db,
    {
      identityId: party.requesterIdentityId,
      type: "dv2_o_moved_to_admin",
      targetPath: `/v2/bookings/${bookingId}`,
      payload: {
        bookingNo: party.bookingNo,
        driver: party.driverName ?? null,
        project: party.projectName ?? null,
      },
      idempotencyKey: `dv2_moved_admin_owner:${bookingId}`,
    },
    now,
  );
  await notifyDeliveryV2(
    db,
    {
      identityId: party.driverIdentityId,
      type: "dv2_d_moved_to_admin",
      targetPath: driverBookingTarget(bookingId),
      payload: {
        bookingNo: party.bookingNo,
        driver: party.driverName ?? null,
        project: party.projectName ?? null,
      },
      idempotencyKey: `dv2_moved_admin_driver:${bookingId}`,
    },
    now,
  );
}

/** سطر سجل موحّد لخطوة تنفيذ بوقت الجهاز (G-07 — الوقت المسجَّل وقت
 * الضغط، ووقت الاستلام يسجله created_at من الخادم). */
export async function executionEvent(
  db: Db,
  bookingId: string,
  actorKind: "owner" | "driver" | "admin" | "system",
  actorIdentityId: string | null,
  eventType: string,
  axis: "status" | "money" | "no_show" | "admin",
  detail: Record<string, unknown>,
  now: number,
): Promise<void> {
  await bookingEvent(db, bookingId, actorKind, actorIdentityId, eventType, axis, detail, now);
}

/** علامة اختيارية من الصف (BIGINT أو null). */
export function optionalTime(row: Record<string, unknown>, column: string): number | null {
  const value = row[column];
  return value === null || value === undefined ? null : rowNumber(row, column);
}
