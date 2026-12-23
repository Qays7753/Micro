/**
 * أمر ما قبل الإطلاق 5.2 (SYS-31/02/39 + الامتدادان) — اختبار إرسال
 * الحمولة المشفرة والقائمة والسقف والدفعات:
 *  - القائمة: نقطة الاشتراك داخل مزودي Push المعروفين حصرًا (FCM
 *    وgoogleapis وMozilla وApple وWNS) وإلا 400 push_endpoint_not_allowed.
 *  - المفاتيح: p256dh بـ65 بايتًا وauth بـ16 بايتًا بعد فك base64url.
 *  - السقف: بعد الإدراج يصدر حذف الأقدم بالتاريخ إبقاءً على الأحدث 10.
 *  - الحمولة: الإرسال المشفر aes128gcm قابلًا للفك بمفتاح الوكيل الخاص
 *    (دورة كاملة عبر المسار الحقيقي بمفاتيح مولدة — لا قيم إنتاج).
 *  - الدفعات: Promise.all بحد 10 بدل التسلسل (أقصى تزامن ≤10 و>1).
 */
import { describe, expect, it, vi } from "vitest";
import {
  attemptWebPush,
  registerPushSubscription,
  isAllowedPushEndpoint,
  type VapidConfig,
} from "../webPush.ts";
import { decryptAes128gcm } from "../webPushPayload.ts";
import { HttpError } from "../http.ts";
import type { Db } from "../db/db.ts";

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** زوج مفاتيح VAPID عشوائي في الذاكرة (نمط اختبار vapid نفسه). */
async function ephemeralVapid(): Promise<VapidConfig> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const x = Buffer.from(jwk.x ?? "", "base64url");
  const y = Buffer.from(jwk.y ?? "", "base64url");
  const d = Buffer.from(jwk.d ?? "", "base64url");
  return {
    publicKey: toBase64Url(new Uint8Array([4, ...x, ...y])),
    privateKey: toBase64Url(new Uint8Array(d)),
    subject: "https://micro-prototype.pages.dev",
  };
}

/** زوج وكيل (مستلم) ECDH مع سر مصادقة — لدورة الحمولة الكاملة. */
async function ephemeralReceiver(): Promise<{
  keys: { p256dh: string; auth: string };
  privateBytes: Uint8Array;
  publicBytes: Uint8Array;
  authBytes: Uint8Array;
}> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const d = Buffer.from(jwk.d ?? "", "base64url");
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const authBytes = new Uint8Array(16);
  crypto.getRandomValues(authBytes);
  return {
    keys: { p256dh: toBase64Url(raw), auth: toBase64Url(authBytes) },
    privateBytes: new Uint8Array(d),
    publicBytes: raw,
    authBytes,
  };
}

