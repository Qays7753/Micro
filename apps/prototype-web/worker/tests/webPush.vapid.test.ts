/**
 * المهمة 4 (10/12/2026) — الإشعارات VAPID: قراءة المفتاحين من البيئة
 * والتحقق من شكلهما، وتوقيع VAPID، وبناء رأس الإرسال، وإعادة المحاولة
 * على الأخطاء القابلة للتكرار فقط، وحذف الاشتراك الميت (404/410).
 *
 * لا قيمة مفاتيح مكتوبة في أي ملف: الاختبار يولّد زوج مفاتيح P-256
 * عشوائيًا في الذاكرة لكل تشغيل ثم يتحقق من التوقيع بالمفتاح العام نفسه.
 */
import { describe, expect, it, vi } from "vitest";
import {
  attemptWebPush,
  buildVapidAuthorization,
  getPushConfig,
  readVapidConfig,
  sendWebPush,
  type VapidConfig,
} from "../webPush.ts";
import type { Db } from "../db/db.ts";
import { startWorker } from "./harness.ts";

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** زوج مفاتيح VAPID عشوائي في الذاكرة (لا يُخزَّن ولا يُطبع). */
async function ephemeralVapid(): Promise<{
  config: VapidConfig;
  verifyKey: CryptoKey;
  publicBytes: Uint8Array;
  privateBytes: Uint8Array;
}> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const x = Buffer.from(jwk.x ?? "", "base64url");
  const y = Buffer.from(jwk.y ?? "", "base64url");
  const d = Buffer.from(jwk.d ?? "", "base64url");
  const publicBytes = new Uint8Array([4, ...x, ...y]);
  const privateBytes = new Uint8Array(d);
  return {
    config: {
      publicKey: toBase64Url(publicBytes),
      privateKey: toBase64Url(privateBytes),
      subject: "https://micro-prototype.pages.dev",
    },
    verifyKey: pair.publicKey,
    publicBytes,
    privateBytes,
  };
}

/** شكل البيئة الذي يقرأه attemptWebPush من زوج مفاتيح. */
function envOf(config: VapidConfig): {
  PUSH_VAPID_PUBLIC_KEY: string;
  PUSH_VAPID_PRIVATE_KEY: string;
  PUSH_VAPID_SUBJECT: string;
} {
  return {
    PUSH_VAPID_PUBLIC_KEY: config.publicKey,
    PUSH_VAPID_PRIVATE_KEY: config.privateKey,
    PUSH_VAPID_SUBJECT: config.subject,
  };
}

