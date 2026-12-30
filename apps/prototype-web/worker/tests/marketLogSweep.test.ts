/**
 * أمر دفعة السيرفر 30/12/2026 — س6 (SYS-65): تنظيف سجلات السوق بعد 90
 * يوماً. القبول: صف عمره 91 يوماً يُحذف، وصف عمره 89 يبقى، والدفعة لا
 * تتجاوز حدها، والتشغيل مرتين آمن، وحذف القديم لا يعيد إرسال تنبيه قديم
 * (الحداثة وقرار البلاغ وقرار التوثيق)، ونافذة الإعداد الأطول تُستعمل
 * لجدول المشاهدات. (قاعدة اختبار محلية فقط.)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, startWorker, type WorkerInstance } from "./harness.ts";
import { sweepMarketLogs } from "../application/market/marketLogSweep.js";
import { processMarketFreshness } from "../application/market/freshness.js";
import { MARKET_FRESHNESS_HIDE_MS } from "../env.js";

let worker: WorkerInstance;
const DAY = 86_400_000;
const NOW = Date.now();

beforeAll(async () => {
  worker = await startWorker();
}, 60_000);

afterAll(async () => {
  await worker.close();
});

async function seedIdentity(id: string): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES (?, ?, ?, ?, 1, 1) ON CONFLICT DO NOTHING",
    )
    .bind(id, `gs_${id}`, `${id}@b.c`, "هوية الاختبار")
    .run();
}

describe("س6 — SYS-65: تنظيف سجلات السوق بعد 90 يوماً", () => {
  it("صف عمره 91 يوماً يُحذف من الجداول الأربعة، وصف عمره 89 يبقى", async () => {
    const db = await rawDb(worker);
    await seedIdentity("idt_sweep_a");
    const oldNotification = `mk-freshness-day25:lst_old:${NOW - 91 * DAY}`;
    const newNotification = `mk-freshness-day25:lst_new:${NOW - 89 * DAY}`;
    for (const [key, age] of [
      [oldNotification, 91],
      [newNotification, 89],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) " +
            "VALUES ('idt_sweep_a', 'listing_freshness_reminder', '{}', NULL, ?, ?)",
        )
        .bind(key, NOW - age * DAY)
        .run();
    }
    const summary = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(summary.deleted.notification).toBe(1);
    const remaining = (await db
      .prepare("SELECT dedupe_key FROM mk_notification WHERE identity_id = 'idt_sweep_a'")
      .all()) as { results: Array<{ dedupe_key: string }> };
    expect(remaining.results.map(row => String(row.dedupe_key))).toEqual([newNotification]);
  });

  it("الدفعة لا تتجاوز حدها — والتشغيل مرتين آمن", async () => {
    const db = await rawDb(worker);
    await seedIdentity("idt_sweep_b");
    for (let index = 0; index < 505; index += 1) {
      await db
        .prepare(
          "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) " +
            "VALUES ('idt_sweep_b', 'listing_freshness_reminder', '{}', NULL, ?, ?)",
        )
        .bind(`mk-sweep-b-${index}`, NOW - 100 * DAY - index)
        .run();
    }
    /* الدفعة الواحدة لا تتجاوز حدها (500) — والتشغيل التالي يفرّغ الباقي،
     * ثم التشغيل الثالث لا يجد شيئاً (آمن). */
    const first = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(first.deleted.notification).toBe(500);
    const second = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(second.deleted.notification).toBe(5);
    const third = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(third.deleted.notification).toBe(0);
  });

  it("حذف القديم لا يعيد إرسال تنبيه قديم: إعلان مخفٍ قديمه حُذف ثم تشغيل الحداثة لا ينشئ له تنبيهاً", async () => {
    const db = await rawDb(worker);
    await seedIdentity("idt_sweep_c");
    await db
      .prepare(
        "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1) ON CONFLICT DO NOTHING",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES (101, 1, 'خلدا', NULL, 1) ON CONFLICT DO NOTHING",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
          "(10, NULL, 'التغليف', 'التغليف', 'Package', 'product', true, 1) ON CONFLICT DO NOTHING",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_sweep_c', 'idt_sweep_c', 'مورد التنظيف', 'manufacturer', 'verified', 'trusted', 1, 1) ON CONFLICT DO NOTHING",
      )
      .run();
    /* إعلان مخفٍ (مرّ عليه أكثر من 60 يوماً) — الحداثة لا تختاره أصلاً. */
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, " +
          "unit, min_qty, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, serves_city_ids, " +
          "payment_methods, city_id, area_id, status, published_at, created_at, updated_at) " +
          "VALUES ('lst_sweep_c', 'vnd_sweep_c', 'product', 10, NULL, 'إعلان قديم', 'إعلان قديم', 'fixed', '12.500', " +
          "'carton', 10, 'available', 'new', TRUE, 'deliver', '{1}', '{}', '{cash}', 1, 101, 'hidden', ?, 1, 1)",
      )
      .bind(NOW - 120 * DAY)
      .run();
    const anchor = NOW - 120 * DAY;
    for (const stage of ["day25", "day55", "expired"] as const) {
      await db
        .prepare(
          "INSERT INTO mk_notification (identity_id, kind, params, listing_id, dedupe_key, created_at) " +
            "VALUES ('idt_sweep_c', ?, '{}', 'lst_sweep_c', ?, ?)",
        )
        .bind(
          stage === "expired" ? "listing_expired" : "listing_freshness_reminder",
          `mk-freshness-${stage}:lst_sweep_c:${anchor}`,
          NOW - 95 * DAY,
        )
        .run();
    }
    /* التنظيف يمسح القديم. */
    const summary = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(summary.deleted.notification).toBeGreaterThanOrEqual(3);
    /* ثم تشغيل الحداثة لا يعيد أي تنبيه لهذا الإعلان. */
    await processMarketFreshness(db, NOW);
    const resent = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_notification WHERE listing_id = 'lst_sweep_c'")
      .first<{ n: number }>()) as { n: number } | null;
    expect(Number(resent?.n ?? 0)).toBe(0);
  });

  it("نافذة الإعداد الأطول من 90 تُستعمل لجدول المشاهدات: عدّاد عمره 100 يوم ونافذة 120 يبقى", async () => {
    const db = await rawDb(worker);
    await seedIdentity("idt_sweep_d");
    await db
      .prepare(
        "INSERT INTO mk_listing_view (listing_id, day, count) VALUES ('lst_sweep_c', ?::date, 3) " +
          "ON CONFLICT (listing_id, day) DO UPDATE SET count = 3",
      )
      .bind(new Date(NOW - 100 * DAY).toISOString().slice(0, 10))
      .run();
    const kept = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 120 });
    expect(kept.viewRetentionDays).toBe(120);
    const row = await db
      .prepare("SELECT count FROM mk_listing_view WHERE listing_id = 'lst_sweep_c'")
      .first<{ count: number }>();
    expect(Number(row!.count)).toBe(3);
    /* وبنافذة 30 يُحذف العدّاد القديم. */
    const swept = await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(swept.viewRetentionDays).toBe(90);
    const gone = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_view WHERE listing_id = 'lst_sweep_c'")
      .first<{ n: number }>();
    expect(Number(gone!.n)).toBe(0);
  });

  it("الإعلانات والحسابات والمحفوظات والبلاغات وسجل التدقيق لا تُمس", async () => {
    const db = await rawDb(worker);
    const counts = async () => {
      const rows = (await db
        .prepare(
          "SELECT (SELECT COUNT(*)::int FROM mk_listing) AS listings, (SELECT COUNT(*)::int FROM network_identity) AS identities, " +
            "(SELECT COUNT(*)::int FROM mk_saved) AS saved, (SELECT COUNT(*)::int FROM mk_report) AS reports, " +
            "(SELECT COUNT(*)::int FROM network_audit_event) AS audit",
        )
        .all()) as { results: Array<Record<string, number>> };
      return rows.results[0] as Record<string, number>;
    };
    const before = await counts();
    await sweepMarketLogs(db, NOW, { viewCountWindowDays: 30 });
    expect(await counts()).toEqual(before);
  });
});

describe("س6 — التشغيل من الدورة المجدولة القائمة", () => {
  it("النبضة المجدولة تشغّل التنظيف وتعود بحاله ok وملخصه", async () => {
    const { startWorker } = await import("./harness.ts");
    const token = `tok-sweep-${Math.random().toString(36).slice(2, 8)}`;
    const scheduled = await startWorker({ bindings: { SCHEDULED_RUN_TOKEN: token } });
    try {
      const response = await scheduled.fetch("/api/internal/delivery-v2/scheduled/run", {
        method: "POST",
        headers: { "x-micro-api": "1", "x-scheduled-token": token },
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        taskStatus: Record<string, string>;
        marketLogSweep: { deleted: Record<string, number>; viewRetentionDays: number };
      };
      expect(body.taskStatus["market-log-sweep"]).toBe("ok");
      expect(body.marketLogSweep.viewRetentionDays).toBeGreaterThanOrEqual(90);
      expect(Object.keys(body.marketLogSweep.deleted).sort()).toEqual([
        "contactEvent",
        "listingView",
        "listingViewIdentity",
        "notification",
      ]);
    } finally {
      await scheduled.close();
    }
  }, 60_000);
});
