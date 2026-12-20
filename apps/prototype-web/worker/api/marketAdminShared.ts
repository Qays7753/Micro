/**
 * المساعدات المشتركة لنقاط إدارة السوق v2 (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1): نمط adminDeliveryGated نفسه
 * (authedRoute + نقطة فحص المدير الواحدة requireAdmin وحدها — لا
 * moduleGated ولا refuseAdminBusinessAction: الإدارة هي الفاعل) وقراءة
 * الجسم ومعرفات المسار — تفصل عن ملفات المعالجات ليقز كل ملف تحت حد
 * الراتشة.
 */

import { HttpError } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { authedRoute } from "../routes.ts";

export function db(ctx: RouteContext) {
  return ctx.env.DB;
}

/** نمط adminDeliveryGated نفسه — requireAdmin وحدها (أمر الخطوة 1). */
export function adminMarketGated(
  handler: (ctx: RouteContext, auth: AuthenticatedContext) => Promise<Response>,
) {
  return authedRoute(async (ctx, auth) => {
    requireAdmin(auth);
    return handler(ctx, auth);
  });
}

export async function readBody(ctx: RouteContext): Promise<Record<string, unknown>> {
  return (await readJsonBody(ctx.request)) as Record<string, unknown>;
}

export function pathId(ctx: RouteContext, key: string): string {
  const value = ctx.params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "bad_request", { field: key });
  }
  return value;
}

export function pathIdNumber(ctx: RouteContext, key: string): number {
  const value = Number(pathId(ctx, key));
  if (!Number.isInteger(value) || value <= 0) {
    throw new HttpError(400, "bad_request", { field: key, code: "invalid" });
  }
  return value;
}
