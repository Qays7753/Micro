/**
 * سوق-5 (أمر المالك 25/12/2026 — المرحلة 1-ب): ساعات التواصل كانت تضيع
 * وتظهر «في أي وقت» دائماً — الجذر كما في الأمر: القيمة تُحوَّل بـ
 * JSON.stringify ثم يرمّلها مشغّل PostgreSQL مرة ثانية عند الربط المباشر
 * لمعامل jsonb فتُخزن نص jsonb لا كائناً، وعند النشر تتضاعف الطبقة
 * (نص فوق نص) فيعود contentInputOf بـnull ويرفض التعديل الثاني بـ
 * contactHours required، وتعود التفاصيل «في أي وقت» (readContactHours
 * كان يرفض غير الكائن).
 *
 * الإصلاح كما في الأمر: (?::text)::jsonb مع JSON.stringify مرة واحدة في
 * كل كتابة للعمود، والقارئ الواحد normalizeHours يفك حتى ثلاث طبقات في
 * كل قراءة، والساعات داخل revision_copy كائناً لا نصاً، وترحيل 0041
 * (الجملة مرتين لأن بعض الصفوف مرمّلة مرتين) يصلح الصفوف القائمة.
 *
 * القبول كما في الأمر حرفياً: على PostgreSQL حقيقي — احفظ ساعات محددة،
 * وانشر، وعدّل، وانشر ثانية؛ بعد كل خطوة jsonb_typeof = 'object'،
 * والتفاصيل تعيد الساعات نفسها. ومعه اختبار الترحيل نفسه: صفوف مرمّلة
 * مرة ومرتين (بإحداثها بنمط الكتابة القديم نفسه عبر طبقة Db) تصير
 * كائناً بقيمها كاملة، والصف السليم وصف NULL لا يلمسهما، وإعادته لا
 * تغير شيئاً.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { pngBytes } from "./mediaBytes.ts";

let worker: WorkerInstance;
let trustedCookie: string;

const HOURS_A = { always: false, days: ["sun"], from: "09:00", to: "10:00" };
const HOURS_B = { always: false, days: ["sun", "mon"], from: "10:00", to: "11:00" };

beforeAll(async () => {
  worker = await startWorker();
  trustedCookie = (await signInAs(worker, { sub: "p1b-h-tr", email: "p1b-h-tr@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "50"],
  ] as const) {
    await db.prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }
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
});

afterAll(async () => {
  await worker.close();
});

/** jsonb_typeof لعمود الساعات في صف الإعلان (null حين يكون العمود NULL). */
async function jsonbKind(listingId: string): Promise<string | null> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT jsonb_typeof(contact_hours) AS kind FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ kind: string | null }>();
  return row?.kind ?? null;
}

/** جسم حفظ كامل صالح للإرسال — بساعات المعطى وحدها تختلف. */
function fullBody(hours: typeof HOURS_A) {
  return {
    title: "أكياس تغليف شفافة",
    description: "أكياس عالية الشفافية بمقاسات متعددة للهدايا والتغليف.",
    categoryId: 10,
    subcategoryId: 11,
    condition: "new",
    priceMode: "fixed",
    price: "12.500",
    unitId: "carton",
    minQty: "10",
    multiplier: "1",
    availability: "available",
    cityId: 1,
    areaId: 101,
    deliveryMode: "deliver",
    deliverCityIds: [1],
    paymentMethods: ["cash"],
    contactPhone: "0791234567",
    whatsappMode: "none",
    preferredChannel: "call",
    contactHours: hours,
  };
}

