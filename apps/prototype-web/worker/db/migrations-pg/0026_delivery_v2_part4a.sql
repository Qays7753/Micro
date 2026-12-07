-- 0026 — Delivery v2 part 4أ (خطة ديليفري الجزء 4أ — الدفعة الثانية؛
-- docs/delivery/prompts/build-2-to-4.md §المرحلة 4، الخطة §المرحلة
-- 4/الجزء 4أ، المواصفة §6 G-08 «اقترح تغيير السعر أو الموعد» مع قسم
-- الاقتراح 2.2.6 ورحلة ر-ص7، وأجرة الإرجاع القرار 19 (D-10.4/G-08)،
-- وA-10 «قرار اعتراض» على التقييم (نوع حالة إدارية جديدة) بعد أن سجّل
-- 3د الاعتراض نفسه وترك الحسم الإداري لهذا الجزء).
--
-- This is the second-batch slice of the unified delivery build, applied on
-- the EMPTY production database (owner decision D-003: no users and no
-- data — every table below is created empty). The D-003 discipline applies
-- to the ALTERed table exactly as the build prompt §2 states: before
-- applying this file against production the operator runs SELECT count(*)
-- on delivery_booking and delivery_admin_case and records the counts (zero
-- rows on the empty production base — any non-zero count stops the part
-- immediately and is reported to the owner); the repository harness applies
-- it on disposable databases only, which is the posture of every migration
-- before it.
--
-- What this migration creates (each column's source — the spec screen or
-- table it serves):
--
-- 1. delivery_proposal — G-08: ONE OPEN proposal per booking (اقتراح مفتوح
--    واحد فقط، ر-ص7: the partial unique index enforces it structurally
--    while closed proposals keep their history rows for the audit log).
--    from_side owner/driver (who proposed), kind price / schedule /
--    price_schedule (the two checkboxes) / return_fare (the driver's
--    return-fare sheet variant, قرار 19), the proposed values themselves
--    (fare, arrival window, pickup time), status open → accepted/rejected
--    (the counterpart's answer) / dropped (the booking closed: ر-ص7 —
--    «إن أُغلق الحجز يسقط المفتوح»), and expires_at for the return-fare
--    exception alone (open for 48h after closure, قرار 19). The «المهل
--    تُحسب من جديد بعد القبول» rule needs NO columns: the booking's
--    arrival/pickup columns ARE the deadlines' source, and the one-shot
--    reminder latches reset in the service on acceptance.
-- 2. delivery_admin_case.kind + 'rating_objection' — A-10: the driver's
--    rating objection (D-12, recorded by 3د on delivery_rating) now opens
--    an administration case of its own so it appears in the A-08 queue
--    (filter «اعتراض تقييم») and is decided on A-10. The decision itself
--    (removed / kept + the mandatory «ملاحظة للطرفين») lands on the
--    EXISTING delivery_rating columns created by 0025 for exactly this
--    purpose (objection_resolved_at, objection_removed, objection_note) —
--    no new column there.
--
-- Nothing else needs schema: D-07 «وافق على الكل» is a service batch over
-- existing requests, O-03 «أريد سائقاً لهذا الطريق» writes the
-- delivery_route_request table created by 0023, A-11 reads delivery_flag
-- (ignored_at exists since 0024), A-12 reads driver_evidence.expires_at,
-- A-13 reads delivery_route_request, A-14 is a read, and O-13/O-14 are
-- client sheets over existing reads.
--
-- No statement touches mango v2, market, or any shared component: this
-- file creates ONE new table and widens ONE CHECK constraint additively
-- (drop + re-add with the five old values plus the new one — the table is
-- empty under D-003, and the repository test harness re-derives the whole
-- expected schema snapshot from the files themselves on every run).

CREATE TABLE IF NOT EXISTS delivery_proposal (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES delivery_booking(id),
  from_side TEXT NOT NULL CHECK (from_side IN ('owner', 'driver')),
  kind TEXT NOT NULL
    CHECK (kind IN ('price', 'schedule', 'price_schedule', 'return_fare')),
  proposed_fare_minor TEXT,
  proposed_arrival_start BIGINT,
  proposed_arrival_end BIGINT,
  proposed_pickup_at BIGINT,
  status TEXT NOT NULL CHECK (status IN ('open', 'accepted', 'rejected', 'dropped')),
  created_at BIGINT NOT NULL,
  answered_at BIGINT,
  expires_at BIGINT
);

-- «اقتراح مفتوح واحد فقط» (ر-ص7) — structural: at most one open row per
-- booking; closed rows (accepted/rejected/dropped) keep their history.
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_proposal_open
  ON delivery_proposal(booking_id) WHERE status = 'open';

-- The booking detail reads (O-10/D-09) and the 48h return-fare expiry
-- sweep ride the booking axis; newest first.
CREATE INDEX IF NOT EXISTS idx_delivery_proposal_booking
  ON delivery_proposal(booking_id, created_at DESC);

-- A-10 (الجزء 4أ): نوع حالة إدارية سادس لاعتراض التقييم — الإضافة
-- توقيعية فقط على قائمة القيم (الخمسة القديمة كما هي + الجديد)، والجدول
-- فارغ بموجب D-003 فلا صف يُفحص.
ALTER TABLE delivery_admin_case DROP CONSTRAINT delivery_admin_case_kind_check;
ALTER TABLE delivery_admin_case ADD CONSTRAINT delivery_admin_case_kind_check
  CHECK (kind IN ('problem', 'not_arrived', 'stuck', 'no_show_objection', 'report', 'rating_objection'));
