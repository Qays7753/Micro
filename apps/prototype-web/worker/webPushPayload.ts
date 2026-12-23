/**
 * تشفير حمولة Web Push (أمر ما قبل الإطلاق 5.2 — SYS-31/02/39):
 * aes128gcm كما تحدده RFC 8291 (الذي يبني على ترميز المحتوى المشفر في
 * RFC 8188) — WebCrypto حصرًا (crypto.subtle)، بلا أي مكتبة Node.
 *
 * المسار (RFC 8291 §3):
 *  1) ecdh = ECDH(مفتاح الخادم الخاص، مفتاح الوكيل العام) — منحنى P-256.
 *  2) IKM = HKDF(salt=auth_secret, ikm=ecdh, info="WebPush: info"||0x00||وكيل||خادم, 32).
 *  3) CEK = HKDF(salt=salt, ikm=IKM, info="Content-Encoding: aes128gcm"||0x00, 16).
 *  4) NONCE = HKDF(salt=salt, ikm=IKM, info="Content-Encoding: nonce"||0x00, 12).
 *  5) جسم السجل = AES-128-GCM(CEK, NONCE, نص||0x02) — بلا AAD؛ الوسم يتبع.
 *  6) الجسم = salt(16) || rs(4 كبير-النهاية) || مفتاح الخادم العام (65) || السجل —
 *     كما في متجه §5 نفسه (143 بايتًا؛ «Content-Length: 145» في نص المثال
 *     سهو معروف — القيم الكنونية في الملحق أ وهي التي تُقاس عليها).
 *
 * لا يحمل أي بيانات مستلم/مبالغ حساسة — مسؤولية الحمولة على المستدعي
 * (webPush.ts يمرر {title, body, url, tag} صغيرة من نصوص الكتالوج).
 */

/** Decoding/encoding base64url بلا حشو — محلي عمدًا (الوحدة مكتفية). */
function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export { fromBase64Url as payloadFromBase64Url };

const subtle = globalThis.crypto.subtle;

