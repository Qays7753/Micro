/**
 * مراجعة الكود على PR #479 (27/12/2026 — الخطأ 2): حذف الحساب كان يمسح
 * صفوف media_object لصورتي المشروع والشخص ويترك كائنات R2 نفسها —
 * والمنظف (mediaSweep) يبدأ من صفوف media_object الباقية فلا يجد
 * الملفات أبداً. الإثبات: بعد حذف الحساب تختفي كائنات R2 للغرضين من
 * الجرافة نفسها (عبر مقبض Miniflare R2 المباشر)، والصفوف كما كانت تُمسح.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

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

/* مقبض الجرافة من Miniflare — نوعها المُعاد مُعَمَّم بتعويضات مخصوصة
 * فتُستخرج الواجهة الضيقة التي يحتاجها الاختبار حصراً. */
interface R2HeadBucket {
  head(key: string): Promise<unknown | null>;
}

async function photoBucket(): Promise<R2HeadBucket> {
  return (await worker.mf.getR2Bucket("MEDIA")) as unknown as R2HeadBucket;
}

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

describe("مراجعة PR #479 — الخطأ 2: ملفات R2 للصورتين تُحذف مع الحساب", () => {
  it("بعد حذف الحساب لا يبقى ملف R2 لصورتي المشروع والشخص (لا يتيمة أبدًا)", async () => {
    const owner = await signInAs(worker, { sub: "r479-r2", email: "r479-r2@example.test" });
    const identityId = await identityIdOf(owner.identityEmail);
    const db = await rawDb(worker);
    /* مشروع نشط واحد حتى يقبل وصل صورة المشروع. */
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, ?, TRUE, 1, 1, 1)",
      )
      .bind("prj_r479r2", identityId, "مشروع صور المراجعة")
      .run();

    const identityMedia = await uploadPhoto(owner.cookieHeader, "identity_photo");
    const projectMedia = await uploadPhoto(owner.cookieHeader, "project_photo");
    await apiPost(worker, owner.cookieHeader, "/api/account/identity-photo", { mediaId: identityMedia });
    await apiPost(worker, owner.cookieHeader, "/api/account/project-photo", { mediaId: projectMedia });

    /* مفاتيح R2 قبل الحذف — والكائنان موجودان فعلاً في الجرافة. */
    const keys = await db
      .prepare(
        "SELECT r2_key FROM media_object WHERE owner_identity_id = ? AND purpose IN ('project_photo', 'identity_photo')",
      )
      .bind(identityId)
      .all<{ r2_key: string }>();
    expect(keys.results).toHaveLength(2);
    const bucket = await photoBucket();
    for (const row of keys.results) {
      expect(await bucket.head(String(row.r2_key))).not.toBeNull();
    }

    const deletion = await apiPost(worker, owner.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletion.status).toBe(200);

    /* الصفوف كما كانت تُمسح داخل المعاملة (د4 كما هو). */
    const remaining = await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM media_object WHERE owner_identity_id = ? AND purpose IN ('project_photo', 'identity_photo')",
      )
      .bind(identityId)
      .first<{ n: number }>();
    expect(Number(remaining?.n ?? 0)).toBe(0);

    /* والإصلاح: الكائنان نفساهما اختفيا من R2 — المنظف لا يبدأ من الصفوف المحذوفة. */
    for (const row of keys.results) {
      expect(await bucket.head(String(row.r2_key))).toBeNull();
    }
  });
});
