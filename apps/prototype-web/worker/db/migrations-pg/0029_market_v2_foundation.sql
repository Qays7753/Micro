-- 0029 — Market v2 foundation (سوق Micro — الموجة 0، أمر
-- docs/market/orders/wave-0.md الخطوة 2؛ الجداول من الكونسبت §6–§18
-- ومواصفة الشاشات الجزء 3).
--
-- Posture (owner decision MK-03, same as delivery D-003): there are NO users
-- and NO data in production — every mk_* table below is created empty, a
-- clean new schema with no migration of anything. The old market machinery
-- (supplier_profile, supplier_listing, market_*) stays COMPLETELY untouched
-- and keeps serving the live market until wave 8 removes it with its tables.
-- This file is ADDITIVE ONLY: no table dropped, no existing table altered, no
-- existing screen or route touched.
--
-- Repository conventions (per the order): entity ids TEXT, times BIGINT in
-- milliseconds, money/quantities NUMERIC(14,3) (spec §22.3: three decimals —
-- 0.220 JOD unit prices), reference ids INTEGER (they are seeded reference
-- rows, and the deliver/serves city arrays are INT[] exactly as ordered),
-- log tables BIGINT GENERATED ALWAYS AS IDENTITY (network_notification and
-- market_report style). listing_no is the public «الإعلان 20931» number —
-- GENERATED ALWAYS AS IDENTITY (sequential, never reused), UNIQUE like
-- delivery_booking.booking_no.
--
-- Repository-only migration (same posture as every file before it): the
-- test harness and the operator's documented db:migrate step apply it; no
-- live execution from this branch.

-- ───────────────────────── Reference data (§6, §7) ─────────────────────────

