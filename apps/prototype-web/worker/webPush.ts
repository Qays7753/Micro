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
import { encryptAes128gcm } from "./webPushPayload.ts";

export type PushAttemptStatus =
  "skipped_not_configured" | "skipped_preference" | "no_subscription" | "sent" | "failed";

/** د5 (أمر 27/12/2026): تصنيف إشعارات الهاتف — تُطبَّق التفضيلات عند الإرسال.
 * إشعارات أمان الحساب بلا تصنيف (تصل دائماً — لا تفضيل لها)، وإشعار تجربة
 * التوصيل (G-05) كذلك — لا يمنعه تفضيل. */
export type NotificationCategory = "orders" | "finance" | "delivery" | "market";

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
  /** اشتراك المستلم (مفاتيح p256dh/auth) — يلزم لحمولة مشفرة. */
  subscription?: { keys: { p256dh: string; auth: string } };
  /** حمولة صغيرة مشفرة — بلا بيانات مستلم/مبالغ حساسة؛ بدونها نبضة بلا جسم. */
  payload?: PushPayload;
}

/** حمولة الإرسال المشفرة (أمر 5.2): JSON صغير من نصوص الكتالوج — لا بيانات مستلم ولا مبالغ. */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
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

/** إرسال إلى نقطة اشتراك واحدة (VAPID + POST): نبضة بلا جسم، أو حمولة
 * مشفرة aes128gcm (RFC 8291) حين تتوفر مفاتيح الاشتراك وحمولة صريحة —
 * ملح الإرسال عشوائي 16 بايتًا لكل رسالة، ومفاتيح المرسل زوج VAPID نفسه. */
