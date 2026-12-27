/**
 * Market v2 browse endpoints (سوق Micro — الموجة 1، أمر
 * docs/market/orders/wave-1.md الخطوة 3؛ والموجة 2 أمر wave-2.md الخطوة 2):
 * نقاط قراءة عامة بلا دخول، بحد الضيف نفسه (enforceGuestReadLimit) وكاش
 * قصير — النتائج والأعداد متغيرة فالكاش دقيقة واحدة، وشجرة الأقسام شبه
 * جامدة فخمس دقائق.
 *
 * - GET /api/market/v2/listings: الشبكة بكل معاملات الفلاتر (§10.3 —
 *   categoryId/subcategoryId القائمان، وcategoryIds متعددة، وcityId/cityIds/
 *   areaIds للموقع، وdeliverCityIds، وpaymentMethods/priceModes/conditions/
 *   availabilities بقيمها الكانونية المغلقة، وpostedWithin، وpropertyValueIds،
 *   وverifiedOnly/madeInJordan، وq، وsort بثلاثته: newest الافتراضي، و
 *   nearest بموقع الزائر myCity/myArea أو بموقع الحساب من الخادم، و
 *   most_contacted من mk_contact_event الجدول الموحد — MK-15)، والمؤشر v:2 (رتبة التوفر، مفتاح
 *   الترتيب، تاريخ النشر، المعرّف) — مؤشر v:1 قديم يُرفض بـ400.
 * - GET /api/market/v2/categories: الشجرة بالأسماء والأيقونة والنوع وعدد
 *   المنشور لكل قسم وفرع.
 * - GET /api/market/v2/home: أول 7 أقسام وأحدث 20 إعلاناً وإحصاء
 *   «السوق في بدايته» عند الصفر.
 *
 * كل قيمة تُتحقق هنا قبل المجال: معرّفات أعداد صحيحة موجبة، وقيم مغلقة
 * لما هو مغلق، وما خرج عن القائمة → 400 bad_request بحقل الخطأ (نمط
 * الموجة 1). القواعد الملزمة كلها في worker/domain/marketQuery.ts — هذا
 * الملف تحقق المعاملات والاستدعاء والاستجابة فقط؛ وتحليل الفلاتر يُصدَّر
 * لـmarketFiltersV2.ts (نقطة الأعداد بالمعاملات نفسها).
 */

import { authenticate } from "./auth.ts";
import { nowMs } from "../clock.ts";
import { enforceGuestReadLimit } from "../ratelimit.ts";
import { PRIVATE_NO_STORE_HEADERS } from "./marketCache.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import {
  browseCategories,
  browseHome,
  browseListings,
  type BrowseCursor,
  type BrowseFilters,
  type BrowseListingsQuery,
  type BrowseMyLocation,
  type BrowseSort,
} from "../domain/marketQuery.ts";
import { getMyLocation } from "../domain/marketLocation.ts";
import { MARKET_PAYMENT_METHODS } from "../domain/marketRef.ts";

// سوق-49: مفتاح بحالة أحرف الأساس نفسها حتى لا تظهر ترويستان في الرد الواحد.
const LISTINGS_CACHE_HEADERS: Record<string, string> = { "cache-control": "public, max-age=60" };
const CATEGORIES_CACHE_HEADERS: Record<string, string> = { "cache-control": "public, max-age=300" };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 20;

const PRICE_MODES = ["fixed", "tiered", "from", "contact"] as const;
const CONDITIONS = ["new", "used"] as const;
const AVAILABILITIES = ["available", "on_order", "busy"] as const;
const SORTS: readonly BrowseSort[] = ["newest", "nearest", "most_contacted"];
const POSTED_WITHIN_VALUES = ["24h", "week", "month"] as const;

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

/** قائمة معرّفات صحيحة موجبة مفصولة بفواصل — خارجة أو صفرية → 400 بالحقل. */
function intListParam(ctx: RouteContext, name: string): number[] | null {
  const raw = ctx.url.searchParams.get(name);
  if (raw === null) return null;
  const parts = raw
    .split(",")
    .map(part => part.trim())
    .filter(part => part !== "");
  if (parts.length === 0) return null;
  const values: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,10}$/.test(part)) throw new HttpError(400, "bad_request", { field: name });
    const value = Number(part);
    if (!Number.isSafeInteger(value) || value <= 0) throw new HttpError(400, "bad_request", { field: name });
    values.push(value);
  }
  return values;
}

