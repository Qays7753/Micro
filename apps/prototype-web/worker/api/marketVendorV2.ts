/**
 * Market v2 vendor/editor endpoints (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 1): نقاط كتابة المورد كلها تحت
 * /api/market/v2/vendor/ — الموجة 8 (أمر wave-8.md الخطوة 3) حذفت
 * /api/market/vendor/* القديمة وجداول supplier_* مع السوق القديم؛ هذه
 * النقاط تكتب mk_* وحدها.
 *
 * - GET/POST /api/market/v2/vendor/profile: قراءة وحفظ ملف المورد في
 *   mk_vendor (S-03: الاسم 2-60 والنوع من السبعة والموافقة على الشروط
 *   بإصدارها) — البوابة تعرض معه حد الإعلانات الفعّالة وقالب آخر إعلان.
 * - POST /api/market/v2/vendor/listings: إنشاء مسودة (يقبل النقص) — لا
 *   مسودة بلا ملف مورد مكتمل.
 * - GET /api/market/v2/vendor/listings/:id: قراءة المسودة للتعديل —
 *   المالك حصراً (403 لغيره).
 * - POST /api/market/v2/vendor/listings/:id: حفظ المسودة (يقبل النقص).
 * - POST /api/market/v2/vendor/listings/:id/media: إلحاق صورة مرفوعة
 *   (مسار /api/media القائم — النوع والحجم من إعدادات المستودع هناك)،
 *   أو حذفها أو ترتيبها الكامل (الأولى الغلاف).
 * - POST /api/market/v2/vendor/listings/:id/submit: التحقق الكامل ثم
 *   التكرار (409 بمعرّفه) والحد (409) ثم الحالة بحسب الثقة.
 * - POST /api/market/v2/vendor/listings/:id/withdraw: سحب المسودة.
 *
 * كل نقطة: مسجل + بوابة الوحدة (market) + command للكتابات + حارس العمل
 * الإداري (refuseAdminBusinessAction — الإدارة لا تعمل تجارياً). الأخطاء
 * بالحقول {field, code} لتطابق رسائل الواجهة. القواعد الملزمة في
 * worker/domain/{marketVendorProfile,marketEditorDraft,marketEditorSubmit}.ts.
 */

