/**
 * نقاط إدارة السوق v2 — البلاغات (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1؛ الكونسبت §18.1): القائمة (السبب
 * والإعلان والتاريخ)، وتفاصيل البلاغ (الإعلان والتفاصيل المكتوبة والمبلّغ
 * بحسابه — رابط صفحة الشخص في الإدارة)، وقراره ({result, note?}) الذي
 * يكتب mk_report ثم notifyReportResult بنص 9.2 الحرفي. الكتابة command +
 * سطر تدقيق. القواعد في domain/marketAdminReports.ts.
 */

import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { adminReportDetail, adminReportsList, decideReport } from "../domain/marketAdminReports.ts";
import type { ReportDecision } from "../domain/marketReportResult.ts";
import { pushMarketNoticeAfterInsert } from "../application/market/noticePush.ts";
import { db, pathIdNumber, readBody } from "./marketAdminShared.ts";

/** GET /reports — البلاغات (المفتوحة أولاً؛ ?all=1 للمحسومة أيضاً). */
export async function adminMarketReports(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const onlyOpen = ctx.url.searchParams.get("all") !== "1";
  return jsonResponse({ items: await adminReportsList(db(ctx), onlyOpen) });
}

/** GET /reports/:id — تفاصيل البلاغ الواحد. */
export async function adminMarketReportDetail(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse(await adminReportDetail(db(ctx), pathIdNumber(ctx, "id")));
}

/** POST /reports/:id/decision — {result: action_taken | no_violation, note?}. */
export async function adminMarketReportDecision(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const result: ReportDecision | null =
    body.result === "action_taken" || body.result === "no_violation" ? body.result : null;
  if (result === null) {
    throw new HttpError(400, "bad_request", { field: "result", code: "invalid" });
  }
  const reportId = pathIdNumber(ctx, "id");
  const note = typeof body.note === "string" && body.note.trim() !== "" ? body.note.trim() : null;
  /* أمر ما قبل الإطلاق (امتداد SYS-02): بعد كل إدراج فعلي محاولة دفع
   * أفضل-جهد — فشل الإرسال لا يفشل القرار الإداري أبدًا. */
  const outcome = await decideReport(db(ctx), reportId, result, note, auth.identityId, nowMs(), notice =>
    pushMarketNoticeAfterInsert(db(ctx), ctx.env, notice),
  );
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_report_decision",
      objectType: "mk_report",
      objectId: String(reportId),
      result: "success",
      /* أمر تصحيحات الإدارة 31/12/2026 (إ5): ملاحظة البلاغ إن وُجدت. */
      meta: {
        decision: result,
        route: "/api/admin/market-v2/reports/:id/decision",
        ...(note !== null ? { reason: note } : {}),
      },
    },
    nowMs(),
  );
  return jsonResponse(outcome);
}
