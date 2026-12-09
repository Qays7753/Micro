/**
 * Web Push dispatch (G09 — القرار النهاري د-6): BEST-EFFORT delivery only —
 * a push attempt is NEVER a delivery guarantee, and the product copy says so.
 *
 * الإرسال مهيأ من البيئة حصرًا (المهمة 4 — 10/12/2026):
 *  - `PUSH_VAPID_PUBLIC_KEY` — المفتاح العام (base64url، 65 بايت) يُرسل
 *    للمتصفح في `GET /api/auth/push-config` ليسجل الاشتراك به.
 *  - `PUSH_VAPID_PRIVATE_KEY` — المفتاح الخاص (base64url، 32 بايت) يبقى في
 *    سر Cloudflare ولا يغادر العامل أبدًا.
 *  - `PUSH_VAPID_SUBJECT` (اختياري) — جهة اتصال VAPID (mailto أو https)؛
 *    الافتراضي `https://micro-prototype.pages.dev`.
 *
 * القيم لا تُولَّد هنا ولا تُكتب في المستودع أبدًا: توليد المفاتيح وإضافة
 * الأسرار خطوة المنسق (Manus) في Cloudflare. قبل ضبط المفتاحين يبقى كل
 * طلب صادقًا `skipped_not_configured`، والصندوق داخل التطبيق هو الحكم.
 *
 * معالجة الأخطاء وإعادة المحاولة: كل اشتراك يُرسل على حدة، والمحاولات
 * المتكررة محدودة (3) بتراجع أسي، وإعادة المحاولة للأخطاء الشبكية و429
 * و5xx فقط؛ 404/410 يعني اشتراكًا ميتًا فيُحذف ولا يُعاد. لا يُسجَّل أي
 * جزء من المفاتيح في أي خطأ أو سجل.
 */

import { nowMs } from "./clock.ts";
import { randomToken } from "./crypto.ts";
import { newId, type Db } from "./db/db.ts";
import { HttpError } from "./http.ts";

export type PushAttemptStatus = "skipped_not_configured" | "no_subscription" | "sent" | "failed";

export interface PushAttempt {
  attempted: boolean;
  status: PushAttemptStatus;
  /** عدد الاشتراكات التي قبلت الرسالة فعليًا (0 حين لا إرسال). */
  sent?: number;
  /** عدد الاشتراكات التي فشلت بعد كل المحاولات. */
  failed?: number;
}

/** مفاتيح VAPID مقروءة ومتحقق منها من البيئة. */
export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export type VapidConfigResult =
  | { ok: true; config: VapidConfig }
  | {
      ok: false;
      reason: "missing_public_key" | "missing_private_key" | "invalid_public_key" | "invalid_private_key";
    };

/** الجهة الافتراضية لـVAPID (https صالح وفق RFC 8292). */
export const VAPID_SUBJECT_DEFAULT = "https://micro-prototype.pages.dev";

function base64UrlToBytes(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  } catch {
    return null;
  }
}

/** قراءة المفتاحين من البيئة والتحقق من شكلهما — بلا أي قيمة افتراضية. */
export function readVapidConfig(env: {
  PUSH_VAPID_PUBLIC_KEY?: string;
  PUSH_VAPID_PRIVATE_KEY?: string;
  PUSH_VAPID_SUBJECT?: string;
}): VapidConfigResult {
  const publicKey = env.PUSH_VAPID_PUBLIC_KEY;
  const privateKey = env.PUSH_VAPID_PRIVATE_KEY;
  if (typeof publicKey !== "string" || publicKey.length === 0)
    return { ok: false, reason: "missing_public_key" };
  if (typeof privateKey !== "string" || privateKey.length === 0) {
    return { ok: false, reason: "missing_private_key" };
  }
  const publicBytes = base64UrlToBytes(publicKey);
  const privateBytes = base64UrlToBytes(privateKey);
  if (publicBytes === null || publicBytes.byteLength !== 65)
    return { ok: false, reason: "invalid_public_key" };
  if (privateBytes === null || privateBytes.byteLength !== 32)
    return { ok: false, reason: "invalid_private_key" };
  return {
    ok: true,
    config: {
      publicKey,
      privateKey,
      subject:
        typeof env.PUSH_VAPID_SUBJECT === "string" && env.PUSH_VAPID_SUBJECT.length > 0
          ? env.PUSH_VAPID_SUBJECT
          : VAPID_SUBJECT_DEFAULT,
    },
  };
}

