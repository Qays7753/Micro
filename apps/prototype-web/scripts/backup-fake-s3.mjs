/**
 * خادم S3 محاكى للاختبارات فقط (أمر النسخ الليلي المشفّر — الأمر الثاني،
 * البند 2): يتحقق من توقيع SigV4 بمعرفة المفتاح الصحيح (فتوقيع خاطئ = 403)،
 * وينفّذ Put/Get/Head/Delete/ListObjectsV2 بترقيم صفحات قابل للضبط، ويمكنه:
 *  - قطع الاتصال على رفع رقم معيّن فما بعده (cutPutsFrom)؛
 *  - رفض المسح بخطأ 500 (failDeletes).
 * السجل `requests` يسجّل كل طلب بما يلزم للتأكد من عدم وجود بيانات وصفية.
 */
import { createServer } from "node:http";
import { signRequestV4 } from "./backup-s3.mjs";

function rawQuery(search) {
  if (!search) return [];
  return search
    .slice(1)
    .split("&")
    .filter(Boolean)
    .map(pair => {
      const index = pair.indexOf("=");
      return index === -1
        ? [decodeURIComponent(pair), ""]
        : [decodeURIComponent(pair.slice(0, index)), decodeURIComponent(pair.slice(index + 1))];
    });
}

/** يفك الترميز مقطعاً مقطعاً (المسار على السلك مرمّز مرة واحدة). */
function rawPath(pathname) {
  return pathname
    .split("/")
    .map(segment => decodeURIComponent(segment))
    .join("/");
}

/**
 * يعيد { store, requests, endpoint, close, manifests } — `store` خريطة
 * "bucket/key" → Buffer، و`manifests` المفاتيح المنتهية بـ/m.
 */
export async function startFakeS3({
  accessKeyId = "test-key-id",
  secretAccessKey = "test-secret",
  pageSize = 1000,
  cutPutsFrom = null,
  failDeletes = false,
} = {}) {
  const store = new Map();
  const requests = [];
  let puts = 0;
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("error", () => {});
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      const url = new URL(request.url, "http://s3.local");
      const raw = rawPath(url.pathname);
      const [, bucket, ...rest] = raw.split("/");
      const key = rest.join("/");
      const body = Buffer.concat(chunks);
      requests.push({
        method: request.method,
        bucket,
        key,
        search: url.search,
        headers: request.headers,
        bytes: body.length,
      });

      const authorization = request.headers.authorization ?? "";
      const signedHeaders = /SignedHeaders=([^,]+)/.exec(authorization)?.[1] ?? "";
      const names = signedHeaders.split(";").filter(Boolean);
      const expected = signRequestV4({
        method: request.method,
        path: raw,
        query: rawQuery(url.search),
        headers: Object.fromEntries(names.map(name => [name, request.headers[name] ?? ""])),
        body: body.length ? body : undefined,
        amzDate: request.headers["x-amz-date"] ?? "",
        region: "auto",
        service: "s3",
        accessKeyId,
        secretAccessKey,
      });
      if (authorization !== expected.authorization) {
        response
          .writeHead(403, { "content-type": "application/xml" })
          .end("<Error><Code>SignatureDoesNotMatch</Code></Error>");
        return;
      }

      if (request.method === "PUT") {
        puts += 1;
        if (cutPutsFrom !== null && puts >= cutPutsFrom) {
          request.socket.destroy();
          return;
        }
        store.set(`${bucket}/${key}`, body);
        response.writeHead(200).end();
        return;
      }
      if (request.method === "DELETE") {
        if (failDeletes)
          return response
            .writeHead(500, { "content-type": "application/xml" })
            .end("<Error><Code>InternalError</Code></Error>");
        store.delete(`${bucket}/${key}`);
        response.writeHead(204).end();
        return;
      }
      if (request.method === "GET" && key === "") {
        const params = new Map(rawQuery(url.search));
        const prefix = `${bucket}/${params.get("prefix") ?? ""}`;
        const token = params.get("continuation-token");
        const all = [...store.keys()].filter(name => name.startsWith(prefix)).sort();
        const start = token ? all.indexOf(`${bucket}/${token}`) + 1 : 0;
        const page = all.slice(start, start + pageSize);
        const truncated = start + pageSize < all.length;
        response
          .writeHead(200, { "content-type": "application/xml" })
          .end(
            `<ListBucketResult><IsTruncated>${truncated}</IsTruncated><NextContinuationToken>${
              truncated ? page.at(-1).slice(bucket.length + 1) : ""
            }</NextContinuationToken>${page
              .map(
                name =>
                  `<Contents><Key>${name.slice(bucket.length + 1)}</Key><Size>${store.get(name).length}</Size></Contents>`,
              )
              .join("")}</ListBucketResult>`,
          );
        return;
      }
      if (request.method === "GET" || request.method === "HEAD") {
        const value = store.get(`${bucket}/${key}`);
        if (!value) return response.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
        response
          .writeHead(200, { "content-length": String(value.length) })
          .end(request.method === "HEAD" ? undefined : value);
        return;
      }
      response.writeHead(400).end();
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    store,
    requests,
    endpoint: `http://127.0.0.1:${server.address().port}`,
    get puts() {
      return puts;
    },
    manifests: () => [...store.keys()].filter(name => name.endsWith("/m")).sort(),
    close: () =>
      new Promise(resolve => {
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}
