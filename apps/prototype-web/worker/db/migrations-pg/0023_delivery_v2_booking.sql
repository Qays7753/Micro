-- 0023 — Delivery v2 booking (خطة ديليفري الجزء 3ب — الدليل والحجز
-- والرد؛ docs/delivery/prompts/build-2-to-4.md §المرحلة 3، الخطة
-- §المرحلة 3/الجزء 3ب، المواصفة §7 شاشات V-01 إلى V-04 و§8 شاشات
-- O-01 إلى O-16 و§9 شاشات D-05/D-06/D-08 و§6 G-09 والقرارات 4 و7 و11
-- و12 و16 وجداول 3.1 و3.2 و3.3 و3.4).
--
-- This is the booking slice of the unified delivery build, applied on the
-- EMPTY production database (owner decision D-003: no users and no data —
-- every column and table below is created empty; the v1 delivery_request
-- machinery stays untouched until part 4ب removes it after the replacement
-- works). The D-003 discipline applies to the two ALTERed tables exactly as
-- the build prompt §2 states: before applying this file against production
-- the operator runs SELECT count(*) on delivery_booking and network_project
-- and records both counts (zero rows each on the empty production base —
-- any non-zero count stops the part immediately and is reported to the
-- owner); the repository harness applies it on disposable databases only,
-- which is the posture of every migration before it.
--
-- What this migration creates (each decision's source — the spec screen or
-- table by each column):
--
-- 1. delivery_booking 3ب columns — the response and decision trail of
--    «الدليل والحجز والرد»:
--    - driver_responded_at — the moment the driver answered D-06's sheet
--      (ورقة أ أو ب); needed by the expiry rule (§3.2: a request that got
--      no reply ends at بداية_الوصول) to distinguish replied requests and
--      by D-05's «عُدّل بعد وصوله» badge timing.
--    - apology_reason — ورقة ب «اعتذر» reason, reaches the project owner
--      verbatim (§12.2 «اعتذر {السائق} عن طلبك: {السبب}»).
--    - modified_at — «عدّل الطلب» before the driver replies (ر-ص2); the
--      driver sees the «عُدّل» badge and the new payload.
--    - no_reply_reminded_at — the idempotency mark for the decision-4
--      reminder («لم يرد بعد» — sent once, 24h before the sooner of
--      جاهز_من and بداية_الوصول; §3.2 row 2).
--    - expired_at — the idempotency mark for the §3.2 row-1 expiry rule
--      («ينتهي الطلب بلا رد عند بداية_الوصول» — both waiting states);
--      the scheduled tick flips the row to 'expired' once and never again.
--    - price_decided_at — the owner's price decision moment (وافق/رفض —
--      ر-ص2, O-09's «وافق» and O-11.1), for the event log and audit trail.
-- 2. delivery_favorite_driver — O-01's «المفضلون» filter and O-04's heart:
--    one row per (project, driver); UNIQUE pair makes the toggle
--    idempotent at the storage level.
-- 3. network_project delivery suspension (O-16 / ر-ص12 / ر-أ7): the
--    reason and timestamp columns the owner-facing banner reads; NULL
--    suspended_at = delivery booking active. Suspension is set by the
--    administration (A-15 minimal surface in this part); its effect on
--    open requests (cancelled with the fixed reason) is applied by the
--    server command, and confirmed bookings stay (ر-ص12 rows 4-5).
-- 4. delivery_route_request — O-03 «أريد سائقاً لهذا الطريق» storage:
--    the owner reports a coverage gap; the administration queue that
--    aggregates them (A-13) is part 4أ — the rows land now so the request
--    is real, deduplicated by the 7-day window in the application layer
--    (O-03 «الطريق نفسه خلال 7 أيام»).
--
-- No statement touches mango v2, market, or any shared component: this
-- file only ADDS columns to delivery_booking and network_project, and
-- creates two NEW delivery tables plus indexes. The 12-state CHECK of
-- delivery_booking is untouched (3ب works inside the existing states:
-- awaiting_driver, awaiting_price_approval, confirmed, cancelled,
-- driver_declined, expired).

ALTER TABLE delivery_booking ADD COLUMN driver_responded_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN apology_reason TEXT;
ALTER TABLE delivery_booking ADD COLUMN modified_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN no_reply_reminded_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN expired_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN price_decided_at BIGINT;

-- D-05/D-08 read the driver's open rows by status; O-09 reads the
-- project's rows by status (both after the driver/ project created_at
-- indexes of 2أ cover the plain history reads).
CREATE INDEX IF NOT EXISTS idx_delivery_booking_driver_status
  ON delivery_booking(driver_profile_id, status);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_project_status
  ON delivery_booking(project_id, status);

CREATE TABLE IF NOT EXISTS delivery_favorite_driver (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES network_project(id),
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_favorite_pair
  ON delivery_favorite_driver(project_id, driver_profile_id);

CREATE INDEX IF NOT EXISTS idx_delivery_favorite_driver
  ON delivery_favorite_driver(driver_profile_id);

ALTER TABLE network_project ADD COLUMN delivery_suspended_reason TEXT;
ALTER TABLE network_project ADD COLUMN delivery_suspended_at BIGINT;

CREATE TABLE IF NOT EXISTS delivery_route_request (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES network_project(id),
  from_governorate TEXT NOT NULL,
  to_governorate TEXT NOT NULL,
  day_of_week TEXT
    CHECK (day_of_week IS NULL OR day_of_week IN
      ('sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri')),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_route_request_recent
  ON delivery_route_request(from_governorate, to_governorate, created_at);

-- 5. delivery_project_profile — the project's booking context (O-06/G-02):
--    «اسمك بالعربية» and «رقم هاتفك» (reaching the driver with the request —
--    §1.3 «بيانات صاحب المشروع تصل السائق مع الطلب»), the project location
--    (المحافظة/المنطقة/الوصف — the O-05 «من أين» prefill «معبّأة من موقع
--    المشروع»), and the first-booking G-02 consent record (المستخدم والوقت
--    ونسخة النص 13.1 — «يسجّل الموافقة»). ONE row per project (PK on
--    project_id); missing fields are exactly O-06's «الناقص» list.
ALTER TABLE delivery_booking ADD COLUMN draft_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_booking_draft_key
  ON delivery_booking(draft_key) WHERE draft_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS delivery_project_profile (
  project_id TEXT PRIMARY KEY REFERENCES network_project(id),
  owner_display_name TEXT,
  owner_phone TEXT,
  location_governorate TEXT,
  location_area TEXT,
  location_description TEXT,
  booking_consent_at BIGINT,
  booking_consent_text TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

-- 6. need_type widening (additive — same constraint name, the two existing
--    values stay valid): 'full_day' is O-05's third request type («يوم كامل»
--    — «{السائق} لمشروعك وحده من وقت إلى وقت بسعر ثابت») with its price
--    from driver_profile.full_day_price_minor and its pickup fixed at the
--    day start (decision 3); the CONSTRAINT_MARKS entry pins the widened
--    definition as the applied one.
ALTER TABLE delivery_booking DROP CONSTRAINT IF EXISTS delivery_booking_need_type_check;
ALTER TABLE delivery_booking ADD CONSTRAINT delivery_booking_need_type_check
  CHECK (need_type IN ('deliver_to_customer', 'fetch_ready_goods', 'full_day'));
