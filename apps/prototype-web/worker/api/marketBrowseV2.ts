/**
 * Market v2 browse endpoints (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوة 3): ثلاث نقاط قراءة عامة بلا دخول،
 * بحد الضيف نفسه (enforceGuestReadLimit) وكاش قصير — النتائج والأقسام
 * متغيرة فالكاش دقيقة واحدة، وشجرة الأقسام شبه جامدة فخمس دقائق.
 *
 * - GET /api/market/v2/listings: الشبكة بمعاملات categoryId/subcategoryId/
 *   cityId/q/sort/cursor/limit(20) — sort «الأحدث» فقط الآن (الأقرب
 *   والأكثر تواصلاً مؤجلان إلى الموجة 2 بأمرها).
 * - GET /api/market/v2/categories: الشجرة بالأسماء والأيقونة والنوع وعدد
 *   المنشور لكل قسم وفرع.
 * - GET /api/market/v2/home: أول 7 أقسام وأحدث 20 إعلاناً وإحصاء
 *   «السوق في بدايته» عند الصفر (صف الأفعال نفسه ثابت في الواجهة — لا
 *   بيانات خادمة له في هذه الموجة).
 *
 * القواعد الملزمة كلها في worker/domain/marketQuery.ts (طبقة المجال) —
 * هذا الملف تحقق المعاملات والاستدعاء والاستجابة فقط.
 */

import { nowMs } from "../clock.ts";
import { enforceGuestReadLimit } from "../ratelimit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import {
  browseCategories,
  browseHome,
  browseListings,
  type BrowseListingsQuery,
} from "../domain/marketQuery.ts";

const LISTINGS_CACHE_HEADERS: Record<string, string> = { "Cache-Control": "public, max-age=60" };
const CATEGORIES_CACHE_HEADERS: Record<string, string> = { "Cache-Control": "public, max-age=300" };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 20;

function db(ctx: RouteContext) {
  return ctx.env.DB;
}

function optionalIntParam(ctx: RouteContext, name: string): number | null {
  const raw = ctx.url.searchParams.get(name);
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^-?\d{1,10}$/.test(trimmed)) {
    throw new HttpError(400, "bad_request", { field: name });
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new HttpError(400, "bad_request", { field: name });
  }
  return value;
}

interface DecodedCursor {
  v: 1;
  r: number;
  p: number;
  i: string;
}

function decodeCursor(raw: string | null): BrowseListingsQuery["cursor"] {
  if (raw === null || raw.trim() === "") return null;
  let decoded: DecodedCursor;
  try {
    decoded = JSON.parse(atobUrl(raw.trim())) as DecodedCursor;
  } catch {
    throw new HttpError(400, "bad_request", { field: "cursor" });
  }
  if (
    decoded === null ||
    typeof decoded !== "object" ||
    decoded.v !== 1 ||
    (decoded.r !== 0 && decoded.r !== 1) ||
    typeof decoded.p !== "number" ||
    typeof decoded.i !== "string" ||
    decoded.i === ""
  ) {
    throw new HttpError(400, "bad_request", { field: "cursor" });
  }
  return { rank: decoded.r, publishedAt: decoded.p, id: decoded.i };
}

function encodeCursor(cursor: NonNullable<BrowseListingsQuery["cursor"]>): string {
  return btoaUrl(JSON.stringify({ v: 1 as const, r: cursor.rank, p: cursor.publishedAt, i: cursor.id }));
}

/** base64 آمن بالمسار (+/ → -_) — المؤشر يمر في نص الاستعلام حرفياً. */
function btoaUrl(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function atobUrl(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return atob(padded);
}

/** GET /api/market/v2/listings — شبكة الإعلانات العامة (M-03/M-04). */
export async function browseV2Listings(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const sort = ctx.url.searchParams.get("sort");
  if (sort !== null && sort.trim() !== "" && sort.trim() !== "newest") {
    // «الأحدث» وحده الآن؛ «الأقرب» و«الأكثر تواصلاً» مؤجلان إلى الموجة 2.
    throw new HttpError(400, "bad_request", { field: "sort" });
  }
  const limitRaw = ctx.url.searchParams.get("limit");
  let limit = DEFAULT_LIMIT;
  if (limitRaw !== null && limitRaw.trim() !== "") {
    if (!/^\d{1,3}$/.test(limitRaw.trim())) throw new HttpError(400, "bad_request", { field: "limit" });
    const parsed = Number(limitRaw.trim());
    if (parsed < 1 || parsed > MAX_LIMIT) throw new HttpError(400, "bad_request", { field: "limit" });
    limit = parsed;
  }
  const qRaw = ctx.url.searchParams.get("q");
  const q = qRaw === null || qRaw.trim() === "" ? null : qRaw.trim().slice(0, 200);
  const query: BrowseListingsQuery = {
    categoryId: optionalIntParam(ctx, "categoryId"),
    subcategoryId: optionalIntParam(ctx, "subcategoryId"),
    cityId: optionalIntParam(ctx, "cityId"),
    q,
    cursor: decodeCursor(ctx.url.searchParams.get("cursor")),
    limit,
  };
  const result = await browseListings(db(ctx), query);
  return jsonResponse(
    {
      items: result.items,
      total: result.total,
      hasMore: result.hasMore,
      nextCursor: result.nextCursor === null ? null : encodeCursor(result.nextCursor),
    },
    200,
    LISTINGS_CACHE_HEADERS,
  );
}

/** GET /api/market/v2/categories — شجرة الأقسام بأعداد المنشور (M-02/M-03/M-16). */
export async function browseV2Categories(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const categories = await browseCategories(db(ctx));
  return jsonResponse({ categories }, 200, CATEGORIES_CACHE_HEADERS);
}

/** GET /api/market/v2/home — بيت الرئيسية (M-01). */
export async function browseV2Home(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const home = await browseHome(db(ctx));
  return jsonResponse(
    {
      categories: home.categories,
      latest: home.latest,
      totalPublished: home.totalPublished,
      emptyHome: home.emptyHome,
      latestNextCursor: home.latestNextCursor === null ? null : encodeCursor(home.latestNextCursor),
    },
    200,
    LISTINGS_CACHE_HEADERS,
  );
}
