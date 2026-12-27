/**
 * بلاغات السوق للإدارة (سوق Micro — الموجة 7، أمر docs/market/orders/wave-7.md
 * الخطوة 1؛ الكونسبت §18.1 والمواصفة 8.1 و9.2): قائمة البلاغات المفتوحة
 * (السبب والإعلان والتاريخ)، وتفاصيل البلاغ (الإعلان والتفاصيل المكتوبة
 * والمبلّغ معرّفاً بحسابه — رابط صفحة الشخص في الإدارة لا بالاسم المعروض
 * للمستخدم)، وقراره ({result: action_taken | no_violation, note?}) يكتب
 * mk_report.status/decision_note/decided_by/decided_at ثم notifyReportResult
 * بنص 9.2 الحرفي — idempotent (قرار البلاغ المحسوم 409 بلا تغيير).
 *
 * البلاغ وحده لا يغيّر الإعلان (MK-28) — الإيقاف فعل مستقل تستدعيه الواجهة
 * من نقطة الخطوة 1 نفسها. مدخل نقي بلا HTTP — الاستدعاء من
 * api/marketAdminV2.ts (المدير وحده) والاختبارات.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { notifyReportResult, type ReportDecision } from "./marketReportResult.ts";
import { trustPrecomputeOf, trustStatementsOf } from "./trustRules.ts";
import type { MarketPushNotice } from "../application/market/noticePush.ts";

/** صف قائمة البلاغ — السبب والإعلان والتاريخ (أمر الخطوة 1). */
export interface AdminReportRow {
  id: number;
  reason: string;
  listingId: string;
  listingTitle: string;
  listingNo: number;
  listingStatus: string;
  /** سوق-20: null للبلاغ الآلي (بلا مبلّغ). */
  reporterIdentityId: string | null;
  /** حساب المبلّغ (رابط صفحة الشخص في الإدارة) — لا الاسم المعروض للمستخدم. */
  reporterName: string | null;
  createdAt: number;
  status: string;
}

/** تفاصيل البلاغ — مع تفاصيل المبلّغ المكتوبة (الاختيارية الإلزامية لـ«سبب آخر»). */
export interface AdminReportDetail extends AdminReportRow {
  details: string | null;
  decidedAt: number | null;
  decisionNote: string | null;
}

interface ReportQueryRow {
  id: number;
  reason: string;
  listing_id: string;
  listing_title: string | null;
  listing_no: number;
  listing_status: string;
  reporter_identity_id: string | null;
  reporter_name: string | null;
  created_at: number;
  status: string;
  details: string | null;
  decided_at: number | null;
  decision_note: string | null;
}

const REPORT_SELECT =
  "SELECT r.id, r.reason, r.listing_id, r.details, r.status, r.created_at, r.decided_at, r.decision_note, " +
  "l.title AS listing_title, l.listing_no, l.status AS listing_status, " +
  "i.id AS reporter_identity_id, i.display_name AS reporter_name " +
  "FROM mk_report r JOIN mk_listing l ON l.id = r.listing_id " +
  /* سوق-20: البلاغ الآلي بلا مبلّغ (reporter_identity_id NULL) — LEFT JOIN.
   * سوق-23: الاسم لا البريد — البريد لا يعود في الرد أصلًا. */
  "LEFT JOIN network_identity i ON i.id = r.reporter_identity_id ";

function toRow(row: ReportQueryRow): AdminReportRow {
  return {
    id: Number(row.id),
    reason: row.reason,
    listingId: String(row.listing_id),
    listingTitle: row.listing_title ?? "",
    listingNo: Number(row.listing_no),
    listingStatus: row.listing_status,
    reporterIdentityId: row.reporter_identity_id === null ? null : String(row.reporter_identity_id),
    reporterName: row.reporter_name,
    createdAt: Number(row.created_at),
    status: row.status,
  };
}

/** GET /reports — البلاغات (المفتوحة أولاً ثم الأحدث؛ المحسومة بعدها). */
export async function adminReportsList(db: Db, onlyOpen: boolean): Promise<AdminReportRow[]> {
  const rows = await db
    .prepare(
      `${REPORT_SELECT} ${onlyOpen ? "WHERE r.status = 'open'" : ""} ` +
        "ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 100",
    )
    .all<ReportQueryRow>();
  return rows.results.map(toRow);
}