/** HKDF(SHA-256) كما في RFC 5869 — Extract+Expand في عملية deriveBits واحدة. */
async function hkdf(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** مفتاح P-256 عام من نقطة غير مضغوطة (65 بايت) — للاستخدام ECDH. */
async function importEcdhPublic(uncompressed: Uint8Array): Promise<CryptoKey> {
  return subtle.importKey(
    "raw",
    uncompressed as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
}

/** مفتاح P-256 خاص من قيمة d (32 بايت) ومفتاحه العام (65 بايت) — JWK. */
async function importEcdhPrivate(privateD: Uint8Array, publicUncompressed: Uint8Array): Promise<CryptoKey> {
  const x = publicUncompressed.slice(1, 33);
  const y = publicUncompressed.slice(33, 65);
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(x),
    y: toBase64Url(y),
    d: toBase64Url(privateD),
  };
  return subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
}

export interface Aes128gcmInput {
  /** النص الصريح — يُشفر كما هو (سجل واحد؛ rs الافتراضي أوسع من أي حمولة هنا). */
  plaintext: Uint8Array;
  /** مفتاح الوكيل العام (65 بايت غير مضغوط) — p256dh من الاشتراك. */
  receiverPublicKey: Uint8Array;
  /** سر المصادقة (16 بايت) — auth من الاشتراك. */
  authSecret: Uint8Array;
  /** الملح (16 بايت) — يُختار عشوائيًا لكل إرسال. */
  salt: Uint8Array;
  /** مفتاح الخادم الخاص (32 بايت) — زوج VAPID نفسه. */
  senderPrivateKey: Uint8Array;
  /** مفتاح الخادم العام (65 بايت غير مضغوط). */
  senderPublicKey: Uint8Array;
  /** حجم السجل — 4096 كالمتجه؛ يثبت في الرأس. */
  rs?: number;
}

/** تشفير aes128gcm — يرجع جسم HTTP كاملًا (salt||rs||سجلًا مع وسم GCM). */
export async function encryptAes128gcm(input: Aes128gcmInput): Promise<Uint8Array> {
  const rs = input.rs ?? 4096;
  const sender = await importEcdhPrivate(input.senderPrivateKey, input.senderPublicKey);
  const receiver = await importEcdhPublic(input.receiverPublicKey);
  const ecdhBits = await subtle.deriveBits({ name: "ECDH", public: receiver }, sender, 256);
  const ecdh = new Uint8Array(ecdhBits);

  const webPushInfo = concat(
    new TextEncoder().encode("WebPush: info\x00"),
    input.receiverPublicKey,
    input.senderPublicKey,
  );
  const ikm = await hkdf(ecdh, input.authSecret, webPushInfo, 32);

  const cek = await hkdf(ikm, input.salt, new TextEncoder().encode("Content-Encoding: aes128gcm\x00"), 16);
  const nonce = await hkdf(ikm, input.salt, new TextEncoder().encode("Content-Encoding: nonce\x00"), 12);

  const cekKey = await subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const record = concat(input.plaintext, new Uint8Array([0x02]));
  const sealed = await subtle.encrypt(
    { name: "AES-GCM", iv: nonce as BufferSource },
    cekKey,
    record as BufferSource,
  );

  const rsBe = new Uint8Array(4);
  new DataView(rsBe.buffer).setUint32(0, rs, false);
  return concat(input.salt, rsBe, input.senderPublicKey, new Uint8Array(sealed));
}

export interface Aes128gcmDecryptInput {
  /** جسم HTTP المشفر (salt||rs||مفتاح الخادم العام||سجل). */
  body: Uint8Array;
  /** مفتاح الوكيل الخاص (32 بايت) — لفك تشفير متجه RFC في الاختبار. */
  receiverPrivateKey: Uint8Array;
  /** مفتاح الوكيل العام (65 بايت). */
  receiverPublicKey: Uint8Array;
  /** سر المصادقة (16 بايت). */
  authSecret: Uint8Array;
}

/**
 * فك تشفير الجسم (مسار الاختبار حصرًا — متجه RFC 8291 §5): يرجع النص
 * الصريح أو يرمي فشل GCM. ليس في مسار الإنتاج (الخادم يرسل ولا يستقبل).
 */
export async function decryptAes128gcm(input: Aes128gcmDecryptInput): Promise<Uint8Array> {
  if (input.body.length < 16 + 4 + 65 + 1 + 16) throw new Error("aes128gcm: body too short");
  const salt = input.body.slice(0, 16);
  const senderPublic = input.body.slice(20, 85);
  const ciphertext = input.body.slice(85);

  const receiver = await importEcdhPrivate(input.receiverPrivateKey, input.receiverPublicKey);
  const sender = await importEcdhPublic(senderPublic);
  const ecdhBits = await subtle.deriveBits({ name: "ECDH", public: sender }, receiver, 256);
  const ecdh = new Uint8Array(ecdhBits);

  const webPushInfo = concat(
    new TextEncoder().encode("WebPush: info\x00"),
    input.receiverPublicKey,
    senderPublic,
  );
  const ikm = await hkdf(ecdh, input.authSecret, webPushInfo, 32);
  const cek = await hkdf(ikm, salt, new TextEncoder().encode("Content-Encoding: aes128gcm\x00"), 16);
  const nonce = await hkdf(ikm, salt, new TextEncoder().encode("Content-Encoding: nonce\x00"), 12);

  const cekKey = await subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["decrypt"]);
  const opened = await subtle.decrypt(
    { name: "AES-GCM", iv: nonce as BufferSource },
    cekKey,
    ciphertext as BufferSource,
  );
  const record = new Uint8Array(opened);
  if (record[record.length - 1] !== 0x02) throw new Error("aes128gcm: bad record delimiter");
  return record.slice(0, record.length - 1);
}
