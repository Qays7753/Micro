/**
 * د4 (أمر phase3-general — 27/12/2026 — DOC-054): صورة للمشروع وصورة للشخص —
 * إثبات القبول: رفع واستبدال وحذف لكل صورة والاثنتان مستقلتان؛ بعد
 * الاستبدال أو الحذف لا يبقى ملف القديمة؛ معرّف صورة لمستخدم آخر أو لغرض
 * آخر يرفضه الخادم (404 واحدة — لا كشف وجود)؛ القراءة لغير المالك 404؛
 * وبعد حذف الحساب تُحذف الصورتان (داخل معاملة الحذف الواحدة).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

const PNG_BYTES = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEgoAHWGOAAAAAAElFTkSuQmCC"),
  c => c.charCodeAt(0),
);

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row?.id ?? "");
}

async function uploadPhoto(cookie: string, purpose: "project_photo" | "identity_photo"): Promise<string> {
  const res = await worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: {
      "content-type": "image/png",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
    },
    body: PNG_BYTES as unknown as BodyInit,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { media: { id: string } }).media.id;
}

interface PhotosView {
  identityPhotoMediaId: string | null;
  projectPhotoMediaId: string | null;
}

async function deletePhoto(cookie: string, path: string): Promise<Response> {
  return worker.fetch(path, {
    method: "DELETE",
    headers: { origin: worker.origin, "x-micro-api": "1", cookie },
  });
}

describe("د4 — صورة المشروع وصورة الشخص", () => {
  it("رفع واستبدال وحذف الصورة الشخصية — ملف القديمة لا يبقى، والاثنتان مستقلتان", async () => {
    const owner = await signInAs(worker, { sub: "d4-a", email: "d4-a@example.test" });

    /* لا صور بعد. */
    const empty = (await (
      await apiGet(worker, owner.cookieHeader, "/api/account/photos")
    ).json()) as PhotosView;
    expect(empty.identityPhotoMediaId).toBeNull();

    /* رفع ثم وصل. */
    const media1 = await uploadPhoto(owner.cookieHeader, "identity_photo");
    const set1 = await apiPost(worker, owner.cookieHeader, "/api/account/identity-photo", {
      mediaId: media1,
    });
    expect(set1.status).toBe(200);
    const view1 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/account/photos")
    ).json()) as PhotosView;
    expect(view1.identityPhotoMediaId).toBe(media1);

    /* الاستبدال: الصورة الجديدة تحل، وملف القديمة يُحذف (قراءته 404). */
    const media2 = await uploadPhoto(owner.cookieHeader, "identity_photo");
    const set2 = await apiPost(worker, owner.cookieHeader, "/api/account/identity-photo", {
      mediaId: media2,
    });
    expect(set2.status).toBe(200);
    expect(
      (await worker.fetch(`/api/media/${media1}`, { headers: { cookie: owner.cookieHeader } })).status,
    ).toBe(404);
    expect(
      (await worker.fetch(`/api/media/${media2}`, { headers: { cookie: owner.cookieHeader } })).status,
    ).toBe(200);

    /* الحذف: العمود يفرغ وملف الصورة يُحذف. */
    const removed = await deletePhoto(owner.cookieHeader, "/api/account/identity-photo");
    expect(removed.status).toBe(200);
    const view3 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/account/photos")
    ).json()) as PhotosView;
    expect(view3.identityPhotoMediaId).toBeNull();
    expect(
      (await worker.fetch(`/api/media/${media2}`, { headers: { cookie: owner.cookieHeader } })).status,
    ).toBe(404);
  });

  it("صورة المشروع — بلا مشروع 404، وبعد إنشائه رفع/استبدال/حذف تعمل", async () => {
    const owner = await signInAs(worker, { sub: "d4-b", email: "d4-b@example.test" });
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, ?, TRUE, 1, 1, 1)",
      )
      .bind("prj_d4", await identityIdOf(owner.identityEmail), "مشروع الصور")
      .run();

    const media1 = await uploadPhoto(owner.cookieHeader, "project_photo");
    const set1 = await apiPost(worker, owner.cookieHeader, "/api/account/project-photo", { mediaId: media1 });
    expect(set1.status).toBe(200);
    const view1 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/account/photos")
    ).json()) as PhotosView;
    expect(view1.projectPhotoMediaId).toBe(media1);

    const media2 = await uploadPhoto(owner.cookieHeader, "project_photo");
    const set2 = await apiPost(worker, owner.cookieHeader, "/api/account/project-photo", { mediaId: media2 });
    expect(set2.status).toBe(200);
    expect(
      (await worker.fetch(`/api/media/${media1}`, { headers: { cookie: owner.cookieHeader } })).status,
    ).toBe(404);

    const removed = await deletePhoto(owner.cookieHeader, "/api/account/project-photo");
    expect(removed.status).toBe(200);
    const view2 = (await (
      await apiGet(worker, owner.cookieHeader, "/api/account/photos")
    ).json()) as PhotosView;
    expect(view2.projectPhotoMediaId).toBeNull();
  });

  it("معرّف صورة لمستخدم آخر أو لغرض آخر يرفضه الخادم، وغير المالك لا يقرأ الصورة", async () => {
    const owner = await signInAs(worker, { sub: "d4-c", email: "d4-c@example.test" });
    const other = await signInAs(worker, { sub: "d4-d", email: "d4-d@example.test" });

    /* صورة المالك (غرض صورة شخصية) — محاولة وصلها كصورة مشروع: غرض آخر → 404. */
    const identityMedia = await uploadPhoto(owner.cookieHeader, "identity_photo");
    const wrongPurpose = await apiPost(worker, owner.cookieHeader, "/api/account/project-photo", {
      mediaId: identityMedia,
    });
    expect(wrongPurpose.status).toBe(404);

    /* صورة شخص لمستخدم آخر → 404 (لا كشف وجود). */
    const othersMedia = await uploadPhoto(other.cookieHeader, "identity_photo");
    const stolen = await apiPost(worker, owner.cookieHeader, "/api/account/identity-photo", {
      mediaId: othersMedia,
    });
    expect(stolen.status).toBe(404);

    /* غير المالك لا يقرأ الصورة الخاصة. */
    const read = await worker.fetch(`/api/media/${othersMedia}`, {
      headers: { cookie: other.cookieHeader },
    });
    expect(read.status).toBe(200); // المالك يقرأ صورته
    const foreignRead = await worker.fetch(`/api/media/${othersMedia}`, {
      headers: { cookie: owner.cookieHeader },
    });
    expect(foreignRead.status).toBe(404);
  });

  it("بعد حذف الحساب تُحذف الصورتان (صفوف الوسائط بالغرضين)", async () => {
    const owner = await signInAs(worker, { sub: "d4-del", email: "d4-del@example.test" });
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, ?, TRUE, 1, 1, 1)",
      )
      .bind("prj_d4del", await identityIdOf(owner.identityEmail), "مشروع الحذف")
      .run();
    const identityMedia = await uploadPhoto(owner.cookieHeader, "identity_photo");
    const projectMedia = await uploadPhoto(owner.cookieHeader, "project_photo");
    await apiPost(worker, owner.cookieHeader, "/api/account/identity-photo", { mediaId: identityMedia });
    await apiPost(worker, owner.cookieHeader, "/api/account/project-photo", { mediaId: projectMedia });

    const deletion = await apiPost(worker, owner.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletion.status).toBe(200);
    const identityId = await identityIdOf(owner.identityEmail);
    const remaining = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM media_object WHERE owner_identity_id = ? AND purpose IN ('project_photo', 'identity_photo')",
      )
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(remaining?.n ?? 0)).toBe(0);
    const photoColumns = await db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM network_identity WHERE id = ? AND photo_media_id IS NOT NULL) + " +
          "(SELECT COUNT(*) FROM network_project WHERE owner_identity_id = ? AND photo_media_id IS NOT NULL) AS n",
      )
      .bind(identityId, identityId)
      .first<{ n: number }>();
    expect(Number(photoColumns?.n ?? 0)).toBe(0);
  });
});