/** قائمة قيم مغلقة — أي قيمة خارج القائمة → 400 بالحقل. */
function closedListParam(ctx: RouteContext, name: string, allowed: readonly string[]): string[] | null {
  const raw = ctx.url.searchParams.get(name);
  if (raw === null) return null;
  const parts = raw
    .split(",")
    .map(part => part.trim())
    .filter(part => part !== "");
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (!allowed.includes(part)) throw new HttpError(400, "bad_request", { field: name });
  }
  return parts;
}

/** علم اختياري: 1/true → true، و0/false → false، وما عداها → 400. */
function flagParam(ctx: RouteContext, name: string): boolean {
  const raw = ctx.url.searchParams.get(name);
  if (raw === null) return false;
  const trimmed = raw.trim();
  if (trimmed === "") return false;
  if (trimmed === "1" || trimmed === "true") return true;
  if (trimmed === "0" || trimmed === "false") return false;
  throw new HttpError(400, "bad_request", { field: name });
}

function searchParam(ctx: RouteContext): string | null {
  const raw = ctx.url.searchParams.get("q");
  return raw === null || raw.trim() === "" ? null : raw.trim().slice(0, 200);
}

function postedWithinParam(ctx: RouteContext): BrowseFilters["postedWithin"] {
  const raw = ctx.url.searchParams.get("postedWithin");
  if (raw === null || raw.trim() === "") return null;
  const trimmed = raw.trim();
  if (!(POSTED_WITHIN_VALUES as readonly string[]).includes(trimmed)) {
    throw new HttpError(400, "bad_request", { field: "postedWithin" });
  }
  return trimmed as BrowseFilters["postedWithin"];
}

/** تحليل الفلاتر كلها من نص الاستعلام — التحقق هنا (نمط الموجة 1). */
export function parseBrowseFilters(ctx: RouteContext): BrowseFilters {
  return {
    q: searchParam(ctx),
    ids: idListParam(ctx),
    categoryId: optionalIntParam(ctx, "categoryId"),
    subcategoryId: optionalIntParam(ctx, "subcategoryId"),
    categoryIds: intListParam(ctx, "categoryIds"),
    cityId: optionalIntParam(ctx, "cityId"),
    cityIds: intListParam(ctx, "cityIds"),
    areaIds: intListParam(ctx, "areaIds"),
    deliverCityIds: intListParam(ctx, "deliverCityIds"),
    paymentMethods: closedListParam(
      ctx,
      "paymentMethods",
      MARKET_PAYMENT_METHODS.map(m => m.id),
    ),
    priceModes: closedListParam(ctx, "priceModes", PRICE_MODES),
    conditions: closedListParam(ctx, "conditions", CONDITIONS),
    availabilities: closedListParam(ctx, "availabilities", AVAILABILITIES),
    postedWithin: postedWithinParam(ctx),
    propertyValueIds: intListParam(ctx, "propertyValueIds"),
    verifiedOnly: flagParam(ctx, "verifiedOnly"),
    madeInJordan: flagParam(ctx, "madeInJordan"),
    /* سوق-30 (أمر market-part1): معرّف مورد نصي من الرابط. */
    vendorId: ctx.url.searchParams.get("vendorId"),
  };
}

interface DecodedCursor {
  v: 2;
  r: number;
  k: number;
  p: number;
  i: string;
}

function decodeCursor(raw: string | null): BrowseCursor | null {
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
    decoded.v !== 2 ||
    (decoded.r !== 0 && decoded.r !== 1) ||
    typeof decoded.k !== "number" ||
    !Number.isSafeInteger(decoded.k) ||
    decoded.k < 0 ||
    typeof decoded.p !== "number" ||
    typeof decoded.i !== "string" ||
    decoded.i === ""
  ) {
    // مؤشر v:1 القديم وكل مشوه → 400 (لا مستخدمين لهذه الصفحات العامة).
    throw new HttpError(400, "bad_request", { field: "cursor" });
  }
  return { rank: decoded.r, sortKey: decoded.k, publishedAt: decoded.p, id: decoded.i };
}

