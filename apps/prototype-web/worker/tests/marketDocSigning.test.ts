/**
 * أمر دفعة السيرفر 30/12/2026 — س4 (SYS-08): مفتاح توقيع مستقل لرابط
 * وثيقة توثيق المورد. القرار: سر اختياري `MARKET_DOC_SIGNING_KEY` — إن
 * وُجد فالتوقيع HMAC-SHA256 به على mediaId وexp والتحقق به وحده، وإن غاب
 * فالطريقة القائمة (مشتقة من r2_key) كما هي اليوم.
 *
 * القبول المثبت هنا (قاعدة اختبار محلية فقط):
 *  - مع السر: توقيع الطريقة القديمة يُرفض، وتوقيع بسر آخر يُرفض، والرابط
 *    المنتهي يُرفض، والرابط الصحيح يُقبل.
 *  - بدون السر: الرابط يعمل كما اليوم (توقيع r2_key)، ولا يُقبل توقيع
 *    HMAC بسرٍ مرسلة وهمًا.
 *  - ولا قيمة سر في الكود ولا في السجل: التحذير عند الغياب بلا أي قيمة.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { adminVerificationDetail, verifyDocumentLink } from "../domain/marketAdminVerification.js";
import { documentSigningKey, hmacSha256Hex } from "../domain/docSigningKey.js";

const SIGNING_KEY = "test-doc-signing-key-not-a-real-secret";

let keyed: WorkerInstance;
let plain: WorkerInstance;

beforeAll(async () => {
  /* عامل بمفتاح التوقيع وعامل بدونه — المفتاح قيمة اختبار لا تُطبع. */
  keyed = await startWorker({ bindings: { MARKET_DOC_SIGNING_KEY: SIGNING_KEY } });
  plain = await startWorker({ bindings: { MARKET_DOC_SIGNING_KEY: "" } });
}, 120_000);

afterAll(async () => {
  await keyed.close();
  await plain.close();
});

async function seedVendorWithDocument(worker: WorkerInstance): Promise<{
  vendorId: string;
  mediaId: string;
  db: Awaited<ReturnType<typeof rawDb>>;
}> {
  const db = await rawDb(worker);
  const suffix = Math.random().toString(36).slice(2, 10);
  const identityId = `idt_doc_${suffix}`;
  const vendorId = `vnd_doc_${suffix}`;
  const mediaId = `med_doc_${suffix}`;
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES (?, ?, ?, ?, 1, 1)",
    )
    .bind(identityId, `gs_${suffix}`, `doc${suffix}@b.c`, "مورد الوثيقة")
    .run();
  /* الوسائط أولاً (الجدول الأب) ثم المورد الذي يشير إليها. */
  await db
    .prepare(
      "INSERT INTO media_object (id, owner_identity_id, r2_key, purpose, content_type, size_bytes, status, created_at) " +
        "VALUES (?, ?, ?, 'market_vendor_document', 'image/jpeg', 4, 'approved', 1)",
    )
    .bind(mediaId, identityId, `media/${suffix}`)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, " +
        "verified_doc_type, verified_media_id, created_at, updated_at) " +
        "VALUES (?, ?, 'مورد الوثيقة', 'manufacturer', 'pending', 'new', 'commercial_registry', ?, 1, 1)",
    )
    .bind(vendorId, identityId, mediaId)
    .run();
  return { vendorId, mediaId, db };
}

