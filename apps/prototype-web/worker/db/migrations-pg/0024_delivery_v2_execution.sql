-- 0024 — Delivery v2 execution (خطة ديليفري الجزء 3ج — التنفيذ والإغلاق
-- والمال؛ docs/delivery/prompts/build-2-to-4.md §المرحلة 3، الخطة
-- §المرحلة 3/الجزء 3ج، المواصفة §9 شاشات D-08/D-09/D-10 و§8 شاشات
-- O-10 كاملة وO-11 وO-15 و§6 شاشات G-06/G-07 و§10 شاشات A-01/A-08/A-09/
-- A-15/A-16 والقرارات 6 و10 و13 و17 و18 و20 وجداول 3.2 و3.4.1 و3.4.2
-- وقوائم الأسباب 11.2–11.8 وأسطر السجل 13.5).
--
-- This is the execution slice of the unified delivery build, applied on the
-- EMPTY production database (owner decision D-003: no users and no data —
-- every column and table below is created empty). The D-003 discipline
-- applies to the ALTERed table exactly as the build prompt §2 states: before
-- applying this file against production the operator runs SELECT count(*)
-- on delivery_booking and records the count (zero rows on the empty
-- production base — any non-zero count stops the part immediately and is
-- reported to the owner); the repository harness applies it on disposable
-- databases only, which is the posture of every migration before it.
--
-- What this migration creates (each column's source — the spec screen or
-- table it serves):
--
-- 1. delivery_booking 3ج columns — the execution trail:
--    - pickup_recorded_at — «استلم {السائق} الغرض {وقت_الاستلام}» (ص7) and
--      the D-08 stale scan; the driver's DEVICE time (G-07 — the step is
--      recorded at press time, not arrival-at-server time).
--    - delivered_at / failure_reason / failed_at / returned_at — the four
--      execution sheets D-10.2/D-10.3/D-10.4 with their moments.
--    - cod_received_minor / cod_not_received_reason / cod_recorded_by —
--      D-10.2's money half (استلمت المبلغ amount or لم أستلم المبلغ reason
--      11.5) and O-11.3's owner-recorded amount (قرار 6 — «بحسب صاحب
--      المشروع»), cod_recorded_by distinguishing the two sources.
--    - cod_handed_at / cod_confirmed_at — the settlement pair (ر-ص9: the
--      balance closes only when BOTH pressed — سلّمت المبلغ AND استلمت
--      المبلغ).
--    - no_show_settled_at — قرار 18's «ثبتت» mark (48h passed or the
--      administration settled it).
--    - auto_close_reminded_at — the 4h-before-auto-close reminder mark
--      (§3.2 «وصل ← مكتمل تلقائياً» row).
--    - closed_at / closed_kind / admin_counted_on / admin_note — the close
--      trail: who closed (owner confirm / owner arrived / auto / admin) and
--      the administration's «على من يُحتسب» + note (A-09's close sheet).
--    - pickup_reminded_at / delivery_day_reminded_at — the two driver
--      reminder marks (§3.2 rows 8pm/7:30am — idempotency per booking).
-- 2. delivery_admin_case — the A-08/A-09 queue: one row per item that
--    reaches the administration (a problem O-11.5, a not-arrived O-11.4, a
--    stuck booking §3.2, a no-show objection D-10.6, a report G-06), with
--    its own resolution trail. A booking moves to with_admin when its case
--    demands control (problem/not-arrived/stuck/objection); reports never
--    move the booking (بلاغ لا يغيّر الحجز) and may be filed within 48h
--    after close (قرار 10).
-- 3. delivery_flag — the 11.x signal ledger («على من يُحتسب» قيمة في
--    النظام ولا تظهر أبداً للسائق ولا لصاحب المشروع): one row per counted
--    signal (driver/project side, the reason's countedOn mapping, the
--    booking, the moment). No automatic action reads it in this part; A-11's
--    repeat view lands in 4أ and ignored_at is its «تجاهل» mark.
--
-- No statement touches mango v2, market, or any shared component: this file
-- only ADDS columns to delivery_booking and creates two NEW delivery tables
-- plus their indexes. The 12-state CHECK of delivery_booking is untouched.

