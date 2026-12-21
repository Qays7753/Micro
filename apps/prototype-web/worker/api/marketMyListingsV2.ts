/**
 * Market v2 my-listings endpoints (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 1): نقاط إعلاناتي تحت
 * /api/market/v2/vendor/ — القائمة (GET /listings: صفوف S-01 وأعداد
 * التبويبات والإحصاءات والبحث والترتيب)، و«أكّد التوفر»، و«أعد النشر»،
 * و«أوقف»، و«أعد الإظهار»، و«احذف»، و«التحديث السريع» (S-02).
 * القراءة مسجلة وبوابة الوحدة؛ الكتابات command + حارس العمل الإداري
 * (refuseAdminBusinessAction) والمالك حصراً (403 لغيره و404 للمجهول عبر
 * requireOwnListing). الأخطاء بالحقول {field, code}. القواعد الملزمة في
 * worker/domain/{marketMyListings,marketListingLifecycle,marketQuickUpdate}.
 * GET /listings/:id/stats قائم من الموجة 3 (عرض المالك بإحصاءات 7/30 في
 * marketDetailOwner.ts عبر /api/market/v2/listing/:id/owner) — لا ثانية له.
 */

import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { newId, type Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import { requireVendorRow, translateDomainError } from "./marketVendorV2.ts";
import { requireOwnListing, type FullListingRow } from "../domain/marketEditorDraft.ts";
import { readMyListings, type MyListingsTabId } from "../domain/marketMyListings.ts";
import {
  confirmAvailability,
  deleteListing,
  pauseListing,
  republishListing,
  restoreListing,
  type LifecycleOutcome,
  type RestoreOutcome,
} from "../domain/marketListingLifecycle.ts";
import {
  applyQuickUpdate,
  rejectOutOfScopeKeys,
  type QuickUpdateInput,
} from "../domain/marketQuickUpdate.ts";
import { normalizeArabicText } from "../domain/marketText.ts";
import { MARKET_FRESHNESS_HIDE_MS } from "../env.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

function listingIdParam(ctx: RouteContext): string {
  const id = ctx.params.id;
  if (typeof id !== "string" || id.trim() === "") {
    throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  }
  return id;
}

const TAB_IDS: readonly MyListingsTabId[] = ["published", "action", "review", "drafts", "paused"];

/** GET /api/market/v2/vendor/listings — قائمة S-01 (التبويب والبحث). */
export async function vendorListingsGetV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const vendor = await requireVendorRow(ctx, auth);
  const url = new URL(ctx.request.url);
  const tabParam = url.searchParams.get("tab") ?? "published";
  const tab = (TAB_IDS as readonly string[]).includes(tabParam) ? (tabParam as MyListingsTabId) : "published";
  const q = url.searchParams.get("q");
  const view = await readMyListings(
    db(ctx),
    { ...vendor.row, id: vendor.id },
    nowMs(),
    tab,
    q === null ? null : q,
    normalizeArabicText,
    MARKET_FRESHNESS_HIDE_MS,
  );
  return jsonResponse(view);
}

/** يترجم نتيجة تحويل دورة الحياة إلى HTTP (الحد 409 والسباق 409 والحالة 400). */
function lifecycleResponse(outcome: LifecycleOutcome): Response {
  if (outcome.ok) return jsonResponse({ status: outcome.status, revisionStatus: outcome.revisionStatus });
  if (outcome.reason === "limit") throw new HttpError(409, "listing_limit_reached", { limit: "active" });
  if (outcome.reason === "admin_suspended") {
    throw new HttpError(409, "listing_admin_suspended", { reason: "listing_admin_suspended" });
  }
  if (outcome.reason === "conflict") {
    throw new HttpError(409, "listing_state_conflict", { reason: "listing_status_changed" });
  }
  throw new HttpError(400, "listing_state_invalid", { field: "status", code: "invalid_state" });
}

/** يترجم نتيجة «أعد الإظهار» — عودة كما كانت أو تمرير بمسار المراجعة (أمر 1.1). */
function restoreResponse(outcome: RestoreOutcome): Response {
  if (outcome.ok) {
    if (outcome.kind === "restored") {
      return jsonResponse({ status: outcome.status, revisionStatus: outcome.revisionStatus });
    }
    return jsonResponse({
      status: outcome.listing.status,
      revisionStatus: outcome.listing.revisionStatus,
      routedToReview: true,
    });
  }
  if (outcome.reason === "limit") throw new HttpError(409, "listing_limit_reached", { limit: "active" });
  if (outcome.reason === "admin_suspended") {
    throw new HttpError(409, "listing_admin_suspended", { reason: "listing_admin_suspended" });
  }
  if (outcome.reason === "conflict") {
    throw new HttpError(409, "listing_state_conflict", { reason: "listing_status_changed" });
  }
  if (outcome.reason === "validation") {
    throw new HttpError(400, "listing_submission_invalid", { errors: outcome.errors ?? [] });
  }
  if (outcome.reason === "duplicate") {
    throw new HttpError(409, "listing_duplicate", { listing: outcome.duplicateOf ?? null });
  }
  throw new HttpError(400, "listing_state_invalid", { field: "status", code: "invalid_state" });
}