/** Db وهمي يسجل كل SQL بمعاملاته — لأنماط الإدراج والحذف والقراءة. */
interface RecordedCall {
  sql: string;
  args: unknown[];
}
function recordingDb(rows: Array<{ endpoint: string; keys_json: string | null }>): {
  db: Db;
  calls: RecordedCall[];
  deleted: string[];
} {
  const calls: RecordedCall[] = [];
  const deleted: string[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async all() {
              return { results: rows.map(r => ({ endpoint: r.endpoint, keys_json: r.keys_json })) };
            },
            async run() {
              calls.push({ sql, args });
              if (sql.startsWith("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint")) {
                deleted.push(String(args[1]));
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as Db, calls, deleted };
}

const VALID_ENDPOINT = "https://fcm.googleapis.com/fcm/send/dXFlsaQmSrA";
const VALID_KEYS = {
  p256dh: toBase64Url(new Uint8Array(65).fill(0x04)),
  auth: toBase64Url(new Uint8Array(16).fill(0x01)),
};

describe("أمر ما قبل الإطلاق 5.2 — قائمة المزودين ومفاتيح الاشتراك والسقف", () => {
  it("isAllowedPushEndpoint: المعروفون حصرًا — أسماء دقيقة ولاحقات، لا انتحال", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com.evil.test/fcm/send/abc")).toBe(false);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/push/v2/gJd...")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/QAltdG9T")).toBe(true);
    expect(isAllowedPushEndpoint("https://3x7f2j1mdl.notify.windows.com/w/?uri=abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://evil.test/googleapis.com")).toBe(false);
    expect(isAllowedPushEndpoint("https://push.example.net/anything")).toBe(false);
    expect(isAllowedPushEndpoint("https://googleapis.com/")).toBe(false);
    expect(isAllowedPushEndpoint("not-a-url")).toBe(false);
  });

  it("registerPushSubscription: المزود خارج القائمة → 400 push_endpoint_not_allowed", async () => {
    const { db } = recordingDb([]);
    await expect(
      registerPushSubscription(db, "identity-1", {
        endpoint: "https://push.example.net/subscribe/abc",
        keys: { p256dh: VALID_KEYS.p256dh, auth: VALID_KEYS.auth },
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: "push_endpoint_not_allowed",
    });
  });

  it("registerPushSubscription: p256dh ليس 65 بايتًا وauth ليست 16 → 400 bad_request", async () => {
    const { db } = recordingDb([]);
    await expect(
      registerPushSubscription(db, "identity-1", {
        endpoint: VALID_ENDPOINT,
        keys: {
          p256dh: toBase64Url(new Uint8Array(64)),
          auth: VALID_KEYS.auth,
        },
      }),
    ).rejects.toMatchObject({ status: 400, code: "bad_request" });
    await expect(
      registerPushSubscription(db, "identity-1", {
        endpoint: VALID_ENDPOINT,
        keys: {
          p256dh: VALID_KEYS.p256dh,
          auth: toBase64Url(new Uint8Array(17)),
        },
      }),
    ).rejects.toMatchObject({ status: 400, code: "bad_request" });
    await expect(
      registerPushSubscription(db, "identity-1", { endpoint: VALID_ENDPOINT, keys: {} }),
    ).rejects.toMatchObject({ status: 400, code: "bad_request" });
  });

  it("registerPushPushSubscription الصالح: إدراج ثم حذف الأقدم إبقاءً على الأحدث 10", async () => {
    const { db, calls } = recordingDb([]);
    await registerPushSubscription(db, "identity-1", {
      endpoint: VALID_ENDPOINT,
      keys: { p256dh: VALID_KEYS.p256dh, auth: VALID_KEYS.auth },
    });
    const insert = calls.find(c => c.sql.startsWith("INSERT INTO web_push_subscription"));
    const cap = calls.find(c =>
      c.sql.startsWith("DELETE FROM web_push_subscription WHERE identity_id = ? AND id NOT IN"),
    );
    expect(insert).toBeDefined();
    expect(cap).toBeDefined();
    expect(cap?.args).toEqual(["identity-1", "identity-1", 10]);
    expect(cap?.sql).toContain("ORDER BY created_at DESC, id DESC LIMIT ?");
    expect(String(insert?.args[3])).toContain('"p256dh"');
  });

  it("HttpError من التسجيل يحمل الشكل الكنوني (code/status/details)", async () => {
    const { db } = recordingDb([]);
    try {
      await registerPushSubscription(db, "identity-1", {
        endpoint: "https://evil.test/x",
        keys: { p256dh: VALID_KEYS.p256dh, auth: VALID_KEYS.auth },
      });
      expect.unreachable();
    } catch (error) {
      const httpError = error as HttpError;
      expect(httpError).toBeInstanceOf(HttpError);
      expect(httpError.status).toBe(400);
      expect((httpError as unknown as { code: string }).code).toBe("push_endpoint_not_allowed");
    }
  });
});

describe("أمر ما قبل الإطلاق 5.2 — الحمولة المشفرة والدفعات", () => {
  it("الإرسال بحمولة: جسم aes128gcm قابل للفك بمفتاح الوكيل والنص كما أُريد", async () => {
    const config = await ephemeralVapid();
    const receiver = await ephemeralReceiver();
    const { db } = recordingDb([
      { endpoint: "https://fcm.googleapis.com/fcm/send/one", keys_json: JSON.stringify(receiver.keys) },
    ]);
    const bodies: Array<{ headers: HeadersInit; body?: BodyInit | null }> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      bodies.push({ headers: init?.headers ?? {}, body: init?.body });
      return new Response(null, { status: 201 });
    });
    const payload = {
      title: "لديك جديد في Micro",
      body: "تفاصيل داخل التطبيق",
      url: "/v2/notifications",
      tag: "micro",
    };
    const result = await attemptWebPush(
      db,
      {
        PUSH_VAPID_PUBLIC_KEY: config.publicKey,
        PUSH_VAPID_PRIVATE_KEY: config.privateKey,
      },
      "identity-1",
      payload,
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep: async () => {},
        sign: async () => "vapid t=test, k=test",
      },
    );
    expect(result).toEqual({ attempted: true, status: "sent", sent: 1, failed: 0 });

    const headers = new Headers(bodies[0]!.headers);
    expect(headers.get("Content-Encoding")).toBe("aes128gcm");
    expect(headers.get("Content-Type")).toBe("application/octet-stream");
    const encrypted = bodies[0]!.body as Uint8Array;
    expect(encrypted.length).toBeGreaterThan(20 + 65 + 16);
    const opened = await decryptAes128gcm({
      body: encrypted,
      receiverPrivateKey: receiver.privateBytes,
      receiverPublicKey: receiver.publicBytes,
      authSecret: receiver.authBytes,
    });
    expect(JSON.parse(new TextDecoder().decode(opened))).toEqual(payload);
  });

  it("بلا حمولة: نبضة بلا جسم كما قبل (Content-Length: 0) ومفاتيح سيئة → نبضة بلا جسم", async () => {
    const config = await ephemeralVapid();
    const receiver = await ephemeralReceiver();
    const { db } = recordingDb([
      { endpoint: "https://fcm.googleapis.com/fcm/send/tickle", keys_json: JSON.stringify(receiver.keys) },
      { endpoint: "https://fcm.googleapis.com/fcm/send/badkeys", keys_json: "not-json" },
    ]);
    const seen: Array<{ encoding: string | null; hasBody: boolean }> = [];
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers ?? {});
      seen.push({
        encoding: headers.get("Content-Encoding"),
        hasBody: init?.body !== undefined && init?.body !== null,
      });
      return new Response(null, { status: 201 });
    });
    const result = await attemptWebPush(
      db,
      {
        PUSH_VAPID_PUBLIC_KEY: config.publicKey,
        PUSH_VAPID_PRIVATE_KEY: config.privateKey,
      },
      "identity-1",
      undefined,
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep: async () => {},
        sign: async () => "vapid t=test, k=test",
      },
    );
    expect(result).toEqual({ attempted: true, status: "sent", sent: 2, failed: 0 });
    expect(seen).toEqual([
      { encoding: null, hasBody: false },
      { encoding: null, hasBody: false },
    ]);
  });

  it("الدفعات: 12 اشتراكًا — أقصى تزامن ≤10 و>1 (لا تسلسل)", async () => {
    const config = await ephemeralVapid();
    const rows = Array.from({ length: 12 }, (_, i) => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/batch-${i}`,
      keys_json: null,
    }));
    const { db } = recordingDb(rows);
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchImpl = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(resolve => setTimeout(resolve, 15));
      inFlight -= 1;
      return new Response(null, { status: 201 });
    });
    const result = await attemptWebPush(
      db,
      {
        PUSH_VAPID_PUBLIC_KEY: config.publicKey,
        PUSH_VAPID_PRIVATE_KEY: config.privateKey,
      },
      "identity-1",
      undefined,
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep: async () => {},
        sign: async () => "vapid t=test, k=test",
      },
    );
    expect(result).toEqual({ attempted: true, status: "sent", sent: 12, failed: 0 });
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(10);
  });
});