describe("سوق-5: ساعات التواصل", () => {
  it("احفظ ساعات محددة وانشر وعدّل وانشر ثانية — jsonb_typeof = 'object' بعد كل خطوة والتفاصيل تعيد الساعات نفسها", async () => {
    /* مورد موثوق — الإرسال ينشر فوراً (§17.3). */
    const savedProfile = await apiPost(worker, trustedCookie, "/api/market/v2/vendor/profile", {
      displayName: "مؤسسة الساعات",
      vendorType: "manufacturer",
      termsAccepted: true,
    });
    expect(savedProfile.status).toBe(200);
    const db = await rawDb(worker);
    await db
      .prepare(
        "UPDATE mk_vendor SET verified_status = 'verified', trust_level = 'trusted' " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-h-tr@example.test')",
      )
      .run();
    /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
     * (المواصفة 3.3) — يُحقَّق رقم الإعلان هنا (قبل حفظ المسودة الذي يسجله
     * بلا تحقق) ليبقى مسار الاختبار «ينشر فوراً» كما هو. */
    await db
      .prepare(
        "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
          "SELECT id, '0791234567', 1, 'seed', 1 FROM mk_vendor " +
          "WHERE identity_id = (SELECT id FROM network_identity WHERE email = 'p1b-h-tr@example.test') " +
          "ON CONFLICT (vendor_id, phone) DO UPDATE SET verified_at = 1, verified_by = 'seed'",
      )
      .run();

    const created = await apiPost(worker, trustedCookie, "/api/market/v2/vendor/listings", {});
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };
    const uploaded = await worker.fetch("/api/media?purpose=market_listing_media", {
      method: "POST",
      headers: {
        "content-type": "image/png",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: trustedCookie,
      },
      body: pngBytes([1, 2, 3, 4]),
    });
    expect(uploaded.status).toBe(201);
    const { media } = (await uploaded.json()) as { media: { id: string } };
    const attached = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${listing.id}/media`,
      {
        mediaId: media.id,
      },
    );
    expect(attached.status).toBe(200);

    /* 1) احفظ ساعات محددة — العمود كائن (كان يُخزن نص jsonb فيعود
     * للعام «في أي وقت» دائماً). */
    const saved = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${listing.id}`,
      fullBody(HOURS_A),
    );
    expect(saved.status).toBe(200);
    expect(await jsonbKind(listing.id)).toBe("object");

    /* 2) انشر — يبقى كائناً (كانت الطبقة تتضاعف عند كل نشر). */
    const submitted = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(submitted.status).toBe(200);
    const submitBody = (await submitted.json()) as { listing: { status: string } };
    expect(submitBody.listing.status).toBe("published");
    expect(await jsonbKind(listing.id)).toBe("object");

    /* التفاصيل تعيد الساعات نفسها — لا «في أي وقت». */
    const detailResponse = await apiGet(worker, null, `/api/market/v2/listing/${listing.id}`);
    expect(detailResponse.status).toBe(200);
    const detail = (await detailResponse.json()) as { contactHours: unknown };
    expect(detail.contactHours).toEqual({ always: false, days: ["sun"], from: "09:00", to: "10:00" });

    /* 3) عدّل الساعات على المنشور (لقطة المراجعة §17.4) ثم انشر ثانية —
     * التعديل الثاني كان يُرفض بـcontactHours required بعد أن صارت قيمة
     * المنشور مرمّلة مرتين بالنشر الأول. */
    const edited = await apiPost(worker, trustedCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      contactHours: HOURS_B,
    });
    expect(edited.status).toBe(200);
    const resubmitted = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${listing.id}/submit`,
      {},
    );
    expect(resubmitted.status).toBe(200);
    expect(await jsonbKind(listing.id)).toBe("object");

    const detailAfter = await apiGet(worker, null, `/api/market/v2/listing/${listing.id}`);
    expect(detailAfter.status).toBe(200);
    const detailAfterBody = (await detailAfter.json()) as { contactHours: unknown };
    expect(detailAfterBody.contactHours).toEqual({
      always: false,
      days: ["sun", "mon"],
      from: "10:00",
      to: "11:00",
    });
  });

  it("الترحيل 0041: المرمّل مرة ومرتين يصيران كائناً بقيمهما، والسليم وNULL لا يُلمان، وإعادته لا تغير شيئاً", async () => {
    const db = await rawDb(worker);
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const created = await apiPost(worker, trustedCookie, "/api/market/v2/vendor/listings", {});
      expect(created.status).toBe(201);
      const { listing } = (await created.json()) as { listing: { id: string } };
      ids.push(listing.id);
    }
    /* الصف الثالث يُحفظ بالواجهة (كائن سليم) — لا يلمسه الترحيل،
     * والرابع يبقى NULL (مسودة بلا ساعات). */
    const saved = await apiPost(
      worker,
      trustedCookie,
      `/api/market/v2/vendor/listings/${ids[2]}`,
      fullBody(HOURS_A),
    );
    expect(saved.status).toBe(200);

    /* صف مرمّل مرة (نمط الحفظ القديم: ربط نص stringify مباشرة بلا cast)
     * وصف مرمّل مرتين (نمط النشر القديم فوقه: قراءة نص ثم stringify ثم
     * ربط مباشر) — بإحداثهما عبر طبقة Db نفسها التي أنتجت الفساد. */
    await db
      .prepare("UPDATE mk_listing SET contact_hours = ? WHERE id = ?")
      .bind(JSON.stringify(HOURS_A), ids[0])
      .run();
    await db
      .prepare("UPDATE mk_listing SET contact_hours = ? WHERE id = ?")
      .bind(JSON.stringify(JSON.stringify(HOURS_A)), ids[1])
      .run();

    expect(await jsonbKind(ids[0])).toBe("string");
    expect(await jsonbKind(ids[1])).toBe("string");
    expect(await jsonbKind(ids[2])).toBe("object");
    expect(await jsonbKind(ids[3])).toBe(null);

    /* تنفيذ ملف الترحيل نفسه من القرص — بنمط عدّاء harness: شطر العبارات. */
    const migrationsDir = path.join(import.meta.dirname, "..", "db", "migrations-pg");
    const sql = readFileSync(path.join(migrationsDir, "0041_market_contact_hours.sql"), "utf8");
    const statements = sql
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map(statement => statement.trim())
      .filter(statement => statement.length > 0);
    /* الجملة مرتين كما في الأمر — التمريرة الأولى وحدها تترك المرمّل
     * مرتين نصاً (مثبت بالتجريب على PostgreSQL قبل كتابة الإصلاح). */
    expect(statements).toHaveLength(2);
    for (const statement of statements) {
      await db.prepare(statement).run();
    }

    /* بعد التمريرتين: الثلاثة كائن — والقيم كما هي بلا أي فقد. */
    for (const id of ids.slice(0, 3)) {
      expect(await jsonbKind(id)).toBe("object");
      const row = await db
        .prepare("SELECT contact_hours FROM mk_listing WHERE id = ?")
        .bind(id)
        .first<{ contact_hours: unknown }>();
      expect(row!.contact_hours).toEqual(HOURS_A);
    }
    /* NULL بقي NULL — شرط jsonb_typeof يستثنيه. */
    expect(await jsonbKind(ids[3])).toBe(null);

    /* إعادة الترحيل لا تغير شيئاً (idempotent — الشرط يستثني الكائنات). */
    for (const statement of statements) {
      await db.prepare(statement).run();
    }
    expect(await jsonbKind(ids[0])).toBe("object");
    expect(await jsonbKind(ids[1])).toBe("object");
    const rowAgain = await db
      .prepare("SELECT contact_hours FROM mk_listing WHERE id = ?")
      .bind(ids[1])
      .first<{ contact_hours: unknown }>();
    expect(rowAgain!.contact_hours).toEqual(HOURS_A);
    expect(await jsonbKind(ids[3])).toBe(null);
  });
});
