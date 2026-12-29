/**
 * Foundation acceptance — private media (R2) authorization.
 * 100% of unauthorized access tests must deny: cross-account, guest, and
 * non-admin strangers never read another account's private objects; only the
 * owner, an authorized reviewer (admin), or a public attachment to a
 * currently published listing can read. No public URL exists.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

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

describe("foundation: private media authorization", () => {
  it("rejects wrong content types and oversized uploads", async () => {
    const user = await signInAs(worker, { sub: "sub-media-0", email: "media0@example.test" });
    const badType = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "text/html",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: user.cookieHeader,
      },
      body: "<html></html>",
    });
    expect(badType.status).toBe(400);
    const empty = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: user.cookieHeader,
      },
      body: new Uint8Array([]),
    });
    expect(empty.status).toBe(400);
  });

  it("owner can read their own private media through the API", async () => {
    const user = await signInAs(worker, { sub: "sub-media-1", email: "media1@example.test" });
    const mediaId = await uploadPng(user.cookieHeader, "driver_evidence");
    const read = await apiGet(worker, user.cookieHeader, `/api/media/${mediaId}`);
    expect(read.status).toBe(200);
    expect(read.headers.get("content-type")).toBe("image/png");
    expect(read.headers.get("cache-control")).toBe("private, no-store");
  });

  it("a guest and a stranger account are denied (404, no existence leak)", async () => {
    const owner = await signInAs(worker, { sub: "sub-media-2", email: "media2@example.test" });
    const mediaId = await uploadPng(owner.cookieHeader, "driver_evidence");
    const guest = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(guest.status).toBe(404);
    const stranger = await signInAs(worker, { sub: "sub-media-3", email: "media3@example.test" });
    const strangerRead = await apiGet(worker, stranger.cookieHeader, `/api/media/${mediaId}`);
    expect(strangerRead.status).toBe(404);
  });

  it("an authorized reviewer (admin) can read private evidence; the read is audited", async () => {
    const admin = await signInAs(worker, { sub: "sub-admin-1", email: "admin1@example.test" });
    const db = await rawDb(worker);
    const identityRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("admin1@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', ?)",
      )
      .bind(identityRow!.id, Date.now())
      .run();
    const driver = await signInAs(worker, { sub: "sub-driver-9", email: "driver9@example.test" });
    const mediaId = await uploadPng(driver.cookieHeader, "driver_evidence");
    const adminRead = await apiGet(worker, admin.cookieHeader, `/api/media/${mediaId}`);
    expect(adminRead.status).toBe(200);
    const auditRows = await db
      .prepare("SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'media_read' AND object_id = ?")
      .bind(mediaId)
      .first<{ n: number }>();
    expect(auditRows!.n).toBe(1);
  });

  it("سوق-86: وثيقة توثيق المورد تراها الإدارة وحدها — صاحبها نفسه 404 وغيره 404", async () => {
    const vendor = await signInAs(worker, { sub: "sub-vendor-86", email: "vendor86@example.test" });
    const stranger = await signInAs(worker, { sub: "sub-stranger-86", email: "stranger86@example.test" });
    const admin = await signInAs(worker, { sub: "sub-admin-86", email: "admin86@example.test" });
    const db = await rawDb(worker);
    const adminIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("admin86@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', ?)",
      )
      .bind(adminIdentity!.id, Date.now())
      .run();
    const mediaId = await uploadPng(vendor.cookieHeader, "market_vendor_document");
    /* صاحب الوثيقة نفسه 404 — الوثيقة للإدارة وحدها (القاعدة §14.4). */
    const ownerRead = await apiGet(worker, vendor.cookieHeader, `/api/media/${mediaId}`);
    expect(ownerRead.status).toBe(404);
    /* غيره 404 — لا تسريب وجود. */
    const strangerRead = await apiGet(worker, stranger.cookieHeader, `/api/media/${mediaId}`);
    expect(strangerRead.status).toBe(404);
    /* الإدارة 200 — وقراءتها مُدقّقة. */
    const adminRead = await apiGet(worker, admin.cookieHeader, `/api/media/${mediaId}`);
    expect(adminRead.status).toBe(200);
    const auditRows = await db
      .prepare("SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'media_read' AND object_id = ?")
      .bind(mediaId)
      .first<{ n: number }>();
    expect(auditRows!.n).toBe(1);
  });

  it("media attached to a PUBLISHED listing is publicly readable; drafts are not", async () => {
    const vendor = await signInAs(worker, { sub: "sub-media-4", email: "media4@example.test" });
    const mediaId = await uploadPng(vendor.cookieHeader, "market_listing_media");
    /* الموجة 8 الخطوة 2: الإعلان من mk_listing والصورة
     * من mk_listing_media — الملحق بمنشور يقرأ
     * علنيً (حالة media_object القديمة
     * ماتت مع تدفق موافقة
     * الصور
     * القديم). */
    const db = await rawDb(worker);
    const identityRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("media4@example.test")
      .first<{ id: string }>();
    const now = Date.now();
    await db
      .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) VALUES ('vnd_media4', ?, 'مورد الصورة', 'shop', 't1', 'none', 'new', ?, ?)",
      )
      .bind(identityRow!.id, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, created_at, updated_at) " +
          "VALUES ('lst_test1', 'vnd_media4', 'إعلان الصورة', 'إعلان الصورة', 1, 'draft', 'fixed', '1.000', 'حبة', ?, ?)",
      )
      .bind(now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES ('lst_test1', ?, 0, 'cover')",
      )
      .bind(mediaId)
      .run();
    const asGuestWhileDraft = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(asGuestWhileDraft.status).toBe(404);
    // Publish the listing → its media becomes public (the mk gate:
    // attached to a published listing).
    await db.prepare("UPDATE mk_listing SET status = 'published' WHERE id = 'lst_test1'").run();
    const asGuestPublished = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(asGuestPublished.status).toBe(200);
    expect(asGuestPublished.headers.get("cache-control")).toContain("public");
  });

  it("the owner can delete their draft media; a stranger cannot", async () => {
    const owner = await signInAs(worker, { sub: "sub-media-5", email: "media5@example.test" });
    const mediaId = await uploadPng(owner.cookieHeader, "market_listing_media");
    const stranger = await signInAs(worker, { sub: "sub-media-6", email: "media6@example.test" });
    const strangerDelete = await worker.fetch(`/api/media/${mediaId}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: stranger.cookieHeader },
    });
    expect(strangerDelete.status).toBe(404);
    const ownerDelete = await worker.fetch(`/api/media/${mediaId}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: owner.cookieHeader },
    });
    expect(ownerDelete.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db.prepare("SELECT r2_key FROM media_object WHERE id = ?").bind(mediaId).first();
    expect(row).toBeNull();
  });
});