/** Db وهمي بسيط لاختبار attemptWebPush بلا قاعدة. */
function fakeDb(endpoints: string[]): { db: Db; deleted: string[] } {
  const deleted: string[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async all() {
              return { results: endpoints.map(endpoint => ({ endpoint })) };
            },
            async run() {
              if (sql.startsWith("DELETE")) deleted.push(String(args[1]));
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as Db, deleted };
}

describe("المهمة 4 — VAPID من البيئة", () => {
  it("readVapidConfig: الناقص والخاطئ يرفضان، والزوج الصحيح يُقبل", async () => {
    const { config } = await ephemeralVapid();
    expect(readVapidConfig({})).toEqual({ ok: false, reason: "missing_public_key" });
    expect(readVapidConfig({ PUSH_VAPID_PUBLIC_KEY: config.publicKey })).toEqual({
      ok: false,
      reason: "missing_private_key",
    });
    expect(
      readVapidConfig({
        PUSH_VAPID_PUBLIC_KEY: toBase64Url(new Uint8Array(64)),
        PUSH_VAPID_PRIVATE_KEY: config.privateKey,
      }),
    ).toEqual({ ok: false, reason: "invalid_public_key" });
    expect(
      readVapidConfig({
        PUSH_VAPID_PUBLIC_KEY: config.publicKey,
        PUSH_VAPID_PRIVATE_KEY: toBase64Url(new Uint8Array(31)),
      }),
    ).toEqual({ ok: false, reason: "invalid_private_key" });
    expect(
      readVapidConfig({
        PUSH_VAPID_PUBLIC_KEY: config.publicKey,
        PUSH_VAPID_PRIVATE_KEY: config.privateKey,
      }),
    ).toEqual({ ok: true, config });
  });

  it("getPushConfig: يكشف المفتاح العام فقط ولا يكشف الخاص أبدًا", async () => {
    const { config } = await ephemeralVapid();
    const response = await getPushConfig({
      PUSH_VAPID_PUBLIC_KEY: config.publicKey,
      PUSH_VAPID_PRIVATE_KEY: config.privateKey,
    });
    const body = (await response.json()) as { configured: boolean; publicKey: string | null };
    expect(body.configured).toBe(true);
    expect(body.publicKey).toBe(config.publicKey);
    expect(JSON.stringify(body)).not.toContain(config.privateKey);

    const unconfigured = await getPushConfig({});
    expect(await unconfigured.json()).toEqual({ configured: false, publicKey: null });
  });

  it("توقيع VAPID صحيح: يتحقق به المفتاح العام، والادعاءات aud/exp/sub كما يجب", async () => {
    const { config, verifyKey } = await ephemeralVapid();
    const endpoint = "https://push.example.test/send/abc";
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const authorization = await buildVapidAuthorization(config, endpoint, now);
    expect(authorization.startsWith("vapid t=")).toBe(true);
    expect(authorization.endsWith(`k=${config.publicKey}`)).toBe(true);
    const token = /t=([^,]+),/.exec(authorization)?.[1] ?? "";
    const [headerB64, payloadB64, signatureB64] = token.split(".");
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as {
      typ: string;
      alg: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(header).toEqual({ typ: "JWT", alg: "ES256" });
    expect(payload.aud).toBe("https://push.example.test");
    expect(payload.exp).toBe(Math.floor(now / 1000) + 12 * 60 * 60);
    expect(payload.sub).toBe("https://micro-prototype.pages.dev");
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      new Uint8Array(Buffer.from(signatureB64, "base64url")),
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    expect(valid).toBe(true);
  });

  it("sendWebPush: الرؤوس الصحيحة، و429/5xx/الشبكة قابل للتكرار، و404 غير قابل", async () => {
    const { config } = await ephemeralVapid();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    const ok = await sendWebPush(
      { endpoint: "https://push.example.test/send/abc", config },
      { fetchImpl, sign: async () => "vapid t=test, k=test" },
    );
    expect(ok).toEqual({ ok: true });
    const call = fetchImpl.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    const init = call[1];
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("ttl")).toBe("60");
    expect(headers.get("content-length")).toBe("0");
    expect(headers.get("authorization")?.startsWith("vapid t=")).toBe(true);

    const retryable = await sendWebPush(
      { endpoint: "https://push.example.test/send/abc", config },
      {
        fetchImpl: vi.fn(async () => new Response(null, { status: 429 })),
        sign: async () => "vapid t=test, k=test",
      },
    );
    expect(retryable).toEqual({ ok: false, retryable: true, status: 429 });
    const permanent = await sendWebPush(
      { endpoint: "https://push.example.test/send/abc", config },
      {
        fetchImpl: vi.fn(async () => new Response(null, { status: 404 })),
        sign: async () => "vapid t=test, k=test",
      },
    );
    expect(permanent).toEqual({ ok: false, retryable: false, status: 404 });
  });

  it("attemptWebPush: يعيد المحاولة للأخطاء القابلة للتكرار ثم ينجح", async () => {
    const { config } = await ephemeralVapid();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    const { db } = fakeDb(["https://push.example.test/a"]);
    /* 5.2: الحمولة معمل رابع اختياري — القديمة نبضة بلا جسم (undefined هنا). */
    const result = await attemptWebPush(db, envOf(config), "identity-1", undefined, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: async () => {},
      sign: async () => "vapid t=test, k=test",
    });
    expect(result).toEqual({ attempted: true, status: "sent", sent: 1, failed: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("attemptWebPush: 404 يحذف الاشتراك الميت ولا يعيده", async () => {
    const { config } = await ephemeralVapid();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    const { db, deleted } = fakeDb(["https://push.example.test/dead"]);
    const result = await attemptWebPush(db, envOf(config), "identity-1", undefined, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: async () => {},
      sign: async () => "vapid t=test, k=test",
    });
    expect(result).toEqual({ attempted: true, status: "failed", sent: 0, failed: 1 });
    expect(deleted).toEqual(["https://push.example.test/dead"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it(
    "GET /api/auth/push-config: 200 بلا جلسة ويعيد المفتاح العام فقط",
    /* أمر «مواعيد الدفع» (DOC-067، 30/12/2026): مهلة صريحة — توليد مفاتيح
     * VAPID الأثرية + تشغيل عامل كامل يستغرق على عدّادات CI تحت الحمل
     * المتوازي للمجموعة الكاملة فوق المهلة الافتراضية 5ث (رُصد في CI
     * #1784) فيسقط لا لخلل سلوكي؛ مهلة ميزانية وقت لا تخفيفًا لسلوك
     * مثبَّت — التوكيدات كما هي حرفيًا. */
    { timeout: 30_000 },
    async () => {
      const { config } = await ephemeralVapid();
      const worker = await startWorker({
        bindings: {
          PUSH_VAPID_PUBLIC_KEY: config.publicKey,
          PUSH_VAPID_PRIVATE_KEY: config.privateKey,
        },
      });
      try {
        const response = await worker.fetch("/api/auth/push-config");
        expect(response.status).toBe(200);
        const body = (await response.json()) as { configured: boolean; publicKey: string | null };
        expect(body.configured).toBe(true);
        expect(body.publicKey).toBe(config.publicKey);
        expect(JSON.stringify(body)).not.toContain(config.privateKey);
      } finally {
        await worker.close();
      }
    },
  );

  it("attemptWebPush: بلا مفاتيح skipped_not_configured، وبلا اشتراكات no_subscription", async () => {
    const { db, deleted } = fakeDb([]);
    const skipped = await attemptWebPush(db, {}, "identity-1", undefined, {
      sign: async () => "vapid t=test, k=test",
    });
    expect(skipped).toEqual({ attempted: false, status: "skipped_not_configured" });

    const { config } = await ephemeralVapid();
    const empty = await attemptWebPush(db, envOf(config), "identity-1", undefined, {
      sign: async () => "vapid t=test, k=test",
    });
    expect(empty).toEqual({ attempted: false, status: "no_subscription" });
    expect(deleted).toEqual([]);
  });
});