ALTER TABLE delivery_booking ADD COLUMN pickup_recorded_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN delivered_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN failed_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN failure_reason TEXT;
ALTER TABLE delivery_booking ADD COLUMN returned_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN cod_received_minor TEXT;
ALTER TABLE delivery_booking ADD COLUMN cod_not_received_reason TEXT;
ALTER TABLE delivery_booking ADD COLUMN cod_recorded_by TEXT
  CHECK (cod_recorded_by IS NULL OR cod_recorded_by IN ('driver', 'owner'));
ALTER TABLE delivery_booking ADD COLUMN cod_handed_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN cod_confirmed_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN no_show_settled_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN auto_close_reminded_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN closed_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN closed_kind TEXT
  CHECK (closed_kind IS NULL OR closed_kind IN
    ('owner_confirm', 'owner_arrived', 'auto', 'admin'));
ALTER TABLE delivery_booking ADD COLUMN admin_counted_on TEXT
  CHECK (admin_counted_on IS NULL OR admin_counted_on IN ('driver', 'project', 'none'));
ALTER TABLE delivery_booking ADD COLUMN admin_note TEXT;
ALTER TABLE delivery_booking ADD COLUMN pickup_reminded_at BIGINT;
ALTER TABLE delivery_booking ADD COLUMN delivery_day_reminded_at BIGINT;

-- The scheduled tick's 3ج scans: open rows by status + the execution marks
-- (stuck/auto-close/close reads), and the O-15/D-11 balance reads per
-- driver/project over unsettled COD rows.
CREATE INDEX IF NOT EXISTS idx_delivery_booking_execution_open
  ON delivery_booking(status, delivered_at, arrival_end)
  WHERE status IN ('confirmed', 'with_driver', 'delivery_failed', 'delivered');

CREATE INDEX IF NOT EXISTS idx_delivery_booking_driver_cod
  ON delivery_booking(driver_profile_id, cod_confirmed_at)
  WHERE cod_amount_minor IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_booking_project_cod
  ON delivery_booking(project_id, cod_confirmed_at)
  WHERE cod_amount_minor IS NOT NULL;

CREATE TABLE IF NOT EXISTS delivery_admin_case (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES delivery_booking(id),
  kind TEXT NOT NULL
    CHECK (kind IN ('problem', 'not_arrived', 'stuck', 'no_show_objection', 'report')),
  reporter_identity_id TEXT REFERENCES network_identity(id),
  reporter_side TEXT NOT NULL
    CHECK (reporter_side IN ('owner', 'driver', 'admin', 'system')),
  reason TEXT,
  note TEXT,
  opened_at BIGINT NOT NULL,
  resolved_at BIGINT,
  resolved_by_identity_id TEXT REFERENCES network_identity(id),
  resolution_note TEXT,
  counted_on TEXT
    CHECK (counted_on IS NULL OR counted_on IN ('driver', 'project', 'none')),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_admin_case_open
  ON delivery_admin_case(resolved_at, opened_at)
  WHERE resolved_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_admin_case_booking
  ON delivery_admin_case(booking_id, opened_at);

CREATE TABLE IF NOT EXISTS delivery_flag (
  id TEXT PRIMARY KEY,
  side TEXT NOT NULL CHECK (side IN ('driver', 'project')),
  driver_profile_id TEXT REFERENCES driver_profile(id),
  project_id TEXT REFERENCES network_project(id),
  booking_id TEXT REFERENCES delivery_booking(id),
  kind TEXT NOT NULL,
  reason TEXT,
  created_at BIGINT NOT NULL,
  ignored_at BIGINT
);

CREATE INDEX IF NOT EXISTS idx_delivery_flag_side_driver
  ON delivery_flag(side, driver_profile_id, created_at);

CREATE INDEX IF NOT EXISTS idx_delivery_flag_side_project
  ON delivery_flag(side, project_id, created_at);

CREATE INDEX IF NOT EXISTS idx_delivery_flag_booking
  ON delivery_flag(booking_id);
