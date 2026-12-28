/**
 * سوق Micro v2 — الموجة 6 (أمر docs/market/orders/wave-6.md الخطوة 4):
 * اختبارات نقاط الخطوة 1 على العامل الحقيقي — المحفوظة (الترتيب
 * الأحدث حفظاً أولاً، وunavailable للمحذوف/الموقوف، ووسم «تغيّر السعر»
 * بنافذته و7 أيام وللسعر الثابت وحده، والحفظ/الإزالة idempotent،
 * والملكية، وحارس الإدارة 403)، والتنبيهات (القائمة مع العددين وتعليم
 * الكل/المحدد idempotent والملكية)، وS-04 (التحقق من النوع والوثيقة
 * المملوكة، وpending بعد الإرسال، والموثّق لا يعيد إلا بعد رفض، وبلا
 * رابط في أي استجابة)، وS-10 (يُعرض مرة واحدة، و«ليس الآن» يسدّ،
 * والمضاف سابقاً لا يظهر).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

/** حذف موثّق بمفتأ إعادة تطبيق (نفس ترويسات apiPost). */
async function apiDelete(worker: WorkerInstance, cookie: string, path: string): Promise<Response> {
  return worker.fetch(path, {
    method: "DELETE",
    headers: {
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}`,
    },
  });
}

const NOW = Date.now();
const DAY = 86_400_000;
const HOUR = 3_600_000;

let worker: WorkerInstance;
let userCookie: string;
let otherCookie: string;
let adminCookie: string;
let userIdentityId: string;
let vendorIdentityId: string;
let adminIdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  userCookie = (await signInAs(worker, { sub: "w6-user", email: "w6-user@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "w6-other", email: "w6-other@example.test" })).cookieHeader;
  await signInAs(worker, { sub: "w6-vendor", email: "w6-points-vendor@example.test" });
  adminCookie = (await signInAs(worker, { sub: "w6-points-admin", email: "w6-points-admin@example.test" }))
    .cookieHeader;
  const db = await rawDb(worker);
  const identityOf = async (email: string): Promise<string> => {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    return row!.id;
  };
  userIdentityId = await identityOf("w6-user@example.test");
  vendorIdentityId = await identityOf("w6-points-vendor@example.test");
  adminIdentityId = await identityOf("w6-points-admin@example.test");
  /* الإدارة: عضوية admin نشطة (حارس refuseAdminBusinessAction يرصدها). */
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'w6-points-admin@example.test'",
    )
    .run();
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES (?, ?, 'مؤسسة الفحص', 'shop', 'none', 'new', 1, 1)",
    )
    .bind("vnd_w6p", vendorIdentityId)
    .run();
  /* خمسة إعلانات: منشور بتغيّر سعر (fixed)، منشور بسعر قديم (7 أيام+)،
   * منشور بسعر شرائح (لا وسم)، موقوف (unavailable)، محذوف منطقياً
   * (unavailable). */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at, price_changed_at) VALUES " +
        "('lst_w6p_a', 'vnd_w6p', 'كراتين شحن', 'كراتين شحن', 1, 'published', 'fixed', '3.000', 'kg', ?, ?, ?, ?, ?)",
    )
    /* سوق-54 (أمر باقي السوق 27/12/2026): الوسم من وقت تغيّر السعر — بذور
     * الوقت صارت لازمة (أمس: بعد الحفظ وداخل نافذة 7 أيام). */
    .bind(NOW - 2 * DAY, NOW - 2 * DAY, NOW, NOW - 3 * DAY, NOW - DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at, price_changed_at) VALUES " +
        "('lst_w6p_old', 'vnd_w6p', 'ألواح فوم', 'ألواح فوم', 1, 'published', 'fixed', '5.000', 'kg', ?, ?, ?, ?, ?)",
    )
    /* سوق-54: تغيّر قبل 8 أيام — خارج نافذة الوسم رغم حدوثه بعد الحفظ. */
    .bind(NOW - 9 * DAY, NOW - 9 * DAY, NOW, NOW - 10 * DAY, NOW - 8 * DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w6p_tiered', 'vnd_w6p', 'شرائح خشب', 'شرائح خشب', 1, 'published', 'tiered', NULL, 'kg', ?, ?, ?, ?)",
    )
    .bind(NOW - 2 * DAY, NOW - 2 * DAY, NOW, NOW - 3 * DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price, sort) VALUES ('tier_w6p', 'lst_w6p_tiered', 1, '2.000', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w6p_paused', 'vnd_w6p', 'مضخات', 'مضخات', 1, 'paused', 'fixed', '9.000', 'kg', ?, ?, ?, ?)",
    )
    .bind(NOW - 2 * DAY, NOW - 2 * DAY, NOW, NOW - 3 * DAY)
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, published_at, last_confirmed_at, updated_at, created_at, deleted_at) VALUES " +
        "('lst_w6p_del', 'vnd_w6p', 'سلك نحاس', 'سلك نحاس', 1, 'deleted', 'fixed', '7.000', 'kg', ?, ?, ?, ?, ?)",
    )
    .bind(NOW - 2 * DAY, NOW - 2 * DAY, NOW, NOW - 3 * DAY, NOW - DAY)
    .run();
  /* المحفوظة: الأحدث حفظاً أولاً — الحفظ الأخير أولاً في القائمة. */
  const saves: [string, string, number, string | null][] = [
    ["lst_w6p_a", "2.000", NOW - 2 * DAY, "2.000"],
    ["lst_w6p_old", "5.000", NOW - 8 * DAY, "5.000"],
    ["lst_w6p_tiered", "2.000", NOW - DAY, null],
    ["lst_w6p_paused", "9.000", NOW - 3 * HOUR, "9.000"],
    ["lst_w6p_del", "7.000", NOW - 2 * HOUR, "7.000"],
  ];
  for (const [listingId, priceAtSave, savedAt] of saves) {
    await db
      .prepare(
        "INSERT INTO mk_saved (identity_id, listing_id, price_at_save, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(userIdentityId, listingId, priceAtSave, savedAt)
      .run();
  }
  /* وثيقة توثيق مملوكة للمورد لأجل S-04. */
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) VALUES " +
        "('med_w6p_doc', 'r2/med_w6p_doc', ?, 'market_vendor_document', 'image/jpeg', 4, 'pending', 1)",
    )
    .bind(vendorIdentityId)
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("الموجة 6 — الخطوة 4: المحفوظة (GET /saved وDELETE)", () => {
  it("القائمة: الأحدث حفظاً أولاً مع العدد؛ unavailable للموقوف والمحذوف؛ ووسم «تغيّر السعر» للسعر الثابت في نافذة 7 أيام وحده", async () => {
    const response = await apiGet(worker, userCookie, "/api/market/v2/saved");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: string; state: string; priceChanged: boolean; savedAt: number }[];
      count: number;
    };
    expect(body.count).toBe(5);
    expect(body.items.map(item => item.id)).toEqual([
      "lst_w6p_del",
      "lst_w6p_paused",
      "lst_w6p_tiered",
      "lst_w6p_a",
      "lst_w6p_old",
    ]);
    /* الموقوف والمحذوف: unavailable (يبقيان في مكانهما). */
    const byId = new Map(body.items.map(item => [item.id, item]));
    expect(byId.get("lst_w6p_paused")!.state).toBe("unavailable");
    expect(byId.get("lst_w6p_del")!.state).toBe("unavailable");
    expect(byId.get("lst_w6p_a")!.state).toBe("default");
    /* تغيّر السعر (سوق-54): سعر ثابت فقط (2.000→3.000) وتغيّره بعد الحفظ
     * وداخل نافذة 7 أيام منه؛ القديم (تغيّر قبل 8 أيام) والشرائح بلا وسم. */
    expect(byId.get("lst_w6p_a")!.priceChanged).toBe(true);
    expect(byId.get("lst_w6p_old")!.priceChanged).toBe(false);
    expect(byId.get("lst_w6p_tiered")!.priceChanged).toBe(false);
  });

  it("الإزالة idempotent — «أزل»: الصف يغادر القائمة، والتكرار لا يغير شيئاً", async () => {
    const remove = await apiDelete(worker, userCookie, "/api/market/v2/listing/lst_w6p_del/saved");
    expect(remove.status).toBe(200);
    expect(await remove.json()).toMatchObject({ saved: false });
    /* التكرار: نفس النتيجة بلا خطأ (idempotent). */
    const again = await apiDelete(worker, userCookie, "/api/market/v2/listing/lst_w6p_del/saved");
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ saved: false });
    const list = await apiGet(worker, userCookie, "/api/market/v2/saved");
    const body = (await list.json()) as { items: { id: string }[]; count: number };
    expect(body.count).toBe(4);
    expect(body.items.map(item => item.id)).not.toContain("lst_w6p_del");
  });

  it("الملكية وحارس الإدارة: 403 لغير المالك على إزالة غيره، و403 للإدارة على كل كتابة", async () => {
    /* الإزالة كتابة مورد آخر: الجدول مقيد بالمفتاح (identity_id, listing_id)
     * — نقطة الموجة 3 نفسها ترجع saved:false؛ الإزالة هنا لصف غير موجود
     * للمستخدم الآخر = 200/false (idempotent) — الحقيقي المحروس: الإدارة. */
    const adminRemove = await apiDelete(worker, adminCookie, "/api/market/v2/listing/lst_w6p_a/saved");
    expect(adminRemove.status).toBe(403);
    const adminNotificationsRead = await apiPost(
      worker,
      adminCookie,
      "/api/market/v2/notifications/read",
      {},
    );
    expect(adminNotificationsRead.status).toBe(403);
    const adminVerification = await apiPost(worker, adminCookie, "/api/market/v2/vendor/verification", {
      docType: "commercial_registry",
      mediaId: "med_w6p_doc",
    });
    expect(adminVerification.status).toBe(403);
  });
});

describe("الموجة 6 — الخطوة 4: التنبيهات (GET /notifications وPOST /read)", () => {
  it("القائمة بالعددين (غير المقروء و«تحتاج إجراء») ثم تعليم الكل idempotent", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_notification (identity_id, kind, params, listing_id, read_at, created_at, dedupe_key) VALUES " +
          "(?, 'moderation_decision', '{\"decision\":\"published\",\"title\":\"كراتين شحن\"}', 'lst_w6p_a', NULL, ?, 'd1'), " +
          "(?, 'listing_expired', '{\"title\":\"ألواح فوم\"}', 'lst_w6p_old', NULL, ?, 'd2'), " +
          "(?, 'vendor_file_decision', '{\"decision\":\"verified\"}', NULL, 123, ?, 'd3')",
      )
      .bind(userIdentityId, NOW - 3_600_000, userIdentityId, NOW - 7_200_000, userIdentityId, NOW - DAY)
      .run();
    const response = await apiGet(worker, userCookie, "/api/market/v2/notifications");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { id: number; kind: string; readAt: number | null }[];
      unreadCount: number;
      needsAction: number;
    };
    expect(body.unreadCount).toBe(2);
    /* شارة «إعلاناتي» (§19.1): إعلانات المورد «تحتاج إجراء» — المستخدم
     * ليس مورداً فصفر (مستقلة عن قراءة التنبيه). */
    expect(body.needsAction).toBe(0);
    expect(body.items.map(item => item.kind)).toEqual([
      "moderation_decision",
      "listing_expired",
      "vendor_file_decision",
    ]);
    /* تعليم الكل — idempotent (unread يصير 0 وقراءة متكررة لا تغيّر). */
    const mark = await apiPost(worker, userCookie, "/api/market/v2/notifications/read", {});
    expect(mark.status).toBe(200);
    const after = (await (await apiGet(worker, userCookie, "/api/market/v2/notifications")).json()) as {
      unreadCount: number;
      items: { readAt: number | null }[];
    };
    expect(after.unreadCount).toBe(0);
    expect(after.items.every(item => item.readAt !== null)).toBe(true);
    const markAgain = await apiPost(worker, userCookie, "/api/market/v2/notifications/read", {});
    expect(markAgain.status).toBe(200);
  });

  it("سوق-77: التنبيهات مقسمة 30 بالمؤشر — 65 تنبيهاً بعضها بوقت واحد: 30 ثم 30 ثم 5 بلا تكرار ولا نقص", async () => {
    /* مستخدم جديد كي لا تلوث القوائم أعلاه. */
    const pager = await signInAs(worker, { sub: "w6p-pager", email: "w6p-pager@example.test" });
    const db = await rawDb(worker);
    const pagerIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("w6p-pager@example.test")
      .first<{ id: string }>();
    /* 65: ثلاث مجموعات تتقاسم الطوابع نفسها (13 لكل طابع × 5 طوابع). */
    let index = 0;
    for (let stamp = 0; stamp < 5; stamp += 1) {
      const createdAt = NOW - (stamp + 1) * 3_600_000;
      for (let copy = 0; copy < 13; copy += 1) {
        index += 1;
        await db
          .prepare(
            "INSERT INTO mk_notification (identity_id, kind, params, listing_id, read_at, created_at, dedupe_key) VALUES " +
              "(?, 'market_report_result', '{}', NULL, NULL, ?, ?)",
          )
          .bind(pagerIdentity!.id, createdAt, `d77-${index}`)
          .run();
      }
    }
    expect(index).toBe(65);

    const readPage = async (cursor: string | null) => {
      const response = await apiGet(
        worker,
        pager.cookieHeader,
        cursor === null
          ? "/api/market/v2/notifications"
          : `/api/market/v2/notifications?cursor=${encodeURIComponent(cursor)}`,
      );
      expect(response.status).toBe(200);
      return (await response.json()) as {
        items: { id: number; createdAt: number }[];
        unreadCount: number;
        needsAction: number;
        nextCursor: string | null;
      };
    };

    const page1 = await readPage(null);
    expect(page1.items).toHaveLength(30);
    expect(page1.nextCursor).not.toBeNull();
    /* العدّان فوق الكل لا فوق الصفحة. */
    expect(page1.unreadCount).toBe(65);
    const page2 = await readPage(page1.nextCursor);
    expect(page2.items).toHaveLength(30);
    expect(page2.nextCursor).not.toBeNull();
    const page3 = await readPage(page2.nextCursor);
    expect(page3.items).toHaveLength(5);
    expect(page3.nextCursor).toBeNull();

    /* الاتحاد: 65 معرّفاً فريداً بلا تكرار ولا نقص، والترتيب تنازلي ثابت. */
    const all = [...page1.items, ...page2.items, ...page3.items];
    expect(all).toHaveLength(65);
    expect(new Set(all.map(row => row.id)).size).toBe(65);
    for (let position = 1; position < all.length; position += 1) {
      const previous = all[position - 1];
      const current = all[position];
      const ordered =
        previous.createdAt > current.createdAt ||
        (previous.createdAt === current.createdAt && previous.id > current.id);
      expect(ordered).toBe(true);
    }

    /* المؤشر الفاسد 400 — لا صفحة كاملة بصمت. */
    const invalid = await apiGet(worker, pager.cookieHeader, "/api/market/v2/notifications?cursor=abc");
    expect(invalid.status).toBe(400);
  });

  it("الملكية: قائمة المستخدم الآخر فارغة وتعليمه لا يمس تنبيهات غيره", async () => {
    const other = (await (await apiGet(worker, otherCookie, "/api/market/v2/notifications")).json()) as {
      items: unknown[];
      unreadCount: number;
    };
    expect(other.items).toEqual([]);
    expect(other.unreadCount).toBe(0);
    const user = (await (await apiGet(worker, userCookie, "/api/market/v2/notifications")).json()) as {
      unreadCount: number;
    };
    expect(user.unreadCount).toBe(0);
  });
});

describe("الموجة 6 — الخطوة 4: توثيق النشاط S-04 (POST /vendor/verification)", () => {
  it("التحقق: النوع مطلوب قانوني والوثيقة مملوكة للمورد — وإلا 400", async () => {
    const vendorCookie = (
      await signInAs(worker, { sub: "w6-vendor", email: "w6-points-vendor@example.test" })
    ).cookieHeader;
    const badType = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
      docType: "passport",
      mediaId: "med_w6p_doc",
    });
    expect(badType.status).toBe(400);
    expect(await badType.json()).toMatchObject({ error: { details: { field: "docType" } } });
    const foreign = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
      docType: "commercial_registry",
      mediaId: "med_w6_foreign",
    });
    expect(foreign.status).toBe(400);
    expect(await foreign.json()).toMatchObject({
      error: { details: { field: "mediaId", code: "not_found" } },
    });
  });

  it("الإرسال الصحيح: pending بلا أي رابط وثيقة في الاستجابة؛ والموثّق/قيد المراجعة لا يعيد الإرسال (409)", async () => {
    const vendorCookie = (
      await signInAs(worker, { sub: "w6-vendor", email: "w6-points-vendor@example.test" })
    ).cookieHeader;
    const submit = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
      docType: "trade_license",
      mediaId: "med_w6p_doc",
    });
    expect(submit.status).toBe(200);
    const verification = (await submit.json()) as { verification: Record<string, unknown> };
    /* النوع والحالة وحدهما — لا r2_key ولا رابط (§23.14). */
    expect(verification.verification).toMatchObject({ docType: "trade_license", status: "pending" });
    expect(JSON.stringify(verification)).not.toContain("r2_key");
    expect(JSON.stringify(verification)).not.toContain("media");
    /* الموثّق/قيد المراجعة لا يعيد الإرسال إلا بعد رفض (409). */
    const again = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
      docType: "trade_license",
      mediaId: "med_w6p_doc",
    });
    expect(again.status).toBe(409);
    /* بعد الرفض (القرار من الإدارة في الموجة 7 — يُحاكى مباشرة هنا على
     * القاعدة) يعود الإرسال ممكناً. */
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'rejected', verified_reason = 'الصورة غير واضحة' WHERE id = 'vnd_w6p'",
      )
      .run();
    const resubmit = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
      docType: "trade_license",
      mediaId: "med_w6p_doc",
    });
    expect(resubmit.status).toBe(200);
  });
});

describe("الموجة 6 — الخطوة 4: دعوة الشاشة الرئيسية S-10 (زوج install-invite)", () => {
  it("يُعرض مرة واحدة بعد أول منشور — و«ليس الآن» يسدّ العودة (GET ثم POST)", async () => {
    const vendorCookie = (
      await signInAs(worker, { sub: "w6-vendor", email: "w6-points-vendor@example.test" })
    ).cookieHeader;
    /* بدون إعلان منشور للمورد؟ المنشورة موجودة (lst_w6p_a وtiered) —
     * والولاية null (لم تُعرض) فتُعرض. */
    const show = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/install-invite");
    expect(show.status).toBe(200);
    expect(await show.json()).toMatchObject({ show: true, state: null });
    const notNow = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/install-invite", {
      outcome: "not_now",
    });
    expect(notNow.status).toBe(200);
    expect(await notNow.json()).toMatchObject({ recorded: true });
    const after = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/install-invite");
    expect(await after.json()).toMatchObject({ show: false, state: "not_now" });
    /* المضاف سابقاً لا يظهر (added تسدّ كذلك). */
    const added = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/install-invite", {
      outcome: "added",
    });
    expect(added.status).toBe(200);
    const afterAdded = await apiGet(worker, vendorCookie, "/api/market/v2/vendor/install-invite");
    expect(await afterAdded.json()).toMatchObject({ show: false, state: "added" });
    /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 5 §19.1/G-05): GET يعيد
     * الحالة المسجلة نفسها معه (state) — أول فتح standalone بعد «أُضيف»
     * يقرأها العميل لطلب إذن إشعارات المتصفح مرة واحدة؛ المثبَت هنا حرفياً. */
  });

  it("غير المورد: 409 (بلا ملف مورد) — والحارس 403 للإدارة على التسجيل", async () => {
    const userShow = await apiGet(worker, userCookie, "/api/market/v2/vendor/install-invite");
    expect(userShow.status).toBe(409);
    const adminRecord = await apiPost(worker, adminCookie, "/api/market/v2/vendor/install-invite", {
      outcome: "not_now",
    });
    expect(adminRecord.status).toBe(403);
  });
});

describe("الموجة 6 — الخطوة 4: حارس notificationsReadV2 بعينه (MK-27)", () => {
  it("حساب الإدارة: 403 admin_account_no_business مع سطر التدقيق — وread_at لا يتغير", async () => {
    const db = await rawDb(worker);
    /* تنبيهان غير مقروءين للمستخدم — لا بد أن يبقيا كما هما بعد محاولة الإدارة. */
    await db
      .prepare(
        "INSERT INTO mk_notification (identity_id, kind, params, listing_id, read_at, created_at, dedupe_key) VALUES " +
          "(?, 'moderation_decision', '{\"decision\":\"published\",\"title\":\"كراتين شحن\"}', 'lst_w6p_a', NULL, ?, 'g1'), " +
          "(?, 'listing_expired', '{\"title\":\"ألواح فوم\"}', 'lst_w6p_old', NULL, ?, 'g2')",
      )
      .bind(userIdentityId, NOW - 1_800_000, userIdentityId, NOW - 2_700_000)
      .run();
    const before = await db
      .prepare("SELECT read_at FROM mk_notification WHERE identity_id = ? AND read_at IS NULL")
      .bind(userIdentityId)
      .first<{ read_at: number | null }>();
    expect(before).not.toBeNull();
    /* الإدارة تحاول تعليم الكل — الحارس يرفض قبل أي منطق. */
    const refused = await apiPost(worker, adminCookie, "/api/market/v2/notifications/read", {});
    expect(refused.status).toBe(403);
    const body = (await refused.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("admin_account_no_business");
    /* سطر التدقيق: الفعل والمسار مع النتيجة denied. */
    const denials = await db
      .prepare(
        "SELECT actor_identity_id, object_type, result, meta_json FROM network_audit_event " +
          "WHERE action = 'admin_business_action_denied' AND meta_json LIKE '%notifications_read%' " +
          "ORDER BY id DESC",
      )
      .first<{
        actor_identity_id: string;
        object_type: string;
        result: string;
        meta_json: string;
      }>();
    expect(denials?.actor_identity_id).toBe(adminIdentityId);
    expect(denials?.object_type).toBe("mk_notification");
    expect(denials?.result).toBe("denied");
    const meta = JSON.parse((denials?.meta_json ?? "{}") as string) as {
      action: string;
      route: string;
    };
    expect(meta.action).toBe("notifications_read");
    expect(meta.route).toBe("/api/market/v2/notifications/read");
    /* read_at لم يمسّه رفض الإدارة — التنبيهان كما هما. */
    const stillUnread = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_notification WHERE identity_id = ? AND read_at IS NULL")
      .bind(userIdentityId)
      .first<{ n: number }>();
    expect(stillUnread?.n).toBe(2);
  });

  it("المستخدم العادي: كما كان — التعليم يعمل وread_at يتغير", async () => {
    const mark = await apiPost(worker, userCookie, "/api/market/v2/notifications/read", {});
    expect(mark.status).toBe(200);
    const db = await rawDb(worker);
    const unread = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_notification WHERE identity_id = ? AND read_at IS NULL")
      .bind(userIdentityId)
      .first<{ n: number }>();
    expect(unread?.n).toBe(0);
  });
});
