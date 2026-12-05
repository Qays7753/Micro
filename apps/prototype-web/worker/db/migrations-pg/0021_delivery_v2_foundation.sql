-- 0021 — Delivery v2 foundation (خطة ديليفري الجزء 2أ — البناء المتصل
-- من 2أ إلى 4ج، docs/delivery/prompts/build-2-to-4.md §المرحلة 2).
--
-- This is the foundation slice of the unified delivery build, applied on the
-- EMPTY production database (owner decision D-003: no users and no data —
-- every table below is created empty; the old delivery_request machinery
-- stays in place untouched until part 4ب removes it after the replacement
-- works).
--
-- What this migration creates (each decision's source):
-- 1. network_project — the unified project (data-model.md §5 option ج, the
--    owner-adopted recommendation in phase-1-to-owner.md question 3):
--    ONE project concept for manage/market/delivery, TWO projects per
--    account (ordinal 1..2 + UNIQUE(owner, ordinal) makes a third row
--    structurally impossible), and manage_enabled=false carries
--    «إدارة المالية: لا». The SQL name is network_project because mango v2
--    already owns the bare name `project` (migration 0018) and option ج
--    keeps that table and its UNIQUE(owner_account_id) constraint
--    COMPLETELY untouched — the later linking stage is an owner decision,
--    not this slice. workspace (v1) stays as-is; it is dropped in 4ب.
-- 2. delivery_booking — the new booking table with the 12 states
--    (data-model.md §1/§2, spec §3.3) and booking_no, the short support
--    number (spec §0.4.1: «الحجز 20931» in the UI, the B- prefix only in
--    admin search).
-- 3. delivery_booking_event + delivery_driver_event — the permanent
--    append-only event logs (plan 2أ item 4: actor + time + action per
--    booking and per driver, spec 13.5; NEVER deleted — guarded by the
--    same BEFORE UPDATE OR DELETE row-trigger shape migration 0018 uses
--    on the two ledger tables, so UPDATE/DELETE abort for every role while
--    INSERT and TRUNCATE keep working).
-- 4. driver_profile.driver_no + the two sequences — the short driver
--    number (spec §0.4.1: «السائق 1042», D- prefix only in admin search)
--    and the booking number sequence. Sequential, never reused: sequences
--    only move forward (gaps after rollbacks are acceptable; reuse never
--    happens). Start values 1000/20000 sit next to the spec's examples
--    (D-1042, B-20931) — an implementation choice, documented here.
--
-- Repository migration only (same posture as every file before it): the
-- test harness and rtl-review-server apply it on disposable databases;
-- production application is the operator's own recorded step.
--
-- No statement touches mango v2, market, or any shared component: option
-- ج's promise (no behavioral or constraint change to Manage) is structural
-- here — this file creates NEW tables and adds ONE column to the delivery
-- driver_profile table.

CREATE TABLE IF NOT EXISTS network_project (
  id TEXT PRIMARY KEY,
  owner_identity_id TEXT NOT NULL REFERENCES network_identity(id),
  name TEXT NOT NULL,
  manage_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ordinal INTEGER NOT NULL CHECK (ordinal IN (1, 2)),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT network_project_name_nonempty CHECK (length(btrim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_project_owner_ordinal
  ON network_project(owner_identity_id, ordinal);

CREATE INDEX IF NOT EXISTS idx_network_project_owner
  ON network_project(owner_identity_id, created_at);

CREATE SEQUENCE IF NOT EXISTS delivery_driver_no_seq START WITH 1000;
CREATE SEQUENCE IF NOT EXISTS delivery_booking_no_seq START WITH 20000;

ALTER TABLE driver_profile ADD COLUMN driver_no INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_profile_driver_no
  ON driver_profile(driver_no);

CREATE TABLE IF NOT EXISTS delivery_booking (
  id TEXT PRIMARY KEY,
  booking_no INTEGER NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES network_project(id),
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  requester_identity_id TEXT NOT NULL REFERENCES network_identity(id),
  need_type TEXT NOT NULL
    CHECK (need_type IN ('deliver_to_customer', 'fetch_ready_goods')),
  payload_json TEXT NOT NULL,
  load_class TEXT
    CHECK (load_class IN ('small', 'medium', 'large', 'extra_large')),
  weight_band TEXT
    CHECK (weight_band IN ('under_10kg', '10_to_50kg', 'over_50kg')),
  piece_count INTEGER CHECK (piece_count IS NULL OR piece_count BETWEEN 1 AND 200),
  vehicle_type_required TEXT
    CHECK (vehicle_type_required IS NULL OR vehicle_type_required IN
      ('motorcycle', 'sedan', 'suv', 'small_van', 'pickup', 'large_van', 'small_truck')),
  full_day BOOLEAN NOT NULL DEFAULT FALSE,
  full_day_price_minor TEXT,
  ready_from BIGINT NOT NULL,
  arrival_start BIGINT NOT NULL,
  arrival_end BIGINT NOT NULL,
  pickup_at BIGINT,
  status TEXT NOT NULL DEFAULT 'awaiting_driver'
    CHECK (status IN ('awaiting_driver', 'awaiting_price_approval', 'confirmed', 'with_driver',
                      'delivery_failed', 'delivered', 'with_admin', 'completed', 'not_completed',
                      'cancelled', 'driver_declined', 'expired')),
  offered_fare_minor TEXT,
  agreed_fare_minor TEXT,
  cod_amount_minor TEXT,
  cod_status TEXT NOT NULL DEFAULT 'none'
    CHECK (cod_status IN ('none', 'declared_by_driver', 'confirmed_by_owner')),
  status_reason TEXT,
  not_completed_reason TEXT
    CHECK (not_completed_reason IS NULL OR not_completed_reason IN
      ('owner_no_show', 'returned', 'no_progress', 'admin_decision')),
  no_show_reported_at BIGINT,
  no_show_objected_at BIGINT,
  rating_window_until BIGINT,
  admin_case_id BIGINT REFERENCES delivery_case(id),
  agreement_copy_json TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_project
  ON delivery_booking(project_id, created_at);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_driver
  ON delivery_booking(driver_profile_id, created_at);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_status_arrival
  ON delivery_booking(status, arrival_start)
  WHERE status IN ('awaiting_driver', 'awaiting_price_approval');

CREATE TABLE IF NOT EXISTS delivery_booking_event (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES delivery_booking(id),
  actor_identity_id TEXT REFERENCES network_identity(id),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('owner', 'driver', 'admin', 'system')),
  axis TEXT NOT NULL
    CHECK (axis IN ('status', 'money', 'no_show', 'rating', 'admin', 'change')),
  event_type TEXT NOT NULL,
  detail_json TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_event_booking
  ON delivery_booking_event(booking_id, created_at);

CREATE TABLE IF NOT EXISTS delivery_driver_event (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  actor_identity_id TEXT REFERENCES network_identity(id),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('driver', 'admin', 'system')),
  event_type TEXT NOT NULL,
  detail_json TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_driver_event_driver
  ON delivery_driver_event(driver_profile_id, created_at);

-- Append-only guards (plan 2أ item 4: «لا يُحذف أبداً») — the same
-- WHEN-guard row-trigger shape migration 0018 uses on the ledger tables:
-- the WHEN expression errors before any mutation happens, so UPDATE/DELETE
-- abort for every role including superusers, while INSERT is untouched and
-- TRUNCATE (the harness reset path) keeps working.
CREATE OR REPLACE TRIGGER delivery_booking_event_append_only
  BEFORE UPDATE OR DELETE ON delivery_booking_event
  FOR EACH ROW
  WHEN ((OLD.id::text || ' — delivery_booking_event is the permanent booking event log (delivery plan 2أ): UPDATE and DELETE are rejected at the database level')::pg_catalog.int4 IS NULL)
  EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();

CREATE OR REPLACE TRIGGER delivery_driver_event_append_only
  BEFORE UPDATE OR DELETE ON delivery_driver_event
  FOR EACH ROW
  WHEN ((OLD.id::text || ' — delivery_driver_event is the permanent driver event log (delivery plan 2أ): UPDATE and DELETE are rejected at the database level')::pg_catalog.int4 IS NULL)
  EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger();
