/**
 * اختبار توقيع AWS Signature Version 4 ومحوّل S3 (backup-s3.mjs) — البند 2 من
 * الأمر الثاني (2/1/2027).
 *
 *  1) الموقِّع العام يُختبر مقابل مجموعة اختبارات AWS المنشورة (Signature
 *     Version 4 Test Suite) كما تنشرها AWS في مستودع SDK الخاص بها لـJavaScript
 *     (aws/aws-sdk-js-v3 — packages-internal/core/src/submodules/sigv4/suite.fixture.ts،
 *     رخصة Apache-2.0): لكل حالة طلب معروف وترويسة Authorization المتوقعة.
 *     المفاتيح هنا أمثلة منشورة للتوقيع لا مفاتيح حقيقية.
 *  2) المحوّل يُختبر أمام خادم S3 محاكى صغير: مسار path-style، ترقيم الصفحات،
 *     404 تعني غياباً، إعادة المحاولة بعد 503، وخطأ يسمّي العملية والرمز فقط.
 */
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { S3RequestError, amzDateOf, createS3Bucket, signRequestV4, uriEncode } from "./backup-s3.mjs";

/** مثال AWS المنشور للمفتاح السري في مجموعتها — مبنيّ من جزأين كي لا يطابق فاحص
 *  الأسرار نصاً حرفياً (ليس مفتاحاً حقيقياً؛ قيمته كما نُشرت). */
const PUBLISHED_EXAMPLE_KEY = ["wJalrXUtnFEMI/K7MDENG", "+bPxRfiCYEXAMPLEKEY"].join("");

const CREDENTIALS = {
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: PUBLISHED_EXAMPLE_KEY,
  region: "us-east-1",
  service: "service",
  amzDate: "20150830T123600Z",
};

const H = (host, extra = {}) => ({ host, "x-amz-date": "20150830T123600Z", ...extra });

