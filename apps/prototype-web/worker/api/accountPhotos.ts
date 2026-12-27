/**
 * د4 (أمر phase3-general — 27/12/2026 — DOC-054): صورة للمشروع وصورة منفصلة
 * للشخص — كلاهما اختياري (رفع/استبدال وحذف) بنظام رفع الصور القائم وسياسة
 * الصور نفسها (POST /api/media?purpose=project_photo|identity_photo ثم الوصل
 * هنا). الاستبدال والحذف يحذفان ملف القديمة (الصف والكائن)؛ الملكية والغرض
 * يُفحصان بنمط requireOwnedMedia نفسه — معرّف مستخدم آخر أو غرض آخر يُرفض
 * 404 (لا كشف وجود). الفشل يُبقي الصورة القديمة (الوصل أول مستقل عن الحذف).
 * حذف الحساب يحذف الصورتين (داخل معاملة الحذف الواحدة).
 */
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { Db } from "../db/db.ts";
import { deleteMedia, findMedia, type MediaObjectRow } from "../media.ts";
import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";

/** فحص الملكية والغرض — نمط requireOwnedMedia (driverValidation) نفسه. */
async function requireOwnedAccountPhoto(
  db: Db,
  identityId: string,
  mediaId: unknown,
  purpose: "project_photo" | "identity_photo",
): Promise<string> {
  const id = typeof mediaId === "string" && mediaId.length > 0 ? mediaId : null;
  if (!id) throw new HttpError(400, "bad_request", { field: "mediaId", rule: "required" });
  const media = await db
    .prepare("SELECT id, owner_identity_id, purpose FROM media_object WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!media || String(media.owner_identity_id) !== identityId || String(media.purpose) !== purpose) {
    throw new HttpError(404, "not_found", { field: "mediaId" });
  }
  return id;
}

/** المشروع النشط للمتصل (M-06: المشروع الواحد) أو null. */
async function ownActiveProjectId(db: Db, identityId: string): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT id FROM network_project WHERE owner_identity_id = ? AND deleted_at IS NULL ORDER BY ordinal ASC LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  return row === null ? null : String(row.id);
}

/** حذف ملف الصورة القديمة بعد فك مرجعها (الصف والكائن معاً) — بلا فشل ظاهر
 * إن غابت (منظف الوسائط يلتقط أي يتيم لاحقاً). */
async function deleteOldPhoto(ctx: RouteContext, oldMediaId: string | null): Promise<void> {
  if (oldMediaId === null) return;
  const media = await findMedia(ctx.env.DB, oldMediaId);
  if (media === null) return;
  try {
    await deleteMedia(ctx.env, ctx.env.DB, media);
  } catch {
    /* ملف يتيم أو كائن R2 غائب — المرجع فُك والصف تُحذف لاحقاً بالتنظيف. */
  }
}

/** GET /api/account/photos — معرّفا صورتي الشخص والمشروع (null = لا صورة). */
export async function getAccountPhotos(db: Db, auth: AuthenticatedContext): Promise<Response> {
  const identityRow = await db
    .prepare("SELECT photo_media_id FROM network_identity WHERE id = ?")
    .bind(auth.identityId)
    .first<Record<string, unknown>>();
  const projectId = await ownActiveProjectId(db, auth.identityId);
  const projectRow = projectId
    ? await db
        .prepare("SELECT photo_media_id FROM network_project WHERE id = ?")
        .bind(projectId)
        .first<Record<string, unknown>>()
    : null;
  return jsonResponse({
    identityPhotoMediaId:
      identityRow !== null && identityRow.photo_media_id != null ? String(identityRow.photo_media_id) : null,
    projectPhotoMediaId:
      projectRow !== null && projectRow.photo_media_id != null ? String(projectRow.photo_media_id) : null,
  });
}

