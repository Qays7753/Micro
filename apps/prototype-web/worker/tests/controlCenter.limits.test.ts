/**
 * مركز التحكم (أمر 2/1/2027) — البند 6: الحدود.
 *  - كل حدّ معروض في المركز له قارئ حيّ في الكود (لا مفتاح بلا فعل): حقول
 *    rate.limits الخمسة التي تُقرأ فعلاً، وقيم mk_settings السبع التي تُقرأ
 *    فعلاً؛ والمفتاحان غير المقروءين و18 صفاً قديماً لا يظهران.
 *  - افتراضيات حدود السوق تساوي قيم الترحيلات المزروعة (سلوك اليوم).
 *  - قيمة خارج المدى الآمن يرفضها الخادم (400)، والقيمة المغيّرة تعمل في
 *    الطلب التالي (حد الصور يُطبّق فوراً؛ وقرّاء السوق يرجعون القيمة الجديدة).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance, workerRoot } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";
import {
  CONTROL_SETTINGS,
  exposedControlSettings,
  RATE_LIMIT_KEYS,
} from "../application/controlCenter/registry.ts";
import { readActiveListingsLimit } from "../domain/marketVendorProfile.ts";
import { readMarketSettings, readTrustSettings } from "../domain/marketSettings.ts";

const ADMIN_EMAIL = "cc-limits-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;

const READ_METHOD = new Set(["GET", "HEAD"]);

function putPath(key: string, field?: string): string {
  return `/api/admin/settings/${key}${field === undefined ? "" : `?field=${field}`}`;
}

async function putAdmin(
  key: string,
  field: string | undefined,
  value: unknown,
  expected: unknown,
): Promise<Response> {
  return worker.fetch(putPath(key, field), {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: adminCookie,
    },
    body: JSON.stringify({ value, expected, reason: "فحص الحدود" }),
  });
}

/** ملفات الخادم المصدرية بلا الاختبارات والقائمة نفسها. */
function workerSourceFiles(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "tests" || entry.name === "migrations-pg" || entry.name === "migrations") continue;
        walk(full);
      } else if (/\.(ts|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
        out.push({ file: path.relative(workerRoot, full), text: readFileSync(full, "utf8") });
      }
    }
  };
  walk(workerRoot);
  return out;
}

const MIGRATIONS_DIR = path.join(workerRoot, "db", "migrations-pg");

/** ما تزرعه الترحيلات في mk_settings: المفتاح → القيمة النصية كما كُتبت. */
function seededMarketSettings(): Map<string, string> {
  const seeds = new Map<string, string>();
  for (const file of readdirSync(MIGRATIONS_DIR).filter(name => name.endsWith(".sql"))) {
    for (const match of readFileSync(path.join(MIGRATIONS_DIR, file), "utf8").matchAll(
      /INTO mk_settings \(key, value\) VALUES \('([^']+)', '([^']*)'/g,
    )) {
      seeds.set(match[1]!, match[2]!);
    }
  }
  return seeds;
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (await signInAs(worker, { sub: "cc-limits-admin", email: ADMIN_EMAIL, name: "مدير الحدود" }))
    .cookieHeader;
  userCookie = (
    await signInAs(worker, { sub: "cc-limits-user", email: "cc-limits-user@example.test", name: "مستخدم" })
  ).cookieHeader;
  void READ_METHOD;
});

afterAll(async () => {
  await worker.close();
});