/** Is a push provider configured? (Both keys, valid shapes.) */
export function pushProviderConfigured(env: {
  PUSH_VAPID_PUBLIC_KEY?: string;
  PUSH_VAPID_PRIVATE_KEY?: string;
  PUSH_VAPID_SUBJECT?: string;
}): boolean {
  return readVapidConfig(env).ok;
}

/** GET /api/auth/push-config — the PUBLIC key only (never the private one). */
export async function getPushConfig(env: {
  PUSH_VAPID_PUBLIC_KEY?: string;
  PUSH_VAPID_PRIVATE_KEY?: string;
  PUSH_VAPID_SUBJECT?: string;
}): Promise<Response> {
  const result = readVapidConfig(env);
  return Response.json({
    configured: result.ok,
    publicKey: result.ok ? result.config.publicKey : null,
  });
}

/* ── VAPID JWT (RFC 8292) ──────────────────────────────────────────────── */

/** DER EC private key prefix for a P-256 raw 32-byte private key (pkcs8). */
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x81, 0x87, 0x02, 0x01, 0x01, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06,
  0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x6d, 0x30, 0x6b, 0x02, 0x01, 0x01, 0x04, 0x20,
]);
/** pkcs8 suffix wrapping the 65-byte public key in the EC private key object. */
const PKCS8_SUFFIX = Uint8Array.from([0xa1, 0x44, 0x03, 0x42, 0x00]);

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** DER ECDSA-Sig-Value → raw r||s (64 bytes for P-256). */
function derSignatureToRaw(der: Uint8Array): Uint8Array {
  let offset = 0;
  if (der[offset++] !== 0x30) throw new Error("vapid: bad DER signature");
  der[offset++]; // total length
  if (der[offset++] !== 0x02) throw new Error("vapid: bad DER r");
  const rLength = der[offset++] ?? 0;
  const r = der.slice(offset, offset + rLength);
  offset += rLength;
  if (der[offset++] !== 0x02) throw new Error("vapid: bad DER s");
  const sLength = der[offset++] ?? 0;
  const s = der.slice(offset, offset + sLength);
  const raw = new Uint8Array(64);
  raw.set(r, 32 - r.byteLength);
  raw.set(s, 64 - s.byteLength);
  return raw;
}

/** توقيع ES256 بمفتاح خاص خام 32 بايت — يعيد base64url(raw r||s). */
export async function signVapidEs256(
  privateKey: string,
  signingInput: string,
  publicKey: string,
): Promise<string> {
  const privateBytes = base64UrlToBytes(privateKey);
  const publicBytes = base64UrlToBytes(publicKey);
  if (privateBytes === null || privateBytes.byteLength !== 32) {
    throw new Error("vapid: invalid private key");
  }
  if (publicBytes === null || publicBytes.byteLength !== 65) {
    throw new Error("vapid: invalid public key");
  }
  // pkcs8 = SEQ(version 0, EC P-256 params, [0] private 32, [1] BIT STRING public 65)
  const pkcs8 = new Uint8Array(
    PKCS8_PREFIX.byteLength + privateBytes.byteLength + PKCS8_SUFFIX.byteLength + publicBytes.byteLength,
  );
  pkcs8.set(PKCS8_PREFIX, 0);
  pkcs8.set(privateBytes, PKCS8_PREFIX.byteLength);
  pkcs8.set(PKCS8_SUFFIX, PKCS8_PREFIX.byteLength + privateBytes.byteLength);
  pkcs8.set(publicBytes, PKCS8_PREFIX.byteLength + privateBytes.byteLength + PKCS8_SUFFIX.byteLength);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(signingInput)),
  );
  // Web Crypto (workerd وNode) يعيد توقيع ECDSA بصيغة IEEE P1363 الخام
  // (r||s = 64 بايت لـP-256). بعض البيئات قد تعيد DER؛ تُحوَّل حينها فقط.
  if (signature.byteLength === 64) return bytesToBase64Url(signature);
  if (signature.byteLength > 64 && signature[0] === 0x30) {
    return bytesToBase64Url(derSignatureToRaw(signature));
  }
  throw new Error("vapid: unexpected signature length");
}

/** يبني ترويسة Authorization: vapid t=<JWT>, k=<publicKey>. */
export async function buildVapidAuthorization(
  config: VapidConfig,
  endpoint: string,
  now: number,
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(now / 1000) + 12 * 60 * 60,
        sub: config.subject,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const signature = await signVapidEs256(config.privateKey, signingInput, config.publicKey);
  const token = `${signingInput}.${signature}`;
  return `vapid t=${token}, k=${config.publicKey}`;
}