/** POST /api/account/identity-photo {mediaId} — الصورة الشخصية (استبدال). */
export async function setIdentityPhoto(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { mediaId?: unknown };
  const mediaId = await requireOwnedAccountPhoto(ctx.env.DB, auth.identityId, body.mediaId, "identity_photo");
  const current = await ctx.env.DB.prepare("SELECT photo_media_id FROM network_identity WHERE id = ?")
    .bind(auth.identityId)
    .first<Record<string, unknown>>();
  const oldMediaId =
    current !== null && current.photo_media_id != null ? String(current.photo_media_id) : null;
  await ctx.env.DB.prepare("UPDATE network_identity SET photo_media_id = ? WHERE id = ?")
    .bind(mediaId, auth.identityId)
    .run();
  await deleteOldPhoto(ctx, oldMediaId !== mediaId ? oldMediaId : null);
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "account_photo_set",
      objectType: "network_identity",
      objectId: auth.identityId,
      result: "success",
      meta: { kind: "identity_photo" },
    },
    nowMs(),
  );
  return jsonResponse({ ok: true, identityPhotoMediaId: mediaId });
}

/** DELETE /api/account/identity-photo — إزالة الصورة الشخصية. */
export async function removeIdentityPhoto(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const current = await ctx.env.DB.prepare("SELECT photo_media_id FROM network_identity WHERE id = ?")
    .bind(auth.identityId)
    .first<Record<string, unknown>>();
  const oldMediaId =
    current !== null && current.photo_media_id != null ? String(current.photo_media_id) : null;
  await ctx.env.DB.prepare("UPDATE network_identity SET photo_media_id = NULL WHERE id = ?")
    .bind(auth.identityId)
    .run();
  await deleteOldPhoto(ctx, oldMediaId);
  if (oldMediaId !== null) {
    await audit(
      ctx.env.DB,
      {
        actorIdentityId: auth.identityId,
        action: "account_photo_removed",
        objectType: "network_identity",
        objectId: auth.identityId,
        result: "success",
        meta: { kind: "identity_photo" },
      },
      nowMs(),
    );
  }
  return jsonResponse({ ok: true, identityPhotoMediaId: null });
}

/** POST /api/account/project-photo {mediaId} — صورة المشروع (استبدال). */
export async function setProjectPhoto(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { mediaId?: unknown };
  const projectId = await ownActiveProjectId(ctx.env.DB, auth.identityId);
  if (projectId === null) {
    throw new HttpError(404, "not_found", { field: "project" });
  }
  const mediaId = await requireOwnedAccountPhoto(ctx.env.DB, auth.identityId, body.mediaId, "project_photo");
  const current = await ctx.env.DB.prepare("SELECT photo_media_id FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  const oldMediaId =
    current !== null && current.photo_media_id != null ? String(current.photo_media_id) : null;
  const now = nowMs();
  await ctx.env.DB.prepare("UPDATE network_project SET photo_media_id = ?, updated_at = ? WHERE id = ?")
    .bind(mediaId, now, projectId)
    .run();
  await deleteOldPhoto(ctx, oldMediaId !== mediaId ? oldMediaId : null);
  await audit(
    ctx.env.DB,
    {
      actorIdentityId: auth.identityId,
      action: "account_photo_set",
      objectType: "network_project",
      objectId: projectId,
      result: "success",
      meta: { kind: "project_photo" },
    },
    now,
  );
  return jsonResponse({ ok: true, projectPhotoMediaId: mediaId });
}

/** DELETE /api/account/project-photo — إزالة صورة المشروع. */
export async function removeProjectPhoto(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const projectId = await ownActiveProjectId(ctx.env.DB, auth.identityId);
  if (projectId === null) {
    throw new HttpError(404, "not_found", { field: "project" });
  }
  const current = await ctx.env.DB.prepare("SELECT photo_media_id FROM network_project WHERE id = ?")
    .bind(projectId)
    .first<Record<string, unknown>>();
  const oldMediaId =
    current !== null && current.photo_media_id != null ? String(current.photo_media_id) : null;
  const now = nowMs();
  await ctx.env.DB.prepare("UPDATE network_project SET photo_media_id = NULL, updated_at = ? WHERE id = ?")
    .bind(now, projectId)
    .run();
  await deleteOldPhoto(ctx, oldMediaId);
  if (oldMediaId !== null) {
    await audit(
      ctx.env.DB,
      {
        actorIdentityId: auth.identityId,
        action: "account_photo_removed",
        objectType: "network_project",
        objectId: projectId,
        result: "success",
        meta: { kind: "project_photo" },
      },
      now,
    );
  }
  return jsonResponse({ ok: true, projectPhotoMediaId: null });
}
