/**
 * أمر «استرجاع المشروع» (1/1/2027): مسارا الاسترجاع على الخادم، خلف الجلسة.
 *
 *  POST /api/account/mange/restore/preview — جسم الطلب هو ملف النسخة نفسه
 *  (مغلف التصدير كما نُزِّل). يقرأه ويفحصه كله ويعيد محتواه وإمكان استرجاعه.
 *  قراءة صافية: لا يكتب شيئاً، فلا يحتاج مفتاح تكرار.
 *
 *  POST /api/account/mange/restore — الاسترجاع نفسه (البند 3): معاملة واحدة،
 *  بمفتاح تكرار إلزامي فإعادة الطلب نفسه تعيد نتيجته ولا تسترجع مرتين.
 *
 * حدود الملف أكبر من حد الجسم العام (256 كيلوبايت) لأن الملف يحمل مشروعاً
 * كاملاً؛ السقف RESTORE_FILE_MAX_BYTES يُفرض أثناء قراءة الجسم (يُلغى المجرى
 * عند تجاوزه) قبل أي تحليل.
 *
 * كل رفض برمز سبب مغلق (reason) يترجمه العميل إلى جملة؛ ولا نص من الملف
 * يعود إلى العميل أبداً (MNG-LOCAL-05).
 */
import { HttpError, jsonResponse } from "../http.ts";
import { authedRoute } from "../routes.ts";
import { readBodyTextWithin, type ApiRouter, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { rawSqlOf } from "../db/db.ts";
import {
  RestoreRefused,
  RESTORE_FILE_MAX_BYTES,
  assertRestoreTypes,
  describeRestoreFile,
  manageColumnTypes,
  parseRestoreFile,
  restoreTarget,
} from "../application/manage/restoreTransfer.js";

/** رفض الاسترجاع → خطأ HTTP مغلق السبب. ملف كبير → reason خاص بالاسترجاع. */
function restoreHttpError(error: unknown): never {
  if (error instanceof RestoreRefused) {
    const conflict = error.reason === "ids_in_use" || error.reason === "project_not_empty";
    throw new HttpError(conflict ? 409 : 400, conflict ? "conflict" : "bad_request", {
      reason: error.reason,
    });
  }
  if (error instanceof HttpError) {
    const details = error.details as { reason?: string; maxBytes?: number } | undefined;
    if (details?.reason === "body_too_large") {
      throw new HttpError(400, "bad_request", { reason: "file_too_large", maxBytes: details.maxBytes });
    }
  }
  throw error;
}

/** جسم الطلب كنص داخل حد ملف الاسترجاع، بنوع JSON فقط. */
async function restoreFileText(request: Request): Promise<string> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new HttpError(400, "bad_request", { field: "content-type" });
  }
  return readBodyTextWithin(request, RESTORE_FILE_MAX_BYTES);
}

export async function previewProjectRestore(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  try {
    const text = await restoreFileText(ctx.request);
    const sql = rawSqlOf(ctx.env);
    const file = await parseRestoreFile(text);
    assertRestoreTypes(file, await manageColumnTypes(sql));
    const target = await restoreTarget(sql, auth.identityId);
    const canRestore = target !== null && !("notEmpty" in target);
    return jsonResponse({
      ok: true,
      preview: {
        ...describeRestoreFile(file),
        canRestore,
        reason: canRestore ? null : "project_not_empty",
      },
    });
  } catch (error) {
    restoreHttpError(error);
  }
}

export function registerProjectRestoreRoutes(router: ApiRouter): void {
  router.post("api/account/mange/restore/preview", authedRoute(previewProjectRestore));
}
