/**
 * نقاط إدارة السوق v2 — الأقسام (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1؛ الكونسبت §6 و§6.1 و§6.3):
 * الشجرة الكاملة، وإنشاء قسم وتحريره (الاسم الكامل، والمختصر حتى 12
 * حرفاً، والأيقونة، والنوع، والترتيب، وis_active — لا حذف في هذه الموجة)،
 * وخصائص القسم الرئيسي (حتى 3، اسم وقائمة قيم) بحدود §6.1 المفروضة في
 * النطاق. كل تغيير command + سطر تدقيق. القواعد في
 * domain/marketAdminCategories.ts.
 */

import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";
import { jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import {
  addCategoryProperty,
  adminCategoriesTree,
  createCategory,
  updateCategory,
  updateCategoryProperty,
} from "../domain/marketAdminCategories.ts";
import { db, pathIdNumber, readBody } from "./marketAdminShared.ts";

/** GET /categories — الشجرة الكاملة (رئيسية وفرعية بخصائصها وقيمها). */
export async function adminMarketCategories(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  return jsonResponse({ items: await adminCategoriesTree(db(ctx)) });
}

/** POST /categories — قسم جديد (رئيسي حتى 20 أو فرعي حتى 8 لكل رئيسي). */
export async function adminMarketCategoryCreate(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const category = await createCategory(db(ctx), body, nowMs());
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_category_create",
      objectType: "mk_category",
      objectId: String(category.id),
      result: "success",
      meta: { route: "/api/admin/market-v2/categories" },
    },
    nowMs(),
  );
  return jsonResponse(category);
}

/** PATCH /categories/:id — تحرير الحقول (لا حذف — الإيقاف بـ is_active=false). */
export async function adminMarketCategoryUpdate(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const categoryId = pathIdNumber(ctx, "id");
  const change = await updateCategory(db(ctx), categoryId, body, nowMs());
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_category_update",
      objectType: "mk_category",
      objectId: String(categoryId),
      result: "success",
      /* أمر تصحيحات الإدارة 31/12/2026 (إ5): الحقول التي تغيّرت وحدها قبل/بعد. */
      meta: {
        route: "/api/admin/market-v2/categories/:id",
        ...(Object.keys(change.after).length > 0 ? { before: change.before, after: change.after } : {}),
      },
    },
    nowMs(),
  );
  return jsonResponse({ updated: true });
}

/** POST /categories/:id/properties — خاصية جديدة لقسم رئيسي (حتى 3). */
export async function adminMarketPropertyAdd(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const categoryId = pathIdNumber(ctx, "id");
  const outcome = await addCategoryProperty(db(ctx), categoryId, body);
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_category_property",
      objectType: "mk_property",
      objectId: String(outcome.propertyId),
      result: "success",
      meta: { categoryId, route: "/api/admin/market-v2/categories/:id/properties" },
    },
    nowMs(),
  );
  return jsonResponse(outcome);
}

/** PATCH /properties/:id — تحرير الاسم والقيم (تُستبدل قيمها كلها). */
export async function adminMarketPropertyUpdate(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = await readBody(ctx);
  const propertyId = pathIdNumber(ctx, "id");
  const change = await updateCategoryProperty(db(ctx), propertyId, body);
  await audit(
    db(ctx),
    {
      actorIdentityId: auth.identityId,
      action: "market_admin_property_update",
      objectType: "mk_property",
      objectId: String(propertyId),
      result: "success",
      meta: {
        route: "/api/admin/market-v2/properties/:id",
        ...(Object.keys(change.after).length > 0 ? { before: change.before, after: change.after } : {}),
      },
    },
    nowMs(),
  );
  return jsonResponse({ updated: true });
}
