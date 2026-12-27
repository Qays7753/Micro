/**
 * د4 (أمر phase3-general — 27/12/2026): خدمة صورتي الحساب — المشروع والشخص.
 * الرفع بنظام الوسائط القائم (تصغير الصورة على الجهاز أولاً
 * resizeImageForUpload) بالغرض الصحيح ثم الوصل/الإزالة هنا. الاستبدال
 * والحذف يحذفان ملف القديمة خادمياً؛ والفشل يُبقي القديمة.
 */
import { apiFetch, apiUpload } from "./apiClient";

export interface AccountPhotos {
  identityPhotoMediaId: string | null;
  projectPhotoMediaId: string | null;
}

export async function fetchAccountPhotos(): Promise<AccountPhotos> {
  return apiFetch<AccountPhotos>("/api/account/photos");
}

/** رفع الصورة بالغرض الصحيح (المتصل يمرر الصورة المصغّرة). */
async function uploadPhoto(purpose: "project_photo" | "identity_photo", file: Blob): Promise<string> {
  const body = await apiUpload<{ media: { id: string } }>(`/api/media?purpose=${purpose}`, file, {
    idempotencyKey: `photo-${purpose}-${Math.random().toString(36).slice(2)}`,
  });
  return body.media.id;
}

/** تعيين/استبدال الصورة — يعيد معرّفها الجديد. */
export async function setAccountPhoto(kind: "project" | "identity", file: Blob): Promise<string> {
  const purpose = kind === "project" ? "project_photo" : "identity_photo";
  const mediaId = await uploadPhoto(purpose, file);
  const path = kind === "project" ? "/api/account/project-photo" : "/api/account/identity-photo";
  const body = await apiFetch<{ ok: boolean } & Partial<AccountPhotos>>(path, {
    method: "POST",
    body: JSON.stringify({ mediaId }),
  });
  void body;
  return mediaId;
}

/** إزالة الصورة (يحذف الخادم ملف القديمة). */
export async function removeAccountPhoto(kind: "project" | "identity"): Promise<void> {
  const path = kind === "project" ? "/api/account/project-photo" : "/api/account/identity-photo";
  await apiFetch(path, { method: "DELETE" });
}
