/**
 * سوق-34 (أمر باقي السوق 27/12/2026): الخادم يعيد «saved» في بطاقات
 * التصفح للمسجل وحده — طلب واحد لكل صفحة (لا طلب لكل بطاقة)، والحقل
 * غائب كلياً عن رد الزائر (مع سوق-49: رد المسجل خاص بلا تخزين أصلاً).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { normalizeArabicText } from "../domain/marketText.ts";

let worker: WorkerInstance;
let cookieA: string;
let cookieB: string;
let idA: string;

beforeAll(async () => {
  worker = await startWorker();
  cookieA = (await signInAs(worker, { sub: "gs_sv_a", email: "sv-a@x.test", name: "حاطب حفظ" })).cookieHeader;
  cookieB = (await signInAs(worker, { sub: "gs_sv_b", email: "sv-b@x.test", name: "مشتري بلا حفظ" }))
    .cookieHeader;
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT id FROM network_identity WHERE email = 'sv-a@x.test'")
    .all<{ id: string }>();
  idA = rows.results[0]!.id;
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db
    .prepare(
      "INSERT INTO mk_area (id, city_id, name_ar, name_latin, sort) VALUES (101, 1, 'خلدا', 'Khalda', 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'علب وصناديب كرتون', NULL, NULL, 'product', true, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at) VALUES ('idt_sv','gs_sv','sv@x.y','مؤسسة الحفظ',1,1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, created_at, updated_at) VALUES " +
        "('vnd_sv', 'idt_sv', 'مؤسسة الحفظ', 'manufacturer', 'verified', 'trusted', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, price_mode, price, unit, min_qty, availability, condition, made_in_jordan, delivery_mode, city_id, area_id, status, published_at, created_at, updated_at) " +
        "VALUES ('lst_sv', 'vnd_sv', 'product', 10, 11, 'كرتون حفظ', ?, 'fixed', '9.500', 'carton', 5, 'available', null, false, 'deliver', 1, 101, 'published', 100, 1, 1)",
    )
    .bind(normalizeArabicText("كرتون حفظ"))
    .run();
  /* المستخدم الأول حفظ الإعلان؛ والثاني لم يحفظ شيئاً. */
  await db
    .prepare(
      "INSERT INTO mk_saved (identity_id, listing_id, created_at, price_at_save) VALUES (?, 'lst_sv', 200, 9.5)",
    )
    .bind(idA)
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-34 — saved في بطاقات التصفح للمسجل وحده", () => {
  it("الزائر: الحقل غائب كلياً عن البطاقة", async () => {
    const response = await apiGet(worker, null, "/api/market/v2/listings?sort=newest");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: Record<string, unknown>[] };
    expect(body.items.length).toBeGreaterThan(0);
    const mine = body.items.find(item => item.id === "lst_sv");
    expect(mine).toBeDefined();
    expect("saved" in (mine as object)).toBe(false);
  });

  it("المسجل الذي حفظ: saved=true في البطاقة نفسها", async () => {
    const response = await apiGet(worker, cookieA, "/api/market/v2/listings?sort=newest");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as { items: { id: string; saved?: boolean }[] };
    expect(body.items.find(item => item.id === "lst_sv")?.saved).toBe(true);
  });

  it("مسجل لم يحفظ: الحقل موجود بقيمة false", async () => {
    const response = await apiGet(worker, cookieB, "/api/market/v2/listings?sort=newest");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { id: string; saved?: boolean }[] };
    expect(body.items.find(item => item.id === "lst_sv")?.saved).toBe(false);
  });

  it("الرئيسية: نفس القرار في «أحدث الإعلانات» — محفوظ للأول وfalse للثاني", async () => {
    const first = await apiGet(worker, cookieA, "/api/market/v2/home");
    expect(
      ((await first.json()) as { latest: { id: string; saved?: boolean }[] }).latest.find(
        item => item.id === "lst_sv",
      )?.saved,
    ).toBe(true);
    const second = await apiGet(worker, cookieB, "/api/market/v2/home");
    expect(
      ((await second.json()) as { latest: { id: string; saved?: boolean }[] }).latest.find(
        item => item.id === "lst_sv",
      )?.saved,
    ).toBe(false);
  });
});