export async function sendWebPush(
  input: PushSendInput,
  deps: PushSendDependencies = {},
): Promise<PushSendOutcome> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? nowMs;
  const sign = deps.sign ?? buildVapidAuthorization;
  const authorization = await sign(input.config, input.endpoint, now());
  let body: Uint8Array | undefined;
  let extraHeaders: Record<string, string> = { "Content-Length": "0" };
  if (input.payload !== undefined && input.subscription !== undefined) {
    const keys = input.subscription.keys;
    const receiverPublic = base64UrlToBytes(keys.p256dh);
    const authSecret = base64UrlToBytes(keys.auth);
    const senderPrivate = base64UrlToBytes(input.config.privateKey);
    const senderPublic = base64UrlToBytes(input.config.publicKey);
    if (receiverPublic !== null && authSecret !== null && senderPrivate !== null && senderPublic !== null) {
      const salt = new Uint8Array(16);
      globalThis.crypto.getRandomValues(salt);
      body = await encryptAes128gcm({
        plaintext: new TextEncoder().encode(
          JSON.stringify({
            title: input.payload.title,
            body: input.payload.body,
            url: input.payload.url,
            tag: input.payload.tag,
          }),
        ),
        receiverPublicKey: receiverPublic,
        authSecret,
        salt,
        senderPrivateKey: senderPrivate,
        senderPublicKey: senderPublic,
      });
      extraHeaders = {
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
      };
    }
  }
  try {
    const response = await fetchImpl(input.endpoint, {
      method: "POST",
      headers: {
        TTL: "60",
        Authorization: authorization,
        ...extraHeaders,
      },
      body: body as BodyInit | undefined,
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
 *
 * أمر 5.2: الحمولة المشفرة اختيارية — حضرت مفاتيح الاشتراك أُرسلت معها
 * (وإلا نبضة بلا جسم كالسابق)، والإرسال دفعات (Promise.all بحد 10) بدل
 * التسلسل؛ إعادة المحاولة الفردية وحذف 404/410 كما هما.
 */
export async function attemptWebPush(
  db: Db,
  env: {
    PUSH_VAPID_PUBLIC_KEY?: string;
    PUSH_VAPID_PRIVATE_KEY?: string;
    PUSH_VAPID_SUBJECT?: string;
  },
  identityId: string,
  payload?: PushPayload,
  deps: PushSendDependencies = {},
  category?: NotificationCategory,
): Promise<PushAttempt> {
  const result = readVapidConfig(env);
  if (!result.ok) return { attempted: false, status: "skipped_not_configured" };
  /* د5: التفضيل يُطبَّق عند الإرسال — الفحص قبل قراءة الاشتراكات حصراً
   * (بلا صف = كل شيء مفعّل — إعادة التشغيل تعيد الإرسال). بلا تصنيف
   * (أمان الحساب أو تجربة G-05) لا يُفحص شيء أبداً. */
  if (category !== undefined) {
    const pref = await db
      .prepare("SELECT push_enabled FROM notification_preference WHERE identity_id = ? AND category = ?")
      .bind(identityId, category)
      .first<Record<string, unknown>>();
    if (pref !== null && !Boolean(pref.push_enabled)) {
      return { attempted: false, status: "skipped_preference" };
    }
  }
  const subscriptions = await db
    .prepare("SELECT endpoint, keys_json FROM web_push_subscription WHERE identity_id = ?")
    .bind(identityId)
    .all<{ endpoint: string; keys_json: string | null }>();
  if (subscriptions.results.length === 0) return { attempted: false, status: "no_subscription" };

  const sleep = deps.sleep ?? defaultSleep;
  let sent = 0;
  let failed = 0;
  const sendOne = async (row: { endpoint: string; keys_json: string | null }): Promise<void> => {
    const endpoint = row.endpoint;
    let subscription: { keys: { p256dh: string; auth: string } } | undefined;
    if (payload !== undefined && typeof row.keys_json === "string") {
      try {
        const keys = JSON.parse(row.keys_json) as { p256dh?: unknown; auth?: unknown };
        if (typeof keys.p256dh === "string" && typeof keys.auth === "string") {
          subscription = { keys: { p256dh: keys.p256dh, auth: keys.auth } };
        }
      } catch {
        /* مفاتيح الاشتراك غير قابلة للقراءة — نبضة بلا جسم. */
      }
    }
    const usePayload = subscription === undefined ? undefined : payload;
    let outcome: PushSendOutcome = { ok: false, retryable: false, status: null };
    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
      outcome = await sendWebPush(
        { endpoint, config: result.config, subscription, payload: usePayload },
        deps,
      );
      if (outcome.ok || !outcome.retryable) break;
      if (attempt < MAX_SEND_ATTEMPTS) await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1));
    }
    if (outcome.ok) {
      sent += 1;
      return;
    }
    failed += 1;
    // 404/410 = الاشتراك مات عند المزود؛ يُحذف ولا يُحاول ثانية.
    if (outcome.status === 404 || outcome.status === 410) {
      await db
        .prepare("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint = ?")
        .bind(identityId, endpoint)
        .run();
    }
  };
  /* دفعات بحد 10 (أمر 5.2) — Promise.all داخل الدفعة، لا تسلسل. */
  const PUSH_BATCH = 10;
  for (let i = 0; i < subscriptions.results.length; i += PUSH_BATCH) {
    await Promise.all(subscriptions.results.slice(i, i + PUSH_BATCH).map(row => sendOne(row)));
  }
  return {
    attempted: true,
    status: sent > 0 ? "sent" : "failed",
    sent,
    failed,
  };
}

/* ── قائمة مزودي Push المسموحين (أمر 5.2) ─────────────────────────────── */

const PUSH_ENDPOINT_EXACT_HOSTS = new Set([
  "fcm.googleapis.com", // FCM
  "updates.push.services.mozilla.com", // Mozilla
  "web.push.apple.com", // Apple
]);
const PUSH_ENDPOINT_SUFFIX_HOSTS = [
  ".googleapis.com", // FCM والأسرة
  ".notify.windows.com", // Microsoft WNS
];

/** هل نقطة الاشتراك داخل قائمة المزودين المعروفين حصرًا؟ (أمر 5.2) */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let host: string;
  try {
    host = new URL(endpoint).host;
  } catch {
    return false;
  }
  if (PUSH_ENDPOINT_EXACT_HOSTS.has(host)) return true;
  return PUSH_ENDPOINT_SUFFIX_HOSTS.some(suffix => host.endsWith(suffix));
}

