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
import { randomUUID } from "node:crypto";

const VENDORS = [
  { id: "vnd_trial_1", name: "مؤسسة الخالد للتغليف", type: "manufacturer", verified: true, trust: "trusted", phone: "0795000001", area: "الجبيهة" },
  { id: "vnd_trial_2", name: "شركة الشرق للمواد الغذائية", type: "distributor", verified: false, trust: "new", phone: "0795000002", area: "الوسائل" },
  { id: "vnd_trial_3", name: "ورشة أبو حسين للنجارة", type: "local_maker", verified: true, trust: "new", phone: "0775000003", area: "الشط" },
  { id: "vnd_trial_4", name: "مطبخ أم كريم", type: "service_provider", verified: false, trust: "new", phone: "0785000004", area: "الهاشمي" },
  { id: "vnd_trial_5", name: "مؤسسة النور للنقل", type: "service_provider", verified: false, trust: "new", phone: "0795000005", area: "العقبة" },
  { id: "vnd_trial_6", name: "محل الزرقا للأدوات المنزلية", type: "shop", verified: false, trust: "new", phone: "0795000006", area: "الرصيفة" },
];

/** كل إعلان: عنوان، مورد، مدينة، سعر (mode, price)، توصيل، واتساب، وصورة (true = سجل صورة بلا ملف). */
const LISTINGS = [
  { title: "كراتين شحن مضلعة مقواة 40×30 سم للأغراض الثقيلة", vendor: 0, city: "عمان", mode: "fixed", price: "0.650", unit: "كرتون", minQty: "50", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 2 },
  { title: "أكياس ورقية كرافت بنية بأحجام متعددة للمخابز والمقاهي والمطاعم في عمّان والزرقاء", vendor: 0, city: "عمان", mode: "tiered", price: null, unit: "كيس", minQty: "100", delivery: "deliver", whatsapp: "other", channel: "whatsapp", photo: false, age: 5, tiers: [["100", "0.120"], ["500", "0.095"], ["1000", "0.080"]] },
  { title: "سكوتش لاصق شفاف 48 ملم", vendor: 0, city: "الزرقاء", mode: "fixed", price: "0.900", unit: "لفافة", minQty: "12", delivery: "pickup", whatsapp: "none", channel: "call", photo: true, age: 1 },
  { title: "علب كرتون مخصصة بالشعار", vendor: 0, city: "عمان", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 9 },
  { title: "فوارغ بلاستيكية للمشروبات الغازية", vendor: 1, city: "الزرقاء", mode: "fixed", price: "0.085", unit: "حبة", minQty: "1000", delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: false, age: 3 },
  { title: "سكر ناعم كيس 50 كغم", vendor: 1, city: "عمان", mode: "from", price: "32.000", unit: "كيس", minQty: "10", delivery: "deliver", whatsapp: "same", channel: "call", photo: true, age: 12 },
  { title: "زيت زيتون بكر ممتاز عبوة 16 لتر من أرض إربد — عبوات كبيرة للمطاعم", vendor: 1, city: "إربد", mode: "fixed", price: "85.000", unit: "عبوة", minQty: "4", delivery: "deliver", whatsapp: "other", channel: "whatsapp", photo: false, age: 4 },
  { title: "طحين أبيض درجة أولى", vendor: 1, city: "إربد", mode: "contact", price: null, unit: null, minQty: null, delivery: "pickup", whatsapp: "none", channel: "call", photo: false, age: 20 },
  { title: "طاولة خشب جوز مصنوعة يدوياً بمقاس 120×80 سم", vendor: 2, city: "إربد", mode: "fixed", price: "180.000", unit: "طاولة", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: true, age: 2 },
  { title: "أبواب خشبية داخلية صناعة يدوية", vendor: 2, city: "إربد", mode: "from", price: "120.000", unit: "باب", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 6 },
  { title: "خزائن مطابخ على المقاس", vendor: 2, city: "عمان", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "other", channel: "call", photo: false, age: 1 },
  { title: "صيانة أفران غاز في المنزل", vendor: 2, city: "الرصيفة", mode: "fixed", price: "15.000", unit: "زيارة", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 8 },
  { title: "كيك مناسبات ومواليد بتصاميم مخصصة", vendor: 3, city: "الرصيفة", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: true, age: 3 },
  { title: "كب كيك بالشوكولاتة — طلب 12 حبة", vendor: 3, city: "الرصيفة", mode: "fixed", price: "6.000", unit: "حبة", minQty: "12", delivery: "pickup", whatsapp: "same", channel: "whatsapp", photo: false, age: 2 },
  { title: "ورق عنب محشي ورقياً بطلب مسبق لطلبات المناسبات والاجتماعات العائلية الكبيرة", vendor: 3, city: "الرصيفة", mode: "fixed", price: "1.250", unit: "حبة", minQty: "50", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 15 },
  { title: "نقل أثاث داخل عمّان", vendor: 4, city: "عمان", mode: "from", price: "25.000", unit: "نقلة", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 7 },
  { title: "شحن برادات مبردة إلى العقبة", vendor: 4, city: "العقبة", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "other", channel: "whatsapp", photo: false, age: 10 },
  { title: "توصيل طلبات للمطاعم", vendor: 4, city: "الزرقاء", mode: "fixed", price: "3.500", unit: "طلب", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 1 },
  { title: "أدوات مائدة ستانلس ستيل 24 قطعة", vendor: 5, city: "العقبة", mode: "fixed", price: "22.000", unit: "طقم", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: true, age: 5 },
  { title: "قدور ضغط 10 لتر", vendor: 5, city: "العقبة", mode: "contact", price: null, unit: null, minQty: null, delivery: "pickup", whatsapp: "none", channel: "call", photo: false, age: 18 },
  { title: "مفارش سرير قطنية 100% بألوان متعددة ومقاسات الملك والكوين والستاندرد", vendor: 5, city: "عمان", mode: "tiered", price: null, unit: "مفرش", minQty: "5", delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: false, age: 11, tiers: [["5", "9.500"], ["20", "8.750"]] },
  { title: "مناشف حمام 12 قطعة", vendor: 5, city: "الزرقاء", mode: "fixed", price: "14.000", unit: "طقم", minQty: "1", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 2 },
  { title: "ثلاجة عرض محلات", vendor: 5, city: "الرصيفة", mode: "contact", price: null, unit: null, minQty: null, delivery: "pickup", whatsapp: "other", channel: "call", photo: false, age: 30 },
  { title: "ماكينة قهوة إسبريسو", vendor: 5, city: "عمان", mode: "fixed", price: "145.000", unit: "ماكينة", minQty: "1", delivery: "pickup", whatsapp: "same", channel: "call", photo: true, age: 40 },
  { title: "ليفانات تغليف هوائية", vendor: 0, city: "إربد", mode: "fixed", price: "2.200", unit: "كغم", minQty: "5", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 3 },
  { title: "فوم قطع حماية للأثاث والأجهزة أثناء النقل والتخزين بسمك 3 سم وأحجام حسب الطلب", vendor: 0, city: "الرصيفة", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "other", channel: "call", photo: false, age: 13 },
  { title: "صناديق خشبية للتصدير", vendor: 2, city: "إربد", mode: "fixed", price: "9.000", unit: "صندوق", minQty: "10", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 6 },
  { title: "توصيل ماء للمحلات والمنازل", vendor: 4, city: "الرصيفة", mode: "fixed", price: "1.000", unit: "كرتونة", minQty: "10", delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: false, age: 4 },
  { title: "معجون طماطم عبوة 3 كغم", vendor: 1, city: "العقبة", mode: "fixed", price: "2.750", unit: "عبوة", minQty: "12", delivery: "deliver", whatsapp: "same", channel: "call", photo: false, age: 16 },
  { title: "بهارات مطحونة معبأة", vendor: 1, city: "الرصيفة", mode: "contact", price: null, unit: null, minQty: null, delivery: "pickup", whatsapp: "none", channel: "call", photo: false, age: 22 },
  { title: "مظلات وحمايات شمسية للسيارات", vendor: 2, city: "الزرقاء", mode: "from", price: "35.000", unit: "مظلة", minQty: "1", delivery: "deliver", whatsapp: "other", channel: "call", photo: false, age: 9 },
  { title: "تنسيق حدائق وصيانة دورية", vendor: 4, city: "عمان", mode: "contact", price: null, unit: null, minQty: null, delivery: "deliver", whatsapp: "same", channel: "whatsapp", photo: false, age: 5 },
];