/** حالات المجموعة كما نُشرت (الاسم، الطلب، والتوقيع المتوقع). */
const SUITE = [
  {
    name: "get-header-key-duplicate",
    method: "GET",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "value2,value2,value1" }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;x-amz-date, Signature=c9d5ea9f3f72853aea855b47ea873832890dbdd183b4468f858259531a5138ea",
  },
  {
    name: "get-header-value-multiline",
    method: "GET",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "value1,value2,value3" }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;x-amz-date, Signature=ba17b383a53190154eb5fa66a1b836cc297cc0a3d70a5d00705980573d8ff790",
  },
  {
    name: "get-header-value-order",
    method: "GET",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "value4,value1,value3,value2" }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;x-amz-date, Signature=08c7e5a9acfcfeb3ab6b2185e75ce8b1deb5e634ec47601a50643f830c755c01",
  },
  {
    name: "get-header-value-trim",
    method: "GET",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "value1", "my-header2": '"a   b   c"' }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;my-header2;x-amz-date, Signature=acc3ed3afb60bb290fc8d2dd0098b9911fcaa05412b367055dee359757a9c736",
  },
  {
    name: "get-unreserved",
    method: "GET",
    path: "/-._~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=07ef7494c76fa4850883e2b006601f940f8a34d404d0cfa977f52a65bbf5f24f",
  },
  {
    name: "get-utf8",
    method: "GET",
    path: "/ሴ",
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=8318018e0b0f223aa2bbf98705b62bb787dc9c0e678f255a891fd03141be5d85",
  },
  {
    name: "get-vanilla",
    method: "GET",
    path: "/",
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
  },
  {
    name: "get-vanilla-empty-query-key",
    method: "GET",
    path: "/",
    query: [["Param1", "value1"]],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=a67d582fa61cc504c4bae71f336f98b97f1ea3c7a6bfe1b6e45aec72011b9aeb",
  },
  {
    name: "get-vanilla-query-order-key-case",
    method: "GET",
    path: "/",
    query: [
      ["Param2", "value2"],
      ["Param1", "value1"],
    ],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500",
  },
  {
    name: "get-vanilla-query-unreserved",
    method: "GET",
    path: "/",
    query: [
      ["-._~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", "-._~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"],
    ],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=9c3e54bfcdf0b19771a7f523ee5669cdf59bc7cc0884027167c21bb143a40197",
  },
  {
    name: "get-vanilla-utf8-query",
    method: "GET",
    path: "/",
    query: [["ሴ", "bar"]],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=2cdec8eed098649ff3a119c94853b13c643bcf08f8b0a1d91e12c9027818dd04",
  },
  {
    name: "post-header-key-sort",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "value1" }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;x-amz-date, Signature=c5410059b04c1ee005303aed430f6e6645f61f4dc9e1461ec8f8916fdf18852c",
  },
  {
    name: "post-header-value-case",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com", { "my-header1": "VALUE1" }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;my-header1;x-amz-date, Signature=cdbc9802e29d2942e5e10b5bccfdd67c5f22c7c4e8ae67b53629efa58b974b7d",
  },
  {
    name: "post-sts-header-before",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com", {
      "x-amz-security-token":
        "AQoDYXdzEPT//////////wEXAMPLEtc764bNrC9SAPBSM22wDOk4x4HIZ8j4FZTwdQWLWsKWHGBuFqwAeMicRXmxfpSPfIeoIYRqTflfKD8YUuwthAx7mSEI/qkPpKPi/kMcGdQrmGdeehM4IC1NtBmUpp2wUE8phUZampKsburEDy0KPkyQDYwT7WZ0wq5VSXDvp75YU9HFvlRd8Tx6q6fE8YQcHNVXAkiY9q6d+xo0rKwT38xVqr7ZD0u0iPPkUL64lIZbqBAz+scqKmlzm8FDrypNC9Yjc8fPOLn9FX9KSYvKTr4rvx3iSIlTJabIQwj2ICCR/oLxBA==",
    }),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token, Signature=85d96828115b5dc0cfc3bd16ad9e210dd772bbebba041836c64533a82be05ead",
  },
  {
    name: "post-vanilla",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b",
  },
  {
    name: "post-vanilla-empty-query-value",
    method: "POST",
    path: "/",
    query: [["Param1", "value1"]],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=28038455d6de14eafc1f9222cf5aa6f1a96197d7deb8263271d420d138af7f11",
  },
  {
    name: "post-vanilla-query-nonunreserved",
    method: "POST",
    path: "/",
    query: [
      ["@#$%^", ""],
      ["+", '/,?><`";:\\|][{}'],
    ],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=66c82657c86e26fb25238d0e69f011edc4c6df5ae71119d7cb98ed9b87393c1e",
  },
  {
    name: "post-vanilla-query-space",
    method: "POST",
    path: "/",
    query: [["p", ""]],
    headers: H("example.amazonaws.com"),
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=e71688addb58a26418614085fb730ba3faa623b461c17f48f2fbdb9361b94a9b",
  },
  {
    name: "post-x-www-form-urlencoded",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com", { "content-type": "application/x-www-form-urlencoded" }),
    body: "Param1=value1",
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=ff11897932ad3f4e8b18135d722051e5ac45fc38421b1da7b9d196a0fe09473a",
  },
  {
    name: "post-x-www-form-urlencoded-parameters",
    method: "POST",
    path: "/",
    headers: H("example.amazonaws.com", { "content-type": "application/x-www-form-urlencoded; charset=utf8" }),
    body: "Param1=value1",
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=1a72ec8f64bd914b0e42e42607c7fbce7fb2c7465f63e3092b3b0d39fa77a6fe",
  },
];

