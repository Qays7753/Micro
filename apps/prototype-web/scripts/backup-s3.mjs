/**
 * الولوج إلى وعاء R2 عبر S3 API بتوقيع AWS Signature Version 4 — ملف واحد
 * على Node فقط (fetch وcrypto المدمجان، بلا أي مكتبة).
 *
 * أمر النسخ الليلي المشفّر (الوكيل 2 — الأمر الثاني، البند 2، 2/1/2027).
 *
 *  - `signRequestV4` توقيع عام (طريقة، مسار خام، استعلام خام، ترويسات، جسم)
 *    يُختبر مقابل مجموعة اختبارات AWS المنشورة (backup-s3.test.mjs).
 *  - `createS3Bucket` يعيد كائناً بشكل ما تستعمله وحدات النسخ (`BackupBucket`
 *    للوعاء الهدف و`get` لوعاء الصور): put/get/head/list/delete، بأسلوب
 *    path-style (`/<bucket>/<key>`)، وقائمة تُترجم إلى صفحات (`cursor` هو
 *    NextContinuationToken) فلا يهم أن يتجاوز الوعاء صفحة واحدة.
 *  - كل طلب idempotent (نفس المفتاح ونفس البايتات) فيُعاد عند خطأ شبكة أو
 *    استجابة 5xx/429 — إعادة محاولة بعد نتيجة رفع غير واضحة تكتب فوق المفتاح
 *    نفسه بايتات صحيحة، ولا تُنشئ نسخة ثانية.
 *  - الخطأ يحمل اسم العملية ورقم الحالة ورمز S3 فقط — لا مفتاح ولا عنوان في
 *    رسائله.
 */
