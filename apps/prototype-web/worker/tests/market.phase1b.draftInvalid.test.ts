/**
 * سوق-11 (أمر المالك 25/12/2026 — المرحلة 1-ب): قيم ناقصة أو خاطئة في
 * المسودة تعطي خطأ 500 — الجذر كما في الأمر: createListingDraft
 * وupdateListingDraft كانا يكتبان القيم كما جاءت: سعر «12,5» يمر تحققاً
 * صورياً فيُرفض بلا اسم حقل (وربما انفجرت القاعدة)، والشريحة الفارغة
 * {fromQty:"",unitPrice:""} تُكتب في from_qty/unit_price NUMERIC NOT NULL
 * فتنفجر القاعدة 500، والقسم/المدينة/المنطقة/قيم الخصائص غير الموجودة
 * تصطدم بقيود المراجع فتنفجر 500. الإصلاح بالكود الحرفي من الأمر: حذف
 * الشرائح والخيارات الفارغة كلياً قبل أي كتابة (المسودة تقبل النقص)،
 * وكل رقم غير فارغ لا يطابق ^\d+(\.\d{1,3})?$ بعد تحويل الأرقام
 * العربية-الهندية يُرفض 400 draft_field_invalid مع errors:[{field,
 * code:"invalid"}]، والمراجع تُفحص وجودها وإلا 400 بالحقل نفسه،
 * وtranslateDomainError يعيد الحقل دائماً.
 *
 * القبول كما في الأمر: القيم الخاطئة والمراجع المفقودة تعيد 400 باسم
 * الحقل، والمسودة الناقصة (والصفوف الفارغة كلياً) تعيد 201.
 *
 * تكملة (مراجعة Manus 26/12/2026): الأنواع الخاطئة — كائن بدل مصفوفة
 * للأبناء الثلاثة كان يصل for..of في writeChildren فينفجر 500 (أو يُخزن
 * نفاية في لقطة المنشور)، والمعرّف النصي للأربعة كان يصل عمود العدد في
 * القاعدة فينفجر 500 — القبول: 400 draft_field_invalid بالحقل نفسه قبل
 * أي كتابة في المسارين، وnull وغياب الحقل يبقيان مقبولين (201/200).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let vendorCookie: string;

beforeAll(async () => {
  worker = await startWorker();
  vendorCookie = (await signInAs(worker, { sub: "p1b-d-ve", email: "p1b-d-ve@example.test" })).cookieHeader;
  const db = await rawDb(worker);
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
  await db.prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (1, 10, 'المادة', 1)").run();
  await db
    .prepare("INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (311, 1, 'كرتون', 1)")
    .run();
  const savedProfile = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/profile", {
    displayName: "مؤسسة القيم",
    vendorType: "shop",
    termsAccepted: true,
  });
  expect(savedProfile.status).toBe(200);
});

afterAll(async () => {
  await worker.close();
});

interface DraftErrorBody {
  error?: { code?: string; details?: { field?: string; errors?: { field: string; code: string }[] } };
}

describe("سوق-11: القيم الخاطئة تعيد 400 باسم الحقل والناقصة 201", () => {
  it("سعر «12,5» وشريحة بأرقام فاسدة تعيدان 400 draft_field_invalid بالحقل نفسه", async () => {
    const badPrice = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      price: "12,5",
    });
    expect(badPrice.status).toBe(400);
    const priceBody = (await badPrice.json()) as DraftErrorBody;
    expect(priceBody.error?.code).toBe("draft_field_invalid");
    expect(priceBody.error?.details?.field).toBe("price");
    expect(priceBody.error?.details?.errors).toEqual([{ field: "price", code: "invalid" }]);

    const badTier = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      tiers: [
        { fromQty: "10", unitPrice: "5.000" },
        { fromQty: "20", unitPrice: "12,5" },
      ],
    });
    expect(badTier.status).toBe(400);
    const tierBody = (await badTier.json()) as DraftErrorBody;
    expect(tierBody.error?.details?.field).toBe("tiers");
    expect(tierBody.error?.details?.errors).toEqual([{ field: "tiers", code: "invalid" }]);
  });

  it("الشريحة الفارغة كلياً (وجزئياً) تُحذف قبل أي كتابة — 201 ولا صف في الجدول", async () => {
    const db = await rawDb(worker);
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      tiers: [
        { fromQty: "", unitPrice: "" },
        { fromQty: "", unitPrice: "5.000" },
        { fromQty: "10", unitPrice: "12.000" },
      ],
      options: [
        { name: "", price: "3.000", minQty: "1", availability: "available" },
        { name: "طباعة الشعار", price: "", minQty: "", availability: "available" },
      ],
    });
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };
    /* الشريحة السليمة وحدها كُتبت — الفارغة كلياً وجزئياً حُذفتا
     * (NUMERIC(14,3) يعيد «10.000» بالصيغة القانونية الثلاثية). */
    const tiers = await db
      .prepare("SELECT from_qty, unit_price FROM mk_listing_tier WHERE listing_id = ?")
      .bind(listing.id)
      .all<{ from_qty: string; unit_price: string }>();
    expect(tiers.results.map(tier => `${tier.from_qty}/${tier.unit_price}`)).toEqual(["10.000/12.000"]);
    /* الخيار الفارغ الاسم حُذف، والسليم كُتب والقيم الناقصة NULL */
    const options = await db
      .prepare("SELECT name, price, min_qty FROM mk_listing_option WHERE listing_id = ?")
      .bind(listing.id)
      .all<{ name: string; price: string | null; min_qty: string | null }>();
    expect(options.results).toEqual([{ name: "طباعة الشعار", price: null, min_qty: null }]);
  });

  it("القسم أو الفرعي أو المدينة أو المنطقة أو قيمة الخاصية غير الموجودة: 400 بالحقل نفسه", async () => {
    const badCategory = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      categoryId: 9999,
    });
    expect(badCategory.status).toBe(400);
    expect(((await badCategory.json()) as DraftErrorBody).error?.details?.field).toBe("categoryId");

    const badSub = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      categoryId: 10,
      subcategoryId: 8888,
    });
    expect(badSub.status).toBe(400);
    expect(((await badSub.json()) as DraftErrorBody).error?.details?.field).toBe("subcategoryId");

    const badCity = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", { cityId: 777 });
    expect(badCity.status).toBe(400);
    expect(((await badCity.json()) as DraftErrorBody).error?.details?.field).toBe("cityId");

    const badArea = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", { areaId: 666 });
    expect(badArea.status).toBe(400);
    expect(((await badArea.json()) as DraftErrorBody).error?.details?.field).toBe("areaId");

    const badValue = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      categoryId: 10,
      subcategoryId: 11,
      propertyValueIds: [311, 999],
    });
    expect(badValue.status).toBe(400);
    expect(((await badValue.json()) as DraftErrorBody).error?.details?.field).toBe("propertyValueIds");
  });

  it("مسودة ناقصة تعيد 201 — والأرقام العربية-الهندية تُحوّل وتُقبل", async () => {
    const db = await rawDb(worker);
    /* المسودة تقبل النقص: جسم شبه فارغ */
    const empty = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {});
    expect(empty.status).toBe(201);

    /* «١٢.٥» رقم صحيح — يُحوّل ويُخزن 12.5 لا 500 ولا رفض */
    const arabic = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "أكياس بأرقام عربية",
      price: "١٢.٥",
      minQty: "١٠",
    });
    expect(arabic.status).toBe(201);
    const { listing } = (await arabic.json()) as { listing: { id: string } };
    const row = await db
      .prepare("SELECT price, min_qty FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ price: string | null; min_qty: string | null }>();
    /* NUMERIC(14,3) يعيد الصيغة الثلاثية القانونية */
    expect(row?.price).toBe("12.500");
    expect(row?.min_qty).toBe("10.000");
  });

  it("التحديث على مسودة قائمة بالقاعدة نفسها: 400 بالحقل ولا يفسد المحفوظ", async () => {
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "مسودة القيم الأصلية",
      price: "9.000",
    });
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };
    const badUpdate = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      price: "12,5",
    });
    expect(badUpdate.status).toBe(400);
    expect(((await badUpdate.json()) as DraftErrorBody).error?.details?.field).toBe("price");
    /* والمحفوظ السابق لم يتغير */
    const db = await rawDb(worker);
    const row = await db
      .prepare("SELECT price FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ price: string | null }>();
    expect(row?.price).toBe("9.000");
  });
});

