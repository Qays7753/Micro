/**
 * Market v2 detail endpoints (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 1): نقاط قراءة التفاصيل العامة
 * والكتابات الملحقة بها.
 *
 * - GET /api/market/v2/listing/:id: التفاصيل العامة لـM-09 كاملة (بلا
 *   رقم اتصال في أي حقل — §18.3)؛ غير المنشور 410، والمفقود 404؛ بحد
 *   الضيف وكاش دقيقة واحدة.
 * - GET /api/market/v2/listing/:id/similar: الإعلانات المشابهة ببطاقات
 *   الشبكة نفسها حتى market.similar_limit (MK-16).
 * - GET /api/market/v2/listing/:id/owner: عرض المالك (مسجل + مالك فقط
 *   403) بأي حالة مع الإحصاءات 7/30.
 * - GET/POST /api/market/v2/listing/:id/saved: حالة الحفظ (مسجل) وتغييره
 *   (كتابة قياسية) مع price_at_save.
 * - POST /api/market/v2/listing/:id/view: عدّاد اليوم (حد الضيف؛ «مرة لكل
 *   جلسة عميل» سلوك الواجهة) ويعيد المجموع في نافذة الإعداد.
 *
 * كل قيمة تُتحقق هنا قبل المجال: معرّف الإعلان نص غير فارغ، والجسم
 * محدد الشكل — والقواعد الملزمة في worker/domain/marketDetail.ts
 * وmarketViewSaved.ts — هذا الملف تحقق المعاملات والاستدعاء
 * والاستجابة فقط.
 */