/** سقف الاشتراكات لكل هوية (أمر 5.2): عند التجاوز يُحذف الأقدم بالتاريخ. */
const PUSH_SUBSCRIPTIONS_CAP = 10;

/** POST /api/auth/push-subscriptions — register this device's subscription
 * (G09). The client registers AFTER the browser permission is granted; the
 * registration itself grants nothing — pushes stay best-effort.
 *
 * أمر 5.2: المزود داخل القائمة المعروفة حصرًا وإلا 400
 * push_endpoint_not_allowed؛ المفاتيح p256dh بـ65 بايتًا وauth بـ16 بايتًا
 * بعد فك base64url وإلا 400 bad_request؛ والسقف 10 اشتراكات لكل هوية
 * يُحذف عنده الأقدم بالتاريخ (created_at ثم id كفاصل). */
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
  if (!isAllowedPushEndpoint(input.endpoint)) {
    throw new HttpError(400, "push_endpoint_not_allowed", { field: "endpoint" });
  }
  if (typeof input.keys !== "object" || input.keys === null || Array.isArray(input.keys)) {
    throw new HttpError(400, "bad_request", { field: "keys" });
  }
  const keys = input.keys as { p256dh?: unknown; auth?: unknown };
  if (typeof keys.p256dh !== "string" || typeof keys.auth !== "string") {
    throw new HttpError(400, "bad_request", { field: "keys" });
  }
  const decodedP256dh = base64UrlToBytes(keys.p256dh);
  const decodedAuth = base64UrlToBytes(keys.auth);
  if (decodedP256dh === null || decodedP256dh.length !== 65) {
    throw new HttpError(400, "bad_request", { field: "keys" });
  }
  if (decodedAuth === null || decodedAuth.length !== 16) {
    throw new HttpError(400, "bad_request", { field: "keys" });
  }
  const id = newId("wps", randomToken);
  /* المرحلة 1 (خ1 — أمر المالك 25/12/2026): الهاتف المشترك لا يستلم
   * إشعارات حسابين — تسجيل الـendpoint لحساب يحذفه من أي حساب آخر أولاً
   * (الاشتراك مرتبط identity_id وendpoint، وآخر مسجّل هو صاحب الإشعار). */
  await db
    .prepare("DELETE FROM web_push_subscription WHERE endpoint = ? AND identity_id != ?")
    .bind(input.endpoint, identityId)
    .run();
  await db
    .prepare(
      "INSERT INTO web_push_subscription (id, identity_id, endpoint, keys_json, created_at) VALUES (?, ?, ?, ?, ?) " +
        "ON CONFLICT (identity_id, endpoint) DO NOTHING",
    )
    .bind(id, identityId, input.endpoint, JSON.stringify(keys), nowMs())
    .run();
  /* السقف: إبقاء الأحدث 10 وحذف ما فوقها (الأقدم بالتاريخ — أمر 5.2). */
  await db
    .prepare(
      "DELETE FROM web_push_subscription WHERE identity_id = ? AND id NOT IN " +
        "(SELECT id FROM web_push_subscription WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)",
    )
    .bind(identityId, identityId, PUSH_SUBSCRIPTIONS_CAP)
    .run();
}

/** DELETE the caller's subscription for an endpoint (G09: honest unregister). */
export async function removePushSubscription(db: Db, identityId: string, endpoint: string): Promise<void> {
  await db
    .prepare("DELETE FROM web_push_subscription WHERE identity_id = ? AND endpoint = ?")
    .bind(identityId, endpoint)
    .run();
}

/** المرحلة 1 (خ1 — أمر المالك 25/12/2026): حذف كل اشتراكات الحساب — مع
 * «الخروج من كل الأجهزة» (signout-all) لا يبقى للهاتف المشترك أي إشعار
 * من الحساب بعد إبطال كل جلساته. */
export async function deleteAllPushSubscriptions(db: Db, identityId: string): Promise<void> {
  await db.prepare("DELETE FROM web_push_subscription WHERE identity_id = ?").bind(identityId).run();
}
