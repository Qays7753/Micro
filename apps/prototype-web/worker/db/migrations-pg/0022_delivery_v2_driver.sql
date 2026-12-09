-- 0022 — Delivery v2 driver (خطة ديليفري الجزء 3أ — السائق، التقديم
-- والقبول؛ docs/delivery/prompts/build-2-to-4.md §المرحلة 3، الخطة
-- §المرحلة 3/الجزء 3أ، المواصفة §9 شاشات D-01 إلى D-16 و§10 شاشات
-- A-01 إلى A-07).
--
-- This is the driver slice of the unified delivery build, applied on the
-- EMPTY production database (owner decision D-003: no users and no data —
-- every column and table below is created empty; the v1 delivery_request
-- machinery stays untouched until part 4ب removes it after the replacement
-- works).
--
-- What this migration creates (each decision's source — data-model.md §3
-- and the spec screen by each column):
--
-- 1. driver_profile v2 columns — the 8-step application draft saved per
--    step (D-02 «حفظ كل خطوة» — decision 11), the national ID (10 digits,
--    admin-only — D-02.1), the home governorate/area (D-02.4), the served
--    governorates, the personal photo (D-02.1), full-day (D-02.7/D-13),
--    the two application consents with their text copy (D-02.8 — «يسجّل
--    الموافقة: المستخدم والوقت ونسخة النص»), the submission clock and the
--    resubmission diff (A-02 «معاد تقديمها» / A-03 «ما تغيّر»), the admin
--    fix-steps of a rejection (A-03 «ماذا يجب أن يصحّح» — D-02 «العودة بعد
--    رفض»), and the suspension reason (A-07 — «يصل إلى السائق»).
-- 2. driver_vehicle v2 columns — the closed 7-type vehicle list (annex م.1)
--    and the plate number (D-02.2 — admin/late-visible per decision 17).
-- 3. driver_route_price — one price per unordered province pair, valid in
--    both directions (D-02.5 «كل سعر للاتجاهين» — stored direction-normalized
--    so the UNIQUE triple makes the reverse row impossible; «داخل
--    {محافظتك}» is from = to = home).
-- 4. driver_route — the fixed lines (D-02.6/D-15: days + from + the
--    multi-destination «إلى» + one pickup time + the «لن أخرج هذا الأسبوع»
--    weekly pause that returns by itself on Saturday — D-13).
-- 5. driver_profile_change — the D-16 «عدّل معلوماتي» pending edit that
--    goes through admin review (A-04) before any of the identity fields
--    (name/phone/photo/vehicle/plate/documents) change.
-- 6. media_object purpose widening — ONE additive value 'driver_photo' for
--    the D-02.1 personal photo. The constraint keeps its name and every
--    existing purpose stays valid, so market/delivery v1 behavior is
--    untouched (the mark entry in db-migrate.expected.mjs proves the
--    widened definition is the applied one).
--
-- No statement touches mango v2, market, or any shared component: this
-- file only ADDS columns to the two delivery driver tables, creates three
-- new delivery tables, and widens one media purpose CHECK additively.
-- driver_evidence (identity/license/vehicle_ownership + expires_at +
-- review) and driver_profile.accepting_new keep serving v2 exactly as
-- data-model.md §3 says («يبقى»).

ALTER TABLE driver_profile ADD COLUMN v2_draft_json TEXT;
ALTER TABLE driver_profile ADD COLUMN national_id_no TEXT;
ALTER TABLE driver_profile ADD COLUMN home_governorate TEXT;
ALTER TABLE driver_profile ADD COLUMN home_area TEXT;
ALTER TABLE driver_profile ADD COLUMN serving_governorates_json TEXT;
ALTER TABLE driver_profile ADD COLUMN photo_media_id TEXT REFERENCES media_object(id);
ALTER TABLE driver_profile ADD COLUMN full_day_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE driver_profile ADD COLUMN full_day_price_minor TEXT;
ALTER TABLE driver_profile ADD COLUMN consent_micro_at BIGINT;
ALTER TABLE driver_profile ADD COLUMN consent_personal_at BIGINT;
ALTER TABLE driver_profile ADD COLUMN consent_text TEXT;
ALTER TABLE driver_profile ADD COLUMN v2_submitted_at BIGINT;
ALTER TABLE driver_profile ADD COLUMN v2_resubmitted_at BIGINT;
ALTER TABLE driver_profile ADD COLUMN v2_changed_json TEXT;
ALTER TABLE driver_profile ADD COLUMN v2_last_submitted_json TEXT;
ALTER TABLE driver_profile ADD COLUMN v2_fix_steps_json TEXT;
ALTER TABLE driver_profile ADD COLUMN suspended_reason TEXT;

ALTER TABLE driver_vehicle ADD COLUMN vehicle_type TEXT
  CHECK (vehicle_type IS NULL OR vehicle_type IN
    ('motorcycle', 'sedan', 'suv', 'small_van', 'pickup', 'large_van', 'small_truck'));
ALTER TABLE driver_vehicle ADD COLUMN plate_no TEXT;

CREATE INDEX IF NOT EXISTS idx_driver_vehicle_plate
  ON driver_vehicle(plate_no) WHERE plate_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS driver_route_price (
  id TEXT PRIMARY KEY,
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  from_governorate TEXT NOT NULL,
  to_governorate TEXT NOT NULL,
  price_minor TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  -- direction-normalized storage: the unordered pair is stored once with
  -- from_governorate <= to_governorate, so the UNIQUE triple below makes a
  -- reverse duplicate row impossible («كل سعر للاتجاهين» — D-02.5).
  CONSTRAINT driver_route_price_direction CHECK (from_governorate <= to_governorate)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_route_price_route
  ON driver_route_price(driver_profile_id, from_governorate, to_governorate);

CREATE INDEX IF NOT EXISTS idx_driver_route_price_driver
  ON driver_route_price(driver_profile_id);

CREATE TABLE IF NOT EXISTS driver_route (
  id TEXT PRIMARY KEY,
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  from_governorate TEXT NOT NULL,
  to_governorates_json TEXT NOT NULL,
  days_json TEXT NOT NULL,
  pickup_time TEXT NOT NULL,
  paused_week INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_route_driver
  ON driver_route(driver_profile_id);

CREATE TABLE IF NOT EXISTS driver_profile_change (
  id TEXT PRIMARY KEY,
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  fields_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  reason TEXT,
  decided_by TEXT,
  decided_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_profile_change_status
  ON driver_profile_change(status, created_at);

CREATE INDEX IF NOT EXISTS idx_driver_profile_change_driver
  ON driver_profile_change(driver_profile_id, status);

-- 6. media_object purpose widening (additive only — same constraint name,
-- existing purposes unchanged; the CONSTRAINT_MARKS entry in the expected
-- file pins the widened definition).
ALTER TABLE media_object DROP CONSTRAINT IF EXISTS media_object_purpose_check;
ALTER TABLE media_object ADD CONSTRAINT media_object_purpose_check
  CHECK (purpose IN ('market_listing_media', 'driver_evidence', 'driver_vehicle_proof', 'driver_photo'));