/* ── الإرسال وإعادة المحاولة ──────────────────────────────────────────── */

export interface PushSendInput {
  endpoint: string;
  config: VapidConfig;
  /** Payload-less push: the service worker's push event carries no data. */
}

export type PushSendOutcome = { ok: true } | { ok: false; retryable: boolean; status: number | null };

export interface PushSendDependencies {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  sign?: (config: VapidConfig, endpoint: string, now: number) => Promise<string>;
}

const MAX_SEND_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 50;

/** إرسال نبضة بلا حمولة إلى نقطة اشتراك واحدة (VAPID + POST). */
export async function sendWebPush(
  input: PushSendInput,
  deps: PushSendDependencies = {},
): Promise<PushSendOutcome> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? nowMs;
  const sign = deps.sign ?? buildVapidAuthorization;
  const authorization = await sign(input.config, input.endpoint, now());
  try {
    const response = await fetchImpl(input.endpoint, {
      method: "POST",
      headers: {
        TTL: "60",
        Authorization: authorization,
        "Content-Length": "0",
      },
    });
    if (response.ok) return { ok: true };
    return {
      ok: false,
      retryable: response.status === 429 || response.status >= 500,
      status: response.status,
    };
  } catch {
    return { ok: false, retryable: true, status: null };
  }
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Best-effort push attempt for an identity's registered subscriptions.
 * Returns an honest per-run summary; delivery is never claimed.
 */
export async function attemptWebPush(
  db: Db,
  env: {
    PUSH_VAPID_PUBLIC_KEY?: string;
    PUSH_VAPID_PRIVATE_KEY?: string;
    PUSH_VAPID_SUBJECT?: string;
  },
  identityId: string,
  deps: PushSendDependencies = {},
): Promise<PushAttempt> {
  const result = readVapidConfig(env);
  if (!result.ok) return { attempted: false, status: "skipped_not_configured" };
  const subscriptions = await db
    .prepare("SELECT endpoint FROM web_push_subscription WHERE identity_id = ?")
    .bind(identityId)
    .all<{ endpoint: string }>();
  if (subscriptions.results.length === 0) return { attempted: false, status: "no_subscription" };

  const sleep = deps.sleep ?? defaultSleep;
  let sent = 0;
  let failed = 0;
  for (const subscription of subscriptions.results) {
    const endpoint = subscription.endpoint;
    let outcome: PushSendOutcome = { ok: false, retryable: false, status: null };
    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
      outcome = await sendWebPush({ endpoint, config: result.config }, deps);
      if (outcome.ok || !outcome.retryable) break;
      if (attempt < MAX_SEND_ATTEMPTS) await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1));
    }
    if (outcome.ok) {
      sent += 1;
      continue;
    }
    failed += 1;
    // 404/410 = الاشتراك مات عند المزود؛ يُحذف ولا يُحاول ثانية.
    if (outcome.status === 404 || outcome.status === 410) {
      await db
        .prepare("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint = ?")
        .bind(identityId, endpoint)
        .run();
    }
  }
  return {
    attempted: true,
    status: sent > 0 ? "sent" : "failed",
    sent,
    failed,
  };
}

/** POST /api/auth/push-subscriptions — register this device's subscription
 * (G09). The client registers AFTER the browser permission is granted; the
 * registration itself grants nothing — pushes stay best-effort. */
export async function registerPushSubscription(
  db: Db,
  identityId: string,
  input: { endpoint?: unknown; keys?: unknown },
): Promise<void> {
  if (
    typeof input.endpoint !== "string" ||
    !/^https:\/\/.+/.test(input.endpoint) ||
    input.endpoint.length > 2048
  ) {
    throw new HttpError(400, "bad_request", { field: "endpoint" });
  }
  if (typeof input.keys !== "object" || input.keys === null || Array.isArray(input.keys)) {
    throw new HttpError(400, "bad_request", { field: "keys" });
  }
  const id = newId("wps", randomToken);
  await db
    .prepare(
      "INSERT INTO web_push_subscription (id, identity_id, endpoint, keys_json, created_at) VALUES (?, ?, ?, ?, ?) " +
        "ON CONFLICT (identity_id, endpoint) DO NOTHING",
    )
    .bind(id, identityId, input.endpoint, JSON.stringify(input.keys), nowMs())
    .run();
}

/** DELETE the caller's subscription for an endpoint (G09: honest unregister). */
export async function removePushSubscription(db: Db, identityId: string, endpoint: string): Promise<void> {
  await db
    .prepare("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint = ?")
    .bind(identityId, endpoint)
    .run();
}