import { nowMs } from "../clock.ts";
import { randomToken } from "../crypto.ts";
import { newId, type Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { enforceMarketWriteLimit } from "../ratelimit.ts";
import {
  getVendorProfileView,
  saveVendorProfile,
  type VendorProfileRow,
} from "../domain/marketVendorProfile.ts";
import {
  EditorDomainError,
  createListingDraft,
  requireOwnListing,
  updateListingDraft,
  withdrawListing,
} from "../domain/marketEditorDraft.ts";
import { attachListingMedia, removeListingMedia, reorderListingMedia } from "../domain/marketEditorMedia.ts";
import { readListingDraft } from "../domain/marketEditorRead.ts";
import { submitListingEditor } from "../domain/marketEditorSubmit.ts";
import { MARKET_TERMS_VERSION } from "../domain/marketTerms.ts";
import type { ListingEditorInput } from "../domain/marketEditorRules.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** قراءة صف المورد للحساب — 409 صريح حين لم يُكمل الملف (البوابة على العميل). */
export async function requireVendorRow(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<{ id: string; row: VendorProfileRow }> {
  const row = await db(ctx)
    .prepare(
      "SELECT id, display_name, vendor_type, terms_version, verified_status, verified_doc_type, verified_reason, trust_level, created_at, removed_at " +
        "FROM mk_vendor WHERE identity_id = ?",
    )
    .bind(auth.identityId)
    .first<{
      id: string;
      display_name: string;
      vendor_type: string;
      terms_version: string | null;
      verified_status: "none" | "pending" | "verified" | "rejected";
      verified_doc_type: "commercial_registry" | "trade_license" | null;
      verified_reason: string | null;
      trust_level: "new" | "trusted";
      created_at: number;
      removed_at: number | null;
    }>();
  if (row === null) {
    throw new HttpError(409, "vendor_profile_required", { reason: "complete_vendor_profile_first" });
  }
  /* M-15 (أمر market-part1): مورد مُزال الدور — كل كتاباته ممنوعة (إنشاء
   * وتعديل ونشر وتجديد وإلحاق صور)؛ العودة بملف المورد وموافقة جديدة
   * (saveVendorProfile بلا requireVendorRow) لا تمر هنا. */
  if (row.removed_at !== null) {
    throw new HttpError(409, "vendor_removed", { reason: "vendor_role_removed" });
  }
  return {
    id: row.id,
    row: {
      displayName: row.display_name,
      vendorType: row.vendor_type,
      termsVersion: row.terms_version,
      verifiedStatus: row.verified_status,
      verifiedDocType: row.verified_doc_type,
      verifiedReason: row.verified_reason,
      trustLevel: row.trust_level,
      memberSince: Number(row.created_at),
      /* M-15: شاهد الإزالة (الحارس يرفض كتابات المُزال في مصدره). */
      removedAt: row.removed_at === null ? null : Number(row.removed_at),
    },
  };
}

/** معرّف الإعلان من المسار — نص غير فارغ وإلا 404. */
function listingIdParam(ctx: RouteContext): string {
  const id = ctx.params.id;
  if (typeof id !== "string" || id.trim() === "") {
    throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  }
  return id;
}

export function translateDomainError(error: unknown): never {
  if (error instanceof EditorDomainError) {
    /* سوق-11 (أمر المرحلة 1-ب): خطأ قيم المسودة يعاد دائماً باسم حرفه
     * ومعه بنية errors نفسها التي يفهمها العميل (validation عند سوق-10)
     * ورمز الحقل — لا يمر عبر المصاهرة العامة فتضيع التفاصيل. */
    if (error.code === "draft_field_invalid") {
      const field = error.field ?? "unknown";
      throw new HttpError(400, "draft_field_invalid", {
        field,
        code: "invalid",
        errors: [{ field, code: "invalid" }],
      });
    }
    const status = error.httpStatus;
    const code =
      error.code === "not_found"
        ? "not_found"
        : error.code === "not_owner"
          ? "forbidden"
          : error.code === "media_limit"
            ? "media_limit"
            : error.code === "media_order_mismatch"
              ? "media_order_mismatch"
              : error.code === "listing_admin_suspended"
                ? "listing_admin_suspended"
                : /* سوق-15 (أمر market-part1): سحب غير قيد المراجعة — 409
                   * listing_state_conflict كمسار الإرسال نفسه. */
                  error.code === "invalid_state"
                  ? "listing_state_conflict"
                  : "bad_request";
    throw new HttpError(status, code === "not_found" ? "not_found" : code, { reason: error.code });
  }
  if (error instanceof Error && error.message.startsWith("draft_field_invalid:")) {
    const field = error.message.split(":")[1] ?? "unknown";
    throw new HttpError(400, "draft_field_invalid", {
      field,
      code: "invalid",
      errors: [{ field, code: "invalid" }],
    });
  }
  throw error;
}

/** GET /api/market/v2/vendor/profile — ملف المورد وحد الإعلانات وقالب آخر إعلان. */
export async function vendorProfileGetV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const view = await getVendorProfileView(db(ctx), auth.identityId);
  return jsonResponse(view);
}

/** POST /api/market/v2/vendor/profile — حفظ ملف المورد (S-03).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوة 2): حد كتابات
 * المستخدم المسجل بعد الحارس — الحارس قبل الحد. */
export async function vendorProfilePostV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "vendor_profile",
      objectType: "mk_vendor",
      route: "/api/market/v2/vendor/profile",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const body = (await readJsonBody(ctx.request)) as {
    displayName?: unknown;
    vendorType?: unknown;
    termsAccepted?: unknown;
  };
  const result = await saveVendorProfile(db(ctx), auth.identityId, body, nowMs(), () =>
    newId("mvd", randomToken),
  );
  if (!result.ok) {
    throw new HttpError(400, "vendor_profile_invalid", { errors: result.errors });
  }
  return jsonResponse({ vendor: result.vendor, termsVersion: result.termsVersion });
}

/** POST /api/market/v2/vendor/listings — إنشاء مسودة (يقبل النقص). */
export async function vendorListingCreateV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "listing",
      objectType: "mk_listing",
      route: "/api/market/v2/vendor/listings",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  /* سوق-24 (أمر market-part1): «أضف إعلاناً» بعد إصدار شروط جديد يطلب
   * الموافقة أولاً (S-03) — تعديل المنشور أو إيقافه لا يمنعان. */
  if (vendor.row.termsVersion !== MARKET_TERMS_VERSION) {
    throw new HttpError(409, "terms_outdated", { reason: "terms_outdated" });
  }
  const input = (await readJsonBody(ctx.request)) as ListingEditorInput;
  /* سوق-11 (أمر المرحلة 1-ب): أخطاء النطاق هنا أيضاً — كان إنشاء المسودة
   * بلا try/translateDomainError فخطأ القيم الخاطئة يصل العامل نفسه 500
   * (التحديث له الترجمة منذ الموجة 4). */
  try {
    const listingId = await createListingDraft(
      db(ctx),
      vendor.id,
      input ?? {},
      nowMs(),
      () => newId("lst", randomToken),
      () => newId("lsc", randomToken),
    );
    const draft = await readListingDraft(db(ctx), listingId);
    return jsonResponse(draft, 201);
  } catch (error) {
    translateDomainError(error);
  }
}

