/**
 * تشفير النسخ — بند 2 من أمر النسخ الليلي المشفّر (الوكيل 2، 1/1/2027).
 *
 * WebCrypto فقط، ويشغّله العامل (workerd) وسكربت الاستعادة (Node) بالكود
 * نفسه:
 *
 *  - **مفتاح بيانات جديد AES-256-GCM لكل نسخة** (32 بايت عشوائية)؛ كل جزء
 *    يُشفّر به بمتجه ابتداء (IV) عشوائي خاص به، فلا يُعاد استخدام IV مع
 *    المفتاح أبداً.
 *  - مفتاح البيانات **مغلَّف بمفتاح RSA-OAEP (SHA-256) عام** يأتي من
 *    `BACKUP_PUBLIC_KEY`؛ المفتاح الخاص لا يوجد على الخادم أبداً، فهو على
 *    آلة المالك وحدها (سكربت backup-keygen.mjs يولّد الزوج هناك).
 *  - الغلاف المخزّن لكل عنصر: `MBK1` + طول الترويس + الترويس (JSON واضح:
 *    الخوارزميات وبصمة المفتاح العام والمفتاح المغلَّف والمتجه) + النص
 *    المشفّر + وسم GCM. الترويس **بيانات موثّقة (AAD)**: تغيير بايت واحد
 *    فيها أو في النص المشفّر أو في الوسم يُكتشف عند فك التشفير.
 *  - ما يُعرف بدون المفتاح الخاص: أحجام العناصر وأوقاتها وأسماء مواضعها
 *    في الوعاء (وهي أرقام لا أسماء). لا اسم جدول ولا قيمة ولا اسم صورة
 *    ولا نوع محتوى؛ ومحتوى كل جزء يُتحقق منه ببصمته في البيان بعد فك التشفير.
 *
 * الضغط بـCompressionStream القياسي (gzip) قبل التشفير؛ والبصمة SHA-256
 * على النص غير المضغوط لتتحقق الاستعادة من المحتوى بعد فك الضغط.
 */

export const BACKUP_MAGIC = "MBK1";
export const DATA_KEY_BYTES = 32;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const HEADER_MAX_BYTES = 64 * 1024;
/** طول بصمة الترويس المشفّرة داخل النص — ربط صريح لا يعتمد على AAD. */
export const HEADER_BINDING_BYTES = 32;

/**
 * ترويس العنصر — واضحة النص لكن موثّقة بوسم GCM. فيها الخوارزميات وبصمة
 * المفتاح العام والمفتاح المغلَّف ومتجه الابتداء فقط: لا اسم ولا معرّف
 * محتوى. نوع العنصر (جزء/بيان/صورة) يعرف من موضعه في الوعاء، ومحتوى كل
 * جزء يُتحقق منه عند الاستعادة ببصمته في البيان، فلا حاجة إلى أي شيء
 * آخر في الترويس.
 */
export interface BackupObjectHeader {
  v: 1;
  alg: "A256GCM";
  wrap: "RSA-OAEP-256";
  /** بصمة المفتاح العام (SHA-256 لـSPKI) — أي مفتاح يفك هذا العنصر. */
  kid: string;
  /** مفتاح البيانات مغلَّفاً بـRSA-OAEP، base64. */
  wrapped: string;
  /** متجه الابتداء base64 — عشوائي لكل عنصر. */
  iv: string;
}

export type BackupCryptoErrorCode = "bad_magic" | "bad_header" | "bad_tag" | "wrong_key" | "bad_format";

export class BackupCryptoError extends Error {
  // حقل معلن صراحة (لا خصائص معاملات) لتعمل الوحدة بإزالة الأنواع في Node.
  readonly code: BackupCryptoErrorCode;