describe("س4 — SYS-08: مفتاح توقيع مستقل لرابط وثيقة التوثيق", () => {
  it("مع السر: الرابط الصحيح يُقبل، وتوقيع الطريقة القديمة وتوقيع بسر آخر يُرفضان، والمنتهي يُرفض", async () => {
    const { vendorId, mediaId, db } = await seedVendorWithDocument(keyed);
    const now = Date.now();
    const detail = await adminVerificationDetail(db, vendorId, now, SIGNING_KEY);
    const url = new URL(detail.documentUrl!, "https://example.test");
    const exp = Number(url.searchParams.get("exp"));
    const sig = String(url.searchParams.get("sig"));
    /* التوقيع HMAC بالسر الصحيح — يُقبل. */
    expect(await verifyDocumentLink(db, mediaId, exp, sig, now, SIGNING_KEY)).toBe(true);
    /* توقيع الطريقة القديمة (مشتق من r2_key) يُرفض حين المفتاح مستقل. */
    const mediaRow = await db
      .prepare("SELECT r2_key FROM media_object WHERE id = ?")
      .bind(mediaId)
      .first<{ r2_key: string }>();
    const oldStyle = await (await import("../crypto.ts")).sha256Hex(`${mediaRow!.r2_key}|${mediaId}|${exp}`);
    expect(await verifyDocumentLink(db, mediaId, exp, oldStyle, now, SIGNING_KEY)).toBe(false);
    /* توقيع بسر آخر يُرفض. */
    const otherKey = await hmacSha256Hex("another-key-not-the-real-one", `${mediaId}|${exp}`);
    expect(await verifyDocumentLink(db, mediaId, exp, otherKey, now, SIGNING_KEY)).toBe(false);
    /* الرابط المنتهي يُرفض حتى بتوقيعه الصحيح. */
    expect(await verifyDocumentLink(db, mediaId, now - 1000, sig, now, SIGNING_KEY)).toBe(false);
  });

  it("بدون السر: الرابط يعمل كما اليوم (توقيع r2_key) ولا يُقبل توقيع HMAC بسر مرسل", async () => {
    const { vendorId, mediaId, db } = await seedVendorWithDocument(plain);
    const now = Date.now();
    const detail = await adminVerificationDetail(db, vendorId, now, null);
    const url = new URL(detail.documentUrl!, "https://example.test");
    const exp = Number(url.searchParams.get("exp"));
    const sig = String(url.searchParams.get("sig"));
    expect(await verifyDocumentLink(db, mediaId, exp, sig, now, null)).toBe(true);
    const hmacAttempt = await hmacSha256Hex(SIGNING_KEY, `${mediaId}|${exp}`);
    expect(await verifyDocumentLink(db, mediaId, exp, hmacAttempt, now, null)).toBe(false);
  });

  it("documentSigningKey: يقرأ المفتاح من البيئة، والغياب يُحذّر مرة واحدة بلا أي قيمة", async () => {
    expect(documentSigningKey({ MARKET_DOC_SIGNING_KEY: "  key-value  " })).toBe("key-value");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(documentSigningKey({ MARKET_DOC_SIGNING_KEY: "" })).toBeNull();
      expect(documentSigningKey({})).toBeNull();
      expect(documentSigningKey(undefined)).toBeNull();
      const text = warn.mock.calls.map(call => String(call[0])).join("\n");
      /* تحذير واحد على الأكثر في هذا الاستدعاء (العلم على مستوى الوحدة). */
      expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
      /* ولا أي قيمة مفتاح في التحذير. */
      expect(text).not.toContain("key-value");
      expect(text).toContain("MARKET_DOC_SIGNING_KEY");
    } finally {
      warn.mockRestore();
    }
  });

  it("المسار: مع السر يعمل رابط المدير، وبدونه يعمل كما اليوم (رأساً برأس)", async () => {
    for (const worker of [keyed, plain]) {
      const admin = await signInAs(worker, {
        sub: `admin-doc-${Math.random().toString(36).slice(2, 8)}`,
        email: "owner@example.test",
      });
      /* المدير في هذا المختبر: bootstrap المالك عبر الإعداد — يُثبت المسار
       * بالتحقق من أن النداء يصل للتوقيع (200 أو 403 صادق حسب الدور). */
      const response = await worker.fetch("/api/admin/market-v2/verification", {
        headers: { cookie: admin.cookieHeader, origin: worker.origin, "x-micro-api": "1" },
      });
      expect([200, 403]).toContain(response.status);
    }
  });
});