describe("سوق-11 تكملة: الأنواع الخاطئة تعيد 400 بالحقل قبل أي كتابة لا 500", () => {
  it("كائن بدل مصفوفة لكل حقل من الثلاثة (tiers/options/propertyValueIds): 400 draft_field_invalid بالحقل نفسه في الإنشاء", async () => {
    /* tiers كائناً: كان يصل for..of في writeChildren فينفجر 500 */
    const badTiers = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      tiers: { fromQty: "10", unitPrice: "5.000" },
    });
    expect(badTiers.status).toBe(400);
    const tiersBody = (await badTiers.json()) as DraftErrorBody;
    expect(tiersBody.error?.code).toBe("draft_field_invalid");
    expect(tiersBody.error?.details?.field).toBe("tiers");
    expect(tiersBody.error?.details?.errors).toEqual([{ field: "tiers", code: "invalid" }]);

    /* options كائناً — المصير نفسه */
    const badOptions = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      options: { name: "طباعة الشعار", price: "3.000" },
    });
    expect(badOptions.status).toBe(400);
    const optionsBody = (await badOptions.json()) as DraftErrorBody;
    expect(optionsBody.error?.details?.field).toBe("options");
    expect(optionsBody.error?.details?.errors).toEqual([{ field: "options", code: "invalid" }]);

    /* propertyValueIds كائناً — intArrayOrNull يرفضه بالحقل */
    const badValues = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      propertyValueIds: { "311": true },
    });
    expect(badValues.status).toBe(400);
    const valuesBody = (await badValues.json()) as DraftErrorBody;
    expect(valuesBody.error?.details?.field).toBe("propertyValueIds");
    expect(valuesBody.error?.details?.errors).toEqual([{ field: "propertyValueIds", code: "invalid" }]);
  });

  it("معرّف نصي أو سالب أو كسري لكل واحد من الأربعة (categoryId/subcategoryId/cityId/areaId): 400 بالحقل نفسه — النصي كان 500 من القاعدة", async () => {
    const fields = ["categoryId", "subcategoryId", "cityId", "areaId"] as const;
    for (const field of fields) {
      /* نصي: كان يصل عمود العدد في القاعدة فينفجر 500 */
      const asText = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
        [field]: "abc",
      });
      expect(asText.status).toBe(400);
      expect(((await asText.json()) as DraftErrorBody).error?.details?.field).toBe(field);

      /* سالب: ليس عدداً صحيحاً موجباً */
      const negative = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
        [field]: -5,
      });
      expect(negative.status).toBe(400);
      expect(((await negative.json()) as DraftErrorBody).error?.details?.field).toBe(field);

      /* كسري: كذلك */
      const fractional = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
        [field]: 1.5,
      });
      expect(fractional.status).toBe(400);
      expect(((await fractional.json()) as DraftErrorBody).error?.details?.field).toBe(field);
    }
  });

  it("null وغياب الحقل يبقيان 201 — المسودة تقبل النقص ولا تُرفض بسبب حقل ناقص", async () => {
    const db = await rawDb(worker);
    /* الحقول السبعة كلها null: مقبولة ولا يُكتب أي صف أبناء */
    const withNulls = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "مسودة بقيم null",
      tiers: null,
      options: null,
      propertyValueIds: null,
      categoryId: null,
      subcategoryId: null,
      cityId: null,
      areaId: null,
    });
    expect(withNulls.status).toBe(201);
    const nullsListing = (await withNulls.json()) as { listing: { id: string } };
    const tierCount = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_tier WHERE listing_id = ?")
      .bind(nullsListing.listing.id)
      .first<{ n: number }>();
    expect(tierCount?.n).toBe(0);

    /* وغياب الحقول كلياً: كذلك (جسم بلا السبعة) */
    const missing = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "مسودة بغياب الحقول",
      price: "3.000",
    });
    expect(missing.status).toBe(201);
  });

  it("التحديث بالقاعدة نفسها: كائن بدل مصفوفة ومعرّف نصي وسالب 400 بالحقل ولا يفسد المحفوظ — وnull يقبل ولا يكتب أبناء", async () => {
    const created = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/listings", {
      title: "مسودة أنواع التحديث",
      price: "7.000",
      cityId: 1,
      areaId: 101,
      tiers: [{ fromQty: "10", unitPrice: "5.000" }],
    });
    expect(created.status).toBe(201);
    const { listing } = (await created.json()) as { listing: { id: string } };
    const db = await rawDb(worker);

    /* كائن بدل مصفوفة في التحديث — الثلاثة */
    const badTiers = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      tiers: { fromQty: "10" },
    });
    expect(badTiers.status).toBe(400);
    expect(((await badTiers.json()) as DraftErrorBody).error?.details?.field).toBe("tiers");

    const badOptions = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      options: { name: "x" },
    });
    expect(badOptions.status).toBe(400);
    expect(((await badOptions.json()) as DraftErrorBody).error?.details?.field).toBe("options");

    const badValues = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      propertyValueIds: { "311": true },
    });
    expect(badValues.status).toBe(400);
    expect(((await badValues.json()) as DraftErrorBody).error?.details?.field).toBe("propertyValueIds");

    /* معرّف نصي وسالب في التحديث — من الأربعة */
    const badCity = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      cityId: "abc",
    });
    expect(badCity.status).toBe(400);
    expect(((await badCity.json()) as DraftErrorBody).error?.details?.field).toBe("cityId");

    const badArea = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      areaId: -3,
    });
    expect(badArea.status).toBe(400);
    expect(((await badArea.json()) as DraftErrorBody).error?.details?.field).toBe("areaId");

    /* والمحفوظ السابق لم يتغير: السعر والمدينة والشريحة كما كانتا */
    const row = await db
      .prepare("SELECT price, city_id FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ price: string | null; city_id: number | null }>();
    expect(row?.price).toBe("7.000");
    expect(row?.city_id).toBe(1);
    const tiers = await db
      .prepare("SELECT from_qty, unit_price FROM mk_listing_tier WHERE listing_id = ?")
      .bind(listing.id)
      .all<{ from_qty: string; unit_price: string }>();
    expect(tiers.results.map(tier => `${tier.from_qty}/${tier.unit_price}`)).toEqual(["10.000/5.000"]);

    /* وnull في التحديث مقبول (200) — الحقول المرسلة null تُكتب فراغها ولا
     * يُكتب أي صف أبناء (tiers: null تفرغ الجدول — «كل حقل في الجسم يُكتب»). */
    const nulls = await apiPost(worker, vendorCookie, `/api/market/v2/vendor/listings/${listing.id}`, {
      tiers: null,
      options: null,
      propertyValueIds: null,
      categoryId: null,
      subcategoryId: null,
      cityId: null,
      areaId: null,
    });
    expect(nulls.status).toBe(200);
    const afterTiers = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_listing_tier WHERE listing_id = ?")
      .bind(listing.id)
      .first<{ n: number }>();
    expect(afterTiers?.n).toBe(0);
    const afterRow = await db
      .prepare("SELECT price, city_id FROM mk_listing WHERE id = ?")
      .bind(listing.id)
      .first<{ price: string | null; city_id: number | null }>();
    expect(afterRow?.price).toBe("7.000");
    expect(afterRow?.city_id).toBe(null);
  });
});
