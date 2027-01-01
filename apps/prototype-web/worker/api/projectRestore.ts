/**
 * أمر «استرجاع المشروع» (1/1/2027): مسارا الاسترجاع على الخادم، خلف الجلسة.
 *
 *  POST /api/account/mange/restore/preview — جسم الطلب هو ملف النسخة نفسه
 *  (مغلف التصدير كما نُزِّل). يقرأه ويفحصه كله ويعيد محتواه وإمكان استرجاعه.
 *  قراءة صافية: لا يكتب شيئاً، فلا يحتاج مفتاح تكرار.
 *
 *  POST /api/account/mange/restore — الاسترجاع نفسه: معاملة واحدة، بمفتاح
 *  تكرار إلزامي فإعادة الطلب نفسه تعيد نتيجته ولا تسترجع مرتين.
 *
 * حدود الملف أكبر من حد الجسم العام (256 كيلوبايت) لأن الملف يحمل مشروعاً
 * كاملاً؛ السقف RESTORE_FILE_MAX_BYTES يُفرض أثناء قراءة الجسم (يُلغى المجرى
 * عند تجاوزه) قبل أي تحليل.
 *
 * كل رفض برمز سبب مغلق (reason) يترجمه العميل إلى جملة؛ ولا نص من الملف
 * يعود إلى العميل أبداً (MNG-LOCAL-05).
 */
import { command } from "../commands.ts";
import { authedRoute } from "../routes.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readBodyTextWithin, type ApiRouter, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { rawSqlOf } from "../db/db.ts";
import { nowMs } from "../clock.ts";
import {
  RESTORE_FILE_MAX_BYTES,
  RestoreRefused,
  describeRestoreFile,
  parseRestoreFile,
  restoreTarget,
} from "../application/manage/restoreTransfer.js";
import { assertRestoreTypes, manageColumnTypes } from "../application/manage/restoreTypes.js";
import { restoreManageProject } from "../application/manage/restoreWrite.js";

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

/** الملف مفحوصاً كله (الشكل والهضم والبنية والأنواع) — الفحص نفسه في المسارين. */
async function checkedFile(
  ctx: RouteContext,
  text: string,
): Promise<Parameters<typeof assertRestoreTypes>[0]> {
  const file = await parseRestoreFile(text);
  assertRestoreTypes(file, await manageColumnTypes(rawSqlOf(ctx.env)));
  return file;
}

export async function previewProjectRestore(
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  try {
    const file = await checkedFile(ctx, await restoreFileText(ctx.request));
    const target = await restoreTarget(rawSqlOf(ctx.env), auth.identityId);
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

export async function restoreProject(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  try {
    const file = await checkedFile(ctx, await restoreFileText(ctx.request));
    const result = await restoreManageProject(
      rawSqlOf(ctx.env),
      file,
      await manageColumnTypes(rawSqlOf(ctx.env)),
      {
        ownerAccountId: auth.identityId,
      },
    );
    return jsonResponse({ ok: true, ...result, restoredAt: nowMs() });
  } catch (error) {
    restoreHttpError(error);
  }
}

export function registerProjectRestoreRoutes(router: ApiRouter): void {
  router.post("api/account/mange/restore/preview", authedRoute(previewProjectRestore));
  const restoreCommand = command("project-restore", authedRoute(restoreProject), {
    requireIdempotencyKey: true,
    maxBodyBytes: RESTORE_FILE_MAX_BYTES,
  });
  // الملف الأكبر من الحد يرفضه غلاف التكرار قبل معالج المسار (يقرأ الجسم
  // للهضم)؛ فيُترجم سببه هنا إلى سبب الاسترجاع نفسه في المسارين.
  router.post("api/account/mange/restore", async ctx => {
    try {
      return await restoreCommand(ctx);
    } catch (error) {
      restoreHttpError(error);
    }
  });
}
