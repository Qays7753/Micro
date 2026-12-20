/**
 * Market v2 filter endpoints (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوتان 2 و3): نقطة الأعداد ونقطتا «منطقتي».
 *
 * - GET /api/market/v2/facets: أعداد كل قيمة فلتر بعد بقية الفلاتر —
 *   ولا تحتسب اختيارات الورقة نفسها (§10.2) — بالمعاملات المطبقة نفسها
 *   التي تفتح الشبكة، بحد الضيف وكاش دقيقة واحدة. تحليل الفلاتر نفسه من
 *   marketBrowseV2.ts (نمط التحقق نفسه — معرّفات موجبة وقيم مغلقة و400).
 * - GET /api/market/v2/my-location: موقع الحساب المسجل (MK-13) — مسجل فقط
 *   (401 للزائر)، والزائر موقعه في رابط الصفحة فقط فلا يستدعيها.
 * - PUT /api/market/v2/my-location: كتابة الموقع — مسجل فقط، عبر command
 *   (وضع الكتابة القياسي بمفتاح الإرسال)؛ الجسم {cityId, areaId?} بتحقق
 *   وجود المدينة والمنطقة وتبعية المنطقة للمدينة.
 *
 * القواعد الملزمة في worker/domain/{marketFacets,marketLocation}.ts.
 */

import { nowMs } from "../clock.ts";
import { enforceGuestReadLimit, enforceMarketWriteLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import { parseBrowseFilters } from "./marketBrowseV2.ts";
import { browseFacets } from "../domain/marketFacets.ts";
import { MarketLocationValidationError, getMyLocation, putMyLocation } from "../domain/marketLocation.ts";

const FACETS_CACHE_HEADERS: Record<string, string> = { "Cache-Control": "public, max-age=60" };

function db(ctx: RouteContext) {
  return ctx.env.DB;
}

/** GET /api/market/v2/facets — أعداد كل قيمة (M-05/M-06/M-08) بعد بقية الفلاتر. */
export async function browseV2Facets(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const filters = parseBrowseFilters(ctx);
  const facets = await browseFacets(db(ctx), filters, nowMs());
  return jsonResponse(facets, 200, FACETS_CACHE_HEADERS);
}

/** GET /api/market/v2/my-location — موقع الحساب المسجل (MK-13). */
export async function getMyLocationV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const location = await getMyLocation(db(ctx), auth.identityId);
  return jsonResponse({
    cityId: location === null ? null : location.cityId,
    areaId: location === null ? null : location.areaId,
  });
}

/** PUT /api/market/v2/my-location — كتابة الموقع (الجسم {cityId, areaId?}).
 * الإصلاح الأمني MK-36 (أمر security-fix.md الخطوتان 1 و2): حارس العمل
 * التجاري أ.2.1 قبل أي قراءة للجسم أو كتابة (نقطة أ.2.1 الثانية من فحص
 * الموجة 8 الخطوة 6)، ثم حد كتابات المستخدم المسجل — الحارس قبل الحد. */
export async function putMyLocationV2(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  await refuseAdminBusinessAction(
    db(ctx),
    auth,
    { action: "my_location", objectType: "mk_user_location", route: "/api/market/v2/my-location" },
    nowMs(),
  );
  await enforceMarketWriteLimit(db(ctx), auth.identityId, nowMs());
  const body = (await readJsonBody(ctx.request)) as { cityId?: unknown; areaId?: unknown };
  const cityId = positiveIntField(body.cityId, "cityId");
  const areaId = positiveIntField(body.areaId, "areaId");
  if (cityId === null) {
    // المدينة إلزامية — الجسم بلا cityId معامل رديء.
    throw new HttpError(400, "bad_request", { field: "cityId" });
  }
  try {
    const location = await putMyLocation(db(ctx), auth.identityId, cityId, areaId, nowMs());
    return jsonResponse({ cityId: location.cityId, areaId: location.areaId });
  } catch (error) {
    if (error instanceof MarketLocationValidationError) {
      throw new HttpError(400, "bad_request", { field: error.field });
    }
    throw error;
  }
}

/** حقل جسم عدد صحيح موجب (null للغائب) — غير ذلك 400 بحقل الخطأ. */
function positiveIntField(raw: unknown, field: string): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw <= 0) {
    throw new HttpError(400, "bad_request", { field });
  }
  return raw;
}