CREATE TABLE IF NOT EXISTS mk_city (
  id INTEGER PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_latin TEXT,
  sort INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mk_area (
  id INTEGER PRIMARY KEY,
  city_id INTEGER NOT NULL REFERENCES mk_city(id),
  name_ar TEXT NOT NULL,
  name_latin TEXT,
  sort INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mk_area_city ON mk_area(city_id, sort);

-- kind: 'product' | 'service' for typed mains; 'both' is «أخرى» alone
-- (concept §6.1, decision 20/37) — the editor asks «منتج أم خدمة؟» there only.
CREATE TABLE IF NOT EXISTS mk_category (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES mk_category(id),
  name_full TEXT NOT NULL,
  name_short TEXT,
  icon TEXT,
  kind TEXT CHECK (kind IN ('product', 'service', 'both')),
  sort INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_mk_category_parent ON mk_category(parent_id, sort);

-- Section properties (§6.3): up to 3 per main, each with its value list.
CREATE TABLE IF NOT EXISTS mk_property (
  id INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES mk_category(id),
  name TEXT NOT NULL,
  sort INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mk_property_value (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES mk_property(id),
  value TEXT NOT NULL,
  sort INTEGER NOT NULL
);

-- ───────────────────────── Vendor (§14) ─────────────────────────

-- vendor_type: the seven types of §14.1 (مصنّع · مستورد · موزّع · تاجر جملة ·
-- محل · منتج محلي · مقدم خدمة). verified_media_id is the السجل التجاري /
-- رخصة المهن upload (§14.4) — never shown publicly. trust_level is the
-- internal graduated-trust state (§17.3), never surfaced as a word.
CREATE TABLE IF NOT EXISTS mk_vendor (
  id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL UNIQUE REFERENCES network_identity(id),
  display_name TEXT NOT NULL,
  vendor_type TEXT NOT NULL
    CHECK (vendor_type IN ('manufacturer', 'importer', 'distributor', 'wholesaler',
                           'shop', 'local_maker', 'service_provider')),
  terms_version TEXT,
  verified_status TEXT NOT NULL DEFAULT 'none'
    CHECK (verified_status IN ('none', 'pending', 'verified', 'rejected')),
  verified_media_id TEXT REFERENCES media_object(id),
  verified_reason TEXT,
  trust_level TEXT NOT NULL DEFAULT 'new' CHECK (trust_level IN ('new', 'trusted')),
  city_id INTEGER REFERENCES mk_city(id),
  area_id INTEGER REFERENCES mk_area(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

-- «منطقتي» (§7.3 / مواصفة 3.8): one row per account, asked once.
CREATE TABLE IF NOT EXISTS mk_user_location (
  identity_id TEXT PRIMARY KEY REFERENCES network_identity(id),
  city_id INTEGER REFERENCES mk_city(id),
  area_id INTEGER REFERENCES mk_area(id),
  updated_at BIGINT NOT NULL
);

-- ───────────────────────── Listing (§8, §9, §11) ─────────────────────────

-- Drafts accept incompleteness (§16: «المسودة تقبل النقص»), so content
-- fields are nullable and completed at submission; state fields carry their
-- defaults. price_mode: fixed | tiered («حسب الكمية») | from («يبدأ من») |
-- contact («السعر عند التواصل») — §8.3. condition is products-only; 'busy'
-- availability is services-only («مشغول حالياً»).
CREATE TABLE IF NOT EXISTS mk_listing (
  id TEXT PRIMARY KEY,
  listing_no BIGINT GENERATED ALWAYS AS IDENTITY,
  vendor_id TEXT NOT NULL REFERENCES mk_vendor(id),
  kind TEXT CHECK (kind IN ('product', 'service')),
  category_id INTEGER REFERENCES mk_category(id),
  subcategory_id INTEGER REFERENCES mk_category(id),
  title TEXT,
  title_norm TEXT,
  description TEXT,
  description_norm TEXT,
  price_mode TEXT CHECK (price_mode IN ('fixed', 'tiered', 'from', 'contact')),
  price NUMERIC(14,3),
  price_note TEXT,
  unit TEXT,
  unit_other TEXT,
  min_qty NUMERIC(14,3),
  multiplier NUMERIC(14,3) NOT NULL DEFAULT 1,
  condition TEXT CHECK (condition IN ('new', 'used')),
  made_in_jordan BOOLEAN NOT NULL DEFAULT FALSE,
  availability TEXT CHECK (availability IN ('available', 'on_order', 'out_of_stock', 'busy')),
  delivery_mode TEXT CHECK (delivery_mode IN ('deliver', 'pickup')),
  deliver_city_ids INT[],
  serves_city_ids INT[],
  city_id INTEGER REFERENCES mk_city(id),
  area_id INTEGER REFERENCES mk_area(id),
  contact_phone TEXT,
  whatsapp_mode TEXT CHECK (whatsapp_mode IN ('same', 'other', 'none')),
  whatsapp_phone TEXT,
  preferred_channel TEXT CHECK (preferred_channel IN ('call', 'whatsapp')),
  contact_hours JSONB,
  payment_methods TEXT[],
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'needs_edit', 'rejected', 'published',
                      'needs_confirm', 'hidden', 'paused', 'admin_suspended', 'deleted')),
  revision_status TEXT NOT NULL DEFAULT 'none' CHECK (revision_status IN ('none', 'pending')),
  published_at BIGINT,
  last_confirmed_at BIGINT,
  views_count INTEGER NOT NULL DEFAULT 0,
  admin_reason TEXT,
  rejection_reason TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted_at BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mk_listing_no ON mk_listing(listing_no);

CREATE INDEX IF NOT EXISTS idx_mk_listing_status_published
  ON mk_listing(status, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_mk_listing_category
  ON mk_listing(category_id, subcategory_id);

CREATE INDEX IF NOT EXISTS idx_mk_listing_city_area
  ON mk_listing(city_id, area_id);

CREATE INDEX IF NOT EXISTS idx_mk_listing_vendor ON mk_listing(vendor_id, updated_at);

CREATE INDEX IF NOT EXISTS idx_mk_listing_title_norm ON mk_listing(title_norm);

CREATE INDEX IF NOT EXISTS idx_mk_listing_description_norm ON mk_listing(description_norm);

CREATE INDEX IF NOT EXISTS idx_mk_listing_deliver_cities ON mk_listing USING GIN (deliver_city_ids);

CREATE INDEX IF NOT EXISTS idx_mk_listing_payment_methods ON mk_listing USING GIN (payment_methods);

-- Photos: 1..6, first is the cover (§8.6); media rows live in media_object.
CREATE TABLE IF NOT EXISTS mk_listing_media (
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  media_id TEXT NOT NULL REFERENCES media_object(id),
  sort INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'gallery' CHECK (kind IN ('cover', 'gallery')),
  PRIMARY KEY (listing_id, media_id)
);

-- Product options (§8.2): up to 20, distinct names, own price / min / availability.
CREATE TABLE IF NOT EXISTS mk_listing_option (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  name TEXT NOT NULL,
  price NUMERIC(14,3),
  min_qty NUMERIC(14,3),
  availability TEXT CHECK (availability IN ('available', 'on_order', 'out_of_stock', 'busy')),
  sort INTEGER NOT NULL DEFAULT 0
);

-- Price tiers (§8.3 «حسب الكمية»): 2..6, bounds increase, unit price never rises.
CREATE TABLE IF NOT EXISTS mk_listing_tier (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  from_qty NUMERIC(14,3) NOT NULL,
  unit_price NUMERIC(14,3) NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

-- The chosen values of the section properties (§6.3) on a listing.
CREATE TABLE IF NOT EXISTS mk_listing_property_value (
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  property_value_id INTEGER NOT NULL REFERENCES mk_property_value(id),
  PRIMARY KEY (listing_id, property_value_id)
);

-- ───────────────────────── Contact, views, saved (§12, §13) ─────────────────────────

-- Every contact press is logged (§12.6); the (identity_id, created_at) index
-- IS the hidden daily guard (§12.5): 50 distinct vendors per day, never shown.
CREATE TABLE IF NOT EXISTS mk_contact_event (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  channel TEXT NOT NULL CHECK (channel IN ('call', 'whatsapp')),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mk_contact_event_identity
  ON mk_contact_event(identity_id, created_at);

CREATE INDEX IF NOT EXISTS idx_mk_contact_event_listing
  ON mk_contact_event(listing_id, created_at);

-- Daily view counters (§11: «شوهد 320 مرة»).
CREATE TABLE IF NOT EXISTS mk_listing_view (
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  day DATE NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (listing_id, day)
);

-- Saved listings (§13.1) with the price at save time for «تغيّر السعر».
CREATE TABLE IF NOT EXISTS mk_saved (
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  created_at BIGINT NOT NULL,
  price_at_save NUMERIC(14,3),
  PRIMARY KEY (identity_id, listing_id)
);

-- ───────────────────────── Reports and reachability (§12.7, §18) ─────────────────────────

-- «سبب آخر» requires details (§18.1); one report per listing per account
-- (§18.1) — the unique index enforces it at the schema level.
CREATE TABLE IF NOT EXISTS mk_report (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_identity_id TEXT NOT NULL REFERENCES network_identity(id),
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  reason TEXT NOT NULL
    CHECK (reason IN ('misleading', 'out_of_scope', 'spam', 'phone_dead', 'fraud', 'other')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'action_taken', 'no_violation')),
  decision_note TEXT,
  decided_by TEXT,
  decided_at BIGINT,
  notified_at BIGINT,
  created_at BIGINT NOT NULL,
  CONSTRAINT mk_report_other_requires_details
    CHECK (reason <> 'other' OR (details IS NOT NULL AND btrim(details) <> ''))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mk_report_reporter_listing
  ON mk_report(reporter_identity_id, listing_id);

-- «هل وصلت للمورد؟» (§12.7): one answer per listing per account per day,
-- with the reason required when the answer is «لا».
CREATE TABLE IF NOT EXISTS mk_reachability (
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  listing_id TEXT NOT NULL REFERENCES mk_listing(id),
  day DATE NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('yes', 'no')),
  reason TEXT CHECK (reason IN ('no_answer', 'wrong_number', 'unavailable', 'other')),
  PRIMARY KEY (identity_id, listing_id, day),
  CONSTRAINT mk_reachability_no_requires_reason
    CHECK (answer <> 'no' OR (reason IS NOT NULL))
);

-- ───────────────────────── Notifications and settings (§19, مواصفة 3.2) ─────────────────────────

CREATE TABLE IF NOT EXISTS mk_notification (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  kind TEXT NOT NULL,
  params JSONB,
  listing_id TEXT REFERENCES mk_listing(id),
  read_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mk_notification_identity
  ON mk_notification(identity_id, created_at);

-- Every tunable of مواصفة 3.2 lives here as a settings row, never a hard
-- constant in code (مواصفة الجزء 12: «كل القيم في 3.2 إعدادات»).
CREATE TABLE IF NOT EXISTS mk_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