/** GET /reports/:id — تفاصيل البلاغ الواحد. */
export async function adminReportDetail(db: Db, reportId: number): Promise<AdminReportDetail> {
  const row = await db.prepare(`${REPORT_SELECT} WHERE r.id = ?`).bind(reportId).first<ReportQueryRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "report_not_found" });
  return {
    ...toRow(row),
    details: row.details === null ? null : String(row.details),
    decidedAt: row.decided_at === null ? null : Number(row.decided_at),
    decisionNote: row.decision_note === null ? null : String(row.decision_note),
  };
}

/** قرار البلاغ — {result, note?} (أمر الخطوة 1) ثم notifyReportResult (9.2 حرفياً).
 * أمر ما قبل الإطلاق 1.6 (SYS-01): القرار يحدّث البلاغ **ويعيد حساب ثقة
 * المورد** في المعاملة نفسها (بلاغ مُثبت = proven إضافي قبل كتابته —
 * §17.3: «بلاغ مثبت… يخفض إلى جديد»)؛ فشل التنبيه لا يترك البلاغ محسوماً
 * وثقة المورد غير محدّثة.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند كل إدراج فعلي —
 * تنبيه المبلّغ، وترقية الثقة إن حصلت في المعاملة نفسها (البيان
 * الرابع في الدفعة هو إدراج تنبيه الترقية — لا جسر إلا إن أُدرج فعلًا). */
export async function decideReport(
  db: Db,
  reportId: number,
  result: ReportDecision,
  note: string | null,
  adminIdentityId: string,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<{ status: string; notified: boolean; trust: "new" | "trusted" }> {
  const row = await db
    .prepare("SELECT id, status, listing_id FROM mk_report WHERE id = ?")
    .bind(reportId)
    .first<{ id: number; status: string; listing_id: string }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "report_not_found" });
  if (row.status !== "open") {
    /* idempotent: البلاغ المحسوم لا يُحسم مرتين ← 409 ولا تغيير. */
    throw new HttpError(409, "conflict", { reason: `report_status_${row.status}` });
  }
  const listing = await db
    .prepare("SELECT vendor_id FROM mk_listing WHERE id = ?")
    .bind(row.listing_id)
    .first<{ vendor_id: string }>();
  /* الثقة تُقرأ قبل المعاملة — البلاغ الجاري يُحتسب proven إضافيًا لأنه
   * سيُكتب action_taken في المعاملة نفسها. */
  const pre =
    listing === null
      ? null
      : await trustPrecomputeOf(db, listing.vendor_id, now, {
          extraProven: result === "action_taken" ? 1 : 0,
        });
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_report WHERE id = ? FOR UPDATE").bind(reportId),
    db
      .prepare(
        "UPDATE mk_report SET status = ?, decision_note = ?, decided_by = ?, decided_at = ? " +
          "WHERE id = ? AND status = 'open'",
      )
      .bind(result, note, adminIdentityId, now, reportId),
    ...(pre !== null ? trustStatementsOf(db, pre, now) : []),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new HttpError(409, "conflict", { reason: "report_status_changed" });
  }
  /* ترقية الثقة إن وقعت في المعاملة: البيانان الثالث والرابع من
   * trustStatementsOf (تحديث المستوى ثم إدراج تنبيه الترقية) — لا جسر
   * إلا إن أُدرج التنبيه فعلًا (ON CONFLICT بلا تكرار). */
  if (
    pre !== null &&
    pre.promoted &&
    Number(results[3]?.meta?.changes ?? 0) > 0 &&
    onNotified !== undefined
  ) {
    onNotified({
      identityId: pre.identityId,
      kind: "attention_promotion",
      params: {},
      listingId: null,
    });
  }
  /* تنبيه المبلّغ بنص 9.2 الحرفي (idempotent بـ notified_at وdedupe_key). */
  const outcome = await notifyReportResult(db, { reportId, decision: result }, now, onNotified);
  return { status: result, notified: outcome.notified, trust: pre === null ? "new" : pre.target };
}