import { nowMs } from "../clock.ts";
import { enforceGuestReadLimit, enforceMarketWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { resolveSession } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { readMarketSettings } from "../domain/marketSettings.ts";
import { getListingDetail } from "../domain/marketDetail.ts";
import { sessionAwareCacheHeaders } from "./marketCache.ts";
import { getOwnerListingDetail, getSimilarListings } from "../domain/marketDetailOwner.ts";
import {
  getSavedState,
  registerListingView,
  setSavedListingState,
  toggleSavedListing,
} from "../domain/marketViewSaved.ts";

// سوق-49: مفتاح بحالة أحرف الأساس نفسها حتى لا تظهر ترويستان في الرد الواحد.
const DETAIL_CACHE_HEADERS: Record<string, string> = { "cache-control": "public, max-age=60" };
const SIMILAR_CACHE_HEADERS: Record<string, string> = { "cache-control": "public, max-age=60" };

function db(ctx: RouteContext) {
  return ctx.env.DB;
}

/** معرّف الإعلان من المسار — نص غير فارغ وإلا 404 بنمط الرابط الرديء. */
function listingIdParam(ctx: RouteContext): string {
  const id = ctx.params.id;
  if (typeof id !== "string" || id.trim() === "") {
    throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  }
  return id;
}

/** GET /api/market/v2/listing/:id — التفاصيل العامة (M-09) بلا أي رقم. */
export async function detailV2Listing(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const id = listingIdParam(ctx);
  const settings = await readMarketSettings(db(ctx));
  /* ص9 (أمر 29/12/2026): هوية الجلسة إن وُجدت تُسأل عن بلاغها هي على هذا
   * الإعلان (نفس هوية منع التكرار) — للزائر false وبلا أي قرصة بلاغات
   * غيره. الرمز والجلسة بنمط عدّاد المشاهدات (سوق-32) أعلاه. */
  const cookie = ctx.request.headers.get("cookie") ?? "";
  const part = cookie
    .split(";")
    .map(piece => piece.trim())
    .find(piece => piece.startsWith("micro_session="));
  const token = part === undefined ? undefined : part.slice("micro_session=".length);
  const auth = await resolveSession(db(ctx), token, nowMs());
  const detail = await getListingDetail(
    db(ctx),
    id,
    nowMs(),
    settings.viewCountWindowDays,
    auth === null ? null : auth.identityId,
  );
  // سوق-49: صاحب الإعلان بعد تعديله لا يقرأ من ذاكرة — الرد يعتمد على الجلسة.
  return jsonResponse(detail, 200, await sessionAwareCacheHeaders(ctx, DETAIL_CACHE_HEADERS));
}

/** GET /api/market/v2/listing/:id/similar — المشابهة من القسم نفسه. */
export async function detailV2Similar(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const id = listingIdParam(ctx);
  const settings = await readMarketSettings(db(ctx));
  const items = await getSimilarListings(db(ctx), id, nowMs(), settings.similarLimit);
  return jsonResponse({ items }, 200, await sessionAwareCacheHeaders(ctx, SIMILAR_CACHE_HEADERS));
}

/** GET /api/market/v2/listing/:id/owner — عرض المالك بإحصاءاته (403 لغيره). */
export async function detailV2Owner(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const id = listingIdParam(ctx);
  const settings = await readMarketSettings(db(ctx));
  const detail = await getOwnerListingDetail(
    db(ctx),
    id,
    auth.identityId,
    nowMs(),
    settings.viewCountWindowDays,
  );
  return jsonResponse(detail);
}

/** GET /api/market/v2/listing/:id/saved — حالة الحفظ لمحفوظات الحساب. */
export async function detailV2SavedGet(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const id = listingIdParam(ctx);
  const state = await getSavedState(db(ctx), auth.identityId, id);
  return jsonResponse(state);
}

/** POST /api/market/v2/listing/:id/saved — تبديل الحفظ مع price_at_save.
 * الموجة 6 (أمر wave-6.md الخطوة 1): الجسم الصريح {saved: true/false} صار
 * تعييناً idempotent (M-11 — «الحفظ والإزالة idempotent»)؛ الجسم الفارغ/غير
 * الصريح يبقى التبديل القائم (M-09 — توافق خلفي كامل).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوتان 1 و2): حارس العمل
 * التجاري أ.2.1 (نفس توأمها DELETE في marketSavedV2.ts) قبل أي قراءة
 * للجسم أو كتابة، ثم حد كتابات المستخدم المسجل (الحارس قبل الحد بأمر
 * الخطوة 2) — من فحص الموجة 8 الخطوة 6 (نقطة أ.2.1 الأولى). */
export async function detailV2SavedToggle(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "saved_listing", objectType: "mk_saved", route: "/api/market/v2/listing/:id/saved" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const id = listingIdParam(ctx);
  let saved: boolean | null = null;
  try {
    const body = (await readJsonBody(ctx.request)) as { saved?: unknown };
    if (body !== null && typeof body === "object" && typeof body.saved === "boolean") {
      saved = body.saved;
    }
  } catch {
    saved = null;
  }
  if (saved !== null) {
    const state = await setSavedListingState(db(ctx), auth.identityId, id, saved, nowMs());
    return jsonResponse(state);
  }
  const state = await toggleSavedListing(db(ctx), auth.identityId, id, nowMs());
  return jsonResponse(state);
}

/** POST /api/market/v2/listing/:id/view — عدّاد اليوم ومجموع النافذة. */
export async function detailV2View(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const id = listingIdParam(ctx);
  const settings = await readMarketSettings(db(ctx));
  /* سوق-32 (أمر market-part1): هوية الجلسة إن وُجدت — المسجل مرة واحدة
   * في اليوم وصاحب الإعلان لا يُحتسب؛ للزائر لا يتغير شيء. */
  const cookie = ctx.request.headers.get("cookie") ?? "";
  const part = cookie
    .split(";")
    .map(piece => piece.trim())
    .find(piece => piece.startsWith("micro_session="));
  const token = part === undefined ? undefined : part.slice("micro_session=".length);
  const auth = await resolveSession(db(ctx), token, nowMs());
  /* س5 (SYS-64): عنوان الاتصال وUser-Agent للزائر — تُجزَّران في مفتاح
   * العدّ ولا تُحفظان خاماً (القيمة الافتراضية كما في ipBucketKey). */
  const visitorIp = ctx.request.headers.get("cf-connecting-ip") ?? "local";
  const visitorAgent = ctx.request.headers.get("user-agent") ?? "";
  const views = await registerListingView(
    db(ctx),
    auth === null ? null : auth.identityId,
    id,
    nowMs(),
    settings.viewCountWindowDays,
    auth === null ? { ip: visitorIp, userAgent: visitorAgent } : null,
  );
  return jsonResponse({ views });
}