function encodeCursor(cursor: NonNullable<BrowseListingsQuery["cursor"]>): string {
  return btoaUrl(
    JSON.stringify({ v: 2 as const, r: cursor.rank, k: cursor.sortKey, p: cursor.publishedAt, i: cursor.id }),
  );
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

/** «منطقتي» لترتيب الأقرب: من الرابط للزائر (myCity/myArea)، ومن الخادم
 * للمسجل (mk_user_location — MK-13) إن لم يأتِ في الرابط. المنطقة تابعة
 * لمدينة — myArea بلا myCity معامل رديء. */
async function resolveMyLocation(ctx: RouteContext): Promise<BrowseMyLocation | null> {
  const myCity = optionalIntParam(ctx, "myCity");
  const myArea = optionalIntParam(ctx, "myArea");
  if (myArea !== null && myCity === null) {
    throw new HttpError(400, "bad_request", { field: "myCity" });
  }
  if (myCity !== null) {
    return { cityId: myCity, areaId: myArea };
  }
  const auth = await authenticate(ctx.env.DB, ctx.request);
  if (auth !== null) {
    return getMyLocation(db(ctx), auth.identityId);
  }
  return null;
}

/** معاملات ids (سوق-47): حتى 10 معرفات نصية — أكثر → 400 بالحقل. */
function idListParam(ctx: RouteContext): string[] | null {
  const raw = ctx.url.searchParams.get("ids");
  if (raw === null) return null;
  const parts = raw
    .split(",")
    .map(part => part.trim())
    .filter(part => part !== "");
  if (parts.length === 0) return null;
  if (parts.length > 10) {
    throw new HttpError(400, "bad_request", { field: "ids" });
  }
  return parts;
}

/** GET /api/market/v2/listings — شبكة الإعلانات العامة (M-03/M-04/M-16). */
export async function browseV2Listings(ctx: RouteContext): Promise<Response> {
  await enforceGuestReadLimit(ctx.env.DB, ctx.request, nowMs());
  const sortRaw = ctx.url.searchParams.get("sort");
  const sort: BrowseSort =
    sortRaw === null || sortRaw.trim() === "" ? "newest" : (sortRaw.trim() as BrowseSort);
  if (!SORTS.includes(sort as BrowseSort)) {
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
  const myLocation = sort === "nearest" ? await resolveMyLocation(ctx) : null;
  if (sort === "nearest" && myLocation === null) {
    // «الأقرب» بلا «منطقتي» معامل رديء — الواجهة تسأل أولاً ثم ترسل (§10.4).
    throw new HttpError(400, "bad_request", { field: "myCity" });
  }
  const filters = parseBrowseFilters(ctx);
  /* سوق-49/سوق-34: الجلسة تُفحص مرة واحدة — هي ترويسة الرد الخاصة
   * للمسجل وهي هوية العارض لحالة الحفظ في البطاقات. */
  const viewer = await authenticate(ctx.env.DB, ctx.request);
  const query: BrowseListingsQuery = {
    filters,
    sort,
    myLocation,
    cursor: decodeCursor(ctx.url.searchParams.get("cursor")),
    limit,
    now: nowMs(),
    viewerIdentityId: viewer === null ? null : viewer.identityId,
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
    viewer === null ? LISTINGS_CACHE_HEADERS : PRIVATE_NO_STORE_HEADERS,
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
  /* سوق-49/سوق-34: الجلسة مرة واحدة — ترويسة خاصة للمسجل وحالة حفظ
   * «أحدث الإعلانات» في البطاقات نفسها. */
  const viewer = await authenticate(ctx.env.DB, ctx.request);
  const home = await browseHome(db(ctx), nowMs(), viewer === null ? null : viewer.identityId);
  return jsonResponse(
    {
      categories: home.categories,
      latest: home.latest,
      totalPublished: home.totalPublished,
      emptyHome: home.emptyHome,
      latestNextCursor: home.latestNextCursor === null ? null : encodeCursor(home.latestNextCursor),
    },
    200,
    viewer === null ? LISTINGS_CACHE_HEADERS : PRIVATE_NO_STORE_HEADERS,
  );
}
