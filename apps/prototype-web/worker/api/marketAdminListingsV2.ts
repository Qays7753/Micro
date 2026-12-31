/**
 * نقاط إدارة السوق v2 — الإعلانات (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1): العدّادات الثلاثة لقسم «السوق»
 * في «بانتظارك» (GET /queue)، والقوائم الثلاث (GET /listings?tab=…&q=)،
 * والتفاصيل الإدارية (GET /listings/:id — عرض المشتري وبطاقة المورد
 * والرقمان)، وقرار الإعلان (POST /listings/:id/decision — accept أو
 * needs_edit/reject بسبب إلزامي مع phoneVerified ل§14.3)، والإيقاف وفكّه
 * (POST /listings/:id/suspend و/unsuspend). الكتابة command + سطر تدقيق.
 * القواعد في domain/marketAdminQueue.ts وmarketAdminListing.ts
 * وmarketAdminDecision.ts.
 */

import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { newId } from "../db/db.ts";
import { audit } from "../audit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import {
  adminListingsList,
  marketAdminQueueCounts,
  type AdminListingsTab,
} from "../domain/marketAdminQueue.ts";
import { getAdminListingDetail } from "../domain/marketAdminListing.ts";
import {
  decideListing,
  suspendListing,
  unsuspendListing,
  type AdminDecisionInput,
} from "../domain/marketAdminDecision.ts";
import { pushMarketNoticeAfterInsert } from "../application/market/noticePush.ts";
import { db, pathId, readBody } from "./marketAdminShared.ts";

/** GET /queue — العدّادات الثلاثة لقسم «السوق» في «بانتظارك». */
export async function adminMarketQueue(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse(await marketAdminQueueCounts(db(ctx)));
}

/** GET /listings — القوائم الثلاث (للمراجعة/نسخ معدلة/منشورة ببحث). */
export async function adminMarketListings(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const tabParam = ctx.url.searchParams.get("tab") ?? "pending";
  const tab: AdminListingsTab = tabParam === "revisions" || tabParam === "published" ? tabParam : "pending";
  const q = ctx.url.searchParams.get("q");
  /* سوق-23: صفحة الترقيم (?page= صفرية الأساس). */
  const page = Number(ctx.url.searchParams.get("page") ?? "0");
  return jsonResponse({ items: await adminListingsList(db(ctx), tab, q, page) });
}

/** GET /listings/:id — التفاصيل الإدارية (عرض المشتري + المورد + الرقمان). */
export async function adminMarketListingDetail(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse(await getAdminListingDetail(db(ctx), pathId(ctx, "id"), nowMs()));
}

/** POST /listings/:id/decision — القرار (accept | needs_edit | reject). */
export async function adminMarketListingDecision(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const decision =
    body.decision === "accept" || body.decision === "needs_edit" || body.decision === "reject"
      ? body.decision
      : null;
  if (decision === null) {
    throw new HttpError(400, "bad_request", { field: "decision", code: "invalid" });
  }
  const input: AdminDecisionInput = {
    decision,
    reason: typeof body.reason === "string" ? body.reason : null,
    phoneVerified: body.phoneVerified === true,
    /* سوق-21 (أمر market-part1): نضارة القرار من تفاصيل المراجعة. */
    updatedAt: typeof body.updatedAt === "number" && Number.isFinite(body.updatedAt) ? body.updatedAt : null,
  };
  const listingId = pathId(ctx, "id");
  /* أمر ما قبل الإطلاق (امتداد SYS-02): بعد كل إدراج فعلي محاولة دفع
   * أفضل-جهد — فشل الإرسال لا يفشل القرار الإداري أبدًا. */
  const result = await decideListing(
    db(ctx),
    listingId,
    input,
    auth.identityId,
    nowMs(),
    () => newId("lsc", randomToken),
    notice => pushMarketNoticeAfterInsert(db(ctx), ctx.env, notice),
  );
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_listing_decision",
      objectType: "mk_listing",
      objectId: listingId,
      result: "success",
      /* أمر تصحيحات الإدارة 31/12/2026 (إ5): سبب القرار كما حُفظ فعلاً بعد
       * التشذيب — القبول لا يحفظ سبباً فيبقى بلا الحقل. */
      meta: {
        decision,
        route: "/api/admin/market-v2/listings/:id/decision",
        ...(result.reason !== null ? { reason: result.reason } : {}),
      },
    },
    nowMs(),
  );
  return jsonResponse(result);
}

/** POST /listings/:id/suspend — الإيقاف الإداري (سبب إلزامي + تنبيه + ثقة). */
export async function adminMarketListingSuspend(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const listingId = pathId(ctx, "id");
  const result = await suspendListing(
    db(ctx),
    listingId,
    typeof body.reason === "string" ? body.reason : null,
    nowMs(),
    notice => pushMarketNoticeAfterInsert(db(ctx), ctx.env, notice),
  );
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_listing_suspend",
      objectType: "mk_listing",
      objectId: listingId,
      result: "success",
      meta: { route: "/api/admin/market-v2/listings/:id/suspend", reason: result.reason },
    },
    nowMs(),
  );
  return jsonResponse(result);
}

/** POST /listings/:id/unsuspend — يعيد published بلا تنبيه نصي جديد. */
export async function adminMarketListingUnsuspend(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const listingId = pathId(ctx, "id");
  const result = await unsuspendListing(db(ctx), listingId, nowMs());
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_listing_unsuspend",
      objectType: "mk_listing",
      objectId: listingId,
      result: "success",
      /* أمر تصحيحات الإدارة 31/12/2026 (إ5): إعادة الإعلان — الحالة قبل وبعد. */
      meta: {
        route: "/api/admin/market-v2/listings/:id/unsuspend",
        before: { status: result.previousStatus },
        after: { status: result.status },
      },
    },
    nowMs(),
  );
  return jsonResponse(result);
}
