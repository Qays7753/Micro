/**
 * الإصلاح الأمني قبل الدمج MK-36 (أمر docs/market/orders/security-fix.md):
 * اختبارات الخطوتين 1 و2 على العامل الحقيقي —
 * - الخطوة 1: الحارس أ.2.1 (refuseAdminBusinessAction) على النقاط الست من
 *   فحص الموجة 8 الخطوة 6: POST saved (التعيين والتبديل معاً)، وPUT
 *   my-location، وPOST contact وreport وsafety/ack وreachability — حساب
 *   الإدارة: 403 admin_account_no_business مع سطر تدقيق
 *   admin_business_action_denied وبلا أي صف جديد في الجدول الهدف؛
 *   والمستخدم العادي كما كان تماماً (نفس الأكواد والنصوص).
 * - الخطوة 2: حد كتابات المستخدم المسجل في سوق v2 (ملاحظة SRV-06) —
 *   60/دقيقة بمفتاح مجزأ SHA-256 بلا معرف خام: الطلب رقم 60 مسموح
 *   ورقم 61 في الدقيقة نفسها 429، والدقيقة التالية تعود مسموحة، ومفتاح
 *   rate_counter لا يحوي المعرف الخام ويساوي بادئة الهاش المتوقعة
 *   (market-write:<24-hex>:<minute>).
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let userCookie: string;
let userIdentityId: string;
let rateCookie: string;
let rateIdentityId: string;
let adminCookie: string;
let adminIdentityId: string;

/** PUT مسجل بنمط apiPost نفسه (مفتاح تكرار جديد لكل طلب). */
async function apiPut(
  workerInstance: WorkerInstance,
  cookie: string,
  path: string,
  body: unknown,
): Promise<Response> {
  return workerInstance.fetch(path, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: workerInstance.origin,
      "x-micro-api": "1",
      cookie,
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
}

type RawDb = Awaited<ReturnType<typeof rawDb>>;

async function countFor(db: RawDb, table: string, column: string, identityId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`)
    .bind(identityId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/**
 * نقطة الإدارة المرفوضة: 403 بالرمز نفسه، وسطر التدقيق denied بالفعل
 * ونمط المسار، وبلا أي صف جديد للإدارة في الجدول الهدف.
 */
async function assertAdminRefused(
  method: "post" | "put",
  path: string,
  body: unknown,
  table: string,
  column: string,
  action: string,
  routePattern: string,
): Promise<void> {
  const db = await rawDb(worker);
  const before = await countFor(db, table, column, adminIdentityId);
  const response =
    method === "post"
      ? await apiPost(worker, adminCookie, path, body)
      : await apiPut(worker, adminCookie, path, body);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "admin_account_no_business" } });
  expect(await countFor(db, table, column, adminIdentityId)).toBe(before);
  const denial = await db
    .prepare(
      "SELECT actor_identity_id, object_type, result, meta_json FROM network_audit_event " +
        "WHERE action = 'admin_business_action_denied' AND actor_identity_id = ? ORDER BY id DESC",
    )
    .bind(adminIdentityId)
    .first<{ actor_identity_id: string; object_type: string; result: string; meta_json: string }>();
  expect(denial?.actor_identity_id).toBe(adminIdentityId);
  expect(denial?.result).toBe("denied");
  const meta = JSON.parse((denial?.meta_json ?? "{}").toString()) as { action: string; route: string };
  expect(meta.action).toBe(action);
  expect(meta.route).toBe(routePattern);
}

beforeAll(async () => {
  worker = await startWorker();
  userCookie = (await signInAs(worker, { sub: "sfx-user", email: "sfx-user@example.test" })).cookieHeader;
  rateCookie = (await signInAs(worker, { sub: "sfx-rate", email: "sfx-rate@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "sfx-admin", email: "sfx-admin@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  const identityOf = async (email: string): Promise<string> => {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    return row!.id;
  };
  userIdentityId = await identityOf("sfx-user@example.test");
  rateIdentityId = await identityOf("sfx-rate@example.test");
  adminIdentityId = await identityOf("sfx-admin@example.test");
  /* الإدارة: عضوية admin نشطة (يرصدها الحارس). */
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'sfx-admin@example.test'",
    )
    .run();
  /* إعدادات السوق الأربعة (MK-16: من mk_settings حصراً — البذر بعد الجرد). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
  /* المدينة والمنطقة والقسم للفلاتر والموقع، ومورد غريب بإعلان منشور برقم. */
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db.prepare("INSERT INTO mk_area (id, city_id, name_ar, sort) VALUES (101, 1, 'خلدا', 1)").run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES ('idt_sf', 'gs_sf', 'sf-vendor@example.test', 'مورد الفحص', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_sf', 'idt_sf', 'مورد الفحص', 'shop', 'none', 'new', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, price_mode, price, " +
        "unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, deliver_city_ids, " +
        "payment_methods, city_id, area_id, contact_phone, whatsapp_mode, preferred_channel, contact_hours, " +
        "description, status, published_at, created_at, updated_at) VALUES " +
        "('lst_sf', 'vnd_sf', 'product', 10, 11, 'كراتين الفحص الأمني', 'fixed', '12.500', 'carton', 10, 10, " +
        "'available', 'new', true, 'deliver', ARRAY[1,2]::int[], ARRAY['cash']::text[], 1, 101, " +
        "'0791234567', 'same', 'call', '{\"always\":true}', 'وصف الفحص.', " +
        "'published', 1735000000000, 1, 1)",
    )
    .run();
  /* الخطوة 2: حد كتابات السوق 60/دقيقة عبر الإعداد الإداري نفسه — يثبت
   * معه أن marketWritesPerMinute صار مفتاحاً مقبولاً في القائمة (نمط
   * guestReadsPerMinute). بقية الحدود تبقى واسعة ل posture الفحص. */
  /* مركز التحكم (أمر 2/1/2027 — البند 1): الحفظ يرسل القيمة التي رآها المدير
   * (بذرة عتاد الاختبار نفسها) — وإلا رفض 400. */
  const currentLimits = (
    (await (await apiGet(worker, adminCookie, "/api/admin/settings/rate.limits")).json()) as {
      value: unknown;
    }
  ).value;
  const putLimits = await apiPut(worker, adminCookie, "/api/admin/settings/rate.limits", {
    value: { guestReadsPerMinute: 100000, marketWritesPerMinute: 60 },
    expected: currentLimits,
    reason: "فحص الحد المعدل للكتابات — أمر الإصلاح الأمني MK-36",
  });
  expect(putLimits.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

describe("MK-36 الخطوة 1 — الحارس على النقاط الست (أ.2.1)", () => {
  it("POST saved: الإدارة 403 بلا صف mk_saved وبتدقيق denied؛ والمستخدم كما كان (التعيين والتبديل)", async () => {
    await assertAdminRefused(
      "post",
      "/api/market/v2/listing/lst_sf/saved",
      {},
      "mk_saved",
      "identity_id",
      "saved_listing",
      "/api/market/v2/listing/:id/saved",
    );
    /* المستخدم: التعيين الصريح idempotent ثم التبديل الفارغ — نفس الأكواد. */
    const setTrue = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/saved", { saved: true });
    expect(setTrue.status).toBe(200);
    expect(await setTrue.json()).toMatchObject({ saved: true });
    const againTrue = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/saved", {
      saved: true,
    });
    expect(await againTrue.json()).toMatchObject({ saved: true });
    /* صف واحد للمستخدم في mk_saved في حالة الحفظ (idempotent — لا تكرار). */
    const db = await rawDb(worker);
    expect(await countFor(db, "mk_saved", "identity_id", userIdentityId)).toBe(1);
    /* التبديل الفارغ يزيل الحفظ (idempotent — الصف يغادر). */
    const toggleEmpty = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/saved", {});
    expect(toggleEmpty.status).toBe(200);
    expect(await toggleEmpty.json()).toMatchObject({ saved: false });
    expect(await countFor(db, "mk_saved", "identity_id", userIdentityId)).toBe(0);
  });

  it("PUT my-location: الإدارة 403 بلا صف mk_user_location وبتدقيق denied؛ والمستخدم كما كان", async () => {
    await assertAdminRefused(
      "put",
      "/api/market/v2/my-location",
      { cityId: 1 },
      "mk_user_location",
      "identity_id",
      "my_location",
      "/api/market/v2/my-location",
    );
    const set = await apiPut(worker, userCookie, "/api/market/v2/my-location", { cityId: 1 });
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({ cityId: 1, areaId: null });
    const withArea = await apiPut(worker, userCookie, "/api/market/v2/my-location", {
      cityId: 1,
      areaId: 101,
    });
    expect(await withArea.json()).toMatchObject({ cityId: 1, areaId: 101 });
    /* الخطأ نفسه: المدينة الرديئة 400 بحقلها. */
    const badCity = await apiPut(worker, userCookie, "/api/market/v2/my-location", { cityId: 0 });
    expect(badCity.status).toBe(400);
    expect(await badCity.json()).toMatchObject({ error: { details: { field: "cityId" } } });
  });

  it("POST contact: الإدارة 403 بلا حدث mk_contact_event وبتدقيق denied؛ والمستخدم كما كان", async () => {
    await assertAdminRefused(
      "post",
      "/api/market/v2/listing/lst_sf/contact",
      { channel: "call" },
      "mk_contact_event",
      "identity_id",
      "contact_vendor",
      "/api/market/v2/listing/:id/contact",
    );
    const call = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/contact", {
      channel: "call",
    });
    expect(call.status).toBe(200);
    const body = (await call.json()) as Record<string, unknown>;
    expect(body.phone).toBe("0791234567");
    expect(body.preferredChannel).toBe("call");
    expect(body.reachabilityAfterMs).toBe(30000);
    /* القناة الرديئة 400 بحقلها — لم يتغير شيء. */
    const badChannel = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/contact", {
      channel: "sms",
    });
    expect(badChannel.status).toBe(400);
    expect(await badChannel.json()).toMatchObject({ error: { details: { field: "channel" } } });
  });

  it("POST report: الإدارة 403 بلا صف mk_report وبتدقيق denied؛ والمستخدم كما كان (مرة واحدة ثم 409)", async () => {
    await assertAdminRefused(
      "post",
      "/api/market/v2/listing/lst_sf/report",
      { reason: "spam" },
      "mk_report",
      "reporter_identity_id",
      "listing_report",
      "/api/market/v2/listing/:id/report",
    );
    const submit = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/report", {
      reason: "spam",
    });
    expect(submit.status).toBe(201);
    expect(await submit.json()).toMatchObject({ submitted: true });
    const duplicate = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/report", {
      reason: "spam",
    });
    expect(duplicate.status).toBe(409);
    const badReason = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/report", {
      reason: "nope",
    });
    expect(badReason.status).toBe(400);
  });

  it("POST safety/ack: الإدارة 403 بلا صف mk_user_market_state وبتدقيق denied؛ والمستخدم كما كان (أول قراءة تبقى)", async () => {
    await assertAdminRefused(
      "post",
      "/api/market/v2/safety/ack",
      {},
      "mk_user_market_state",
      "identity_id",
      "safety_ack",
      "/api/market/v2/safety/ack",
    );
    const first = await apiPost(worker, userCookie, "/api/market/v2/safety/ack", {});
    expect(first.status).toBe(200);
    const firstAt = ((await first.json()) as { acknowledgedAt: number }).acknowledgedAt;
    expect(typeof firstAt).toBe("number");
    const repeat = await apiPost(worker, userCookie, "/api/market/v2/safety/ack", {});
    expect(await repeat.json()).toMatchObject({ acknowledgedAt: firstAt });
  });

  it("POST reachability: الإدارة 403 بلا صف mk_reachability وبتدقيق denied؛ والمستخدم كما كان (صف واحد في اليوم)", async () => {
    await assertAdminRefused(
      "post",
      "/api/market/v2/listing/lst_sf/reachability",
      { answer: "yes" },
      "mk_reachability",
      "identity_id",
      "reachability",
      "/api/market/v2/listing/:id/reachability",
    );
    const badNoReason = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/reachability", {
      answer: "no",
    });
    expect(badNoReason.status).toBe(400);
    const yes = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/reachability", {
      answer: "yes",
    });
    expect(yes.status).toBe(201);
    const duplicate = await apiPost(worker, userCookie, "/api/market/v2/listing/lst_sf/reachability", {
      answer: "yes",
    });
    expect(duplicate.status).toBe(409);
  });
});

describe("MK-36 الخطوة 2 — حد كتابات المستخدم المسجل في سوق v2 (60/دقيقة)", () => {
  it("الطلب رقم 60 مسموح ورقم 61 في الدقيقة نفسها 429، والدقيقة التالية تعود مسموحة", async () => {
    /* نافذة الدقيقة حائطية ثابتة (مفتاح الدلو يحمل رقم الدقيقة) — إن
     * كنا في آخر الدقيقة ننتظر تجاوز الحد حتى تبدأ دقيقة كاملة، فتقع
     * الطلبات الاثنان والستون داخل دقيقة واحدة (نمط تثبيت F-09 نفسه). */
    const msLeftInMinute = 60_000 - (Date.now() % 60_000);
    if (msLeftInMinute < 10_000) {
      await new Promise(resolve => setTimeout(resolve, msLeftInMinute + 250));
    }
    /* هوية الفحص الخاصة (دلو مستقل عن مستخدم النقاط الست). */
    for (let i = 0; i < 60; i += 1) {
      const allowed = await apiPost(worker, rateCookie, "/api/market/v2/safety/ack", {});
      expect(allowed.status).toBe(200);
    }
    const sixtyFirst = await apiPost(worker, rateCookie, "/api/market/v2/safety/ack", {});
    expect(sixtyFirst.status).toBe(429);
    const throttled = (await sixtyFirst.json()) as {
      error: { code: string; details?: { retryAfterMs?: number } };
    };
    expect(throttled.error.code).toBe("too_many_requests");
    expect(typeof throttled.error.details?.retryAfterMs).toBe("number");
    /* الدقيقة التالية: نافذة الدقيقة التالية تفتح دلوها الجديد — نحاكي
     * مرور الدقيقة بإرجاع نافذة الدلو المخزنة دقيقة إلى الوراء، فيبدأ
     * العداد من جديد (نفس ما يفعله مرور الوقت الحقيقي بالمفتاح المجزأ). */
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE rate_counter SET window_start = window_start - 60001 WHERE bucket LIKE 'market-write:%'",
      )
      .run();
    const nextMinute = await apiPost(worker, rateCookie, "/api/market/v2/safety/ack", {});
    expect(nextMinute.status).toBe(200);
  });

  it("المفتاح المخزن مجزأ بلا معرف خام — بادئة SHA-256 المقطوعة 24 محرفاً (SRV-06)", async () => {
    const db = await rawDb(worker);
    const buckets = (
      await db
        .prepare("SELECT bucket FROM rate_counter WHERE bucket LIKE 'market-write:%'")
        .all<{ bucket: string }>()
    ).results;
    expect(buckets.length).toBeGreaterThan(0);
    for (const { bucket } of buckets) {
      /* لا معرف خام لأي هوية في أي مفتاح كتابة سوق. */
      expect(bucket).not.toContain(userIdentityId);
      expect(bucket).not.toContain(rateIdentityId);
      expect(bucket).not.toContain(adminIdentityId);
      expect(bucket).toMatch(/^market-write:[0-9a-f]{24}:\d+$/);
    }
    /* هوية الفحص: بادئتها المتوقعة موجودة بالضبط. */
    const expectedKey = createHash("sha256").update(rateIdentityId).digest("hex").slice(0, 24);
    expect(buckets.some(({ bucket }) => bucket.startsWith(`market-write:${expectedKey}:`))).toBe(true);
    /* الحارس قبل الحد: محاولات الإدارة المرفوضة لم تنشئ أي مفتاح لها
     * (الرفض يسبق consumeRate في كل معالج محروس). */
    expect(
      buckets.some(({ bucket }) =>
        bucket.startsWith(
          `market-write:${createHash("sha256").update(adminIdentityId).digest("hex").slice(0, 24)}:`,
        ),
      ),
    ).toBe(false);
  });
});