  constructor(code: BackupCryptoErrorCode, detail: string) {
    super(`backup crypto: ${code} (${detail})`);
    this.name = "BackupCryptoError";
    this.code = code;
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function base64Decode(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await sha256(bytes);
  let hex = "";
  for (const byte of digest) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** مفتاح بيانات جديد — يُستدعى مرة لكل نسخة. */
export async function createDataKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

/** يستورد المفتاح العام من PEM (قيمة BACKUP_PUBLIC_KEY كما هي). */
export async function importBackupPublicKey(pem: string): Promise<CryptoKey> {
  const body = pemBody(pem, "PUBLIC KEY");
  return crypto.subtle.importKey(
    "spki",
    base64Decode(body) as BufferSource,
    { name: "RSA-OAEP", hash: "SHA-256" },
    // عام وأصلاً معلَن: قابل للتصدير لنحسب بصمته (kid) منه.
    true,
    ["encrypt", "wrapKey"],
  );
}

/** يستورد المفتاح الخاص من PEM — على آلة المالك فقط. */
export async function importBackupPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pemBody(pem, "PRIVATE KEY");
  return crypto.subtle.importKey(
    "pkcs8",
    base64Decode(body) as BufferSource,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["decrypt", "unwrapKey"],
  );
}

function toPem(label: "PUBLIC KEY" | "PRIVATE KEY", der: Uint8Array): string {
  const body = base64(der).replace(/(.{64})/g, "$1\n");
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}

/**
 * يولّد زوج RSA-OAEP (SHA-256) جديد — **على آلة المالك فقط** (سكربت
 * backup-keygen.mjs). 4096بت افتراضياً؛ لا يقل عن 3072.
 */
export async function generateBackupKeyPair(
  bits: 3072 | 4096 = 4096,
): Promise<{ privatePem: string; publicPem: string; kid: string }> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["encrypt", "decrypt"],
  );
  const publicPem = toPem(
    "PUBLIC KEY",
    new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
  );
  const privatePem = toPem(
    "PRIVATE KEY",
    new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)),
  );
  return { privatePem, publicPem, kid: await keyIdOf(await importBackupPublicKey(publicPem)) };
}

/** بصمة المفتاح العام — تُكتب في كل ترويس ليعرف المستعيد أي مفتاح يلزم. */
export async function keyIdOf(publicKey: CryptoKey): Promise<string> {
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", publicKey));
  return (await sha256Hex(spki)).slice(0, 32);
}

function pemBody(pem: string, label: "PUBLIC KEY" | "PRIVATE KEY"): string {
  const match = new RegExp(`-----BEGIN ${label}-----([A-Za-z0-9+/=\\s]+)-----END ${label}-----`).exec(pem);
  if (!match?.[1]) throw new BackupCryptoError("bad_format", `not a ${label.toLowerCase()} PEM`);
  return match[1].replaceAll(/\s+/g, "");
}

/** يغلّف مفتاح البيانات بالمفتاح العام: RSA-OAEP على «MBK1» + المفتاح. */
export async function wrapDataKey(publicKey: CryptoKey, dataKey: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", dataKey));
  if (raw.length !== DATA_KEY_BYTES) throw new BackupCryptoError("bad_format", "data key length");
  const wrapped = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    concatBytes(utf8(BACKUP_MAGIC), raw) as BufferSource,
  );
  return base64(new Uint8Array(wrapped));
}

/** يفك غلاف مفتاح البيانات بالمفتاح الخاص ويتحقق من بادئة الغلاف. */
export async function unwrapDataKey(privateKey: CryptoKey, wrapped: string): Promise<CryptoKey> {
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: "RSA-OAEP" },
      privateKey,
      base64Decode(wrapped) as BufferSource,
    );
  } catch {
    throw new BackupCryptoError("wrong_key", "wrapped key does not open with this private key");
  }
  const bytes = new Uint8Array(plaintext);
  const prefix = utf8(BACKUP_MAGIC);
  if (
    bytes.length !== prefix.length + DATA_KEY_BYTES ||
    !bytes.subarray(0, prefix.length).every((b, i) => b === prefix[i])
  ) {
    throw new BackupCryptoError("bad_format", "wrapped key shape");
  }
  return crypto.subtle.importKey(
    "raw",
    bytes.subarray(prefix.length) as BufferSource,
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"],
  );
}

export interface SealInput {
  dataKey: CryptoKey;
  /** ناتج wrapDataKey — نفسه في كل عنصر من عناصر النسخة. */
  wrapped: string;
  kid: string;
  plaintext: Uint8Array;
}

/** الترويس كما تُخزّن — حقول ثابتة لا مكان فيها لأي نص من المحتوى. */
export function headerOf(input: SealInput, ivBase64: string): BackupObjectHeader {
  return { v: 1, alg: "A256GCM", wrap: "RSA-OAEP-256", kid: input.kid, wrapped: input.wrapped, iv: ivBase64 };
}