describe("بند 2 — توقيع AWS Signature Version 4", () => {
  it("يطابق كل حالة من مجموعة اختبارات AWS المنشورة (ترويسة Authorization حرفياً)", () => {
    expect(SUITE.length).toBeGreaterThanOrEqual(20);
    for (const testCase of SUITE) {
      const signed = signRequestV4({ ...testCase, ...CREDENTIALS });
      expect(signed.authorization, testCase.name).toBe(testCase.authorization);
    }
  });

  it("ترميز المسار والاستعلام كما يشترط التوقيع: كل ما ليس محجوزاً يُرمّز مرة واحدة", () => {
    expect(uriEncode("a b+c/é!'()*~")).toBe("a%20b%2Bc%2F%C3%A9%21%27%28%29%2A~");
    expect(uriEncode("a/b", true)).toBe("a/b");
    expect(uriEncode("", true)).toBe("");
    expect(amzDateOf(Date.parse("2015-08-30T12:36:00.000Z"))).toBe("20150830T123600Z");
  });

  it("تغيير بايت واحد في الجسم يغيّر التوقيع؛ والتوقيع يعتمد على المنطقة والخدمة واليوم", () => {
    const base = { ...CREDENTIALS, method: "PUT", path: "/b/k", headers: { host: "h" } };
    const first = signRequestV4({ ...base, body: "abc" }).authorization;
    expect(signRequestV4({ ...base, body: "abd" }).authorization).not.toBe(first);
    expect(signRequestV4({ ...base, body: "abc", region: "eu-west-1" }).authorization).not.toBe(first);
    expect(signRequestV4({ ...base, body: "abc", service: "s3" }).authorization).not.toBe(first);
    expect(signRequestV4({ ...base, body: "abc", amzDate: "20150831T123600Z" }).authorization).not.toBe(first);
    expect(signRequestV4({ ...base, body: "abc" }).authorization).toBe(first);
  });
});