import { createHash, createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

/** SHA-256 لجسم فارغ — ثابت S3 للطلبات بلا جسم. */
export const EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** ترميز URI according to SigV4: كل ما ليس `A-Za-z0-9-._~` يُرمّز؛ `/` في مسار يبقى. */
export function uriEncode(value, keepSlash = false) {
  // encodeURIComponent تترك !'()* بلا ترميز، وSigV4 يرمّزها.
  const encoded = encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replace(/%2F/gi, "/") : encoded;
}

/** وقت بالصيغة ISO8601 الأساسية التي يوقع بها: 20150830T123600Z. */
export function amzDateOf(milliseconds) {
  return new Date(milliseconds).toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function hmacSha256(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

export function signingKey(secretAccessKey, date, region, service) {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, date);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

function compareBytes(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * يوقّع طلباً واحداً ويعيد ترويسة Authorization كاملة وقيمة x-amz-content-sha256.
 * `path` و`query` خامان (غير مرمّزين) والتوقيع يرمّزهما كما يشترط SigV4؛ وكل
 * ترويسة تُمرَّر تُوقَّع (الأسماء صغيرة، القيم مقصوصة ومسافاتها المتتالية مدمجة).
 */
export function signRequestV4({
  method,
  path,
  query = [],
  headers,
  body,
  amzDate,
  region,
  service,
  accessKeyId,
  secretAccessKey,
}) {
  const payloadHash = sha256Hex(body ?? new Uint8Array(0));
  const names = Object.keys(headers)
    .map(name => name.toLowerCase())
    .sort(compareBytes);
  const canonicalHeaders = names
    .map(name => `${name}:${String(headers[name]).trim().replace(/\s+/g, " ")}\n`)
    .join("");
  const signedHeaders = names.join(";");
  const canonicalQuery = query
    .map(([name, value]) => [uriEncode(name), uriEncode(value)])
    .sort((left, right) => compareBytes(left[0], right[0]) || compareBytes(left[1], right[1]))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const canonicalPath =
    path === "" || path === "/"
      ? "/"
      : path
          .split("/")
          .map(segment => uriEncode(segment))
          .join("/");
  const canonicalRequest = [
    method,
    canonicalPath,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(secretAccessKey, date, region, service))
    .update(stringToSign)
    .digest("hex");
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    payloadHash,
  };
}

/** خطأ من S3: العملية ورقم الحالة ورمز الخطأ فقط. */
export class S3RequestError extends Error {
  constructor(operation, status, code) {
    super(`S3 ${operation} failed: HTTP ${status}${code ? ` ${code}` : ""}`);
    this.name = "S3RequestError";
    this.operation = operation;
    this.status = status;
    this.code = code;
  }
}

function xmlDecode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, digits) => String.fromCodePoint(Number(digits)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** عناصر `<tag>…</tag>` داخل نص XML واحد (يُستعمل لجزء محدود من الاستجابة). */
function xmlElements(xml, tag) {
  const pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  return [...xml.matchAll(pattern)].map(match => xmlDecode(match[1]));
}

function errorCodeOf(xml) {
  const code = xmlElements(xml, "Code")[0];
  return typeof code === "string" && /^[\w.-]{1,64}$/.test(code) ? code : "";
}

function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new TextEncoder().encode(String(value));
}

const RETRIABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/**
 * وعاء بشكل ما تستعمله وحدات النسخ. `endpoint` أصل R2 مثل
 * `https://<account>.r2.cloudflarestorage.com` بلا اسم الوعاء.
 */
export function createS3Bucket({
  endpoint,
  accessKeyId,
  secretAccessKey,
  bucket,
  region = "auto",
  service = "s3",
  fetch = globalThis.fetch,
  now = Date.now,
  retries = 3,
  retryDelay = milliseconds => sleep(milliseconds),
  timeoutMs = 60_000,
}) {
  const base = new URL(endpoint);
  const host = base.host;

  async function request(operation, method, key, { query = [], body, allowed }, attempt = 0) {
    const bodyBytes = body === undefined ? undefined : bytesOf(body);
    const payloadHash = bodyBytes ? sha256Hex(bodyBytes) : EMPTY_PAYLOAD_SHA256;
    const amzDate = amzDateOf(now());
    // المسار في الطلب وفي التوقيع واحد: مقاطع خام تُرمّز مرة واحدة.
    const path = `/${bucket}/${key}`;
    const encodedQuery = query.map(([name, value]) => [uriEncode(name), uriEncode(value)]);
    const { authorization } = signRequestV4({
      method,
      path,
      query,
      headers: { host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate },
      body: bodyBytes,
      amzDate,
      region,
      service,
      accessKeyId,
      secretAccessKey,
    });
    const url = new URL(base.toString());
    url.pathname = path
      .split("/")
      .map(segment => uriEncode(segment))
      .join("/");
    url.search = encodedQuery.map(([name, value]) => `${name}=${value}`).join("&");
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: { "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash, authorization },
        body: bodyBytes,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < retries) {
        await retryDelay(500 * 2 ** attempt);
        return request(operation, method, key, { query, body, allowed }, attempt + 1);
      }
      throw new S3RequestError(operation, 0, error instanceof Error ? error.name : "network");
    }
    if (RETRIABLE_STATUS.has(response.status) && attempt < retries) {
      await response.arrayBuffer().catch(() => undefined);
      await retryDelay(500 * 2 ** attempt);
      return request(operation, method, key, { query, body, allowed }, attempt + 1);
    }
    if (!allowed.includes(response.status)) {
      const xml = method === "HEAD" ? "" : await response.text().catch(() => "");
      throw new S3RequestError(operation, response.status, errorCodeOf(xml));
    }
    return response;
  }

  return {
    async put(key, value) {
      await request("PutObject", "PUT", key, { body: bytesOf(value), allowed: [200] });
    },
    /** كجسم R2Bucket: `{ body }` قابل للقراءة، أو null إن لم يوجد العنصر. */
    async get(key) {
      const response = await request("GetObject", "GET", key, { allowed: [200, 404] });
      return response.status === 404 ? null : { body: response.body };
    },
    async head(key) {
      const response = await request("HeadObject", "HEAD", key, { allowed: [200, 404] });
      if (response.status === 404) return null;
      const size = Number(response.headers.get("content-length"));
      return { size: Number.isFinite(size) ? size : 0 };
    },
    async list({ prefix = "", cursor, limit = 1000 } = {}) {
      const query = [
        ["list-type", "2"],
        ["max-keys", String(limit)],
        ...(prefix ? [["prefix", prefix]] : []),
        ...(cursor ? [["continuation-token", cursor]] : []),
      ];
      const response = await request("ListObjectsV2", "GET", "", { query, allowed: [200] });
      const xml = await response.text();
      const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(match => {
        const [key, size] = [xmlElements(match[1], "Key")[0], xmlElements(match[1], "Size")[0]];
        return { key, size: Number(size) };
      });
      const truncated = xmlElements(xml, "IsTruncated")[0] === "true";
      const next = xmlElements(xml, "NextContinuationToken")[0];
      return { objects, truncated, cursor: truncated && typeof next === "string" ? next : undefined };
    },
    async delete(key) {
      await request("DeleteObject", "DELETE", key, { allowed: [204, 200] });
    },
  };
}