/** يشفّر عنصراً واحداً بالغلاف الكامل. */
export async function sealObject(input: SealInput): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const headerBytes = utf8(JSON.stringify(headerOf(input, base64(iv))));
  const lengthBytes = new Uint8Array(4);
  new DataView(lengthBytes.buffer).setUint32(0, headerBytes.length, false);
  const aad = concatBytes(utf8(BACKUP_MAGIC), lengthBytes, headerBytes);
  // الترويس مربوطة بالنص المشفّر بطريقتين مستقلتين: تمرَّر كبيانات موثّقة
  // (additionalData) في تشفير GCM، وبصمة SHA-256 لها تُشفَّر مع المحتوى
  // وتُفحص عند الفتح. فأي بايت متغيّر في الترويس يُكتشف ولو لم يتحقق
  // وقت التشغيل من البيانات الموثّقة.
  const bound = concatBytes(await sha256(headerBytes), input.plaintext);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad as BufferSource },
      input.dataKey,
      bound as BufferSource,
    ),
  );
  if (ciphertext.length !== bound.length + TAG_BYTES) {
    throw new BackupCryptoError("bad_format", "ciphertext length");
  }
  return concatBytes(aad, ciphertext);
}

export interface OpenedObject {
  header: BackupObjectHeader;
  plaintext: Uint8Array;
}

/** يقرأ ترويس عنصر دون فك التشفير (ما يُعرف بلا مفتاح). */
export function readHeader(bytes: Uint8Array): BackupObjectHeader {
  const magic = utf8(BACKUP_MAGIC);
  if (
    bytes.length < magic.length + 4 + 1 ||
    !bytes.subarray(0, magic.length).every((b, i) => b === magic[i])
  ) {
    throw new BackupCryptoError("bad_magic", "object does not start with MBK1");
  }
  const length = new DataView(bytes.buffer, bytes.byteOffset + magic.length, 4).getUint32(0, false);
  if (length === 0 || length > HEADER_MAX_BYTES) throw new BackupCryptoError("bad_header", "header length");
  const start = magic.length + 4;
  if (bytes.length < start + length + TAG_BYTES)
    throw new BackupCryptoError("bad_header", "object too short");
  let header: BackupObjectHeader;
  try {
    header = JSON.parse(decoder.decode(bytes.subarray(start, start + length))) as BackupObjectHeader;
  } catch {
    throw new BackupCryptoError("bad_header", "header is not UTF-8 JSON");
  }
  if (
    header.v !== 1 ||
    header.alg !== "A256GCM" ||
    header.wrap !== "RSA-OAEP-256" ||
    typeof header.kid !== "string" ||
    typeof header.wrapped !== "string" ||
    typeof header.iv !== "string"
  ) {
    throw new BackupCryptoError("bad_header", "header fields");
  }
  return header;
}

/**
 * يفك عنصراً: يتحقق أن المفتاح الخاص هو صاحب بصمة الترويس، ويفك غلاف
 * مفتاح البيانات، ويفك التشفير — فيتحقق الوسم على الترويس والنص معاً،
 * فيُكتشف أي بايت متغيّر أو أي مفتاح آخر.
 */
export async function openObject(bytes: Uint8Array, privateKey: CryptoKey): Promise<OpenedObject> {
  const header = readHeader(bytes);
  const dataKey = await unwrapDataKey(privateKey, header.wrapped);
  const magic = utf8(BACKUP_MAGIC);
  const start = magic.length + 4;
  const length = new DataView(bytes.buffer, bytes.byteOffset + magic.length, 4).getUint32(0, false);
  const aad = bytes.subarray(0, start + length);
  const ciphertext = bytes.subarray(start + length);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64Decode(header.iv) as BufferSource,
        additionalData: aad as BufferSource,
        tagLength: TAG_BYTES * 8,
      },
      dataKey,
      ciphertext as BufferSource,
    );
  } catch {
    throw new BackupCryptoError("bad_tag", "authentication failed — a byte changed or another key was used");
  }
  const opened = new Uint8Array(plaintext);
  if (opened.length < HEADER_BINDING_BYTES)
    throw new BackupCryptoError("bad_format", "bound plaintext length");
  const headerDigest = await sha256(bytes.subarray(start, start + length));
  const bound = opened.subarray(0, HEADER_BINDING_BYTES);
  if (!headerDigest.every((byte, index) => byte === bound[index])) {
    throw new BackupCryptoError("bad_tag", "header binding failed — a header byte changed");
  }
  return { header, plaintext: opened.subarray(HEADER_BINDING_BYTES) };
}

/** gzip بالتيار القياسي. */
export async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** فك gzip — الخطأ هنا يعني أن المحتوى ليس gzip (أو تغيّر). */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