/** حارس الكتابة المشترك — الإدارة لا تعمل تجارياً والملك حصراً (404 للمجهول و403 لغيره).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوة 2): حد كتابات
 * المستخدم المسجل بعد الحارس مباشرة — الحارس قبل الحد؛ يغطي كتابات
 * دورة الحياة السبع في هذا الملف كلها (confirm/republish/pause/restore/
 * delete/quick-update عبر ownListingOrFail نفسه). */
async function ownListingOrFail(
  ctx: RouteContext,
  auth: AuthenticatedContext,
  route: string,
): Promise<{
  vendor: { id: string; row: Awaited<ReturnType<typeof requireVendorRow>>["row"] };
  row: FullListingRow;
}> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "listing", objectType: "mk_listing", route },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  try {
    const row = await requireOwnListing(db(ctx), vendor.id, listingId);
    return { vendor, row };
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST .../listings/:id/confirm — «أكّد التوفر» (ح40: فوراً بلا إعادة ترتيب). */
export async function vendorListingConfirmV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const { row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/confirm");
  return lifecycleResponse(await confirmAvailability(db(ctx), row, nowMs()));
}

/** POST .../listings/:id/republish — «أعد النشر» (موثوق/غيره، §17.2). */
export async function vendorListingRepublishV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const { vendor, row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/republish");
  return lifecycleResponse(
    await republishListing(db(ctx), row, vendor.row.trustLevel === "trusted", nowMs()),
  );
}

/** POST .../listings/:id/pause — «أوقف» (S-09 يسبقه في الواجهة). */
export async function vendorListingPauseV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const { row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/pause");
  return lifecycleResponse(await pauseListing(db(ctx), row, nowMs()));
}

/** POST .../listings/:id/restore — «أعد الإظهار» (موقوف المورد → منشور؛
 * ومع تعديل محفوظ أثناء الإيقاف تُرسَل النسخة لمسار المراجعة — أمر 1.1/SYS-60). */
export async function vendorListingRestoreV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const { vendor, row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/restore");
  try {
    return restoreResponse(
      await restoreListing(db(ctx), row, { ...vendor.row, id: vendor.id }, nowMs(), () =>
        newId("lsc", randomToken),
      ),
    );
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST .../listings/:id/delete — «احذف» نهائي بلا تراجع (S-09). */
export async function vendorListingDeleteV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const { row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/delete");
  return lifecycleResponse(await deleteListing(db(ctx), row, nowMs()));
}

/** POST .../listings/:id/quick-update — التحديث السريع S-02. */
export async function vendorListingQuickUpdateV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const { row } = await ownListingOrFail(ctx, auth, "/api/market/v2/vendor/listings/:id/quick-update");
  const body = (await readJsonBody(ctx.request)) as Record<string, unknown>;
  const outOfScope = rejectOutOfScopeKeys(body ?? {});
  if (outOfScope.length > 0) {
    throw new HttpError(400, "listing_quick_update_invalid", { errors: outOfScope });
  }
  const options =
    Array.isArray(body?.options) &&
    body.options.every((entry: unknown) => typeof entry === "object" && entry !== null)
      ? (body.options as Record<string, unknown>[]).map(entry => ({
          id: String(entry.id ?? ""),
          price: typeof entry.price === "string" ? entry.price : null,
          minQty: typeof entry.minQty === "string" ? entry.minQty : null,
          availability: typeof entry.availability === "string" ? entry.availability : null,
        }))
      : undefined;
  const tiers =
    Array.isArray(body?.tiers) &&
    body.tiers.every((entry: unknown) => typeof entry === "object" && entry !== null)
      ? (body.tiers as Record<string, unknown>[]).map(entry => ({
          fromQty: String(entry.fromQty ?? ""),
          unitPrice: String(entry.unitPrice ?? ""),
        }))
      : undefined;
  const input: QuickUpdateInput = {
    price: typeof body?.price === "string" ? body.price : undefined,
    minQty: typeof body?.minQty === "string" ? body.minQty : undefined,
    multiplier: typeof body?.multiplier === "string" ? body.multiplier : undefined,
    availability: typeof body?.availability === "string" ? body.availability : undefined,
    tiers,
    options,
  };
  let outcome: Awaited<ReturnType<typeof applyQuickUpdate>>;
  try {
    outcome = await applyQuickUpdate(db(ctx), row, input, nowMs());
  } catch (error) {
    translateDomainError(error);
  }
  if (outcome.ok) return jsonResponse({ status: outcome.status, revisionStatus: outcome.revisionStatus });
  if (outcome.reason === "validation") {
    throw new HttpError(400, "listing_quick_update_invalid", { errors: outcome.errors });
  }
  throw new HttpError(400, "listing_state_invalid", { field: "status", code: "invalid_state" });
}
