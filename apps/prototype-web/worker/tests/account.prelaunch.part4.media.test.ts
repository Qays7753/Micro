/**
 * أمر ما قبل الإطلاق — الجزء 4.4 (SYS-78): وسائط الحساب المحذوف. ما
 * يُختبر بالمسارات نفسها:
 *  - **المهمة المجدولة**: بعد 30 يومًا من deleted_at تُمسح وسائط الحساب
 *    **غير المشتركة** (صفًّا وبايتات R2)؛ والوسيط المرجَع من سجل مشترك باقٍ
 *    (مرفق إعلان — ولو كان الإعلان محذوفًا، أو وثيقة توثيق مورد) يبقى،
 *    والحذف الحديث (داخل الثلاثين) يبقى، ووسائط الهوية الحية لا تُمس.
 *  - **رد الحذف يحسب فعليًا**: mediaReferencedBySharedRecords يصير true فقط
 *    عند وجود وسيط مرجَع من سجل مشترك، وfalse عند عدمه (كان ثابت true).
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

const TOKEN = "unit-test-scheduled-token-not-a-real-secret";
const SCHEDULED_PATH = "/api/internal/delivery-v2/scheduled/run";
const DAY = 24 * 60 * 60 * 1000;

let worker: WorkerInstance;

async function uploadPng(cookie: string, purpose: string): Promise<string> {
  const response = await worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: {
      "content-type": "image/png",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
    },
    body: pngBytes([1, 2, 3, 4]),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row === null) throw new Error(`identity ${email} missing`);
  return row.id;
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: TOKEN } });
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 4.4 — وسائط الحساب المحذوف (SYS-78)", () => {
  it("بعد 30 يومًا من deleted_at: اليتيم يُمسح والمرجع المشترك والحديث والحي يبقون", async () => {
    const gone = await signInAs(worker, { sub: "pl4-media-gone", email: "pl4-media-gone@example.test" });
    const recent = await signInAs(worker, {
      sub: "pl4-media-recent",
      email: "pl4-media-recent@example.test",
    });
    const live = await signInAs(worker, { sub: "pl4-media-live", email: "pl4-media-live@example.test" });
    const db = await rawDb(worker);
    const goneId = await identityIdOf("pl4-media-gone@example.test");

    /* وسائط الهوية المحذوفة: يتيمة (بلا أي مرجع) ومرجَعة (وثيقة توثيق مورد —
     * mk_vendor.verified_media_id سجل مشترك باقٍ بعد حذف الحساب؛ لا يمسها
     * مسح إعلانات 2.2 أصلًا فتصلح شاهدًا لعزل مهمة 4.4 وحدها). */
    const orphanMedia = await uploadPng(gone.cookieHeader, "driver_photo");
    const attachedMedia = await uploadPng(gone.cookieHeader, "market_vendor_document");
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, verified_doc_type, verified_media_id, trust_level, created_at, updated_at) VALUES ('vnd_pl4_m', ?, 'مورد وسائط 4.4', 'shop', 't1', 'pending', 'commercial_registry', ?, 'new', 1, 1)",
      )
      .bind(goneId, attachedMedia)
      .run();

    /* حذف الهوية (بذر مباشر لشاهد القبر — مسار الحذف مغطى في 4.1): قديم
     * (31 يومًا) وحديث (10 أيام). */
    await db
      .prepare("UPDATE network_identity SET deleted_at = now() - interval '31 days' WHERE id = ?")
      .bind(goneId)
      .run();
    const recentMedia = await uploadPng(recent.cookieHeader, "driver_photo");
    const recentId = await identityIdOf("pl4-media-recent@example.test");
    await db
      .prepare("UPDATE network_identity SET deleted_at = now() - interval '10 days' WHERE id = ?")
      .bind(recentId)
      .run();

    /* وسيط هوية حية — لا يمس أبدًا. */
    const liveMedia = await uploadPng(live.cookieHeader, "driver_photo");

    /* مدير للقراءة: جلسة الهوية المحذوفة ميتة (4.1) فلا تصلح للتحقق من
     * بقاء وسيطها — المدير يقرأ أي وسيط (مسار المراجعة). */
    const admin = await signInAs(worker, { sub: "pl4-media-admin", email: "pl4-media-admin@example.test" });
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
          "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
      )
      .bind("pl4-media-admin@example.test")
      .run();

    /* شغّل المهمة عبر باب الجدولة الداخلي نفسه. */
    const run = await worker.fetch(SCHEDULED_PATH, {
      method: "POST",
      headers: { "x-micro-api": "1", "x-scheduled-token": TOKEN },
    });
    expect(run.status).toBe(200);
    const runBody = (await run.json()) as {
      ok: boolean;
      accountMediaSweep: { candidates: number; deleted: number };
    };
    expect(runBody.ok).toBe(true);
    expect(runBody.accountMediaSweep.deleted).toBeGreaterThanOrEqual(1);

    /* اليتيم وحده مسح (الصف غادر القاعدة — البايتات معه)؛ الثلاثة الباقون
     * أحياء: المرجع المشترك يقرؤه المدير (200)، والحديث والحي صفاهما باقٍ. */
    const orphanRow = await db
      .prepare("SELECT COUNT(*) AS n FROM media_object WHERE id = ?")
      .bind(orphanMedia)
      .first<{ n: number }>();
    expect(Number(orphanRow!.n)).toBe(0);
    const attachedRead = await apiGet(worker, admin.cookieHeader, `/api/media/${attachedMedia}`);
    expect(attachedRead.status).toBe(200);
    for (const mediaId of [recentMedia, liveMedia]) {
      const row = await db
        .prepare("SELECT COUNT(*) AS n FROM media_object WHERE id = ?")
        .bind(mediaId)
        .first<{ n: number }>();
      expect(Number(row!.n)).toBe(1);
    }
    const liveRead = await apiGet(worker, live.cookieHeader, `/api/media/${liveMedia}`);
    expect(liveRead.status).toBe(200);
  });

  it("رد حذف الحساب يحسب mediaReferencedBySharedRecords فعليًا لا ثابتًا", async () => {
    /* مستخدمان: أحدهما له وسيط مرجَع من سجل مشترك، والآخر وسيط حر بلا
     * مرجع — الأول true والثاني false. */
    const withShared = await signInAs(worker, { sub: "pl4-shared", email: "pl4-shared@example.test" });
    const bare = await signInAs(worker, { sub: "pl4-bare", email: "pl4-bare@example.test" });
    const db = await rawDb(worker);
    const sharedId = await identityIdOf("pl4-shared@example.test");

    const sharedMedia = await uploadPng(withShared.cookieHeader, "market_vendor_document");
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, verified_doc_type, verified_media_id, trust_level, created_at, updated_at) VALUES ('vnd_pl4_sh', ?, 'مورد بوثيقة 4.4', 'shop', 't1', 'pending', 'commercial_registry', ?, 'new', 1, 1)",
      )
      .bind(sharedId, sharedMedia)
      .run();
    await uploadPng(bare.cookieHeader, "driver_photo");

    const deletedShared = await apiPost(worker, withShared.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletedShared.status).toBe(200);
    const sharedBody = (await deletedShared.json()) as {
      retained: { mediaReferencedBySharedRecords: boolean };
    };
    expect(sharedBody.retained.mediaReferencedBySharedRecords).toBe(true);

    const deletedBare = await apiPost(worker, bare.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletedBare.status).toBe(200);
    const bareBody = (await deletedBare.json()) as { retained: { mediaReferencedBySharedRecords: boolean } };
    expect(bareBody.retained.mediaReferencedBySharedRecords).toBe(false);
  });
});