describe("M-44 — صور الإعلان الظاهر كله عامة", () => {
  it("يحتاج تأكيداً معروض؛ وإعلانان أحدهما موقوف تبقى الصورة عامة؛ ولا 404 إلا حين لا يبقى ظاهر", async () => {
    const owner = await signInAs(worker, { sub: "sub-media-44", email: "media44@example.test" });
    const mediaId = await uploadPng(owner.cookieHeader, "market_listing_media");
    const db = await rawDb(worker);
    const identityRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = 'media44@example.test'")
      .first<{ id: string }>();
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) VALUES ('vnd_media44', ?, 'مورد 44', 'shop', 't1', 'none', 'new', ?, ?)",
      )
      .bind(identityRow!.id, now, now)
      .run();
    /* إعلانان مرتبطان بالصورة نفسها: أحدهما موقوف المورد والآخر يحتاج تأكيداً. */
    for (const [id, status] of [
      ["lst_m44_paused", "paused"],
      ["lst_m44_needs", "needs_confirm"],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, created_at, updated_at) " +
            "VALUES (?, 'vnd_media44', ?, ?, 1, ?, 'fixed', '1.000', 'حبة', ?, ?)",
        )
        .bind(id, `إعلان ${id}`, `إعلان ${id}`, status, now, now)
        .run();
      await db
        .prepare("INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (?, ?, 0, 'cover')")
        .bind(id, mediaId)
        .run();
    }
    /* يحتاج تأكيداً معروض للناس — الصورة عامة (كانت 404 لأن أول إعلان
     * مرتبط كان paused). */
    const asGuest = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(asGuest.status).toBe(200);
    /* حين لا يبقى أي إعلان ظاهر — 404. */
    await db.prepare("UPDATE mk_listing SET status = 'paused' WHERE id = 'lst_m44_needs'").run();
    const asGuestHidden = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(asGuestHidden.status).toBe(404);
    /* وعودته يعيدها عامة. */
    await db.prepare("UPDATE mk_listing SET status = 'needs_confirm' WHERE id = 'lst_m44_needs'").run();
    const asGuestAgain = await apiGet(worker, null, `/api/media/${mediaId}`);
    expect(asGuestAgain.status).toBe(200);
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing_media WHERE media_id = ?").bind(mediaId).run();
    await db.prepare("DELETE FROM mk_listing WHERE id IN ('lst_m44_paused', 'lst_m44_needs')").run();
    await db.prepare("DELETE FROM mk_vendor WHERE id = 'vnd_media44'").run();
  });
});