describe("مركز التحكم — البند 6: الحدود", () => {
  it("كل حدّ معروض له قارئ حيّ في كود الخادم، وكل قارئ حيّ معروض", () => {
    const sources = workerSourceFiles().filter(source => !source.file.includes("controlCenter/"));
    const all = sources.map(source => source.text).join("\n");
    const shown = exposedControlSettings(CONTROL_SETTINGS);
    const rateFields = shown.filter(setting => setting.key === "rate.limits").map(setting => setting.field!);
    const mkKeys = shown.filter(setting => setting.store === "mk").map(setting => setting.key);

    /* rate.limits: الحقول الخمسة المقروءة فعلاً — دون submissionsPerDay وreportsPerDay. */
    expect(rateFields.sort()).toEqual([
      "authStartsPerMinute",
      "deliveryWritesPer10Min",
      "guestReadsPerMinute",
      "imagesPerDay",
      "marketWritesPerMinute",
    ]);
    for (const field of rateFields) {
      expect(new RegExp(`\\.${field}\\b`).test(all), field).toBe(true);
    }
    for (const unread of ["submissionsPerDay", "reportsPerDay"]) {
      expect(rateFields).not.toContain(unread);
      /* لا قارئ لها خارج تعريف النوع والقائمة القديمة (ratelimit.ts يعرفها في الواجهة فقط). */
      const readers = sources.filter(source => new RegExp(`\\.${unread}\\b`).test(source.text));
      expect(readers.map(source => source.file)).toEqual([]);
    }
    /* mk_settings: القيم السبع المقروءة فقط؛ والصف القديم غير المقروء لا يظهر. */
    expect(mkKeys.sort()).toEqual([
      "market.active_listings_limit",
      "market.contact_daily_distinct_vendors",
      "market.reachability_after_ms",
      "market.similar_limit",
      "market.trust.accepted_listings",
      "market.trust.no_proven_report_days",
      "market.view_count_window_days",
    ]);
    for (const key of mkKeys) {
      const readers = sources.filter(source => source.text.includes(`"${key}"`));
      expect(readers.length, key).toBeGreaterThan(0);
    }
    /* كل مفتاح mk_settings يقرأه الكود الحيّ معروض، إلا طابع آخر تشغيل (ليس حداً):
     * المفاتيح في الملفات التي تقرأ من mk_settings فعلاً. */
    const readKeys = new Set<string>();
    for (const source of sources.filter(file => file.text.includes("FROM mk_settings"))) {
      for (const match of source.text.matchAll(/"(market\.[a-z_.]+)"/g)) readKeys.add(match[1]!);
    }
    readKeys.delete("market.freshness.last_run_at");
    expect([...readKeys].sort()).toEqual(mkKeys.sort());
  });

  it("الصفوف القديمة في mk_settings التي لا يقرأها كود لا تظهر في المركز", () => {
    const seeds = new Set(seededMarketSettings().keys());
    expect(seeds.size).toBeGreaterThanOrEqual(25);
    const shown = new Set(exposedControlSettings(CONTROL_SETTINGS).map(setting => setting.key));
    const unread = [...seeds].filter(key => !shown.has(key));
    /* 18 صفاً قديماً + طابع آخر تشغيل لا يقرأ كحدّ + المفاتيح السبعة الحيّة معروضة. */
    expect(unread.length).toBe(seeds.size - 7);
    for (const key of unread) expect(shown.has(key)).toBe(false);
  });

  it("افتراضيات حدود السوق في القائمة تساوي قيم الترحيلات المزروعة (سلوك اليوم)", () => {
    const seeds = seededMarketSettings();
    for (const setting of exposedControlSettings(CONTROL_SETTINGS).filter(s => s.store === "mk")) {
      /* القيمة تُخزَّن بوحدة الكود (الملي ثانية للمهلة) وتُعرض بوحدة المالك (الثواني). */
      expect(Number(seeds.get(setting.key)), setting.key).toBe(
        Number(setting.default) * (setting.scale ?? 1),
      );
    }
  });

  it("قيمة خارج المدى الآمن يرفضها الخادم (400) ولا تتغير القيمة", async () => {
    const images = await apiGet(worker, adminCookie, "/api/admin/settings/rate.limits?field=imagesPerDay");
    const current = ((await images.json()) as { value: unknown }).value;
    expect((await putAdmin("rate.limits", "imagesPerDay", 4, current)).status).toBe(400);
    expect((await putAdmin("rate.limits", "imagesPerDay", 1001, current)).status).toBe(400);
    expect((await putAdmin("rate.limits", "imagesPerDay", 5.5, current)).status).toBe(400);
    expect((await putAdmin("market.similar_limit", undefined, 0, 10)).status).toBe(400);
    expect((await putAdmin("market.similar_limit", undefined, 51, 10)).status).toBe(400);
    expect((await putAdmin("market.reachability_after_ms", undefined, 4, 30)).status).toBe(400);
    const after = (await (await apiGet(worker, adminCookie, "/api/admin/settings")).json()) as {
      settings: Array<{ key: string; field: string | null; value: unknown }>;
    };
    expect(after.settings.find(s => s.key === "rate.limits" && s.field === "imagesPerDay")?.value).toBe(
      current,
    );
    expect(after.settings.find(s => s.key === "market.similar_limit")?.value).toBe(10);
  });

  it("القيمة المغيّرة تعمل في الطلب التالي: حد الصور 5 → الصورة السادسة 429", async () => {
    const current = (
      (await (
        await apiGet(worker, adminCookie, "/api/admin/settings/rate.limits?field=imagesPerDay")
      ).json()) as { value: unknown }
    ).value;
    const changed = await putAdmin("rate.limits", "imagesPerDay", 5, current);
    expect(changed.status).toBe(200);
    for (let index = 1; index <= 5; index += 1) {
      const upload = await worker.fetch("/api/media?purpose=project_photo", {
        method: "POST",
        headers: {
          "content-type": "image/png",
          origin: worker.origin,
          "x-micro-api": "1",
          cookie: userCookie,
        },
        body: pngBytes([index, 1, 2, 3]),
      });
      expect(upload.status, `upload ${index}`).not.toBe(429);
    }
    const sixth = await worker.fetch("/api/media?purpose=project_photo", {
      method: "POST",
      headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie: userCookie },
      body: pngBytes([9, 9, 9, 9]),
    });
    expect(sixth.status).toBe(429);
  });

  it("قيمة سوقية مغيّرة ترجعها القرّاء الحيّة في القراءة التالية (بلا تخزين مؤقت)", async () => {
    /* عتاد الاختبار يفرغ mk_settings عند البدء (كما تفعل اختبارات السوق الأخرى:
     * تُزرع البذور أولاً بقيم الترحيل نفسها). */
    const db = await rawDb(worker);
    for (const [key, value] of seededMarketSettings()) {
      await db
        .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
        .bind(key, value)
        .run();
    }
    const similar = await putAdmin("market.similar_limit", undefined, 3, 10);
    expect(similar.status).toBe(200);
    const trust = await putAdmin("market.trust.accepted_listings", undefined, 5, 3);
    expect(trust.status).toBe(200);
    const active = await putAdmin("market.active_listings_limit", undefined, 20, 50);
    expect(active.status).toBe(200);
    expect((await readMarketSettings(db)).similarLimit).toBe(3);
    expect((await readTrustSettings(db)).requiredAcceptedListings).toBe(5);
    expect(await readActiveListingsLimit(db)).toBe(20);
    /* الملي ثانية تُدخل بالثواني (المهلة 30 ثانية) وتُخزَّن بالملي ثانية كما يقرأها الكود. */
    const reach = await putAdmin("market.reachability_after_ms", undefined, 45, 30);
    expect(reach.status).toBe(200);
    expect((await readMarketSettings(db)).reachabilityAfterMs).toBe(45_000);
  });

  it("الكائن القديم rate.limits ما زال يُقبل كما كان (المفاتيح السبعة الجزئية)", async () => {
    const currentWhole = (
      (await (await apiGet(worker, adminCookie, "/api/admin/settings/rate.limits")).json()) as {
        value: unknown;
      }
    ).value;
    const legacy = await worker.fetch("/api/admin/settings/rate.limits", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({
        value: { submissionsPerDay: 10, reportsPerDay: 5, imagesPerDay: 5 },
        expected: currentWhole,
        reason: "الشكل القديم",
      }),
    });
    expect(legacy.status).toBe(200);
    expect(RATE_LIMIT_KEYS.length).toBe(7);
  });
});