/** فئة تقريبية لكل عنوان — تُطابق مع أسماء الأقسام الحقيقية في قاعدة الاختبار. */
const CATEGORY_HINTS = [
  "التغليف", "التغليف", "التغليف", "التغليف", "المواد", "المواد", "المواد", "المواد", "النجارة", "النجارة", "النجارة", "الصيانة",
  "المطابخ", "المطابخ", "المطابخ", "النقل", "النقل", "النقل", "الأدوات", "الأدوات", "الأدوات", "الأدوات", "الأدوات", "الأدوات",
  "الأدوات", "التغليف", "التغليف", "النجارة", "النقل", "المواد", "المواد", "النجارة", "الحدائق",
];

export async function seedMarketTrialListings(sql, { normalize }) {
  const categories = await sql`SELECT id, parent_id, name_full FROM mk_category WHERE is_active = true ORDER BY sort, id`;
  const mains = categories.filter(category => category.parent_id === null);
  const subs = categories.filter(category => category.parent_id !== null);
  const pickCategory = hint => {
    const main = mains.find(category => category.name_full.includes(hint)) ?? mains[0];
    const sub = subs.find(category => category.parent_id === main.id) ?? null;
    return { main, sub };
  };
  const cities = await sql`SELECT c.id AS city_id, c.name_ar AS city, a.id AS area_id, a.name_ar AS area FROM mk_city c LEFT JOIN mk_area a ON a.city_id = c.id ORDER BY c.sort, a.sort`;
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
    inserted.push({ id, title: listing.title, mode: listing.mode, photo: listing.photo, city: listing.city, phone: vendor.phone, whatsapp: listing.whatsapp });
  }
  return inserted;
}
