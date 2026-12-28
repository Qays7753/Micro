/**
 * أمر ما قبل التجربة (28/12/2026) — ح2: «ملف ليس صورة يُقبل كصورة».
 * الفحص صار على محتوى الملف لا على النوع المعلن وحده — storeMedia هو
 * الباب الوحيد لكل الرفع:
 *
 *  - HTML باسم image/png: 400 bad_request بحقل content_type، بلا أي أثر
 *    في المخزن (R2) أو القاعدة (media_object).
 *  - PNG سليمة باسم image/jpeg: 400 — البداية تخالف النوع المعلن.
 *  - ملف أقصر من البداية: 400 لا 500.
 *  - الأنواع الثلاثة الصحيحة (JPEG/PNG/WebP) تُقبل في السوق والتوصيل
 *    وصورة الحساب.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { jpegBytes, pngBytes, webpBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

async function uploadMedia(
  cookie: string,
  purpose: string,
  body: Uint8Array,
  contentType: string,
): Promise<Response> {
  return worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: { "content-type": contentType, origin: worker.origin, "x-micro-api": "1", cookie },
    body,
  });
}

/** مقبض الجرافة من Miniflare — الواجهة الضيقة التي يحتاجها الاختبار. */
interface R2ListBucket {
  list(): Promise<{ objects: unknown[] }>;
}

async function mediaBucket(): Promise<R2ListBucket> {
  return (await worker.mf.getR2Bucket("MEDIA")) as unknown as R2ListBucket;
}

/** عدد صفوف media_object لهوية بريد معين — لإثبات بلا أثر في القاعدة. */
async function mediaRowsOf(email: string): Promise<number> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM media_object WHERE owner_identity_id = ?")
    .bind(identity!.id)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

describe("أمر ما قبل التجربة ح2: محتوى الملف يطابق النوع المعلن", () => {
  it(
    "HTML باسم image/png مرفوض 400 بحقل content_type — بلا أثر في المخزن أو القاعدة",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "sig-html", email: "sig-html@example.test" });
      const html = new TextEncoder().encode("<html><body>مبلغ 25 ديناراً واسم أحمد</body></html>");
      const rejected = await uploadMedia(user.cookieHeader, "market_listing_media", html, "image/png");
      expect(rejected.status).toBe(400);
      const body = (await rejected.json()) as { error: { code: string; details?: { field?: string } } };
      expect(body.error.code).toBe("bad_request");
      expect(body.error.details?.field).toBe("content_type");
      /* لا أثر: لا صف في media_object ولا كائن في المخزن. */
      expect(await mediaRowsOf("sig-html@example.test")).toBe(0);
      const bucket = await mediaBucket();
      const listing = await bucket.list();
      expect(listing.objects.length).toBe(0);
    },
  );

  it(
    "PNG سليمة باسم image/jpeg مرفوضة — بداية الملف تخالف النوع المعلن",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "sig-mismatch", email: "sig-mismatch@example.test" });
      const mismatched = await uploadMedia(user.cookieHeader, "market_listing_media", pngBytes(), "image/jpeg");
      expect(mismatched.status).toBe(400);
      expect(((await mismatched.json()) as { error: { details?: { field?: string } } }).error.details?.field).toBe(
        "content_type",
      );
      /* والاتجاه المعاكس: JPEG باسم image/png مرفوض كذلك. */
      const reversed = await uploadMedia(user.cookieHeader, "market_listing_media", jpegBytes(), "image/png");
      expect(reversed.status).toBe(400);
    },
  );

  it(
    "ملف أقصر من بداية نوعه مرفوض بلا خطأ 500",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "sig-short", email: "sig-short@example.test" });
      /* أقصر من بداية JPEG (3 بايتات). */
      const shortJpeg = await uploadMedia(
        user.cookieHeader,
        "market_listing_media",
        new Uint8Array([0xff, 0xd8]),
        "image/jpeg",
      );
      expect(shortJpeg.status).toBe(400);
      /* أقصر من بداية PNG (8 بايتات). */
      const shortPng = await uploadMedia(
        user.cookieHeader,
        "market_listing_media",
        new Uint8Array([0x89, 0x50, 0x78, 0x47]),
        "image/png",
      );
      expect(shortPng.status).toBe(400);
      /* أقصر من رأس WebP (12 بايتاً): «RIFF» وحدها لا تكفي. */
      const shortWebp = await uploadMedia(
        user.cookieHeader,
        "market_listing_media",
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]),
        "image/webp",
      );
      expect(shortWebp.status).toBe(400);
    },
  );

  it(
    "الأنواع الثلاثة الصحيحة تُقبل في السوق والتوصيل وصورة الحساب",
    { timeout: 60_000 },
    async () => {
      const user = await signInAs(worker, { sub: "sig-valid", email: "sig-valid@example.test" });
      /* السوق: JPEG وPNG وWebP بغرض إعلان السوق. */
      for (const [contentType, bytes] of [
        ["image/jpeg", jpegBytes()],
        ["image/png", pngBytes()],
        ["image/webp", webpBytes()],
      ] as const) {
        const uploaded = await uploadMedia(user.cookieHeader, "market_listing_media", bytes, contentType);
        expect(uploaded.status, `نوع ${contentType} في السوق`).toBe(201);
      }
      /* التوصيل: دليل السائق بأصنافه الثلاثة. */
      for (const [contentType, bytes] of [
        ["image/jpeg", jpegBytes([1, 2, 3, 4])],
        ["image/png", pngBytes([1, 2, 3, 4])],
        ["image/webp", webpBytes([1, 2, 3, 4])],
      ] as const) {
        const uploaded = await uploadMedia(user.cookieHeader, "driver_evidence", bytes, contentType);
        expect(uploaded.status, `نوع ${contentType} في التوصيل`).toBe(201);
      }
      /* صورة الحساب: صورة المشروع بأصنافه الثلاثة. */
      for (const [contentType, bytes] of [
        ["image/jpeg", jpegBytes([9, 9])],
        ["image/png", pngBytes([9, 9])],
        ["image/webp", webpBytes([9, 9])],
      ] as const) {
        const uploaded = await uploadMedia(user.cookieHeader, "project_photo", bytes, contentType);
        expect(uploaded.status, `نوع ${contentType} في صورة الحساب`).toBe(201);
      }
    },
  );
});