/** GET /api/market/v2/vendor/listings/:id — المسودة للتعديل (المالك حصراً). */
export async function vendorListingDraftGetV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  try {
    await requireOwnListing(db(ctx), vendor.id, listingId);
    const draft = await readListingDraft(db(ctx), listingId);
    return jsonResponse(draft);
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST /api/market/v2/vendor/listings/:id — حفظ المسودة (يقبل النقص). */
export async function vendorListingDraftPostV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "listing",
      objectType: "mk_listing",
      route: "/api/market/v2/vendor/listings/:id",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  const input = (await readJsonBody(ctx.request)) as ListingEditorInput;
  try {
    const row = await requireOwnListing(db(ctx), vendor.id, listingId);
    await updateListingDraft(db(ctx), row, input ?? {}, nowMs(), () => newId("lsc", randomToken));
    const draft = await readListingDraft(db(ctx), listingId);
    return jsonResponse(draft);
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST /api/market/v2/vendor/listings/:id/media — إلحاق/حذف/ترتيب الصور. */
export async function vendorListingMediaV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "listing",
      objectType: "mk_listing",
      route: "/api/market/v2/vendor/listings/:id/media",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  const body = (await readJsonBody(ctx.request)) as {
    mediaId?: unknown;
    remove?: unknown;
    order?: unknown;
  };
  try {
    const row = await requireOwnListing(db(ctx), vendor.id, listingId);
    let result: { gallery: unknown };
    if (typeof body.mediaId === "string" && body.mediaId.trim() !== "") {
      result = await attachListingMedia(db(ctx), row, body.mediaId.trim(), nowMs());
    } else if (typeof body.remove === "string" && body.remove.trim() !== "") {
      result = await removeListingMedia(db(ctx), row, body.remove.trim(), nowMs());
    } else if (Array.isArray(body.order) && body.order.every(id => typeof id === "string")) {
      result = await reorderListingMedia(db(ctx), row, body.order as string[], nowMs());
    } else {
      throw new HttpError(400, "bad_request", { field: "mediaId|remove|order" });
    }
    return jsonResponse(result);
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST /api/market/v2/vendor/listings/:id/submit — الإرسال (S-06). */
export async function vendorListingSubmitV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "listing",
      objectType: "mk_listing",
      route: "/api/market/v2/vendor/listings/:id/submit",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  try {
    const outcome = await submitListingEditor(
      db(ctx),
      { ...vendor.row, id: vendor.id },
      listingId,
      nowMs(),
      () => newId("lsc", randomToken),
    );
    if (outcome.ok) return jsonResponse(outcome);
    if (outcome.reason === "validation") {
      throw new HttpError(400, "listing_submission_invalid", { errors: outcome.errors });
    }
    if (outcome.reason === "duplicate") {
      throw new HttpError(409, "listing_duplicate", { listing: outcome.duplicateOf });
    }
    if (outcome.reason === "invalid_state") {
      /* سباق حالة أثناء الإرسال (أمر 1.4) — لا حدّ ولا تكرار: أعد من الحالة الحالية. */
      throw new HttpError(409, "listing_state_conflict", { reason: "listing_status_changed" });
    }
    throw new HttpError(409, "listing_limit_reached", { limit: "active" });
  } catch (error) {
    translateDomainError(error);
  }
}

/** POST /api/market/v2/vendor/listings/:id/withdraw — سحب المسودة إلى المسودات. */
export async function vendorListingWithdrawV2(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    {
      action: "listing",
      objectType: "mk_listing",
      route: "/api/market/v2/vendor/listings/:id/withdraw",
    },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const vendor = await requireVendorRow(ctx, auth);
  const listingId = listingIdParam(ctx);
  try {
    const row = await requireOwnListing(db(ctx), vendor.id, listingId);
    const result = await withdrawListing(db(ctx), row, nowMs());
    return jsonResponse(result);
  } catch (error) {
    translateDomainError(error);
  }
}
