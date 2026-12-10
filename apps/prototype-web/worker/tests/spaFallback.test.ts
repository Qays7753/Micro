/**
 * المهمة 6 (10/12/2026) — تنظيف `_redirects` وفحص fallback الـSPA:
 *
 * قاعدة `/* /index.html 200` كانت ترفضها Cloudflare Pages كحلقة لا نهائية
 * وتتجاهلها (السبب الرئيسي لفشل فحص Pages كان خارج المستودع وأصلحه المنسق
 * Manus بتعطيل نشر preview). أُزيلت القاعدة لأن `_worker.js` في الوضع
 * المتقدم يتولى fallback التنقل بنفسه: يطلب الأصل أولًا، وإن كان 404
 * وكان الطلب تنقّلًا (document/text-html) يخدم `/index.html` بحالة 200.
 *
 * هذا الاختبار يثبت الشرط عبر العامل الحقيقي: فتح رابط داخلي مباشر
 * وتحديثه يعطي 200 ويفتح الصفحة الصحيحة (index.html) — بلا أي `_redirects`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "client", "public");

function navigation(pathname: string): Promise<Response> {
  return worker.fetch(pathname, {
    headers: { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" },
  });
}

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

describe("المهمة 6 — fallback الـSPA بدون _redirects", () => {
  it("قاعدة /* /index.html 200 غائبة من الشجرة (لا حلقة لا نهائية ولا تجاهل صامت)", () => {
    const redirects = path.join(PUBLIC_DIR, "_redirects");
    if (!existsSync(redirects)) return;
    const content = readFileSync(redirects, "utf8");
    expect(content.includes("/* /index.html 200")).toBe(false);
    expect(content.trim()).toBe("");
  });

  it("فتح رابط داخلي مباشر وتحديثه يعطي 200 ويفتح الصفحة الصحيحة", async () => {
    for (const pathname of ["/delivery", "/settings", "/admin/settings", "/v2/bookings/123"]) {
      const response = await navigation(pathname);
      expect(response.status, pathname).toBe(200);
      const html = await response.text();
      expect(html, pathname).toContain("<title>Micro</title>");
      expect(html, pathname).not.toContain("not-found");
    }
  });

  it("الطلب غير التنقلي لا يحصل على fallback الـSPA (404 صادق للأصول غير الموجودة)", async () => {
    const response = await worker.fetch("/delivery", {
      headers: { accept: "application/json" },
    });
    expect(response.status).toBe(404);
  });

  it("الجذر يخدم index.html مباشرةً بلا أي _redirects", async () => {
    const response = await navigation("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>Micro</title>");
  });
});
