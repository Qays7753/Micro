/**
 * إعلانات تجريبية للسوق (أمر «أقسام خارج نماذج المال» 2/1/2027 — ف32): 32
 * إعلاناً منشوراً متنوعاً من 6 موردين في 5 مدن، منها عناوين طويلة، وبلا
 * صورة، وبلا سعر (السعر عند التواصل)، وبأسعار ثابتة وشرائح و«يبدأ من».
 * بيانات محلية أو اختبارية فقط: تُزرع في قاعدة الاختبار المدمجة بواسطة
 * سكربت الجولة market-walk-e2e.mjs، ولا تدخل أي ترحيل ولا الإنتاج.
 *
 * الاستعمال: seedMarketTrialListings(sql, { normalize }) حيث sql عميل
 * «postgres» على قاعدة الاختبار، وnormalize دالة تطبيع العربية للبحث.
 */
import { readFileSync } from "node:fs";

const DATA = JSON.parse(readFileSync(new URL("./market-trial-listings.json", import.meta.url), "utf8"));
const VENDORS = DATA.vendors;
const LISTINGS = DATA.listings;
const CATEGORY_HINTS = DATA.categoryHints;

export async function seedMarketTrialListings(sql, { normalize }) {
  const categories =
    await sql`SELECT id, parent_id, name_full FROM mk_category WHERE is_active = true ORDER BY sort, id`;
  const mains = categories.filter(category => category.parent_id === null);
  const subs = categories.filter(category => category.parent_id !== null);
  const pickCategory = hint => {
    const main = mains.find(category => category.name_full.includes(hint)) ?? mains[0];
    const sub = subs.find(category => category.parent_id === main.id) ?? null;
    return { main, sub };
  };
  const cities =
    await sql`SELECT c.id AS city_id, c.name_ar AS city, a.id AS area_id, a.name_ar AS area FROM mk_city c LEFT JOIN mk_area a ON a.city_id = c.id ORDER BY c.sort, a.sort`;
  const cityByName = new Map();
  for (const row of cities) {
    if (!cityByName.has(row.city)) cityByName.set(row.city, []);
    cityByName.get(row.city).push(row);
  }
  const now = Date.now();
  for (const [index, vendor] of VENDORS.entries()) {
    const identityId = `idt_trial_${index + 1}`;
    await sql`INSERT INTO network_identity (id, google_sub, email, display_name, created_at, last_seen_at)
      VALUES (${identityId}, ${`gs_trial_${index + 1}`}, ${`trial${index + 1}@example.com`}, ${vendor.name}, 1, 1)
      ON CONFLICT (id) DO NOTHING`;
    await sql`INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at)
      VALUES (${vendor.id}, ${identityId}, ${vendor.name}, ${vendor.type}, '2026-12-16', ${vendor.verified ? "verified" : "none"}, ${vendor.trust}, 1, 1)
      ON CONFLICT (id) DO NOTHING`;
  }
  const inserted = [];
  for (const [index, listing] of LISTINGS.entries()) {
    const vendor = VENDORS[listing.vendor];
    const { main, sub } = pickCategory(CATEGORY_HINTS[index] ?? "");
    const places = cityByName.get(listing.city) ?? [...cityByName.values()][0];
    const place = places.find(row => row.area === vendor.area) ?? places[0];
    const id = `lst_trial_${index + 1}`;
    const photoId = listing.photo ? `med_trial_${index + 1}` : null;
    if (photoId !== null) {
      await sql`INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at)
        VALUES (${photoId}, ${`trial/${photoId}.jpg`}, ${`idt_trial_${listing.vendor + 1}`}, 'market_listing_media', 'image/jpeg', 1024, 'approved', 1)
        ON CONFLICT (id) DO NOTHING`;
    }
    await sql`INSERT INTO mk_listing (id, vendor_id, kind, category_id, subcategory_id, title, title_norm, description, description_norm,
        price_mode, price, unit, min_qty, multiplier, availability, condition, made_in_jordan, delivery_mode, city_id, area_id,
        contact_phone, whatsapp_mode, whatsapp_phone, preferred_channel, contact_hours, payment_methods, status, published_at, last_confirmed_at, created_at, updated_at)
      VALUES (${id}, ${vendor.id}, 'product', ${main.id}, ${sub?.id ?? null}, ${listing.title}, ${normalize(listing.title)},
        ${`وصف تجريبي للإعلان: ${listing.title}.`}, ${normalize(`وصف تجريبي للإعلان: ${listing.title}.`)},
        ${listing.mode}, ${listing.price}, ${listing.unit}, ${listing.minQty}, 1, 'available', 'new', true, ${listing.delivery}, ${place.city_id}, ${place.area_id},
        ${vendor.phone}, ${listing.whatsapp}, ${listing.whatsapp === "other" ? `07${vendor.phone.slice(2)}` : null}, ${listing.channel},
        ${sql.json({ always: true, days: null, from: null, to: null })}, ${sql.array(["cash"])}, 'published', ${now - listing.age * 86_400_000}, ${now - listing.age * 86_400_000}, ${now - listing.age * 86_400_000}, ${now})`;
    for (const [tierIndex, tier] of (listing.tiers ?? []).entries()) {
      await sql`INSERT INTO mk_listing_tier (id, listing_id, from_qty, unit_price) VALUES (${"tier_trial_" + index + "_" + tierIndex}, ${id}, ${tier[0]}, ${tier[1]})`;
    }
    if (photoId !== null) {
      await sql`INSERT INTO mk_listing_media (listing_id, media_id, sort, kind) VALUES (${id}, ${photoId}, 0, 'cover')`;
    }
    inserted.push({
      id,
      title: listing.title,
      mode: listing.mode,
      photo: listing.photo,
      city: listing.city,
      phone: vendor.phone,
      whatsapp: listing.whatsapp,
    });
  }
  return inserted;
}