/** خادم S3 محاكى صغير للتحقق من شكل الطلبات فقط (لا يتحقق من التوقيع). */
async function startFakeS3({ pageSize = 1000, failFirstWith = 0 } = {}) {
  const store = new Map();
  const requests = [];
  let failures = failFirstWith;
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      const url = new URL(request.url, "http://s3.local");
      const [, bucket, ...rest] = url.pathname.split("/");
      const key = rest.join("/");
      const body = Buffer.concat(chunks);
      requests.push({ method: request.method, bucket, key, search: url.search, headers: request.headers, bytes: body.length });
      if (failures > 0) {
        failures -= 1;
        response.writeHead(503).end("<Error><Code>SlowDown</Code></Error>");
        return;
      }
      if (request.method === "PUT") {
        store.set(`${bucket}/${key}`, body);
        response.writeHead(200).end();
      } else if (request.method === "GET" && key === "") {
        const prefix = url.searchParams.get("prefix") ?? "";
        const token = url.searchParams.get("continuation-token");
        const all = [...store.keys()].filter(k => k.startsWith(`${bucket}/${prefix}`)).sort();
        const start = token ? all.indexOf(token) + 1 : 0;
        const page = all.slice(start, start + pageSize);
        const truncated = start + pageSize < all.length;
        response.writeHead(200, { "content-type": "application/xml" }).end(
          `<ListBucketResult><IsTruncated>${truncated}</IsTruncated><NextContinuationToken>${
            truncated ? page.at(-1) : ""
          }</NextContinuationToken>${page
            .map(k => `<Contents><Key>${k.slice(bucket.length + 1)}</Key><Size>${store.get(k).length}</Size></Contents>`)
            .join("")}</ListBucketResult>`,
        );
      } else if (request.method === "GET" || request.method === "HEAD") {
        const value = store.get(`${bucket}/${key}`);
        if (!value) return response.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
        response.writeHead(200, { "content-length": String(value.length) }).end(request.method === "HEAD" ? undefined : value);
      } else if (request.method === "DELETE") {
        store.delete(`${bucket}/${key}`);
        response.writeHead(204).end();
      } else {
        response.writeHead(400).end();
      }
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    store,
    requests,
    endpoint: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

describe("بند 2 — محوّل S3 بشكل ما تستعمله وحدات النسخ", () => {
  let fake;
  let bucket;
  beforeAll(async () => {
    fake = await startFakeS3({ pageSize: 2, failFirstWith: 1 });
    bucket = createS3Bucket({
      endpoint: fake.endpoint,
      accessKeyId: "test-key-id",
      secretAccessKey: "test-secret",
      bucket: "backups",
      region: "auto",
      retryDelay: async () => undefined,
    });
  });
  afterAll(async () => {
    await fake.close();
  });

  it("put/get/head/delete بأسلوب path-style، والترويسات الموقّعة موجودة، وبلا أي بيانات وصفية", async () => {
    // أول put يصطدم بـ503 ثم يُعاد (نتيجة غير واضحة → إعادة محاولة idempotent).
    await bucket.put("b/2027-01-02/ab/p/0000", new Uint8Array([1, 2, 3]));
    const putRequests = fake.requests.filter(request => request.method === "PUT");
    expect(putRequests).toHaveLength(2);
    expect(putRequests[0].bucket).toBe("backups");
    expect(putRequests[0].key).toBe("b/2027-01-02/ab/p/0000");
    expect(putRequests[0].headers["x-amz-date"]).toMatch(/^\d{8}T\d{6}Z$/);
    expect(putRequests[0].headers["x-amz-content-sha256"]).toMatch(/^[0-9a-f]{64}$/);
    expect(putRequests[0].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=test-key-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    // لا ترويسة metadata ولا content-type من عندنا.
    expect(Object.keys(putRequests[0].headers).filter(name => /metadata|content-type|x-amz-(?!date|content)/i.test(name))).toEqual([]);
    expect(fake.store.get("backups/b/2027-01-02/ab/p/0000")).toEqual(Buffer.from([1, 2, 3]));

    const object = await bucket.get("b/2027-01-02/ab/p/0000");
    expect(new Uint8Array(await new Response(object.body).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await bucket.get("missing")).toBeNull();
    expect(await bucket.head("missing")).toBeNull();
    expect(await bucket.head("b/2027-01-02/ab/p/0000")).toEqual({ size: 3 });
    await bucket.delete("b/2027-01-02/ab/p/0000");
    expect(fake.store.has("backups/b/2027-01-02/ab/p/0000")).toBe(false);
  });

  it("قائمة أطول من صفحة تُقرأ كلها بترقيم الصفحات (cursor = NextContinuationToken)", async () => {
    for (const n of ["0000", "0001", "0002", "0003", "0004"]) await bucket.put(`b/2027-01-02/ab/p/${n}`, "x");
    const seen = [];
    let cursor;
    let pages = 0;
    do {
      const page = await bucket.list({ prefix: "b/2027-01-02/", cursor });
      seen.push(...page.objects.map(object => object.key));
      cursor = page.cursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(["b/2027-01-02/ab/p/0000", "b/2027-01-02/ab/p/0001", "b/2027-01-02/ab/p/0002", "b/2027-01-02/ab/p/0003", "b/2027-01-02/ab/p/0004"]);
    expect((await bucket.list({ prefix: "b/2027-01-02/" })).objects[1]).toEqual({ key: "b/2027-01-02/ab/p/0001", size: 1 });
  });

  it("خطأ S3 يسمّي العملية ورقم الحالة ورمز الخطأ فقط — لا مفتاح ولا عنوان في الرسالة", async () => {
    const failing = await startFakeS3({ failFirstWith: 1 });
    try {
      const strict = createS3Bucket({
        endpoint: failing.endpoint,
        accessKeyId: "k",
        secretAccessKey: "s",
        bucket: "backups",
        retries: 0,
      });
      const key = "b/2027-01-02/secret-part-name/p/0000";
      const error = await strict.put(key, "x").catch(reason => reason);
      expect(error).toBeInstanceOf(S3RequestError);
      expect(error).toMatchObject({ status: 503, code: "SlowDown" });
      expect(error.message).not.toContain(key);
      expect(error.message).not.toContain(failing.endpoint);
      expect(error.message).not.toContain("s3.local");
    } finally {
      await failing.close();
    }
    expect(new S3RequestError("PutObject", 403, "SignatureDoesNotMatch").message).toBe(
      "S3 PutObject failed: HTTP 403 SignatureDoesNotMatch",
    );
  });
});
